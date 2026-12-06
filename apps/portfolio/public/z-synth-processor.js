// Precision Instrument 2-output AudioWorkletProcessor
// Output 0: Main Precision Instrument (Ch1 chord, Ch2 Geiger, Ch3 Karplus-Strong, Pulse/Tick)
//           OR Standalone XY Oscilloscope stereo L/R synthesis (Lissajous / Lorenz / Thomas)
// Output 1: Dedicated High-Speed HRTF Warp Fly-By bus -> WebAudio PannerNode

class ZSynthProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.active = false;
    this.scopeActive = false;
    this.scopeMode = 'lissajous';
    this.scopePtrX = 0;
    this.scopePtrY = 0;

    this.masterGain = 0;
    this.cameraZ = 0;
    this.targetVelocity = 0;
    this.smoothedVelocity = 0;
    this.noiseSeed = 0x13579bdf;

    // Chamber 1: Acoustic Anamorphosis 3-partial chord (auto-silences after ~1.15s stationary)
    this.ch1Phase0 = 0;
    this.ch1Phase1 = 0;
    this.ch1Phase2 = 0;
    this.ch1SettleTimer = 0;
    this.ch1Gain = 0;

    // Chamber 2: Geiger-Counter Decryption micro-clicks (only while actively decrypting in motion)
    this.geigerCooldown = 0;
    this.geigerClicks = [];
    this.geigerHpPrevIn = 0;
    this.geigerHpPrevOut = 0;

    // Chamber 3: 4-voice polyphonic Karplus-Strong metallic wire physical modeling
    this.ksVoices = [];

    // Discrete Sonar Ping & 1000-unit Vernier calibration ticks
    this.pulses = [];
    this.ticks = [];

    // Output 1: High-Speed HRTF Warp bus (strictly |vel| >= 900)
    this.warpGain = 0;
    this.warpBurstTimer = 0;
    this.warpLp1 = 0;
    this.warpLp2 = 0;

    // Standalone XY Oscilloscope state (Lissajous + Lorenz + Thomas + DC blockers)
    this.lissPhase1 = 0;
    this.lissPhase2 = 0;
    this.lorenz = { x: 0.1, y: 0.0, z: 0.0 };
    this.thomas = { x: 0.25, y: -0.31, z: 0.44 };
    this.dcPrevInL = 0;
    this.dcPrevOutL = 0;
    this.dcPrevInR = 0;
    this.dcPrevOutR = 0;

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'state') {
        this.active = Boolean(msg.active);
        if (typeof msg.cameraZ === 'number' && Number.isFinite(msg.cameraZ)) {
          this.cameraZ = msg.cameraZ;
        }
        if (typeof msg.velocity === 'number' && Number.isFinite(msg.velocity)) {
          this.targetVelocity = Math.min(9000, Math.abs(msg.velocity));
          if (this.targetVelocity > 8 && this.cameraZ >= -750) {
            this.ch1SettleTimer = 1.15;
          }
        }
      } else if (msg.type === 'pluck') {
        if (!this.active || this.scopeActive) return;
        const freq =
          typeof msg.freq === 'number' && Number.isFinite(msg.freq) ? msg.freq : 440.0;
        const pan =
          typeof msg.pan === 'number' && Number.isFinite(msg.pan)
            ? Math.max(-0.9, Math.min(0.9, msg.pan))
            : 0.0;
        this.spawnKarplusStrong(freq, pan);
      } else if (msg.type === 'pulse') {
        if (!this.active || this.scopeActive) return;
        this.pulses.push({
          phase: 0,
          overtonePhase: 0,
          env: 0.13,
          age: 0,
        });
        if (this.pulses.length > 4) {
          this.pulses.shift();
        }
      } else if (msg.type === 'tick') {
        if (!this.active || this.scopeActive) return;
        this.ticks.push({
          phase: 0,
          freq: 1850,
          env: 0.048,
        });
        if (this.ticks.length > 6) {
          this.ticks.shift();
        }
      } else if (msg.type === 'warp-flyby') {
        if (!this.active || this.scopeActive) return;
        const dur = typeof msg.duration === 'number' && Number.isFinite(msg.duration) ? msg.duration : 0.42;
        this.warpBurstTimer = Math.max(this.warpBurstTimer, Math.min(1.2, dur));
      } else if (msg.type === 'scope') {
        this.scopeActive = Boolean(msg.active);
        if (typeof msg.mode === 'string') {
          this.scopeMode = msg.mode;
        }
      } else if (msg.type === 'scope-pointer') {
        if (typeof msg.nx === 'number' && Number.isFinite(msg.nx)) {
          this.scopePtrX = Math.max(-1, Math.min(1, msg.nx));
        }
        if (typeof msg.ny === 'number' && Number.isFinite(msg.ny)) {
          this.scopePtrY = Math.max(-1, Math.min(1, msg.ny));
        }
      }
    };
  }

  nextNoise() {
    let x = this.noiseSeed | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.noiseSeed = x;
    return ((x >>> 0) / 0xffffffff) * 2 - 1;
  }

  spawnKarplusStrong(freq, pan) {
    const clampedFreq = Math.max(120, Math.min(1400, freq));
    const len = Math.max(16, Math.round(sampleRate / clampedFreq));
    const buf = new Float32Array(len);
    // Metallic noise burst with light smoothing for crisp steel-string transient
    let prev = 0;
    for (let i = 0; i < len; i++) {
      const n = this.nextNoise();
      prev = prev * 0.32 + n * 0.68;
      buf[i] = prev * 0.9;
    }
    const angle = (pan + 1) * 0.25 * Math.PI;
    this.ksVoices.push({
      buf,
      idx: 0,
      lastOut: 0,
      panL: Math.cos(angle),
      panR: Math.sin(angle),
      age: 0,
    });
    if (this.ksVoices.length > 4) {
      this.ksVoices.shift();
    }
  }

  stepScopeSample(sr, twoPiOverSr) {
    let rawL = 0;
    let rawR = 0;

    if (this.scopeMode === 'lorenz') {
      const rho = 28.0 + this.scopePtrX * 6.0;
      const sigma = 10.0;
      const beta = 8.0 / 3.0;
      const dt = (24.0 + (this.scopePtrY + 1) * 8.0) / sr;
      for (let s = 0; s < 4; s++) {
        const { x, y, z } = this.lorenz;
        const dx = sigma * (y - x);
        const dy = x * (rho - z) - y;
        const dz = x * y - beta * z;
        this.lorenz.x = x + dx * dt;
        this.lorenz.y = y + dy * dt;
        this.lorenz.z = z + dz * dt;
        if (!Number.isFinite(this.lorenz.x) || Math.abs(this.lorenz.x) > 120) {
          this.lorenz.x = 0.1;
          this.lorenz.y = 0.0;
          this.lorenz.z = 0.0;
        }
      }
      const tilt = this.scopePtrY * 0.45;
      rawL = Math.max(-0.92, Math.min(0.92, this.lorenz.x / 24.0));
      rawR = Math.max(
        -0.92,
        Math.min(0.92, ((this.lorenz.z - 25.0) * Math.cos(tilt) + this.lorenz.y * Math.sin(tilt)) / 26.0)
      );
    } else if (this.scopeMode === 'thomas') {
      const b = Math.max(0.12, Math.min(0.24, 0.188 - this.scopePtrX * 0.04));
      const dt = (220.0 + this.scopePtrY * 65.0) / sr;
      for (let s = 0; s < 4; s++) {
        const { x, y, z } = this.thomas;
        const dx = Math.sin(y) - b * x;
        const dy = Math.sin(z) - b * y;
        const dz = Math.sin(x) - b * z;
        this.thomas.x = x + dx * dt;
        this.thomas.y = y + dy * dt;
        this.thomas.z = z + dz * dt;
        if (!Number.isFinite(this.thomas.x) || Math.abs(this.thomas.x) > 12) {
          this.thomas.x = 0.25;
          this.thomas.y = -0.31;
          this.thomas.z = 0.44;
        }
      }
      const rot = this.scopePtrY * 0.6;
      const u = this.thomas.x * Math.cos(rot) - this.thomas.z * Math.sin(rot);
      const v = this.thomas.y;
      rawL = Math.max(-0.92, Math.min(0.92, u / 4.2));
      rawR = Math.max(-0.92, Math.min(0.92, v / 4.2));
    } else {
      // Tuned musical Lissajous harmonic ratio steered by pointer (nx, ny)
      const ratios = [1.5, 4 / 3, 5 / 4, 2.0, 5 / 3];
      const rIdx = Math.max(
        0,
        Math.min(ratios.length - 1, Math.floor(((this.scopePtrX + 1) * 0.5) * ratios.length))
      );
      const f0 = 110.0;
      const f1 = f0 * ratios[rIdx];
      this.lissPhase1 += f0 * twoPiOverSr;
      this.lissPhase2 += (f1 + this.scopePtrY * 0.65) * twoPiOverSr;
      if (this.lissPhase1 > Math.PI * 2) this.lissPhase1 -= Math.PI * 2;
      if (this.lissPhase2 > Math.PI * 2) this.lissPhase2 -= Math.PI * 2;
      rawL = Math.sin(this.lissPhase1) * 0.72;
      rawR = Math.sin(this.lissPhase2) * 0.72;
    }

    // Gentle DC blocker on audio output while preserving clean XY waveform shape
    const hpL = rawL - this.dcPrevInL + 0.996 * this.dcPrevOutL;
    this.dcPrevInL = rawL;
    this.dcPrevOutL = hpL;
    const hpR = rawR - this.dcPrevInR + 0.996 * this.dcPrevOutR;
    this.dcPrevInR = rawR;
    this.dcPrevOutR = hpR;
    return [hpL, hpR];
  }

  process(_inputs, outputs) {
    const out0 = outputs[0];
    const out1 = outputs[1];
    if (!out0 || out0.length === 0) return true;

    const mainL = out0[0];
    const mainR = out0[1] || null;
    const warpL = out1 && out1[0] ? out1[0] : null;
    const warpR = out1 && out1[1] ? out1[1] : null;

    const sr = sampleRate;
    const dt = 1 / sr;
    const twoPiOverSr = (Math.PI * 2) / sr;

    for (let i = 0; i < mainL.length; i++) {
      this.smoothedVelocity += (this.targetVelocity - this.smoothedVelocity) * 0.0018;

      if (this.scopeActive) {
        const [sx, sy] = this.stepScopeSample(sr, twoPiOverSr);
        const outSampleL = Math.tanh(sx * 0.85) * 0.24;
        const outSampleR = Math.tanh(sy * 0.85) * 0.24;
        mainL[i] = outSampleL;
        if (mainR) mainR[i] = outSampleR;
        if (warpL) warpL[i] = 0;
        if (warpR) warpR[i] = 0;
        continue;
      }

      const targetMaster = this.active ? 1.0 : 0.0;
      this.masterGain += (targetMaster - this.masterGain) * 0.003;

      if (!this.active && this.masterGain < 1e-5) {
        this.masterGain = 0;
        mainL[i] = 0;
        if (mainR) mainR[i] = 0;
        if (warpL) warpL[i] = 0;
        if (warpR) warpR[i] = 0;
        continue;
      }

      let mixL = 0;
      let mixR = 0;

      // -----------------------------------------------------------------------
      // Chamber 1 (Z in [-750, 0]): Acoustic Anamorphosis 3-partial chord
      // Auto-fades to exact 0.0 within ~1.15s of coming to rest
      // -----------------------------------------------------------------------
      const inCh1 = this.cameraZ >= -750;
      if (this.smoothedVelocity > 8 && inCh1) {
        this.ch1SettleTimer = 1.15;
      } else if (this.ch1SettleTimer > 0) {
        this.ch1SettleTimer = Math.max(0, this.ch1SettleTimer - dt);
      }
      const ch1Target = inCh1 && this.ch1SettleTimer > 0
        ? 0.068 * Math.min(1.0, this.ch1SettleTimer / 0.45)
        : 0.0;
      this.ch1Gain += (ch1Target - this.ch1Gain) * 0.0018;
      if (this.ch1Gain > 1e-5) {
        const detuneRatio = Math.min(1.0, Math.abs(this.cameraZ) / 750);
        const f0 = 220.0;
        const f1 = f0 * 1.5 + detuneRatio * 8.5;
        const f2 = f0 * 2.0 - detuneRatio * 11.0;
        this.ch1Phase0 += f0 * twoPiOverSr;
        this.ch1Phase1 += f1 * twoPiOverSr;
        this.ch1Phase2 += f2 * twoPiOverSr;
        if (this.ch1Phase0 > Math.PI * 2) this.ch1Phase0 -= Math.PI * 2;
        if (this.ch1Phase1 > Math.PI * 2) this.ch1Phase1 -= Math.PI * 2;
        if (this.ch1Phase2 > Math.PI * 2) this.ch1Phase2 -= Math.PI * 2;
        const chord =
          (Math.sin(this.ch1Phase0) * 0.55 +
            Math.sin(this.ch1Phase1) * 0.30 +
            Math.sin(this.ch1Phase2) * 0.15) *
          this.ch1Gain;
        mixL += chord;
        mixR += chord;
      } else {
        this.ch1Gain = 0;
      }

      // -----------------------------------------------------------------------
      // Chamber 2 (Z in [-2950, -1100]): Geiger-Counter Decryption micro-clicks
      // Strictly active only while moving (|vel| > 18); instantly silent at rest
      // -----------------------------------------------------------------------
      const inCh2 = this.cameraZ <= -1100 && this.cameraZ >= -2950;
      if (inCh2 && this.smoothedVelocity > 18) {
        this.geigerCooldown -= dt;
        if (this.geigerCooldown <= 0) {
          const speedNorm = Math.min(1.0, (this.smoothedVelocity - 18) / 1600);
          this.geigerCooldown = 0.095 - speedNorm * 0.06; // 35..95ms cadence
          const pan = this.nextNoise() * 0.45;
          this.geigerClicks.push({ env: 0.11, phase: 0, pan });
          if (this.geigerClicks.length > 6) this.geigerClicks.shift();
        }
      } else {
        this.geigerCooldown = 0;
      }

      for (let g = this.geigerClicks.length - 1; g >= 0; g--) {
        const c = this.geigerClicks[g];
        c.phase += 3600 * twoPiOverSr;
        const clickSample = (Math.sin(c.phase) * 0.6 + this.nextNoise() * 0.4) * c.env;
        const hp = clickSample - this.geigerHpPrevIn + 0.72 * this.geigerHpPrevOut;
        this.geigerHpPrevIn = clickSample;
        this.geigerHpPrevOut = hp;
        mixL += hp * (1 - c.pan * 0.5);
        mixR += hp * (1 + c.pan * 0.5);
        c.env *= 0.945; // ~2ms crisp Leica-shutter decay
        if (c.env < 0.0005) {
          this.geigerClicks.splice(g, 1);
        }
      }

      // -----------------------------------------------------------------------
      // Chamber 3 (Z in [-5400, -3200]): Karplus-Strong Plucked Metallic Wire
      // -----------------------------------------------------------------------
      for (let k = this.ksVoices.length - 1; k >= 0; k--) {
        const v = this.ksVoices[k];
        const len = v.buf.length;
        const curr = v.buf[v.idx];
        const nextIdx = (v.idx + 1) % len;
        const filtered = (curr + v.buf[nextIdx]) * 0.5 * 0.9965;
        v.buf[v.idx] = filtered;
        v.idx = nextIdx;
        v.age += dt;
        const gainSample = curr * 0.18;
        mixL += gainSample * v.panL;
        mixR += gainSample * v.panR;
        v.lastOut = v.lastOut * 0.99 + Math.abs(curr) * 0.01;
        if (v.age > 0.12 && v.lastOut < 0.00018) {
          this.ksVoices.splice(k, 1);
        }
      }

      // -----------------------------------------------------------------------
      // Discrete Sonar Ping & 1000-unit Calibration Ticks
      // -----------------------------------------------------------------------
      for (let p = this.pulses.length - 1; p >= 0; p--) {
        const pulse = this.pulses[p];
        const pitch = 52 + 28 * Math.exp(-pulse.age * 3.5);
        pulse.phase += pitch * twoPiOverSr;
        pulse.overtonePhase += pitch * 3.0 * twoPiOverSr;
        const body = (Math.sin(pulse.phase) * 0.8 + Math.sin(pulse.overtonePhase) * 0.2) * pulse.env;
        mixL += body;
        mixR += body;
        pulse.env *= 0.99988;
        pulse.age += dt;
        if (pulse.env < 0.0002) {
          this.pulses.splice(p, 1);
        }
      }

      for (let t = this.ticks.length - 1; t >= 0; t--) {
        const tick = this.ticks[t];
        tick.phase += tick.freq * twoPiOverSr;
        const tickVal = Math.sin(tick.phase) * tick.env;
        mixL += tickVal;
        mixR += tickVal;
        tick.env *= 0.9966;
        if (tick.env < 0.00025) {
          this.ticks.splice(t, 1);
        }
      }

      mainL[i] = Math.tanh(mixL * this.masterGain);
      if (mainR) {
        mainR[i] = Math.tanh(mixR * this.masterGain);
      }

      // -----------------------------------------------------------------------
      // Output 1: High-Speed HRTF Warp Fly-By bus (strictly |vel| >= 900 or warp burst)
      // -----------------------------------------------------------------------
      if (this.warpBurstTimer > 0) {
        this.warpBurstTimer = Math.max(0, this.warpBurstTimer - dt);
      }
      const warpSpeedNorm =
        this.smoothedVelocity >= 900
          ? Math.min(1.0, (this.smoothedVelocity - 900) / 3400)
          : 0.0;
      const burstNorm = this.warpBurstTimer > 0 ? Math.min(1.0, this.warpBurstTimer / 0.25) * 0.72 : 0.0;
      const warpTarget = Math.max(warpSpeedNorm, burstNorm);
      this.warpGain += (warpTarget - this.warpGain) * (warpTarget > this.warpGain ? 0.008 : 0.0022);

      if (this.warpGain > 1e-4) {
        const cutoffHz = 240 + this.warpGain * 2200;
        const alpha = Math.min(0.45, twoPiOverSr * cutoffHz);
        const n = this.nextNoise();
        this.warpLp1 += (n - this.warpLp1) * alpha;
        this.warpLp2 += (this.warpLp1 - this.warpLp2) * alpha;
        const wSample = Math.tanh(this.warpLp2 * this.warpGain * 0.16 * this.masterGain);
        if (warpL) warpL[i] = wSample;
        if (warpR) warpR[i] = wSample;
      } else {
        this.warpGain = 0;
        if (warpL) warpL[i] = 0;
        if (warpR) warpR[i] = 0;
      }
    }

    return true;
  }
}

registerProcessor('z-synth-processor', ZSynthProcessor);

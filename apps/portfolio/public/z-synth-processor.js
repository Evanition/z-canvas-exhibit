// Studio-Grade Precision Instrument 2-output AudioWorkletProcessor
// - Strictly sample-rate independent (exp / 1-pole bilinear formulas)
// - Dead silent (0.0 floor) at rest across all buses
// - Output 0: Chamber instruments, UI micro-triggers, or XY Oscilloscope L/R attractors
// - Output 1: High-Speed HRTF Warp Fly-By bus -> WebAudio PannerNode (constant-radius arc)

class ZSynthProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.active = false;
    this.scopeActive = false;
    this.scopeMode = 'lissajous';
    this.scopePtrX = 0;
    this.scopePtrY = 0;
    this.scopePtrXSlew = 0;
    this.scopePtrYSlew = 0;
    this.scopeMix = 0;

    this.masterGain = 0;
    this.cameraZ = 0;
    this.targetVelocity = 0;
    this.smoothedVelocity = 0;
    this.noiseSeed = 0x13579bdf;

    // Sample-rate-derived constants
    this.dc20Alpha = Math.exp((-2 * Math.PI * 20.0) / sampleRate);
    this.dc5Alpha = Math.exp((-2 * Math.PI * 5.0) / sampleRate);
    this.masterSlew = 1 - Math.exp((-2 * Math.PI * 28.0) / sampleRate);
    this.velSlew = 1 - Math.exp((-2 * Math.PI * 14.0) / sampleRate);
    this.scopeRampStep = 1 / (0.020 * sampleRate); // 20ms crossfade
    this.stealFadeRate = 1 / (0.005 * sampleRate); // 5ms voice-steal fade

    // Chamber 1: Acoustic Anamorphosis 3-partial chord (auto-silences after ~1.15s stationary)
    this.ch1Phase0 = 0;
    this.ch1Phase1 = 0;
    this.ch1Phase2 = 0;
    this.ch1SettleTimer = 0;
    this.ch1Gain = 0;
    this.ch1DetuneSlew = 0;
    this.ch1DetuneAlpha = 1 - Math.exp((-2 * Math.PI * 18.0) / sampleRate);

    // Chamber 2: Geiger-Counter Decryption micro-clicks (per-voice HPF state)
    this.geigerCooldown = 0;
    this.geigerClicks = [];

    // Chamber 3: 4-voice polyphonic fractional-delay Karplus-Strong metallic wires
    this.ksVoices = [];

    // Chamber 4: Archive helical air shimmer (velocity-gated, 0.0 at rest)
    this.archGain = 0;
    this.archBpLpL = 0;
    this.archBpHpL = 0;
    this.archBpLpR = 0;
    this.archBpHpR = 0;

    // Orbit gimbal air whisper (velocity-gated, auto-zeros when drag pauses)
    this.orbitTargetVel = 0;
    this.orbitSmoothedVel = 0;
    this.orbitIdleTimer = 0;
    this.orbitLpL = 0;
    this.orbitLpR = 0;

    // Discrete Sonar Ping & micro/macro UI voices
    this.pulses = [];
    this.microVoices = [];
    this.sweepVoices = [];

    // Output 1: High-Speed HRTF Warp Fly-By bus (strictly |vel| >= 900 or warp burst)
    this.warpGain = 0;
    this.warpBurstTimer = 0;
    this.warpLp1 = 0;
    this.warpLp2 = 0;

    // Standalone XY Oscilloscope state (anti-zipper ratio smoothing + 5Hz DC block)
    this.lissPhase1 = 0;
    this.lissPhase2 = 0;
    this.lissRatioSlew = 1.5;
    this.lorenz = { x: 0.1, y: 0.0, z: 0.0 };
    this.thomas = { x: 0.25, y: -0.31, z: 0.44 };
    this.scopeDcInL = 0;
    this.scopeDcOutL = 0;
    this.scopeDcInR = 0;
    this.scopeDcOutR = 0;

    // 20 Hz DC blockers for Output 0 & Output 1 Precision Instrument
    this.out0DcInL = 0;
    this.out0DcOutL = 0;
    this.out0DcInR = 0;
    this.out0DcOutR = 0;
    this.out1DcInL = 0;
    this.out1DcOutL = 0;
    this.out1DcInR = 0;
    this.out1DcOutR = 0;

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
      } else if (msg.type === 'orbit-vel') {
        if (!this.active || this.scopeActive) {
          this.orbitTargetVel = 0;
          return;
        }
        const v = typeof msg.vel === 'number' && Number.isFinite(msg.vel) ? Math.abs(msg.vel) : 0;
        this.orbitTargetVel = Math.min(1.0, v);
        this.orbitIdleTimer = v > 0.01 ? 0.09 : 0;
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
          phase2: 0,
          phase3: 0,
          transientPhase: 0,
          transientEnv: 0.055,
          env: 0.11,
          age: 0,
        });
        if (this.pulses.length > 4) {
          this.pulses.shift();
        }
      } else if (msg.type === 'tick') {
        if (!this.active || this.scopeActive) return;
        this.spawnToneBurst(1850, 0.042, 0.012, 0, 0);
      } else if (msg.type === 'wake') {
        if (!this.active || this.scopeActive) return;
        this.spawnToneBurst(1400, 0.045, 0.004, 0, 0); // micro relay click
        this.spawnSweep(440, 880, 0.18, 0.065, 0.5);
      } else if (msg.type === 'paper-tick') {
        if (!this.active || this.scopeActive) return;
        this.spawnNoiseBurst(2600, 0.018, 0.045, 0.1);
      } else if (msg.type === 'dossier-unfold') {
        if (!this.active || this.scopeActive) return;
        this.spawnToneBurst(740, 0.055, 0.018, 0, -0.35);
        this.spawnToneBurst(980, 0.052, 0.018, Math.round(0.045 * sampleRate), 0.35);
        this.spawnToneBurst(1320, 0.050, 0.020, Math.round(0.090 * sampleRate), 0.0);
      } else if (msg.type === 'dossier-fold') {
        if (!this.active || this.scopeActive) return;
        this.spawnToneBurst(920, 0.045, 0.016, 0, 0.2);
        this.spawnToneBurst(620, 0.042, 0.018, Math.round(0.035 * sampleRate), -0.2);
      } else if (msg.type === 'portal-seal') {
        if (!this.active || this.scopeActive) return;
        const entering = Boolean(msg.entering);
        if (entering) {
          this.spawnSweep(520, 130, 0.14, 0.075, 0.2);
        } else {
          this.spawnSweep(140, 560, 0.12, 0.065, 0.15);
        }
      } else if (msg.type === 'archive-pip') {
        if (!this.active || this.scopeActive) return;
        const freq = typeof msg.freq === 'number' && Number.isFinite(msg.freq) ? msg.freq : 1240;
        const pan = typeof msg.pan === 'number' && Number.isFinite(msg.pan) ? msg.pan : 0;
        this.spawnToneBurst(freq, 0.042, 0.022, 0, pan);
      } else if (msg.type === 'specimen-extract') {
        if (!this.active || this.scopeActive) return;
        this.spawnToneBurst(880, 0.048, 0.028, 0, -0.1);
        this.spawnToneBurst(1320, 0.038, 0.032, Math.round(0.012 * sampleRate), 0.1);
      } else if (msg.type === 'keycap-tick') {
        if (!this.active || this.scopeActive) return;
        this.spawnToneBurst(1120, 0.045, 0.014, 0, 0);
      } else if (msg.type === 'terminal-chirp') {
        if (!this.active || this.scopeActive) return;
        this.spawnToneBurst(1046.5, 0.048, 0.016, 0, -0.15);
        this.spawnToneBurst(1567.98, 0.048, 0.020, Math.round(0.014 * sampleRate), 0.15);
      } else if (msg.type === 'vernier-ratchet') {
        if (!this.active || this.scopeActive) return;
        const norm = typeof msg.norm === 'number' && Number.isFinite(msg.norm) ? Math.max(0, Math.min(1, msg.norm)) : 0.5;
        this.spawnToneBurst(1480 + norm * 520, 0.036, 0.010, 0, 0);
      } else if (msg.type === 'theme-shutter') {
        if (!this.active || this.scopeActive) return;
        const isPhosphor = Boolean(msg.isPhosphor);
        this.spawnSweep(isPhosphor ? 95 : 165, isPhosphor ? 165 : 88, 0.026, 0.068, 0.3);
      } else if (msg.type === 'metric-shift') {
        if (!this.active || this.scopeActive) return;
        const f1 = typeof msg.f1 === 'number' && Number.isFinite(msg.f1) ? msg.f1 : 330;
        const f2 = typeof msg.f2 === 'number' && Number.isFinite(msg.f2) ? msg.f2 : 495;
        this.spawnToneBurst(f1, 0.045, 0.022, 0, -0.2);
        this.spawnToneBurst(f2, 0.045, 0.026, Math.round(0.018 * sampleRate), 0.2);
      } else if (msg.type === 'drawer-detent') {
        if (!this.active || this.scopeActive) return;
        const open = Boolean(msg.open);
        this.spawnNoiseBurst(open ? 2200 : 1400, 0.012, 0.035, 0);
      } else if (msg.type === 'warp-flyby') {
        if (!this.active || this.scopeActive) return;
        const dur = typeof msg.duration === 'number' && Number.isFinite(msg.duration) ? msg.duration : 0.45;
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

  tauDecay(tauSec) {
    return Math.exp(-1 / (Math.max(0.0002, tauSec) * sampleRate));
  }

  poleAlpha(fcHz) {
    return 1 - Math.exp((-2 * Math.PI * Math.max(1, fcHz)) / sampleRate);
  }

  nextNoise() {
    let x = this.noiseSeed | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.noiseSeed = x;
    return ((x >>> 0) / 0xffffffff) * 2 - 1;
  }

  spawnToneBurst(freq, env, tauSec, delaySamples, pan) {
    const angle = (Math.max(-1, Math.min(1, pan)) + 1) * 0.25 * Math.PI;
    this.microVoices.push({
      kind: 'tone',
      freq,
      phase: 0,
      env,
      decay: this.tauDecay(tauSec * 0.35),
      delay: Math.max(0, delaySamples | 0),
      panL: Math.cos(angle) * 1.15,
      panR: Math.sin(angle) * 1.15,
      lp: 0,
      alpha: 1,
    });
    if (this.microVoices.length > 20) {
      this.microVoices.shift();
    }
  }

  spawnNoiseBurst(fcHz, durSec, env, pan) {
    const angle = (Math.max(-1, Math.min(1, pan)) + 1) * 0.25 * Math.PI;
    this.microVoices.push({
      kind: 'noise',
      freq: fcHz,
      phase: 0,
      env,
      decay: this.tauDecay(durSec * 0.32),
      delay: 0,
      panL: Math.cos(angle) * 1.15,
      panR: Math.sin(angle) * 1.15,
      lp: 0,
      alpha: this.poleAlpha(fcHz),
    });
    if (this.microVoices.length > 20) {
      this.microVoices.shift();
    }
  }

  spawnSweep(startFreq, endFreq, durSec, env, harmonic2) {
    this.sweepVoices.push({
      startFreq,
      endFreq,
      durSec: Math.max(0.015, durSec),
      age: 0,
      phase: 0,
      phase2: 0,
      env,
      harmonic2,
    });
    if (this.sweepVoices.length > 6) {
      this.sweepVoices.shift();
    }
  }

  spawnKarplusStrong(freq, pan) {
    const clampedFreq = Math.max(120, Math.min(1400, freq));
    // Account for 0.5-sample phase lag of 2-point loop LPF via fractional allpass filter
    const exactDelay = sampleRate / clampedFreq - 0.5;
    const N = Math.max(8, Math.floor(exactDelay));
    const frac = Math.max(0.0, Math.min(0.999, exactDelay - N));
    const apCoeff = (1 - frac) / (1 + frac);
    const loopLoss = Math.exp(-1.0 / (1.8 * clampedFreq)); // 1.8s decay at any sampleRate

    const buf = new Float32Array(N);
    let prev = 0;
    for (let i = 0; i < N; i++) {
      const n = this.nextNoise();
      prev = prev * 0.30 + n * 0.70;
      buf[i] = prev * 0.88;
    }

    // Smooth voice stealing (5ms fade on quietest active voice if at 4-voice cap)
    let activeNonStealing = 0;
    let quietest = null;
    for (const v of this.ksVoices) {
      if (!v.stealing) {
        activeNonStealing += 1;
        if (!quietest || v.lastOut < quietest.lastOut) {
          quietest = v;
        }
      }
    }
    if (activeNonStealing >= 4 && quietest) {
      quietest.stealing = true;
    }

    const angle = (pan + 1) * 0.25 * Math.PI;
    this.ksVoices.push({
      buf,
      idx: 0,
      prevSample: 0,
      apCoeff,
      apPrevIn: 0,
      apPrevOut: 0,
      loopLoss,
      lastOut: 0.5,
      panL: Math.cos(angle) * 1.15,
      panR: Math.sin(angle) * 1.15,
      age: 0,
      stealing: false,
      stealGain: 1.0,
    });
  }

  stepScopeSample(sr, twoPiOverSr) {
    // Smooth pointer coordinates & Lissajous ratio transitions per sample (zero zipper)
    const ptrSlew = this.poleAlpha(24.0);
    this.scopePtrXSlew += (this.scopePtrX - this.scopePtrXSlew) * ptrSlew;
    this.scopePtrYSlew += (this.scopePtrY - this.scopePtrYSlew) * ptrSlew;

    let rawL = 0;
    let rawR = 0;

    if (this.scopeMode === 'lorenz') {
      const rho = 28.0 + this.scopePtrXSlew * 6.0;
      const sigma = 10.0;
      const beta = 8.0 / 3.0;
      const dt = (24.0 + (this.scopePtrYSlew + 1) * 8.0) / sr;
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
      const tilt = this.scopePtrYSlew * 0.45;
      rawL = Math.max(-0.92, Math.min(0.92, this.lorenz.x / 24.0));
      rawR = Math.max(
        -0.92,
        Math.min(0.92, ((this.lorenz.z - 25.0) * Math.cos(tilt) + this.lorenz.y * Math.sin(tilt)) / 26.0)
      );
    } else if (this.scopeMode === 'thomas') {
      const b = Math.max(0.12, Math.min(0.24, 0.188 - this.scopePtrXSlew * 0.04));
      const dt = (220.0 + this.scopePtrYSlew * 65.0) / sr;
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
      const rot = this.scopePtrYSlew * 0.6;
      const u = this.thomas.x * Math.cos(rot) - this.thomas.z * Math.sin(rot);
      const v = this.thomas.y;
      rawL = Math.max(-0.92, Math.min(0.92, u / 4.2));
      rawR = Math.max(-0.92, Math.min(0.92, v / 4.2));
    } else {
      const ratios = [1.5, 4 / 3, 5 / 4, 2.0, 5 / 3];
      const rIdx = Math.max(
        0,
        Math.min(ratios.length - 1, Math.floor(((this.scopePtrXSlew + 1) * 0.5) * ratios.length))
      );
      this.lissRatioSlew += (ratios[rIdx] - this.lissRatioSlew) * this.poleAlpha(16.0);
      const f0 = 110.0;
      const f1 = f0 * this.lissRatioSlew + this.scopePtrYSlew * 0.65;
      this.lissPhase1 += f0 * twoPiOverSr;
      this.lissPhase2 += f1 * twoPiOverSr;
      if (this.lissPhase1 > Math.PI * 2) this.lissPhase1 -= Math.PI * 2;
      if (this.lissPhase2 > Math.PI * 2) this.lissPhase2 -= Math.PI * 2;
      rawL = Math.sin(this.lissPhase1) * 0.72;
      rawR = Math.sin(this.lissPhase2) * 0.72;
    }

    // 5 Hz DC blocker keeps Lorenz & Thomas XY portraits geometrically centered & faithful
    const hpL = rawL - this.scopeDcInL + this.dc5Alpha * this.scopeDcOutL;
    this.scopeDcInL = rawL;
    this.scopeDcOutL = hpL;
    const hpR = rawR - this.scopeDcInR + this.dc5Alpha * this.scopeDcOutR;
    this.scopeDcInR = rawR;
    this.scopeDcOutR = hpR;
    return [Math.tanh(hpL * 0.85) * 0.24, Math.tanh(hpR * 0.85) * 0.24];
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

    const ch1GainSlew = this.poleAlpha(18.0);
    const ch1SettleFade = 0.45;
    const archGainSlew = this.poleAlpha(12.0);
    const archBpLoAlpha = this.poleAlpha(480.0);
    const archBpHiAlpha = this.poleAlpha(2600.0);
    const orbitAttack = this.poleAlpha(32.0);
    const orbitDecay = this.poleAlpha(12.0);
    const orbitLpAlpha = this.poleAlpha(1100.0);
    const warpAttack = this.poleAlpha(24.0);
    const warpDecay = this.poleAlpha(8.0);

    for (let i = 0; i < mainL.length; i++) {
      this.smoothedVelocity += (this.targetVelocity - this.smoothedVelocity) * this.velSlew;

      // 20ms smooth crossfade between Precision Instrument and XY Oscilloscope Mode
      if (this.scopeActive && this.scopeMix < 1.0) {
        this.scopeMix = Math.min(1.0, this.scopeMix + this.scopeRampStep);
        if (this.scopeMix >= 1.0) {
          this.ch1Gain = 0;
          this.geigerClicks = [];
          this.ksVoices = [];
          this.microVoices = [];
          this.sweepVoices = [];
        }
      } else if (!this.scopeActive && this.scopeMix > 0.0) {
        this.scopeMix = Math.max(0.0, this.scopeMix - this.scopeRampStep);
      }

      let scopeL = 0;
      let scopeR = 0;
      if (this.scopeMix > 0.0) {
        [scopeL, scopeR] = this.stepScopeSample(sr, twoPiOverSr);
      }

      const navActive = this.active && this.scopeMix < 1.0;
      const targetMaster = navActive ? 1.0 : 0.0;
      this.masterGain += (targetMaster - this.masterGain) * this.masterSlew;

      let instrL = 0;
      let instrR = 0;
      let outWarpSample = 0;

      if (this.masterGain > 1e-5) {
        let mixL = 0;
        let mixR = 0;

        // ---------------------------------------------------------------------
        // Chamber 1 (Z in [-750, 0]): Acoustic Anamorphosis 3-partial chord
        // ---------------------------------------------------------------------
        const inCh1 = this.cameraZ >= -750;
        if (this.smoothedVelocity > 8 && inCh1) {
          this.ch1SettleTimer = 1.15;
        } else if (this.ch1SettleTimer > 0) {
          this.ch1SettleTimer = Math.max(0, this.ch1SettleTimer - dt);
        }
        const ch1Target =
          inCh1 && this.ch1SettleTimer > 0
            ? 0.062 * Math.min(1.0, this.ch1SettleTimer / ch1SettleFade)
            : 0.0;
        this.ch1Gain += (ch1Target - this.ch1Gain) * ch1GainSlew;
        const detuneTarget = Math.min(1.0, Math.abs(this.cameraZ) / 750);
        this.ch1DetuneSlew += (detuneTarget - this.ch1DetuneSlew) * this.ch1DetuneAlpha;

        if (this.ch1Gain > 1e-5) {
          const f0 = 220.0;
          const f1 = f0 * 1.5 + this.ch1DetuneSlew * 8.5;
          const f2 = f0 * 2.0 - this.ch1DetuneSlew * 11.0;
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

        // ---------------------------------------------------------------------
        // Chamber 2 (Z in [-2950, -1100]): Geiger-Counter Decryption (per-voice HPF)
        // ---------------------------------------------------------------------
        const inCh2 = this.cameraZ <= -1100 && this.cameraZ >= -2950;
        if (inCh2 && this.smoothedVelocity > 18) {
          this.geigerCooldown -= dt;
          if (this.geigerCooldown <= 0) {
            const speedNorm = Math.min(1.0, (this.smoothedVelocity - 18) / 1600);
            this.geigerCooldown = 0.095 - speedNorm * 0.06;
            const pan = this.nextNoise() * 0.45;
            this.geigerClicks.push({
              env: 0.095,
              phase: 0,
              pan,
              hpPrevIn: 0,
              hpPrevOut: 0,
              decay: this.tauDecay(0.0012),
            });
            if (this.geigerClicks.length > 6) this.geigerClicks.shift();
          }
        } else {
          this.geigerCooldown = 0;
        }

        const geigerHpAlpha = Math.exp((-2 * Math.PI * 2400.0) / sr);
        for (let g = this.geigerClicks.length - 1; g >= 0; g--) {
          const c = this.geigerClicks[g];
          c.phase += 3600 * twoPiOverSr;
          const clickSample = (Math.sin(c.phase) * 0.6 + this.nextNoise() * 0.4) * c.env;
          const hp = clickSample - c.hpPrevIn + geigerHpAlpha * c.hpPrevOut;
          c.hpPrevIn = clickSample;
          c.hpPrevOut = hp;
          mixL += hp * (1 - c.pan * 0.5);
          mixR += hp * (1 + c.pan * 0.5);
          c.env *= c.decay;
          if (c.env < 0.0004) {
            this.geigerClicks.splice(g, 1);
          }
        }

        // ---------------------------------------------------------------------
        // Chamber 3 (Z in [-5400, -3200]): Pitch-Accurate Fractional Karplus-Strong
        // ---------------------------------------------------------------------
        for (let k = this.ksVoices.length - 1; k >= 0; k--) {
          const v = this.ksVoices[k];
          const len = v.buf.length;
          const delayed = v.buf[v.idx];
          const nextIdx = (v.idx + 1) % len;
          // 2-point loop LPF + allpass fractional phase compensation
          const lpOut = (delayed + v.prevSample) * 0.5 * v.loopLoss;
          v.prevSample = delayed;
          const apOut = v.apCoeff * (lpOut - v.apPrevOut) + v.apPrevIn;
          v.apPrevIn = lpOut;
          v.apPrevOut = apOut;
          v.buf[v.idx] = apOut;
          v.idx = nextIdx;
          v.age += dt;

          if (v.stealing) {
            v.stealGain = Math.max(0, v.stealGain - this.stealFadeRate);
          }
          const gSample = delayed * 0.16 * v.stealGain;
          mixL += gSample * v.panL;
          mixR += gSample * v.panR;
          v.lastOut = v.lastOut * 0.99 + Math.abs(delayed) * 0.01;
          if ((v.stealing && v.stealGain <= 0.0001) || (v.age > 0.14 && v.lastOut < 0.00015)) {
            this.ksVoices.splice(k, 1);
          }
        }

        // ---------------------------------------------------------------------
        // Chamber 4 (Z in [-7800, -5800]): Velocity-Gated Helical Air Shimmer
        // ---------------------------------------------------------------------
        const inCh4 = this.cameraZ <= -5800 && this.cameraZ >= -7800;
        const archTarget =
          inCh4 && this.smoothedVelocity > 15
            ? Math.min(1.0, (this.smoothedVelocity - 15) / 2200) * 0.042
            : 0.0;
        this.archGain += (archTarget - this.archGain) * archGainSlew;
        if (this.archGain > 1e-5) {
          const nL = this.nextNoise();
          const nR = this.nextNoise();
          this.archBpLpL += (nL - this.archBpLpL) * archBpHiAlpha;
          this.archBpHpL += (this.archBpLpL - this.archBpHpL) * archBpLoAlpha;
          this.archBpLpR += (nR - this.archBpLpR) * archBpHiAlpha;
          this.archBpHpR += (this.archBpLpR - this.archBpHpR) * archBpLoAlpha;
          mixL += (this.archBpLpL - this.archBpHpL) * this.archGain;
          mixR += (this.archBpLpR - this.archBpHpR) * this.archGain;
        } else {
          this.archGain = 0;
        }

        // ---------------------------------------------------------------------
        // 3D Orbit Gimbal Air Whisper (snaps cleanly to 0.0 when pointer pauses)
        // ---------------------------------------------------------------------
        if (this.orbitIdleTimer > 0) {
          this.orbitIdleTimer = Math.max(0, this.orbitIdleTimer - dt);
          if (this.orbitIdleTimer <= 0) {
            this.orbitTargetVel = 0;
          }
        }
        const orbitAlpha = this.orbitTargetVel > this.orbitSmoothedVel ? orbitAttack : orbitDecay;
        this.orbitSmoothedVel += (this.orbitTargetVel - this.orbitSmoothedVel) * orbitAlpha;
        if (this.orbitSmoothedVel > 1e-4) {
          this.orbitLpL += (this.nextNoise() - this.orbitLpL) * orbitLpAlpha;
          this.orbitLpR += (this.nextNoise() - this.orbitLpR) * orbitLpAlpha;
          const og = this.orbitSmoothedVel * 0.022;
          mixL += this.orbitLpL * og;
          mixR += this.orbitLpR * og;
        } else {
          this.orbitSmoothedVel = 0;
        }

        // ---------------------------------------------------------------------
        // Enriched Sonar Ping (52-80 Hz + 2nd/3rd harmonics + 1.8 kHz 4ms transient)
        // ---------------------------------------------------------------------
        const pulseDecay = this.tauDecay(0.45);
        const transientDecay = this.tauDecay(0.0018);
        for (let p = this.pulses.length - 1; p >= 0; p--) {
          const pulse = this.pulses[p];
          const pitch = 52 + 28 * Math.exp(-pulse.age * 3.5);
          pulse.phase += pitch * twoPiOverSr;
          pulse.phase2 += pitch * 2.0 * twoPiOverSr;
          pulse.phase3 += pitch * 3.0 * twoPiOverSr;
          pulse.transientPhase += 1800 * twoPiOverSr;
          const body =
            (Math.sin(pulse.phase) * 0.58 +
              Math.sin(pulse.phase2) * 0.28 +
              Math.sin(pulse.phase3) * 0.14) *
            pulse.env;
          const click = Math.sin(pulse.transientPhase) * pulse.transientEnv;
          const totalP = body + click;
          mixL += totalP;
          mixR += totalP;
          pulse.env *= pulseDecay;
          pulse.transientEnv *= transientDecay;
          pulse.age += dt;
          if (pulse.env < 0.0002 && pulse.transientEnv < 0.0002) {
            this.pulses.splice(p, 1);
          }
        }

        // ---------------------------------------------------------------------
        // Micro UI Voices (< 35ms) & Harmonic Sweeps (Wake / Portal / Shutter)
        // ---------------------------------------------------------------------
        for (let m = this.microVoices.length - 1; m >= 0; m--) {
          const mv = this.microVoices[m];
          if (mv.delay > 0) {
            mv.delay -= 1;
            continue;
          }
          let s = 0;
          if (mv.kind === 'tone') {
            mv.phase += mv.freq * twoPiOverSr;
            if (mv.phase > Math.PI * 2) mv.phase -= Math.PI * 2;
            s = Math.sin(mv.phase) * mv.env;
          } else {
            mv.lp += (this.nextNoise() - mv.lp) * mv.alpha;
            s = mv.lp * mv.env;
          }
          mixL += s * mv.panL;
          mixR += s * mv.panR;
          mv.env *= mv.decay;
          if (mv.env < 0.0002) {
            this.microVoices.splice(m, 1);
          }
        }

        for (let w = this.sweepVoices.length - 1; w >= 0; w--) {
          const sw = this.sweepVoices[w];
          const progress = Math.min(1.0, sw.age / sw.durSec);
          const freq = sw.startFreq + (sw.endFreq - sw.startFreq) * progress;
          sw.phase += freq * twoPiOverSr;
          sw.phase2 += freq * 1.5 * twoPiOverSr;
          if (sw.phase > Math.PI * 2) sw.phase -= Math.PI * 2;
          if (sw.phase2 > Math.PI * 2) sw.phase2 -= Math.PI * 2;
          const amp = sw.env * Math.sin(Math.PI * Math.pow(progress, 0.45));
          const val = (Math.sin(sw.phase) + Math.sin(sw.phase2) * sw.harmonic2) * amp;
          mixL += val;
          mixR += val;
          sw.age += dt;
          if (sw.age >= sw.durSec) {
            this.sweepVoices.splice(w, 1);
          }
        }

        const rawOutL = mixL * this.masterGain;
        const rawOutR = mixR * this.masterGain;

        // 20 Hz DC blocker on Precision Instrument Output 0
        const dcL = rawOutL - this.out0DcInL + this.dc20Alpha * this.out0DcOutL;
        this.out0DcInL = rawOutL;
        this.out0DcOutL = dcL;
        const dcR = rawOutR - this.out0DcInR + this.dc20Alpha * this.out0DcOutR;
        this.out0DcInR = rawOutR;
        this.out0DcOutR = dcR;

        instrL = Math.tanh(dcL);
        instrR = Math.tanh(dcR);

        // ---------------------------------------------------------------------
        // Output 1: High-Speed HRTF Warp Fly-By bus (strictly |vel| >= 900)
        // ---------------------------------------------------------------------
        if (this.warpBurstTimer > 0) {
          this.warpBurstTimer = Math.max(0, this.warpBurstTimer - dt);
        }
        const warpSpeedNorm =
          this.smoothedVelocity >= 900
            ? Math.min(1.0, (this.smoothedVelocity - 900) / 3400)
            : 0.0;
        const burstNorm =
          this.warpBurstTimer > 0 ? Math.min(1.0, this.warpBurstTimer / 0.25) * 0.72 : 0.0;
        const warpTarget = Math.max(warpSpeedNorm, burstNorm);
        const wSlew = warpTarget > this.warpGain ? warpAttack : warpDecay;
        this.warpGain += (warpTarget - this.warpGain) * wSlew;

        if (this.warpGain > 1e-4) {
          const cutoffHz = 240 + this.warpGain * 2200;
          const wAlpha = this.poleAlpha(cutoffHz);
          const n = this.nextNoise();
          this.warpLp1 += (n - this.warpLp1) * wAlpha;
          this.warpLp2 += (this.warpLp1 - this.warpLp2) * wAlpha;
          const rawW = this.warpLp2 * this.warpGain * 0.14 * this.masterGain;
          const dcWL = rawW - this.out1DcInL + this.dc20Alpha * this.out1DcOutL;
          this.out1DcInL = rawW;
          this.out1DcOutL = dcWL;
          outWarpSample = Math.tanh(dcWL);
        } else {
          this.warpGain = 0;
          outWarpSample = 0;
        }
      } else {
        this.masterGain = 0;
        this.warpGain = 0;
      }

      const finalL = instrL * (1.0 - this.scopeMix) + scopeL * this.scopeMix;
      const finalR = instrR * (1.0 - this.scopeMix) + scopeR * this.scopeMix;
      mainL[i] = finalL;
      if (mainR) mainR[i] = finalR;
      if (warpL) warpL[i] = outWarpSample * (1.0 - this.scopeMix);
      if (warpR) warpR[i] = outWarpSample * (1.0 - this.scopeMix);
    }

    return true;
  }
}

registerProcessor('z-synth-processor', ZSynthProcessor);

class ZSynthProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.active = false;
    this.masterGain = 0;
    this.targetVelocity = 0;
    this.smoothedVelocity = 0;
    this.noiseSeed = 0x13579bdf;
    this.lp1 = 0;
    this.lp2 = 0;
    this.voices = [];
    this.pulses = [];
    this.ticks = [];

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'state') {
        this.active = Boolean(msg.active);
        if (typeof msg.velocity === 'number' && Number.isFinite(msg.velocity)) {
          this.targetVelocity = Math.min(8000, Math.abs(msg.velocity));
        }
      } else if (msg.type === 'chime') {
        const baseFreq =
          typeof msg.freq === 'number' && Number.isFinite(msg.freq) ? msg.freq : 528;
        const gain =
          typeof msg.gain === 'number' && Number.isFinite(msg.gain) ? msg.gain : 0.055;
        // Crystalline triad harmonics (fundamental, fifth, octave)
        this.voices.push(
          { freq: baseFreq, phase: 0, env: gain, decay: 0.99982 },
          { freq: baseFreq * 1.5, phase: 0, env: gain * 0.55, decay: 0.99978 },
          { freq: baseFreq * 2.0, phase: 0, env: gain * 0.35, decay: 0.99974 }
        );
        if (this.voices.length > 18) {
          this.voices.splice(0, this.voices.length - 18);
        }
      } else if (msg.type === 'pulse') {
        this.pulses.push({
          phase: 0,
          overtonePhase: 0,
          freq: 78,
          env: 0.14,
          age: 0,
        });
        if (this.pulses.length > 4) {
          this.pulses.shift();
        }
      } else if (msg.type === 'tick') {
        this.ticks.push({
          phase: 0,
          freq: 1850,
          env: 0.055,
        });
        if (this.ticks.length > 6) {
          this.ticks.shift();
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

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const ch0 = output[0];
    const ch1 = output[1] || null;
    const sr = sampleRate;
    const twoPiOverSr = (Math.PI * 2) / sr;
    const targetMaster = this.active ? 1.0 : 0.0;

    for (let i = 0; i < ch0.length; i++) {
      this.masterGain += (targetMaster - this.masterGain) * 0.0025;
      this.smoothedVelocity += (this.targetVelocity - this.smoothedVelocity) * 0.0018;

      // 1. 2-pole low-pass filtered noise whoosh proportional to |scroll_velocity|
      const velNorm = Math.min(1.0, this.smoothedVelocity / 2800);
      const cutoffHz = 120 + velNorm * 1450;
      const alpha = Math.min(0.45, twoPiOverSr * cutoffHz);
      const rawNoise = this.nextNoise();
      this.lp1 += (rawNoise - this.lp1) * alpha;
      this.lp2 += (this.lp1 - this.lp2) * alpha;
      const whoosh = this.lp2 * (0.008 + velNorm * 0.085);

      // 2. Crystalline chamber focal chime voices
      let chimeSum = 0;
      for (let v = this.voices.length - 1; v >= 0; v--) {
        const voice = this.voices[v];
        voice.phase += voice.freq * twoPiOverSr;
        if (voice.phase > Math.PI * 2) voice.phase -= Math.PI * 2;
        chimeSum += Math.sin(voice.phase) * voice.env;
        voice.env *= voice.decay;
        if (voice.env < 0.00015) {
          this.voices.splice(v, 1);
        }
      }

      // 3. Deep resonant LiDAR sonar harmonic ping
      let pulseSum = 0;
      for (let p = this.pulses.length - 1; p >= 0; p--) {
        const pulse = this.pulses[p];
        const pitch = 52 + 28 * Math.exp(-pulse.age * 3.5);
        pulse.phase += pitch * twoPiOverSr;
        pulse.overtonePhase += pitch * 3.0 * twoPiOverSr;
        const body = Math.sin(pulse.phase) * 0.8 + Math.sin(pulse.overtonePhase) * 0.2;
        pulseSum += body * pulse.env;
        pulse.env *= 0.99989;
        pulse.age += 1 / sr;
        if (pulse.env < 0.0002) {
          this.pulses.splice(p, 1);
        }
      }

      // 4. High-Q 1000-unit Vernier calibration detent ticks
      let tickSum = 0;
      for (let t = this.ticks.length - 1; t >= 0; t--) {
        const tick = this.ticks[t];
        tick.phase += tick.freq * twoPiOverSr;
        tickSum += Math.sin(tick.phase) * tick.env;
        tick.env *= 0.9968;
        if (tick.env < 0.00025) {
          this.ticks.splice(t, 1);
        }
      }

      const mixed = Math.tanh((whoosh + chimeSum + pulseSum + tickSum) * this.masterGain);
      ch0[i] = mixed;
      if (ch1) {
        ch1[i] = mixed;
      }
    }

    return true;
  }
}

registerProcessor('z-synth-processor', ZSynthProcessor);

import type { CanvasStats, MetricMode } from '@z-canvas/sdk';

export type ScopeMode = 'lissajous' | 'lorenz' | 'thomas';

const KARPLUS_STRONG_PITCHES = [293.66, 329.63, 440.0, 587.33, 659.25];
const HRTF_ARC_RADIUS = 1.6;

export interface SpatialAudioController {
  isEnabled: () => boolean;
  isScopeActive: () => boolean;
  setEnabled: (enabled: boolean) => Promise<boolean>;
  toggle: () => Promise<boolean>;
  updateFromStats: (stats: CanvasStats) => void;
  pluckWire: (tierIndex: number, pan?: number) => void;
  triggerPulse: () => void;
  triggerWarpFlyBy: (direction?: -1 | 1, durationSec?: number) => void;
  playWake: () => void;
  playPaperTick: () => void;
  playDossierUnfold: () => void;
  playDossierFold: () => void;
  playPortalSeal: (entering: boolean) => void;
  playArchivePip: (z: number) => void;
  playSpecimenExtract: () => void;
  playKeycapTick: () => void;
  playTerminalChirp: () => void;
  updateOrbitVelocity: (angVel: number) => void;
  playVernierRatchet: (norm: number) => void;
  playThemeShutter: (isPhosphor: boolean) => void;
  playMetricShift: (mode: MetricMode) => void;
  playDrawerDetent: (open: boolean) => void;
  setScopeActive: (active: boolean, mode?: ScopeMode) => Promise<boolean>;
  setScopeMode: (mode: ScopeMode) => void;
  setScopePointer: (nx: number, ny: number) => void;
  readScopeSamples: (leftOut: Float32Array<ArrayBuffer>, rightOut: Float32Array<ArrayBuffer>) => boolean;
  destroy: () => void;
}

export function createSpatialAudioController(): SpatialAudioController {
  let userEnabled = false;
  let scopeActive = false;
  let scopeMode: ScopeMode = 'lissajous';

  let ctx: AudioContext | null = null;
  let workletNode: AudioWorkletNode | null = null;
  let mainGain: GainNode | null = null;
  let warpGain: GainNode | null = null;
  let masterCompressor: DynamicsCompressorNode | null = null;
  let panner: PannerNode | null = null;
  let analyserL: AnalyserNode | null = null;
  let analyserR: AnalyserNode | null = null;
  let initializing: Promise<boolean> | null = null;

  let prevCameraZ: number | null = null;
  let prevStatsMs: number | null = null;
  let prevKilometerBucket: number | null = null;
  let warpSweepAz = 0;
  let pluckCycleIdx = 0;
  let lastArchivePipMs = 0;
  let lastVernierMs = 0;

  const postToWorklet = (payload: Record<string, unknown>): void => {
    try {
      workletNode?.port.postMessage(payload);
    } catch {
      // Ignore worklet messaging errors while shutting down
    }
  };

  const canPlayNav = (): boolean => Boolean(userEnabled && !scopeActive && workletNode);

  const ensureWorklet = async (): Promise<boolean> => {
    if (workletNode && ctx) {
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => undefined);
      }
      return true;
    }
    if (initializing) return initializing;

    initializing = (async () => {
      if (typeof window === 'undefined') return false;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;

      try {
        ctx = new AudioCtx({ latencyHint: 'interactive' });
        if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') {
          await ctx.close().catch(() => undefined);
          ctx = null;
          return false;
        }
        const synthUrl = new URL('./z-synth-processor.js', window.location.href).href;
        await ctx.audioWorklet.addModule(synthUrl);

        workletNode = new AudioWorkletNode(ctx, 'z-synth-processor', {
          numberOfInputs: 0,
          numberOfOutputs: 2,
          outputChannelCount: [2, 2],
        });

        // Master safety limiter before ctx.destination
        masterCompressor = ctx.createDynamicsCompressor();
        masterCompressor.threshold.value = -6;
        masterCompressor.knee.value = 6;
        masterCompressor.ratio.value = 8;
        masterCompressor.attack.value = 0.003;
        masterCompressor.release.value = 0.08;
        masterCompressor.connect(ctx.destination);

        // Output 0: Main Precision Instrument + Dual-Channel XY Scope Analyser tap
        mainGain = ctx.createGain();
        mainGain.gain.value = 1.0;

        const splitter = ctx.createChannelSplitter(2);
        analyserL = ctx.createAnalyser();
        analyserL.fftSize = 1024;
        analyserL.smoothingTimeConstant = 0.0;

        analyserR = ctx.createAnalyser();
        analyserR.fftSize = 1024;
        analyserR.smoothingTimeConstant = 0.0;

        workletNode.connect(mainGain, 0, 0);
        mainGain.connect(masterCompressor);
        workletNode.connect(splitter, 0, 0);
        splitter.connect(analyserL, 0);
        splitter.connect(analyserR, 1);

        // Output 1: Dedicated High-Speed HRTF Warp Fly-By bus on constant r = 1.6 arc
        panner = ctx.createPanner();
        panner.panningModel = 'HRTF';
        panner.distanceModel = 'inverse';
        panner.refDistance = 1;
        panner.maxDistance = 20;
        panner.rolloffFactor = 1;
        panner.positionX.value = 0;
        panner.positionY.value = 0;
        panner.positionZ.value = -HRTF_ARC_RADIUS;

        warpGain = ctx.createGain();
        warpGain.gain.value = 1.0;

        workletNode.connect(panner, 1, 0);
        panner.connect(warpGain);
        warpGain.connect(masterCompressor);

        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => undefined);
        }
        return true;
      } catch {
        if (ctx) {
          await ctx.close().catch(() => undefined);
          ctx = null;
        }
        workletNode = null;
        mainGain = null;
        warpGain = null;
        masterCompressor = null;
        panner = null;
        analyserL = null;
        analyserR = null;
        return false;
      } finally {
        initializing = null;
      }
    })();

    return initializing;
  };

  const syncContextActivity = async (): Promise<void> => {
    const shouldRun = userEnabled || scopeActive;
    if (!shouldRun) {
      postToWorklet({ type: 'state', active: false, cameraZ: prevCameraZ ?? 0, velocity: 0 });
      postToWorklet({ type: 'scope', active: false, mode: scopeMode });
      if (ctx && ctx.state === 'running') {
        await ctx.suspend().catch(() => undefined);
      }
      return;
    }

    if (ctx && ctx.state === 'suspended') {
      await ctx.resume().catch(() => undefined);
    }
    postToWorklet({ type: 'scope', active: scopeActive, mode: scopeMode });
    postToWorklet({
      type: 'state',
      active: userEnabled && !scopeActive,
      cameraZ: prevCameraZ ?? 0,
      velocity: 0,
    });
  };

  return {
    isEnabled: () => userEnabled,
    isScopeActive: () => scopeActive,

    async setEnabled(next: boolean): Promise<boolean> {
      if (!next) {
        userEnabled = false;
        await syncContextActivity();
        return false;
      }

      const ready = await ensureWorklet();
      if (!ready) {
        userEnabled = false;
        return false;
      }
      userEnabled = true;
      await syncContextActivity();
      if (!scopeActive) {
        postToWorklet({ type: 'wake' });
      }
      return true;
    },

    async toggle(): Promise<boolean> {
      return this.setEnabled(!userEnabled);
    },

    updateFromStats(stats: CanvasStats): void {
      const now = performance.now();
      let velocity = 0;
      let dtSec = 0.016;
      if (prevCameraZ !== null && prevStatsMs !== null) {
        dtSec = Math.max(0.004, Math.min(0.1, (now - prevStatsMs) / 1000));
        velocity = (stats.cameraZ - prevCameraZ) / dtSec;
      }
      prevCameraZ = stats.cameraZ;
      prevStatsMs = now;

      const kmBucket = Math.floor(stats.cameraZ / -1000);
      const crossedKilometer = prevKilometerBucket !== null && kmBucket !== prevKilometerBucket;
      prevKilometerBucket = kmBucket;

      if (!canPlayNav()) return;

      postToWorklet({
        type: 'state',
        active: true,
        cameraZ: stats.cameraZ,
        velocity,
      });

      if (crossedKilometer && Math.abs(velocity) > 20) {
        postToWorklet({ type: 'tick' });
      }

      // Frame-rate independent constant-radius lateral HRTF arc during high-speed scroll
      if (panner && ctx && Math.abs(velocity) >= 900) {
        const dir = velocity < 0 ? -1 : 1;
        warpSweepAz += dir * Math.min(4.2, Math.abs(velocity) / 950) * dtSec;
        const arcX = HRTF_ARC_RADIUS * Math.sin(warpSweepAz);
        const arcZ = -HRTF_ARC_RADIUS * Math.cos(warpSweepAz);
        const t = ctx.currentTime;
        panner.positionX.setTargetAtTime(arcX, t, 0.035);
        panner.positionZ.setTargetAtTime(arcZ, t, 0.035);
      }
    },

    pluckWire(tierIndex: number, pan = 0): void {
      if (!canPlayNav()) return;
      const baseIdx = Math.max(0, Math.min(2, tierIndex)) + (pluckCycleIdx % 3);
      pluckCycleIdx += 1;
      const freq = KARPLUS_STRONG_PITCHES[baseIdx % KARPLUS_STRONG_PITCHES.length]!;
      postToWorklet({ type: 'pluck', freq, pan });
    },

    triggerPulse(): void {
      if (!canPlayNav()) return;
      postToWorklet({ type: 'pulse' });
    },

    triggerWarpFlyBy(direction: -1 | 1 = -1, durationSec = 0.45): void {
      if (!canPlayNav() || !panner || !ctx) return;
      const t = ctx.currentTime;
      const steps = 16;
      const curveX = new Float32Array(steps);
      const curveZ = new Float32Array(steps);
      const span = Math.PI * 0.65;
      const startAz = direction < 0 ? -span * 0.5 : span * 0.5;
      const endAz = -startAz;
      for (let i = 0; i < steps; i++) {
        const u = i / (steps - 1);
        const az = startAz + (endAz - startAz) * u;
        curveX[i] = HRTF_ARC_RADIUS * Math.sin(az);
        curveZ[i] = -HRTF_ARC_RADIUS * Math.cos(az);
      }
      panner.positionX.cancelScheduledValues(t);
      panner.positionZ.cancelScheduledValues(t);
      panner.positionX.setValueCurveAtTime(curveX, t, durationSec);
      panner.positionZ.setValueCurveAtTime(curveZ, t, durationSec);
      postToWorklet({ type: 'warp-flyby', duration: durationSec });
    },

    playWake(): void {
      if (!canPlayNav()) return;
      postToWorklet({ type: 'wake' });
    },

    playPaperTick(): void {
      if (!canPlayNav()) return;
      postToWorklet({ type: 'paper-tick' });
    },

    playDossierUnfold(): void {
      if (!canPlayNav()) return;
      postToWorklet({ type: 'dossier-unfold' });
    },

    playDossierFold(): void {
      if (!canPlayNav()) return;
      postToWorklet({ type: 'dossier-fold' });
    },

    playPortalSeal(entering: boolean): void {
      if (!canPlayNav()) return;
      postToWorklet({ type: 'portal-seal', entering });
    },

    playArchivePip(z: number): void {
      if (!canPlayNav()) return;
      const now = performance.now();
      if (now - lastArchivePipMs < 84) return; // <= 12 Hz rate limit
      lastArchivePipMs = now;
      const t = Math.max(0, Math.min(1, (-z - 6000) / 1800));
      const freq = 960 + t * 720;
      const pan = (t - 0.5) * 0.6;
      postToWorklet({ type: 'archive-pip', freq, pan });
    },

    playSpecimenExtract(): void {
      if (!canPlayNav()) return;
      postToWorklet({ type: 'specimen-extract' });
    },

    playKeycapTick(): void {
      if (!canPlayNav()) return;
      postToWorklet({ type: 'keycap-tick' });
    },

    playTerminalChirp(): void {
      if (!canPlayNav()) return;
      postToWorklet({ type: 'terminal-chirp' });
    },

    updateOrbitVelocity(angVel: number): void {
      if (!canPlayNav()) return;
      postToWorklet({ type: 'orbit-vel', vel: angVel });
    },

    playVernierRatchet(norm: number): void {
      if (!canPlayNav()) return;
      const now = performance.now();
      if (now - lastVernierMs < 36) return; // <= 28 Hz fine ratchet
      lastVernierMs = now;
      postToWorklet({ type: 'vernier-ratchet', norm });
    },

    playThemeShutter(isPhosphor: boolean): void {
      if (!canPlayNav()) return;
      postToWorklet({ type: 'theme-shutter', isPhosphor });
    },

    playMetricShift(mode: MetricMode): void {
      if (!canPlayNav()) return;
      const f1 = 330;
      const f2 = mode === 'hyperbolic' ? 495 : mode === 'nil' ? 466.16 : 330;
      postToWorklet({ type: 'metric-shift', f1, f2 });
    },

    playDrawerDetent(open: boolean): void {
      if (!canPlayNav()) return;
      postToWorklet({ type: 'drawer-detent', open });
    },

    async setScopeActive(active: boolean, mode?: ScopeMode): Promise<boolean> {
      if (mode) {
        scopeMode = mode;
      }
      if (active) {
        const ready = await ensureWorklet();
        if (!ready) {
          scopeActive = false;
          return false;
        }
        scopeActive = true;
        await syncContextActivity();
        return true;
      }

      scopeActive = false;
      await syncContextActivity();
      return false;
    },

    setScopeMode(mode: ScopeMode): void {
      scopeMode = mode;
      if (workletNode) {
        postToWorklet({ type: 'scope', active: scopeActive, mode });
      }
    },

    setScopePointer(nx: number, ny: number): void {
      if (!scopeActive || !workletNode) return;
      postToWorklet({ type: 'scope-pointer', nx, ny });
    },

    readScopeSamples(
      leftOut: Float32Array<ArrayBuffer>,
      rightOut: Float32Array<ArrayBuffer>
    ): boolean {
      if (!scopeActive || !analyserL || !analyserR) return false;
      analyserL.getFloatTimeDomainData(leftOut);
      analyserR.getFloatTimeDomainData(rightOut);
      return true;
    },

    destroy(): void {
      userEnabled = false;
      scopeActive = false;
      try {
        workletNode?.disconnect();
        mainGain?.disconnect();
        warpGain?.disconnect();
        panner?.disconnect();
        masterCompressor?.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      workletNode = null;
      mainGain = null;
      warpGain = null;
      masterCompressor = null;
      panner = null;
      analyserL = null;
      analyserR = null;
      if (ctx) {
        void ctx.close().catch(() => undefined);
        ctx = null;
      }
    },
  };
}

import type { CanvasStats } from '@z-canvas/sdk';

export type ScopeMode = 'lissajous' | 'lorenz' | 'thomas';

const KARPLUS_STRONG_PITCHES = [293.66, 329.63, 440.0, 587.33, 659.25];

export interface SpatialAudioController {
  isEnabled: () => boolean;
  isScopeActive: () => boolean;
  setEnabled: (enabled: boolean) => Promise<boolean>;
  toggle: () => Promise<boolean>;
  updateFromStats: (stats: CanvasStats) => void;
  pluckWire: (tierIndex: number, pan?: number) => void;
  triggerPulse: () => void;
  triggerWarpFlyBy: (direction?: -1 | 1, durationSec?: number) => void;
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
  let panner: PannerNode | null = null;
  let analyserL: AnalyserNode | null = null;
  let analyserR: AnalyserNode | null = null;
  let initializing: Promise<boolean> | null = null;

  let prevCameraZ: number | null = null;
  let prevStatsMs: number | null = null;
  let prevKilometerBucket: number | null = null;
  let warpSweepPhase = 0;
  let pluckCycleIdx = 0;

  const postToWorklet = (payload: Record<string, unknown>): void => {
    try {
      workletNode?.port.postMessage(payload);
    } catch {
      // Ignore worklet messaging errors while shutting down
    }
  };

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
        mainGain.connect(ctx.destination);
        workletNode.connect(splitter, 0, 0);
        splitter.connect(analyserL, 0);
        splitter.connect(analyserR, 1);

        // Output 1: Dedicated High-Speed HRTF Warp Fly-By bus
        panner = ctx.createPanner();
        panner.panningModel = 'HRTF';
        panner.distanceModel = 'inverse';
        panner.refDistance = 1;
        panner.maxDistance = 20;
        panner.rolloffFactor = 1;
        panner.positionX.value = 0;
        panner.positionY.value = 0;
        panner.positionZ.value = -1.2;

        warpGain = ctx.createGain();
        warpGain.gain.value = 1.0;

        workletNode.connect(panner, 1, 0);
        panner.connect(warpGain);
        warpGain.connect(ctx.destination);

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
      return true;
    },

    async toggle(): Promise<boolean> {
      return this.setEnabled(!userEnabled);
    },

    updateFromStats(stats: CanvasStats): void {
      const now = performance.now();
      let velocity = 0;
      if (prevCameraZ !== null && prevStatsMs !== null) {
        const dtSec = Math.max(0.008, (now - prevStatsMs) / 1000);
        velocity = (stats.cameraZ - prevCameraZ) / dtSec;
      }
      prevCameraZ = stats.cameraZ;
      prevStatsMs = now;

      const kmBucket = Math.floor(stats.cameraZ / -1000);
      const crossedKilometer = prevKilometerBucket !== null && kmBucket !== prevKilometerBucket;
      prevKilometerBucket = kmBucket;

      if (!workletNode || scopeActive || !userEnabled) return;

      postToWorklet({
        type: 'state',
        active: true,
        cameraZ: stats.cameraZ,
        velocity,
      });

      if (crossedKilometer && Math.abs(velocity) > 20) {
        postToWorklet({ type: 'tick' });
      }

      // Sweep HRTF panner laterally & along Z only during high-speed warps (|vel| >= 900)
      if (panner && ctx && Math.abs(velocity) >= 900) {
        warpSweepPhase += 0.28;
        const dir = velocity < 0 ? -1 : 1;
        const panX = Math.sin(warpSweepPhase) * 2.2;
        const panZ = dir * Math.cos(warpSweepPhase) * 1.4;
        const t = ctx.currentTime;
        panner.positionX.setTargetAtTime(panX, t, 0.04);
        panner.positionZ.setTargetAtTime(panZ, t, 0.04);
      }
    },

    pluckWire(tierIndex: number, pan = 0): void {
      if (!userEnabled || scopeActive || !workletNode) return;
      const baseIdx = Math.max(0, Math.min(2, tierIndex)) + (pluckCycleIdx % 3);
      pluckCycleIdx += 1;
      const freq = KARPLUS_STRONG_PITCHES[baseIdx % KARPLUS_STRONG_PITCHES.length]!;
      postToWorklet({ type: 'pluck', freq, pan });
    },

    triggerPulse(): void {
      if (!userEnabled || scopeActive || !workletNode) return;
      postToWorklet({ type: 'pulse' });
    },

    triggerWarpFlyBy(direction: -1 | 1 = -1, durationSec = 0.45): void {
      if (!userEnabled || scopeActive || !workletNode || !panner || !ctx) return;
      const t = ctx.currentTime;
      const startX = direction < 0 ? -2.4 : 2.4;
      panner.positionX.cancelScheduledValues(t);
      panner.positionZ.cancelScheduledValues(t);
      panner.positionX.setValueAtTime(startX, t);
      panner.positionX.linearRampToValueAtTime(-startX, t + durationSec);
      panner.positionZ.setValueAtTime(direction < 0 ? 1.5 : -1.5, t);
      panner.positionZ.linearRampToValueAtTime(direction < 0 ? -1.8 : 1.8, t + durationSec);
      postToWorklet({ type: 'warp-flyby', duration: durationSec });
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

    readScopeSamples(leftOut: Float32Array<ArrayBuffer>, rightOut: Float32Array<ArrayBuffer>): boolean {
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
      } catch {
        // Ignore disconnect errors
      }
      workletNode = null;
      mainGain = null;
      warpGain = null;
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

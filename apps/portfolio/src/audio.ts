import type { CanvasStats } from '@z-canvas/sdk';
import { WAYPOINTS, type ChamberId } from './content.js';

const CHAMBER_FREQS: Record<ChamberId, number> = {
  monolith: 528,
  optics: 594,
  strata: 440,
  hyperspace: 660,
  blueprint: 495,
  noneuc: 704,
  archive: 396,
  terminal: 330,
};

export interface SpatialAudioController {
  isEnabled: () => boolean;
  setEnabled: (enabled: boolean) => Promise<boolean>;
  toggle: () => Promise<boolean>;
  updateFromStats: (stats: CanvasStats) => void;
  triggerPulse: () => void;
  destroy: () => void;
}

export function createSpatialAudioController(): SpatialAudioController {
  let enabled = false;
  let ctx: AudioContext | null = null;
  let workletNode: AudioWorkletNode | null = null;
  let initializing: Promise<boolean> | null = null;

  let prevCameraZ: number | null = null;
  let prevStatsMs: number | null = null;
  let prevKilometerBucket: number | null = null;
  let activeFocalId: ChamberId | null = 'monolith';

  const postToWorklet = (payload: Record<string, unknown>): void => {
    try {
      workletNode?.port.postMessage(payload);
    } catch {
      // Ignore worklet messaging errors if context is closing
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
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        workletNode.connect(ctx.destination);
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
        return false;
      } finally {
        initializing = null;
      }
    })();

    return initializing;
  };

  return {
    isEnabled: () => enabled,

    async setEnabled(next: boolean): Promise<boolean> {
      if (!next) {
        enabled = false;
        postToWorklet({ type: 'state', active: false, velocity: 0 });
        if (ctx && ctx.state === 'running') {
          await ctx.suspend().catch(() => undefined);
        }
        return false;
      }

      const ready = await ensureWorklet();
      if (!ready) {
        enabled = false;
        return false;
      }
      enabled = true;
      postToWorklet({ type: 'state', active: true, velocity: 0 });
      postToWorklet({ type: 'chime', freq: CHAMBER_FREQS.monolith, gain: 0.045 });
      return true;
    },

    async toggle(): Promise<boolean> {
      return this.setEnabled(!enabled);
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

      if (!enabled || !workletNode) return;

      postToWorklet({ type: 'state', active: true, velocity });
      if (crossedKilometer) {
        postToWorklet({ type: 'tick' });
      }

      // Detect chamber focal alignment to emit a subtle crystalline harmonic chime
      let aligned: (typeof WAYPOINTS)[number] | null = null;
      for (const wp of WAYPOINTS) {
        if (Math.abs(stats.cameraZ - wp.z) <= 55) {
          aligned = wp;
          break;
        }
      }
      if (aligned && aligned.id !== activeFocalId) {
        activeFocalId = aligned.id;
        postToWorklet({
          type: 'chime',
          freq: CHAMBER_FREQS[aligned.id],
          gain: 0.055,
        });
      } else if (!aligned && activeFocalId !== null) {
        const currentWp = WAYPOINTS.find((w) => w.id === activeFocalId);
        if (currentWp && Math.abs(stats.cameraZ - currentWp.z) > 130) {
          activeFocalId = null;
        }
      }
    },

    triggerPulse(): void {
      if (!enabled || !workletNode) return;
      postToWorklet({ type: 'pulse' });
    },

    destroy(): void {
      enabled = false;
      try {
        workletNode?.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      workletNode = null;
      if (ctx) {
        void ctx.close().catch(() => undefined);
        ctx = null;
      }
    },
  };
}

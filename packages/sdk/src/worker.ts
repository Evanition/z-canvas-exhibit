import {
  OP_DESTROY,
  decodeTextBuffer,
  type InitWorkerMessage,
  type MainToWorkerControlMessage,
  type WorkerToMainMessage,
} from './protocol.js';
import type { ZCanvasEngine } from './wasm/z_canvas_core.js';

interface WorkerScope {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  postMessage(message: WorkerToMainMessage, transfer?: Transferable[]): void;
  close(): void;
  requestAnimationFrame?: (cb: (time: number) => void) => number;
  cancelAnimationFrame?: (id: number) => void;
}

const workerSelf = self as unknown as WorkerScope;

let engine: ZCanvasEngine | null = null;
let rafId: number | null = null;
let rafIsTimeout = false;
let destroyed = false;
let lastFrameTime = 0;
let lastStatsTime = 0;
let lastNodeCount = -1;
let lastStrokeCount = -1;
let lastGlyphCount = -1;

const STATS_INTERVAL_MS = 66; // ~15 Hz telemetry + immediate emit on scene count changes

function scheduleFrame(cb: (time: number) => void): void {
  if (destroyed) return;
  if (typeof workerSelf.requestAnimationFrame === 'function') {
    rafIsTimeout = false;
    rafId = workerSelf.requestAnimationFrame(cb);
  } else {
    rafIsTimeout = true;
    rafId = setTimeout(() => cb(performance.now()), 16) as unknown as number;
  }
}

function cancelScheduledFrame(): void {
  if (rafId === null) return;
  if (rafIsTimeout) {
    clearTimeout(rafId);
  } else if (typeof workerSelf.cancelAnimationFrame === 'function') {
    workerSelf.cancelAnimationFrame(rafId);
  }
  rafId = null;
}

function post(msg: WorkerToMainMessage): void {
  workerSelf.postMessage(msg);
}

function renderTick(now: number): void {
  if (destroyed || !engine) return;

  const dtSec =
    lastFrameTime > 0 ? Math.min(0.1, Math.max(0.0001, (now - lastFrameTime) / 1000)) : 1 / 60;
  lastFrameTime = now;

  try {
    const stats = engine.render_frame(dtSec);
    const countsChanged =
      stats.nodeCount !== lastNodeCount ||
      stats.strokeCount !== lastStrokeCount ||
      stats.glyphCount !== lastGlyphCount;

    if (countsChanged || now - lastStatsTime >= STATS_INTERVAL_MS) {
      lastStatsTime = now;
      lastNodeCount = stats.nodeCount;
      lastStrokeCount = stats.strokeCount;
      lastGlyphCount = stats.glyphCount;
      post({
        type: 'stats',
        fps: stats.fps,
        frameTimeMs: stats.frameTimeMs,
        cameraZ: stats.cameraZ,
        originShift: stats.originShift,
        nodeCount: stats.nodeCount,
        visibleNodes: stats.visibleNodes,
        strokeCount: stats.strokeCount,
        glyphCount: stats.glyphCount,
        culledCount: stats.culledCount,
        drawCalls: stats.drawCalls,
      });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    post({
      type: 'error',
      code: 'RENDER_ERROR',
      message,
      fatal: false,
    });
  }

  scheduleFrame(renderTick);
}

async function handleInit(msg: InitWorkerMessage): Promise<void> {
  try {
    const wasm = await import('./wasm/z_canvas_core.js');
    await wasm.default();

    engine = await wasm.ZCanvasEngine.new(
      msg.canvas,
      msg.nearPlane,
      msg.farPlane,
      msg.background[0],
      msg.background[1],
      msg.background[2],
      msg.background[3],
      msg.width,
      msg.height,
      msg.dpr,
      msg.reducedMotion
    );

    if (destroyed) {
      engine.destroy?.();
      engine.free();
      engine = null;
      return;
    }

    const adapterName = typeof engine.adapter_name === 'function' ? engine.adapter_name() : undefined;
    post({
      type: 'ready',
      backend: 'webgpu',
      adapterName,
    });

    lastFrameTime = performance.now();
    scheduleFrame(renderTick);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    post({
      type: 'error',
      code: 'WEBGPU_UNSUPPORTED',
      message,
      fatal: true,
    });
  }
}

function handleDestroy(): void {
  if (destroyed) return;
  destroyed = true;
  cancelScheduledFrame();
  if (engine) {
    try {
      engine.destroy?.();
      engine.free();
    } catch {
      // Ignore cleanup errors on shutdown
    }
    engine = null;
  }
  workerSelf.close();
}

workerSelf.onmessage = (event: MessageEvent<unknown>) => {
  const data = event.data;

  if (data instanceof ArrayBuffer) {
    const packet = new Float32Array(data);
    if (!engine || destroyed) {
      if (packet.length > 0 && packet[0] === OP_DESTROY) {
        handleDestroy();
      }
      return;
    }

    const result = engine.process_command_packet(packet);
    if (result && typeof result === 'object') {
      if (result.kind === 'click') {
        post({
          type: 'node:click',
          nodeId: result.nodeId,
          x: result.x,
          y: result.y,
          z: result.z,
          screenX: result.screenX,
          screenY: result.screenY,
        });
      } else if (result.kind === 'hover') {
        post({
          type: 'node:hover',
          nodeId: result.nodeId,
          x: result.x,
          y: result.y,
          z: result.z,
          screenX: result.screenX,
          screenY: result.screenY,
        });
      } else if (result.kind === 'destroy') {
        handleDestroy();
        return;
      }
    }

    if (packet.length > 0 && packet[0] === OP_DESTROY) {
      handleDestroy();
    }
    return;
  }

  if (!data || typeof data !== 'object') return;
  const msg = data as MainToWorkerControlMessage;

  switch (msg.type) {
    case 'init':
      void handleInit(msg);
      break;
    case 'addText': {
      if (!engine || destroyed) return;
      const text = decodeTextBuffer(msg.textBuffer);
      engine.add_text(
        msg.id,
        msg.x,
        msg.y,
        msg.z,
        msg.mode,
        msg.fontSize,
        msg.color[0],
        msg.color[1],
        msg.color[2],
        msg.color[3],
        msg.focalZ,
        msg.letterSpacing,
        msg.chamberId,
        text
      );
      break;
    }
    case 'projectToScreen': {
      if (!engine || destroyed) {
        post({
          type: 'projectResult',
          requestId: msg.requestId,
          nodeId: msg.nodeId,
          x: 0,
          y: 0,
          scale: 0,
          visible: false,
        });
        return;
      }
      const pt = engine.project_node(msg.nodeId);
      post({
        type: 'projectResult',
        requestId: msg.requestId,
        nodeId: msg.nodeId,
        x: pt.x,
        y: pt.y,
        scale: pt.scale,
        visible: pt.visible,
      });
      break;
    }
  }
};

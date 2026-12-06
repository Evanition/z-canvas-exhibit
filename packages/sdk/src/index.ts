import { attachInputListeners } from './input.js';
import {
  encodeAddLinePacket,
  encodeAddNodePacket,
  encodeAddProcedural,
  encodeClearGroup,
  encodeDestroyPacket,
  encodeFlyToPacket,
  encodeSetFx,
  encodeSetOrbit,
  encodeSetPortalRoom,
  encodeSetScatterPacket,
  encodeSetTheme,
  encodeTextBuffer,
  encodeTriggerPulse,
  parseColor,
  textModeToCode,
  type AddTextWorkerMessage,
  type InitWorkerMessage,
  type ProjectToScreenWorkerMessage,
  type WorkerToMainMessage,
} from './protocol.js';
import type {
  CanvasEventMap,
  CanvasEventName,
  ColorInput,
  FlyToOptions,
  FlyToTarget,
  FxOptions,
  InfiniteCanvasOptions,
  LineConfig,
  NodeConfig,
  ProceduralConfig,
  ProjectedPoint,
  RGBA,
  TextConfig,
  ThemeMode,
} from './types.js';

export type {
  CanvasEventMap,
  CanvasEventName,
  CanvasStats,
  ColorInput,
  FlyToOptions,
  FlyToTarget,
  FxOptions,
  InfiniteCanvasOptions,
  LineConfig,
  MetricMode,
  NodeClickEvent,
  NodeConfig,
  NodePointerEvent,
  NodeShaderKind,
  ProceduralConfig,
  ProceduralKind,
  ProjectedPoint,
  RGBA,
  TextConfig,
  TextRenderMode,
  ThemeMode,
} from './types.js';

/**
 * Thrown by `InfiniteCanvas.create()` when WebGPU or OffscreenCanvas WebGPU
 * rendering is unavailable or fails adapter/device initialization.
 */
export class WebGPUUnsupportedError extends Error {
  readonly code: string;

  constructor(
    message = 'WebGPU or OffscreenCanvas rendering is unavailable in this environment.',
    code = 'WEBGPU_UNSUPPORTED'
  ) {
    super(message);
    this.name = 'WebGPUUnsupportedError';
    this.code = code;
    Object.setPrototypeOf(this, WebGPUUnsupportedError.prototype);
  }
}

type ListenerSet<K extends CanvasEventName> = Set<(payload: CanvasEventMap[K]) => void>;

export class InfiniteCanvas {
  private readonly worker: Worker;
  private readonly disposeInputs: () => void;
  private readonly listeners: { [K in CanvasEventName]: ListenerSet<K> } = {
    'node:click': new Set(),
    'node:hover': new Set(),
    stats: new Set(),
  };
  private readonly pendingProjections = new Map<
    number,
    { resolve: (point: ProjectedPoint) => void; reject: (err: Error) => void }
  >();
  private nextEntityId = 1;
  private nextRequestId = 1;
  private destroyed = false;

  private constructor(
    worker: Worker,
    canvas: HTMLCanvasElement,
    reducedMotionOverride?: boolean
  ) {
    this.worker = worker;
    this.worker.onmessage = (event: MessageEvent<WorkerToMainMessage>) => {
      this.handleWorkerMessage(event.data);
    };
    this.worker.onerror = (event: ErrorEvent) => {
      if (this.destroyed) return;
      const message =
        event?.message || 'Render worker encountered an unexpected runtime error.';
      for (const pending of this.pendingProjections.values()) {
        pending.reject(new Error(message));
      }
      this.pendingProjections.clear();
      this.destroy();
    };
    this.disposeInputs = attachInputListeners({
      canvas,
      dispatchPacket: (buf) => this.postPacket(buf),
      reducedMotionOverride,
    });
  }

  /**
   * Initialize an InfiniteCanvas instance backed by a dedicated Web Worker
   * and WebGPU OffscreenCanvas surface.
   * @throws {WebGPUUnsupportedError} When WebGPU is unsupported or adapter acquisition fails.
   */
  static async create(options: InfiniteCanvasOptions): Promise<InfiniteCanvas> {
    if (!options || !options.canvas) {
      throw new WebGPUUnsupportedError('A target HTMLCanvasElement is required.', 'INVALID_CANVAS');
    }

    const gpu =
      typeof navigator !== 'undefined'
        ? (navigator as unknown as { gpu?: { requestAdapter?: () => Promise<unknown> } }).gpu
        : undefined;

    if (!gpu || typeof gpu.requestAdapter !== 'function') {
      throw new WebGPUUnsupportedError(
        'WebGPU (navigator.gpu) is not supported in this browser.',
        'WEBGPU_UNSUPPORTED'
      );
    }

    const hasTransferControl =
      typeof options.canvas.transferControlToOffscreen === 'function' &&
      (typeof HTMLCanvasElement === 'undefined' ||
        typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function');

    if (!hasTransferControl) {
      throw new WebGPUUnsupportedError(
        'HTMLCanvasElement.transferControlToOffscreen is not supported in this browser.',
        'OFFSCREEN_UNSUPPORTED'
      );
    }

    if (typeof Worker === 'undefined') {
      throw new WebGPUUnsupportedError('Web Workers are not supported in this environment.', 'WORKER_UNSUPPORTED');
    }

    // Verify a WebGPU adapter exists before transferring control away from the <canvas>.
    let adapter: unknown = null;
    try {
      adapter = await gpu.requestAdapter();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new WebGPUUnsupportedError(`WebGPU adapter request failed: ${msg}`, 'WEBGPU_NO_ADAPTER');
    }
    if (!adapter) {
      throw new WebGPUUnsupportedError('No compatible WebGPU adapter found.', 'WEBGPU_NO_ADAPTER');
    }

    const nearPlane = options.nearPlane ?? 0.1;
    const farPlane = options.farPlane ?? 50000;
    const background: RGBA =
      options.background !== undefined ? parseColor(options.background) : [0.02, 0.02, 0.04, 1];
    const reducedMotion =
      options.reducedMotion ??
      (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
        : false);

    const rect = options.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width || options.canvas.clientWidth || options.canvas.width || 800));
    const height = Math.max(1, Math.round(rect.height || options.canvas.clientHeight || options.canvas.height || 600));
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

    const offscreen = options.canvas.transferControlToOffscreen();
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

    await new Promise<void>((resolve, reject) => {
      const cleanupInitListeners = (): void => {
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
      };

      const onMessage = (event: MessageEvent<WorkerToMainMessage>): void => {
        const msg = event.data;
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'ready') {
          cleanupInitListeners();
          resolve();
        } else if (msg.type === 'error') {
          cleanupInitListeners();
          worker.terminate();
          reject(new WebGPUUnsupportedError(msg.message, msg.code || 'WEBGPU_UNSUPPORTED'));
        }
      };

      const onError = (event: ErrorEvent): void => {
        cleanupInitListeners();
        worker.terminate();
        reject(
          new WebGPUUnsupportedError(
            event.message || 'Render worker failed during WebGPU initialization.',
            'WORKER_INIT_ERROR'
          )
        );
      };

      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);

      const initMsg: InitWorkerMessage = {
        type: 'init',
        canvas: offscreen,
        nearPlane,
        farPlane,
        background,
        width,
        height,
        dpr,
        reducedMotion,
      };
      worker.postMessage(initMsg, [offscreen]);
    });

    return new InfiniteCanvas(worker, options.canvas, options.reducedMotion);
  }

  /** Register a 3D node quad in Z-space and return its numeric node ID. */
  addNode(config: NodeConfig): number {
    this.assertNotDestroyed();
    const id = this.nextEntityId++;
    this.postPacket(encodeAddNodePacket(id, config));
    return id;
  }

  /** Register procedural 3D text (anamorphic stroke or bitpack glyph) and return its ID. */
  addText(config: TextConfig): number {
    this.assertNotDestroyed();
    const id = this.nextEntityId++;
    const textBuffer = encodeTextBuffer(config.text);
    const color = config.color !== undefined ? parseColor(config.color) : ([1, 1, 1, 1] as RGBA);
    const msg: AddTextWorkerMessage = {
      type: 'addText',
      id,
      x: config.x,
      y: config.y,
      z: config.z,
      mode: textModeToCode(config.mode),
      fontSize: config.fontSize ?? 1.0,
      color,
      focalZ: config.focalZ ?? config.z,
      letterSpacing: config.letterSpacing ?? 0,
      chamberId: config.chamberId ?? 0,
      textBuffer,
    };
    this.worker.postMessage(msg, [textBuffer]);
    return id;
  }

  /** Register a 3D stroke/line segment and return its ID. */
  addLine(config: LineConfig): number {
    this.assertNotDestroyed();
    const id = this.nextEntityId++;
    this.postPacket(encodeAddLinePacket(id, config));
    return id;
  }

  /** Generate and register a procedural 3D attractor/curve stroke set and return its group ID. */
  addProcedural(config: ProceduralConfig): number {
    this.assertNotDestroyed();
    const id = this.nextEntityId++;
    const resolvedConfig =
      config.groupId === undefined ? { ...config, groupId: id } : config;
    this.postPacket(encodeAddProcedural(id, resolvedConfig));
    return id;
  }

  /** Trigger an expanding Z-space LiDAR/sonar shockwave pulse from `originZ` or current camera Z. */
  triggerPulse(originZ?: number): void {
    this.assertNotDestroyed();
    this.postPacket(encodeTriggerPulse(originZ));
  }

  /** Update GPU post/field FX options. */
  setFxOptions(options: FxOptions): void {
    this.assertNotDestroyed();
    this.postPacket(encodeSetFx(options));
  }

  /** Switch optical instrument theme ('paper' vs 'phosphor') and optional clear color. */
  setTheme(mode: ThemeMode, background?: ColorInput): void {
    this.assertNotDestroyed();
    this.postPacket(encodeSetTheme(mode, background));
  }

  /** Set 3D drag-orbit inspection angles (in radians) for raymarched/raytraced objects and stencil portals. */
  setOrbit(yaw: number, pitch: number): void {
    this.assertNotDestroyed();
    this.postPacket(encodeSetOrbit(yaw, pitch, Number.NaN, -1));
  }

  /** Isolate a Z-layer plane (`focusZ`) by dimming/desaturating sibling layers; pass `null` or `strength = 0` to disable. */
  setFocusIsolation(focusZ: number | null, strength = 0.85): void {
    this.assertNotDestroyed();
    this.postPacket(
      encodeSetOrbit(
        Number.NaN,
        Number.NaN,
        focusZ ?? 0,
        focusZ === null ? 0 : strength
      )
    );
  }

  /** Enter or exit a Stencil Z-Room (`roomId` 0..6, `0` = outside) with optional fade in `[0, 1]`. */
  setPortalRoom(roomId: number, roomFade = 1.0): void {
    this.assertNotDestroyed();
    this.postPacket(encodeSetPortalRoom(roomId, roomFade));
  }

  /** Remove all ephemeral nodes, strokes, and glyphs matching `groupId` / `chamberId`. */
  clearGroup(groupId: number): void {
    this.assertNotDestroyed();
    this.postPacket(encodeClearGroup(groupId));
  }

  /** Set global depth-scatter intensity multiplier (0 disables scatter). */
  setScatterStrength(value: number): void {
    this.assertNotDestroyed();
    this.postPacket(encodeSetScatterPacket(value));
  }

  /** Smoothly animate camera position to the target world coordinates. */
  flyTo(target: FlyToTarget, opts?: FlyToOptions): void {
    this.assertNotDestroyed();
    this.postPacket(encodeFlyToPacket(target.x, target.y, target.z, opts?.duration ?? 800));
  }

  /** Project a registered node's center into CSS-pixel screen coordinates. */
  projectToScreen(nodeId: number): Promise<ProjectedPoint> {
    if (this.destroyed) {
      return Promise.reject(new Error('InfiniteCanvas has been destroyed.'));
    }
    const requestId = this.nextRequestId++;
    return new Promise<ProjectedPoint>((resolve, reject) => {
      this.pendingProjections.set(requestId, { resolve, reject });
      const msg: ProjectToScreenWorkerMessage = {
        type: 'projectToScreen',
        requestId,
        nodeId,
      };
      this.worker.postMessage(msg);
    });
  }

  /** Subscribe to canvas interaction or telemetry events. Returns an unsubscribe callback. */
  on<K extends CanvasEventName>(
    event: K,
    cb: (payload: CanvasEventMap[K]) => void
  ): () => void {
    const set = this.listeners[event] as ListenerSet<K>;
    set.add(cb);
    return () => {
      set.delete(cb);
    };
  }

  /** Release GPU resources, terminate the render Worker, and detach DOM listeners. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    this.disposeInputs();

    for (const pending of this.pendingProjections.values()) {
      pending.reject(new Error('InfiniteCanvas destroyed before projection completed.'));
    }
    this.pendingProjections.clear();

    this.listeners['node:click'].clear();
    this.listeners['node:hover'].clear();
    this.listeners.stats.clear();

    this.worker.onmessage = null;
    this.worker.onerror = null;

    const destroyBuf = encodeDestroyPacket();
    try {
      this.worker.postMessage(destroyBuf, [destroyBuf]);
    } catch {
      // Ignore postMessage failure if worker already closed
    }
    setTimeout(() => {
      try {
        this.worker.terminate();
      } catch {
        // Ignore terminate errors
      }
    }, 50);
  }

  private postPacket(buf: ArrayBuffer): void {
    if (this.destroyed) return;
    this.worker.postMessage(buf, [buf]);
  }

  private assertNotDestroyed(): void {
    if (this.destroyed) {
      throw new Error('InfiniteCanvas has been destroyed.');
    }
  }

  private handleWorkerMessage(msg: WorkerToMainMessage): void {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'stats': {
        const { type: _t, ...stats } = msg;
        for (const cb of this.listeners.stats) {
          cb(stats);
        }
        break;
      }
      case 'node:click': {
        const { type: _t, ...payload } = msg;
        for (const cb of this.listeners['node:click']) {
          cb(payload);
        }
        break;
      }
      case 'node:hover': {
        const { type: _t, ...payload } = msg;
        for (const cb of this.listeners['node:hover']) {
          cb(payload);
        }
        break;
      }
      case 'projectResult': {
        const pending = this.pendingProjections.get(msg.requestId);
        if (pending) {
          this.pendingProjections.delete(msg.requestId);
          pending.resolve({
            x: msg.x,
            y: msg.y,
            scale: msg.scale,
            visible: msg.visible,
          });
        }
        break;
      }
      case 'error':
        if (msg.fatal) {
          this.destroy();
        }
        break;
    }
  }
}

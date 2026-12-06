import type { ScopeMode } from './audio.js';

export interface OscilloscopeCallbacks {
  onExit: () => void;
  onModeChange: (mode: ScopeMode) => void;
  onPointerMove: (nx: number, ny: number) => void;
  readSamples: (leftOut: Float32Array<ArrayBuffer>, rightOut: Float32Array<ArrayBuffer>) => boolean;
}

export interface OscilloscopeOpenOptions {
  docked?: boolean;
}

export interface OscilloscopeController {
  open: (initialMode?: ScopeMode, options?: OscilloscopeOpenOptions) => Promise<void>;
  close: () => void;
  isOpen: () => boolean;
  getMode: () => ScopeMode;
  setMode: (mode: ScopeMode) => void;
  setDocked: (docked: boolean) => void;
  destroy: () => void;
}

interface GpuLikeBuffer {
  destroy(): void;
}
interface GpuLikeTextureView {}
interface GpuLikeTexture {
  createView(): GpuLikeTextureView;
  destroy(): void;
}
interface GpuLikeBindGroup {}
interface GpuLikePipeline {
  getBindGroupLayout(index: number): unknown;
}
interface GpuLikeRenderPass {
  setPipeline(pipeline: GpuLikePipeline): void;
  setBindGroup(index: number, bindGroup: GpuLikeBindGroup): void;
  setVertexBuffer(slot: number, buffer: GpuLikeBuffer): void;
  draw(vertexCount: number, instanceCount?: number, firstVertex?: number, firstInstance?: number): void;
  end(): void;
}
interface GpuLikeCommandEncoder {
  beginRenderPass(desc: unknown): GpuLikeRenderPass;
  finish(): unknown;
}
interface GpuLikeDevice {
  createShaderModule(desc: { code: string }): unknown;
  createRenderPipeline(desc: unknown): GpuLikePipeline;
  createBuffer(desc: { size: number; usage: number }): GpuLikeBuffer;
  createTexture(desc: unknown): GpuLikeTexture;
  createSampler(desc: unknown): unknown;
  createBindGroup(desc: unknown): GpuLikeBindGroup;
  createCommandEncoder(): GpuLikeCommandEncoder;
  queue: {
    writeBuffer(buffer: GpuLikeBuffer, offset: number, data: ArrayBufferView): void;
    submit(commandBuffers: unknown[]): void;
  };
  destroy(): void;
}
interface GpuLikeContext {
  configure(desc: { device: GpuLikeDevice; format: string; alphaMode: string }): void;
  getCurrentTexture(): GpuLikeTexture;
  unconfigure?(): void;
}
interface GpuLikeAdapter {
  requestDevice(): Promise<GpuLikeDevice>;
}
interface GpuLikeNavigator {
  gpu?: {
    getPreferredFormat?(): string;
    getPreferredCanvasFormat?(): string;
    requestAdapter(): Promise<GpuLikeAdapter | null>;
  };
}

const SAMPLE_COUNT = 1024;
const GPU_BUFFER_USAGE_VERTEX = 0x0020;
const GPU_BUFFER_USAGE_COPY_DST = 0x0008;
const GPU_TEXTURE_USAGE_RENDER_ATTACHMENT = 0x0010;
const GPU_TEXTURE_USAGE_TEXTURE_BINDING = 0x0004;

const SCOPE_WGSL = /* wgsl */ `
struct FadeOut {
  @builtin(position) pos: vec4<f32>,
};

@vertex
fn vs_fullscreen(@builtin(vertex_index) vid: u32) -> FadeOut {
  var out: FadeOut;
  let x = f32((vid << 1u) & 2u) * 2.0 - 1.0;
  let y = f32(vid & 2u) * 2.0 - 1.0;
  out.pos = vec4<f32>(x, y, 0.0, 1.0);
  return out;
}

@fragment
fn fs_fade() -> @location(0) vec4<f32> {
  return vec4<f32>(0.012, 0.026, 0.020, 0.16);
}

struct TraceIn {
  @location(0) xy: vec2<f32>,
};

struct TraceOut {
  @builtin(position) pos: vec4<f32>,
};

@vertex
fn vs_trace(in: TraceIn) -> TraceOut {
  var out: TraceOut;
  out.pos = vec4<f32>(in.xy * 0.86, 0.0, 1.0);
  return out;
}

@fragment
fn fs_trace() -> @location(0) vec4<f32> {
  return vec4<f32>(0.18, 1.0, 0.68, 0.86);
}

@fragment
fn fs_trace_bloom() -> @location(0) vec4<f32> {
  return vec4<f32>(0.08, 0.82, 0.96, 0.24);
}

@vertex
fn vs_grid(in: TraceIn) -> TraceOut {
  var out: TraceOut;
  out.pos = vec4<f32>(in.xy, 0.0, 1.0);
  return out;
}

@fragment
fn fs_grid() -> @location(0) vec4<f32> {
  return vec4<f32>(0.16, 0.56, 0.42, 0.14);
}

struct BlitOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_blit(@builtin(vertex_index) vid: u32) -> BlitOut {
  var out: BlitOut;
  let x = f32((vid << 1u) & 2u) * 2.0 - 1.0;
  let y = f32(vid & 2u) * 2.0 - 1.0;
  out.pos = vec4<f32>(x, y, 0.0, 1.0);
  out.uv = vec2<f32>(x * 0.5 + 0.5, 0.5 - y * 0.5);
  return out;
}

@group(0) @binding(0) var persist_tex: texture_2d<f32>;
@group(0) @binding(1) var persist_sampler: sampler;

@fragment
fn fs_blit(in: BlitOut) -> @location(0) vec4<f32> {
  let c = textureSample(persist_tex, persist_sampler, in.uv);
  return vec4<f32>(c.rgb, 1.0);
}
`;

function buildGraticuleVertices(): Float32Array<ArrayBuffer> {
  const verts: number[] = [];
  // Outer bounding frame
  verts.push(-0.88, -0.88, 0.88, -0.88);
  verts.push(0.88, -0.88, 0.88, 0.88);
  verts.push(0.88, 0.88, -0.88, 0.88);
  verts.push(-0.88, 0.88, -0.88, -0.88);
  // Center crosshairs
  verts.push(-0.88, 0.0, 0.88, 0.0);
  verts.push(0.0, -0.88, 0.0, 0.88);
  // Subtle 4x4 subdivision ticks
  for (let i = -3; i <= 3; i++) {
    if (i === 0) continue;
    const p = (i / 4) * 0.88;
    verts.push(p, -0.025, p, 0.025);
    verts.push(-0.025, p, 0.025, p);
  }
  return new Float32Array(verts);
}

export function createOscilloscopeOverlay(
  container: HTMLElement,
  callbacks: OscilloscopeCallbacks
): OscilloscopeController {
  let openState = false;
  let dockedState = false;
  let currentMode: ScopeMode = 'lissajous';
  let rafId: number | null = null;
  let resizeObserver: ResizeObserver | null = null;

  const leftSamples = new Float32Array(SAMPLE_COUNT);
  const rightSamples = new Float32Array(SAMPLE_COUNT);
  const interleavedTrace = new Float32Array(SAMPLE_COUNT * 2);
  const interleavedBloom = new Float32Array(SAMPLE_COUNT * 2);

  // WebGPU / Canvas2D state
  let gpuDevice: GpuLikeDevice | null = null;
  let gpuContext: GpuLikeContext | null = null;
  let swapFormat = 'bgra8unorm';
  let fadePipeline: GpuLikePipeline | null = null;
  let gridPipeline: GpuLikePipeline | null = null;
  let tracePipeline: GpuLikePipeline | null = null;
  let bloomPipeline: GpuLikePipeline | null = null;
  let blitPipeline: GpuLikePipeline | null = null;
  let gridBuffer: GpuLikeBuffer | null = null;
  let gridVertexCount = 0;
  let traceBuffer: GpuLikeBuffer | null = null;
  let bloomBuffer: GpuLikeBuffer | null = null;
  let persistTex: GpuLikeTexture | null = null;
  let persistView: GpuLikeTextureView | null = null;
  let blitBindGroup: GpuLikeBindGroup | null = null;
  let blitSampler: unknown = null;
  let persistWidth = 0;
  let persistHeight = 0;
  let persistNeedsClear = true;

  let ctx2d: CanvasRenderingContext2D | null = null;
  let backendLabelEl: HTMLElement | null = null;
  let canvasEl: HTMLCanvasElement | null = null;
  let modeBtns: HTMLButtonElement[] = [];

  const syncModeButtons = (): void => {
    for (const btn of modeBtns) {
      const m = btn.dataset.scopeMode as ScopeMode;
      const isActive = m === currentMode;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    }
  };

  const cleanupGpu = (): void => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    resizeObserver?.disconnect();
    resizeObserver = null;
    try {
      persistTex?.destroy();
      gridBuffer?.destroy();
      traceBuffer?.destroy();
      bloomBuffer?.destroy();
      gpuContext?.unconfigure?.();
      gpuDevice?.destroy();
    } catch {
      // Ignore cleanup errors
    }
    persistTex = null;
    persistView = null;
    blitBindGroup = null;
    gridBuffer = null;
    traceBuffer = null;
    bloomBuffer = null;
    gpuContext = null;
    gpuDevice = null;
    ctx2d = null;
    persistWidth = 0;
    persistHeight = 0;
  };

  const ensurePersistTarget = (width: number, height: number): void => {
    if (!gpuDevice || !blitPipeline || !blitSampler) return;
    const w = Math.max(2, Math.floor(width));
    const h = Math.max(2, Math.floor(height));
    if (persistTex && persistWidth === w && persistHeight === h) return;

    persistTex?.destroy();
    persistTex = gpuDevice.createTexture({
      size: { width: w, height: h },
      format: 'rgba8unorm',
      usage: GPU_TEXTURE_USAGE_RENDER_ATTACHMENT | GPU_TEXTURE_USAGE_TEXTURE_BINDING,
    });
    persistView = persistTex.createView();
    blitBindGroup = gpuDevice.createBindGroup({
      layout: blitPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: persistView },
        { binding: 1, resource: blitSampler },
      ],
    });
    persistWidth = w;
    persistHeight = h;
    persistNeedsClear = true;
  };

  const initWebGpu = async (canvas: HTMLCanvasElement): Promise<boolean> => {
    const nav = navigator as unknown as GpuLikeNavigator;
    if (!nav.gpu) return false;
    try {
      const adapter = await nav.gpu.requestAdapter();
      if (!adapter) return false;
      const device = await adapter.requestDevice();
      const context = canvas.getContext('webgpu') as unknown as GpuLikeContext | null;
      if (!context) {
        device.destroy();
        return false;
      }

      swapFormat =
        nav.gpu.getPreferredCanvasFormat?.() ??
        nav.gpu.getPreferredFormat?.() ??
        'bgra8unorm';
      context.configure({ device, format: swapFormat, alphaMode: 'opaque' });

      const shader = device.createShaderModule({ code: SCOPE_WGSL });
      const traceLayout = [
        {
          arrayStride: 8,
          attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }],
        },
      ];

      fadePipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module: shader, entryPoint: 'vs_fullscreen' },
        fragment: {
          module: shader,
          entryPoint: 'fs_fade',
          targets: [
            {
              format: 'rgba8unorm',
              blend: {
                color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
                alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              },
            },
          ],
        },
        primitive: { topology: 'triangle-list' },
      });

      gridPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module: shader, entryPoint: 'vs_grid', buffers: traceLayout },
        fragment: {
          module: shader,
          entryPoint: 'fs_grid',
          targets: [
            {
              format: 'rgba8unorm',
              blend: {
                color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
                alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              },
            },
          ],
        },
        primitive: { topology: 'line-list' },
      });

      const additiveBlend = {
        color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' },
        alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
      };

      tracePipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module: shader, entryPoint: 'vs_trace', buffers: traceLayout },
        fragment: {
          module: shader,
          entryPoint: 'fs_trace',
          targets: [{ format: 'rgba8unorm', blend: additiveBlend }],
        },
        primitive: { topology: 'line-strip' },
      });

      bloomPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module: shader, entryPoint: 'vs_trace', buffers: traceLayout },
        fragment: {
          module: shader,
          entryPoint: 'fs_trace_bloom',
          targets: [{ format: 'rgba8unorm', blend: additiveBlend }],
        },
        primitive: { topology: 'line-strip' },
      });

      blitPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module: shader, entryPoint: 'vs_blit' },
        fragment: {
          module: shader,
          entryPoint: 'fs_blit',
          targets: [{ format: swapFormat }],
        },
        primitive: { topology: 'triangle-list' },
      });

      const gridVerts = buildGraticuleVertices();
      gridVertexCount = gridVerts.length / 2;
      gridBuffer = device.createBuffer({
        size: gridVerts.byteLength,
        usage: GPU_BUFFER_USAGE_VERTEX | GPU_BUFFER_USAGE_COPY_DST,
      });
      device.queue.writeBuffer(gridBuffer, 0, gridVerts);

      traceBuffer = device.createBuffer({
        size: interleavedTrace.byteLength,
        usage: GPU_BUFFER_USAGE_VERTEX | GPU_BUFFER_USAGE_COPY_DST,
      });
      bloomBuffer = device.createBuffer({
        size: interleavedBloom.byteLength,
        usage: GPU_BUFFER_USAGE_VERTEX | GPU_BUFFER_USAGE_COPY_DST,
      });

      blitSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });

      gpuDevice = device;
      gpuContext = context;
      ensurePersistTarget(canvas.width, canvas.height);
      return true;
    } catch {
      return false;
    }
  };

  const renderFrame = (): void => {
    if (!openState || !canvasEl) return;

    const hasSamples = callbacks.readSamples(leftSamples, rightSamples);
    const ampGain = 3.2;
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      const lx = hasSamples ? Math.max(-1.05, Math.min(1.05, leftSamples[i]! * ampGain)) : 0;
      const ry = hasSamples ? Math.max(-1.05, Math.min(1.05, rightSamples[i]! * ampGain)) : 0;
      interleavedTrace[i * 2] = lx;
      interleavedTrace[i * 2 + 1] = ry;
      interleavedBloom[i * 2] = lx + 0.004;
      interleavedBloom[i * 2 + 1] = ry - 0.004;
    }

    if (
      gpuDevice &&
      gpuContext &&
      fadePipeline &&
      gridPipeline &&
      tracePipeline &&
      bloomPipeline &&
      blitPipeline &&
      gridBuffer &&
      traceBuffer &&
      bloomBuffer
    ) {
      ensurePersistTarget(canvasEl.width, canvasEl.height);
      if (persistView && blitBindGroup) {
        gpuDevice.queue.writeBuffer(traceBuffer, 0, interleavedTrace);
        gpuDevice.queue.writeBuffer(bloomBuffer, 0, interleavedBloom);

        const encoder = gpuDevice.createCommandEncoder();
        const persistPass = encoder.beginRenderPass({
          colorAttachments: [
            {
              view: persistView,
              clearValue: { r: 0.012, g: 0.026, b: 0.02, a: 1.0 },
              loadOp: persistNeedsClear ? 'clear' : 'load',
              storeOp: 'store',
            },
          ],
        });
        persistNeedsClear = false;
        persistPass.setPipeline(fadePipeline);
        persistPass.draw(3);
        persistPass.setPipeline(gridPipeline);
        persistPass.setVertexBuffer(0, gridBuffer);
        persistPass.draw(gridVertexCount);
        persistPass.setPipeline(bloomPipeline);
        persistPass.setVertexBuffer(0, bloomBuffer);
        persistPass.draw(SAMPLE_COUNT);
        persistPass.setPipeline(tracePipeline);
        persistPass.setVertexBuffer(0, traceBuffer);
        persistPass.draw(SAMPLE_COUNT);
        persistPass.end();

        const swapView = gpuContext.getCurrentTexture().createView();
        const blitPass = encoder.beginRenderPass({
          colorAttachments: [
            {
              view: swapView,
              clearValue: { r: 0.012, g: 0.026, b: 0.02, a: 1.0 },
              loadOp: 'clear',
              storeOp: 'store',
            },
          ],
        });
        blitPass.setPipeline(blitPipeline);
        blitPass.setBindGroup(0, blitBindGroup);
        blitPass.draw(3);
        blitPass.end();

        gpuDevice.queue.submit([encoder.finish()]);
      }
    } else if (ctx2d) {
      const w = canvasEl.width;
      const h = canvasEl.height;
      ctx2d.fillStyle = 'rgba(3, 8, 6, 0.20)';
      ctx2d.fillRect(0, 0, w, h);

      ctx2d.strokeStyle = 'rgba(46, 255, 178, 0.12)';
      ctx2d.lineWidth = 1;
      ctx2d.beginPath();
      ctx2d.moveTo(w * 0.5, h * 0.06);
      ctx2d.lineTo(w * 0.5, h * 0.94);
      ctx2d.moveTo(w * 0.06, h * 0.5);
      ctx2d.lineTo(w * 0.94, h * 0.5);
      ctx2d.stroke();

      ctx2d.strokeStyle = '#2EFFB2';
      ctx2d.lineWidth = 1.8;
      ctx2d.beginPath();
      const halfW = w * 0.43;
      const halfH = h * 0.43;
      for (let i = 0; i < SAMPLE_COUNT; i++) {
        const px = w * 0.5 + interleavedTrace[i * 2]! * halfW;
        const py = h * 0.5 - interleavedTrace[i * 2 + 1]! * halfH;
        if (i === 0) ctx2d.moveTo(px, py);
        else ctx2d.lineTo(px, py);
      }
      ctx2d.stroke();
    }

    rafId = requestAnimationFrame(renderFrame);
  };

  return {
    isOpen: () => openState,
    getMode: () => currentMode,

    setMode(mode: ScopeMode): void {
      currentMode = mode;
      persistNeedsClear = true;
      syncModeButtons();
    },

    setDocked(docked: boolean): void {
      dockedState = docked;
      container.classList.toggle('is-docked', docked);
      const expandBtn = container.querySelector<HTMLButtonElement>('[data-scope-expand]');
      if (expandBtn) {
        expandBtn.textContent = docked ? 'Expand' : 'Dock';
        expandBtn.setAttribute('aria-pressed', String(!docked));
      }
    },

    async open(initialMode?: ScopeMode, options: OscilloscopeOpenOptions = {}): Promise<void> {
      if (initialMode) {
        currentMode = initialMode;
      }
      dockedState = Boolean(options.docked);
      if (openState) {
        this.setDocked(dockedState);
        syncModeButtons();
        return;
      }

      openState = true;
      container.hidden = false;
      container.classList.toggle('is-docked', dockedState);
      container.innerHTML = `
        <div class="scope-frame" role="dialog" aria-modal="${dockedState ? 'false' : 'true'}" aria-label="XY Vector Phosphor Oscilloscope">
          <div class="scope-topbar">
            <div class="scope-brand">
              <span class="scope-kicker">STANDALONE XY PHOSPHOR TRACE</span>
              <span class="scope-backend" data-scope-backend>INITIALIZING...</span>
            </div>
            <div class="scope-modes" role="group" aria-label="Attractor Waveform Mode">
              <button type="button" class="scope-btn" data-scope-mode="lissajous" aria-pressed="true">LISSAJOUS</button>
              <button type="button" class="scope-btn" data-scope-mode="lorenz" aria-pressed="false">LORENZ</button>
              <button type="button" class="scope-btn" data-scope-mode="thomas" aria-pressed="false">THOMAS</button>
            </div>
            <div class="scope-actions">
              <button type="button" class="scope-btn" data-scope-expand aria-pressed="${String(!dockedState)}">${dockedState ? 'Expand' : 'Dock'}</button>
              <button type="button" class="scope-btn scope-exit-btn" data-scope-exit>Exit Scope [O / Esc]</button>
            </div>
          </div>
          <canvas id="oscilloscope-canvas" class="oscilloscope-canvas"></canvas>
          <div class="scope-footer">Move pointer across scope to modulate attractor parameters</div>
        </div>
      `;

      canvasEl = container.querySelector<HTMLCanvasElement>('#oscilloscope-canvas')!;
      backendLabelEl = container.querySelector<HTMLElement>('[data-scope-backend]')!;
      modeBtns = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-scope-mode]'));
      const expandBtn = container.querySelector<HTMLButtonElement>('[data-scope-expand]')!;
      const exitBtn = container.querySelector<HTMLButtonElement>('[data-scope-exit]')!;
      syncModeButtons();

      const updateCanvasSize = (): void => {
        if (!canvasEl) return;
        const rect = canvasEl.getBoundingClientRect();
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const targetW = Math.max(320, Math.floor(rect.width * dpr));
        const targetH = Math.max(240, Math.floor(rect.height * dpr));
        if (canvasEl.width !== targetW || canvasEl.height !== targetH) {
          canvasEl.width = targetW;
          canvasEl.height = targetH;
          if (gpuDevice) {
            ensurePersistTarget(targetW, targetH);
          }
        }
      };
      updateCanvasSize();

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(updateCanvasSize);
        resizeObserver.observe(canvasEl);
      }

      for (const btn of modeBtns) {
        btn.addEventListener('click', () => {
          const nextMode = (btn.dataset.scopeMode ?? 'lissajous') as ScopeMode;
          currentMode = nextMode;
          persistNeedsClear = true;
          syncModeButtons();
          callbacks.onModeChange(nextMode);
        });
      }

      expandBtn.addEventListener('click', () => {
        this.setDocked(!dockedState);
        window.setTimeout(updateCanvasSize, 0);
      });

      exitBtn.addEventListener('click', () => {
        callbacks.onExit();
      });

      canvasEl.addEventListener('pointermove', (event: PointerEvent) => {
        if (!canvasEl) return;
        const rect = canvasEl.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = ((event.clientY - rect.top) / rect.height) * -2 + 1;
        callbacks.onPointerMove(nx, ny);
      });

      const webgpuReady = await initWebGpu(canvasEl);
      if (!openState) {
        cleanupGpu();
        return;
      }
      if (webgpuReady) {
        backendLabelEl.textContent = 'WEBGPU PHOSPHOR PASS';
      } else {
        ctx2d = canvasEl.getContext('2d');
        backendLabelEl.textContent = '2D PHOSPHOR FALLBACK';
      }

      exitBtn.focus({ preventScroll: true });
      rafId = requestAnimationFrame(renderFrame);
    },

    close(): void {
      if (!openState) return;
      openState = false;
      dockedState = false;
      cleanupGpu();
      container.classList.remove('is-docked');
      container.hidden = true;
      container.innerHTML = '';
      canvasEl = null;
      backendLabelEl = null;
      modeBtns = [];
    },

    destroy(): void {
      this.close();
    },
  };
}

/**
 * Locked Public TypeScript API Contract for `@z-canvas/sdk`.
 */

export type RGBA = [number, number, number, number];
export type ColorInput = string | RGBA;
export type TextRenderMode = 'anamorphic-stroke' | 'bitpack-u32';
export type NodeShaderKind =
  | 'standard'
  | 'ca-rule110'
  | 'sdf-portal'
  | 'oscilloscope'
  | 'moire-reticle'
  | 'catoptric-cylinder'
  | 'catoptric-cone'
  | 'hyper-slice-4d'
  | 'hopf-manifold'
  | 'droste-conformal'
  | 'loop-blinn-bezier'
  | 'looking-glass'
  | 'fluid-raytrace';
export type ProceduralKind =
  | 'lorenz'
  | 'thomas'
  | 'hilbert'
  | 'cylindrical-anamorph'
  | 'conical-anamorph'
  | 'spherical-anamorph'
  | 'polytope-24cell'
  | 'hopf-fibration'
  | 'clifford-torus'
  | 'hat-monotile';
export type MetricMode = 'euclidean' | 'hyperbolic' | 'nil';
export type ThemeMode = 'paper' | 'phosphor';

export interface InfiniteCanvasOptions {
  /** Target HTMLCanvasElement whose control will be transferred to OffscreenCanvas. */
  canvas: HTMLCanvasElement;
  /** Near clip plane distance in world units (default: 0.1). */
  nearPlane?: number;
  /** Far clip plane distance in world units (default: 50000). */
  farPlane?: number;
  /** Background clear color as CSS hex/rgb(a) string or normalized [r, g, b, a]. */
  background?: ColorInput;
  /** Override prefers-reduced-motion detection. */
  reducedMotion?: boolean;
}

export interface NodeConfig {
  /** World X coordinate. */
  x: number;
  /** World Y coordinate. */
  y: number;
  /** World Z coordinate. */
  z: number;
  /** Unscaled node width in world units. */
  width: number;
  /** Unscaled node height in world units. */
  height: number;
  /** Rotation around Z axis in radians (default: 0). */
  rotation?: number;
  /** Fill/accent color (default: [1, 1, 1, 1]). */
  color?: ColorInput;
  /** Corner radius in world units (default: 0). */
  cornerRadius?: number;
  /** Border stroke width in world units (default: 0). */
  borderWidth?: number;
  /** Optional logical chamber grouping identifier (default: 0). */
  chamberId?: number;
  /** Enable pointer hover/click hit-testing (default: true). */
  interactive?: boolean;
  /** Initial visibility flag (default: true). */
  visible?: boolean;
  /** Mark this node as a WebGPU hardware Stencil-Buffer Portal aperture (default: false). */
  portal?: boolean;
  /** 3-bit Stencil Portal room ID (1..6; defaults to 1 when `portal: true`). */
  portalId?: number;
  /** Procedural fragment shader variant for this node (default: 'standard'). */
  shaderKind?: NodeShaderKind;
}

export interface TextConfig {
  /** UTF-8 string to render in Z-space. */
  text: string;
  /** World X coordinate. */
  x: number;
  /** World Y coordinate. */
  y: number;
  /** World Z coordinate. */
  z: number;
  /** Procedural text rendering pipeline. */
  mode: TextRenderMode;
  /** Glyph/em scale in world units (default: 1.0). */
  fontSize?: number;
  /** Text color (default: [1, 1, 1, 1]). */
  color?: ColorInput;
  /** Focal Z plane where anamorphic strokes coalesce or glyphs fully decrypt (default: z). */
  focalZ?: number;
  /** Additional horizontal character spacing multiplier (default: 0). */
  letterSpacing?: number;
  /** Optional logical chamber grouping identifier (default: 0). */
  chamberId?: number;
}

export interface LineConfig {
  /** Start point X. */
  x0: number;
  /** Start point Y. */
  y0: number;
  /** Start point Z. */
  z0: number;
  /** End point X. */
  x1: number;
  /** End point Y. */
  y1: number;
  /** End point Z. */
  z1: number;
  /** Stroke thickness in world units (default: 1.0). */
  thickness?: number;
  /** Line color (default: [1, 1, 1, 1]). */
  color?: ColorInput;
  /** Focal Z plane for depth-based scatter (default: (z0 + z1) * 0.5). */
  focalZ?: number;
  /** Z-dispersion offset applied under scatter (default: 0). */
  scatterDz?: number;
  /** Optional group/chamber identifier (default: 0). */
  groupId?: number;
}

export interface ProceduralConfig {
  /** Procedural curve or attractor generator kind. */
  kind: ProceduralKind;
  /** World X origin. */
  x: number;
  /** World Y origin. */
  y: number;
  /** World Z origin. */
  z: number;
  /** World-space scale multiplier (default: 1.0). */
  scale?: number;
  /** Segment/recursion detail count (generator-specific default). */
  detail?: number;
  /** Stroke thickness in world units (default: 1.0). */
  thickness?: number;
  /** Line color (default: [1, 1, 1, 1]). */
  color?: ColorInput;
  /** Focal Z plane for depth-based scatter (default: z). */
  focalZ?: number;
  /** Z-dispersion offset applied under scatter (default: 0). */
  scatterDz?: number;
  /** Optional group/chamber identifier (default: 0). */
  groupId?: number;
}

export interface FxOptions {
  /** Enable GPU vortex curl particle pass. */
  vortexEnabled?: boolean;
  /** Chromatic aberration strength in [0, 2]. */
  chromaticStrength?: number;
  /** Velocity-reactive Z-warp strength in [0, 2]. */
  warpStrength?: number;
  /** Thurston non-Euclidean ambient space metric (default: 'euclidean'). */
  metricMode?: MetricMode;
}

export interface FlyToTarget {
  x: number;
  y: number;
  z: number;
}

export interface FlyToOptions {
  /** Flight duration in milliseconds (default: 800; clamped/instant under reduced motion). */
  duration?: number;
}

export interface ProjectedPoint {
  /** Screen-space X coordinate in CSS pixels relative to canvas top-left. */
  x: number;
  /** Screen-space Y coordinate in CSS pixels relative to canvas top-left. */
  y: number;
  /** Perspective scale factor at the node's depth. */
  scale: number;
  /** Whether the node lies inside the camera frustum and in front of nearPlane. */
  visible: boolean;
}

export interface NodePointerEvent {
  nodeId: number | null;
  x: number;
  y: number;
  z: number;
  screenX: number;
  screenY: number;
}

export interface NodeClickEvent {
  nodeId: number;
  x: number;
  y: number;
  z: number;
  screenX: number;
  screenY: number;
}

export interface CanvasStats {
  fps: number;
  frameTimeMs: number;
  cameraZ: number;
  originShift: number;
  /** Total registered nodes in the scene. */
  nodeCount: number;
  /** Number of nodes passing GPU culling in the current frame. */
  visibleNodes: number;
  strokeCount: number;
  glyphCount: number;
  /** Number of culled nodes (`nodeCount - visibleNodes`). */
  culledCount: number;
  drawCalls: number;
}

export interface CanvasEventMap {
  'node:click': NodeClickEvent;
  'node:hover': NodePointerEvent;
  stats: CanvasStats;
}

export type CanvasEventName = keyof CanvasEventMap;

/**
 * Thrown by `InfiniteCanvas.create()` when WebGPU or OffscreenCanvas WebGPU
 * rendering is unavailable or fails adapter/device initialization.
 */
export declare class WebGPUUnsupportedError extends Error {
  readonly code: string;
  constructor(message?: string, code?: string);
}

export declare class InfiniteCanvas {
  private constructor();

  /**
   * Initialize an InfiniteCanvas instance backed by a dedicated Web Worker
   * and WebGPU OffscreenCanvas surface.
   * @throws {WebGPUUnsupportedError} When WebGPU is unsupported or adapter acquisition fails.
   */
  static create(options: InfiniteCanvasOptions): Promise<InfiniteCanvas>;

  /** Register a 3D node quad in Z-space and return its numeric node ID. */
  addNode(config: NodeConfig): number;

  /** Register procedural 3D text (anamorphic stroke or bitpack glyph) and return its ID. */
  addText(config: TextConfig): number;

  /** Register a 3D stroke/line segment and return its ID. */
  addLine(config: LineConfig): number;

  /** Generate and register a procedural 3D attractor/curve stroke set and return its group ID. */
  addProcedural(config: ProceduralConfig): number;

  /** Trigger an expanding Z-space LiDAR/sonar shockwave pulse from `originZ` or current camera Z. */
  triggerPulse(originZ?: number): void;

  /** Update GPU post/field FX options. */
  setFxOptions(options: FxOptions): void;

  /** Switch optical instrument theme ('paper' vs 'phosphor') and optional clear color. */
  setTheme(mode: ThemeMode, background?: ColorInput): void;

  /** Set 3D drag-orbit inspection angles (in radians) for raymarched/raytraced objects and stencil portals. */
  setOrbit(yaw: number, pitch: number): void;

  /** Isolate a Z-layer plane (`focusZ`) by dimming/desaturating sibling layers; pass `null` or `strength = 0` to disable. */
  setFocusIsolation(focusZ: number | null, strength?: number): void;

  /** Enter or exit a Stencil Z-Room (`roomId` 0..6, `0` = outside) with optional fade in `[0, 1]`. */
  setPortalRoom(roomId: number, roomFade?: number): void;

  /** Remove all ephemeral nodes, strokes, and glyphs matching `groupId` / `chamberId`. */
  clearGroup(groupId: number): void;

  /** Set global depth-scatter intensity multiplier (0 disables scatter). */
  setScatterStrength(value: number): void;

  /** Smoothly animate camera position to the target world coordinates. */
  flyTo(target: FlyToTarget, opts?: FlyToOptions): void;

  /** Project a registered node's center into CSS-pixel screen coordinates. */
  projectToScreen(nodeId: number): Promise<ProjectedPoint>;

  /** Subscribe to canvas interaction or telemetry events. Returns an unsubscribe callback. */
  on<K extends CanvasEventName>(
    event: K,
    cb: (payload: CanvasEventMap[K]) => void
  ): () => void;

  /** Release GPU resources, terminate the render Worker, and detach DOM listeners. */
  destroy(): void;
}

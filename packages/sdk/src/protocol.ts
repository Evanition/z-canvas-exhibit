import type {
  CanvasStats,
  ColorInput,
  FxOptions,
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
  TextRenderMode,
  ThemeMode,
} from './types.js';

export const OP_RESIZE = 1 as const;
export const OP_WHEEL = 2 as const;
export const OP_POINTER_MOVE = 3 as const;
export const OP_POINTER_DOWN = 4 as const;
export const OP_POINTER_UP = 5 as const;
export const OP_KEY_STEP = 6 as const;
export const OP_ADD_NODE = 7 as const;
export const OP_ADD_LINE = 8 as const;
export const OP_SET_SCATTER = 9 as const;
export const OP_FLY_TO = 10 as const;
export const OP_SET_REDUCED_MOTION = 11 as const;
export const OP_DESTROY = 12 as const;
export const OP_TRIGGER_PULSE = 13 as const;
export const OP_SET_FX = 14 as const;
export const OP_ADD_PROCEDURAL = 15 as const;
export const OP_SET_THEME = 16 as const;
export const OP_SET_ORBIT = 17 as const;
export const OP_SET_PORTAL_ROOM = 18 as const;
export const OP_CLEAR_GROUP = 19 as const;

export const NODE_FLAG_VISIBLE = 1 << 0;
export const NODE_FLAG_INTERACTIVE = 1 << 1;
export const NODE_FLAG_HOVERED = 1 << 2;
export const NODE_FLAG_SELECTED = 1 << 3;
export const NODE_FLAG_PORTAL = 1 << 8;
export const NODE_PORTAL_ID_SHIFT = 9;
export const NODE_PORTAL_ID_MASK = 0xe00;

export const NODE_KIND_SHIFT = 4;
export const NODE_KIND_MASK = 0xf0;
export const NODE_KIND_STANDARD = 0 as const;
export const NODE_KIND_CA_RULE110 = 1 as const;
export const NODE_KIND_SDF_PORTAL = 2 as const;
export const NODE_KIND_OSCILLOSCOPE = 3 as const;
export const NODE_KIND_MOIRE_RETICLE = 4 as const;
export const NODE_KIND_CATOPTRIC_CYLINDER = 5 as const;
export const NODE_KIND_CATOPTRIC_CONE = 6 as const;
export const NODE_KIND_HYPER_SLICE_4D = 7 as const;
export const NODE_KIND_HOPF_MANIFOLD = 8 as const;
export const NODE_KIND_DROSTE_CONFORMAL = 9 as const;
export const NODE_KIND_LOOP_BLINN_BEZIER = 10 as const;
export const NODE_KIND_LOOKING_GLASS = 11 as const;
export const NODE_KIND_FLUID_RAYTRACE = 12 as const;

export const PROCEDURAL_KIND_LORENZ = 0 as const;
export const PROCEDURAL_KIND_THOMAS = 1 as const;
export const PROCEDURAL_KIND_HILBERT = 2 as const;
export const PROCEDURAL_KIND_CYLINDRICAL_ANAMORPH = 3 as const;
export const PROCEDURAL_KIND_CONICAL_ANAMORPH = 4 as const;
export const PROCEDURAL_KIND_SPHERICAL_ANAMORPH = 5 as const;
export const PROCEDURAL_KIND_POLYTOPE_24CELL = 6 as const;
export const PROCEDURAL_KIND_HOPF_FIBRATION = 7 as const;
export const PROCEDURAL_KIND_CLIFFORD_TORUS = 8 as const;
export const PROCEDURAL_KIND_HAT_MONOTILE = 9 as const;

export const METRIC_EUCLIDEAN = 0 as const;
export const METRIC_HYPERBOLIC = 1 as const;
export const METRIC_NIL = 2 as const;

export const TEXT_MODE_ANAMORPHIC_STROKE = 0 as const;
export const TEXT_MODE_BITPACK_U32 = 1 as const;

export const KEY_MOD_SHIFT = 1 << 0;
export const KEY_MOD_CTRL = 1 << 1;
export const KEY_MOD_ALT = 1 << 2;
export const KEY_MOD_META = 1 << 3;

export type Opcode =
  | typeof OP_RESIZE
  | typeof OP_WHEEL
  | typeof OP_POINTER_MOVE
  | typeof OP_POINTER_DOWN
  | typeof OP_POINTER_UP
  | typeof OP_KEY_STEP
  | typeof OP_ADD_NODE
  | typeof OP_ADD_LINE
  | typeof OP_SET_SCATTER
  | typeof OP_FLY_TO
  | typeof OP_SET_REDUCED_MOTION
  | typeof OP_DESTROY
  | typeof OP_TRIGGER_PULSE
  | typeof OP_SET_FX
  | typeof OP_ADD_PROCEDURAL
  | typeof OP_SET_THEME
  | typeof OP_SET_ORBIT
  | typeof OP_SET_PORTAL_ROOM
  | typeof OP_CLEAR_GROUP;

export type DecodedCommand =
  | { op: typeof OP_RESIZE; width: number; height: number; dpr: number }
  | {
      op: typeof OP_WHEEL;
      deltaX: number;
      deltaY: number;
      deltaZ: number;
      ctrlOrMeta: number;
      clientX: number;
      clientY: number;
    }
  | { op: typeof OP_POINTER_MOVE; x: number; y: number; buttons: number }
  | { op: typeof OP_POINTER_DOWN; x: number; y: number; button: number; buttons: number }
  | { op: typeof OP_POINTER_UP; x: number; y: number; button: number; buttons: number }
  | { op: typeof OP_KEY_STEP; dx: number; dy: number; dz: number; modifiers: number }
  | {
      op: typeof OP_ADD_NODE;
      id: number;
      x: number;
      y: number;
      z: number;
      width: number;
      height: number;
      rotation: number;
      color: RGBA;
      cornerRadius: number;
      borderWidth: number;
      chamberId: number;
      flags: number;
    }
  | {
      op: typeof OP_ADD_LINE;
      id: number;
      x0: number;
      y0: number;
      z0: number;
      x1: number;
      y1: number;
      z1: number;
      thickness: number;
      color: RGBA;
      focalZ: number;
      scatterDz: number;
      groupId: number;
    }
  | { op: typeof OP_SET_SCATTER; strength: number }
  | { op: typeof OP_FLY_TO; x: number; y: number; z: number; durationMs: number }
  | { op: typeof OP_SET_REDUCED_MOTION; enabled: boolean }
  | { op: typeof OP_DESTROY }
  | { op: typeof OP_TRIGGER_PULSE; useCustomZ: number; customZ: number }
  | {
      op: typeof OP_SET_FX;
      vortexEnabled: number;
      chromaticStrength: number;
      warpStrength: number;
      metricMode: number;
    }
  | {
      op: typeof OP_ADD_PROCEDURAL;
      id: number;
      kind: number;
      x: number;
      y: number;
      z: number;
      scale: number;
      detail: number;
      thickness: number;
      color: RGBA;
      focalZ: number;
      scatterDz: number;
      groupId: number;
    }
  | {
      op: typeof OP_SET_THEME;
      inverted: number;
      background: RGBA;
    }
  | {
      op: typeof OP_SET_ORBIT;
      yaw: number;
      pitch: number;
      focusZ: number;
      isolationStrength: number;
    }
  | {
      op: typeof OP_SET_PORTAL_ROOM;
      roomId: number;
      roomFade: number;
    }
  | {
      op: typeof OP_CLEAR_GROUP;
      groupId: number;
    };

export interface InitWorkerMessage {
  type: 'init';
  canvas: OffscreenCanvas;
  nearPlane: number;
  farPlane: number;
  background: RGBA;
  width: number;
  height: number;
  dpr: number;
  reducedMotion: boolean;
}

export interface AddTextWorkerMessage {
  type: 'addText';
  id: number;
  x: number;
  y: number;
  z: number;
  mode: 0 | 1;
  fontSize: number;
  color: RGBA;
  focalZ: number;
  letterSpacing: number;
  chamberId: number;
  textBuffer: ArrayBuffer;
}

export interface ProjectToScreenWorkerMessage {
  type: 'projectToScreen';
  requestId: number;
  nodeId: number;
}

export type MainToWorkerControlMessage =
  | InitWorkerMessage
  | AddTextWorkerMessage
  | ProjectToScreenWorkerMessage;

export type WorkerReadyMessage = {
  type: 'ready';
  backend: 'webgpu';
  adapterName?: string;
};

export type WorkerStatsMessage = {
  type: 'stats';
} & CanvasStats;

export type WorkerNodeClickMessage = {
  type: 'node:click';
} & NodeClickEvent;

export type WorkerNodeHoverMessage = {
  type: 'node:hover';
} & NodePointerEvent;

export type WorkerProjectResultMessage = {
  type: 'projectResult';
  requestId: number;
  nodeId: number;
} & ProjectedPoint;

export type WorkerErrorMessage = {
  type: 'error';
  code: string;
  message: string;
  fatal: boolean;
};

export type WorkerToMainMessage =
  | WorkerReadyMessage
  | WorkerStatsMessage
  | WorkerNodeClickMessage
  | WorkerNodeHoverMessage
  | WorkerProjectResultMessage
  | WorkerErrorMessage;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function parseCssChannel(token: string): number {
  const trimmed = token.trim();
  if (trimmed.endsWith('%')) {
    const pct = Number.parseFloat(trimmed.slice(0, -1));
    return clamp01(pct / 100);
  }
  const num = Number.parseFloat(trimmed);
  return clamp01(num / 255);
}

function parseCssAlpha(token: string): number {
  const trimmed = token.trim();
  if (trimmed.endsWith('%')) {
    const pct = Number.parseFloat(trimmed.slice(0, -1));
    return clamp01(pct / 100);
  }
  return clamp01(Number.parseFloat(trimmed));
}

/**
 * Parse a ColorInput (RGBA tuple, CSS hex `#rgb`/`#rgba`/`#rrggbb`/`#rrggbbaa`,
 * or `rgb(...)`/`rgba(...)`) into normalized `[r, g, b, a]` in `[0, 1]`.
 */
export function parseColor(color: ColorInput): RGBA {
  if (Array.isArray(color)) {
    if (color.length !== 4) {
      throw new Error(`Invalid RGBA color tuple length: ${(color as number[]).length}`);
    }
    return [clamp01(color[0]), clamp01(color[1]), clamp01(color[2]), clamp01(color[3])];
  }

  if (typeof color !== 'string') {
    throw new Error(`Unsupported color value: ${String(color)}`);
  }

  const trimmed = color.trim().toLowerCase();
  if (trimmed === 'transparent') {
    return [0, 0, 0, 0];
  }
  if (trimmed === 'black') {
    return [0, 0, 0, 1];
  }
  if (trimmed === 'white') {
    return [1, 1, 1, 1];
  }

  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (/^[0-9a-f]{3}$/.test(hex)) {
      const r = Number.parseInt(hex.charAt(0) + hex.charAt(0), 16) / 255;
      const g = Number.parseInt(hex.charAt(1) + hex.charAt(1), 16) / 255;
      const b = Number.parseInt(hex.charAt(2) + hex.charAt(2), 16) / 255;
      return [r, g, b, 1];
    }
    if (/^[0-9a-f]{4}$/.test(hex)) {
      const r = Number.parseInt(hex.charAt(0) + hex.charAt(0), 16) / 255;
      const g = Number.parseInt(hex.charAt(1) + hex.charAt(1), 16) / 255;
      const b = Number.parseInt(hex.charAt(2) + hex.charAt(2), 16) / 255;
      const a = Number.parseInt(hex.charAt(3) + hex.charAt(3), 16) / 255;
      return [r, g, b, a];
    }
    if (/^[0-9a-f]{6}$/.test(hex)) {
      const r = Number.parseInt(hex.slice(0, 2), 16) / 255;
      const g = Number.parseInt(hex.slice(2, 4), 16) / 255;
      const b = Number.parseInt(hex.slice(4, 6), 16) / 255;
      return [r, g, b, 1];
    }
    if (/^[0-9a-f]{8}$/.test(hex)) {
      const r = Number.parseInt(hex.slice(0, 2), 16) / 255;
      const g = Number.parseInt(hex.slice(2, 4), 16) / 255;
      const b = Number.parseInt(hex.slice(4, 6), 16) / 255;
      const a = Number.parseInt(hex.slice(6, 8), 16) / 255;
      return [r, g, b, a];
    }
    throw new Error(`Invalid hex color: "${color}"`);
  }

  const rgbMatch = /^rgba?\(([^)]+)\)$/.exec(trimmed);
  if (rgbMatch) {
    const inner = rgbMatch[1]!.trim();
    let channelsPart = inner;
    let alphaPart: string | undefined;

    if (inner.includes('/')) {
      const slashParts = inner.split('/');
      if (slashParts.length !== 2) {
        throw new Error(`Invalid rgb/rgba color: "${color}"`);
      }
      channelsPart = slashParts[0]!.trim();
      alphaPart = slashParts[1]!.trim();
    }

    const parts = channelsPart.includes(',')
      ? channelsPart.split(',').map((s) => s.trim())
      : channelsPart.split(/\s+/);

    if (parts.length === 4 && alphaPart === undefined) {
      alphaPart = parts[3];
      parts.length = 3;
    }

    if (parts.length !== 3 || parts.some((p) => p.length === 0)) {
      throw new Error(`Invalid rgb/rgba color: "${color}"`);
    }

    const r = parseCssChannel(parts[0]!);
    const g = parseCssChannel(parts[1]!);
    const b = parseCssChannel(parts[2]!);
    const a = alphaPart !== undefined ? parseCssAlpha(alphaPart) : 1;
    if ([r, g, b, a].some((v) => Number.isNaN(v))) {
      throw new Error(`Invalid rgb/rgba channel value: "${color}"`);
    }
    return [r, g, b, a];
  }

  throw new Error(`Unsupported color format: "${color}"`);
}

export function textModeToCode(mode: TextRenderMode): 0 | 1 {
  return mode === 'bitpack-u32' ? TEXT_MODE_BITPACK_U32 : TEXT_MODE_ANAMORPHIC_STROKE;
}

export function shaderKindToBits(kind?: NodeShaderKind): number {
  switch (kind) {
    case 'ca-rule110':
      return NODE_KIND_CA_RULE110;
    case 'sdf-portal':
      return NODE_KIND_SDF_PORTAL;
    case 'oscilloscope':
      return NODE_KIND_OSCILLOSCOPE;
    case 'moire-reticle':
      return NODE_KIND_MOIRE_RETICLE;
    case 'catoptric-cylinder':
      return NODE_KIND_CATOPTRIC_CYLINDER;
    case 'catoptric-cone':
      return NODE_KIND_CATOPTRIC_CONE;
    case 'hyper-slice-4d':
      return NODE_KIND_HYPER_SLICE_4D;
    case 'hopf-manifold':
      return NODE_KIND_HOPF_MANIFOLD;
    case 'droste-conformal':
      return NODE_KIND_DROSTE_CONFORMAL;
    case 'loop-blinn-bezier':
      return NODE_KIND_LOOP_BLINN_BEZIER;
    case 'looking-glass':
      return NODE_KIND_LOOKING_GLASS;
    case 'fluid-raytrace':
      return NODE_KIND_FLUID_RAYTRACE;
    case 'standard':
    case undefined:
      return NODE_KIND_STANDARD;
    default:
      return NODE_KIND_STANDARD;
  }
}

export function proceduralKindToCode(kind: ProceduralKind): 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 {
  switch (kind) {
    case 'lorenz':
      return PROCEDURAL_KIND_LORENZ;
    case 'thomas':
      return PROCEDURAL_KIND_THOMAS;
    case 'hilbert':
      return PROCEDURAL_KIND_HILBERT;
    case 'cylindrical-anamorph':
      return PROCEDURAL_KIND_CYLINDRICAL_ANAMORPH;
    case 'conical-anamorph':
      return PROCEDURAL_KIND_CONICAL_ANAMORPH;
    case 'spherical-anamorph':
      return PROCEDURAL_KIND_SPHERICAL_ANAMORPH;
    case 'polytope-24cell':
      return PROCEDURAL_KIND_POLYTOPE_24CELL;
    case 'hopf-fibration':
      return PROCEDURAL_KIND_HOPF_FIBRATION;
    case 'clifford-torus':
      return PROCEDURAL_KIND_CLIFFORD_TORUS;
    case 'hat-monotile':
      return PROCEDURAL_KIND_HAT_MONOTILE;
    default:
      return PROCEDURAL_KIND_LORENZ;
  }
}

export function metricModeToCode(mode?: MetricMode): -1 | 0 | 1 | 2 {
  switch (mode) {
    case 'euclidean':
      return METRIC_EUCLIDEAN;
    case 'hyperbolic':
      return METRIC_HYPERBOLIC;
    case 'nil':
      return METRIC_NIL;
    case undefined:
      return -1;
    default:
      return -1;
  }
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/** Encode a UTF-8 string into a standalone transferable ArrayBuffer. */
export function encodeTextBuffer(text: string): ArrayBuffer {
  const bytes = textEncoder.encode(text);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/** Decode a UTF-8 ArrayBuffer back to a string. */
export function decodeTextBuffer(buffer: ArrayBuffer): string {
  return textDecoder.decode(new Uint8Array(buffer));
}

export function encodeResizePacket(width: number, height: number, dpr: number): ArrayBuffer {
  const buf = new ArrayBuffer(4 * 4);
  const f32 = new Float32Array(buf);
  f32[0] = OP_RESIZE;
  f32[1] = width;
  f32[2] = height;
  f32[3] = dpr;
  return buf;
}

export function encodeWheelPacket(
  deltaX: number,
  deltaY: number,
  deltaZ: number,
  ctrlOrMeta: boolean | number,
  clientX: number,
  clientY: number
): ArrayBuffer {
  const buf = new ArrayBuffer(7 * 4);
  const f32 = new Float32Array(buf);
  f32[0] = OP_WHEEL;
  f32[1] = deltaX;
  f32[2] = deltaY;
  f32[3] = deltaZ;
  f32[4] = typeof ctrlOrMeta === 'boolean' ? (ctrlOrMeta ? 1 : 0) : ctrlOrMeta;
  f32[5] = clientX;
  f32[6] = clientY;
  return buf;
}

export function encodePointerMovePacket(x: number, y: number, buttons: number): ArrayBuffer {
  const buf = new ArrayBuffer(4 * 4);
  const f32 = new Float32Array(buf);
  f32[0] = OP_POINTER_MOVE;
  f32[1] = x;
  f32[2] = y;
  f32[3] = buttons;
  return buf;
}

export function encodePointerDownPacket(
  x: number,
  y: number,
  button: number,
  buttons: number
): ArrayBuffer {
  const buf = new ArrayBuffer(5 * 4);
  const f32 = new Float32Array(buf);
  f32[0] = OP_POINTER_DOWN;
  f32[1] = x;
  f32[2] = y;
  f32[3] = button;
  f32[4] = buttons;
  return buf;
}

export function encodePointerUpPacket(
  x: number,
  y: number,
  button: number,
  buttons: number
): ArrayBuffer {
  const buf = new ArrayBuffer(5 * 4);
  const f32 = new Float32Array(buf);
  f32[0] = OP_POINTER_UP;
  f32[1] = x;
  f32[2] = y;
  f32[3] = button;
  f32[4] = buttons;
  return buf;
}

export function encodeKeyStepPacket(
  dx: number,
  dy: number,
  dz: number,
  modifiers: number
): ArrayBuffer {
  const buf = new ArrayBuffer(5 * 4);
  const f32 = new Float32Array(buf);
  f32[0] = OP_KEY_STEP;
  f32[1] = dx;
  f32[2] = dy;
  f32[3] = dz;
  f32[4] = modifiers;
  return buf;
}

export function encodeAddNodePacket(id: number, config: NodeConfig): ArrayBuffer {
  const buf = new ArrayBuffer(16 * 4);
  const f32 = new Float32Array(buf);
  const u32 = new Uint32Array(buf);
  const color = config.color !== undefined ? parseColor(config.color) : ([1, 1, 1, 1] as RGBA);
  const visible = config.visible !== false;
  const interactive = config.interactive !== false;
  const portalIdBits = config.portal
    ? (Math.min(6, Math.max(1, Math.round(config.portalId ?? 1))) & 0x7) << NODE_PORTAL_ID_SHIFT
    : 0;
  const kindBits = (shaderKindToBits(config.shaderKind) & 0x0f) << NODE_KIND_SHIFT;
  const flags =
    (visible ? NODE_FLAG_VISIBLE : 0) |
    (interactive ? NODE_FLAG_INTERACTIVE : 0) |
    (config.portal ? NODE_FLAG_PORTAL : 0) |
    portalIdBits |
    kindBits;

  f32[0] = OP_ADD_NODE;
  u32[1] = id >>> 0;
  f32[2] = config.x;
  f32[3] = config.y;
  f32[4] = config.z;
  f32[5] = config.width;
  f32[6] = config.height;
  f32[7] = config.rotation ?? 0;
  f32[8] = color[0];
  f32[9] = color[1];
  f32[10] = color[2];
  f32[11] = color[3];
  f32[12] = config.cornerRadius ?? 0;
  f32[13] = config.borderWidth ?? 0;
  u32[14] = (config.chamberId ?? 0) >>> 0;
  u32[15] = flags >>> 0;
  return buf;
}

export function encodeAddLinePacket(id: number, config: LineConfig): ArrayBuffer {
  const buf = new ArrayBuffer(16 * 4);
  const f32 = new Float32Array(buf);
  const u32 = new Uint32Array(buf);
  const color = config.color !== undefined ? parseColor(config.color) : ([1, 1, 1, 1] as RGBA);
  const focalZ = config.focalZ ?? (config.z0 + config.z1) * 0.5;

  f32[0] = OP_ADD_LINE;
  u32[1] = id >>> 0;
  f32[2] = config.x0;
  f32[3] = config.y0;
  f32[4] = config.z0;
  f32[5] = config.x1;
  f32[6] = config.y1;
  f32[7] = config.z1;
  f32[8] = config.thickness ?? 1.0;
  f32[9] = color[0];
  f32[10] = color[1];
  f32[11] = color[2];
  f32[12] = color[3];
  f32[13] = focalZ;
  f32[14] = config.scatterDz ?? 0;
  u32[15] = (config.groupId ?? 0) >>> 0;
  return buf;
}

export function encodeSetScatterPacket(strength: number): ArrayBuffer {
  const buf = new ArrayBuffer(2 * 4);
  const f32 = new Float32Array(buf);
  f32[0] = OP_SET_SCATTER;
  f32[1] = strength;
  return buf;
}

export function encodeFlyToPacket(
  x: number,
  y: number,
  z: number,
  durationMs: number
): ArrayBuffer {
  const buf = new ArrayBuffer(5 * 4);
  const f32 = new Float32Array(buf);
  f32[0] = OP_FLY_TO;
  f32[1] = x;
  f32[2] = y;
  f32[3] = z;
  f32[4] = durationMs;
  return buf;
}

export function encodeSetReducedMotionPacket(enabled: boolean): ArrayBuffer {
  const buf = new ArrayBuffer(2 * 4);
  const f32 = new Float32Array(buf);
  f32[0] = OP_SET_REDUCED_MOTION;
  f32[1] = enabled ? 1.0 : 0.0;
  return buf;
}

export function encodeDestroyPacket(): ArrayBuffer {
  const buf = new ArrayBuffer(1 * 4);
  const f32 = new Float32Array(buf);
  f32[0] = OP_DESTROY;
  return buf;
}

export function encodeTriggerPulse(originZ?: number): ArrayBuffer {
  const buf = new ArrayBuffer(3 * 4);
  const f32 = new Float32Array(buf);
  const hasCustomZ = originZ !== undefined && Number.isFinite(originZ);
  f32[0] = OP_TRIGGER_PULSE;
  f32[1] = hasCustomZ ? 1 : 0;
  f32[2] = hasCustomZ ? originZ : 0;
  return buf;
}

export const encodeTriggerPulsePacket = encodeTriggerPulse;

export function encodeSetFx(options: FxOptions): ArrayBuffer {
  const buf = new ArrayBuffer(5 * 4);
  const f32 = new Float32Array(buf);
  f32[0] = OP_SET_FX;
  f32[1] =
    options.vortexEnabled === undefined ? -1 : options.vortexEnabled ? 1 : 0;
  f32[2] = options.chromaticStrength ?? -1;
  f32[3] = options.warpStrength ?? -1;
  f32[4] = metricModeToCode(options.metricMode);
  return buf;
}

export const encodeSetFxPacket = encodeSetFx;

export function encodeAddProcedural(id: number, config: ProceduralConfig): ArrayBuffer {
  const buf = new ArrayBuffer(16 * 4);
  const f32 = new Float32Array(buf);
  const u32 = new Uint32Array(buf);
  const color = config.color !== undefined ? parseColor(config.color) : ([1, 1, 1, 1] as RGBA);
  const defaultDetail =
    config.kind === 'hilbert'
      ? 4
      : config.kind === 'lorenz' || config.kind === 'thomas'
        ? 900
        : 0;

  f32[0] = OP_ADD_PROCEDURAL;
  u32[1] = id >>> 0;
  u32[2] = proceduralKindToCode(config.kind) >>> 0;
  f32[3] = config.x;
  f32[4] = config.y;
  f32[5] = config.z;
  f32[6] = config.scale ?? 1.0;
  f32[7] = config.detail ?? defaultDetail;
  f32[8] = config.thickness ?? 1.0;
  f32[9] = color[0];
  f32[10] = color[1];
  f32[11] = color[2];
  f32[12] = color[3];
  f32[13] = config.focalZ ?? config.z;
  f32[14] = config.scatterDz ?? 0;
  u32[15] = (config.groupId ?? 0) >>> 0;
  return buf;
}

export const encodeAddProceduralPacket = encodeAddProcedural;

export function encodeSetTheme(mode: ThemeMode, background?: ColorInput): ArrayBuffer {
  const buf = new ArrayBuffer(6 * 4);
  const f32 = new Float32Array(buf);
  const inverted = mode === 'phosphor' ? 1.0 : 0.0;
  const defaultBg = mode === 'phosphor' ? '#07090D' : '#F2EFE9';
  const rgba = parseColor(background ?? defaultBg);
  f32[0] = OP_SET_THEME;
  f32[1] = inverted;
  f32[2] = rgba[0];
  f32[3] = rgba[1];
  f32[4] = rgba[2];
  f32[5] = rgba[3];
  return buf;
}

export const encodeSetThemePacket = encodeSetTheme;

export function encodeSetOrbit(
  yaw: number,
  pitch: number,
  focusZ: number,
  isolationStrength: number
): ArrayBuffer {
  const buf = new ArrayBuffer(5 * 4);
  const f32 = new Float32Array(buf);
  f32[0] = OP_SET_ORBIT;
  f32[1] = yaw;
  f32[2] = pitch;
  f32[3] = focusZ;
  f32[4] = isolationStrength;
  return buf;
}

export const encodeSetOrbitPacket = encodeSetOrbit;

export function encodeSetPortalRoom(roomId: number, roomFade = 1.0): ArrayBuffer {
  const buf = new ArrayBuffer(3 * 4);
  const f32 = new Float32Array(buf);
  f32[0] = OP_SET_PORTAL_ROOM;
  f32[1] = roomId;
  f32[2] = roomFade;
  return buf;
}

export const encodeSetPortalRoomPacket = encodeSetPortalRoom;

export function encodeClearGroup(groupId: number): ArrayBuffer {
  const buf = new ArrayBuffer(2 * 4);
  const f32 = new Float32Array(buf);
  const u32 = new Uint32Array(buf);
  f32[0] = OP_CLEAR_GROUP;
  u32[1] = groupId >>> 0;
  return buf;
}

export const encodeClearGroupPacket = encodeClearGroup;

/**
 * Pure decoder for transferable Float32Array/Uint32Array command packets.
 * Mirrors the Rust `process_command_packet` decoding rules in `contracts/protocol.md` §4.2.
 */
export function decodeCommandPacket(buffer: ArrayBuffer): DecodedCommand {
  const f32 = new Float32Array(buffer);
  const u32 = new Uint32Array(buffer);
  if (f32.length === 0) {
    throw new Error('Empty command packet');
  }
  const op = f32[0];
  switch (op) {
    case OP_RESIZE:
      return {
        op: OP_RESIZE,
        width: f32[1]!,
        height: f32[2]!,
        dpr: f32[3]!,
      };
    case OP_WHEEL:
      return {
        op: OP_WHEEL,
        deltaX: f32[1]!,
        deltaY: f32[2]!,
        deltaZ: f32[3]!,
        ctrlOrMeta: f32[4]!,
        clientX: f32[5]!,
        clientY: f32[6]!,
      };
    case OP_POINTER_MOVE:
      return {
        op: OP_POINTER_MOVE,
        x: f32[1]!,
        y: f32[2]!,
        buttons: f32[3]!,
      };
    case OP_POINTER_DOWN:
      return {
        op: OP_POINTER_DOWN,
        x: f32[1]!,
        y: f32[2]!,
        button: f32[3]!,
        buttons: f32[4]!,
      };
    case OP_POINTER_UP:
      return {
        op: OP_POINTER_UP,
        x: f32[1]!,
        y: f32[2]!,
        button: f32[3]!,
        buttons: f32[4]!,
      };
    case OP_KEY_STEP:
      return {
        op: OP_KEY_STEP,
        dx: f32[1]!,
        dy: f32[2]!,
        dz: f32[3]!,
        modifiers: f32[4]!,
      };
    case OP_ADD_NODE:
      return {
        op: OP_ADD_NODE,
        id: u32[1]!,
        x: f32[2]!,
        y: f32[3]!,
        z: f32[4]!,
        width: f32[5]!,
        height: f32[6]!,
        rotation: f32[7]!,
        color: [f32[8]!, f32[9]!, f32[10]!, f32[11]!],
        cornerRadius: f32[12]!,
        borderWidth: f32[13]!,
        chamberId: u32[14]!,
        flags: u32[15]!,
      };
    case OP_ADD_LINE:
      return {
        op: OP_ADD_LINE,
        id: u32[1]!,
        x0: f32[2]!,
        y0: f32[3]!,
        z0: f32[4]!,
        x1: f32[5]!,
        y1: f32[6]!,
        z1: f32[7]!,
        thickness: f32[8]!,
        color: [f32[9]!, f32[10]!, f32[11]!, f32[12]!],
        focalZ: f32[13]!,
        scatterDz: f32[14]!,
        groupId: u32[15]!,
      };
    case OP_SET_SCATTER:
      return {
        op: OP_SET_SCATTER,
        strength: f32[1]!,
      };
    case OP_FLY_TO:
      return {
        op: OP_FLY_TO,
        x: f32[1]!,
        y: f32[2]!,
        z: f32[3]!,
        durationMs: f32[4]!,
      };
    case OP_SET_REDUCED_MOTION:
      return {
        op: OP_SET_REDUCED_MOTION,
        enabled: f32[1]! >= 0.5,
      };
    case OP_DESTROY:
      return { op: OP_DESTROY };
    case OP_TRIGGER_PULSE:
      return {
        op: OP_TRIGGER_PULSE,
        useCustomZ: f32[1]!,
        customZ: f32[2]!,
      };
    case OP_SET_FX:
      return {
        op: OP_SET_FX,
        vortexEnabled: f32[1]!,
        chromaticStrength: f32[2]!,
        warpStrength: f32[3]!,
        metricMode: f32.length >= 5 ? f32[4]! : -1,
      };
    case OP_ADD_PROCEDURAL:
      return {
        op: OP_ADD_PROCEDURAL,
        id: u32[1]!,
        kind: u32[2]!,
        x: f32[3]!,
        y: f32[4]!,
        z: f32[5]!,
        scale: f32[6]!,
        detail: f32[7]!,
        thickness: f32[8]!,
        color: [f32[9]!, f32[10]!, f32[11]!, f32[12]!],
        focalZ: f32[13]!,
        scatterDz: f32[14]!,
        groupId: u32[15]!,
      };
    case OP_SET_THEME:
      return {
        op: OP_SET_THEME,
        inverted: f32[1]!,
        background: [f32[2]!, f32[3]!, f32[4]!, f32[5]!],
      };
    case OP_SET_ORBIT:
      return {
        op: OP_SET_ORBIT,
        yaw: f32[1]!,
        pitch: f32[2]!,
        focusZ: f32[3]!,
        isolationStrength: f32[4]!,
      };
    case OP_SET_PORTAL_ROOM:
      return {
        op: OP_SET_PORTAL_ROOM,
        roomId: f32[1]!,
        roomFade: f32[2]!,
      };
    case OP_CLEAR_GROUP:
      return {
        op: OP_CLEAR_GROUP,
        groupId: u32[1]!,
      };
    default:
      throw new Error(`Unknown command opcode: ${String(op)}`);
  }
}

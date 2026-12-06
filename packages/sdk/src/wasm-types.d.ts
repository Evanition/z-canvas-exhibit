/**
 * Ambient TypeScript declaration shim for the wasm-pack output generated in
 * `packages/sdk/src/wasm/z_canvas_core.js` during Phase 2 (`npm run build:wasm`).
 */
declare module '*/wasm/z_canvas_core.js' {
  export type WasmProcessResult =
    | {
        kind: 'click';
        nodeId: number;
        x: number;
        y: number;
        z: number;
        screenX: number;
        screenY: number;
      }
    | {
        kind: 'hover';
        nodeId: number | null;
        x: number;
        y: number;
        z: number;
        screenX: number;
        screenY: number;
      }
    | {
        kind: 'destroy';
      }
    | null
    | undefined;

  export interface WasmProjectedPoint {
    x: number;
    y: number;
    scale: number;
    visible: boolean;
  }

  export interface WasmRenderStats {
    fps: number;
    frameTimeMs: number;
    cameraZ: number;
    originShift: number;
    nodeCount: number;
    visibleNodes: number;
    strokeCount: number;
    glyphCount: number;
    culledCount: number;
    drawCalls: number;
  }

  export class ZCanvasEngine {
    static new(
      canvas: OffscreenCanvas,
      near: number,
      far: number,
      bgR: number,
      bgG: number,
      bgB: number,
      bgA: number,
      width: number,
      height: number,
      dpr: number,
      reducedMotion: boolean
    ): Promise<ZCanvasEngine>;

    process_command_packet(data: Float32Array): WasmProcessResult;

    add_text(
      id: number,
      x: number,
      y: number,
      z: number,
      mode: number,
      fontSize: number,
      r: number,
      g: number,
      b: number,
      a: number,
      focalZ: number,
      letterSpacing: number,
      chamberId: number,
      text: string
    ): void;

    render_frame(dtSec: number): WasmRenderStats;

    project_node(nodeId: number): WasmProjectedPoint;

    adapter_name(): string;

    destroy?(): void;

    free(): void;
  }

  export default function init(moduleOrPath?: unknown): Promise<unknown>;
}

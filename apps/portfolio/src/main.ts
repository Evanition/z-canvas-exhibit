import {
  InfiniteCanvas,
  WebGPUUnsupportedError,
  type CanvasStats,
  type MetricMode,
  type NodeClickEvent,
  type NodePointerEvent,
  type ThemeMode,
} from '@z-canvas/sdk';
import { createSpatialAudioController } from './audio.js';
import {
  createReducedMotionStage,
  mountA11yMirror,
  renderWebGPUFallback,
} from './a11y.js';
import {
  ARCHITECTURE_LAYERS,
  ARCHIVE_COUNT,
  CATOPTRIC_BENCHES,
  CATOPTRIC_SPHERICAL_SUMMARY,
  HYPERSPACE_24CELL_SUMMARY,
  HYPERSPACE_BENCHES,
  METRIC_CYCLE,
  MILESTONES,
  MONOLITH_COPY,
  NON_EUC_BENCHES,
  NON_EUC_PAPERS_SUMMARY,
  TERMINAL_ACTIONS,
  WAYPOINTS,
  estimateAnamorphicWidth,
  estimateBitpackWidth,
  getArchiveEntry,
  type CatoptricBenchSpec,
  type ChamberId,
  type HyperspaceBenchSpec,
  type NonEucBenchSpec,
  type SubsystemNodeSpec,
  type TerminalActionSpec,
} from './content.js';
import { createHud, type HoverTelemetry, type HudController } from './hud.js';
import './style.css';

interface DetailPayload {
  nodeId: number | null;
  kicker: string;
  title: string;
  summary: string;
  metrics: Array<{ label: string; value: string }>;
  codeSnippet: string;
  linkLabel?: string;
  linkHref?: string;
  coordsText: string;
  inspectable3d?: boolean;
  focusZ?: number;
  returnZ?: number;
  cycleLoopAction?: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function isInteractiveControlTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (isEditableTarget(target)) return true;
  const tag = target.tagName;
  return tag === 'BUTTON' || tag === 'A' || target.getAttribute('role') === 'button';
}

function buildPolygonRing(
  canvas: InfiniteCanvas,
  sides: number,
  radius: number,
  z: number,
  color: [number, number, number, number],
  chamberId: number,
  thickness = 1.8
): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < sides; i++) {
    const angle = (i / sides) * Math.PI * 2 - Math.PI / 2;
    pts.push({
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius * 0.72,
    });
  }
  for (let i = 0; i < sides; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % sides]!;
    canvas.addLine({
      x0: a.x,
      y0: a.y,
      z0: z,
      x1: b.x,
      y1: b.y,
      z1: z,
      thickness,
      color,
      focalZ: z,
      groupId: chamberId,
    });
  }
  return pts;
}

const ARCHIVE_FLOATS_PER_NODE = 10;

async function loadArchiveTransforms(): Promise<Float32Array | null> {
  if (typeof fetch !== 'function' || typeof DecompressionStream !== 'function') {
    return null;
  }
  try {
    const archiveUrl = new URL('./archive-10k.bin.gz', window.location.href).href;
    const res = await fetch(archiveUrl);
    if (!res.ok || !res.body) return null;
    const stream = res.body.pipeThrough(new DecompressionStream('gzip'));
    const buffer = await new Response(stream).arrayBuffer();
    if (buffer.byteLength !== ARCHIVE_COUNT * ARCHIVE_FLOATS_PER_NODE * 4) {
      return null;
    }
    return new Float32Array(buffer);
  } catch {
    return null;
  }
}

async function bootstrap(): Promise<void> {
  const canvasEl = document.getElementById('exhibit-canvas') as HTMLCanvasElement | null;
  const hudRoot = document.getElementById('hud-root');
  const overlayRoot = document.getElementById('overlay-root');
  const rmStageRoot = document.getElementById('reduced-motion-stage');
  const fallbackRoot = document.getElementById('fallback-root');
  const a11yRoot = document.getElementById('a11y-root');

  if (!canvasEl || !hudRoot || !overlayRoot || !rmStageRoot || !fallbackRoot || !a11yRoot) {
    throw new Error('Missing required portfolio DOM mount points.');
  }

  const mql =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  let reducedMotion = mql?.matches ?? false;
  let latestCameraZ = 0;

  const archiveTransformsPromise = loadArchiveTransforms();

  document.documentElement.dataset.theme = 'paper';

  let canvas: InfiniteCanvas;
  try {
    canvas = await InfiniteCanvas.create({
      canvas: canvasEl,
      nearPlane: 10,
      farPlane: 2050,
      background: '#F2EFE9',
    });
  } catch (err) {
    const message =
      err instanceof WebGPUUnsupportedError
        ? `${err.code}: ${err.message}`
        : err instanceof Error
          ? err.message
          : String(err);
    hudRoot.style.display = 'none';
    rmStageRoot.hidden = true;
    canvasEl.style.display = 'none';
    renderWebGPUFallback(fallbackRoot, message);
    return;
  }

  const rmStage = createReducedMotionStage(rmStageRoot);
  rmStage.setEnabled(reducedMotion, latestCameraZ);

  let vortexEnabled = !reducedMotion;
  let metricMode: MetricMode = 'euclidean';
  let themeMode: ThemeMode = 'paper';
  let hudRef: HudController | null = null;

  if (mql) {
    const onMotionChange = (event: MediaQueryListEvent): void => {
      if (!fallbackRoot.hidden) return;
      reducedMotion = event.matches;
      rmStage.setEnabled(reducedMotion, latestCameraZ);
      vortexEnabled = !reducedMotion;
      canvas.setFxOptions({ vortexEnabled });
      hudRef?.setVortexEnabled(vortexEnabled);
    };
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onMotionChange);
    }
  }

  canvas.setTheme('paper', '#F2EFE9');
  canvas.setScatterStrength(1.0);
  canvas.setFxOptions({
    vortexEnabled,
    chromaticStrength: 0.85,
    warpStrength: 1.0,
    metricMode,
  });

  const catoptricByNodeId = new Map<number, CatoptricBenchSpec>();
  const nodeIdByCatoptricId = new Map<string, number>();
  const hyperspaceByNodeId = new Map<number, HyperspaceBenchSpec>();
  const nodeIdByHyperspaceId = new Map<string, number>();
  const nonEucByNodeId = new Map<number, NonEucBenchSpec>();
  const nodeIdByNonEucId = new Map<string, number>();
  const subsystemByNodeId = new Map<number, SubsystemNodeSpec>();
  const nodeIdBySubsystemId = new Map<string, number>();
  const archiveIndexByNodeId = new Map<number, number>();
  const archiveNodeIdByIndex = new Map<number, number>();
  const terminalByNodeId = new Map<number, TerminalActionSpec>();

  // =========================================================================
  // CHAMBER 1 (Z = 0): The Anamorphic Monolith
  // =========================================================================
  {
    // Structural Aperiodic Einstein "Hat" Monotile archway framing the Monolith
    canvas.addProcedural({
      kind: 'hat-monotile',
      x: 0,
      y: 0,
      z: -340,
      scale: 420,
      detail: 7,
      thickness: 1.15,
      color: [0.275, 0.271, 0.259, 0.56],
      focalZ: 0,
      groupId: 1,
    });

    // Raymarched 3D SDF Tesseract/Gyroid Portal floating behind the Monolith typography
    canvas.addNode({
      x: 0,
      y: 0,
      z: -240,
      width: 360,
      height: 360,
      shaderKind: 'sdf-portal',
      interactive: false,
      color: [0.067, 0.067, 0.067, 0.72],
      chamberId: 1,
    });

    const addCenteredAnamorphic = (
      text: string,
      y: number,
      fontSize: number,
      color: [number, number, number, number],
      letterSpacing = 0.04
    ): void => {
      const width = estimateAnamorphicWidth(text, fontSize, letterSpacing);
      canvas.addText({
        text,
        x: -width * 0.5,
        y,
        z: 0,
        mode: 'anamorphic-stroke',
        fontSize,
        color,
        focalZ: 0,
        letterSpacing,
        chamberId: 1,
      });
    };

    addCenteredAnamorphic(MONOLITH_COPY.eyebrow, 118, 15, [1.0, 0.231, 0.0, 0.96], 0.06);
    addCenteredAnamorphic(MONOLITH_COPY.titleLine1, 42, 42, [0.067, 0.067, 0.067, 1.0], 0.04);
    addCenteredAnamorphic(MONOLITH_COPY.titleLine2, -26, 56, [0.0, 0.267, 0.8, 0.98], 0.06);
    addCenteredAnamorphic(MONOLITH_COPY.tagline, -104, 14, [0.275, 0.271, 0.259, 0.94], 0.04);

    // 56 sculptural wireframe shards spanning Z = +400 to Z = -600 around focalZ = 0
    const shardCount = 56;
    for (let i = 0; i < shardCount; i++) {
      const t = i / (shardCount - 1);
      const angle = i * 2.3999632;
      const rInner = 195 + (i % 5) * 32;
      const rOuter = rInner + 55 + (i % 4) * 28;
      const z0 = 400 - t * 1000;
      const z1 = z0 - 65 + ((i % 3) - 1) * 40;
      const dz = ((i % 9) - 4) * 55;
      const isAccent = i % 4 === 0;

      canvas.addLine({
        x0: Math.cos(angle) * rInner,
        y0: Math.sin(angle) * rInner * 0.66,
        z0,
        x1: Math.cos(angle + 0.19) * rOuter,
        y1: Math.sin(angle + 0.19) * rOuter * 0.66,
        z1,
        thickness: isAccent ? 2.1 : 1.3,
        color: isAccent ? [1.0, 0.231, 0.0, 0.78] : [0.275, 0.271, 0.259, 0.45],
        focalZ: 0,
        scatterDz: dz,
        groupId: 1,
      });
    }
  }

  // =========================================================================
  // CHAMBER 2 (Z = -1050): Catoptric Anamorphosis Optics Lab
  // =========================================================================
  {
    const opticsTitle = CATOPTRIC_SPHERICAL_SUMMARY.title;
    const opticsTitleW = estimateAnamorphicWidth(opticsTitle, 16, 0.05);
    canvas.addText({
      text: opticsTitle,
      x: -opticsTitleW * 0.5,
      y: 138,
      z: -1050,
      mode: 'anamorphic-stroke',
      fontSize: 16,
      color: [0.067, 0.067, 0.067, 0.96],
      focalZ: -1050,
      letterSpacing: 0.05,
      chamberId: 2,
    });

    // Upper center: WASM-computed spherical anamorphosis sculpture
    canvas.addProcedural({
      kind: 'spherical-anamorph',
      x: 0,
      y: 138,
      z: -1120,
      scale: 115,
      detail: 5,
      thickness: 1.2,
      color: [0.0, 0.267, 0.8, 0.78],
      focalZ: -1050,
      groupId: 2,
    });

    for (const bench of CATOPTRIC_BENCHES) {
      const isFluid = bench.id === 'optics-fluid';
      const nodeId = canvas.addNode({
        x: bench.x,
        y: bench.y,
        z: bench.z,
        width: bench.width,
        height: bench.height,
        shaderKind: bench.shaderKind,
        interactive: true,
        color: bench.color,
        cornerRadius: 0,
        borderWidth: isFluid ? 1.2 : 1.5,
        chamberId: 2,
      });
      catoptricByNodeId.set(nodeId, bench);
      nodeIdByCatoptricId.set(bench.id, nodeId);

      // WASM-computed exact anamorphosis grid & optical reflection rays flanking lower fluid basin
      if (bench.proceduralKind && bench.proceduralColor) {
        canvas.addProcedural({
          kind: bench.proceduralKind,
          x: bench.x < 0 ? -185 : 185,
          y: -126,
          z: -1020,
          scale: 96,
          detail: 6,
          thickness: 1.3,
          color: bench.proceduralColor,
          focalZ: -1050,
          groupId: 2,
        });
      }

      const labelFontSize = isFluid ? 7.0 : 7.4;
      const labelW = estimateBitpackWidth(bench.label, labelFontSize, 0.05);
      canvas.addText({
        text: bench.label,
        x: bench.x - labelW * 0.5,
        y: isFluid ? -182 : bench.y - bench.height * 0.5 - 14,
        z: bench.z + 0.5,
        mode: 'bitpack-u32',
        fontSize: labelFontSize,
        color: bench.color,
        focalZ: bench.z,
        letterSpacing: 0.05,
        chamberId: 2,
      });
    }
  }

  // =========================================================================
  // CHAMBER 3 (Z = -2000): The Chronological Core Sample
  // =========================================================================
  {
    const ringVertices: Array<Array<{ x: number; y: number }>> = [];
    for (let idx = 0; idx < MILESTONES.length; idx++) {
      const milestone = MILESTONES[idx]!;
      const verts = buildPolygonRing(
        canvas,
        milestone.sides,
        milestone.radius,
        milestone.z,
        milestone.color,
        3,
        2.0
      );
      ringVertices.push(verts);

      // Perimeter bitpack-u32 telemetry placed within safe optical bounds [-220..+220, -115..+125]
      // so all 5 rings' labels remain separated in perspective and clear of edges/HUD.
      let yearX = 0;
      let yearY = 0;
      let yearSize = 15;
      let roleX = 0;
      let roleY = 0;
      let roleSize = 8.8;
      let hiX = 0;
      let hiY = 0;
      let hiSize = 7.2;

      if (idx === 0) {
        // 2022 (Z=-1500): upper-right shoulder inside safe frame
        yearSize = 14;
        roleSize = 8.0;
        hiSize = 6.8;
        yearX = 112;
        yearY = 122;
        roleX = 112;
        roleY = 104;
        hiX = 112;
        hiY = 92;
      } else if (idx === 1) {
        // 2023 (Z=-1750): upper-left flank clear of 2024 ring and top HUD
        yearSize = 12.5;
        roleSize = 7.2;
        hiSize = 6.0;
        yearX = -210;
        yearY = 96;
        roleX = -210;
        roleY = 80;
        hiX = -210;
        hiY = 68;
      } else if (idx === 2) {
        // 2024 (Z=-2000): centered above ring (clears top HUD completely)
        yearSize = 15;
        roleSize = 8.8;
        hiSize = 7.2;
        yearX = -estimateBitpackWidth(milestone.year, yearSize, 0.08) * 0.5;
        yearY = 122;
        roleX = -estimateBitpackWidth(milestone.role, roleSize, 0.06) * 0.5;
        roleY = 104;
        hiX = -estimateBitpackWidth(milestone.highlight, hiSize, 0.05) * 0.5;
        hiY = 91;
      } else if (idx === 3) {
        // 2025 (Z=-2250): centered below 2025 ring inside safe lower bound
        yearSize = 16;
        roleSize = 9.2;
        hiSize = 7.2;
        yearX = -estimateBitpackWidth(milestone.year, yearSize, 0.08) * 0.5;
        yearY = -74;
        roleX = -estimateBitpackWidth(milestone.role, roleSize, 0.06) * 0.5;
        roleY = -92;
        hiX = -estimateBitpackWidth(milestone.highlight, hiSize, 0.05) * 0.5;
        hiY = -106;
      } else {
        // 2026 (Z=-2500): centered inside the innermost focal core ring
        yearSize = 21;
        roleSize = 9.5;
        hiSize = 7.6;
        yearX = -estimateBitpackWidth(milestone.year, yearSize, 0.08) * 0.5;
        yearY = 20;
        roleX = -estimateBitpackWidth(milestone.role, roleSize, 0.06) * 0.5;
        roleY = -4;
        hiX = -estimateBitpackWidth(milestone.highlight, hiSize, 0.05) * 0.5;
        hiY = -20;
      }

      canvas.addText({
        text: milestone.year,
        x: yearX,
        y: yearY,
        z: milestone.z,
        mode: 'bitpack-u32',
        fontSize: yearSize,
        color: milestone.color,
        focalZ: milestone.z,
        letterSpacing: 0.08,
        chamberId: 3,
      });

      canvas.addText({
        text: milestone.role,
        x: roleX,
        y: roleY,
        z: milestone.z,
        mode: 'bitpack-u32',
        fontSize: roleSize,
        color: [0.067, 0.067, 0.067, 0.96],
        focalZ: milestone.z,
        letterSpacing: 0.06,
        chamberId: 3,
      });

      canvas.addText({
        text: milestone.highlight,
        x: hiX,
        y: hiY,
        z: milestone.z,
        mode: 'bitpack-u32',
        fontSize: hiSize,
        color: [0.275, 0.271, 0.259, 0.9],
        focalZ: milestone.z,
        letterSpacing: 0.05,
        chamberId: 3,
      });
    }

    // Axial core-sample guide lines connecting rings across Z = -1500 to -2500
    for (let k = 0; k < 4; k++) {
      for (let i = 0; i < MILESTONES.length - 1; i++) {
        const m0 = MILESTONES[i]!;
        const m1 = MILESTONES[i + 1]!;
        const v0 = ringVertices[i]![Math.floor((k / 4) * m0.sides)]!;
        const v1 = ringVertices[i + 1]![Math.floor((k / 4) * m1.sides)]!;
        canvas.addLine({
          x0: v0.x,
          y0: v0.y,
          z0: m0.z,
          x1: v1.x,
          y1: v1.y,
          z1: m1.z,
          thickness: 1.1,
          color: [0.275, 0.271, 0.259, 0.42],
          focalZ: -2000,
          groupId: 3,
        });
      }
    }

    // Flanking Moiré Astrolabe Reticles & Rule 110 Cellular Automaton telemetry panels
    canvas.addNode({
      x: -205,
      y: 52,
      z: -1750,
      width: 92,
      height: 92,
      shaderKind: 'moire-reticle',
      interactive: false,
      color: [0.067, 0.067, 0.067, 0.92],
      chamberId: 3,
    });
    canvas.addNode({
      x: 205,
      y: 52,
      z: -1750,
      width: 96,
      height: 64,
      cornerRadius: 0,
      borderWidth: 1.4,
      shaderKind: 'ca-rule110',
      interactive: false,
      color: [0.0, 0.267, 0.8, 0.9],
      chamberId: 3,
    });
    canvas.addNode({
      x: -195,
      y: -52,
      z: -2250,
      width: 96,
      height: 64,
      cornerRadius: 0,
      borderWidth: 1.4,
      shaderKind: 'ca-rule110',
      interactive: false,
      color: [0.067, 0.067, 0.067, 0.9],
      chamberId: 3,
    });
    canvas.addNode({
      x: 195,
      y: -52,
      z: -2250,
      width: 92,
      height: 92,
      shaderKind: 'moire-reticle',
      interactive: false,
      color: [1.0, 0.231, 0.0, 0.92],
      chamberId: 3,
    });

    // Structural cylindrical & conical anamorphic optical arcs intertwined with strata rings
    canvas.addProcedural({
      kind: 'cylindrical-anamorph',
      x: 0,
      y: 0,
      z: -1850,
      scale: 185,
      detail: 6,
      thickness: 1.1,
      color: [0.0, 0.267, 0.8, 0.45],
      focalZ: -2000,
      groupId: 3,
    });
    canvas.addProcedural({
      kind: 'conical-anamorph',
      x: 0,
      y: 0,
      z: -2150,
      scale: 175,
      detail: 6,
      thickness: 1.1,
      color: [1.0, 0.231, 0.0, 0.45],
      focalZ: -2000,
      groupId: 3,
    });
  }

  // =========================================================================
  // CHAMBER 4 (Z = -3100): 4D Hyperspace Gallery
  // =========================================================================
  {
    const hyperTitle = HYPERSPACE_24CELL_SUMMARY.title;
    const hyperTitleW = estimateAnamorphicWidth(hyperTitle, 16, 0.05);
    canvas.addText({
      text: hyperTitle,
      x: -hyperTitleW * 0.5,
      y: 138,
      z: -3100,
      mode: 'anamorphic-stroke',
      fontSize: 16,
      color: [0.067, 0.067, 0.067, 0.96],
      focalZ: -3100,
      letterSpacing: 0.05,
      chamberId: 4,
    });

    // Upper center: WASM-computed regular 4D 24-cell {3,4,3}
    canvas.addProcedural({
      kind: 'polytope-24cell',
      x: 0,
      y: 138,
      z: -3170,
      scale: 115,
      detail: 6,
      thickness: 1.5,
      color: [0.0, 0.267, 0.8, 0.88],
      focalZ: -3100,
      groupId: 4,
    });

    for (const bench of HYPERSPACE_BENCHES) {
      const nodeId = canvas.addNode({
        x: bench.x,
        y: bench.y,
        z: bench.z,
        width: bench.width,
        height: bench.height,
        shaderKind: bench.shaderKind,
        interactive: true,
        color: bench.color,
        cornerRadius: 0,
        borderWidth: 1.5,
        chamberId: 4,
      });
      hyperspaceByNodeId.set(nodeId, bench);
      nodeIdByHyperspaceId.set(bench.id, nodeId);

      // WASM-computed Hopf Fibration / Clifford Torus below each 4D raymarching bench
      canvas.addProcedural({
        kind: bench.proceduralKind,
        x: bench.x,
        y: -132,
        z: -3060,
        scale: 110,
        detail: 7,
        thickness: bench.id === 'hyperspace-24cell' ? 1.35 : 1.3,
        color: bench.proceduralColor,
        focalZ: -3100,
        groupId: 4,
      });

      const labelW = estimateBitpackWidth(bench.label, 7.4, 0.05);
      canvas.addText({
        text: bench.label,
        x: bench.x - labelW * 0.5,
        y: bench.y - bench.height * 0.5 - 14,
        z: bench.z + 0.5,
        mode: 'bitpack-u32',
        fontSize: 7.4,
        color: bench.color,
        focalZ: bench.z,
        letterSpacing: 0.05,
        chamberId: 4,
      });
    }
  }

  // =========================================================================
  // CHAMBER 5 (Z = -4200): The Exploded Blueprint
  // =========================================================================
  {
    for (let layerIdx = 0; layerIdx < ARCHITECTURE_LAYERS.length; layerIdx++) {
      const layer = ARCHITECTURE_LAYERS[layerIdx]!;

      // Translucent architectural layer plane (non-interactive so deeper portal nodes stay clickable)
      canvas.addNode({
        x: 0,
        y: 0,
        z: layer.z,
        width: layer.width,
        height: layer.height,
        color: layer.fillColor,
        cornerRadius: 0,
        borderWidth: 1.6,
        chamberId: 5,
        interactive: false,
        visible: true,
      });

      canvas.addText({
        text: layer.name,
        x: -layer.width * 0.5 + 16,
        y: layer.height * 0.5 - 16,
        z: layer.z + 0.5,
        mode: 'bitpack-u32',
        fontSize: 11,
        color: [0.067, 0.067, 0.067, 0.95],
        focalZ: layer.z,
        letterSpacing: 0.06,
        chamberId: 5,
      });

      // Interactive Hardware Stencil-Buffer Portal project frames on this plane
      for (const sub of layer.subsystems) {
        const nodeId = canvas.addNode({
          x: sub.x,
          y: sub.y,
          z: sub.z,
          width: sub.width,
          height: sub.height,
          color: sub.color,
          cornerRadius: 0,
          borderWidth: 1.8,
          chamberId: 5,
          interactive: true,
          visible: true,
          portal: true,
        });
        subsystemByNodeId.set(nodeId, sub);
        nodeIdBySubsystemId.set(sub.id, nodeId);

        const labelW = estimateBitpackWidth(sub.shortLabel, 7.4, 0.04);
        canvas.addText({
          text: sub.shortLabel,
          x: sub.x - labelW * 0.5,
          y: sub.y,
          z: sub.z + 0.6,
          mode: 'bitpack-u32',
          fontSize: 7.4,
          color: [0.98, 0.98, 0.97, 0.98],
          focalZ: sub.z,
          letterSpacing: 0.04,
          chamberId: 5,
        });
      }

      // Connect layer corners & subsystem dataflow buses to the next Z-plane
      if (layerIdx < ARCHITECTURE_LAYERS.length - 1) {
        const nextLayer = ARCHITECTURE_LAYERS[layerIdx + 1]!;
        const hw = layer.width * 0.5;
        const hh = layer.height * 0.5;
        const corners: Array<[number, number]> = [
          [-hw, -hh],
          [hw, -hh],
          [hw, hh],
          [-hw, hh],
        ];
        for (const [cx, cy] of corners) {
          canvas.addLine({
            x0: cx,
            y0: cy,
            z0: layer.z,
            x1: cx,
            y1: cy,
            z1: nextLayer.z,
            thickness: 1.2,
            color: [0.275, 0.271, 0.259, 0.42],
            focalZ: (layer.z + nextLayer.z) * 0.5,
            groupId: 5,
          });
        }

        const count = Math.min(layer.subsystems.length, nextLayer.subsystems.length);
        for (let sIdx = 0; sIdx < count; sIdx++) {
          const fromSub = layer.subsystems[sIdx]!;
          const toSub = nextLayer.subsystems[sIdx]!;
          canvas.addLine({
            x0: fromSub.x,
            y0: fromSub.y,
            z0: fromSub.z,
            x1: toSub.x,
            y1: toSub.y,
            z1: toSub.z,
            thickness: 1.6,
            color: [1.0, 0.231, 0.0, 0.64],
            focalZ: (fromSub.z + toSub.z) * 0.5,
            groupId: 5,
          });
        }
      }
    }

    // Velocity-reactive Lissajous Harmonic Oscilloscopes on Worker (Z=-4400) and GPU (Z=-5200) layers
    canvas.addNode({
      x: -165,
      y: 52,
      z: -4399,
      width: 96,
      height: 56,
      cornerRadius: 0,
      borderWidth: 1.4,
      shaderKind: 'oscilloscope',
      interactive: false,
      color: [0.0, 0.267, 0.8, 0.9],
      chamberId: 5,
    });
    canvas.addNode({
      x: 165,
      y: 52,
      z: -5199,
      width: 96,
      height: 56,
      cornerRadius: 0,
      borderWidth: 1.4,
      shaderKind: 'oscilloscope',
      interactive: false,
      color: [1.0, 0.231, 0.0, 0.9],
      chamberId: 5,
    });

    // Space-filling Hilbert Curve etched onto the WASM/Memory layer (Z = -4800)
    canvas.addProcedural({
      kind: 'hilbert',
      x: 0,
      y: 0,
      z: -4800,
      scale: 280,
      detail: 4,
      thickness: 1.4,
      color: [0.067, 0.067, 0.067, 0.56],
      focalZ: -4800,
      groupId: 5,
    });

    // Structural 4D 24-cell & Hopf Fibration wireframes embedded across Blueprint Z-planes
    canvas.addProcedural({
      kind: 'polytope-24cell',
      x: 0,
      y: 0,
      z: -4200,
      scale: 230,
      detail: 6,
      thickness: 1.2,
      color: [0.0, 0.267, 0.8, 0.44],
      focalZ: -4200,
      groupId: 5,
    });
    canvas.addProcedural({
      kind: 'hopf-fibration',
      x: 0,
      y: 0,
      z: -4600,
      scale: 220,
      detail: 6,
      thickness: 1.15,
      color: [0.275, 0.271, 0.259, 0.42],
      focalZ: -4600,
      groupId: 5,
    });
  }

  // =========================================================================
  // CHAMBER 6 (Z = -5900): Non-Euclidean & Illusion Lab
  // =========================================================================
  {
    const nonEucTitle = NON_EUC_PAPERS_SUMMARY.strokeTitle;
    const nonEucTitleW = estimateAnamorphicWidth(nonEucTitle, 16, 0.05);
    canvas.addText({
      text: nonEucTitle,
      x: -nonEucTitleW * 0.5,
      y: 138,
      z: -5900,
      mode: 'anamorphic-stroke',
      fontSize: 16,
      color: [0.067, 0.067, 0.067, 0.96],
      focalZ: -5900,
      letterSpacing: 0.05,
      chamberId: 6,
    });

    // Aperiodic "Hat" Einstein Monotile Backdrop (Smith, Myers, Kaplan & Goodman-Strauss, 2023)
    canvas.addProcedural({
      kind: 'hat-monotile',
      x: 0,
      y: 0,
      z: -5960,
      scale: 320,
      detail: 7,
      thickness: 1.35,
      color: [0.275, 0.271, 0.259, 0.65],
      focalZ: -5900,
      groupId: 6,
    });

    for (const bench of NON_EUC_BENCHES) {
      const nodeId = canvas.addNode({
        x: bench.x,
        y: bench.y,
        z: bench.z,
        width: bench.width,
        height: bench.height,
        shaderKind: bench.shaderKind,
        interactive: true,
        color: bench.color,
        cornerRadius: 0,
        borderWidth: 1.5,
        chamberId: 6,
      });
      nonEucByNodeId.set(nodeId, bench);
      nodeIdByNonEucId.set(bench.id, nodeId);

      const labelW = estimateBitpackWidth(bench.label, 7.4, 0.04);
      canvas.addText({
        text: bench.label,
        x: bench.x - labelW * 0.5,
        y: bench.y - bench.height * 0.5 - 14,
        z: bench.z + 0.5,
        mode: 'bitpack-u32',
        fontSize: 7.4,
        color: bench.color,
        focalZ: bench.z,
        letterSpacing: 0.04,
        chamberId: 6,
      });
    }
  }

  // =========================================================================
  // CHAMBER 7 (Z = -6800): The 10,080-Node Archive Tunnel
  // =========================================================================
  {
    const header = 'ARCHIVE TUNNEL // 10,080 NODES';
    const headerW = estimateBitpackWidth(header, 14, 0.06);
    canvas.addText({
      text: header,
      x: -headerW * 0.5,
      y: 165,
      z: -6020,
      mode: 'bitpack-u32',
      fontSize: 14,
      color: [0.067, 0.067, 0.067, 0.94],
      focalZ: -6020,
      letterSpacing: 0.06,
      chamberId: 7,
    });

    const archiveFloats = await archiveTransformsPromise;
    for (let i = 0; i < ARCHIVE_COUNT; i++) {
      let nodeId: number;
      if (archiveFloats) {
        const base = i * ARCHIVE_FLOATS_PER_NODE;
        nodeId = canvas.addNode({
          x: archiveFloats[base + 0]!,
          y: archiveFloats[base + 1]!,
          z: archiveFloats[base + 2]!,
          width: archiveFloats[base + 3]!,
          height: archiveFloats[base + 4]!,
          rotation: archiveFloats[base + 5]!,
          color: [
            archiveFloats[base + 6]!,
            archiveFloats[base + 7]!,
            archiveFloats[base + 8]!,
            archiveFloats[base + 9]!,
          ],
          cornerRadius: 0,
          borderWidth: 0.8,
          chamberId: 7,
          interactive: true,
          visible: true,
        });
      } else {
        const entry = getArchiveEntry(i);
        nodeId = canvas.addNode({
          x: entry.x,
          y: entry.y,
          z: entry.z,
          width: 16,
          height: 11,
          rotation: (i % 12) * 0.08,
          color: entry.color,
          cornerRadius: 0,
          borderWidth: 0.8,
          chamberId: 7,
          interactive: true,
          visible: true,
        });
      }
      archiveIndexByNodeId.set(nodeId, i);
      archiveNodeIdByIndex.set(i, nodeId);
    }

    // Monumental 3D Lorenz Strange Attractor spiraling down the core axis
    canvas.addProcedural({
      kind: 'lorenz',
      x: 0,
      y: 0,
      z: -6900,
      scale: 280,
      detail: 1400,
      thickness: 1.8,
      color: [0.0, 0.267, 0.8, 0.85],
      focalZ: -6800,
      groupId: 7,
    });
  }

  // =========================================================================
  // CHAMBER 8 (Z = -8800): The Kinetic Terminal
  // =========================================================================
  {
    const terminalZ = -8800;
    const title = 'KINETIC TERMINAL // Z:-8800';
    const titleW = estimateAnamorphicWidth(title, 22, 0.05);
    canvas.addText({
      text: title,
      x: -titleW * 0.5,
      y: 132,
      z: terminalZ,
      mode: 'anamorphic-stroke',
      fontSize: 22,
      color: [0.067, 0.067, 0.067, 1.0],
      focalZ: terminalZ,
      letterSpacing: 0.05,
      chamberId: 8,
    });

    const subtitle = 'END OF CORE  //  DIRECT UPLINK';
    const subtitleW = estimateAnamorphicWidth(subtitle, 12, 0.05);
    canvas.addText({
      text: subtitle,
      x: -subtitleW * 0.5,
      y: 98,
      z: terminalZ,
      mode: 'anamorphic-stroke',
      fontSize: 12,
      color: [1.0, 0.231, 0.0, 0.96],
      focalZ: terminalZ,
      letterSpacing: 0.05,
      chamberId: 8,
    });

    // Architectural terminal console frame
    buildPolygonRing(canvas, 8, 260, terminalZ, [0.275, 0.271, 0.259, 0.55], 8, 1.5);

    // Glowing Thomas Strange Attractor halo behind the command deck
    canvas.addProcedural({
      kind: 'thomas',
      x: 0,
      y: 10,
      z: -8960,
      scale: 240,
      detail: 1100,
      thickness: 1.6,
      color: [0.0, 0.267, 0.8, 0.72],
      focalZ: -8800,
      groupId: 8,
    });

    for (const action of TERMINAL_ACTIONS) {
      const nodeId = canvas.addNode({
        x: action.x,
        y: action.y,
        z: action.z,
        width: action.width,
        height: action.height,
        color: action.color,
        cornerRadius: 0,
        borderWidth: 1.8,
        chamberId: 8,
        interactive: true,
        visible: true,
      });
      terminalByNodeId.set(nodeId, action);

      const labelText = action.id === 'warp' ? 'WARP TO SURFACE' : action.label;
      const labelW = estimateBitpackWidth(labelText, 9.5, 0.05);
      canvas.addText({
        text: labelText,
        x: action.x - labelW * 0.5,
        y: action.y + 8,
        z: action.z + 0.6,
        mode: 'bitpack-u32',
        fontSize: 9.5,
        color: [0.98, 0.99, 1.0, 1.0],
        focalZ: action.z,
        letterSpacing: 0.05,
        chamberId: 8,
      });

      const subW = estimateBitpackWidth(action.sublabel, 7.0, 0.04);
      canvas.addText({
        text: action.sublabel,
        x: action.x - subW * 0.5,
        y: action.y - 11,
        z: action.z + 0.6,
        mode: 'bitpack-u32',
        fontSize: 7.0,
        color: [0.76, 0.84, 0.94, 0.9],
        focalZ: action.z,
        letterSpacing: 0.04,
        chamberId: 8,
      });
    }
    // Subtle architectural Z-axis calibration rails, 1000-unit ticks & depth sightlines (Z = 0 to -8900)
    const railCorners: Array<[number, number]> = [
      [-310, -175],
      [310, -175],
      [310, 175],
      [-310, 175],
    ];
    for (let z = 0; z > -8900; z -= 500) {
      const zNext = Math.max(-8900, z - 500);
      const midZ = (z + zNext) * 0.5;
      for (const [cx, cy] of railCorners) {
        canvas.addLine({
          x0: cx,
          y0: cy,
          z0: z,
          x1: cx,
          y1: cy,
          z1: zNext,
          thickness: 1.0,
          color: [0.275, 0.271, 0.259, 0.16],
          focalZ: midZ,
          groupId: 9,
        });
      }
    }

    for (let zTick = -1000; zTick >= -8000; zTick -= 1000) {
      for (const [cx, cy] of railCorners) {
        const inwardX = cx < 0 ? cx + 16 : cx - 16;
        canvas.addLine({
          x0: cx,
          y0: cy,
          z0: zTick,
          x1: inwardX,
          y1: cy,
          z1: zTick,
          thickness: 1.15,
          color: [0.275, 0.271, 0.259, 0.26],
          focalZ: zTick,
          groupId: 9,
        });
      }
      const tickLabel = `${zTick}`;
      const tickW = estimateBitpackWidth(tickLabel, 8.2, 0.05);
      canvas.addText({
        text: tickLabel,
        x: 295 - tickW,
        y: -155,
        z: zTick,
        mode: 'bitpack-u32',
        fontSize: 8.2,
        color: [0.275, 0.271, 0.259, 0.62],
        focalZ: zTick,
        letterSpacing: 0.05,
        chamberId: 9,
      });
    }
  }

  // =========================================================================
  // HUD, Detail Overlay, Navigation & Keyboard Controls
  // =========================================================================
  let pendingStepTargetZ: number | null = null;
  let lastStepTimestamp = 0;
  let activeOverlayNodeId: number | null = null;
  let activePortalReturnZ: number | null = null;
  let overlayAnchorTimers: number[] = [];
  let lastFocusedElement: HTMLElement | null = null;
  let isInspecting3D = false;
  let orbitYaw = 0;
  let orbitPitch = 0;
  let orbitPointerId: number | null = null;
  let orbitLastX = 0;
  let orbitLastY = 0;
  let orbitDragDistance = 0;
  let suppressNextNodeClick = false;
  let cycleCount = 1;

  const clearOverlayTimers = (): void => {
    for (const t of overlayAnchorTimers) {
      window.clearTimeout(t);
    }
    overlayAnchorTimers = [];
  };

  const closeOverlay = (restoreFocus = true, flyBackPortal = true): void => {
    clearOverlayTimers();
    const portalReturnZ = activePortalReturnZ;
    activeOverlayNodeId = null;
    activePortalReturnZ = null;
    isInspecting3D = false;
    orbitYaw = 0;
    orbitPitch = 0;
    orbitPointerId = null;
    canvas.setOrbit(0, 0);
    canvas.setFocusIsolation(null, 0);
    overlayRoot.classList.remove('is-open', 'is-docked');
    overlayRoot.innerHTML = '';
    if (flyBackPortal && portalReturnZ !== null) {
      canvas.flyTo({ x: 0, y: 0, z: portalReturnZ }, { duration: reducedMotion ? 0 : 620 });
    }
    const target = lastFocusedElement;
    lastFocusedElement = null;
    if (
      restoreFocus &&
      target &&
      target.isConnected &&
      target !== document.body &&
      target !== document.documentElement
    ) {
      target.focus({ preventScroll: true });
    }
  };

  const positionOverlayCard = async (card: HTMLElement, nodeId: number | null): Promise<void> => {
    if (nodeId === null) {
      card.classList.add('is-docked');
      return;
    }
    try {
      const pt = await canvas.projectToScreen(nodeId);
      if (!card.isConnected) return;
      if (!pt.visible) {
        card.classList.add('is-docked');
        card.style.left = '';
        card.style.top = '';
        return;
      }
      const padX = Math.min(240, Math.max(16, window.innerWidth * 0.5 - 8));
      const padY = Math.min(180, Math.max(16, window.innerHeight * 0.5 - 8));
      const minX = Math.min(padX, window.innerWidth * 0.5);
      const maxX = Math.max(minX, window.innerWidth - padX);
      const minY = Math.min(padY, window.innerHeight * 0.5);
      const maxY = Math.max(minY, window.innerHeight - padY);
      const clampedX = Math.max(minX, Math.min(maxX, pt.x));
      const clampedY = Math.max(minY, Math.min(maxY, pt.y));
      card.classList.remove('is-docked');
      card.style.left = `${clampedX.toFixed(1)}px`;
      card.style.top = `${clampedY.toFixed(1)}px`;
    } catch {
      if (card.isConnected) {
        card.classList.add('is-docked');
      }
    }
  };

  const openDetailOverlay = (payload: DetailPayload): void => {
    clearOverlayTimers();
    const activeEl = document.activeElement;
    if (!overlayRoot.querySelector('.detail-card')) {
      lastFocusedElement =
        activeEl instanceof HTMLElement && !overlayRoot.contains(activeEl) ? activeEl : null;
    }
    activeOverlayNodeId = payload.nodeId;

    const metricsHtml = payload.metrics
      .map(
        (m) => `
        <div class="detail-metric">
          <span class="detail-metric-label">${escapeHtml(m.label)}</span>
          <span class="detail-metric-value">${escapeHtml(m.value)}</span>
        </div>`
      )
      .join('');

    const linkHtml =
      payload.linkHref && payload.linkLabel
        ? `<a class="detail-link" href="${escapeHtml(payload.linkHref)}" ${
            payload.linkHref.startsWith('#') ? '' : 'target="_blank" rel="noopener noreferrer"'
          }>${escapeHtml(payload.linkLabel)}</a>`
        : '';

    const inspectable = Boolean(payload.inspectable3d);
    isInspecting3D = inspectable;
    orbitYaw = 0;
    orbitPitch = 0;
    orbitPointerId = null;
    canvas.setOrbit(0, 0);

    if (inspectable) {
      activePortalReturnZ = payload.returnZ ?? null;
      canvas.setFocusIsolation(payload.focusZ ?? latestCameraZ, 0.85);
      overlayRoot.classList.remove('is-open');
      overlayRoot.classList.add('is-docked');
    } else {
      activePortalReturnZ = null;
      canvas.setFocusIsolation(null, 0);
      overlayRoot.classList.remove('is-docked');
      overlayRoot.classList.add('is-open');
    }

    const orbitBarHtml = inspectable
      ? `<div class="detail-orbit-bar">
          <span>Drag canvas to 3D orbit</span>
          <button type="button" class="detail-orbit-reset-btn" data-orbit-reset>Reset Orbit</button>
        </div>`
      : '';

    const cardClass = inspectable ? 'detail-card is-side-inspector' : 'detail-card is-docked';
    overlayRoot.innerHTML = `
      <article class="${cardClass}" role="dialog" aria-modal="false" aria-label="${escapeHtml(payload.title)}">
        <div class="detail-header">
          <div>
            <div class="detail-kicker">${escapeHtml(payload.kicker)}</div>
            <h2 class="detail-title">${escapeHtml(payload.title)}</h2>
          </div>
          <button type="button" class="detail-close-btn" data-overlay-close aria-label="Close detail overlay">Esc ×</button>
        </div>
        ${orbitBarHtml}
        <p class="detail-summary">${escapeHtml(payload.summary)}</p>
        <div class="detail-metrics">${metricsHtml}</div>
        <pre class="detail-code"><code>${escapeHtml(payload.codeSnippet)}</code></pre>
        <div class="detail-actions">
          ${linkHtml}
          <span class="detail-coords">${escapeHtml(payload.coordsText)}</span>
        </div>
      </article>
    `;

    const card = overlayRoot.querySelector<HTMLElement>('.detail-card')!;
    const closeBtn = overlayRoot.querySelector<HTMLButtonElement>('[data-overlay-close]')!;
    closeBtn.addEventListener('click', () => closeOverlay(true));

    const resetOrbitBtn = overlayRoot.querySelector<HTMLButtonElement>('[data-orbit-reset]');
    if (resetOrbitBtn) {
      resetOrbitBtn.addEventListener('click', () => {
        orbitYaw = 0;
        orbitPitch = 0;
        canvas.setOrbit(0, 0);
      });
    }

    const anchorLink = overlayRoot.querySelector<HTMLAnchorElement>('.detail-link[href^="#"]');
    if (anchorLink) {
      anchorLink.addEventListener('click', (e) => {
        e.preventDefault();
        const rawHref = anchorLink.getAttribute('href') ?? '';
        if (payload.cycleLoopAction || rawHref === '#cycle-loop') {
          triggerCycleLoopToMonolith();
          return;
        }
        const hash = rawHref.replace('#chamber-', '') as ChamberId;
        const wp = WAYPOINTS.find((w) => w.id === hash);
        if (wp) {
          closeOverlay(false, false);
          jumpToChamber(wp.z);
        }
      });
    }

    closeBtn.focus({ preventScroll: true });

    if (!inspectable) {
      void positionOverlayCard(card, payload.nodeId);
      if (payload.nodeId !== null) {
        for (const delay of [90, 320, 680]) {
          const timer = window.setTimeout(() => {
            if (activeOverlayNodeId === payload.nodeId && card.isConnected) {
              void positionOverlayCard(card, payload.nodeId);
            }
          }, delay);
          overlayAnchorTimers.push(timer);
        }
      }
    }
  };

  const resolveWaypointByZ = (z: number) => {
    let best = WAYPOINTS[0]!;
    let bestDist = Infinity;
    for (const wp of WAYPOINTS) {
      const d = Math.abs(wp.z - z);
      if (d < bestDist) {
        bestDist = d;
        best = wp;
      }
    }
    return best;
  };

  const resolveWaypointByHash = (hash: string) => {
    const clean = hash.replace(/^#/, '').trim();
    if (!clean) return null;
    const id = clean.startsWith('chamber-') ? clean.slice('chamber-'.length) : clean;
    return WAYPOINTS.find((w) => w.id === id) ?? null;
  };

  const syncHashForChamber = (chamberId: ChamberId): void => {
    const targetHash = `#chamber-${chamberId}`;
    if (window.location.hash !== targetHash) {
      window.history.pushState({ chamberId }, '', targetHash);
    }
  };

  const jumpToChamber = (
    z: number,
    options: { updateHash?: boolean; instant?: boolean } = {}
  ): void => {
    const { updateHash = true, instant = false } = options;
    closeOverlay(false, false);
    pendingStepTargetZ = null;
    hud.setHoverInfo(null);
    const wp = resolveWaypointByZ(z);
    if (updateHash) {
      syncHashForChamber(wp.id);
    }
    canvas.flyTo({ x: 0, y: 0, z }, { duration: reducedMotion || instant ? 0 : 850 });
    hud.setActiveChamberByZ(z);
    rmStage.showChamber(z);
  };

  const cycleMetricMode = (): void => {
    const idx = METRIC_CYCLE.indexOf(metricMode);
    metricMode = METRIC_CYCLE[(idx + 1) % METRIC_CYCLE.length]!;
    canvas.setFxOptions({ metricMode });
    hud.setMetricMode(metricMode);
  };

  const toggleThemeMode = (): void => {
    themeMode = themeMode === 'paper' ? 'phosphor' : 'paper';
    document.documentElement.dataset.theme = themeMode;
    canvas.setTheme(themeMode);
    hud.setThemeMode(themeMode);
  };

  const audio = createSpatialAudioController();

  const toggleAudio = (): void => {
    void audio.toggle().then((isOn) => {
      hud.setAudioEnabled(isOn);
    });
  };

  const triggerSonarPulse = (): void => {
    hud.flashPulseIndicator();
    canvas.triggerPulse();
    audio.triggerPulse();
  };

  const triggerCycleLoopToMonolith = (): void => {
    cycleCount += 1;
    hud.setCycleCount(cycleCount);
    closeOverlay(false, false);
    pendingStepTargetZ = null;
    hud.setHoverInfo(null);
    syncHashForChamber('monolith');
    triggerSonarPulse();
    canvas.flyTo({ x: 0, y: 0, z: 0 }, { duration: reducedMotion ? 0 : 1400 });
    hud.setActiveChamberByZ(0);
    rmStage.showChamber(0);
  };

  const hud = createHud(
    hudRoot,
    {
      onSelectWaypoint(z) {
        jumpToChamber(z);
      },
      onScrubZ(z) {
        pendingStepTargetZ = null;
        canvas.flyTo({ x: 0, y: 0, z }, { duration: reducedMotion ? 0 : 120 });
        hud.setActiveChamberByZ(z);
        rmStage.showChamber(z);
      },
      onToggleScatter(enabled) {
        canvas.setScatterStrength(enabled ? 1.0 : 0.0);
      },
      onToggleVortex(enabled) {
        vortexEnabled = enabled;
        canvas.setFxOptions({ vortexEnabled });
      },
      onTriggerPulse() {
        canvas.triggerPulse();
        audio.triggerPulse();
      },
      onCycleMetric() {
        cycleMetricMode();
      },
      onToggleAudio() {
        toggleAudio();
      },
      onToggleTheme() {
        toggleThemeMode();
      },
    },
    {
      initialVortexEnabled: vortexEnabled,
      initialMetricMode: metricMode,
      initialAudioEnabled: false,
      initialThemeMode: themeMode,
    }
  );
  hudRef = hud;

  const inspectCatoptric = (bench: CatoptricBenchSpec, nodeId?: number): void => {
    const resolvedId = nodeId ?? nodeIdByCatoptricId.get(bench.id) ?? null;
    canvas.flyTo(
      { x: bench.x, y: bench.y, z: bench.z },
      { duration: reducedMotion ? 0 : 650 }
    );
    openDetailOverlay({
      nodeId: resolvedId,
      kicker: bench.kicker,
      title: bench.title,
      summary: `${bench.summary} References: ${bench.citations}`,
      metrics: bench.metrics,
      codeSnippet: bench.codeSnippet,
      linkLabel: 'Return to Optics Lab',
      linkHref: '#chamber-optics',
      coordsText: `BENCH (${bench.x}, ${bench.y}, ${bench.z})`,
      inspectable3d: true,
      focusZ: bench.z,
      returnZ: -1050,
    });
  };

  const inspectHyperspace = (bench: HyperspaceBenchSpec, nodeId?: number): void => {
    const resolvedId = nodeId ?? nodeIdByHyperspaceId.get(bench.id) ?? null;
    canvas.flyTo(
      { x: bench.x, y: bench.y, z: bench.z },
      { duration: reducedMotion ? 0 : 650 }
    );
    openDetailOverlay({
      nodeId: resolvedId,
      kicker: bench.kicker,
      title: bench.title,
      summary: bench.summary,
      metrics: bench.metrics,
      codeSnippet: bench.codeSnippet,
      linkLabel: 'Return to Hyperspace Gallery',
      linkHref: '#chamber-hyperspace',
      coordsText: `HYPERSPACE (${bench.x}, ${bench.y}, ${bench.z})`,
      inspectable3d: true,
      focusZ: bench.z,
      returnZ: -3100,
    });
  };

  const inspectNonEuc = (bench: NonEucBenchSpec, nodeId?: number): void => {
    const resolvedId = nodeId ?? nodeIdByNonEucId.get(bench.id) ?? null;
    const isDroste = bench.id === 'noneuc-droste';
    canvas.flyTo(
      { x: bench.x, y: bench.y, z: bench.z },
      { duration: reducedMotion ? 0 : 650 }
    );
    openDetailOverlay({
      nodeId: resolvedId,
      kicker: bench.kicker,
      title: bench.title,
      summary: `${bench.summary} Reference: ${bench.citations}`,
      metrics: bench.metrics,
      codeSnippet: bench.codeSnippet,
      linkLabel: isDroste ? 'Cycle Loop → Monolith' : 'Return to Non-Euclidean Lab',
      linkHref: isDroste ? '#cycle-loop' : '#chamber-noneuc',
      coordsText: `NON-EUC (${bench.x}, ${bench.y}, ${bench.z})`,
      inspectable3d: true,
      focusZ: bench.z,
      returnZ: -5900,
      cycleLoopAction: isDroste,
    });
  };

  const inspectSubsystem = (sub: SubsystemNodeSpec, nodeId?: number): void => {
    const resolvedId = nodeId ?? nodeIdBySubsystemId.get(sub.id) ?? null;
    // Fly straight into the Hardware Stencil-Buffer Portal aperture so it fills the view
    canvas.flyTo(
      { x: sub.x, y: sub.y, z: sub.z + 110 },
      { duration: reducedMotion ? 0 : 680 }
    );
    openDetailOverlay({
      nodeId: resolvedId,
      kicker: sub.kicker,
      title: sub.title,
      summary: sub.summary,
      metrics: sub.metrics,
      codeSnippet: sub.codeSnippet,
      linkLabel: sub.linkLabel,
      linkHref: sub.linkHref,
      coordsText: `PORTAL (${sub.x}, ${sub.y}, ${sub.z}) · ESC TO EXIT`,
      inspectable3d: true,
      focusZ: sub.z,
      returnZ: -4200,
    });
  };

  const inspectArchiveIndex = (index: number, nodeId?: number): void => {
    const entry = getArchiveEntry(index);
    const resolvedId = nodeId ?? archiveNodeIdByIndex.get(index) ?? null;
    canvas.flyTo(
      { x: entry.x, y: entry.y, z: entry.z },
      { duration: reducedMotion ? 0 : 600 }
    );
    openDetailOverlay({
      nodeId: resolvedId,
      kicker: `CHAMBER 07 // ${entry.code} // ${entry.category}`,
      title: entry.title,
      summary: entry.summary,
      metrics: [
        { label: entry.metricLabel, value: entry.metricValue },
        { label: 'Index', value: `${entry.index + 1} / ${ARCHIVE_COUNT.toLocaleString()}` },
        { label: 'Depth Z', value: `${entry.z.toFixed(1)}` },
      ],
      codeSnippet: entry.codeSnippet,
      linkLabel: 'Jump to Blueprint',
      linkHref: '#chamber-blueprint',
      coordsText: `HELIX (${entry.x}, ${entry.y}, ${entry.z})`,
    });
  };

  const triggerTerminalAction = (action: TerminalActionSpec, nodeId?: number): void => {
    if (action.id === 'warp') {
      triggerCycleLoopToMonolith();
      return;
    }

    openDetailOverlay({
      nodeId: nodeId ?? null,
      kicker: `CHAMBER 08 // TERMINAL // ${action.sublabel}`,
      title: action.label,
      summary: action.summary,
      metrics: [
        { label: 'Depth', value: 'Z = -8800' },
        { label: 'Channel', value: action.id.toUpperCase() },
      ],
      codeSnippet: action.codeSnippet,
      linkLabel: action.href ? `Open ${action.label}` : 'Return to Surface [Z: 0]',
      linkHref: action.href ?? '#chamber-monolith',
      coordsText: `DECK (${action.x}, ${action.y}, ${action.z})`,
    });
  };

  mountA11yMirror(a11yRoot, {
    onJumpToChamber(z) {
      jumpToChamber(z);
    },
    onInspectCatoptric(bench) {
      inspectCatoptric(bench);
    },
    onInspectHyperspace(bench) {
      inspectHyperspace(bench);
    },
    onInspectNonEuc(bench) {
      inspectNonEuc(bench);
    },
    onInspectSubsystem(sub) {
      inspectSubsystem(sub);
    },
    onInspectArchiveIndex(index) {
      inspectArchiveIndex(index);
    },
    onTriggerTerminalAction(action) {
      triggerTerminalAction(action);
    },
  });

  const describeHover = (event: NodePointerEvent): HoverTelemetry | null => {
    if (event.nodeId === null) return null;
    const bench = catoptricByNodeId.get(event.nodeId);
    if (bench) {
      return {
        nodeId: event.nodeId,
        kicker: bench.kicker,
        title: bench.title,
        meta: `${bench.metrics[0]?.value ?? ''} · Click for equations & citations`,
      };
    }

    const hyper = hyperspaceByNodeId.get(event.nodeId);
    if (hyper) {
      return {
        nodeId: event.nodeId,
        kicker: hyper.kicker,
        title: hyper.title,
        meta: `${hyper.metrics[0]?.value ?? ''} · Click for 4D manifold details`,
      };
    }

    const nonEuc = nonEucByNodeId.get(event.nodeId);
    if (nonEuc) {
      return {
        nodeId: event.nodeId,
        kicker: nonEuc.kicker,
        title: nonEuc.title,
        meta: `${nonEuc.metrics[0]?.value ?? ''} · Click for paper derivation`,
      };
    }

    const sub = subsystemByNodeId.get(event.nodeId);
    if (sub) {
      return {
        nodeId: event.nodeId,
        kicker: sub.kicker,
        title: sub.title,
        meta: `${sub.metrics[0]?.label ?? 'Layer'}: ${sub.metrics[0]?.value ?? ''} · Click to inspect`,
      };
    }

    const archiveIdx = archiveIndexByNodeId.get(event.nodeId);
    if (archiveIdx !== undefined) {
      const entry = getArchiveEntry(archiveIdx);
      return {
        nodeId: event.nodeId,
        kicker: `${entry.code} // ${entry.category}`,
        title: entry.title,
        meta: `${entry.metricValue} · Z: ${entry.z.toFixed(1)}`,
      };
    }

    const term = terminalByNodeId.get(event.nodeId);
    if (term) {
      return {
        nodeId: event.nodeId,
        kicker: `TERMINAL // ${term.sublabel}`,
        title: term.label,
        meta: term.id === 'warp' ? 'Click to warp back to Z = 0' : 'Click to open uplink',
      };
    }

    return {
      nodeId: event.nodeId,
      kicker: 'Z-SPACE NODE',
      title: `Entity #${event.nodeId}`,
      meta: `(${event.x.toFixed(0)}, ${event.y.toFixed(0)}, ${event.z.toFixed(0)})`,
    };
  };

  canvas.on('stats', (stats: CanvasStats) => {
    latestCameraZ = stats.cameraZ;
    hud.updateStats(stats);
    rmStage.showChamber(stats.cameraZ);
    audio.updateFromStats(stats);
  });

  canvas.on('node:hover', (event: NodePointerEvent) => {
    canvasEl.style.cursor = isInspecting3D
      ? 'grab'
      : event.nodeId !== null
        ? 'pointer'
        : 'crosshair';
    hud.setHoverTelemetry(describeHover(event));
    if (!isInspecting3D) {
      const isFeaturedLayerNode =
        event.nodeId !== null &&
        (catoptricByNodeId.has(event.nodeId) ||
          hyperspaceByNodeId.has(event.nodeId) ||
          nonEucByNodeId.has(event.nodeId) ||
          subsystemByNodeId.has(event.nodeId));
      if (isFeaturedLayerNode) {
        canvas.setFocusIsolation(event.z, 0.52);
      } else {
        canvas.setFocusIsolation(null, 0);
      }
    }
  });

  canvasEl.addEventListener('pointerdown', (event: PointerEvent) => {
    if (!isInspecting3D || event.button !== 0) return;
    orbitPointerId = event.pointerId;
    orbitLastX = event.clientX;
    orbitLastY = event.clientY;
    orbitDragDistance = 0;
    suppressNextNodeClick = false;
    canvasEl.style.cursor = 'grabbing';
  });

  window.addEventListener('pointermove', (event: PointerEvent) => {
    if (!isInspecting3D || orbitPointerId !== event.pointerId) return;
    const dx = event.clientX - orbitLastX;
    const dy = event.clientY - orbitLastY;
    orbitLastX = event.clientX;
    orbitLastY = event.clientY;
    orbitDragDistance += Math.hypot(dx, dy);
    if (orbitDragDistance > 5) {
      suppressNextNodeClick = true;
    }
    orbitYaw += dx * 0.0085;
    orbitPitch = Math.max(-1.25, Math.min(1.25, orbitPitch + dy * 0.0085));
    canvas.setOrbit(orbitYaw, orbitPitch);
  });

  const endOrbitDrag = (event: PointerEvent): void => {
    if (orbitPointerId !== event.pointerId) return;
    orbitPointerId = null;
    if (suppressNextNodeClick) {
      window.setTimeout(() => {
        suppressNextNodeClick = false;
      }, 60);
    }
    if (isInspecting3D) {
      canvasEl.style.cursor = 'grab';
    }
  };
  window.addEventListener('pointerup', endOrbitDrag);
  window.addEventListener('pointercancel', endOrbitDrag);

  canvas.on('node:click', (event: NodeClickEvent) => {
    if (suppressNextNodeClick) {
      suppressNextNodeClick = false;
      return;
    }
    const bench = catoptricByNodeId.get(event.nodeId);
    if (bench) {
      inspectCatoptric(bench, event.nodeId);
      return;
    }

    const hyper = hyperspaceByNodeId.get(event.nodeId);
    if (hyper) {
      inspectHyperspace(hyper, event.nodeId);
      return;
    }

    const nonEuc = nonEucByNodeId.get(event.nodeId);
    if (nonEuc) {
      inspectNonEuc(nonEuc, event.nodeId);
      return;
    }

    const sub = subsystemByNodeId.get(event.nodeId);
    if (sub) {
      inspectSubsystem(sub, event.nodeId);
      return;
    }

    const archiveIdx = archiveIndexByNodeId.get(event.nodeId);
    if (archiveIdx !== undefined) {
      inspectArchiveIndex(archiveIdx, event.nodeId);
      return;
    }

    const term = terminalByNodeId.get(event.nodeId);
    if (term) {
      triggerTerminalAction(term, event.nodeId);
    }
  });

  overlayRoot.addEventListener('click', (event: MouseEvent) => {
    if (event.target === overlayRoot && overlayRoot.classList.contains('is-open')) {
      closeOverlay(true);
    }
  });

  window.addEventListener('keydown', (event: KeyboardEvent) => {
    if (isEditableTarget(event.target)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (event.code === 'Space' || event.key === ' ') {
      if (isInteractiveControlTarget(event.target)) return;
      event.preventDefault();
      triggerSonarPulse();
      return;
    }

    if (event.key === 'Escape') {
      if (activeOverlayNodeId !== null || overlayRoot.innerHTML !== '') {
        closeOverlay(true);
      }
      return;
    }

    if (event.key >= '1' && event.key <= '8') {
      const targetChamber = Number(event.key);
      const wp = WAYPOINTS.find((w) => w.chamberNumber === targetChamber);
      if (wp) {
        jumpToChamber(wp.z);
      }
      return;
    }

    const keyLower = event.key.toLowerCase();
    if (keyLower === 'i') {
      toggleThemeMode();
      return;
    }
    if (keyLower === 'm') {
      cycleMetricMode();
      return;
    }
    if (keyLower === 'a') {
      toggleAudio();
      return;
    }
    if (keyLower === 'w' || keyLower === 's') {
      const now = performance.now();
      const baseZ =
        pendingStepTargetZ !== null && now - lastStepTimestamp < 320
          ? pendingStepTargetZ
          : latestCameraZ;
      const step = (event.shiftKey ? 600 : 240) * (keyLower === 'w' ? -1 : 1);
      const nextZ = baseZ + step;
      pendingStepTargetZ = nextZ;
      lastStepTimestamp = now;
      canvas.flyTo({ x: 0, y: 0, z: nextZ }, { duration: reducedMotion ? 0 : 180 });
    }
  });

  const handleHashNavigation = (instant = false): void => {
    const wp = resolveWaypointByHash(window.location.hash);
    if (wp) {
      jumpToChamber(wp.z, { updateHash: false, instant });
    }
  };

  window.addEventListener('hashchange', () => {
    handleHashNavigation(false);
  });
  window.addEventListener('popstate', () => {
    handleHashNavigation(false);
  });

  const initialWp = resolveWaypointByHash(window.location.hash);
  if (initialWp && initialWp.z !== 0) {
    jumpToChamber(initialWp.z, { updateHash: false, instant: true });
  }
}

void bootstrap();

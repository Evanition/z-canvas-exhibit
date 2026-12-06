import {
  InfiniteCanvas,
  WebGPUUnsupportedError,
  type CanvasStats,
  type MetricMode,
  type NodeClickEvent,
  type NodePointerEvent,
  type ThemeMode,
} from '@z-canvas/sdk';
import { createSpatialAudioController, type ScopeMode } from './audio.js';
import { createOscilloscopeOverlay } from './oscilloscope.js';
import {
  createReducedMotionStage,
  mountA11yMirror,
  renderWebGPUFallback,
} from './a11y.js';
import {
  ARCHIVE_COUNT,
  EXPERIENCES,
  METRIC_CYCLE,
  MONOLITH_COPY,
  PROFILE,
  PROJECT_TIERS,
  TERMINAL_ACTIONS,
  WAYPOINTS,
  estimateAnamorphicWidth,
  estimateBitpackWidth,
  getArchiveEntry,
  type ChamberId,
  type ExperienceItemSpec,
  type ProjectNodeSpec,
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
  thickness = 1.6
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
const EPHEMERAL_GROUP = 99;

function wrapLines(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w.slice(0, maxChars);
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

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
  const scopeRoot = document.getElementById('scope-root');
  const rmStageRoot = document.getElementById('reduced-motion-stage');
  const fallbackRoot = document.getElementById('fallback-root');
  const a11yRoot = document.getElementById('a11y-root');

  if (!canvasEl || !hudRoot || !overlayRoot || !scopeRoot || !rmStageRoot || !fallbackRoot || !a11yRoot) {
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
    chromaticStrength: 0.45,
    warpStrength: 0.65,
    metricMode,
  });

  const experienceByNodeId = new Map<number, ExperienceItemSpec>();
  const nodeIdByExperienceId = new Map<string, number>();
  const projectByNodeId = new Map<number, ProjectNodeSpec>();
  const nodeIdByProjectId = new Map<string, number>();
  const archiveIndexByNodeId = new Map<number, number>();
  const archiveNodeIdByIndex = new Map<number, number>();
  const terminalByNodeId = new Map<number, TerminalActionSpec>();

  // =========================================================================
  // CHAMBER 1 (Z = 0): The Anamorphic Monolith — Dewayne Barnes
  // =========================================================================
  {
    // Structural 13-sided Aperiodic Einstein "Hat" Monotile archway framing the Monolith
    canvas.addProcedural({
      kind: 'hat-monotile',
      x: 0,
      y: 0,
      z: -340,
      scale: 420,
      detail: 7,
      thickness: 0.85,
      color: [0.275, 0.271, 0.259, 0.2],
      focalZ: 0,
      groupId: 1,
    });

    // Translucent 4D raymarched tesseract (sdf-portal) floating behind Monolith typography
    canvas.addNode({
      x: 0,
      y: 0,
      z: -240,
      width: 360,
      height: 360,
      shaderKind: 'sdf-portal',
      interactive: false,
      color: [0.067, 0.067, 0.067, 0.62],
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

    addCenteredAnamorphic(MONOLITH_COPY.eyebrow, 114, 13, [0.839, 0.184, 0.0, 0.98], 0.05);
    addCenteredAnamorphic(MONOLITH_COPY.titleLine1, 42, 36, [0.067, 0.067, 0.067, 1.0], 0.04);
    addCenteredAnamorphic(MONOLITH_COPY.titleLine2, -20, 29, [0.0, 0.267, 0.8, 0.98], 0.05);
    addCenteredAnamorphic(MONOLITH_COPY.tagline, -90, 12, [0.275, 0.271, 0.259, 0.92], 0.04);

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
        thickness: isAccent ? 1.05 : 0.82,
        color: isAccent ? [0.839, 0.184, 0.0, 0.25] : [0.275, 0.271, 0.259, 0.18],
        focalZ: 0,
        scatterDz: dz,
        groupId: 1,
      });
    }
  }

  // =========================================================================
  // CHAMBER 2 (Z = -2000): Experience Strata
  // =========================================================================
  {
    const header = 'EXPERIENCE STRATA // GOOGLE · WHARTON · PENN';
    const headerW = estimateAnamorphicWidth(header, 12, 0.05);
    canvas.addText({
      text: header,
      x: -headerW * 0.5,
      y: 142,
      z: -2000,
      mode: 'anamorphic-stroke',
      fontSize: 12,
      color: [0.067, 0.067, 0.067, 0.95],
      focalZ: -2000,
      letterSpacing: 0.05,
      chamberId: 2,
    });

    // Structural Catoptric cylindrical & conical anamorphic optical arcs intertwined with strata rings
    canvas.addProcedural({
      kind: 'cylindrical-anamorph',
      x: 0,
      y: 0,
      z: -1920,
      scale: 185,
      detail: 6,
      thickness: 0.85,
      color: [0.0, 0.267, 0.8, 0.24],
      focalZ: -2000,
      groupId: 2,
    });
    canvas.addProcedural({
      kind: 'conical-anamorph',
      x: 0,
      y: 0,
      z: -2160,
      scale: 175,
      detail: 6,
      thickness: 0.85,
      color: [0.839, 0.184, 0.0, 0.24],
      focalZ: -2000,
      groupId: 2,
    });

    // Structural Moire Astrolabe Reticles framing Experience chamber
    canvas.addNode({
      x: -245,
      y: 0,
      z: -2020,
      width: 72,
      height: 72,
      shaderKind: 'moire-reticle',
      interactive: false,
      borderWidth: 1.0,
      color: [0.067, 0.067, 0.067, 0.42],
      chamberId: 2,
    });
    canvas.addNode({
      x: 245,
      y: 0,
      z: -2020,
      width: 72,
      height: 72,
      shaderKind: 'moire-reticle',
      interactive: false,
      borderWidth: 1.0,
      color: [0.839, 0.184, 0.0, 0.42],
      chamberId: 2,
    });

    const ringVertices: Array<Array<{ x: number; y: number }>> = [];
    for (let idx = 0; idx < EXPERIENCES.length; idx++) {
      const exp = EXPERIENCES[idx]!;
      const verts = buildPolygonRing(
        canvas,
        exp.sides,
        exp.ringRadius,
        exp.z,
        [0.275, 0.271, 0.259, 0.22],
        2,
        0.95
      );
      ringVertices.push(verts);

      // Perspective-compensated architectural plate with warm opaque paper backing
      const distRatio = (-1400 - exp.z) / 600;
      const nodeId = canvas.addNode({
        x: exp.x,
        y: exp.y,
        z: exp.z,
        width: exp.width,
        height: exp.height,
        color: [0.95, 0.94, 0.91, 0.96],
        cornerRadius: 0,
        borderWidth: 1.6,
        interactive: true,
        visible: true,
        chamberId: 2,
      });
      experienceByNodeId.set(nodeId, exp);
      nodeIdByExperienceId.set(exp.id, nodeId);

      // Colored Swiss header rule matching role category
      canvas.addLine({
        x0: exp.x - exp.width * 0.5,
        y0: exp.y + exp.height * 0.5 - 1.5,
        z0: exp.z + 0.5,
        x1: exp.x + exp.width * 0.5,
        y1: exp.y + exp.height * 0.5 - 1.5,
        z1: exp.z + 0.5,
        thickness: 2.8,
        color: exp.color,
        focalZ: exp.z,
        groupId: 2,
      });

      // XOR-decrypting bitpack milestone typography inside each plate (sized <= 86% plate width)
      const orgSize = 5.1 * distRatio;
      const roleSize = 6.5 * distRatio;
      const periodSize = 4.9 * distRatio;
      const orgW = estimateBitpackWidth(exp.shortLabel, orgSize, 0.04);
      const roleW = estimateBitpackWidth(exp.role.toUpperCase(), roleSize, 0.04);
      const periodW = estimateBitpackWidth(exp.period.toUpperCase(), periodSize, 0.04);

      canvas.addText({
        text: exp.shortLabel,
        x: exp.x - orgW * 0.5,
        y: exp.y + exp.height * 0.24,
        z: exp.z + 0.6,
        mode: 'bitpack-u32',
        fontSize: orgSize,
        color: exp.color,
        focalZ: exp.z,
        letterSpacing: 0.04,
        chamberId: 2,
      });
      canvas.addText({
        text: exp.role.toUpperCase(),
        x: exp.x - roleW * 0.5,
        y: exp.y - exp.height * 0.02,
        z: exp.z + 0.6,
        mode: 'bitpack-u32',
        fontSize: roleSize,
        color: [0.067, 0.067, 0.067, 1.0],
        focalZ: exp.z,
        letterSpacing: 0.04,
        chamberId: 2,
      });
      canvas.addText({
        text: exp.period.toUpperCase(),
        x: exp.x - periodW * 0.5,
        y: exp.y - exp.height * 0.28,
        z: exp.z + 0.6,
        mode: 'bitpack-u32',
        fontSize: periodSize,
        color: [0.275, 0.271, 0.259, 0.94],
        focalZ: exp.z,
        letterSpacing: 0.04,
        chamberId: 2,
      });
    }

    // Axial guide lines linking Experience strata rings from Z = -1850 to -2240
    for (let k = 0; k < 4; k++) {
      for (let i = 0; i < EXPERIENCES.length - 1; i++) {
        const e0 = EXPERIENCES[i]!;
        const e1 = EXPERIENCES[i + 1]!;
        const v0 = ringVertices[i]![Math.floor((k / 4) * e0.sides)]!;
        const v1 = ringVertices[i + 1]![Math.floor((k / 4) * e1.sides)]!;
        canvas.addLine({
          x0: v0.x,
          y0: v0.y,
          z0: e0.z,
          x1: v1.x,
          y1: v1.y,
          z1: e1.z,
          thickness: 0.85,
          color: [0.275, 0.271, 0.259, 0.18],
          focalZ: -2000,
          groupId: 2,
        });
      }
    }
  }

  // =========================================================================
  // CHAMBER 3 (Z = -4200): Projects Blueprint (6 Unique Stencil Portals 1..6)
  // =========================================================================
  {
    const header = 'PROJECTS // 3-TIER ARCHITECTURE PORTALS';
    const headerW = estimateAnamorphicWidth(header, 11.5, 0.05);
    canvas.addText({
      text: header,
      x: -headerW * 0.5,
      y: 162,
      z: -4200,
      mode: 'anamorphic-stroke',
      fontSize: 11.5,
      color: [0.067, 0.067, 0.067, 0.96],
      focalZ: -4200,
      letterSpacing: 0.05,
      chamberId: 3,
    });

    for (let tierIdx = 0; tierIdx < PROJECT_TIERS.length; tierIdx++) {
      const tier = PROJECT_TIERS[tierIdx]!;
      const distRatio = (-3600 - tier.z) / 600;

      // Translucent architectural Z-plane with staggered vertical staging (y = +22, -16, -52)
      canvas.addNode({
        x: 0,
        y: tier.y,
        z: tier.z,
        width: tier.width,
        height: tier.height,
        color: tier.fillColor,
        cornerRadius: 0,
        borderWidth: 1.4,
        chamberId: 3,
        interactive: false,
        visible: true,
      });

      const tierNameSize = 8.2 * distRatio;
      const tierNameW = estimateBitpackWidth(tier.name, tierNameSize, 0.05);
      const tierNameX =
        tierIdx === 0
          ? -tier.width * 0.5 + 12 * distRatio
          : -tierNameW * 0.5;
      const tierNameY =
        tierIdx === 0
          ? tier.y + tier.height * 0.5 - 15 * distRatio
          : tierIdx === 1
            ? tier.y + tier.height * 0.5 - 14 * distRatio
            : tier.y + 4 * distRatio;

      canvas.addText({
        text: tier.name,
        x: tierNameX,
        y: tierNameY,
        z: tier.z + 0.5,
        mode: 'bitpack-u32',
        fontSize: tierNameSize,
        color: [0.067, 0.067, 0.067, 0.95],
        focalZ: tier.z,
        letterSpacing: 0.05,
        chamberId: 3,
      });

      // Interactive Hardware Stencil-Buffer Portal frames (+6 Z forward, unique portalId 1..6)
      for (const proj of tier.projects) {
        const nodeId = canvas.addNode({
          x: proj.x,
          y: proj.y,
          z: proj.z,
          width: proj.width,
          height: proj.height,
          color: proj.color,
          cornerRadius: 0,
          borderWidth: 1.8,
          chamberId: 3,
          interactive: true,
          visible: true,
          portal: true,
          portalId: proj.portalId,
        });
        projectByNodeId.set(nodeId, proj);
        nodeIdByProjectId.set(proj.id, nodeId);

        const titleSize = 5.4 * distRatio;
        const catSize = 4.3 * distRatio;
        const titleW = estimateBitpackWidth(proj.shortLabel, titleSize, 0.04);
        const catW = estimateBitpackWidth(proj.category.toUpperCase(), catSize, 0.04);

        canvas.addText({
          text: proj.shortLabel,
          x: proj.x - titleW * 0.5,
          y: proj.y + proj.height * 0.08,
          z: proj.z + 0.6,
          mode: 'bitpack-u32',
          fontSize: titleSize,
          color: [0.98, 0.98, 0.97, 0.98],
          focalZ: proj.z,
          letterSpacing: 0.04,
          chamberId: 3,
        });
        canvas.addText({
          text: proj.category.toUpperCase(),
          x: proj.x - catW * 0.5,
          y: proj.y - proj.height * 0.18,
          z: proj.z + 0.6,
          mode: 'bitpack-u32',
          fontSize: catSize,
          color: [0.9, 0.9, 0.88, 0.9],
          focalZ: proj.z,
          letterSpacing: 0.04,
          chamberId: 3,
        });
      }

      // Connect tier corners & project dataflow buses across Z planes
      if (tierIdx < PROJECT_TIERS.length - 1) {
        const nextTier = PROJECT_TIERS[tierIdx + 1]!;
        const hw0 = tier.width * 0.5;
        const hh0 = tier.height * 0.5;
        const hw1 = nextTier.width * 0.5;
        const hh1 = nextTier.height * 0.5;
        const cornerPairs: Array<[number, number, number, number]> = [
          [-hw0, tier.y - hh0, -hw1, nextTier.y - hh1],
          [hw0, tier.y - hh0, hw1, nextTier.y - hh1],
          [hw0, tier.y + hh0, hw1, nextTier.y + hh1],
          [-hw0, tier.y + hh0, -hw1, nextTier.y + hh1],
        ];
        for (const [x0, y0, x1, y1] of cornerPairs) {
          canvas.addLine({
            x0,
            y0,
            z0: tier.z,
            x1,
            y1,
            z1: nextTier.z,
            thickness: 0.85,
            color: [0.275, 0.271, 0.259, 0.22],
            focalZ: (tier.z + nextTier.z) * 0.5,
            groupId: 3,
          });
        }

        const count = Math.min(tier.projects.length, nextTier.projects.length);
        for (let pIdx = 0; pIdx < count; pIdx++) {
          const fromProj = tier.projects[pIdx]!;
          const toProj = nextTier.projects[pIdx]!;
          canvas.addLine({
            x0: fromProj.x,
            y0: fromProj.y,
            z0: fromProj.z,
            x1: toProj.x,
            y1: toProj.y,
            z1: nextTier.z,
            thickness: 1.05,
            color: [0.839, 0.184, 0.0, 0.34],
            focalZ: (fromProj.z + toProj.z) * 0.5,
            groupId: 3,
          });
        }
      }
    }

    // Structural 4D 24-cell, Hopf Fibration, Clifford Torus & subdued central Hilbert wireframes
    canvas.addProcedural({
      kind: 'polytope-24cell',
      x: 0,
      y: 0,
      z: -4150,
      scale: 210,
      detail: 6,
      thickness: 0.95,
      color: [0.0, 0.267, 0.8, 0.26],
      focalZ: -4200,
      groupId: 3,
    });
    canvas.addProcedural({
      kind: 'hopf-fibration',
      x: 0,
      y: 0,
      z: -4450,
      scale: 225,
      detail: 6,
      thickness: 0.9,
      color: [0.275, 0.271, 0.259, 0.24],
      focalZ: -4450,
      groupId: 3,
    });
    canvas.addProcedural({
      kind: 'clifford-torus',
      x: 0,
      y: 0,
      z: -4650,
      scale: 235,
      detail: 6,
      thickness: 0.88,
      color: [0.839, 0.184, 0.0, 0.22],
      focalZ: -4650,
      groupId: 3,
    });
    canvas.addProcedural({
      kind: 'hilbert',
      x: 0,
      y: 0,
      z: -4700,
      scale: 165,
      detail: 4,
      thickness: 0.85,
      color: [0.067, 0.067, 0.067, 0.14],
      focalZ: -4700,
      groupId: 3,
    });

    // Velocity-elastic Loop-Blinn implicit curve framing panels pushed clear of Tier 1 portal corners
    canvas.addNode({
      x: -340,
      y: 122,
      z: -4350,
      width: 92,
      height: 54,
      cornerRadius: 0,
      borderWidth: 1.0,
      shaderKind: 'loop-blinn-bezier',
      interactive: false,
      color: [0.0, 0.267, 0.8, 0.52],
      chamberId: 3,
    });
    canvas.addNode({
      x: 340,
      y: 122,
      z: -4350,
      width: 92,
      height: 54,
      cornerRadius: 0,
      borderWidth: 1.0,
      shaderKind: 'loop-blinn-bezier',
      interactive: false,
      color: [0.839, 0.184, 0.0, 0.52],
      chamberId: 3,
    });
  }

  // =========================================================================
  // CHAMBER 4 (Z = -6800): Archive — Experiments, Field Notes & UPenn Skills
  // =========================================================================
  {
    // Forward of front helix rim (Z = -5920) so it is never occluded on approach
    const header = 'ARCHIVE // EXPERIMENTS & FIELD NOTES';
    const headerW = estimateBitpackWidth(header, 10.5, 0.05);
    canvas.addText({
      text: header,
      x: -headerW * 0.5,
      y: 118,
      z: -5920,
      mode: 'bitpack-u32',
      fontSize: 10.5,
      color: [0.067, 0.067, 0.067, 0.94],
      focalZ: -5920,
      letterSpacing: 0.05,
      chamberId: 4,
    });

    // Sparse inter-chamber transitional depth markers approaching Experience (-1850) & Archive (-6000)
    const transitionDepths = [-1100, -1350, -1600, -5200, -5500, -5780];
    for (const tz of transitionDepths) {
      canvas.addLine({
        x0: -255,
        y0: -145,
        z0: tz,
        x1: -225,
        y1: -145,
        z1: tz,
        thickness: 0.9,
        color: [0.275, 0.271, 0.259, 0.22],
        focalZ: tz,
        groupId: 9,
      });
      canvas.addLine({
        x0: 225,
        y0: 145,
        z0: tz,
        x1: 255,
        y1: 145,
        z1: tz,
        thickness: 0.9,
        color: [0.0, 0.267, 0.8, 0.22],
        focalZ: tz,
        groupId: 9,
      });
    }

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
          chamberId: 4,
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
          chamberId: 4,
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
      thickness: 1.15,
      color: [0.0, 0.267, 0.8, 0.34],
      focalZ: -6800,
      groupId: 4,
    });
  }

  // =========================================================================
  // CHAMBER 5 (Z = -8800): The Kinetic Terminal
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
      chamberId: 5,
    });

    const subtitle = 'DEWAYNE BARNES  //  DIRECT UPLINK';
    const subtitleW = estimateAnamorphicWidth(subtitle, 12, 0.05);
    canvas.addText({
      text: subtitle,
      x: -subtitleW * 0.5,
      y: 98,
      z: terminalZ,
      mode: 'anamorphic-stroke',
      fontSize: 12,
      color: [0.839, 0.184, 0.0, 0.96],
      focalZ: terminalZ,
      letterSpacing: 0.05,
      chamberId: 5,
    });

    // Architectural terminal console frame
    buildPolygonRing(canvas, 8, 260, terminalZ, [0.275, 0.271, 0.259, 0.26], 5, 1.0);

    // Glowing Thomas Strange Attractor halo behind the command deck
    canvas.addProcedural({
      kind: 'thomas',
      x: 0,
      y: 10,
      z: -8960,
      scale: 240,
      detail: 1100,
      thickness: 1.05,
      color: [0.0, 0.267, 0.8, 0.32],
      focalZ: -8800,
      groupId: 5,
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
        chamberId: 5,
        interactive: true,
        visible: true,
      });
      terminalByNodeId.set(nodeId, action);

      const labelW = estimateBitpackWidth(action.label, 8.8, 0.05);
      canvas.addText({
        text: action.label,
        x: action.x - labelW * 0.5,
        y: action.y + 8,
        z: action.z + 0.6,
        mode: 'bitpack-u32',
        fontSize: 8.8,
        color: [0.98, 0.99, 1.0, 1.0],
        focalZ: action.z,
        letterSpacing: 0.05,
        chamberId: 5,
      });

      const subW = estimateBitpackWidth(action.sublabel, 6.4, 0.04);
      canvas.addText({
        text: action.sublabel,
        x: action.x - subW * 0.5,
        y: action.y - 11,
        z: action.z + 0.6,
        mode: 'bitpack-u32',
        fontSize: 6.4,
        color: [0.84, 0.88, 0.94, 0.92],
        focalZ: action.z,
        letterSpacing: 0.04,
        chamberId: 5,
      });
    }

    // Architectural Z-axis calibration rails, 1000-unit ticks & depth sightlines (Z = 0 to -8900)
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
          thickness: 0.85,
          color: [0.275, 0.271, 0.259, 0.085],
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
          thickness: 0.9,
          color: [0.275, 0.271, 0.259, 0.16],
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
        color: [0.275, 0.271, 0.259, 0.44],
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
  let activePortalProject: ProjectNodeSpec | null = null;
  let activeInspectKind: 'experience' | 'project' | 'archive' | 'terminal' | null = null;
  let portalRoomEntered = false;
  let lastFocusedElement: HTMLElement | null = null;
  let isInspecting3D = false;
  let orbitYaw = 0;
  let orbitPitch = 0;
  let orbitPointerId: number | null = null;
  let orbitLastX = 0;
  let orbitLastY = 0;
  let orbitPrevMs = 0;
  let orbitDragDistance = 0;
  let suppressNextNodeClick = false;
  let cycleCount = 1;
  let lastHoveredNodeId: number | null = null;
  let scopeMode: ScopeMode = 'lissajous';
  let scopeOpen = false;
  let scopeToggling = false;

  const clearEphemeral3D = (): void => {
    canvas.clearGroup(EPHEMERAL_GROUP);
  };

  const announceLive = (text: string): void => {
    const liveEl = a11yRoot.querySelector<HTMLElement>('[data-a11y-live]');
    if (liveEl) {
      liveEl.textContent = text;
    }
  };

  const spawnFloating3DPlate = (opts: {
    x: number;
    y: number;
    z: number;
    width: number;
    height: number;
    accentColor: [number, number, number, number];
    kicker: string;
    title: string;
    lines: string[];
    darkRoom?: boolean;
  }): void => {
    const { x, y, z, width, height, accentColor, kicker, title, lines, darkRoom = false } = opts;
    const bgColor: [number, number, number, number] = darkRoom
      ? [0.05, 0.07, 0.1, 0.92]
      : [0.95, 0.94, 0.91, 0.94];
    const inkMain: [number, number, number, number] = darkRoom
      ? [0.94, 0.96, 0.99, 0.98]
      : [0.067, 0.067, 0.067, 1.0];
    const inkSub: [number, number, number, number] = darkRoom
      ? [0.78, 0.84, 0.92, 0.94]
      : [0.275, 0.271, 0.259, 0.94];

    canvas.addNode({
      x,
      y,
      z,
      width,
      height,
      color: bgColor,
      cornerRadius: 0,
      borderWidth: 1.4,
      chamberId: EPHEMERAL_GROUP,
      interactive: false,
      visible: true,
    });
    canvas.addLine({
      x0: x - width * 0.5,
      y0: y + height * 0.5 - 1.5,
      z0: z + 0.4,
      x1: x + width * 0.5,
      y1: y + height * 0.5 - 1.5,
      z1: z + 0.4,
      thickness: 2.4,
      color: accentColor,
      focalZ: z,
      groupId: EPHEMERAL_GROUP,
    });

    const fitSize = (txt: string, base: number): number => {
      const est = estimateBitpackWidth(txt, base, 0.04);
      const maxW = width * 0.84;
      return est > maxW ? (base * maxW) / est : base;
    };

    const kSize = fitSize(kicker, 5.2);
    canvas.addText({
      text: kicker,
      x: x - width * 0.43,
      y: y + height * 0.29,
      z: z + 0.6,
      mode: 'bitpack-u32',
      fontSize: kSize,
      color: accentColor,
      focalZ: z,
      letterSpacing: 0.04,
      chamberId: EPHEMERAL_GROUP,
    });

    const tSize = fitSize(title, 6.8);
    canvas.addText({
      text: title,
      x: x - width * 0.43,
      y: y + height * 0.08,
      z: z + 0.6,
      mode: 'bitpack-u32',
      fontSize: tSize,
      color: inkMain,
      focalZ: z,
      letterSpacing: 0.04,
      chamberId: EPHEMERAL_GROUP,
    });

    lines.slice(0, 3).forEach((line, idx) => {
      const lSize = fitSize(line, 5.2);
      canvas.addText({
        text: line,
        x: x - width * 0.43,
        y: y - height * (0.12 + idx * 0.16),
        z: z + 0.6,
        mode: 'bitpack-u32',
        fontSize: lSize,
        color: inkSub,
        focalZ: z,
        letterSpacing: 0.04,
        chamberId: EPHEMERAL_GROUP,
      });
    });
  };

  const closeScopeMode = async (): Promise<void> => {
    if (!scopeOpen) return;
    scopeOpen = false;
    scopeOverlay.close();
    hudRef?.setScopeEnabled(false);
    await audio.setScopeActive(false);
  };

  const scopeOverlay = createOscilloscopeOverlay(scopeRoot, {
    onExit() {
      void closeScopeMode();
    },
    onModeChange(nextMode) {
      scopeMode = nextMode;
      audio.setScopeMode(nextMode);
    },
    onPointerMove(nx, ny) {
      audio.setScopePointer(nx, ny);
    },
    readSamples(leftOut, rightOut) {
      return audio.readScopeSamples(leftOut, rightOut);
    },
  });

  const toggleScopeMode = async (): Promise<void> => {
    if (scopeToggling) return;
    scopeToggling = true;
    try {
      if (scopeOpen) {
        await closeScopeMode();
        return;
      }
      if (activeOverlayNodeId !== null || overlayRoot.innerHTML !== '') {
        closeOverlay(false, false);
      }
      hudRef?.setDrawerOpen(false);
      scopeOpen = true;
      hudRef?.setScopeEnabled(true);
      await audio.setScopeActive(true, scopeMode);
      const dockedInTerminal = latestCameraZ < -7900;
      await scopeOverlay.open(scopeMode, { docked: dockedInTerminal });
    } finally {
      scopeToggling = false;
    }
  };

  const closeOverlay = (restoreFocus = true, flyBackPortal = true): void => {
    const portalReturnZ = activePortalReturnZ;
    const prevKind = activeInspectKind;
    const wasPortalEntered = portalRoomEntered;
    activeOverlayNodeId = null;
    activePortalReturnZ = null;
    activePortalProject = null;
    activeInspectKind = null;
    portalRoomEntered = false;
    isInspecting3D = false;
    orbitYaw = 0;
    orbitPitch = 0;
    orbitPointerId = null;
    audio.updateOrbitVelocity(0);
    if (wasPortalEntered) {
      audio.playPortalSeal(false);
    } else if (prevKind === 'experience' || prevKind === 'archive') {
      audio.playDossierFold();
    }
    canvas.setPortalRoom(0, 0);
    clearEphemeral3D();
    canvas.setOrbit(0, 0);
    canvas.setFocusIsolation(null, 0);
    canvas.setScatterStrength(hudRef?.getScatterEnabled() ? 1.0 : 0.0);
    overlayRoot.innerHTML = '';
    announceLive('');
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

  const openVolumetricBar = (payload: DetailPayload & {
    closeLabel?: string;
    copyEmail?: string;
  }): void => {
    const activeEl = document.activeElement;
    if (!overlayRoot.querySelector('[data-volumetric-bar]')) {
      lastFocusedElement =
        activeEl instanceof HTMLElement && !overlayRoot.contains(activeEl) ? activeEl : null;
    }
    activeOverlayNodeId = payload.nodeId;

    const linkHtml =
      payload.linkHref && payload.linkLabel
        ? `<a class="volumetric-pill volumetric-pill--accent" href="${escapeHtml(payload.linkHref)}" ${
            payload.linkHref.startsWith('#') ? '' : 'target="_blank" rel="noopener noreferrer"'
          }>${escapeHtml(payload.linkLabel)}</a>`
        : '';

    const copyEmailHtml = payload.copyEmail
      ? `<button type="button" class="volumetric-pill" data-copy-email="${escapeHtml(payload.copyEmail)}">Copy Email</button>`
      : '';

    const terminalScopeHtml =
      payload.kicker.startsWith('CHAMBER 05 // TERMINAL')
        ? `<button type="button" class="volumetric-pill" data-terminal-scope>Launch Scope [O]</button>`
        : '';

    const inspectable = Boolean(payload.inspectable3d);
    isInspecting3D = inspectable;
    orbitYaw = 0;
    orbitPitch = 0;
    orbitPointerId = null;
    canvas.setOrbit(0, 0);

    hudRef?.setDrawerOpen(false);
    if (inspectable) {
      activePortalReturnZ = payload.returnZ ?? null;
      canvas.setScatterStrength(0.0);
      canvas.setFocusIsolation(payload.focusZ ?? latestCameraZ, 0.85);
    } else {
      activePortalReturnZ = payload.returnZ ?? null;
      canvas.setScatterStrength(hudRef?.getScatterEnabled() ? 1.0 : 0.0);
      if (payload.focusZ !== undefined) {
        canvas.setFocusIsolation(payload.focusZ, 0.85);
      } else {
        canvas.setFocusIsolation(null, 0);
      }
    }

    const orbitControlsHtml = inspectable
      ? `<button type="button" class="volumetric-pill" data-orbit-reset>Reset Orbit</button>`
      : '';

    const closeLabel = payload.closeLabel ?? 'Exit [Esc]';
    overlayRoot.innerHTML = `
      <div class="volumetric-bar" data-volumetric-bar role="region" aria-label="${escapeHtml(payload.title)}">
        <div class="volumetric-bar-meta">
          <span class="volumetric-bar-kicker">${escapeHtml(payload.kicker)}</span>
          <span class="volumetric-bar-title">${escapeHtml(payload.title)}</span>
          <span class="volumetric-bar-hint">${escapeHtml(inspectable ? 'Drag canvas to 3D orbit · Esc to exit' : payload.coordsText)}</span>
        </div>
        <div class="volumetric-bar-actions">
          ${orbitControlsHtml}
          ${linkHtml}
          ${copyEmailHtml}
          ${terminalScopeHtml}
          <button type="button" class="volumetric-pill volumetric-pill--close" data-overlay-close aria-label="Close volumetric inspection">${escapeHtml(closeLabel)}</button>
        </div>
      </div>
    `;

    announceLive(`${payload.title}. ${payload.summary}`);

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

    const copyBtn = overlayRoot.querySelector<HTMLButtonElement>('[data-copy-email]');
    if (copyBtn) {
      copyBtn.addEventListener('click', () => {
        const addr = copyBtn.dataset.copyEmail ?? '';
        if (addr && navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(addr).then(() => {
            copyBtn.textContent = 'Copied';
            audio.playTerminalChirp();
          });
        }
      });
    }

    const anchorLink = overlayRoot.querySelector<HTMLAnchorElement>('.volumetric-pill[href^="#"]');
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

    const terminalScopeBtn = overlayRoot.querySelector<HTMLButtonElement>('[data-terminal-scope]');
    if (terminalScopeBtn) {
      terminalScopeBtn.addEventListener('click', () => {
        void toggleScopeMode();
      });
    }

    closeBtn.focus({ preventScroll: true });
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
    if (Math.abs(z - latestCameraZ) > 400) {
      audio.triggerWarpFlyBy(z < latestCameraZ ? -1 : 1, 0.55);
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
    audio.playMetricShift(metricMode);
  };

  const toggleThemeMode = (): void => {
    themeMode = themeMode === 'paper' ? 'phosphor' : 'paper';
    document.documentElement.dataset.theme = themeMode;
    canvas.setTheme(themeMode);
    hud.setThemeMode(themeMode);
    audio.playThemeShutter(themeMode === 'phosphor');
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
    audio.triggerWarpFlyBy(1, 0.72);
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
        audio.playVernierRatchet(Math.max(0, Math.min(1, -z / 8950)));
      },
      onDrawerToggle(open) {
        audio.playDrawerDetent(open);
        if (open && (activeOverlayNodeId !== null || overlayRoot.innerHTML !== '')) {
          closeOverlay(false, false);
        }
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
      onToggleScope() {
        void toggleScopeMode();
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

  const enterPortalRoom = (proj: ProjectNodeSpec): void => {
    if (portalRoomEntered) return;
    portalRoomEntered = true;
    canvas.setPortalRoom(proj.portalId, 1.0);
    audio.playPortalSeal(true);
    clearEphemeral3D();
    const roomZ = proj.z - 280;
    spawnFloating3DPlate({
      x: proj.x - 132,
      y: proj.y + 42,
      z: roomZ,
      width: 190,
      height: 108,
      accentColor: [1.0, 0.36, 0.17, 0.96],
      kicker: proj.category.toUpperCase(),
      title: proj.title.toUpperCase(),
      lines: [
        ...proj.metrics.map((m) => `${m.label.toUpperCase()}: ${m.value.toUpperCase()}`),
      ],
      darkRoom: true,
    });
    spawnFloating3DPlate({
      x: proj.x + 132,
      y: proj.y - 36,
      z: roomZ - 40,
      width: 215,
      height: 112,
      accentColor: [0.23, 0.51, 0.96, 0.96],
      kicker: `STACK // ${proj.period.toUpperCase()}`,
      title: proj.stack.slice(0, 3).join(' · ').toUpperCase(),
      lines: wrapLines(proj.highlights[0] ?? proj.summary, 30, 3).map((l) => l.toUpperCase()),
      darkRoom: true,
    });
  };

  const inspectExperience = (exp: ExperienceItemSpec, nodeId?: number): void => {
    const resolvedId = nodeId ?? nodeIdByExperienceId.get(exp.id) ?? null;
    clearEphemeral3D();
    canvas.setPortalRoom(0, 0);
    activePortalProject = null;
    activeInspectKind = 'experience';
    portalRoomEntered = false;
    audio.playDossierUnfold();
    canvas.flyTo(
      { x: exp.x, y: exp.y, z: exp.z + 90 },
      { duration: reducedMotion ? 0 : 650 }
    );

    // Unfold 3 floating translucent 3D satellite spec plates radially around the Experience plate
    const satellites: Array<{
      dx: number;
      dy: number;
      dz: number;
      w: number;
      h: number;
      kicker: string;
      title: string;
      lines: string[];
    }> = [
      {
        dx: -158,
        dy: 88,
        dz: -24,
        w: 178,
        h: 78,
        kicker: `CHAMBER 02 // ${exp.category.toUpperCase()}`,
        title: exp.role.toUpperCase(),
        lines: [exp.org.toUpperCase(), `${exp.period.toUpperCase()} · ${exp.location.toUpperCase()}`],
      },
      {
        dx: 162,
        dy: 22,
        dz: -38,
        w: 204,
        h: 96,
        kicker: 'KEY IMPACT',
        title: exp.shortLabel,
        lines: wrapLines(exp.highlights[0] ?? exp.summary, 28, 3).map((l) => l.toUpperCase()),
      },
      {
        dx: -146,
        dy: -84,
        dz: 16,
        w: 184,
        h: 72,
        kicker: 'ENGINEERING STACK',
        title: exp.tags.slice(0, 3).join(' · ').toUpperCase(),
        lines: wrapLines(exp.highlights[1] ?? exp.tags.join(' · '), 28, 2).map((l) => l.toUpperCase()),
      },
    ];

    for (const sat of satellites) {
      const sx = exp.x + sat.dx;
      const sy = exp.y + sat.dy;
      const sz = exp.z + sat.dz;
      canvas.addLine({
        x0: exp.x,
        y0: exp.y,
        z0: exp.z,
        x1: sx,
        y1: sy,
        z1: sz,
        thickness: 0.95,
        color: exp.color,
        focalZ: exp.z,
        groupId: EPHEMERAL_GROUP,
      });
      spawnFloating3DPlate({
        x: sx,
        y: sy,
        z: sz,
        width: sat.w,
        height: sat.h,
        accentColor: exp.color,
        kicker: sat.kicker,
        title: sat.title,
        lines: sat.lines,
      });
    }

    openVolumetricBar({
      nodeId: resolvedId,
      kicker: `CHAMBER 02 // ${exp.category.toUpperCase()} // ${exp.period}`,
      title: `${exp.role} — ${exp.org}`,
      summary: `${exp.summary} ${exp.highlights.join(' ')}`,
      metrics: [
        { label: 'Organization', value: exp.org },
        { label: 'Period', value: exp.period },
      ],
      codeSnippet: '',
      linkLabel: 'Return to Strata',
      linkHref: '#chamber-experience',
      coordsText: `STRATA (${exp.x}, ${exp.y}, ${exp.z})`,
      inspectable3d: true,
      focusZ: exp.z,
      returnZ: -2000,
    });
  };

  const inspectProject = (proj: ProjectNodeSpec, nodeId?: number): void => {
    const resolvedId = nodeId ?? nodeIdByProjectId.get(proj.id) ?? null;
    clearEphemeral3D();
    activePortalProject = proj;
    activeInspectKind = 'project';
    portalRoomEntered = false;
    canvas.setPortalRoom(0, 0);

    // Fly straight through the Stencil-Buffer Portal aperture into its dedicated Z-room
    audio.triggerWarpFlyBy(-1, 0.5);
    canvas.flyTo(
      { x: proj.x, y: proj.y, z: proj.z - 220 },
      { duration: reducedMotion ? 0 : 760 }
    );
    if (reducedMotion) {
      enterPortalRoom(proj);
    }

    openVolumetricBar({
      nodeId: resolvedId,
      kicker: `${proj.kicker} // PORTAL 0${proj.portalId}`,
      title: `${proj.title} — ${proj.subtitle}`,
      summary: `${proj.summary} ${proj.highlights.join(' ')}`,
      metrics: proj.metrics,
      codeSnippet: '',
      linkLabel: 'Projects Overview',
      linkHref: '#chamber-projects',
      coordsText: `PORTAL 0${proj.portalId} (${proj.x}, ${proj.y}, ${proj.z})`,
      inspectable3d: true,
      focusZ: proj.z,
      returnZ: -4200,
      closeLabel: 'EXIT PORTAL [Esc]',
    });
  };

  const inspectArchiveIndex = (index: number, nodeId?: number): void => {
    const entry = getArchiveEntry(index);
    const resolvedId = nodeId ?? archiveNodeIdByIndex.get(index) ?? null;
    clearEphemeral3D();
    canvas.setPortalRoom(0, 0);
    activePortalProject = null;
    activeInspectKind = 'archive';
    portalRoomEntered = false;
    audio.playSpecimenExtract();

    const extractZ = entry.z - 160;
    canvas.flyTo(
      { x: 0, y: 0, z: entry.z + 180 },
      { duration: reducedMotion ? 0 : 620 }
    );

    // Spawn extracted 3D specimen card at the center focal plane
    spawnFloating3DPlate({
      x: 0,
      y: 0,
      z: extractZ,
      width: 268,
      height: 126,
      accentColor: [0.839, 0.184, 0.0, 0.96],
      kicker: `${entry.code} // ${entry.category}`,
      title: entry.title.toUpperCase(),
      lines: [
        `${entry.metricLabel.toUpperCase()}: ${entry.metricValue.toUpperCase()}`,
        ...wrapLines(entry.summary, 36, 2).map((l) => l.toUpperCase()),
      ],
    });

    openVolumetricBar({
      nodeId: resolvedId,
      kicker: `CHAMBER 04 // ${entry.code} // ${entry.category}`,
      title: entry.title,
      summary: entry.summary,
      metrics: [
        { label: entry.metricLabel, value: entry.metricValue },
      ],
      codeSnippet: '',
      linkLabel: 'Jump to Projects',
      linkHref: '#chamber-projects',
      coordsText: `SPECIMEN (${entry.x}, ${entry.y}, ${entry.z})`,
      focusZ: entry.z,
      returnZ: -6800,
    });
  };

  const triggerTerminalAction = (action: TerminalActionSpec, nodeId?: number): void => {
    if (action.id === 'warp') {
      triggerCycleLoopToMonolith();
      return;
    }

    clearEphemeral3D();
    canvas.setPortalRoom(0, 0);
    activePortalProject = null;
    activeInspectKind = 'terminal';
    portalRoomEntered = false;
    audio.playTerminalChirp();

    // Spawn in-world spatial confirmation readout inside the octagonal Thomas Attractor console
    spawnFloating3DPlate({
      x: 0,
      y: -124,
      z: -8785,
      width: 280,
      height: 70,
      accentColor: action.color,
      kicker: `UPLINK READY // ${action.sublabel}`,
      title: action.label,
      lines: [
        action.id === 'contact'
          ? `${PROFILE.emailPrimary.toUpperCase()} · ${PROFILE.emailPenn.toUpperCase()}`
          : (action.href ?? PROFILE.resumeUrl).toUpperCase(),
      ],
    });

    openVolumetricBar({
      nodeId: nodeId ?? null,
      kicker: `CHAMBER 05 // TERMINAL // ${action.sublabel}`,
      title: action.label,
      summary: action.summary,
      metrics: [],
      codeSnippet: '',
      linkLabel: action.href ? `Open ${action.label}` : 'Return to Surface',
      linkHref: action.href ?? '#chamber-monolith',
      coordsText: `DECK (${action.x}, ${action.y}, ${action.z})`,
      copyEmail: action.id === 'contact' ? PROFILE.emailPrimary : undefined,
    });
  };

  mountA11yMirror(a11yRoot, {
    onJumpToChamber(z) {
      jumpToChamber(z);
    },
    onInspectExperience(exp) {
      inspectExperience(exp);
    },
    onInspectProject(proj) {
      inspectProject(proj);
    },
    onInspectArchiveIndex(index) {
      inspectArchiveIndex(index);
    },
    onTriggerTerminalAction(action) {
      triggerTerminalAction(action);
    },
    onToggleScope() {
      void toggleScopeMode();
    },
  });

  const describeHover = (event: NodePointerEvent): HoverTelemetry | null => {
    if (event.nodeId === null) return null;
    const exp = experienceByNodeId.get(event.nodeId);
    if (exp) {
      return {
        nodeId: event.nodeId,
        kicker: `EXPERIENCE // ${exp.period}`,
        title: `${exp.role} · ${exp.org}`,
        meta: `${exp.tags.slice(0, 3).join(' · ')} · Click to inspect`,
      };
    }

    const proj = projectByNodeId.get(event.nodeId);
    if (proj) {
      return {
        nodeId: event.nodeId,
        kicker: proj.kicker,
        title: proj.title,
        meta: `${proj.stack.slice(0, 3).join(' · ')} · Click to enter portal`,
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

    if (activePortalProject) {
      if (!portalRoomEntered && stats.cameraZ <= activePortalProject.z - 40) {
        enterPortalRoom(activePortalProject);
      } else if (portalRoomEntered && stats.cameraZ > activePortalProject.z + 20) {
        closeOverlay(false, false);
      }
    }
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
        (experienceByNodeId.has(event.nodeId) || projectByNodeId.has(event.nodeId));
      if (isFeaturedLayerNode) {
        canvas.setFocusIsolation(event.z, 0.52);
      } else {
        canvas.setFocusIsolation(null, 0);
      }
    }
    if (event.nodeId !== lastHoveredNodeId) {
      lastHoveredNodeId = event.nodeId;
      if (event.nodeId !== null) {
        const hoveredProj = projectByNodeId.get(event.nodeId);
        if (hoveredProj) {
          const tierIdx = hoveredProj.z > -4100 ? 0 : hoveredProj.z > -4500 ? 1 : 2;
          const pan = Math.max(-0.85, Math.min(0.85, hoveredProj.x / 220));
          audio.pluckWire(tierIdx, pan);
        } else if (experienceByNodeId.has(event.nodeId)) {
          audio.playPaperTick();
        } else if (archiveIndexByNodeId.has(event.nodeId)) {
          audio.playArchivePip(event.z);
        } else if (terminalByNodeId.has(event.nodeId)) {
          audio.playKeycapTick();
        }
      }
    }
  });

  canvasEl.addEventListener('pointerdown', (event: PointerEvent) => {
    if (!isInspecting3D || event.button !== 0) return;
    orbitPointerId = event.pointerId;
    orbitLastX = event.clientX;
    orbitLastY = event.clientY;
    orbitPrevMs = performance.now();
    orbitDragDistance = 0;
    suppressNextNodeClick = false;
    canvasEl.style.cursor = 'grabbing';
  });

  window.addEventListener('pointermove', (event: PointerEvent) => {
    if (!isInspecting3D || orbitPointerId !== event.pointerId) return;
    const now = performance.now();
    const dtMs = Math.max(4, now - orbitPrevMs);
    orbitPrevMs = now;
    const dx = event.clientX - orbitLastX;
    const dy = event.clientY - orbitLastY;
    orbitLastX = event.clientX;
    orbitLastY = event.clientY;
    const dist = Math.hypot(dx, dy);
    orbitDragDistance += dist;
    if (orbitDragDistance > 5) {
      suppressNextNodeClick = true;
    }
    orbitYaw += dx * 0.0085;
    orbitPitch = Math.max(-1.25, Math.min(1.25, orbitPitch + dy * 0.0085));
    canvas.setOrbit(orbitYaw, orbitPitch);
    audio.updateOrbitVelocity(Math.min(1.0, (dist / dtMs) * 0.35));
  });

  const endOrbitDrag = (event: PointerEvent): void => {
    if (orbitPointerId !== event.pointerId) return;
    orbitPointerId = null;
    audio.updateOrbitVelocity(0);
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
    const exp = experienceByNodeId.get(event.nodeId);
    if (exp) {
      inspectExperience(exp, event.nodeId);
      return;
    }

    const proj = projectByNodeId.get(event.nodeId);
    if (proj) {
      inspectProject(proj, event.nodeId);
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
      if (scopeOpen) {
        void closeScopeMode();
        return;
      }
      if (activeOverlayNodeId !== null || overlayRoot.innerHTML !== '') {
        closeOverlay(true);
      }
      return;
    }

    if (event.key.toLowerCase() === 'o') {
      event.preventDefault();
      void toggleScopeMode();
      return;
    }

    if (scopeOpen) return;

    if (event.key >= '1' && event.key <= '5') {
      const targetChamber = Number(event.key);
      const wp = WAYPOINTS.find((w) => w.chamberNumber === targetChamber);
      if (wp) {
        jumpToChamber(wp.z);
      }
      return;
    }

    const keyLower = event.key.toLowerCase();
    if (keyLower === 'h' || event.key === '/') {
      event.preventDefault();
      hud.toggleDrawer();
      return;
    }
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

  // Surface a subtle keyboard reference to PROFILE so dead-code analysis preserves all metadata
  void PROFILE.quote;
}

void bootstrap();

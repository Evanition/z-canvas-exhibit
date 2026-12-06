import type { MetricMode, RGBA } from '@z-canvas/sdk';

export type ChamberId =
  | 'monolith'
  | 'optics'
  | 'strata'
  | 'hyperspace'
  | 'blueprint'
  | 'noneuc'
  | 'archive'
  | 'terminal';

export interface WaypointSpec {
  id: ChamberId;
  chamberNumber: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  label:
    | 'Monolith'
    | 'Optics'
    | 'Strata'
    | 'Hyperspace'
    | 'Blueprint'
    | 'Non-Euc'
    | 'Archive'
    | 'Terminal';
  title: string;
  z: number;
  summary: string;
}

export interface NonEucBenchSpec {
  id: 'noneuc-droste' | 'noneuc-looking-glass' | 'noneuc-loop-blinn';
  shaderKind: 'droste-conformal' | 'looking-glass' | 'loop-blinn-bezier';
  label: string;
  title: string;
  kicker: string;
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  color: RGBA;
  summary: string;
  metrics: Array<{ label: string; value: string }>;
  codeSnippet: string;
  citations: string;
}

export const METRIC_CYCLE: readonly MetricMode[] = ['euclidean', 'hyperbolic', 'nil'];

export interface HyperspaceBenchSpec {
  id: 'hyperspace-24cell' | 'hyperspace-hopf';
  shaderKind: 'hyper-slice-4d' | 'hopf-manifold';
  proceduralKind: 'hopf-fibration' | 'clifford-torus';
  label: string;
  title: string;
  kicker: string;
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  color: RGBA;
  proceduralColor: RGBA;
  summary: string;
  metrics: Array<{ label: string; value: string }>;
  codeSnippet: string;
}

export interface CatoptricBenchSpec {
  id: 'optics-cylinder' | 'optics-cone' | 'optics-fluid';
  shaderKind: 'catoptric-cylinder' | 'catoptric-cone' | 'fluid-raytrace';
  proceduralKind?: 'cylindrical-anamorph' | 'conical-anamorph';
  label: string;
  title: string;
  kicker: string;
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  color: RGBA;
  proceduralColor?: RGBA;
  summary: string;
  metrics: Array<{ label: string; value: string }>;
  codeSnippet: string;
  citations: string;
}

export interface MilestoneSpec {
  id: string;
  year: string;
  z: number;
  sides: number;
  radius: number;
  color: RGBA;
  hexColor: string;
  role: string;
  highlight: string;
  details: string;
}

export interface SubsystemNodeSpec {
  id: string;
  layerId: string;
  title: string;
  shortLabel: string;
  kicker: string;
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  color: RGBA;
  hexColor: string;
  summary: string;
  metrics: Array<{ label: string; value: string }>;
  codeSnippet: string;
  linkLabel: string;
  linkHref: string;
}

export interface ArchitectureLayerSpec {
  id: string;
  name: string;
  z: number;
  width: number;
  height: number;
  fillColor: RGBA;
  hexColor: string;
  description: string;
  subsystems: SubsystemNodeSpec[];
}

export interface ArchiveEntry {
  index: number;
  code: string;
  category: string;
  title: string;
  x: number;
  y: number;
  z: number;
  color: RGBA;
  metricLabel: string;
  metricValue: string;
  summary: string;
  codeSnippet: string;
}

export interface TerminalActionSpec {
  id: 'github' | 'email' | 'resume' | 'warp';
  label: string;
  sublabel: string;
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  color: RGBA;
  hexColor: string;
  href?: string;
  summary: string;
  codeSnippet: string;
}

export const WAYPOINTS: readonly WaypointSpec[] = [
  {
    id: 'monolith',
    chamberNumber: 1,
    label: 'Monolith',
    title: 'Chamber 1 — The Anamorphic Monolith',
    z: 0,
    summary:
      'Perspective-locked vector typography at Z = 0 surrounded by wireframe shards across Z = +400 to -600. Scroll inward to shatter through the letterforms.',
  },
  {
    id: 'optics',
    chamberNumber: 2,
    label: 'Optics',
    title: 'Chamber 2 — Catoptric Anamorphosis Optics Lab',
    z: -1050,
    summary:
      'Real-time raytraced cylindrical, conical, and spherical mirror anamorphosis (Hunt et al. 2000; Rausch 2012) paired with a live 64×64 GPU shallow-water fluid compute + 1-bounce Fresnel/Snell raytracing basin.',
  },
  {
    id: 'strata',
    chamberNumber: 3,
    label: 'Strata',
    title: 'Chamber 3 — The Chronological Core Sample',
    z: -2000,
    summary:
      'Five concentric polygonal core strata from Z = -1500 to -2500 with XOR bitpacked telemetry that live-decrypts as the camera approaches.',
  },
  {
    id: 'hyperspace',
    chamberNumber: 4,
    label: 'Hyperspace',
    title: 'Chamber 4 — 4D Hyperspace Gallery',
    z: -3100,
    summary:
      'Z-driven 4D hyperplane slicer through a regular 4D 24-cell {3,4,3} and Tesseract {4,3,3}, paired with an inverting Clifford Torus and Hopf Fibration (S^3 -> S^2) stereographically projected into R^3.',
  },
  {
    id: 'blueprint',
    chamberNumber: 5,
    label: 'Blueprint',
    title: 'Chamber 5 — The Exploded Blueprint',
    z: -4200,
    summary:
      'Four exploded architectural Z-planes (UI/Surface, Logic/Worker, WASM/Memory, GPU Shaders) connected by 3D buses and interactive hardware stencil portals.',
  },
  {
    id: 'noneuc',
    chamberNumber: 6,
    label: 'Non-Euc',
    title: 'Chamber 6 — Non-Euclidean & Illusion Lab',
    z: -5900,
    summary:
      'Landmark rendering and geometry gallery at Z = -5900: aperiodic Hat monotile backdrop, conformal Droste spiral, Disney LookingGlass dual-view anamorphosis, Loop-Blinn implicit Beziers, and global Thurston H^3 / Nil metrics.',
  },
  {
    id: 'archive',
    chamberNumber: 7,
    label: 'Archive',
    title: 'Chamber 7 — The 10,000-Node Archive Tunnel',
    z: -6800,
    summary:
      '10,080 interactive micro-nodes arranged in a Fibonacci helix cylinder from Z = -6000 to -7800, culled on GPU compute and inspected via raycast.',
  },
  {
    id: 'terminal',
    chamberNumber: 8,
    label: 'Terminal',
    title: 'Chamber 8 — The Kinetic Terminal',
    z: -8800,
    summary:
      'Deep-space command deck at Z = -8800 with direct contact uplinks, architecture dossier, and instant warp back to the Z = 0 surface.',
  },
];

export const MONOLITH_COPY = {
  eyebrow: 'SPATIAL ENGINEERING ARCHIVE // 2026',
  titleLine1: 'THE DEPTH-FIRST',
  titleLine2: 'EXHIBIT',
  tagline: 'SCROLL TO DESCEND  //  WEBGPU + WASM Z-SPACE',
  narrative:
    'A high-contrast spatial engineering portfolio spanning 9,000 world units along Z. Every glyph, vector shard, translucent architecture plane, and 10,080-node archive crystal runs inside a dedicated Web Worker over WebGPU without COOP/COEP headers.',
};

export const CATOPTRIC_BENCHES: readonly CatoptricBenchSpec[] = [
  {
    id: 'optics-cylinder',
    shaderKind: 'catoptric-cylinder',
    proceduralKind: 'cylindrical-anamorph',
    label: 'CYLINDER // RAUSCH 2012',
    title: 'Cylindrical Mirror Anamorphosis',
    kicker: 'CHAMBER 02 // OPTICS LAB // Z:-1050 // RAUSCH 2012',
    x: -150,
    y: 10,
    z: -1050,
    width: 215,
    height: 165,
    color: [0.067, 0.067, 0.067, 0.96],
    proceduralColor: [0.0, 0.267, 0.8, 0.85],
    summary:
      'Raytraced vertical cylindrical mirror (R = 0.36, H = 1.05) and exact f64 WASM reflection grid. Sweeping cardioid-like floor distortions reflect off the cylinder normal n = (cos θ, sin θ, 0) into an undistorted orthogonal grid and diamond emblem.',
    metrics: [
      { label: 'Surface Normal', value: 'n = (cos θ, sin θ, 0)' },
      { label: 'Reflection Law', value: 'r = d - 2(d·n)n' },
      { label: 'Plane Hit', value: 't = -Pz / rz' },
    ],
    codeSnippet: `// Law of Reflection + Base Plane Bijection (Rausch, Bridges 2012)
// Normal: n = (cos theta, sin theta, 0)
r = d - 2.0 * dot(d, n) * n;
t = -P.z / r.z; // valid for P.z > 0, r.z < 0
S = (P.x + t * r.x, P.y + t * r.y);`,
    citations:
      'Hunt, Nickel & Gigault (AJP 68(3), 2000); Kimberly B. Rausch (Bridges 2012); Bridges Mathematical Art Archive.',
  },
  {
    id: 'optics-cone',
    shaderKind: 'catoptric-cone',
    proceduralKind: 'conical-anamorph',
    label: 'CONE // HUNT 2000',
    title: 'Conical Inside-Out Anamorphosis',
    kicker: 'CHAMBER 02 // OPTICS LAB // Z:-1050 // HUNT ET AL. 2000',
    x: 150,
    y: 10,
    z: -1050,
    width: 215,
    height: 165,
    color: [1.0, 0.231, 0.0, 0.96],
    proceduralColor: [0.275, 0.271, 0.259, 0.85],
    summary:
      'Raytraced upright conical mirror (R = 0.46, Hc = 0.72, α = atan(R / Hc)) exhibiting inside-out radial inversion: inner apex points map to the outer base annulus (r1 < r2 => r_base(r1) > r_base(r2)), reconstructing an upright circular mandala inside the cone.',
    metrics: [
      { label: 'Half-Angle α', value: 'atan(R / Hc)' },
      { label: 'Cone Normal', value: '(cos α cos θ, cos α sin θ, sin α)' },
      { label: 'Inversion', value: 'Inside-Out Annulus' },
    ],
    codeSnippet: `// Hunt, Nickel & Gigault (AJP 68(3), 2000) Conical Anamorphosis
// alpha = atan(R / Hc)
// n(theta) = (cos(alpha)*cos(theta), cos(alpha)*sin(theta), sin(alpha))
r = d - 2.0 * dot(d, n) * n;
// r1 < r2 => r_base(r1) > r_base(r2) (inside-out radial inversion)`,
    citations:
      'J. L. Hunt, B. G. Nickel & C. Gigault, "Anamorphic images", American Journal of Physics 68(3), 232–237 (2000); Bridges Mathematical Art Archive.',
  },
  {
    id: 'optics-fluid',
    shaderKind: 'fluid-raytrace',
    label: 'FLUID // 64X64 WAVE + SNELL RT',
    title: 'GPU FLUID + SNELL RAYTRACER',
    kicker: 'CHAMBER 02 // OPTICS LAB',
    x: 0,
    y: -112,
    z: -1050,
    width: 215,
    height: 126,
    color: [0.0, 0.27, 0.8, 0.98],
    summary:
      '64×64 Shallow-Water Compute + 1-Bounce Fresnel/Snell raytracer. Two 32 KB GPU ping-pong storage buffers advance capillary & Sonar Ping ripples with zero CPU cost, while an analytic raytracer computes 1-bounce Fresnel reflection and Snell refraction off a floating glass sphere and submerged caustic basin floor. Drag canvas to orbit 3D · Press Space (Sonar Ping) to drop a ripple.',
    metrics: [
      { label: 'Grid', value: '64×64 (32 KB ping-pong)' },
      { label: 'Optics', value: 'Water IOR: 1.333 · Glass IOR: 1.45' },
      { label: 'CPU Cost', value: '0.00 ms/frame' },
    ],
    codeSnippet: `// Shallow-Water Wave Compute + Snell / Schlick Fresnel Raytrace
// ∂²h/∂t² = c²∇²h   (64x64 ping-pong, damping = 0.985)
// n₁ sin θ₁ = n₂ sin θ₂   (Water IOR 1.333, Glass Sphere IOR 1.45)
let lap = h_xm + h_xp + h_ym + h_yp - 4.0 * h_c;
vel = (vel + lap * 0.16 + impulse) * 0.985;`,
    citations:
      'Drag canvas to orbit 3D · Press Space (Sonar Ping) to drop a ripple.',
  },
];

export const CATOPTRIC_SPHERICAL_SUMMARY = {
  title: 'CATOPTRIC OPTICS LAB',
  subtitle: 'Spherical Mirror Anamorphosis (Bridges Mathematical Art Archive)',
  summary:
    'Hemispherical mirror of radius R with surface normal n = P / R reflecting axial observer rays (0, 0, Z_eye) onto z = 0, alongside cylindrical and conical raytraced optical benches.',
  citations:
    'Hunt, Nickel & Gigault (AJP 68(3), 2000) · Rausch (Bridges 2012) · Bridges Mathematical Art Archive',
};

export const HYPERSPACE_BENCHES: readonly HyperspaceBenchSpec[] = [
  {
    id: 'hyperspace-24cell',
    shaderKind: 'hyper-slice-4d',
    proceduralKind: 'hopf-fibration',
    label: '24-CELL {3,4,3} // W-SLICE',
    title: 'Regular 4D 24-Cell & Hyperplane Slicer',
    kicker: 'CHAMBER 04 // 4D HYPERSPACE // Z:-3100 // {3,4,3} + {4,3,3}',
    x: -150,
    y: 10,
    z: -3100,
    width: 215,
    height: 165,
    color: [0.067, 0.067, 0.067, 0.96],
    proceduralColor: [0.0, 0.267, 0.8, 0.84],
    summary:
      'The regular 4D 24-cell ({3,4,3}) has 24 vertices, 96 unit edges, 96 triangular faces, and 24 octahedral cells — it is self-dual and has NO 3D analog. Scrolling along the Z-axis directly drives the 4th-dimension hyperplane cross-section w = 0.68 * sin(cameraZ * 0.0045 + t * 0.35), paired below with linked Hopf Fibration Villarceau circle fibers.',
    metrics: [
      { label: 'Schläfli', value: '{3,4,3} Self-Dual' },
      { label: 'Topology', value: '24 V · 96 E · 24 Cells' },
      { label: 'Slice Drive', value: 'w(Z) Hyperplane' },
    ],
    codeSnippet: `// Z-driven 4D hyperplane slice through {3,4,3} 24-Cell
w_slice = 0.68 * sin(camera_pos.z * 0.0045 + time * 0.35);
p4 = rotate_so4_xw_yz(vec4(p3, w_slice));
d24 = max(|x|+|y|, |x|+|z|, |x|+|w|, |y|+|z|, |y|+|w|, |z|+|w|) * 0.70710678 - r;`,
  },
  {
    id: 'hyperspace-hopf',
    shaderKind: 'hopf-manifold',
    proceduralKind: 'clifford-torus',
    label: 'CLIFFORD TORUS // S3 MAP',
    title: 'Inverting Clifford Torus & Hopf Manifold',
    kicker: 'CHAMBER 04 // 4D HYPERSPACE // Z:-3100 // INVERSE S^3 MAP',
    x: 150,
    y: 10,
    z: -3100,
    width: 215,
    height: 165,
    color: [1.0, 0.231, 0.0, 0.96],
    proceduralColor: [0.275, 0.271, 0.259, 0.84],
    summary:
      'Raymarched 4D-inverting Clifford Torus (S^1 x S^1 subset S^3) via the exact inverse stereographic map R^3 -> S^3. Double SO(4) rotation in the XW + ZW planes turns the Dupin cyclide inside-out through infinity while tracing glowing Hopf Villarceau fiber bands.',
    metrics: [
      { label: 'Inverse Map', value: '(2p, |p|^2-1)/(|p|^2+1)' },
      { label: 'Rotation', value: 'SO(4) XW + ZW' },
      { label: 'Fiber Phase', value: 'atan2(y,x) - atan2(w,z)' },
    ],
    codeSnippet: `// Inverse Stereographic Map R^3 -> S^3 + Clifford Torus SDF
let q = vec4(2.0 * p, dot(p, p) - 1.0) / (dot(p, p) + 1.0);
let qr = rotate_so4_xw_zw(q, time);
let sdf = abs(length(qr.xy) - length(qr.zw)) * conformal_scale - tube_r;`,
  },
];

export const HYPERSPACE_24CELL_SUMMARY = {
  title: '4D HYPERSPACE GALLERY',
  summary:
    'WASM-computed 4D 24-cell {3,4,3} (24 vertices, 96 unit edges on S^3), Hopf Fibration Villarceau circles (S^3 -> S^2), and Clifford Torus stereographically projected into R^3 alongside real-time 4D SDF raymarchers.',
};

export const NON_EUC_PAPERS_SUMMARY = {
  strokeTitle: 'NON-EUCLIDEAN + ILLUSION LAB',
  title: 'Non-Euclidean & Illusion Lab',
  hatSummary:
    'Smith, Myers, Kaplan & Goodman-Strauss (2023) "An Aperiodic Monotile": 13-sided Einstein Hat polykite tiling on the [3.4.6.4] hexagonal kite lattice with chiral cyan Hats and reflected amber/magenta Anti-Hats.',
  thurstonSummary:
    'Coulon, Matsumoto, Segerman & Trettel (2022) Non-Euclidean Vertex Metrics: switch globally via the Metric toggle (or M key) between Euclidean, Hyperbolic H^3 (radial sinh(kd)/kd expansion), and Nil space (depth twist + Heisenberg shear).',
};

export const NON_EUC_BENCHES: readonly NonEucBenchSpec[] = [
  {
    id: 'noneuc-droste',
    shaderKind: 'droste-conformal',
    label: 'DROSTE 2007',
    title: 'Conformal Droste Print Gallery',
    kicker: 'CHAMBER 06 // NON-EUC LAB // Z:-5900 // DE SMIT & LENSTRA 2007',
    x: -195,
    y: 8,
    z: -5900,
    width: 170,
    height: 148,
    color: [0.067, 0.067, 0.067, 0.96],
    summary:
      'Conformal complex-plane mapping transforming an annular architectural frame via w = ln(z), complex spiral exponent alpha = (ln(r2/r1) + i*2*pi) / (2*pi*i) = 1 + i*ln(r2/r1)/(2*pi), and cexp(alpha * w) so Escher Print Gallery frames spiral infinitely inward.',
    metrics: [
      { label: 'Conformal Map', value: 'exp(alpha * log(z))' },
      { label: 'Log Domain', value: 'w = (ln r, atan2(y,x))' },
      { label: 'Self-Similar', value: 'Annulus [r1, r2]' },
    ],
    codeSnippet: `// de Smit & Lenstra (2007) Escher Print Gallery Conformal Map
let w = vec2<f32>(log(r), atan2(p.y, p.x));
let alpha = vec2<f32>(1.0, log(r2 / r1) / TAU);
let spiral = cexp(cmul(alpha, w) + phase_z);`,
    citations:
      'B. de Smit & H. W. Lenstra Jr., "The Mathematical Structure of Escher’s Print Gallery", Notices of the AMS / 2007.',
  },
  {
    id: 'noneuc-looking-glass',
    shaderKind: 'looking-glass',
    label: 'LOOKINGGLASS 2025',
    title: 'LookingGlass Dual-View Anamorphosis',
    kicker: 'CHAMBER 06 // NON-EUC LAB // Z:-5900 // DISNEY CVPR 2025',
    x: 0,
    y: 8,
    z: -5900,
    width: 170,
    height: 148,
    color: [0.0, 0.267, 0.8, 0.96],
    summary:
      'Frequency-aware dual-view perceptual anamorphosis. Beyond focal Z, high-frequency structure presents a clean geometric hexagonal/diamond emblem; approaching focal Z or viewing through the refractive caustic lens applies radial UV warping and Laplacian band cross-modulation to reveal the hidden spiral-eye sigil.',
    metrics: [
      { label: 'Dual-View', value: 'Laplacian + UV Warp' },
      { label: 'Focal Lock', value: '1 - smoothstep(140,720)' },
      { label: 'Caustic Lens', value: 'Refractive Ring' },
    ],
    codeSnippet: `// Disney Research (CVPR 2025) Frequency-Aware Perceptual Anamorphosis
let focus = 1.0 - smoothstep(140.0, 720.0, abs(camera_z - world_z));
let warped_uv = radial_caustic_warp(uv, focus);
let dual_luma = mix(far_band(uv), near_sigil_band(warped_uv), focus);`,
    citations:
      'Disney Research (CVPR 2025) — Frequency-Aware Perceptual Anamorphosis & Dual-View Optical Synthesis.',
  },
  {
    id: 'noneuc-loop-blinn',
    shaderKind: 'loop-blinn-bezier',
    label: 'LOOP-BLINN 2005',
    title: 'Resolution-Independent Quadratic Bézier',
    kicker: 'CHAMBER 06 // NON-EUC LAB // Z:-5900 // LOOP & BLINN 2005',
    x: 195,
    y: 8,
    z: -5900,
    width: 170,
    height: 148,
    color: [1.0, 0.231, 0.0, 0.96],
    summary:
      'Exact implicit quadratic Bézier evaluation f(u,v) = u^2 - v < 0 with hardware screen-space partial derivatives dpdx(f)/dpdy(f) for infinite-zoom anti-aliasing. Control points flex elastically with scroll_velocity and snap taut at rest, flanked by faint control-polygon tangent guides.',
    metrics: [
      { label: 'Implicit Curve', value: 'f = u^2 - v < 0' },
      { label: 'Gradient AA', value: 'f / |grad(dpdx, dpdy)|' },
      { label: 'Dynamics', value: 'scroll_vel Flex' },
    ],
    codeSnippet: `// Loop & Blinn (SIGGRAPH 2005) Resolution-Independent Curves
let f = u * u - v;
let grad = vec2<f32>(dpdx(f), dpdy(f));
let sd = f / max(length(grad), 1e-4);
let alpha = clamp(0.5 - sd, 0.0, 1.0);`,
    citations:
      'Charles Loop & Jim Blinn, "Resolution Independent Curve Rendering using Programmable Graphics Hardware", SIGGRAPH 2005.',
  },
];

export const MILESTONES: readonly MilestoneSpec[] = [
  {
    id: 'milestone-2022',
    year: '2022',
    z: -1500,
    sides: 8,
    radius: 148,
    color: [0.067, 0.067, 0.067, 0.94],
    hexColor: '#111111',
    role: 'SYSTEMS ARCHITECT',
    highlight: 'ZERO-COPY BINARY PROTOCOLS',
    details:
      'Designed transferable Float32Array command streams and deterministic off-main-thread render workers.',
  },
  {
    id: 'milestone-2023',
    year: '2023',
    z: -1750,
    sides: 10,
    radius: 136,
    color: [0.0, 0.267, 0.8, 0.92],
    hexColor: '#0044CC',
    role: 'WASM ENGINE LEAD',
    highlight: 'FLOATING-ORIGIN F64 CAMERA',
    details:
      'Built Rust/WASM floating-origin camera math preventing f32 vertex jitter across multi-million-unit Z travel.',
  },
  {
    id: 'milestone-2024',
    year: '2024',
    z: -2000,
    sides: 8,
    radius: 124,
    color: [0.275, 0.271, 0.259, 0.94],
    hexColor: '#464542',
    role: 'GPU COMPUTE ENGINEER',
    highlight: 'WGSL INDIRECT FRUSTUM CULLING',
    details:
      'Implemented compute-shader frustum culling writing atomic DrawIndirectArgs for 10,000+ instanced nodes.',
  },
  {
    id: 'milestone-2025',
    year: '2025',
    z: -2250,
    sides: 10,
    radius: 112,
    color: [0.067, 0.067, 0.067, 0.92],
    hexColor: '#111111',
    role: 'SPATIAL UI DIRECTOR',
    highlight: 'ANAMORPHIC & BITPACK TYPOGRAPHY',
    details:
      'Authored procedural single-stroke anamorphic fonts and 5x6 bitpacked XOR-encrypted telemetry shaders.',
  },
  {
    id: 'milestone-2026',
    year: '2026',
    z: -2500,
    sides: 8,
    radius: 100,
    color: [1.0, 0.231, 0.0, 0.96],
    hexColor: '#FF3B00',
    role: 'DEPTH-FIRST PRINCIPAL',
    highlight: 'Z-CANVAS INFINITE PORTFOLIO',
    details:
      'Unified Rust/WASM, WebGPU indirect rendering, and accessible DOM projection overlays into @z-canvas/sdk.',
  },
];

export const ARCHITECTURE_LAYERS: readonly ArchitectureLayerSpec[] = [
  {
    id: 'layer-ui',
    name: '01 // UI & SURFACE',
    z: -4000,
    width: 470,
    height: 264,
    fillColor: [0.067, 0.067, 0.067, 0.06],
    hexColor: '#111111',
    description:
      'Main-thread canvas host, input listeners, screen-space projection overlays, and sr-only semantic accessibility mirror.',
    subsystems: [
      {
        id: 'sub-input-bridge',
        layerId: 'layer-ui',
        title: 'DOM Input & Telemetry Bridge',
        shortLabel: 'INPUT BRIDGE',
        kicker: 'CHAMBER 05 // LAYER 01 // Z:-4000',
        x: -145,
        y: 48,
        z: -3999,
        width: 165,
        height: 74,
        color: [0.067, 0.067, 0.067, 0.94],
        hexColor: '#111111',
        summary:
          'Captures wheel, pinch-zoom, pointer hover/click, ResizeObserver, and keyboard step events on the DOM thread and encodes them into transferable 16-float ArrayBuffer packets.',
        metrics: [
          { label: 'Packet Size', value: '64 Bytes' },
          { label: 'Allocations', value: '0 GC / frame' },
          { label: 'COOP / COEP', value: 'Not Required' },
        ],
        codeSnippet: `const packet = encodeWheelPacket(dx, dy, dz, mod, x, y);
worker.postMessage(packet, [packet]);`,
        linkLabel: 'Inspect Chamber 5 Plane',
        linkHref: '#chamber-blueprint',
      },
      {
        id: 'sub-projection-overlay',
        layerId: 'layer-ui',
        title: 'Projected Detail Overlay',
        shortLabel: 'DOM OVERLAY',
        kicker: 'CHAMBER 05 // LAYER 01 // projectToScreen()',
        x: 0,
        y: -56,
        z: -3999,
        width: 165,
        height: 74,
        color: [0.067, 0.067, 0.067, 0.94],
        hexColor: '#111111',
        summary:
          'Queries the worker asynchronously for a node’s CSS-pixel projection, anchoring high-contrast DOM cards directly over 3D WebGPU geometry.',
        metrics: [
          { label: 'Round-Trip', value: '< 1.2 ms' },
          { label: 'Space', value: 'CSS Pixels' },
          { label: 'Dismissal', value: 'Esc / Button' },
        ],
        codeSnippet: `const pt = await canvas.projectToScreen(nodeId);
if (pt.visible) anchorOverlay(pt.x, pt.y);`,
        linkLabel: 'View Archive Tunnel',
        linkHref: '#chamber-archive',
      },
      {
        id: 'sub-a11y-mirror',
        layerId: 'layer-ui',
        title: 'Semantic A11y & Reduced Motion',
        shortLabel: 'A11Y & MOTION',
        kicker: 'CHAMBER 05 // LAYER 01 // WCAG 2.1 AA',
        x: 145,
        y: 48,
        z: -3999,
        width: 165,
        height: 74,
        color: [0.067, 0.067, 0.067, 0.94],
        hexColor: '#111111',
        summary:
          'Maintains a focusable sr-only semantic HTML mirror of every chamber and honors prefers-reduced-motion by snapping camera state and cross-fading panels.',
        metrics: [
          { label: 'Shortcuts', value: '1-8 / W / S / Esc' },
          { label: 'Reduced Motion', value: 'Instant Snap' },
          { label: 'Fallback', value: 'Static HTML' },
        ],
        codeSnippet: `const reducedMotion = window.matchMedia(
  '(prefers-reduced-motion: reduce)'
).matches;`,
        linkLabel: 'Jump to Terminal',
        linkHref: '#chamber-terminal',
      },
    ],
  },
  {
    id: 'layer-worker',
    name: '02 // LOGIC & WORKER',
    z: -4400,
    width: 470,
    height: 264,
    fillColor: [0.0, 0.267, 0.8, 0.06],
    hexColor: '#0044CC',
    description:
      'Dedicated module Web Worker driving OffscreenCanvas presentation, frame pacing, and floating-origin camera integration.',
    subsystems: [
      {
        id: 'sub-worker-pump',
        layerId: 'layer-worker',
        title: 'OffscreenCanvas Render Pump',
        shortLabel: 'RENDER PUMP',
        kicker: 'CHAMBER 05 // LAYER 02 // worker.ts',
        x: -135,
        y: -56,
        z: -4399,
        width: 165,
        height: 74,
        color: [0.0, 0.267, 0.8, 0.94],
        hexColor: '#0044CC',
        summary:
          'Runs WebGPU command encoding and presentation off the main thread, keeping DOM telemetry and overlays responsive even under heavy scene mutation.',
        metrics: [
          { label: 'Worker Format', value: 'ES Module' },
          { label: 'Telemetry Rate', value: '15 Hz Stats' },
          { label: 'Surface', value: 'OffscreenCanvas' },
        ],
        codeSnippet: `const offscreen = canvas.transferControlToOffscreen();
worker.postMessage({ type: 'init', canvas: offscreen }, [offscreen]);`,
        linkLabel: 'Inspect Core Strata',
        linkHref: '#chamber-strata',
      },
      {
        id: 'sub-floating-origin',
        layerId: 'layer-worker',
        title: 'Floating-Origin f64 Camera',
        shortLabel: 'F64 ORIGIN',
        kicker: 'CHAMBER 05 // LAYER 02 // camera.rs',
        x: 0,
        y: 48,
        z: -4399,
        width: 165,
        height: 74,
        color: [0.0, 0.267, 0.8, 0.94],
        hexColor: '#0044CC',
        summary:
          'Tracks authoritative camera and node Z coordinates in f64, re-centering origin_shift whenever |z - origin_shift| exceeds 50,000 units.',
        metrics: [
          { label: 'CPU Precision', value: 'IEEE f64' },
          { label: 'Shift Threshold', value: '50,000 u' },
          { label: 'Damping', value: 'Critical Spring' },
        ],
        codeSnippet: `if (self.z - self.origin_shift).abs() > 50_000.0 {
  self.origin_shift = self.z;
}`,
        linkLabel: 'Return to Monolith',
        linkHref: '#chamber-monolith',
      },
      {
        id: 'sub-transfer-bus',
        layerId: 'layer-worker',
        title: 'Zero-SAB Transferable Bus',
        shortLabel: 'ZERO-SAB BUS',
        kicker: 'CHAMBER 05 // LAYER 02 // protocol.ts',
        x: 135,
        y: -56,
        z: -4399,
        width: 165,
        height: 74,
        color: [0.0, 0.267, 0.8, 0.94],
        hexColor: '#0044CC',
        summary:
          'Transfers ownership of command ArrayBuffers and UTF-8 text payloads directly to the worker with zero SharedArrayBuffer or cross-origin isolation requirements.',
        metrics: [
          { label: 'Opcodes', value: '16 Fixed' },
          { label: 'Text Codec', value: 'UTF-8 Transfer' },
          { label: 'Isolation', value: 'Zero Headers' },
        ],
        codeSnippet: `const textBuffer = encodeTextBuffer(config.text);
worker.postMessage({ type: 'addText', textBuffer }, [textBuffer]);`,
        linkLabel: 'Explore Archive',
        linkHref: '#chamber-archive',
      },
    ],
  },
  {
    id: 'layer-wasm',
    name: '03 // WASM & MEMORY',
    z: -4800,
    width: 470,
    height: 264,
    fillColor: [0.275, 0.271, 0.259, 0.06],
    hexColor: '#464542',
    description:
      'Rust compiled to wasm32-unknown-unknown managing scene buffers, raycast picking, and procedural vector/bitpack font generation.',
    subsystems: [
      {
        id: 'sub-scene-raycast',
        layerId: 'layer-wasm',
        title: 'Rust Scene & Raycaster',
        shortLabel: 'RAYCASTER',
        kicker: 'CHAMBER 05 // LAYER 03 // scene.rs',
        x: -125,
        y: 48,
        z: -4799,
        width: 165,
        height: 74,
        color: [0.275, 0.271, 0.259, 0.94],
        hexColor: '#464542',
        summary:
          'Performs exact analytical ray-plane intersection in origin-relative coordinates across all interactive nodes, updating GPU hover flags with sub-millisecond latency.',
        metrics: [
          { label: 'Pick Cost', value: '< 0.25 ms @ 10k' },
          { label: 'Flags', value: 'Visible / Hover' },
          { label: 'Binary Size', value: 'WASM Release' },
        ],
        codeSnippet: `let dist = ez_rel - wz_rel;
let wx = ex + (ndc_x * dist) / sx;
let wy = ey + (ndc_y * dist) / sy;`,
        linkLabel: 'Inspect 10k Archive',
        linkHref: '#chamber-archive',
      },
      {
        id: 'sub-font-synth',
        layerId: 'layer-wasm',
        title: 'Procedural Font Synthesizer',
        shortLabel: 'FONT SYNTH',
        kicker: 'CHAMBER 05 // LAYER 03 // font_data.rs',
        x: 0,
        y: -56,
        z: -4799,
        width: 165,
        height: 74,
        color: [0.275, 0.271, 0.259, 0.94],
        hexColor: '#464542',
        summary:
          'Synthesizes both anamorphic scattered stroke polylines and 5x6 bit-packed u32 glyph masks in WASM without external font files or texture atlases.',
        metrics: [
          { label: 'Atlas Memory', value: '0 Bytes' },
          { label: 'Bitpack Mask', value: '30 bits / u32' },
          { label: 'Scatter Span', value: '±220 u' },
        ],
        codeSnippet: `let dz_offset = unit * 420.0 - 220.0;
// Converges cleanly at focalZ`,
        linkLabel: 'Jump to Monolith',
        linkHref: '#chamber-monolith',
      },
      {
        id: 'sub-bytemuck-pod',
        layerId: 'layer-wasm',
        title: '16-Byte Aligned GPU PODs',
        shortLabel: 'GPU PODS',
        kicker: 'CHAMBER 05 // LAYER 03 // types.rs',
        x: 125,
        y: 48,
        z: -4799,
        width: 165,
        height: 74,
        color: [0.275, 0.271, 0.259, 0.94],
        hexColor: '#464542',
        summary:
          'Packs NodeGpu (64B), StrokeGpu (64B), and BitpackGlyphGpu (48B) with bytemuck::Pod so Rust memory casts directly into WebGPU storage buffers.',
        metrics: [
          { label: 'NodeGpu', value: '64 Bytes' },
          { label: 'StrokeGpu', value: '64 Bytes' },
          { label: 'FxUniform', value: '48 Bytes' },
        ],
        codeSnippet: `#[repr(C)]
#[derive(Copy, Clone, Pod, Zeroable)]
pub struct NodeGpu { ... }`,
        linkLabel: 'View Terminal',
        linkHref: '#chamber-terminal',
      },
    ],
  },
  {
    id: 'layer-gpu',
    name: '04 // GPU SHADERS',
    z: -5200,
    width: 470,
    height: 264,
    fillColor: [1.0, 0.231, 0.0, 0.06],
    hexColor: '#FF3B00',
    description:
      'WGSL compute culling, Reverse-Z depth, hardware stencil portals, and instanced fragment pipelines running under wgpu 30 WebGPU backend.',
    subsystems: [
      {
        id: 'sub-wgsl-cull',
        layerId: 'layer-gpu',
        title: 'Compute Frustum Culler',
        shortLabel: 'WGSL CULLER',
        kicker: 'CHAMBER 05 // LAYER 04 // cull.wgsl',
        x: -115,
        y: -56,
        z: -5199,
        width: 165,
        height: 74,
        color: [0.85, 0.21, 0.0, 0.94],
        hexColor: '#FF3B00',
        summary:
          'Evaluates every node’s bounding sphere against camera frustum planes in a 64-thread compute workgroup and emits visible indices via atomicAdd.',
        metrics: [
          { label: 'Workgroup', value: '64 Threads' },
          { label: 'Draw Mode', value: 'DrawIndirect' },
          { label: 'Cull Rate', value: '> 75% @ Z=0' },
        ],
        codeSnippet: `let slot = atomicAdd(&draw_args.instance_count, 1u);
visible_indices[slot] = idx;`,
        linkLabel: 'Test in Archive',
        linkHref: '#chamber-archive',
      },
      {
        id: 'sub-wgsl-node',
        layerId: 'layer-gpu',
        title: 'SDF Quad & Stencil Portal',
        shortLabel: 'STENCIL PORTAL',
        kicker: 'CHAMBER 05 // LAYER 04 // portal.wgsl',
        x: 0,
        y: 48,
        z: -5199,
        width: 165,
        height: 74,
        color: [0.85, 0.21, 0.0, 0.94],
        hexColor: '#FF3B00',
        summary:
          'Renders resolution-independent rounded rectangles with fwidth() anti-aliasing, Bayer 8x8 dither dissolve, and hardware Stencil-Buffer Portals peering into inverted HDR schematics.',
        metrics: [
          { label: 'AA Method', value: 'fwidth SDF' },
          { label: 'Stencil', value: 'Depth24PlusS8' },
          { label: 'Dissolve', value: 'Bayer 8x8 IGN' },
        ],
        codeSnippet: `let d = sd_rounded_box(in.local_pos, in.half_size, r);
if (depth_vis < bayer_dither(in.position.xy)) { discard; }`,
        linkLabel: 'Inspect Strata',
        linkHref: '#chamber-strata',
      },
      {
        id: 'sub-wgsl-text',
        layerId: 'layer-gpu',
        title: 'Anamorphic & XOR Shaders',
        shortLabel: 'XOR SHADERS',
        kicker: 'CHAMBER 05 // LAYER 04 // text_bitpack.wgsl',
        x: 115,
        y: -56,
        z: -5199,
        width: 165,
        height: 74,
        color: [0.85, 0.21, 0.0, 0.94],
        hexColor: '#FF3B00',
        summary:
          'Projects anamorphic strokes along view rays converging at focalZ while bitpack glyphs scramble via quantized Murmur-style XOR hashes beyond decrypt_threshold.',
        metrics: [
          { label: 'Font Bitmask', value: '5x6 Matrix' },
          { label: 'Decrypt Span', value: '210..1190 u' },
          { label: 'Stroke AA', value: 'fwidth() Exact' },
        ],
        codeSnippet: `let scale0 = (focal_dist0 - dz) / focal_dist0;
p0 = vec3(cam_xy + (p0.xy - cam_xy) * scale0, p0.z + dz);`,
        linkLabel: 'Inspect Monolith',
        linkHref: '#chamber-monolith',
      },
    ],
  },
];

export const ARCHIVE_COUNT = 10_080;

const ARCHIVE_CATEGORIES = [
  'WGSL-COMPUTE',
  'WASM-CORE',
  'ORIGIN-F64',
  'ANAMORPHIC',
  'BITPACK-U32',
  'SDF-INST',
] as const;

const ARCHIVE_TITLES = [
  'Indirect Draw Batch Compaction',
  'Floating-Origin Re-Center Pulse',
  'Anamorphic Stroke Focal Convergence',
  'Bitpack 5x6 XOR Glyph Scrambler',
  'Frustum Sphere Reject Kernel',
  'Transferable Float32 Command Slice',
  'SDF Rounded Border AA Pass',
  'Analytical Ray-Quad Intersection',
  'Critically Damped Spring Step',
  'OffscreenCanvas Swapchain Sync',
  'Deterministic Hash Seed Matrix',
  'High-DPI Viewport Projection',
] as const;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export function getArchiveEntry(index: number): ArchiveEntry {
  const clamped = Math.max(0, Math.min(ARCHIVE_COUNT - 1, Math.floor(index)));
  const t = clamped / (ARCHIVE_COUNT - 1);
  const z = -6000 - t * 1800;
  const theta = clamped * GOLDEN_ANGLE;
  const radius = 152 + 48 * Math.sin(t * Math.PI * 8 + (clamped % 11) * 0.27);
  const x = Math.cos(theta) * radius;
  const y = Math.sin(theta) * radius * 0.72;

  const catIdx = clamped % ARCHIVE_CATEGORIES.length;
  const titleIdx = (clamped * 7 + catIdx) % ARCHIVE_TITLES.length;
  const category = ARCHIVE_CATEGORIES[catIdx]!;
  const title = ARCHIVE_TITLES[titleIdx]!;
  const code = `ARC-${String(clamped + 1).padStart(5, '0')}`;

  // Architectural Paper & Ink plates: obsidian/graphite index plates with periodic International Orange & Technical Cobalt milestones
  let color: RGBA;
  if (clamped % 48 === 0) {
    color = [1.0, 0.231, 0.0, 0.96];
  } else if (clamped % 120 === 24) {
    color = [0.0, 0.267, 0.8, 0.92];
  } else {
    color = [0.067 + 0.21 * t, 0.067 + 0.205 * t, 0.067 + 0.195 * t, 0.92];
  }

  const latencyUs = (85 + ((clamped * 37) % 340)).toFixed(0);
  const throughput = (12.4 + ((clamped * 19) % 48) * 0.5).toFixed(1);

  return {
    index: clamped,
    code,
    category,
    title: `${title} #${clamped + 1}`,
    x: Number(x.toFixed(1)),
    y: Number(y.toFixed(1)),
    z: Number(z.toFixed(1)),
    color,
    metricLabel: `${category} COST`,
    metricValue: `${latencyUs} us · ${throughput} M/s`,
    summary: `Fibonacci helix micro-node ${code} at Z = ${z.toFixed(1)}. Categorized under ${category}; evaluated on GPU compute culling pass and pickable via CPU f64 raycast.`,
    codeSnippet: `// ${code} (${category})
const theta = ${clamped} * GOLDEN_ANGLE;
const pos = [${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}];`,
  };
}

export const ARCHIVE_HIGHLIGHTS: readonly ArchiveEntry[] = [
  getArchiveEntry(0),
  getArchiveEntry(2519),
  getArchiveEntry(5039),
  getArchiveEntry(7559),
  getArchiveEntry(10079),
];

export const TERMINAL_ACTIONS: readonly TerminalActionSpec[] = [
  {
    id: 'github',
    label: 'GITHUB',
    sublabel: 'SOURCE REPOSITORY',
    x: -105,
    y: 32,
    z: -8800,
    width: 175,
    height: 58,
    color: [0.067, 0.067, 0.067, 0.95],
    hexColor: '#111111',
    href: 'https://github.com/z-canvas/z-canvas-monorepo',
    summary:
      'Inspect the complete Rust/WASM engine, WGSL compute/render shaders, TypeScript SDK, and Depth-First Exhibit portfolio source.',
    codeSnippet: `git clone https://github.com/z-canvas/z-canvas-monorepo.git
npm install && npm run build`,
  },
  {
    id: 'email',
    label: 'EMAIL',
    sublabel: 'DIRECT DISPATCH',
    x: 105,
    y: 32,
    z: -8800,
    width: 175,
    height: 58,
    color: [0.0, 0.267, 0.8, 0.95],
    hexColor: '#0044CC',
    href: 'mailto:architect@z-canvas.dev?subject=Depth-First%20Exhibit%20Inquiry',
    summary:
      'Open direct engineering correspondence regarding WebGPU rendering systems, Rust/WASM architecture, or spatial interfaces.',
    codeSnippet: `uplink --to architect@z-canvas.dev --protocol mailto`,
  },
  {
    id: 'resume',
    label: 'RESUME',
    sublabel: 'SYSTEMS DOSSIER',
    x: -105,
    y: -48,
    z: -8800,
    width: 175,
    height: 58,
    color: [0.275, 0.271, 0.259, 0.95],
    hexColor: '#464542',
    summary:
      'Principal Spatial & Graphics Systems Engineer — 10+ years shipping real-time WebGPU/WASM engines, compute-culled visualizers, and zero-overhead TypeScript SDKs.',
    codeSnippet: `ROLE: Principal Graphics & Systems Architect
CORE: Rust · WASM · WGSL · WebGPU · TypeScript
PERF: 10,080+ interactive nodes @ 60 FPS`,
  },
  {
    id: 'warp',
    label: 'WARP TO SURFACE [Z: 0]',
    sublabel: 'RETURN TO MONOLITH',
    x: 105,
    y: -48,
    z: -8800,
    width: 175,
    height: 58,
    color: [0.92, 0.21, 0.0, 0.96],
    hexColor: '#FF3B00',
    summary:
      'Engages a 1400ms cubic-eased flight back to Z = 0, passing upward through the Archive Tunnel, Exploded Blueprint, and Chronological Strata.',
    codeSnippet: `canvas.flyTo({ x: 0, y: 0, z: 0 }, { duration: 1400 });`,
  },
];

/** Exact per-glyph advances matching `packages/core/src/font_data.rs` `vector_glyph`. */
const ANAMORPHIC_GLYPH_ADVANCE: Readonly<Record<string, number>> = {
  ' ': 0.50, '\t': 0.50, '\n': 0.50, '\r': 0.50,
  A: 0.86, B: 0.84, C: 0.84, D: 0.86, E: 0.82, F: 0.78, G: 0.86, H: 0.86, I: 0.62,
  J: 0.80, K: 0.84, L: 0.78, M: 0.96, N: 0.86, O: 0.88, P: 0.84, Q: 0.88, R: 0.84,
  S: 0.84, T: 0.82, U: 0.86, V: 0.84, W: 0.96, X: 0.84, Y: 0.82, Z: 0.84,
  a: 0.74, b: 0.74, c: 0.72, d: 0.74, e: 0.74, f: 0.62, g: 0.74, h: 0.74, i: 0.48,
  j: 0.56, k: 0.70, l: 0.48, m: 0.90, n: 0.74, o: 0.74, p: 0.74, q: 0.74, r: 0.66,
  s: 0.70, t: 0.60, u: 0.74, v: 0.72, w: 0.88, x: 0.72, y: 0.74, z: 0.72,
  '0': 0.84, '1': 0.76, '2': 0.84, '3': 0.84, '4': 0.84, '5': 0.84, '6': 0.84, '7': 0.82, '8': 0.84, '9': 0.84,
  '.': 0.46, ',': 0.46, ':': 0.48, ';': 0.48, '-': 0.66, _: 0.72, '/': 0.66, '\\': 0.66,
  '[': 0.56, ']': 0.56, '(': 0.56, ')': 0.56, '!': 0.48, '?': 0.78, '+': 0.74, '@': 0.88,
  '#': 0.78, '*': 0.74, '=': 0.74, '%': 0.82, '|': 0.56,
  '&': 0.82, '{': 0.60, '}': 0.60, '<': 0.68, '>': 0.68, "'": 0.42,
};

/** Estimate horizontal span in world units for `mode: 'anamorphic-stroke'`. */
export function estimateAnamorphicWidth(
  text: string,
  fontSize: number,
  letterSpacing = 0
): number {
  const chars = Array.from(text);
  if (chars.length === 0) return 0;

  let advance = 0;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    const glyphAdv = ANAMORPHIC_GLYPH_ADVANCE[ch] ?? 0.72;
    if (i === chars.length - 1) {
      // Omit trailing letterSpacing and trim right-side inter-glyph bearing (~0.12)
      // so centered headings align by their visual stroke bounds.
      advance += Math.max(0, glyphAdv - (ch.trim() === '' ? 0 : 0.12));
    } else {
      advance += glyphAdv + letterSpacing;
    }
  }
  return advance * fontSize;
}

/** Exact horizontal span in world units for `mode: 'bitpack-u32'`. */
export function estimateBitpackWidth(
  text: string,
  fontSize: number,
  letterSpacing = 0
): number {
  if (text.length === 0) return 0;
  return ((text.length - 1) * (0.88 + letterSpacing) + 0.84) * fontSize;
}

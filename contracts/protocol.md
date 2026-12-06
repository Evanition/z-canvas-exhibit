# Z-Canvas Cross-Layer Protocol Specification (Locked)

This document defines the authoritative binary, memory-layout, coordinate-system, and IPC contracts between:
- `packages/core` (Rust + `wgpu` + WGSL compiled to `wasm32-unknown-unknown`)
- `packages/sdk` (TypeScript Main-thread wrapper + Web Worker + `OffscreenCanvas` host)
- `apps/portfolio` and `tests/`

---

## 1. Rust Dependencies & Toolchain

`packages/core/Cargo.toml` **MUST** target:
- `wgpu = { version = "30.0.2", features = ["webgpu", "web"] }`
- `wasm-bindgen = "0.2"`
- `bytemuck = { version = "1", features = ["derive"] }`

All GPU-facing Rust structs **MUST** derive `Copy, Clone, Debug, bytemuck::Pod, bytemuck::Zeroable`, carry `#[repr(C)]`, have **zero implicit padding**, and be an exact multiple of 16 bytes so Rust and WGSL `std140` / `std430` layouts match identically.

---

## 2. GPU Structs (Rust `#[repr(C)]` & Matching WGSL)

### 2.1 `CameraUniform` (128 bytes)

Bound as a uniform buffer (`@group(0) @binding(0) var<uniform> camera: CameraUniform;`).

| Byte Offset | Rust Field | Rust Type | WGSL Field | WGSL Type | Semantics |
|---:|---|---|---|---|---|
| 0 | `view_proj` | `[[f32; 4]; 4]` | `view_proj` | `mat4x4<f32>` | Column-major view-projection matrix (evaluated relative to `origin_shift`) |
| 64 | `camera_pos` | `[f32; 4]` | `camera_pos` | `vec4<f32>` | `(x, y, z_rel, origin_shift_f32)` where `z_rel = f32(camera_z_f64 - origin_shift_f64)` |
| 80 | `planes_vel_time` | `[f32; 4]` | `planes_vel_time` | `vec4<f32>` | `(near, far, scroll_vel, time)` |
| 96 | `viewport_scatter` | `[f32; 4]` | `viewport_scatter` | `vec4<f32>` | `(w, h, scatter_strength, dpr)` — logical viewport `w, h` in CSS px, global scatter strength, device pixel ratio |
| 112 | `bg_color` | `[f32; 4]` | `bg_color` | `vec4<f32>` | `(r, g, b, a)` clear/background color in `[0.0, 1.0]` |

```rust
#[repr(C)]
#[derive(Copy, Clone, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct CameraUniform {
    pub view_proj: [[f32; 4]; 4],
    pub camera_pos: [f32; 4],
    pub planes_vel_time: [f32; 4],
    pub viewport_scatter: [f32; 4],
    pub bg_color: [f32; 4],
}
const _: () = assert!(std::mem::size_of::<CameraUniform>() == 128);
```

```wgsl
struct CameraUniform {
    view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    planes_vel_time: vec4<f32>,
    viewport_scatter: vec4<f32>,
    bg_color: vec4<f32>,
};
```

---

### 2.2 `NodeGpu` (64 bytes)

Stored in a storage buffer (`array<NodeGpu>`) for instanced / indirect quad rendering.

| Byte Offset | Rust Field | Rust Type | WGSL Field | WGSL Type | Semantics & Encoding |
|---:|---|---|---|---|---|
| 0 | `pos_scale` | `[f32; 4]` | `pos_scale` | `vec4<f32>` | `(x, y, z, scale)` — `z` is `origin_shift`-relative `f32` |
| 16 | `size_rot_flags` | `[f32; 4]` | `size_rot_flags` | `vec4<f32>` | `(width, height, rot, flags_bits)` — `width`, `height` in world units; `rot` in radians; `flags_bits = f32::from_bits(flags_u32)` |
| 32 | `color` | `[f32; 4]` | `color` | `vec4<f32>` | `(r, g, b, a)` in `[0.0, 1.0]` |
| 48 | `extra` | `[f32; 4]` | `extra` | `vec4<f32>` | `(node_id_bits, chamber_id_bits, corner_radius, border_width)` — `node_id_bits = f32::from_bits(node_id_u32)`, `chamber_id_bits = f32::from_bits(chamber_id_u32)` |

#### Bitcast & Flag Encoding Rules (`NodeGpu`)
- **NEVER** float-cast integer bitfields or 32-bit IDs (`x as f32`). Always encode with `f32::from_bits(val_u32)` in Rust and decode with `bitcast<u32>(...)` in WGSL:
  - `let flags: u32 = bitcast<u32>(node.size_rot_flags.w);`
  - `let node_id: u32 = bitcast<u32>(node.extra.x);`
  - `let chamber_id: u32 = bitcast<u32>(node.extra.y);`
- `flags` bit assignments (`u32`):
  - `1 << 0` (`0x01`): `NODE_FLAG_VISIBLE`
  - `1 << 1` (`0x02`): `NODE_FLAG_INTERACTIVE`
  - `1 << 2` (`0x04`): `NODE_FLAG_HOVERED`
  - `1 << 3` (`0x08`): `NODE_FLAG_SELECTED`
  - `1 << 8` (`0x100`): `NODE_FLAG_PORTAL` (WebGPU hardware Stencil-Buffer Portal aperture)
  - Bits `9..11` (`NODE_PORTAL_ID_SHIFT = 9`, `NODE_PORTAL_ID_MASK = 0xE00`, decoded in WGSL as `(flags >> 9u) & 0x7u`): 3-bit portal stencil ID `1..6` when `NODE_FLAG_PORTAL` is set (defaults to `1` if `portal: true` and `portalId` is omitted)
  - Bits `4..7` (`NODE_KIND_SHIFT = 4`, `NODE_KIND_MASK = 0xF0`, decoded in WGSL as `(flags >> 4u) & 0xFu`):
    - `0`: `NODE_KIND_STANDARD` (`'standard'`) — default SDF rounded card
    - `1`: `NODE_KIND_CA_RULE110` (`'ca-rule110'`) — bitwise Elementary Cellular Automaton / XOR lattice
    - `2`: `NODE_KIND_SDF_PORTAL` (`'sdf-portal'`) — per-fragment 3D raymarched SDF Tesseract/Gyroid holographic portal
    - `3`: `NODE_KIND_OSCILLOSCOPE` (`'oscilloscope'`) — velocity-reactive Lissajous harmonic phase-space oscilloscope
    - `4`: `NODE_KIND_MOIRE_RETICLE` (`'moire-reticle'`) — depth-beating polar Moiré astrolabe reticle
    - `5`: `NODE_KIND_CATOPTRIC_CYLINDER` (`'catoptric-cylinder'`) — real-time raytraced 3D cylindrical mirror + exact Hunt/Rausch distorted base plane that optically reconstructs on the cylinder surface
    - `6`: `NODE_KIND_CATOPTRIC_CONE` (`'catoptric-cone'`) — real-time raytraced 3D conical mirror + exact Hunt/Nickel/Gigault inside-out base plane that optically reconstructs on the cone surface
    - `7`: `NODE_KIND_HYPER_SLICE_4D` (`'hyper-slice-4d'`) — live Z-driven 4D hyperplane cross-section slicer through rotating 4D 24-cell `{3,4,3}` & Tesseract `{4,3,3}` SDFs
    - `8`: `NODE_KIND_HOPF_MANIFOLD` (`'hopf-manifold'`) — live raymarched 4D-inverting Clifford Torus & Hopf fibration stereographically projected from $S^3 \to \mathbb{R}^3$
    - `9`: `NODE_KIND_DROSTE_CONFORMAL` (`'droste-conformal'`) — de Smit & Lenstra (2007) Escher Print Gallery complex conformal `exp(alpha * log(z))` infinite spiral
    - `10`: `NODE_KIND_LOOP_BLINN_BEZIER` (`'loop-blinn-bezier'`) — Loop & Blinn (SIGGRAPH 2005) resolution-independent implicit quadratic Bézier `u^2 - v < 0` with `dpdx`/`dpdy` AA and `scroll_velocity` elastic flex
    - `11`: `NODE_KIND_LOOKING_GLASS` (`'looking-glass'`) — Disney Research (CVPR 2025) frequency-aware dual-view Laplacian/UV-warp perceptual anamorphosis resolving at focal Z
    - `12`: `NODE_KIND_FLUID_RAYTRACE` (`'fluid-raytrace'`) — samples a lightweight GPU-only `64x64` shallow-water wave-equation compute heightfield (`32 KB` ping-pong VRAM, zero CPU per-frame loop) and performs analytic 1-bounce Fresnel reflection + Snell refraction (`IOR 1.333` water + floating reflective/refractive glass sphere + caustic basin floor), driven by `scroll_vel`, `Sonar Ping` (`pulse_params`), and `3D Drag-Orbit` (`inspect_params.xy`)

```rust
#[repr(C)]
#[derive(Copy, Clone, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct NodeGpu {
    pub pos_scale: [f32; 4],
    pub size_rot_flags: [f32; 4],
    pub color: [f32; 4],
    pub extra: [f32; 4],
}
const _: () = assert!(std::mem::size_of::<NodeGpu>() == 64);
```

```wgsl
struct NodeGpu {
    pos_scale: vec4<f32>,
    size_rot_flags: vec4<f32>,
    color: vec4<f32>,
    extra: vec4<f32>,
};
```

---

### 2.3 `StrokeGpu` (64 bytes)

Used for both 3D world lines and anamorphic stroke typography (`mode = 'anamorphic-stroke'`).

| Byte Offset | Rust Field | Rust Type | WGSL Field | WGSL Type | Semantics & Encoding |
|---:|---|---|---|---|---|
| 0 | `start_focal` | `[f32; 4]` | `start_focal` | `vec4<f32>` | `(x0, y0, z0, focal_z)` — `z0`, `focal_z` are `origin_shift`-relative `f32` |
| 16 | `end_thickness` | `[f32; 4]` | `end_thickness` | `vec4<f32>` | `(x1, y1, z1, thickness)` — `z1` is `origin_shift`-relative `f32`; `thickness` in world units |
| 32 | `color` | `[f32; 4]` | `color` | `vec4<f32>` | `(r, g, b, a)` in `[0.0, 1.0]` |
| 48 | `scatter_meta` | `[f32; 4]` | `scatter_meta` | `vec4<f32>` | `(dz_offset, is_anamorphic, velocity_stretch, group_id_bits)` |

#### Encoding Rules (`StrokeGpu`)
- `dz_offset`: `f32` Z-dispersion offset scaled in shader by distance from `focal_z` and `camera.viewport_scatter.z` (`scatter_strength`).
- `is_anamorphic`: `1.0` for anamorphic stroke typography, `0.0` for standard line segments (WGSL checks `scatter_meta.y > 0.5`).
- `velocity_stretch`: `f32` stretch multiplier modulated by `camera.planes_vel_time.z` (`scroll_vel`).
- `group_id_bits`: `f32::from_bits(group_id_u32)` — decoded via `bitcast<u32>(stroke.scatter_meta.w)` in WGSL.

```rust
#[repr(C)]
#[derive(Copy, Clone, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct StrokeGpu {
    pub start_focal: [f32; 4],
    pub end_thickness: [f32; 4],
    pub color: [f32; 4],
    pub scatter_meta: [f32; 4],
}
const _: () = assert!(std::mem::size_of::<StrokeGpu>() == 64);
```

```wgsl
struct StrokeGpu {
    start_focal: vec4<f32>,
    end_thickness: vec4<f32>,
    color: vec4<f32>,
    scatter_meta: vec4<f32>,
};
```

---

### 2.4 `BitpackGlyphGpu` (48 bytes, 16-byte aligned)

Used for bit-packed glyph rendering (`mode = 'bitpack-u32'`) with Z-proximity decryption.

| Byte Offset | Rust Field | Rust Type | WGSL Field | WGSL Type | Semantics & Encoding |
|---:|---|---|---|---|---|
| 0 | `pos_size` | `[f32; 4]` | `pos_size` | `vec4<f32>` | `(x, y, z, glyph_scale)` — `z` is `origin_shift`-relative `f32` |
| 16 | `color` | `[f32; 4]` | `color` | `vec4<f32>` | `(r, g, b, a)` in `[0.0, 1.0]` |
| 32 | `glyph_meta` | `[u32; 4]` | `glyph_meta` | `vec4<u32>` | `(char_index, decrypt_threshold_bits, hash_seed, flags)` |

#### Encoding Rules (`BitpackGlyphGpu`)
- `char_index` (`u32`): Glyph lookup index into bit-packed glyph bitmap table (0..N).
- `decrypt_threshold_bits` (`u32`): `threshold_f32.to_bits()` (normalized `[0.0, 1.0]` decryption threshold); decoded in WGSL via `bitcast<f32>(glyph.glyph_meta.y)`.
- `hash_seed` (`u32`): Deterministic scramble PRNG seed.
- `flags` (`u32`): Bitfield (`1 << 0` = visible, `1 << 1` = locked/accent).

```rust
#[repr(C)]
#[derive(Copy, Clone, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct BitpackGlyphGpu {
    pub pos_size: [f32; 4],
    pub color: [f32; 4],
    pub glyph_meta: [u32; 4],
}
const _: () = assert!(std::mem::size_of::<BitpackGlyphGpu>() == 48);
```

```wgsl
struct BitpackGlyphGpu {
    pos_size: vec4<f32>,
    color: vec4<f32>,
    glyph_meta: vec4<u32>,
};
```

---

### 2.5 `DrawIndirectArgs` (16 bytes)

Matches WebGPU `drawIndirect` buffer layout for GPU-driven culling / indirect dispatch.

| Byte Offset | Rust Field | Rust Type | WGSL Field | WGSL Type |
|---:|---|---|---|---|
| 0 | `vertex_count` | `u32` | `vertex_count` | `u32` |
| 4 | `instance_count` | `u32` | `instance_count` | `u32` |
| 8 | `first_vertex` | `u32` | `first_vertex` | `u32` |
| 12 | `first_instance` | `u32` | `first_instance` | `u32` |

```rust
#[repr(C)]
#[derive(Copy, Clone, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct DrawIndirectArgs {
    pub vertex_count: u32,
    pub instance_count: u32,
    pub first_vertex: u32,
    pub first_instance: u32,
}
const _: () = assert!(std::mem::size_of::<DrawIndirectArgs>() == 16);
```

```wgsl
struct DrawIndirectArgs {
    vertex_count: u32,
    instance_count: u32,
    first_vertex: u32,
    first_instance: u32,
};
```

---

### 2.6 `FxUniform` (80 bytes)

Optional post/field FX, Precision Optical Instrument, 3D Volumetric Inspection, and Per-Project Stencil Z-Room uniform buffer for Z-space LiDAR shockwave pulses, vortex curl particles, chromatic aberration, Z-warp, metric mode, optical reticle/theme state, 3D drag-orbit / Z-layer focus isolation, and stencil portal room transitions.

| Byte Offset | Rust Field | Rust Type | WGSL Field | WGSL Type | Semantics |
|---:|---|---|---|---|---|
| 0 | `pulse_params` | `[f32; 4]` | `pulse_params` | `vec4<f32>` | `(pulse_origin_z_rel, pulse_radius, pulse_intensity, warp_strength)` |
| 16 | `fx_flags` | `[f32; 4]` | `fx_flags` | `vec4<f32>` | `(vortex_enabled, chromatic_strength, particle_count_f32, metric_mode)` — `metric_mode`: `0.0` = `'euclidean'`, `1.0` = `'hyperbolic'` ($H^3$), `2.0` = `'nil'` ($\mathrm{Nil}$) (Coulon, Matsumoto, Segerman & Trettel 2022) |
| 32 | `instrument_params` | `[f32; 4]` | `instrument_params` | `vec4<f32>` | `(theme_invert, detent_lock, hover_active, fov_rad)` — `theme_invert`: `0.0` = Warm Architectural Paper & Obsidian Ink (`#F2EFE9` / `#111111` / `#FF3B00`), `1.0` = Inverted HDR Dark Phosphor (`#07090D`); `detent_lock`: `[0.0, 1.0]` magnetic focal-plane lock strength; `hover_active`: `0.0` or `1.0` on interactive hover; `fov_rad`: dynamic vertical FOV in radians |
| 48 | `inspect_params` | `[f32; 4]` | `inspect_params` | `vec4<f32>` | `(orbit_yaw, orbit_pitch, focus_z_rel, focus_isolation_strength)` — `orbit_yaw`, `orbit_pitch`: radians for interactive 3D drag-orbit rotation of raymarched/raytraced objects and stencil portals; `focus_z_rel`: `(focus_z_f64 - origin_shift_f64) as f32` active Z-slice plane; `focus_isolation_strength`: `[0.0, 1.0]` strength to dim/desaturate sibling Z-layers outside `focus_z_rel` |
| 64 | `portal_params` | `[f32; 4]` | `portal_params` | `vec4<f32>` | `(active_portal_room, portal_room_fade, _pad0, _pad1)` — `active_portal_room`: `0.0` (outside) or `1.0..6.0` (inside project Z-room, lifting stencil clipping); `portal_room_fade`: `[0.0, 1.0]` room transition fade |

```rust
#[repr(C)]
#[derive(Copy, Clone, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct FxUniform {
    pub pulse_params: [f32; 4],
    pub fx_flags: [f32; 4],
    pub instrument_params: [f32; 4],
    pub inspect_params: [f32; 4],
    pub portal_params: [f32; 4],
}
const _: () = assert!(std::mem::size_of::<FxUniform>() == 80);
```

```wgsl
struct FxUniform {
    pulse_params: vec4<f32>,
    fx_flags: vec4<f32>,
    instrument_params: vec4<f32>,
    inspect_params: vec4<f32>,
    portal_params: vec4<f32>,
};
```

---

## 3. Floating-Origin Rule (`f64` CPU -> `f32` GPU)

To guarantee zero `f32` depth-jitter across infinite Z traversal (`|z| > 10^6`):

1. **Authoritative CPU State (`f64`)**:
   - The engine stores `camera_z: f64`, `origin_shift: f64`, and all entity world Z coordinates (`node.z`, `stroke.z0`, `stroke.z1`, `stroke.focal_z`, `glyph.z`) as `f64`.
2. **Shift Trigger Threshold (`50_000.0`)**:
   - Before uploading frame uniforms / buffers, check:
     ```rust
     if (camera_z - origin_shift).abs() > 50_000.0 {
         origin_shift = camera_z;
         mark_gpu_buffers_dirty();
     }
     ```
3. **Origin-Relative GPU Upload (`f32`)**:
   - `camera_pos[2] = (camera_z - origin_shift) as f32` (always within `[-50_000.0, 50_000.0]`).
   - `camera_pos[3] = origin_shift as f32`.
   - Every GPU-bound Z coordinate (`NodeGpu.pos_scale[2]`, `StrokeGpu.start_focal[2]`, `StrokeGpu.start_focal[3]`, `StrokeGpu.end_thickness[2]`, `BitpackGlyphGpu.pos_size[2]`) is uploaded as `(world_z_f64 - origin_shift) as f32`.
   - Whenever `origin_shift` updates, active GPU instance buffers are rebuilt/re-uploaded with coordinates relative to the new `origin_shift`.

---

## 4. Main <-> Worker IPC Protocol

**Strict Constraint:** Zero `SharedArrayBuffer`, zero COOP/COEP headers required. All binary payloads use Transferable `ArrayBuffer` ownership transfer (`postMessage(payload, [transferables])`).

### 4.1 Main -> Worker Control Messages (Structured)

| `type` | Payload | Transferables |
|---|---|---|
| `'init'` | `{ type: 'init', canvas: OffscreenCanvas, nearPlane: number, farPlane: number, background: [number, number, number, number], width: number, height: number, dpr: number, reducedMotion: boolean }` | `[canvas]` |
| `'addText'` | `{ type: 'addText', id: number, x: number, y: number, z: number, mode: 0 \| 1, fontSize: number, color: [number, number, number, number], focalZ: number, letterSpacing: number, chamberId: number, textBuffer: ArrayBuffer }` | `[textBuffer]` |
| `'projectToScreen'` | `{ type: 'projectToScreen', requestId: number, nodeId: number }` | `[]` |

- `addText.mode`: `0` = `'anamorphic-stroke'`, `1` = `'bitpack-u32'`.
- `addText.textBuffer`: UTF-8 bytes encoded via `TextEncoder.encode(text).buffer` (transferred zero-copy).

### 4.2 Main -> Worker Transferable `Float32Array` Command Opcodes

Hot-path inputs and scene mutations are packed into a `Float32Array` backed by an `ArrayBuffer` transferred directly (`worker.postMessage(buf, [buf])`).
Worker detects `event.data instanceof ArrayBuffer`, wraps `new Float32Array(event.data)`, and passes it to WASM.

For integer/ID slots marked `u32_bits`, JavaScript writes via a shared `Uint32Array` view on the same `ArrayBuffer` (`u32[slot] = value`), and Rust reads via `slot.to_bits()`.

| Opcode | Constant | Float32 Slots (`[0..N]`) |
|---:|---|---|
| `1` | `OP_RESIZE` | `[1, width, height, dpr]` |
| `2` | `OP_WHEEL` | `[2, deltaX, deltaY, deltaZ, ctrlOrMeta, clientX, clientY]` |
| `3` | `OP_POINTER_MOVE` | `[3, x, y, buttons]` |
| `4` | `OP_POINTER_DOWN` | `[4, x, y, button, buttons]` |
| `5` | `OP_POINTER_UP` | `[5, x, y, button, buttons]` |
| `6` | `OP_KEY_STEP` | `[6, dx, dy, dz, modifiers]` |
| `7` | `OP_ADD_NODE` | `[7, id(u32_bits), x, y, z, width, height, rot, r, g, b, a, cornerRadius, borderWidth, chamberId(u32_bits), flags(u32_bits)]` (16 floats / 64B) |
| `8` | `OP_ADD_LINE` | `[8, id(u32_bits), x0, y0, z0, x1, y1, z1, thickness, r, g, b, a, focalZ, scatterDz, groupId(u32_bits)]` (16 floats / 64B) |
| `9` | `OP_SET_SCATTER` | `[9, strength]` |
| `10` | `OP_FLY_TO` | `[10, x, y, z, durationMs]` |
| `11` | `OP_SET_REDUCED_MOTION` | `[11, enabled]` (`1.0` = reduced motion, `0.0` = normal) |
| `12` | `OP_DESTROY` | `[12]` |
| `13` | `OP_TRIGGER_PULSE` | `[13, useCustomZ, customZ]` (`useCustomZ` is `0` or `1`; triggers an expanding Z-space LiDAR/sonar shockwave ring from `camera_z` or `customZ`) |
| `14` | `OP_SET_FX` | `[14, vortexEnabled, chromaticStrength, warpStrength, metricMode]` (`-1` = unchanged; `vortexEnabled`: `-1 \| 0 \| 1`, `chromaticStrength`: `-1 \| 0..2`, `warpStrength`: `-1 \| 0..2`, `metricMode`: `-1 \| 0 \| 1 \| 2`; backward-compatible: if packet length `< 5` or slot 4 `< 0`, keep `metricMode` unchanged) |
| `15` | `OP_ADD_PROCEDURAL` | `[15, id(u32_bits), kind(u32_bits: 0=lorenz, 1=thomas, 2=hilbert, 3=cylindrical-anamorph, 4=conical-anamorph, 5=spherical-anamorph, 6=polytope-24cell, 7=hopf-fibration, 8=clifford-torus, 9=hat-monotile), x, y, z, scale, detail, thickness, r, g, b, a, focalZ, scatterDz, groupId(u32_bits)]` (16 floats / 64B) |
| `16` | `OP_SET_THEME` | `[16, inverted, bgR, bgG, bgB, bgA]` (`inverted`: `0.0` = `'paper'` / `1.0` = `'phosphor'`; 6 floats / 24B) |
| `17` | `OP_SET_ORBIT` | `[17, yaw, pitch, focusZ, isolationStrength]` (5 floats / 20B; pass `NaN` or omit/negative `isolationStrength` to leave unchanged; `isolationStrength = 0.0` disables Z-layer focus isolation) |
| `18` | `OP_SET_PORTAL_ROOM` | `[18, roomId, roomFade]` (`roomId`: `0..6` where `0` exits room and `1..6` enters Stencil Z-Room; `roomFade`: `0..1`; 3 floats / 12B) |
| `19` | `OP_CLEAR_GROUP` | `[19, groupId(u32_bits)]` (2 floats / 8B — removes all ephemeral nodes, strokes, and glyphs matching `chamberId/groupId == groupId` for clean 3D dossier / specimen / console teardown) |

### 4.3 Worker -> Main Typed Messages

| `type` | Payload | Notes |
|---|---|---|
| `'ready'` | `{ type: 'ready', backend: 'webgpu', adapterName?: string }` | Posted once WebGPU device/surface initialization succeeds |
| `'stats'` | `{ type: 'stats', fps: number, frameTimeMs: number, cameraZ: number, originShift: number, nodeCount: number, visibleNodes: number, strokeCount: number, glyphCount: number, culledCount: number, drawCalls: number }` | Periodic frame telemetry for `on('stats', cb)`. `visibleNodes` = nodes passing GPU culling this frame; `culledCount = nodeCount - visibleNodes` |
| `'node:click'` | `{ type: 'node:click', nodeId: number, x: number, y: number, z: number, screenX: number, screenY: number }` | Emitted on interactive node click hit-test |
| `'node:hover'` | `{ type: 'node:hover', nodeId: number \| null, x: number, y: number, z: number, screenX: number, screenY: number }` | Emitted when hovered interactive node changes (`null` on hover leave) |
| `'projectResult'` | `{ type: 'projectResult', requestId: number, nodeId: number, x: number, y: number, scale: number, visible: boolean }` | Resolves `projectToScreen(nodeId)` Promise |
| `'error'` | `{ type: 'error', code: string, message: string, fatal: boolean }` | Initialization or runtime error (`code` e.g. `'WEBGPU_UNSUPPORTED'`) |

---

## 5. Rust Core <-> Renderer Module Boundary

To keep `packages/core/src/lib.rs` + `packages/core/src/types.rs` cleanly decoupled from `packages/core/src/renderer/mod.rs`, the crate **MUST** expose the following exact Rust symbols:

### 5.1 `crate::types`

- GPU structs (defined in §2): `CameraUniform`, `NodeGpu`, `StrokeGpu`, `BitpackGlyphGpu`, `DrawIndirectArgs`, `FxUniform`
- Node flag & shader kind constants:
  ```rust
  pub const NODE_FLAG_VISIBLE: u32 = 1 << 0;
  pub const NODE_FLAG_INTERACTIVE: u32 = 1 << 1;
  pub const NODE_FLAG_HOVERED: u32 = 1 << 2;
  pub const NODE_FLAG_SELECTED: u32 = 1 << 3;
  pub const NODE_FLAG_PORTAL: u32 = 1 << 8;
  pub const NODE_PORTAL_ID_SHIFT: u32 = 9;
  pub const NODE_PORTAL_ID_MASK: u32 = 0xE00;

  pub const NODE_KIND_SHIFT: u32 = 4;
  pub const NODE_KIND_MASK: u32 = 0xF0;
  pub const NODE_KIND_STANDARD: u32 = 0;
  pub const NODE_KIND_CA_RULE110: u32 = 1;
  pub const NODE_KIND_SDF_PORTAL: u32 = 2;
  pub const NODE_KIND_OSCILLOSCOPE: u32 = 3;
  pub const NODE_KIND_MOIRE_RETICLE: u32 = 4;
  pub const NODE_KIND_CATOPTRIC_CYLINDER: u32 = 5;
  pub const NODE_KIND_CATOPTRIC_CONE: u32 = 6;
  pub const NODE_KIND_HYPER_SLICE_4D: u32 = 7;
  pub const NODE_KIND_HOPF_MANIFOLD: u32 = 8;
  pub const NODE_KIND_DROSTE_CONFORMAL: u32 = 9;
  pub const NODE_KIND_LOOP_BLINN_BEZIER: u32 = 10;
  pub const NODE_KIND_LOOKING_GLASS: u32 = 11;
  pub const NODE_KIND_FLUID_RAYTRACE: u32 = 12;

  pub const METRIC_EUCLIDEAN: u32 = 0;
  pub const METRIC_HYPERBOLIC: u32 = 1;
  pub const METRIC_NIL: u32 = 2;
  ```
- Frame telemetry struct:
  ```rust
  #[derive(Copy, Clone, Debug, Default, PartialEq, Eq)]
  pub struct RenderFrameStats {
      pub visible_nodes: u32,
      pub draw_calls: u32,
  }
  ```

### 5.2 `crate::renderer::Renderer`

```rust
impl Renderer {
    pub async fn new(
        canvas: web_sys::OffscreenCanvas,
        width: u32,
        height: u32,
        bg_color: [f32; 4],
    ) -> Result<Self, String>;

    pub fn resize(&mut self, width: u32, height: u32);
    pub fn upload_nodes(&mut self, nodes: &[NodeGpu]);
    pub fn upload_strokes(&mut self, strokes: &[StrokeGpu]);
    pub fn upload_glyphs(&mut self, glyphs: &[BitpackGlyphGpu]);
    pub fn update_camera(&mut self, uniform: &CameraUniform);
    pub fn update_fx(&mut self, fx: &FxUniform);
    pub fn render(&mut self) -> RenderFrameStats;
    pub fn adapter_name(&self) -> String;
}
```

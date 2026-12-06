//! Locked GPU-facing structs, flags, and command opcodes matching `contracts/protocol.md`.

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

pub const GLYPH_FLAG_VISIBLE: u32 = 1 << 0;
pub const GLYPH_FLAG_ACCENT: u32 = 1 << 1;

// Main -> Worker Transferable Float32Array opcodes (`contracts/protocol.md` §4.2)
pub const OP_RESIZE: u32 = 1;
pub const OP_WHEEL: u32 = 2;
pub const OP_POINTER_MOVE: u32 = 3;
pub const OP_POINTER_DOWN: u32 = 4;
pub const OP_POINTER_UP: u32 = 5;
pub const OP_KEY_STEP: u32 = 6;
pub const OP_ADD_NODE: u32 = 7;
pub const OP_ADD_LINE: u32 = 8;
pub const OP_SET_SCATTER: u32 = 9;
pub const OP_FLY_TO: u32 = 10;
pub const OP_SET_REDUCED_MOTION: u32 = 11;
pub const OP_DESTROY: u32 = 12;
pub const OP_TRIGGER_PULSE: u32 = 13;
pub const OP_SET_FX: u32 = 14;
pub const OP_ADD_PROCEDURAL: u32 = 15;
pub const OP_SET_THEME: u32 = 16;
pub const OP_SET_ORBIT: u32 = 17;
pub const OP_SET_PORTAL_ROOM: u32 = 18;
pub const OP_CLEAR_GROUP: u32 = 19;

/// Camera uniform buffer matching `CameraUniform` in WGSL (128 bytes).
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
const _: () = assert!(std::mem::size_of::<CameraUniform>() % 16 == 0);

/// GPU node instance matching `NodeGpu` in WGSL (64 bytes).
#[repr(C)]
#[derive(Copy, Clone, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct NodeGpu {
    pub pos_scale: [f32; 4],
    pub size_rot_flags: [f32; 4],
    pub color: [f32; 4],
    pub extra: [f32; 4],
}
const _: () = assert!(std::mem::size_of::<NodeGpu>() == 64);
const _: () = assert!(std::mem::size_of::<NodeGpu>() % 16 == 0);

/// GPU line / anamorphic stroke instance matching `StrokeGpu` in WGSL (64 bytes).
#[repr(C)]
#[derive(Copy, Clone, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct StrokeGpu {
    pub start_focal: [f32; 4],
    pub end_thickness: [f32; 4],
    pub color: [f32; 4],
    pub scatter_meta: [f32; 4],
}
const _: () = assert!(std::mem::size_of::<StrokeGpu>() == 64);
const _: () = assert!(std::mem::size_of::<StrokeGpu>() % 16 == 0);

/// GPU bit-packed 5x6 glyph instance matching `BitpackGlyphGpu` in WGSL (48 bytes).
#[repr(C)]
#[derive(Copy, Clone, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct BitpackGlyphGpu {
    pub pos_size: [f32; 4],
    pub color: [f32; 4],
    pub glyph_meta: [u32; 4],
}
const _: () = assert!(std::mem::size_of::<BitpackGlyphGpu>() == 48);
const _: () = assert!(std::mem::size_of::<BitpackGlyphGpu>() % 16 == 0);

/// WebGPU `drawIndirect` arguments matching `DrawIndirectArgs` in WGSL (16 bytes).
#[repr(C)]
#[derive(Copy, Clone, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct DrawIndirectArgs {
    pub vertex_count: u32,
    pub instance_count: u32,
    pub first_vertex: u32,
    pub first_instance: u32,
}
const _: () = assert!(std::mem::size_of::<DrawIndirectArgs>() == 16);
const _: () = assert!(std::mem::size_of::<DrawIndirectArgs>() % 16 == 0);

/// Optional post/field FX uniform buffer matching `FxUniform` in WGSL (80 bytes).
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
const _: () = assert!(std::mem::size_of::<FxUniform>() % 16 == 0);

impl Default for FxUniform {
    fn default() -> Self {
        Self {
            pulse_params: [0.0; 4],
            fx_flags: [0.0, 0.75, 0.18, 0.0],
            instrument_params: [0.0, 1.0, 0.0, 46.0_f32.to_radians()],
            inspect_params: [0.0; 4],
            portal_params: [0.0; 4],
        }
    }
}

/// Per-frame telemetry returned by `crate::renderer::Renderer::render()`.
#[derive(Copy, Clone, Debug, Default, PartialEq, Eq)]
pub struct RenderFrameStats {
    pub visible_nodes: u32,
    pub draw_calls: u32,
}

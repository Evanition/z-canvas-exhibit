struct CameraUniform {
    view_proj: mat4x4<f32>,
    camera_pos: vec4<f32>,
    planes_vel_time: vec4<f32>,
    viewport_scatter: vec4<f32>,
    bg_color: vec4<f32>,
};

struct FxUniform {
    pulse_params: vec4<f32>,
    fx_flags: vec4<f32>,
    instrument_params: vec4<f32>,
    inspect_params: vec4<f32>,
    portal_params: vec4<f32>,
};

struct NodeGpu {
    pos_scale: vec4<f32>,
    size_rot_flags: vec4<f32>,
    color: vec4<f32>,
    extra: vec4<f32>,
};

struct DrawIndirectArgs {
    vertex_count: u32,
    instance_count: atomic<u32>,
    first_vertex: u32,
    first_instance: u32,
};

struct CullParams {
    node_count: u32,
    _pad0: u32,
    _pad1: u32,
    _pad2: u32,
};

const NODE_FLAG_VISIBLE: u32 = 1u;

@group(0) @binding(0) var<uniform> camera: CameraUniform;
@group(0) @binding(1) var<uniform> fx: FxUniform;

@group(1) @binding(0) var<storage, read> nodes: array<NodeGpu>;
@group(1) @binding(1) var<storage, read_write> visible_indices: array<u32>;
@group(1) @binding(2) var<storage, read_write> indirect: DrawIndirectArgs;
@group(1) @binding(3) var<uniform> cull_params: CullParams;

fn apply_thurston_metric(world_pos: vec3<f32>) -> vec3<f32> {
    let metric_mode = fx.fx_flags.w;
    if (metric_mode < 0.5) {
        return world_pos;
    }

    let eye_z = camera.camera_pos.z + 600.0;
    let depth = max(0.0, eye_z - world_pos.z);
    let dx = world_pos.x - camera.camera_pos.x;
    let dy = world_pos.y - camera.camera_pos.y;

    if (metric_mode < 1.5) {
        let kd = clamp(depth * 0.00105, 0.0, 2.3);
        let radial_scale = select(1.0, sinh(kd) / kd, kd > 0.001);
        return vec3<f32>(
            camera.camera_pos.x + dx * radial_scale,
            camera.camera_pos.y + dy * radial_scale,
            world_pos.z,
        );
    }

    let twist = depth * 0.00125;
    let c = cos(twist);
    let s = sin(twist);
    let rx = dx * c - dy * s;
    let ry = dx * s + dy * c + clamp(dx * depth * 0.00032, -320.0, 320.0);
    return vec3<f32>(
        camera.camera_pos.x + rx,
        camera.camera_pos.y + ry,
        world_pos.z,
    );
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    if (idx >= cull_params.node_count) {
        return;
    }

    let node = nodes[idx];
    let flags = bitcast<u32>(node.size_rot_flags.w);
    if ((flags & NODE_FLAG_VISIBLE) == 0u) {
        return;
    }

    let scale = node.pos_scale.w;
    if (scale <= 0.0) {
        return;
    }

    let center = apply_thurston_metric(node.pos_scale.xyz);
    let clip = camera.view_proj * vec4<f32>(center, 1.0);

    let near_plane = camera.planes_vel_time.x;
    let far_plane = camera.planes_vel_time.y;

    // Draw-distance & behind-camera culling (clip.w = eye_z_rel - world_z_rel).
    if (clip.w < near_plane || clip.w > far_plane || clip.w <= 0.0001) {
        return;
    }

    // Account for rotated node half-extents + border + non-Euclidean warp margin.
    let border = max(node.extra.w, 0.0);
    let hw = 0.5 * abs(node.size_rot_flags.x) * scale + 0.5 * border;
    let hh = 0.5 * abs(node.size_rot_flags.y) * scale + 0.5 * border;
    let rot = node.size_rot_flags.z;
    let c = abs(cos(rot));
    let s = abs(sin(rot));
    let metric_pad = select(1.0, 2.2, fx.fx_flags.w >= 0.5);
    let bound_hx = (hw * c + hh * s) * metric_pad;
    let bound_hy = (hw * s + hh * c) * metric_pad;

    let ndc = clip.xy / clip.w;
    let ndc_extra = select(0.0, 0.55, fx.fx_flags.w >= 0.5);
    let margin_x = (abs(camera.view_proj[0].x) * bound_hx + abs(camera.view_proj[1].x) * bound_hy) / clip.w + ndc_extra;
    let margin_y = (abs(camera.view_proj[0].y) * bound_hx + abs(camera.view_proj[1].y) * bound_hy) / clip.w + ndc_extra;

    if (abs(ndc.x) > (1.0 + margin_x) || abs(ndc.y) > (1.0 + margin_y)) {
        return;
    }

    let slot = atomicAdd(&indirect.instance_count, 1u);
    visible_indices[slot] = idx;
}

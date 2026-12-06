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
};

struct NodeGpu {
    pos_scale: vec4<f32>,
    size_rot_flags: vec4<f32>,
    color: vec4<f32>,
    extra: vec4<f32>,
};

const NODE_FLAG_PORTAL: u32 = 256u;

@group(0) @binding(0) var<uniform> camera: CameraUniform;
@group(0) @binding(1) var<uniform> fx: FxUniform;
@group(1) @binding(0) var<storage, read> nodes: array<NodeGpu>;
@group(1) @binding(1) var<storage, read> visible_indices: array<u32>;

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

struct MaskVsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) local_pos: vec2<f32>,
    @location(1) half_size: vec2<f32>,
    @location(2) corner_radius: f32,
    @location(3) border_width: f32,
    @location(4) view_dist: f32,
    @location(5) @interpolate(flat) flags: u32,
};

@vertex
fn vs_mask(
    @builtin(vertex_index) v_idx: u32,
    @builtin(instance_index) inst_idx: u32,
) -> MaskVsOut {
    var corners = array<vec2<f32>, 6>(
        vec2<f32>(-0.5, -0.5),
        vec2<f32>( 0.5, -0.5),
        vec2<f32>( 0.5,  0.5),
        vec2<f32>(-0.5, -0.5),
        vec2<f32>( 0.5,  0.5),
        vec2<f32>(-0.5,  0.5),
    );

    let node_idx = visible_indices[inst_idx];
    let node = nodes[node_idx];
    let flags = bitcast<u32>(node.size_rot_flags.w);

    var out: MaskVsOut;
    if ((flags & NODE_FLAG_PORTAL) == 0u || node.pos_scale.w <= 0.0) {
        out.clip_pos = vec4<f32>(0.0, 0.0, 2.0, 1.0);
        out.local_pos = vec2<f32>(0.0);
        out.half_size = vec2<f32>(1.0);
        out.corner_radius = 0.0;
        out.border_width = 0.0;
        out.view_dist = 0.0;
        out.flags = 0u;
        return out;
    }

    let scale = node.pos_scale.w;
    let size = node.size_rot_flags.xy * scale;
    let rot = node.size_rot_flags.z;
    let local_pos = corners[v_idx] * size;
    let c = cos(rot);
    let s = sin(rot);
    let rotated = vec2<f32>(
        local_pos.x * c - local_pos.y * s,
        local_pos.x * s + local_pos.y * c,
    );

    let world_pos = apply_thurston_metric(node.pos_scale.xyz + vec3<f32>(rotated, 0.0));
    let clip_pos = camera.view_proj * vec4<f32>(world_pos, 1.0);

    out.clip_pos = clip_pos;
    out.local_pos = local_pos;
    out.half_size = 0.5 * size;
    out.corner_radius = max(node.extra.z * scale, 0.0);
    out.border_width = max(node.extra.w * scale, 2.5);
    out.view_dist = clip_pos.w;
    out.flags = flags;
    return out;
}

fn sd_rounded_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let rr = min(r, min(b.x, b.y));
    let q = abs(p) - b + vec2<f32>(rr, rr);
    return min(max(q.x, q.y), 0.0) + length(max(q, vec2<f32>(0.0, 0.0))) - rr;
}

@fragment
fn fs_mask(in: MaskVsOut) -> @location(0) vec4<f32> {
    let effective_radius = select(in.corner_radius, 0.0, fx.instrument_params.x < 0.5);
    let d = sd_rounded_box(in.local_pos, in.half_size, effective_radius);
    let aa = max(fwidth(d), 0.75);
    let outer_mask = 1.0 - smoothstep(-aa, aa * 0.25, d);
    let border_px = max(2.2, in.border_width * 1.4);
    let near_fade = smoothstep(130.0, 340.0, in.view_dist);
    if (outer_mask < 0.02 || d > -border_px || near_fade < 0.02) {
        discard;
    }

    // Writes StencilRef = 1 strictly inside the inset interior (ColorWrites::empty)
    return vec4<f32>(0.0, 0.0, 0.0, 0.0);
}

@fragment
fn fs_border(in: MaskVsOut) -> @location(0) vec4<f32> {
    let effective_radius = select(in.corner_radius, 0.0, fx.instrument_params.x < 0.5);
    let d = sd_rounded_box(in.local_pos, in.half_size, effective_radius);
    let aa = max(fwidth(d), 0.75);
    let outer_mask = 1.0 - smoothstep(-aa, aa * 0.25, d);
    if (outer_mask < 0.02) {
        discard;
    }

    let bw = min(max(2.2, in.border_width * 1.4), min(in.half_size.x, in.half_size.y));
    let border_mask = smoothstep(-bw - aa, -bw + aa, d);
    let orange = vec3<f32>(1.0, 0.231, 0.0) * select(1.0, 1.25, fx.instrument_params.x > 0.5);
    let is_hovered = (in.flags & 4u) != 0u;
    let is_selected = (in.flags & 8u) != 0u;
    let energy = clamp(fx.fx_flags.z, 0.18, 1.0);
    let isolation = clamp(fx.inspect_params.w, 0.0, 1.0);
    let active_lift = max(smoothstep(0.18, 0.85, energy) * 0.45, select(0.0, 1.0, is_hovered || is_selected || isolation > 0.1));
    let near_fade = smoothstep(130.0, 340.0, in.view_dist);
    let far_p = camera.planes_vel_time.y;
    let far_vis = 1.0 - smoothstep(far_p * 0.72, far_p, in.view_dist);
    let border_alpha = mix(0.50, 0.95, active_lift) * near_fade * far_vis;
    let final_a = border_mask * outer_mask * border_alpha;
    if (final_a < 0.005) {
        discard;
    }

    return vec4<f32>(orange, final_a);
}

struct InteriorVsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) ndc_pos: vec2<f32>,
};

@vertex
fn vs_interior(@builtin(vertex_index) v_idx: u32) -> InteriorVsOut {
    var pos = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>( 3.0, -1.0),
        vec2<f32>(-1.0,  3.0),
    );
    var out: InteriorVsOut;
    out.clip_pos = vec4<f32>(pos[v_idx], 0.5, 1.0);
    out.ndc_pos = pos[v_idx];
    return out;
}

@fragment
fn fs_interior(in: InteriorVsOut) -> @location(0) vec4<f32> {
    let viewport = max(camera.viewport_scatter.xy, vec2<f32>(1.0, 1.0));
    let aspect = viewport.x / viewport.y;
    let time = camera.planes_vel_time.w;
    let z_pos = camera.camera_pos.z;

    let orbit_yaw = fx.inspect_params.x;
    let orbit_pitch = fx.inspect_params.y;
    let parallax = vec2<f32>(
        camera.camera_pos.x * 0.0014 + sin(z_pos * 0.0018) * 0.16 + orbit_yaw * 0.35,
        camera.camera_pos.y * 0.0014 + cos(z_pos * 0.0018) * 0.12 + orbit_pitch * 0.35,
    );
    let raw_p = vec2<f32>(in.ndc_pos.x * aspect, in.ndc_pos.y);
    let oc = cos(orbit_yaw * 0.45);
    let os = sin(orbit_yaw * 0.45);
    let p = vec2<f32>(raw_p.x * oc - raw_p.y * os, raw_p.x * os + raw_p.y * oc) + parallax;

    // Inverted dark-mode HDR schematic interior (#07090D + parallax blueprint + polar telemetry)
    let bg = vec3<f32>(0.027, 0.035, 0.051);
    let grid_uv = abs(fract(p * 3.8 + 0.5) - 0.5);
    let grid = 1.0 - smoothstep(0.015, 0.045, min(grid_uv.x, grid_uv.y));

    let r = length(p);
    let ang = select(0.0, atan2(p.y, p.x), r > 0.0001);
    let rings = (1.0 - smoothstep(0.008, 0.022, abs(r - 0.28)))
              + (1.0 - smoothstep(0.008, 0.022, abs(r - 0.56)))
              + (1.0 - smoothstep(0.008, 0.022, abs(r - 0.86)));
    let radial_ticks = pow(0.5 + 0.5 * cos(ang * 16.0 + z_pos * 0.002), 18.0)
                     * smoothstep(0.24, 0.28, r) * (1.0 - smoothstep(0.84, 0.90, r));

    let wave_y = 0.18 * sin(p.x * 7.5 - time * 2.4 + z_pos * 0.004)
               + 0.07 * cos(p.x * 19.0 + time * 1.5);
    let wave = exp(-abs(p.y - wave_y) * 38.0);

    let cyan_hdr = vec3<f32>(0.28, 1.15, 1.45);
    let orange_hdr = vec3<f32>(1.25, 0.34, 0.04);
    let energy = clamp(fx.fx_flags.z, 0.18, 1.0);
    let isolation = clamp(fx.inspect_params.w, 0.0, 1.0);
    let interior_lum = mix(0.52, 1.0, max(smoothstep(0.18, 0.85, energy), isolation));

    var rgb = bg + cyan_hdr * (grid * 0.14 + rings * 0.40 + radial_ticks * 0.34) * interior_lum;
    rgb = rgb + mix(cyan_hdr, orange_hdr, 0.35 + 0.35 * sin(time + p.x * 3.0)) * (wave * 0.82 * interior_lum);
    return vec4<f32>(rgb, 1.0);
}

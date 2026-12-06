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

struct PortalIdUniform {
    id: u32,
    _pad0: u32,
    _pad1: u32,
    _pad2: u32,
};

const NODE_FLAG_PORTAL: u32 = 256u;
const NODE_PORTAL_ID_SHIFT: u32 = 9u;
const NODE_PORTAL_ID_MASK: u32 = 0xE00u;

@group(0) @binding(0) var<uniform> camera: CameraUniform;
@group(0) @binding(1) var<uniform> fx: FxUniform;
@group(1) @binding(0) var<storage, read> nodes: array<NodeGpu>;
@group(1) @binding(1) var<storage, read> visible_indices: array<u32>;
@group(2) @binding(0) var<uniform> portal_id_uniform: PortalIdUniform;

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
    @location(6) @interpolate(flat) portal_id: u32,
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
        out.portal_id = 0u;
        return out;
    }

    let raw_pid = (flags & NODE_PORTAL_ID_MASK) >> NODE_PORTAL_ID_SHIFT;
    let pid = select(clamp(raw_pid, 1u, 6u), 1u, raw_pid == 0u);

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
    out.portal_id = pid;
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
    let near_fade = smoothstep(240.0, 520.0, in.view_dist);
    if (in.portal_id != portal_id_uniform.id || outer_mask < 0.02 || d > -border_px || near_fade < 0.02) {
        discard;
    }

    // Writes StencilRef = portal_id strictly inside the inset interior (ColorWrites::empty)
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
    let near_fade = smoothstep(240.0, 520.0, in.view_dist);
    let far_p = camera.planes_vel_time.y;
    let far_vis = 1.0 - smoothstep(far_p * 0.68, far_p * 0.96, in.view_dist);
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

fn seg_dist_2d(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
    let ba = b - a;
    let pa = p - a;
    let h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.00001), 0.0, 1.0);
    return length(pa - ba * h);
}

fn proj_3d(v: vec3<f32>, yaw: f32, pitch: f32) -> vec2<f32> {
    let cy = cos(yaw);
    let sy = sin(yaw);
    let vx = v.x * cy + v.z * sy;
    let vz1 = -v.x * sy + v.z * cy;
    let cp = cos(pitch);
    let sp = sin(pitch);
    let vy = v.y * cp - vz1 * sp;
    let vz = v.y * sp + vz1 * cp;
    let persp = 1.8 / max(2.2 - vz * 0.65, 0.5);
    return vec2<f32>(vx, vy) * persp;
}

fn eval_portal_scene(
    raw_p: vec2<f32>,
    pid: u32,
    orbit_yaw: f32,
    orbit_pitch: f32,
    time: f32,
    z_pos: f32,
    is_room: bool,
) -> vec3<f32> {
    let parallax = vec2<f32>(
        camera.camera_pos.x * 0.0012 + orbit_yaw * 0.22,
        camera.camera_pos.y * 0.0012 + orbit_pitch * 0.22,
    );
    let oc = cos(orbit_yaw * 0.38);
    let os = sin(orbit_yaw * 0.38);
    let p = vec2<f32>(raw_p.x * oc - raw_p.y * os, raw_p.x * os + raw_p.y * oc) + parallax * 0.45;

    let bg = select(vec3<f32>(0.024, 0.032, 0.048), vec3<f32>(0.018, 0.024, 0.038), is_room);
    let grid_uv = abs(fract(p * 3.6 + 0.5) - 0.5);
    let grid = 1.0 - smoothstep(0.014, 0.042, min(grid_uv.x, grid_uv.y));

    let cyan_hdr = vec3<f32>(0.28, 1.08, 1.38);
    let orange_hdr = vec3<f32>(1.22, 0.32, 0.04);
    let violet_hdr = vec3<f32>(0.68, 0.48, 1.35);

    let energy = clamp(fx.fx_flags.z, 0.18, 1.0);
    let isolation = clamp(fx.inspect_params.w, 0.0, 1.0);
    let base_lum = select(0.54, 0.64, is_room);
    let lum = mix(base_lum, 1.0, max(smoothstep(0.18, 0.85, energy), isolation));

    var primary_sig = 0.0;
    var accent_sig = 0.0;
    var tint = cyan_hdr;

    let yaw_3d = orbit_yaw * 0.85 + sin(time * 0.45 + z_pos * 0.001) * 0.22;
    let pitch_3d = orbit_pitch * 0.85 + 0.38;

    if (pid == 1u) {
        // Talk to Drone: 3D quadrotor wireframe + artificial horizon pitch ladder
        let q = raw_p + parallax * 0.28;
        let a0 = proj_3d(vec3<f32>(-0.32, 0.02, -0.32), yaw_3d, pitch_3d);
        let a1 = proj_3d(vec3<f32>( 0.32, 0.02,  0.32), yaw_3d, pitch_3d);
        let b0 = proj_3d(vec3<f32>(-0.32, 0.02,  0.32), yaw_3d, pitch_3d);
        let b1 = proj_3d(vec3<f32>( 0.32, 0.02, -0.32), yaw_3d, pitch_3d);
        let arm_d = min(seg_dist_2d(q, a0, a1), seg_dist_2d(q, b0, b1));
        let arms = 1.0 - smoothstep(0.008, 0.022, arm_d);

        let r0 = abs(length(q - a0) - 0.11);
        let r1 = abs(length(q - a1) - 0.11);
        let r2 = abs(length(q - b0) - 0.11);
        let r3 = abs(length(q - b1) - 0.11);
        let rotors = 1.0 - smoothstep(0.006, 0.018, min(min(r0, r1), min(r2, r3)));

        let horizon_y = 0.12 * sin(orbit_pitch * 1.4 + time * 0.6) + q.x * tan(clamp(orbit_yaw * 0.25, -0.45, 0.45));
        let horizon = 1.0 - smoothstep(0.004, 0.014, abs(q.y - horizon_y));
        let core = exp(-length(q - proj_3d(vec3<f32>(0.0, 0.04, 0.0), yaw_3d, pitch_3d)) * 22.0);

        primary_sig = max(arms * 0.9, rotors * 0.85) + horizon * 0.35;
        accent_sig = core * 0.95;
    } else if (pid == 2u) {
        // Autonomous Track Agent: RL sweeping circuit spline + apex markers
        let q = p * 1.15;
        let track_y = 0.26 * sin(q.x * 3.1 + 0.35) + 0.09 * cos(q.x * 6.2 - time * 0.5);
        let d_center = abs(q.y - track_y);
        let rails = 1.0 - smoothstep(0.007, 0.020, abs(d_center - 0.09));
        let center_dash = (1.0 - smoothstep(0.005, 0.014, d_center)) * step(0.0, sin(q.x * 26.0 - time * 4.0));

        let ax0 = vec2<f32>(-0.42, 0.26 * sin(-0.42 * 3.1 + 0.35) + 0.09 * cos(-0.42 * 6.2 - time * 0.5));
        let ax1 = vec2<f32>( 0.12, 0.26 * sin( 0.12 * 3.1 + 0.35) + 0.09 * cos( 0.12 * 6.2 - time * 0.5));
        let agent_x = fract(time * 0.22) * 1.4 - 0.7;
        let agent_p = vec2<f32>(agent_x, 0.26 * sin(agent_x * 3.1 + 0.35) + 0.09 * cos(agent_x * 6.2 - time * 0.5));
        let apex = exp(-min(length(q - ax0), length(q - ax1)) * 20.0);
        let agent = exp(-length(q - agent_p) * 26.0);

        primary_sig = rails * 0.85 + center_dash * 0.55;
        accent_sig = max(apex * 0.75, agent);
    } else if (pid == 3u) {
        // PennOS: UNIX scheduler concentric rings + rotating time-slice spokes
        let q = raw_p + parallax * 0.25;
        let r = length(q);
        let ang = select(0.0, atan2(q.y, q.x), r > 0.0001);
        let rings = (1.0 - smoothstep(0.006, 0.018, abs(r - 0.18)))
                  + (1.0 - smoothstep(0.006, 0.018, abs(r - 0.34)))
                  + (1.0 - smoothstep(0.006, 0.018, abs(r - 0.50)));
        let spokes = pow(0.5 + 0.5 * cos(ang * 8.0 - time * 1.1 + orbit_yaw * 1.5), 24.0)
                   * smoothstep(0.16, 0.20, r) * (1.0 - smoothstep(0.49, 0.54, r));
        let sweep_ang = fract((ang + time * 0.7) / 6.2831853);
        let interrupt_arc = (1.0 - smoothstep(0.008, 0.022, abs(r - 0.42))) * smoothstep(0.75, 0.98, sweep_ang);

        primary_sig = rings * 0.68 + spokes * 0.82;
        accent_sig = interrupt_arc * 0.95;
    } else if (pid == 4u) {
        // Pennstagram: Social graph constellation + edge pulse packets
        let q = raw_p + parallax * 0.25;
        let n0 = vec2<f32>(0.0, 0.0);
        let n1 = proj_3d(vec3<f32>( 0.36,  0.22,  0.12), yaw_3d, pitch_3d);
        let n2 = proj_3d(vec3<f32>(-0.34,  0.24, -0.14), yaw_3d, pitch_3d);
        let n3 = proj_3d(vec3<f32>( 0.30, -0.26, -0.18), yaw_3d, pitch_3d);
        let n4 = proj_3d(vec3<f32>(-0.32, -0.22,  0.20), yaw_3d, pitch_3d);

        let e_d = min(
            min(seg_dist_2d(q, n0, n1), seg_dist_2d(q, n0, n2)),
            min(min(seg_dist_2d(q, n0, n3), seg_dist_2d(q, n0, n4)), seg_dist_2d(q, n1, n3)),
        );
        let edges = 1.0 - smoothstep(0.005, 0.016, e_d);
        let d_sat = min(min(length(q - n1), length(q - n2)), min(length(q - n3), length(q - n4)));
        let sats = exp(-d_sat * 24.0);
        let hub = exp(-length(q - n0) * 20.0);

        tint = mix(cyan_hdr, violet_hdr, 0.45);
        primary_sig = edges * 0.72 + sats * 0.85;
        accent_sig = hub * 0.95;
    } else if (pid == 5u) {
        // Risky Business: Arbitrage bid/ask interference lattice + delta wave
        let q = p;
        let bid_y = 0.16 * sin(q.x * 7.2 - time * 2.1) + 0.06 * cos(q.x * 16.0 + time * 1.4);
        let ask_y = 0.16 * sin(q.x * 7.2 - time * 2.1 + 0.75) - 0.05 * sin(q.x * 13.0 - time * 1.1);
        let bid = exp(-abs(q.y - bid_y) * 40.0);
        let ask = exp(-abs(q.y - ask_y) * 40.0);
        let spread_fill = step(min(bid_y, ask_y), q.y) * step(q.y, max(bid_y, ask_y)) * 0.22;
        let tick_bar = (1.0 - smoothstep(0.004, 0.012, abs(fract(q.x * 6.0) - 0.5))) * smoothstep(0.26, 0.02, abs(q.y));

        primary_sig = bid * 0.9 + tick_bar * 0.35 + spread_fill;
        accent_sig = ask * 0.85;
    } else {
        // LA Crime Analysis: Spatial KDE topographic contour heatmap
        let q = p;
        let h1 = vec2<f32>(-0.24,  0.14) + vec2<f32>(cos(time * 0.4), sin(time * 0.3)) * 0.03;
        let h2 = vec2<f32>( 0.26, -0.10) + vec2<f32>(sin(time * 0.35), cos(time * 0.45)) * 0.03;
        let h3 = vec2<f32>( 0.04,  0.24);
        let d1 = length(q - h1);
        let d2 = length(q - h2);
        let d3 = length(q - h3);
        let dens = exp(-d1 * d1 * 11.0) + 0.85 * exp(-d2 * d2 * 13.0) + 0.65 * exp(-d3 * d3 * 16.0);
        let iso = (1.0 - smoothstep(0.04, 0.14, abs(fract(dens * 6.5) - 0.5))) * smoothstep(0.06, 0.35, dens);
        let cores = exp(-min(d1, d2) * 16.0);

        primary_sig = iso * 0.82 + dens * 0.22;
        accent_sig = cores * 0.92;
    }

    var rgb = bg + cyan_hdr * (grid * 0.11 * lum) + tint * (primary_sig * 0.82 * lum) + orange_hdr * (accent_sig * 0.88 * lum);
    if (is_room) {
        let vig = 1.0 - smoothstep(0.45, 1.35, length(raw_p) * 0.72);
        rgb = rgb * mix(0.68, 1.0, vig);
    }
    return rgb;
}

@fragment
fn fs_interior(in: InteriorVsOut) -> @location(0) vec4<f32> {
    let viewport = max(camera.viewport_scatter.xy, vec2<f32>(1.0, 1.0));
    let aspect = viewport.x / viewport.y;
    let raw_p = vec2<f32>(in.ndc_pos.x * aspect, in.ndc_pos.y);
    let rgb = eval_portal_scene(
        raw_p,
        portal_id_uniform.id,
        fx.inspect_params.x,
        fx.inspect_params.y,
        camera.planes_vel_time.w,
        camera.camera_pos.z,
        false,
    );
    return vec4<f32>(rgb, 1.0);
}

@fragment
fn fs_room(in: InteriorVsOut) -> @location(0) vec4<f32> {
    let room_fade = clamp(fx.portal_params.y, 0.0, 1.0);
    if (room_fade < 0.005) {
        discard;
    }

    let viewport = max(camera.viewport_scatter.xy, vec2<f32>(1.0, 1.0));
    let aspect = viewport.x / viewport.y;
    let raw_p = vec2<f32>(in.ndc_pos.x * aspect, in.ndc_pos.y);
    let room_id = clamp(u32(round(fx.portal_params.x)), 1u, 6u);
    let rgb = eval_portal_scene(
        raw_p,
        room_id,
        fx.inspect_params.x,
        fx.inspect_params.y,
        camera.planes_vel_time.w,
        camera.camera_pos.z,
        true,
    );
    return vec4<f32>(rgb, room_fade);
}

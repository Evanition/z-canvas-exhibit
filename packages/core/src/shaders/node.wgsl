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

fn orbit_vec3(v: vec3<f32>, yaw: f32, pitch: f32) -> vec3<f32> {
    let cp = cos(pitch);
    let sp = sin(pitch);
    let vp = vec3<f32>(v.x, v.y * cp - v.z * sp, v.y * sp + v.z * cp);
    let cy = cos(yaw);
    let sy = sin(yaw);
    return vec3<f32>(vp.x * cy + vp.z * sy, vp.y, -vp.x * sy + vp.z * cy);
}

struct NodeGpu {
    pos_scale: vec4<f32>,
    size_rot_flags: vec4<f32>,
    color: vec4<f32>,
    extra: vec4<f32>,
};

const NODE_FLAG_HOVERED: u32 = 4u;
const NODE_FLAG_SELECTED: u32 = 8u;
const NODE_FLAG_PORTAL: u32 = 256u;

const NODE_KIND_STANDARD: u32 = 0u;
const NODE_KIND_CA_RULE110: u32 = 1u;
const NODE_KIND_SDF_PORTAL: u32 = 2u;
const NODE_KIND_OSCILLOSCOPE: u32 = 3u;
const NODE_KIND_MOIRE_RETICLE: u32 = 4u;
const NODE_KIND_CATOPTRIC_CYLINDER: u32 = 5u;
const NODE_KIND_CATOPTRIC_CONE: u32 = 6u;
const NODE_KIND_HYPER_SLICE_4D: u32 = 7u;
const NODE_KIND_HOPF_MANIFOLD: u32 = 8u;
const NODE_KIND_DROSTE_CONFORMAL: u32 = 9u;
const NODE_KIND_LOOP_BLINN_BEZIER: u32 = 10u;
const NODE_KIND_LOOKING_GLASS: u32 = 11u;
const NODE_KIND_FLUID_RAYTRACE: u32 = 12u;

@group(0) @binding(0) var<uniform> camera: CameraUniform;
@group(0) @binding(1) var<uniform> fx: FxUniform;
@group(1) @binding(0) var<storage, read> nodes: array<NodeGpu>;
@group(1) @binding(1) var<storage, read> visible_indices: array<u32>;
@group(1) @binding(2) var<storage, read> fluid_state: array<vec2<f32>>;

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

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) local_pos: vec2<f32>,
    @location(1) half_size: vec2<f32>,
    @location(2) color: vec4<f32>,
    @location(3) corner_radius: f32,
    @location(4) border_width: f32,
    @location(5) view_dist: f32,
    @location(6) @interpolate(flat) flags: u32,
    @location(7) world_z_rel: f32,
    @location(8) @interpolate(flat) node_id: u32,
    @location(9) parallax: vec2<f32>,
};

@vertex
fn vs_main(
    @builtin(vertex_index) v_idx: u32,
    @builtin(instance_index) inst_idx: u32,
) -> VsOut {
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

    let scale = node.pos_scale.w;
    let size = node.size_rot_flags.xy * scale;
    let half_size = 0.5 * size;
    let rot = node.size_rot_flags.z;
    let flags = bitcast<u32>(node.size_rot_flags.w);
    let node_id = bitcast<u32>(node.extra.x);

    let local_pos = corners[v_idx] * size;
    let c = cos(rot);
    let s = sin(rot);
    let rotated = vec2<f32>(
        local_pos.x * c - local_pos.y * s,
        local_pos.x * s + local_pos.y * c,
    );

    let world_pos = apply_thurston_metric(node.pos_scale.xyz + vec3<f32>(rotated, 0.0));
    let clip_pos = camera.view_proj * vec4<f32>(world_pos, 1.0);

    var out: VsOut;
    out.clip_pos = clip_pos;
    out.local_pos = local_pos;
    out.half_size = half_size;
    out.color = node.color;
    out.corner_radius = max(node.extra.z * scale, 0.0);
    out.border_width = max(node.extra.w * scale, 0.0);
    out.view_dist = clip_pos.w;
    out.flags = flags;
    out.world_z_rel = node.pos_scale.z;
    out.node_id = node_id;
    out.parallax = clamp((node.pos_scale.xy - camera.camera_pos.xy) * 0.0012, vec2<f32>(-0.45), vec2<f32>(0.45));
    return out;
}

fn sd_rounded_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let rr = min(r, min(b.x, b.y));
    let q = abs(p) - b + vec2<f32>(rr, rr);
    return min(max(q.x, q.y), 0.0) + length(max(q, vec2<f32>(0.0, 0.0))) - rr;
}

fn rot2(p: vec2<f32>, a: f32) -> vec2<f32> {
    let c = cos(a);
    let s = sin(a);
    return vec2<f32>(p.x * c - p.y * s, p.x * s + p.y * c);
}

fn sd_box_frame(p: vec3<f32>, b: vec3<f32>, e: f32) -> f32 {
    let pa = abs(p) - b;
    let q = abs(pa + e) - e;
    return min(
        min(
            length(max(vec3<f32>(pa.x, q.y, q.z), vec3<f32>(0.0))) + min(max(pa.x, max(q.y, q.z)), 0.0),
            length(max(vec3<f32>(q.x, pa.y, q.z), vec3<f32>(0.0))) + min(max(q.x, max(pa.y, q.z)), 0.0),
        ),
        length(max(vec3<f32>(q.x, q.y, pa.z), vec3<f32>(0.0))) + min(max(q.x, max(q.y, pa.z)), 0.0),
    );
}

fn sd_octahedron(p: vec3<f32>, s: f32) -> f32 {
    let q = abs(p);
    return (q.x + q.y + q.z - s) * 0.57735027;
}

fn portal_map(pos: vec3<f32>, t: f32, seed_phase: f32) -> f32 {
    var q = pos;
    let qxz = rot2(q.xz, t * 0.65 + seed_phase);
    q.x = qxz.x;
    q.z = qxz.y;
    let qxy = rot2(q.xy, t * 0.42 + seed_phase * 0.5);
    q.x = qxy.x;
    q.y = qxy.y;

    let frame = sd_box_frame(q, vec3<f32>(0.58, 0.58, 0.58), 0.05);

    var q2 = pos;
    let q2yz = rot2(q2.yz, -t * 0.85);
    q2.y = q2yz.x;
    q2.z = q2yz.y;
    let q2xz = rot2(q2.xz, t * 0.5);
    q2.x = q2xz.x;
    q2.z = q2xz.y;
    let oct_shell = abs(sd_octahedron(q2, 0.52)) - 0.025;
    let gyroid = (abs(dot(sin(q2 * 5.2), cos(q2.yzx * 5.2))) / 5.2) - 0.035;
    let core = max(oct_shell, -gyroid);

    return min(frame, core);
}

fn portal_normal(p: vec3<f32>, t: f32, seed_phase: f32) -> vec3<f32> {
    let e = 0.004;
    let dx = portal_map(p + vec3<f32>(e, 0.0, 0.0), t, seed_phase) - portal_map(p - vec3<f32>(e, 0.0, 0.0), t, seed_phase);
    let dy = portal_map(p + vec3<f32>(0.0, e, 0.0), t, seed_phase) - portal_map(p - vec3<f32>(0.0, e, 0.0), t, seed_phase);
    let dz = portal_map(p + vec3<f32>(0.0, 0.0, e), t, seed_phase) - portal_map(p - vec3<f32>(0.0, 0.0, e), t, seed_phase);
    return normalize(vec3<f32>(dx, dy, dz));
}

fn eval_ca_rule110(uv_01: vec2<f32>, time: f32, node_id: u32, accent: vec3<f32>) -> vec4<f32> {
    let gx = min(u32(floor(clamp(uv_01.x, 0.0, 0.9999) * 32.0)), 31u);
    let gy = min(u32(floor(clamp(uv_01.y, 0.0, 0.9999) * 24.0)), 23u);
    let tick = u32(floor(max(time, 0.0) * 5.0));
    let shift = tick & 31u;

    let base_seed = (node_id * 0x9e3779b9u) ^ 0x80120421u;
    var state = (base_seed << shift) | (base_seed >> ((32u - shift) & 31u));
    if (shift == 0u) {
        state = base_seed;
    }

    for (var row: u32 = 0u; row < gy; row = row + 1u) {
        let left = (state << 1u) | (state >> 31u);
        let right = (state >> 1u) | (state << 31u);
        state = (state ^ right) | ((~left) & right);
    }

    let cell_on = ((state >> gx) & 1u) != 0u;
    let sub = fract(uv_01 * vec2<f32>(32.0, 24.0));
    let cell_pad = smoothstep(0.08, 0.24, min(min(sub.x, 1.0 - sub.x), min(sub.y, 1.0 - sub.y)));
    let scan = 0.85 + 0.15 * sin(uv_01.y * 150.0 + time * 8.0);

    let bg = vec3<f32>(0.02, 0.04, 0.08);
    let fg = mix(accent, vec3<f32>(0.32, 0.95, 0.88), 0.55) * scan;
    let rgb = select(bg + accent * 0.06, fg, cell_on) * mix(0.65, 1.0, cell_pad);
    let alpha = select(0.86, 0.97, cell_on);
    return vec4<f32>(rgb, alpha);
}

fn eval_sdf_portal(uv_aspect: vec2<f32>, parallax: vec2<f32>, time: f32, node_id: u32, accent: vec3<f32>, lift: f32) -> vec4<f32> {
    let seed_phase = f32(node_id % 17u) * 0.45;
    let orbit_yaw = fx.inspect_params.x;
    let orbit_pitch = fx.inspect_params.y;
    let ro = orbit_vec3(vec3<f32>(parallax.x, parallax.y, 2.05), orbit_yaw, orbit_pitch);
    let rd = normalize(orbit_vec3(vec3<f32>(uv_aspect - parallax * 0.35, -1.65), orbit_yaw, orbit_pitch));

    var t_ray = 0.0;
    var hit = false;
    var min_d = 10.0;

    for (var i: i32 = 0; i < 24; i = i + 1) {
        let p = ro + rd * t_ray;
        let d = portal_map(p, time, seed_phase);
        min_d = min(min_d, d);
        if (d < 0.005) {
            hit = true;
            break;
        }
        t_ray = t_ray + d;
        if (t_ray > 4.2) {
            break;
        }
    }

    if (!hit) {
        return vec4<f32>(0.0, 0.0, 0.0, 0.0);
    }

    let theme_invert = fx.instrument_params.x;
    let p = ro + rd * t_ray;
    let n = portal_normal(p, time, seed_phase);
    if (theme_invert < 0.5) {
        let fresnel = pow(1.0 - max(dot(n, -rd), 0.0), 2.1);
        let key = max(dot(n, normalize(vec3<f32>(0.6, 0.8, 0.7))), 0.0);
        let cobalt = vec3<f32>(0.0, 0.267, 0.8);
        let graphite = vec3<f32>(0.14, 0.16, 0.20);
        let orange = vec3<f32>(0.839, 0.184, 0.0);
        let rim = mix(cobalt, orange, 0.25 + 0.25 * sin(time * 1.3 + p.y * 3.0));
        let rgb = mix(graphite * (0.65 + 0.35 * key), rim, fresnel * mix(0.48, 0.82, lift));
        return vec4<f32>(rgb, mix(0.18, 0.26, lift) + fresnel * mix(0.15, 0.26, lift));
    }

    let fresnel = pow(1.0 - max(dot(n, -rd), 0.0), 2.2);
    let key = max(dot(n, normalize(vec3<f32>(0.6, 0.8, 0.7))), 0.0);
    let cyan = vec3<f32>(0.22, 0.94, 1.0);
    let magenta = vec3<f32>(0.98, 0.32, 0.86);
    let rim = mix(cyan, magenta, 0.5 + 0.5 * sin(time * 1.3 + p.y * 3.0));
    var rgb = mix(accent * 0.22 + vec3<f32>(0.08, 0.14, 0.26) * key, rim * mix(0.75, 1.25, lift), fresnel);
    rgb = rgb + rim * (mix(0.14, 0.25, lift) * key);
    return vec4<f32>(rgb, mix(0.72, 0.95, max(fresnel, lift * 0.8)));
}

fn eval_oscilloscope(uv_aspect: vec2<f32>, time: f32, scroll_vel: f32, node_id: u32, accent: vec3<f32>) -> vec4<f32> {
    let vel_mod = clamp(abs(scroll_vel) * 0.0014, 0.0, 3.0);
    let freq_x = 2.0 + f32(node_id % 3u) + vel_mod;
    let freq_y = 3.0 + f32((node_id + 1u) % 4u);
    let phase = time * 1.65 + f32(node_id) * 0.7;

    var min_d2 = 100.0;
    let steps = 44;
    var prev_pt = vec2<f32>(sin(phase), sin(0.0)) * 0.72;
    for (var i: i32 = 1; i <= steps; i = i + 1) {
        let a = f32(i) * (6.2831853 / f32(steps));
        let pt = vec2<f32>(
            sin(a * freq_x + phase),
            sin(a * freq_y + time * 0.8),
        ) * 0.72;
        let ba = pt - prev_pt;
        let pa = uv_aspect - prev_pt;
        let h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.00001), 0.0, 1.0);
        let diff = pa - ba * h;
        min_d2 = min(min_d2, dot(diff, diff));
        prev_pt = pt;
    }

    let d = sqrt(min_d2);
    let trace = exp(-d * 34.0) + 0.35 * exp(-d * 10.0);

    // Subtle oscilloscope graticule
    let grid_uv = abs(fract(uv_aspect * 2.5 + 0.5) - 0.5);
    let grid = 1.0 - smoothstep(0.0, 0.04, min(grid_uv.x, grid_uv.y));

    let bg = vec3<f32>(0.015, 0.035, 0.055);
    let phosphor = mix(vec3<f32>(0.22, 0.98, 0.78), accent, 0.35);
    let rgb = bg + phosphor * (grid * 0.14 + trace * 0.95);
    return vec4<f32>(rgb, 0.92);
}

fn eval_moire_reticle(uv_aspect: vec2<f32>, z_pos: f32, time: f32, node_id: u32, accent: vec3<f32>, theme_invert: f32) -> vec4<f32> {
    let z_phase = z_pos * 0.0045 + f32(node_id) * 0.6;
    let c1 = vec2<f32>(0.0, 0.0);
    let c2 = vec2<f32>(sin(z_phase) * 0.14, cos(z_phase * 0.73) * 0.14);

    let r1 = length(uv_aspect - c1);
    if (r1 > 0.98) {
        return vec4<f32>(0.0, 0.0, 0.0, 0.0);
    }
    let radial_feather = smoothstep(0.98, 0.72, r1);
    let r2 = length(uv_aspect - c2);
    let ang = select(0.0, atan2(uv_aspect.y, uv_aspect.x), r1 > 0.0001);

    let rings1 = 0.5 + 0.5 * cos(r1 * 42.0 - z_phase * 2.5);
    let rings2 = 0.5 + 0.5 * cos(r2 * 46.0 + z_phase * 2.1);
    let radial = 0.5 + 0.5 * cos(ang * 24.0 + z_phase + time * 0.4);
    let moire = rings1 * rings2;

    let reticle_ring = exp(-abs(r1 - 0.76) * 26.0) + exp(-abs(r1 - 0.42) * 32.0);
    let ring_intensity = clamp(moire * 0.78 + reticle_ring * 0.85, 0.0, 1.0);

    if (theme_invert < 0.5) {
        let ink = vec3<f32>(0.067, 0.067, 0.067);
        let cobalt = vec3<f32>(0.0, 0.267, 0.80);
        let orange = vec3<f32>(0.839, 0.184, 0.0);
        let base_col = mix(ink, cobalt, clamp(radial * 0.65, 0.0, 0.75));
        let col = mix(base_col, orange, clamp(reticle_ring * 0.75, 0.0, 0.85));
        return vec4<f32>(col, ring_intensity * radial_feather * 0.55);
    }

    let bg = vec3<f32>(0.02, 0.03, 0.06);
    let primary = mix(accent, vec3<f32>(0.42, 0.88, 1.0), 0.5);
    let secondary = vec3<f32>(0.96, 0.68, 0.32);
    let pattern = mix(primary, secondary, radial * 0.35) * (moire * 0.85 + reticle_ring * 0.75);
    let rgb = bg + pattern * radial_feather;
    return vec4<f32>(rgb, radial_feather * 0.88);
}

fn draw_catoptric_grid_emblem(uv: vec2<f32>, accent: vec3<f32>) -> vec3<f32> {
    let bg = vec3<f32>(0.025, 0.04, 0.075);
    let g = abs(fract(uv * 4.0 + 0.5) - 0.5);
    let grid_line = 1.0 - smoothstep(0.02, 0.075, min(g.x, g.y));

    let axes = 1.0 - smoothstep(0.015, 0.045, min(abs(uv.x), abs(uv.y)));
    let diamond_d = abs(abs(uv.x) + abs(uv.y) - 0.72);
    let diamond = 1.0 - smoothstep(0.015, 0.055, diamond_d);
    let ring_d = abs(length(uv) - 0.34);
    let ring = 1.0 - smoothstep(0.015, 0.055, ring_d);
    let frame_d = abs(max(abs(uv.x), abs(uv.y)) - 0.94);
    let frame = 1.0 - smoothstep(0.015, 0.05, frame_d);

    let cyan = mix(vec3<f32>(0.22, 0.94, 1.0), accent, 0.3);
    let gold = vec3<f32>(1.0, 0.78, 0.28);
    var rgb = bg + cyan * (grid_line * 0.55 + axes * 0.45 + ring * 0.95 + frame * 0.85);
    rgb = rgb + gold * (diamond * 0.95);
    return rgb;
}

fn eval_cylindrical_base_plane(s_xz: vec2<f32>, accent: vec3<f32>) -> vec3<f32> {
    let cyl_r = 0.36;
    let cyl_h = 1.05;
    let v_ref = vec3<f32>(0.0, 1.55, 2.35);
    let r_floor = length(s_xz);
    let dark_floor = vec3<f32>(0.018, 0.024, 0.042);

    if (r_floor <= cyl_r + 0.002) {
        return dark_floor;
    }

    let theta_min = asin(cyl_r / v_ref.z) + 0.001;
    let half_pi = 1.5707963;
    var lo = select(half_pi, theta_min, s_xz.x >= 0.0);
    var hi = select(3.1415926 - theta_min, half_pi, s_xz.x >= 0.0);
    let v_2d = vec2<f32>(v_ref.x, v_ref.z);

    for (var i: i32 = 0; i < 12; i = i + 1) {
        let mid = 0.5 * (lo + hi);
        let n_2d = vec2<f32>(cos(mid), sin(mid));
        let p_2d = cyl_r * n_2d;
        let d_in = normalize(p_2d - v_2d);
        let r_2d = d_in - 2.0 * dot(d_in, n_2d) * n_2d;
        let s_dir = normalize(s_xz - p_2d);
        let err = atan2(r_2d.x * s_dir.y - r_2d.y * s_dir.x, dot(r_2d, s_dir));
        if (err > 0.0) {
            lo = mid;
        } else {
            hi = mid;
        }
    }

    let theta = 0.5 * (lo + hi);
    let n_2d = vec2<f32>(cos(theta), sin(theta));
    let p_2d = cyl_r * n_2d;
    let d_in = normalize(p_2d - v_2d);
    let r_2d = d_in - 2.0 * dot(d_in, n_2d) * n_2d;
    let s_dir = normalize(s_xz - p_2d);
    let final_err = abs(atan2(r_2d.x * s_dir.y - r_2d.y * s_dir.x, dot(r_2d, s_dir)));
    if (final_err > 0.08) {
        return dark_floor;
    }

    let l_vp = length(p_2d - v_2d);
    let l_ps = length(s_xz - p_2d);
    let y_p = v_ref.y * l_ps / max(l_vp + l_ps, 0.0001);
    if (y_p < 0.0 || y_p > cyl_h) {
        let ring = exp(-abs(r_floor - 1.15) * 28.0) * 0.14;
        return dark_floor + accent * ring;
    }

    let uv = vec2<f32>(p_2d.x / cyl_r, (y_p / cyl_h) * 2.0 - 1.0);
    return draw_catoptric_grid_emblem(uv, accent);
}

fn eval_catoptric_cylinder(uv_aspect: vec2<f32>, parallax: vec2<f32>, accent: vec3<f32>) -> vec4<f32> {
    let cyl_r = 0.36;
    let cyl_h = 1.05;
    let orbit_yaw = fx.inspect_params.x;
    let orbit_pitch = fx.inspect_params.y;
    let ro_base = vec3<f32>(parallax.x * 0.14, 1.55 + parallax.y * 0.06, 2.35);
    let look_target = vec3<f32>(0.0, 0.24, 0.0);
    let ro = look_target + orbit_vec3(ro_base - look_target, orbit_yaw, orbit_pitch);
    let fwd = normalize(look_target - ro);
    let up_ref = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(0.0, 0.0, -1.0), abs(fwd.y) > 0.92);
    let right = normalize(cross(fwd, up_ref));
    let up = cross(right, fwd);
    let rd = normalize(fwd * 1.48 + right * uv_aspect.x + up * uv_aspect.y);

    // Intersect vertical cylinder x^2 + z^2 = cyl_r^2, y in [0, cyl_h]
    var t_cyl = 1e9;
    var hit_top = false;
    let a = rd.x * rd.x + rd.z * rd.z;
    let b = ro.x * rd.x + ro.z * rd.z;
    let c = ro.x * ro.x + ro.z * ro.z - cyl_r * cyl_r;
    if (a > 0.00001) {
        let disc = b * b - a * c;
        if (disc >= 0.0) {
            let sq = sqrt(disc);
            let t0 = (-b - sq) / a;
            let t1 = (-b + sq) / a;
            if (t0 > 0.001) {
                let y0 = ro.y + rd.y * t0;
                if (y0 >= 0.0 && y0 <= cyl_h) {
                    t_cyl = t0;
                }
            }
            if (t_cyl > 1e8 && t1 > 0.001) {
                let y1 = ro.y + rd.y * t1;
                if (y1 >= 0.0 && y1 <= cyl_h) {
                    t_cyl = t1;
                }
            }
        }
    }
    if (abs(rd.y) > 0.0001) {
        let t_cap = (cyl_h - ro.y) / rd.y;
        if (t_cap > 0.001 && t_cap < t_cyl) {
            let p_cap = ro + rd * t_cap;
            if (dot(p_cap.xz, p_cap.xz) <= cyl_r * cyl_r) {
                t_cyl = t_cap;
                hit_top = true;
            }
        }
    }

    var t_floor = 1e9;
    if (rd.y < -0.0001) {
        let tf = -ro.y / rd.y;
        if (tf > 0.001) {
            t_floor = tf;
        }
    }

    var rgb = vec3<f32>(0.015, 0.02, 0.038);
    if (t_cyl < t_floor && t_cyl < 1e8) {
        let p = ro + rd * t_cyl;
        if (hit_top) {
            let rim = smoothstep(cyl_r * 0.72, cyl_r, length(p.xz));
            rgb = mix(vec3<f32>(0.06, 0.09, 0.14), vec3<f32>(0.45, 0.9, 1.0), rim * 0.7);
        } else {
            let n = normalize(vec3<f32>(p.x, 0.0, p.z));
            let refl = reflect(rd, n);
            let fresnel = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
            if (refl.y < -0.001) {
                let s_hit = p.xz + (-p.y / refl.y) * refl.xz;
                rgb = eval_cylindrical_base_plane(s_hit, accent) * 0.96;
            } else {
                rgb = vec3<f32>(0.05, 0.08, 0.13);
            }
            rgb = rgb + mix(accent, vec3<f32>(0.6, 0.96, 1.0), 0.6) * (fresnel * 0.65);
        }
    } else if (t_floor < 1e8) {
        let hit = ro + rd * t_floor;
        let r_hit = length(hit.xz);
        let plane_rgb = eval_cylindrical_base_plane(hit.xz, accent);
        let ao = smoothstep(cyl_r, cyl_r + 0.14, r_hit);
        let table_fade = 1.0 - smoothstep(1.9, 2.7, r_hit);
        rgb = mix(rgb, plane_rgb * mix(0.45, 1.0, ao), table_fade);
    }

    return vec4<f32>(rgb, 0.96);
}

fn eval_conical_base_plane(s_xz: vec2<f32>, accent: vec3<f32>) -> vec3<f32> {
    let cone_r = 0.46;
    let cone_h = 0.72;
    let v_y = 2.35;
    let slant = sqrt(cone_r * cone_r + cone_h * cone_h);
    let cos_a = cone_h / slant;
    let sin_a = cone_r / slant;
    let n_2d = vec2<f32>(cos_a, sin_a);
    let r_base_max = cone_h * (2.0 * sin_a * cos_a) / max(cos_a * cos_a - sin_a * sin_a, 0.001);

    let r_b = length(s_xz);
    let dark_floor = vec3<f32>(0.018, 0.024, 0.042);
    if (r_b < cone_r || r_b > r_base_max) {
        let tick = exp(-abs(r_b - (r_base_max + 0.08)) * 34.0) * 0.25;
        return dark_floor + accent * tick;
    }

    var lo = 0.0;
    var hi = cone_r;
    for (var i: i32 = 0; i < 9; i = i + 1) {
        let r_p = 0.5 * (lo + hi);
        let y_p = cone_h * (1.0 - r_p / cone_r);
        let d_in = normalize(vec2<f32>(r_p, y_p - v_y));
        let r_2d = d_in - 2.0 * dot(d_in, n_2d) * n_2d;
        let r_test = r_p + (-y_p / min(r_2d.y, -0.0001)) * r_2d.x;
        if (r_test > r_b) {
            lo = r_p;
        } else {
            hi = r_p;
        }
    }

    let r_p = 0.5 * (lo + hi);
    let uv = (r_p / cone_r) * (s_xz / max(r_b, 0.0001));

    // Crisp upright Cartesian grid + 8-petal mathematical mandala inside the unit disk
    let g = abs(fract(uv * 3.5 + 0.5) - 0.5);
    let grid = 1.0 - smoothstep(0.02, 0.075, min(g.x, g.y));
    let rad = length(uv);
    let ang = select(0.0, atan2(uv.y, uv.x), rad > 0.0001);
    let rose_r = 0.50 + 0.22 * cos(ang * 8.0);
    let rose = 1.0 - smoothstep(0.018, 0.055, abs(rad - rose_r));
    let rings = (1.0 - smoothstep(0.015, 0.05, abs(rad - 0.24)))
              + (1.0 - smoothstep(0.015, 0.05, abs(rad - 0.88)));

    let cyan = mix(vec3<f32>(0.24, 0.94, 1.0), accent, 0.35);
    let magenta = vec3<f32>(0.98, 0.42, 0.84);
    var rgb = dark_floor + cyan * (grid * 0.45 + rings * 0.85) + magenta * (rose * 0.95);
    let disk_edge = 1.0 - smoothstep(0.94, 1.0, rad);
    return mix(dark_floor, rgb, disk_edge);
}

fn eval_catoptric_cone(uv_aspect: vec2<f32>, parallax: vec2<f32>, accent: vec3<f32>) -> vec4<f32> {
    let cone_r = 0.46;
    let cone_h = 0.72;
    let k = cone_r / cone_h;
    let slant = sqrt(cone_r * cone_r + cone_h * cone_h);
    let cos_a = cone_h / slant;
    let sin_a = cone_r / slant;

    let orbit_yaw = fx.inspect_params.x;
    let orbit_pitch = fx.inspect_params.y;
    let ro_base = vec3<f32>(parallax.x * 0.10, 2.35, 0.05 + parallax.y * 0.10);
    let look_target = vec3<f32>(0.0, 0.12, 0.0);
    let ro = look_target + orbit_vec3(ro_base - look_target, orbit_yaw, orbit_pitch);
    let fwd = normalize(look_target - ro);
    let up_ref = select(vec3<f32>(0.0, 0.0, -1.0), vec3<f32>(0.0, 1.0, 0.0), abs(fwd.z) > 0.92);
    let right = normalize(cross(fwd, up_ref));
    let up = cross(right, fwd);
    let rd = normalize(fwd * 1.42 + right * uv_aspect.x + up * uv_aspect.y);

    // Intersect upright cone x^2 + z^2 = k^2 * (cone_h - y)^2, y in [0, cone_h]
    var t_cone = 1e9;
    let dy = cone_h - ro.y;
    let a = rd.x * rd.x + rd.z * rd.z - k * k * rd.y * rd.y;
    let b = ro.x * rd.x + ro.z * rd.z + k * k * dy * rd.y;
    let c = ro.x * ro.x + ro.z * ro.z - k * k * dy * dy;

    if (abs(a) < 0.00001) {
        if (abs(b) > 0.00001) {
            let t_lin = -c / (2.0 * b);
            if (t_lin > 0.001) {
                let y_lin = ro.y + rd.y * t_lin;
                if (y_lin >= 0.0 && y_lin <= cone_h) {
                    t_cone = t_lin;
                }
            }
        }
    } else {
        let disc = b * b - a * c;
        if (disc >= 0.0) {
            let sq = sqrt(disc);
            let t0 = (-b - sq) / a;
            let t1 = (-b + sq) / a;
            if (t0 > 0.001) {
                let y0 = ro.y + rd.y * t0;
                if (y0 >= 0.0 && y0 <= cone_h) {
                    t_cone = t0;
                }
            }
            if (t1 > 0.001 && t1 < t_cone) {
                let y1 = ro.y + rd.y * t1;
                if (y1 >= 0.0 && y1 <= cone_h) {
                    t_cone = t1;
                }
            }
        }
    }

    var t_floor = 1e9;
    if (rd.y < -0.0001) {
        let tf = -ro.y / rd.y;
        if (tf > 0.001) {
            t_floor = tf;
        }
    }

    var rgb = vec3<f32>(0.015, 0.02, 0.038);
    if (t_cone < t_floor && t_cone < 1e8) {
        let p = ro + rd * t_cone;
        let r_xz = max(length(p.xz), 0.0001);
        let n = normalize(vec3<f32>(cos_a * (p.x / r_xz), sin_a, cos_a * (p.z / r_xz)));
        let refl = reflect(rd, n);
        let fresnel = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
        if (refl.y < -0.001) {
            let s_hit = p.xz + (-p.y / refl.y) * refl.xz;
            rgb = eval_conical_base_plane(s_hit, accent) * 0.96;
        } else {
            rgb = vec3<f32>(0.05, 0.08, 0.13);
        }
        rgb = rgb + mix(accent, vec3<f32>(0.98, 0.56, 0.92), 0.45) * (fresnel * 0.55);
    } else if (t_floor < 1e8) {
        let hit = ro + rd * t_floor;
        let r_hit = length(hit.xz);
        let plane_rgb = eval_conical_base_plane(hit.xz, accent);
        let table_fade = 1.0 - smoothstep(1.6, 2.25, r_hit);
        rgb = mix(rgb, plane_rgb, table_fade);
    }

    return vec4<f32>(rgb, 0.96);
}

fn rot_so4_xw_yz(v: vec4<f32>, a_xw: f32, a_yz: f32) -> vec4<f32> {
    let cxw = cos(a_xw);
    let sxw = sin(a_xw);
    let cyz = cos(a_yz);
    let syz = sin(a_yz);
    return vec4<f32>(
        v.x * cxw - v.w * sxw,
        v.y * cyz - v.z * syz,
        v.y * syz + v.z * cyz,
        v.x * sxw + v.w * cxw,
    );
}

fn hyper24_sdf(p: vec3<f32>, w_slice: f32, t: f32, seed_phase: f32) -> vec2<f32> {
    let q = rot_so4_xw_yz(
        vec4<f32>(p, w_slice),
        t * 0.42 + seed_phase + fx.inspect_params.x * 0.45,
        t * 0.31 + seed_phase * 0.7 + fx.inspect_params.y * 0.45,
    );
    let a = abs(q);
    let m = max(
        max(a.x + a.y, a.x + a.z),
        max(max(a.x + a.w, a.y + a.z), max(a.y + a.w, a.z + a.w)),
    );
    let d_24 = m * 0.70710678 - 0.86;

    // 4D Tesseract {4,3,3} ridge wireframe SDF
    let b = a - vec4<f32>(0.68);
    let d_tbox = length(max(b, vec4<f32>(0.0))) + min(max(max(b.x, b.y), max(b.z, b.w)), 0.0);
    let ridge = min(
        min(length(vec2<f32>(b.x, b.y)), length(vec2<f32>(b.x, b.z))),
        min(
            min(length(vec2<f32>(b.x, b.w)), length(vec2<f32>(b.y, b.z))),
            min(length(vec2<f32>(b.y, b.w)), length(vec2<f32>(b.z, b.w))),
        ),
    );
    let d_tess = max(d_tbox - 0.02, ridge - 0.028);
    return vec2<f32>(d_24, d_tess);
}

fn hyper24_normal(p: vec3<f32>, w_slice: f32, t: f32, seed_phase: f32) -> vec3<f32> {
    let e = 0.004;
    let dx = hyper24_sdf(p + vec3<f32>(e, 0.0, 0.0), w_slice, t, seed_phase).x
           - hyper24_sdf(p - vec3<f32>(e, 0.0, 0.0), w_slice, t, seed_phase).x;
    let dy = hyper24_sdf(p + vec3<f32>(0.0, e, 0.0), w_slice, t, seed_phase).x
           - hyper24_sdf(p - vec3<f32>(0.0, e, 0.0), w_slice, t, seed_phase).x;
    let dz = hyper24_sdf(p + vec3<f32>(0.0, 0.0, e), w_slice, t, seed_phase).x
           - hyper24_sdf(p - vec3<f32>(0.0, 0.0, e), w_slice, t, seed_phase).x;
    return normalize(vec3<f32>(dx, dy, dz) + vec3<f32>(0.0, 0.0, 0.00001));
}

fn eval_hyper_slice_4d(
    uv_norm: vec2<f32>,
    uv_aspect: vec2<f32>,
    parallax: vec2<f32>,
    z_pos: f32,
    time: f32,
    node_id: u32,
    accent: vec3<f32>,
) -> vec4<f32> {
    let seed_phase = f32(node_id % 13u) * 0.37;
    let w_slice = 0.68 * sin(z_pos * 0.0045 + time * 0.35);

    let orbit_yaw = fx.inspect_params.x;
    let orbit_pitch = fx.inspect_params.y;
    let ro = orbit_vec3(vec3<f32>(parallax.x * 0.3, parallax.y * 0.3, 2.45), orbit_yaw, orbit_pitch);
    let rd = normalize(orbit_vec3(vec3<f32>(uv_aspect - parallax * 0.25, -1.75), orbit_yaw, orbit_pitch));

    var t_ray = 0.0;
    var hit = false;
    var min_24 = 10.0;
    var min_tess = 10.0;

    for (var i: i32 = 0; i < 28; i = i + 1) {
        let p = ro + rd * t_ray;
        let d_pair = hyper24_sdf(p, w_slice, time, seed_phase);
        min_24 = min(min_24, d_pair.x);
        min_tess = min(min_tess, d_pair.y);
        if (d_pair.x < 0.004) {
            hit = true;
            break;
        }
        t_ray = t_ray + clamp(d_pair.x, 0.01, 0.35);
        if (t_ray > 4.6) {
            break;
        }
    }

    let bg = vec3<f32>(0.016, 0.024, 0.048);
    let w_t = clamp(w_slice / 0.68 * 0.5 + 0.5, 0.0, 1.0);
    let cyan = vec3<f32>(0.22, 0.94, 1.0);
    let magenta = vec3<f32>(0.98, 0.34, 0.88);
    let w_tint = mix(magenta, cyan, w_t);

    var rgb = bg + w_tint * (exp(-max(min_24, 0.0) * 14.0) * 0.38);
    rgb = rgb + mix(accent, vec3<f32>(0.55, 0.96, 1.0), 0.5) * (exp(-max(min_tess, 0.0) * 28.0) * 0.52);

    if (hit) {
        let p = ro + rd * t_ray;
        let n = hyper24_normal(p, w_slice, time, seed_phase);
        let n_alt = hyper24_normal(p + n * 0.018, w_slice, time, seed_phase);
        let edge_crease = smoothstep(0.08, 0.45, length(n - n_alt));
        let fresnel = pow(1.0 - max(dot(n, -rd), 0.0), 2.2);
        let key = max(dot(n, normalize(vec3<f32>(0.55, 0.78, 0.72))), 0.0);

        let body = mix(vec3<f32>(0.05, 0.10, 0.22), w_tint * 0.85, 0.35 + 0.5 * key);
        rgb = mix(body, w_tint * 1.25, fresnel * 0.82) + vec3<f32>(0.85, 0.98, 1.0) * (edge_crease * 0.65);
    }

    // Minimal w-slice coordinate indicator bar along bottom of quad
    if (uv_norm.y < -0.78 && uv_norm.y > -0.92 && abs(uv_norm.x) < 0.78) {
        let marker_x = (w_slice / 0.68) * 0.72;
        let track = 1.0 - smoothstep(0.012, 0.025, abs(uv_norm.y + 0.85));
        let pip = 1.0 - smoothstep(0.022, 0.055, length(vec2<f32>(uv_norm.x - marker_x, (uv_norm.y + 0.85) * 1.6)));
        rgb = mix(rgb, vec3<f32>(0.18, 0.32, 0.48), track * 0.65);
        rgb = mix(rgb, w_tint * 1.2, pip);
    }

    return vec4<f32>(rgb, 0.95);
}

fn hopf_map_s3(p: vec3<f32>, a_xw: f32, a_zw: f32) -> vec4<f32> {
    let r2 = dot(p, p);
    let q0 = vec4<f32>(2.0 * p, r2 - 1.0) / (r2 + 1.0);

    // Continuous 4D XW rotation
    let cxw = cos(a_xw);
    let sxw = sin(a_xw);
    let q1 = vec4<f32>(
        q0.x * cxw - q0.w * sxw,
        q0.y,
        q0.z,
        q0.x * sxw + q0.w * cxw,
    );

    // Continuous 4D ZW rotation
    let czw = cos(a_zw);
    let szw = sin(a_zw);
    return vec4<f32>(
        q1.x,
        q1.y,
        q1.z * czw - q1.w * szw,
        q1.z * szw + q1.w * czw,
    );
}

fn hopf_sdf(p: vec3<f32>, a_xw: f32, a_zw: f32) -> f32 {
    let q = hopf_map_s3(p, a_xw, a_zw);
    let r2 = dot(p, p);
    let d_s3 = abs(length(q.xy) - length(q.zw)) - 0.145;
    let conformal_scale = 0.35 * (r2 + 1.0);
    return d_s3 * conformal_scale;
}

fn hopf_normal(p: vec3<f32>, a_xw: f32, a_zw: f32) -> vec3<f32> {
    let e = 0.004;
    let dx = hopf_sdf(p + vec3<f32>(e, 0.0, 0.0), a_xw, a_zw) - hopf_sdf(p - vec3<f32>(e, 0.0, 0.0), a_xw, a_zw);
    let dy = hopf_sdf(p + vec3<f32>(0.0, e, 0.0), a_xw, a_zw) - hopf_sdf(p - vec3<f32>(0.0, e, 0.0), a_xw, a_zw);
    let dz = hopf_sdf(p + vec3<f32>(0.0, 0.0, e), a_xw, a_zw) - hopf_sdf(p - vec3<f32>(0.0, 0.0, e), a_xw, a_zw);
    return normalize(vec3<f32>(dx, dy, dz) + vec3<f32>(0.0, 0.0, 0.00001));
}

fn eval_hopf_manifold(
    uv_aspect: vec2<f32>,
    parallax: vec2<f32>,
    z_pos: f32,
    time: f32,
    node_id: u32,
    accent: vec3<f32>,
) -> vec4<f32> {
    let seed_phase = f32(node_id % 11u) * 0.43;
    let orbit_yaw = fx.inspect_params.x;
    let orbit_pitch = fx.inspect_params.y;
    let a_xw = time * 0.48 + seed_phase + orbit_yaw * 0.5;
    let a_zw = time * 0.33 + z_pos * 0.0012 + orbit_pitch * 0.5;

    let ro = orbit_vec3(vec3<f32>(parallax.x * 0.25, parallax.y * 0.25, 2.85), orbit_yaw, orbit_pitch);
    let rd = normalize(orbit_vec3(vec3<f32>(uv_aspect - parallax * 0.2, -1.65), orbit_yaw, orbit_pitch));

    var t_ray = 0.0;
    var hit = false;
    var min_d = 10.0;

    for (var i: i32 = 0; i < 30; i = i + 1) {
        let p = ro + rd * t_ray;
        let d = hopf_sdf(p, a_xw, a_zw);
        min_d = min(min_d, d);
        if (d < 0.004) {
            hit = true;
            break;
        }
        t_ray = t_ray + clamp(d, 0.01, 0.34);
        if (t_ray > 6.2) {
            break;
        }
    }

    let bg = vec3<f32>(0.015, 0.022, 0.045);
    var rgb = bg + mix(vec3<f32>(0.24, 0.92, 1.0), vec3<f32>(0.96, 0.38, 0.88), 0.45) * (exp(-max(min_d, 0.0) * 12.0) * 0.46);

    if (hit) {
        let p = ro + rd * t_ray;
        let q = hopf_map_s3(p, a_xw, a_zw);
        let n = hopf_normal(p, a_xw, a_zw);
        let fresnel = pow(1.0 - max(dot(n, -rd), 0.0), 2.1);
        let key = max(dot(n, normalize(vec3<f32>(0.6, 0.8, 0.65))), 0.0);

        let phi_a = select(0.0, atan2(q.y, q.x), dot(q.xy, q.xy) > 0.00001);
        let phi_b = select(0.0, atan2(q.w, q.z), dot(q.zw, q.zw) > 0.00001);
        let hopf_phase = phi_a - phi_b;
        let fiber_band = pow(0.5 + 0.5 * cos(hopf_phase * 8.0 + time * 1.8), 4.0);
        let ortho_band = pow(0.5 + 0.5 * cos((phi_a + phi_b) * 6.0 - time * 1.2), 6.0);

        let cyan = vec3<f32>(0.20, 0.94, 1.0);
        let violet = vec3<f32>(0.82, 0.42, 1.0);
        let gold = vec3<f32>(1.0, 0.78, 0.34);
        let base_tone = mix(accent * 0.35 + vec3<f32>(0.06, 0.12, 0.24), mix(cyan, violet, 0.5 + 0.5 * sin(phi_a + phi_b)), key * 0.75);
        rgb = base_tone + cyan * (fiber_band * 0.85) + gold * (ortho_band * 0.55) + mix(cyan, violet, fresnel) * (fresnel * 0.85);
    }

    return vec4<f32>(rgb, 0.95);
}

fn eval_droste_conformal(uv_aspect: vec2<f32>, z_pos: f32, time: f32, accent: vec3<f32>) -> vec4<f32> {
    // de Smit & Lenstra (2007) Escher Print Gallery complex conformal log-polar spiral
    let r = max(length(uv_aspect), 0.0005);
    let theta = atan2(uv_aspect.y, uv_aspect.x);
    let w = vec2<f32>(log(r), theta);

    let r1 = 0.24;
    let r2 = 1.0;
    let scale_ratio = log(r2 / r1);
    let alpha = vec2<f32>(1.0, scale_ratio / 6.2831853);

    var w_prime = vec2<f32>(
        alpha.x * w.x - alpha.y * w.y,
        alpha.x * w.y + alpha.y * w.x,
    );
    w_prime.x = w_prime.x - (z_pos * 0.003 + time * 0.45 + fx.inspect_params.y * 0.55);
    w_prime.y = w_prime.y + fx.inspect_params.x * 0.65;

    let u_ann = fract((w_prime.x - log(r1)) / scale_ratio);
    let r_mapped = r1 * exp(u_ann * scale_ratio);
    let ang = w_prime.y;

    // Periodic architectural Escher Print Gallery frame inside the self-similar annulus
    let octave_seam = 1.0 - smoothstep(0.02, 0.075, min(u_ann, 1.0 - u_ann));
    let mid_arch = 1.0 - smoothstep(0.015, 0.055, abs(u_ann - 0.5));
    let pillar = pow(abs(cos(ang * 4.0)), 14.0);
    let mullion = pow(abs(cos(ang * 12.0)), 18.0) * 0.45;
    let checker = 0.5 + 0.5 * sin(u_ann * 12.56637) * cos(ang * 8.0);

    let bg = vec3<f32>(0.02, 0.032, 0.064);
    let cyan = mix(vec3<f32>(0.22, 0.94, 1.0), accent, 0.35);
    let gold = vec3<f32>(1.0, 0.78, 0.32);
    let violet = vec3<f32>(0.68, 0.42, 1.0);

    var rgb = bg + mix(violet, cyan, checker) * (0.18 + 0.25 * (r_mapped - r1));
    rgb = rgb + cyan * (octave_seam * 0.95 + mullion * 0.55);
    rgb = rgb + gold * (mid_arch * 0.75 + pillar * 0.65);

    // Subtle dark vortex core at exact singularity
    let center_fade = smoothstep(0.01, 0.08, r);
    return vec4<f32>(rgb * center_fade, 0.96);
}

fn barycentric_2d(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>, c: vec2<f32>) -> vec3<f32> {
    let v0 = b - a;
    let v1 = c - a;
    let v2 = p - a;
    let denom = v0.x * v1.y - v1.x * v0.y;
    let safe_denom = select(denom, 0.0001, abs(denom) < 0.0001);
    let l1 = (v2.x * v1.y - v1.x * v2.y) / safe_denom;
    let l2 = (v0.x * v2.y - v2.x * v0.y) / safe_denom;
    return vec3<f32>(1.0 - l1 - l2, l1, l2);
}

fn loop_blinn_f(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>, c: vec2<f32>) -> f32 {
    let lb = barycentric_2d(p, a, b, c);
    let u = 0.5 * lb.y + lb.z;
    let v = lb.z;
    return u * u - v;
}

fn seg_dist_2d(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
    let pa = p - a;
    let ba = b - a;
    let h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.00001), 0.0, 1.0);
    return length(pa - ba * h);
}

fn eval_loop_blinn_bezier(
    uv_aspect: vec2<f32>,
    duv_dx: vec2<f32>,
    duv_dy: vec2<f32>,
    scroll_vel: f32,
    time: f32,
    accent: vec3<f32>,
) -> vec4<f32> {
    // Loop & Blinn (SIGGRAPH 2005) implicit quadratic Bezier u^2 - v < 0 with hardware gradient AA
    let flex = clamp(scroll_vel * 0.00035, -0.42, 0.42) + sin(time * 1.8) * 0.035;
    let orbit_shift = clamp(fx.inspect_params.xy * 0.22, vec2<f32>(-0.32), vec2<f32>(0.32));

    let a0 = vec2<f32>(-0.78, -0.52);
    let a1 = vec2<f32>(-0.22, 0.72 + flex) + orbit_shift;
    let a2 = vec2<f32>(0.78, 0.52);

    let b0 = vec2<f32>(-0.78, 0.52);
    let b1 = vec2<f32>(0.22, -0.72 - flex) - orbit_shift;
    let b2 = vec2<f32>(0.78, -0.52);

    // Curve A implicit SDF in screen pixels via uniform-control-flow dpdx/dpdy differentials
    let fa = loop_blinn_f(uv_aspect, a0, a1, a2);
    let dfa_dx = loop_blinn_f(uv_aspect + duv_dx * 0.5, a0, a1, a2)
               - loop_blinn_f(uv_aspect - duv_dx * 0.5, a0, a1, a2);
    let dfa_dy = loop_blinn_f(uv_aspect + duv_dy * 0.5, a0, a1, a2)
               - loop_blinn_f(uv_aspect - duv_dy * 0.5, a0, a1, a2);
    let sda = fa / max(length(vec2<f32>(dfa_dx, dfa_dy)), 0.0001);

    let fb = loop_blinn_f(uv_aspect, b0, b1, b2);
    let dfb_dx = loop_blinn_f(uv_aspect + duv_dx * 0.5, b0, b1, b2)
               - loop_blinn_f(uv_aspect - duv_dx * 0.5, b0, b1, b2);
    let dfb_dy = loop_blinn_f(uv_aspect + duv_dy * 0.5, b0, b1, b2)
               - loop_blinn_f(uv_aspect - duv_dy * 0.5, b0, b1, b2);
    let sdb = fb / max(length(vec2<f32>(dfb_dx, dfb_dy)), 0.0001);

    let lba = barycentric_2d(uv_aspect, a0, a1, a2);
    let lbb = barycentric_2d(uv_aspect, b0, b1, b2);
    let in_tri_a = step(-0.02, lba.x) * step(-0.02, lba.y) * step(-0.02, lba.z);
    let in_tri_b = step(-0.02, lbb.x) * step(-0.02, lbb.y) * step(-0.02, lbb.z);

    let fill_a = (1.0 - smoothstep(-1.0, 1.0, sda)) * in_tri_a;
    let fill_b = (1.0 - smoothstep(-1.0, 1.0, sdb)) * in_tri_b;
    let stroke_a = (1.0 - smoothstep(1.2, 2.8, abs(sda))) * in_tri_a;
    let stroke_b = (1.0 - smoothstep(1.2, 2.8, abs(sdb))) * in_tri_b;

    // Control polygon tangent guides & control knots
    let guide_d = min(
        min(seg_dist_2d(uv_aspect, a0, a1), seg_dist_2d(uv_aspect, a1, a2)),
        min(seg_dist_2d(uv_aspect, b0, b1), seg_dist_2d(uv_aspect, b1, b2)),
    );
    let guide_line = 1.0 - smoothstep(0.008, 0.022, guide_d);
    let knot_d = min(
        min(length(uv_aspect - a1), length(uv_aspect - b1)),
        min(min(length(uv_aspect - a0), length(uv_aspect - a2)), min(length(uv_aspect - b0), length(uv_aspect - b2))),
    );
    let knots = 1.0 - smoothstep(0.025, 0.055, knot_d);

    let bg = vec3<f32>(0.018, 0.026, 0.052);
    let cyan = mix(vec3<f32>(0.22, 0.94, 1.0), accent, 0.3);
    let gold = vec3<f32>(1.0, 0.78, 0.34);

    var rgb = bg + cyan * (fill_a * 0.24 + stroke_a * 0.95) + gold * (fill_b * 0.20 + stroke_b * 0.92);
    rgb = rgb + vec3<f32>(0.42, 0.56, 0.78) * (guide_line * 0.32);
    rgb = rgb + vec3<f32>(1.0, 0.96, 0.85) * (knots * 0.85);
    return vec4<f32>(rgb, 0.95);
}

fn hex_sdf(p: vec2<f32>) -> f32 {
    let q = abs(p);
    return max(q.x * 0.8660254 + q.y * 0.5, q.y) - 0.5;
}

fn eval_looking_glass(
    uv_aspect: vec2<f32>,
    world_z_rel: f32,
    cam_z: f32,
    time: f32,
    accent: vec3<f32>,
    lift: f32,
) -> vec4<f32> {
    // Disney Research (CVPR 2025) frequency-aware dual-view perceptual anamorphosis
    let focus = 1.0 - smoothstep(140.0, 720.0, abs(cam_z - world_z_rel));
    let r_raw = length(uv_aspect);
    let lens_r = 0.64;
    let lens_interior = 1.0 - smoothstep(lens_r - 0.04, lens_r + 0.04, r_raw);
    let resolve = clamp(max(focus, lens_interior * 0.82 * focus + lens_interior * 0.25), 0.0, 1.0);

    // Far-field geometric hexagonal / diamond emblem
    let orbit_shift = clamp(fx.inspect_params.xy * 0.14, vec2<f32>(-0.22), vec2<f32>(0.22));
    let uv_far = uv_aspect - orbit_shift * 0.35;
    let hex_cell = abs(fract(hex_sdf(uv_far * 2.6) * 2.0 + 0.5) - 0.5);
    let hex_lines = 1.0 - smoothstep(0.03, 0.10, hex_cell);
    let diamond_d = abs(abs(uv_far.x) + abs(uv_far.y) - 0.76);
    let diamond = 1.0 - smoothstep(0.015, 0.05, diamond_d);
    let far_pattern = vec3<f32>(0.02, 0.03, 0.058)
        + mix(accent, vec3<f32>(0.36, 0.78, 1.0), 0.45) * (hex_lines * 0.65)
        + vec3<f32>(0.95, 0.65, 0.28) * (diamond * 0.85);

    // Near-field / focal Z radial UV warp + Laplacian band cross-modulation -> spiral-eye sigil
    let warp = 1.0 - 0.28 * resolve * exp(-r_raw * r_raw * 1.8);
    let p_w = (uv_aspect + orbit_shift) * warp;
    let r = max(length(p_w), 0.0005);
    let ang = atan2(p_w.y, p_w.x);

    let spiral = 0.5 + 0.5 * cos(ang * 3.0 - log(max(r, 0.02)) * 7.5 + time * 1.4);
    let iris_rings = (1.0 - smoothstep(0.015, 0.05, abs(r - 0.18)))
                   + (1.0 - smoothstep(0.015, 0.05, abs(r - 0.42)))
                   + (1.0 - smoothstep(0.015, 0.05, abs(r - 0.60)));
    let slit = 1.0 - smoothstep(0.08, 0.16, abs(p_w.x * 2.4) + abs(p_w.y * 0.55));
    let laplacian_band = cos(r * 30.0 - time * 1.6) * cos(ang * 12.0);
    let cross_mod = smoothstep(0.0, 0.5, 1.0 - abs(resolve - 0.5) * 2.0) * laplacian_band * 0.22;

    let cyan = vec3<f32>(0.24, 0.96, 1.0);
    let magenta = vec3<f32>(0.98, 0.36, 0.88);
    let sigil = vec3<f32>(0.016, 0.024, 0.052)
        + mix(cyan, magenta, spiral) * (0.48 * (1.0 - smoothstep(0.55, 0.85, r)))
        + cyan * (iris_rings * 0.85)
        + vec3<f32>(1.0, 0.92, 0.65) * (slit * 0.92);

    var rgb = mix(far_pattern, sigil, resolve) * mix(0.62, 1.0, lift);
    rgb = rgb + vec3<f32>(0.45, 0.92, 1.0) * max(cross_mod, 0.0) * mix(0.55, 1.0, lift);

    // Refractive caustic lens ring
    let caustic = exp(-abs(r_raw - lens_r) * 30.0) * (0.35 + 0.65 * focus) * mix(0.45, 1.0, lift);
    rgb = rgb + mix(cyan, vec3<f32>(1.0, 0.88, 0.48), 0.4) * caustic;

    return vec4<f32>(rgb, 0.96);
}

fn sample_fluid_h(ix: i32, iy: i32) -> f32 {
    let cx = clamp(ix, 0, 63);
    let cy = clamp(iy, 0, 63);
    return fluid_state[u32(cy) * 64u + u32(cx)].x;
}

fn sample_fluid_field(xz: vec2<f32>) -> vec4<f32> {
    let g = clamp((xz / 0.85 * 0.5 + 0.5) * 63.0, vec2<f32>(1.0), vec2<f32>(62.0));
    let x0 = i32(floor(g.x));
    let y0 = i32(floor(g.y));
    let f = fract(g);

    let h00 = sample_fluid_h(x0, y0);
    let h10 = sample_fluid_h(x0 + 1, y0);
    let h01 = sample_fluid_h(x0, y0 + 1);
    let h11 = sample_fluid_h(x0 + 1, y0 + 1);

    let h = mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
    let dhx = (sample_fluid_h(x0 + 1, y0) - sample_fluid_h(x0 - 1, y0)) * 0.5;
    let dhz = (sample_fluid_h(x0, y0 + 1) - sample_fluid_h(x0, y0 - 1)) * 0.5;
    let lap = sample_fluid_h(x0 - 1, y0)
            + sample_fluid_h(x0 + 1, y0)
            + sample_fluid_h(x0, y0 - 1)
            + sample_fluid_h(x0, y0 + 1)
            - 4.0 * h00;

    return vec4<f32>(h, dhx, dhz, lap);
}

fn intersect_sphere_analytic(ro: vec3<f32>, rd: vec3<f32>, center: vec3<f32>, radius: f32) -> f32 {
    let oc = ro - center;
    let b = dot(oc, rd);
    let c = dot(oc, oc) - radius * radius;
    let disc = b * b - c;
    if (disc < 0.0) {
        return -1.0;
    }
    let s = sqrt(disc);
    let t0 = -b - s;
    if (t0 > 0.001) {
        return t0;
    }
    let t1 = -b + s;
    if (t1 > 0.001) {
        return t1;
    }
    return -1.0;
}

fn eval_studio_env(rd: vec3<f32>, is_paper: bool, accent: vec3<f32>) -> vec3<f32> {
    let up_t = clamp(rd.y * 0.5 + 0.5, 0.0, 1.0);
    let softbox_a = smoothstep(0.62, 0.90, dot(rd, normalize(vec3<f32>(0.55, 0.78, 0.32))));
    let softbox_b = smoothstep(0.76, 0.96, dot(rd, normalize(vec3<f32>(-0.68, 0.52, -0.45))));
    let horizon = 1.0 - smoothstep(0.0, 0.14, abs(rd.y));

    if (is_paper) {
        let base = mix(vec3<f32>(0.10, 0.10, 0.095), vec3<f32>(0.24, 0.24, 0.23), up_t);
        let paper_panel = vec3<f32>(0.949, 0.937, 0.914);
        let orange_accent = vec3<f32>(0.839, 0.184, 0.0);
        return base + paper_panel * (softbox_a * 0.72 + horizon * 0.25) + orange_accent * (softbox_b * 0.55);
    }

    let dark_sky = mix(vec3<f32>(0.015, 0.024, 0.048), vec3<f32>(0.08, 0.16, 0.28), up_t);
    let cyan = mix(vec3<f32>(0.22, 0.94, 1.0), accent, 0.35);
    return dark_sky + cyan * (softbox_a * 0.65 + horizon * 0.22) + vec3<f32>(0.96, 0.44, 0.86) * (softbox_b * 0.45);
}

fn eval_caustic_basin_floor(hit_xz: vec2<f32>, is_paper: bool, accent: vec3<f32>) -> vec3<f32> {
    let field = sample_fluid_field(hit_xz);
    let caustic = pow(clamp(-field.w * 8.5 + 0.15, 0.0, 1.4), 1.6);

    let g = abs(fract(hit_xz * 4.70588 + 0.5) - 0.5);
    let grid_line = 1.0 - smoothstep(0.018, 0.055, min(g.x, g.y));
    let rim_fade = 1.0 - smoothstep(0.78, 0.86, max(abs(hit_xz.x), abs(hit_xz.y)));

    if (is_paper) {
        let charcoal = vec3<f32>(0.102, 0.102, 0.098);
        let cobalt = vec3<f32>(0.0, 0.267, 0.80);
        let paper_white = vec3<f32>(0.949, 0.937, 0.914);
        var col = charcoal + cobalt * (grid_line * 0.36);
        col = col + mix(cobalt, paper_white, 0.75) * (caustic * 0.95);
        return col * mix(0.45, 1.0, rim_fade);
    }

    let tank_floor = vec3<f32>(0.02, 0.036, 0.072);
    let cyan = mix(vec3<f32>(0.22, 0.94, 1.0), accent, 0.3);
    var col = tank_floor + cyan * (grid_line * 0.28 + caustic * 0.95);
    return col * mix(0.45, 1.0, rim_fade);
}

fn shade_fluid_surface(
    p: vec3<f32>,
    rd: vec3<f32>,
    sphere_c: vec3<f32>,
    sphere_r: f32,
    is_paper: bool,
    accent: vec3<f32>,
) -> vec3<f32> {
    let field = sample_fluid_field(p.xz);
    let n_wat = normalize(vec3<f32>(-field.y * 2.2, 1.0, -field.z * 2.2));
    let fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(n_wat, -rd), 0.0), 5.0);

    // 1-bounce reflection ray from water surface (reflects floating sphere + studio)
    let refl_dir = reflect(rd, n_wat);
    var refl_col = eval_studio_env(refl_dir, is_paper, accent);
    let t_r_sph = intersect_sphere_analytic(p + n_wat * 0.002, refl_dir, sphere_c, sphere_r);
    if (t_r_sph > 0.0) {
        let sp = p + n_wat * 0.002 + refl_dir * t_r_sph;
        let sn = normalize(sp - sphere_c);
        let sfres = 0.04 + 0.96 * pow(1.0 - max(dot(sn, -refl_dir), 0.0), 4.0);
        let s_env = eval_studio_env(reflect(refl_dir, sn), is_paper, accent);
        let key_d = normalize(vec3<f32>(0.6, 0.85, 0.5));
        let spec_s = pow(max(dot(sn, normalize(key_d - refl_dir)), 0.0), 48.0);
        let hi_col = select(vec3<f32>(0.3, 0.95, 1.0), vec3<f32>(0.839, 0.184, 0.0), is_paper);
        refl_col = mix(s_env * 0.55, s_env, sfres) + hi_col * (spec_s * 0.95);
    }

    // Snell refraction (IOR 1.333) onto submerged drafting floor at y = -0.34
    let eta_air_water = 0.7501875;
    let refr_dir = refract(rd, n_wat, eta_air_water);
    let refr_safe = select(refl_dir, refr_dir, dot(refr_dir, refr_dir) > 0.001);
    let t_floor = (-0.34 - p.y) / min(refr_safe.y, -0.08);
    let floor_xz = p.xz + refr_safe.xz * t_floor;
    let floor_col = eval_caustic_basin_floor(floor_xz, is_paper, accent);

    let absorb_coeff = select(
        vec3<f32>(1.55, 0.52, 0.18),
        vec3<f32>(1.75, 0.98, 0.20),
        is_paper,
    );
    let water_trans = exp(-absorb_coeff * clamp(t_floor, 0.1, 1.2) * 1.45);
    let water_tint = select(vec3<f32>(0.04, 0.22, 0.36), vec3<f32>(0.0, 0.267, 0.80), is_paper);
    let refr_col = floor_col * water_trans + water_tint * (0.28 * (1.0 - water_trans.r));

    let light_dir = normalize(vec3<f32>(0.55, 0.82, 0.45));
    let half_v = normalize(light_dir - rd);
    let spec = pow(max(dot(n_wat, half_v), 0.0), 96.0);
    let spec_col = select(vec3<f32>(0.78, 0.98, 1.0), vec3<f32>(0.949, 0.937, 0.914), is_paper);

    let edge_d = max(abs(p.x), abs(p.z));
    let rim_line = 1.0 - smoothstep(0.008, 0.025, abs(edge_d - 0.84));
    let rim_col = select(vec3<f32>(0.24, 0.94, 1.0), vec3<f32>(0.949, 0.937, 0.914), is_paper);

    return mix(refr_col, refl_col, clamp(fresnel * 1.15, 0.04, 0.92))
        + spec_col * (spec * 0.85)
        + rim_col * (rim_line * 0.45);
}

fn eval_fluid_raytrace(
    uv_aspect: vec2<f32>,
    parallax: vec2<f32>,
    time: f32,
    accent: vec3<f32>,
    theme_invert: f32,
    lift: f32,
) -> vec4<f32> {
    let is_paper = theme_invert < 0.5;
    let orbit_yaw = fx.inspect_params.x;
    let orbit_pitch = clamp(fx.inspect_params.y, -0.55, 0.95);

    let look_at = vec3<f32>(0.0, 0.04, 0.0);
    let ro_base = vec3<f32>(parallax.x * 0.16, 0.96 + parallax.y * 0.08, 1.88);
    let ro = look_at + orbit_vec3(ro_base - look_at, orbit_yaw, orbit_pitch);
    let fwd = normalize(look_at - ro);
    let up_ref = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(0.0, 0.0, -1.0), abs(fwd.y) > 0.92);
    let right = normalize(cross(fwd, up_ref));
    let up = cross(right, fwd);
    let rd = normalize(fwd * 1.68 + right * uv_aspect.x + up * uv_aspect.y);

    let sphere_c = vec3<f32>(0.0, 0.28 + 0.035 * sin(time * 1.7), 0.0);
    let sphere_r = 0.24;

    let t_sph = intersect_sphere_analytic(ro, rd, sphere_c, sphere_r);

    var t_wat = -1.0;
    if (abs(rd.y) > 0.0001) {
        let t_plane = -ro.y / rd.y;
        if (t_plane > 0.001) {
            let hw = ro + rd * t_plane;
            if (abs(hw.x) <= 0.85 && abs(hw.z) <= 0.85) {
                t_wat = t_plane;
            }
        }
    }

    let bg = select(vec3<f32>(0.022, 0.032, 0.062), vec3<f32>(0.10, 0.10, 0.095), is_paper);
    var rgb = bg;

    if (t_sph > 0.0 && (t_wat < 0.0 || t_sph < t_wat)) {
        // Floating reflective/refractive glass-chrome sphere
        let p = ro + rd * t_sph;
        let n = normalize(p - sphere_c);
        let fresnel = 0.08 + 0.92 * pow(1.0 - max(dot(n, -rd), 0.0), 4.2);

        // 1-bounce reflection onto fluid basin or studio environment
        let r_dir = reflect(rd, n);
        var refl_col = eval_studio_env(r_dir, is_paper, accent);
        if (r_dir.y < -0.001) {
            let t_rw = -p.y / r_dir.y;
            if (t_rw > 0.0) {
                let rw_hit = p + r_dir * t_rw;
                if (abs(rw_hit.x) <= 0.85 && abs(rw_hit.z) <= 0.85) {
                    refl_col = shade_fluid_surface(rw_hit, r_dir, sphere_c, sphere_r, is_paper, accent);
                }
            }
        }

        // Snell refraction (IOR 1.45) through glass sphere onto fluid/basin
        let eta_in = 1.0 / 1.45;
        let t_dir1 = refract(rd, n, eta_in);
        var refr_col = eval_studio_env(rd, is_paper, accent);
        if (dot(t_dir1, t_dir1) > 0.001) {
            let p_exit = p + t_dir1 * max(0.01, -2.0 * dot(p - sphere_c, t_dir1));
            let n_exit = -normalize(p_exit - sphere_c);
            let t_dir2_raw = refract(t_dir1, n_exit, 1.45);
            let t_dir2 = select(t_dir1, t_dir2_raw, dot(t_dir2_raw, t_dir2_raw) > 0.001);
            if (t_dir2.y < -0.001) {
                let t_tw = -p_exit.y / t_dir2.y;
                if (t_tw > 0.0) {
                    let tw_hit = p_exit + t_dir2 * t_tw;
                    if (abs(tw_hit.x) <= 0.85 && abs(tw_hit.z) <= 0.85) {
                        refr_col = shade_fluid_surface(tw_hit, t_dir2, sphere_c, sphere_r, is_paper, accent);
                    }
                }
            } else {
                refr_col = eval_studio_env(t_dir2, is_paper, accent);
            }
        }

        let key_dir = normalize(vec3<f32>(0.55, 0.85, 0.45));
        let spec = pow(max(dot(n, normalize(key_dir - rd)), 0.0), 72.0);
        let hi_col = select(vec3<f32>(0.30, 0.96, 1.0), vec3<f32>(0.839, 0.184, 0.0), is_paper);
        let rim = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
        let hi_lift = mix(0.50, 1.0, lift);
        rgb = mix(refr_col, refl_col, clamp(fresnel, 0.12, 0.94)) * mix(0.68, 1.0, lift)
            + hi_col * (spec * 0.95 + rim * 0.38) * hi_lift;
    } else if (t_wat > 0.0) {
        let p_wat = ro + rd * t_wat;
        rgb = shade_fluid_surface(p_wat, rd, sphere_c, sphere_r, is_paper, accent) * mix(0.68, 1.0, lift);
    } else {
        // Subtle horizon/ground drafting vignette around basin
        let grid_bg = abs(fract(uv_aspect * 4.0) - 0.5);
        let bg_lines = (1.0 - smoothstep(0.015, 0.04, min(grid_bg.x, grid_bg.y))) * 0.08;
        let line_col = select(vec3<f32>(0.22, 0.94, 1.0), vec3<f32>(0.949, 0.937, 0.914), is_paper);
        rgb = bg + line_col * bg_lines;
    }

    return vec4<f32>(rgb, 0.97);
}

fn grade_paper_print_plate(rgb: vec3<f32>) -> vec3<f32> {
    let ground = vec3<f32>(0.10, 0.10, 0.095);
    let paper_white = vec3<f32>(0.949, 0.937, 0.914);
    let orange = vec3<f32>(0.839, 0.184, 0.0);
    let cobalt = vec3<f32>(0.0, 0.267, 0.80);

    let luma = dot(rgb, vec3<f32>(0.299, 0.587, 0.114));
    let warm_w = smoothstep(0.04, 0.26, rgb.r - min(rgb.g, rgb.b)) * step(rgb.b * 0.95, rgb.r);
    let cool_w = smoothstep(0.05, 0.30, rgb.b - rgb.r);

    var line_col = paper_white;
    line_col = mix(line_col, mix(cobalt, paper_white, smoothstep(0.55, 0.95, luma)), cool_w * 0.72);
    line_col = mix(line_col, mix(orange, paper_white, smoothstep(0.75, 1.0, luma) * 0.35), warm_w * 0.92);

    let ink_t = smoothstep(0.045, 0.62, luma);
    return mix(ground, line_col, ink_t);
}

fn shade_standard_darkroom(rgb: vec3<f32>) -> vec3<f32> {
    let luma = dot(rgb, vec3<f32>(0.299, 0.587, 0.114));
    let max_c = max(rgb.r, max(rgb.g, rgb.b));
    let min_c = min(rgb.r, min(rgb.g, rgb.b));
    let chroma = max_c - min_c;
    let is_dark = (1.0 - smoothstep(0.28, 0.42, luma)) * (1.0 - smoothstep(0.25, 0.45, chroma));
    let is_light_paper = smoothstep(0.72, 0.86, luma) * (1.0 - smoothstep(0.08, 0.22, chroma));
    let slate_t = clamp(luma / 0.35, 0.0, 1.0);
    let darkroom_slate = mix(vec3<f32>(0.11, 0.15, 0.21), vec3<f32>(0.24, 0.31, 0.40), slate_t);
    var out_rgb = mix(rgb, darkroom_slate, is_dark);
    out_rgb = mix(out_rgb, vec3<f32>(0.09, 0.12, 0.17), is_light_paper);
    // Shift deep Paper cobalt (#0044CC) to calibrated darkroom cobalt (#3B82F6)
    let is_cobalt = smoothstep(0.45, 0.75, out_rgb.b - out_rgb.r) * (1.0 - smoothstep(0.10, 0.25, out_rgb.r));
    return mix(out_rgb, vec3<f32>(0.231, 0.510, 0.965), is_cobalt);
}

fn shade_node_finish(
    in: VsOut,
    d: f32,
    aa: f32,
    outer_mask: f32,
    theme_invert: f32,
    kind: u32,
    is_hovered: bool,
    is_selected: bool,
    isolation: f32,
    init_rgb: vec3<f32>,
    init_alpha: f32,
) -> vec4<f32> {
    var base_rgb = init_rgb;
    var base_alpha = init_alpha;

    // Z-space LiDAR shockwave pulse rim flash
    let pulse_origin = fx.pulse_params.x;
    let pulse_radius = fx.pulse_params.y;
    let pulse_intensity = fx.pulse_params.z;
    let pulse_dist = abs(abs(in.world_z_rel - pulse_origin) - pulse_radius);
    let pulse_ring = pulse_intensity * smoothstep(180.0, 0.0, pulse_dist);
    let pulse_color = select(vec3<f32>(0.839, 0.184, 0.0), vec3<f32>(0.231, 0.510, 0.965), theme_invert > 0.5);

    if (is_hovered) {
        let hover_tint = select(vec3<f32>(0.839, 0.184, 0.0), vec3<f32>(0.231, 0.510, 0.965), theme_invert > 0.5);
        base_rgb = mix(base_rgb, hover_tint, 0.14);
        base_alpha = min(base_alpha + 0.08, 1.0);
    }
    if (is_selected) {
        base_rgb = mix(base_rgb, vec3<f32>(1.0, 0.231, 0.0), 0.20);
        base_alpha = min(base_alpha + 0.12, 1.0);
    }

    var shaded_rgb = base_rgb;
    var shaded_alpha = base_alpha;
    let is_paper_plate = theme_invert < 0.5
        && kind != NODE_KIND_STANDARD
        && kind != NODE_KIND_SDF_PORTAL
        && kind != NODE_KIND_MOIRE_RETICLE;
    let effective_bw = select(in.border_width, max(in.border_width, 2.0), is_paper_plate);

    if (effective_bw > 0.0) {
        let bw = min(effective_bw, min(in.half_size.x, in.half_size.y));
        let border_mask = smoothstep(-bw - aa, -bw + aa, d);
        let base_luma = dot(base_rgb, vec3<f32>(0.299, 0.587, 0.114));
        var border_rgb = select(
            min(base_rgb * 1.45 + vec3<f32>(0.18, 0.22, 0.28), vec3<f32>(1.0)),
            base_rgb * 0.24,
            theme_invert <= 0.5 && base_luma > 0.72,
        );
        if (is_paper_plate) {
            border_rgb = vec3<f32>(0.067, 0.067, 0.067);
        } else if (theme_invert > 0.5 && kind == NODE_KIND_STANDARD) {
            border_rgb = mix(vec3<f32>(0.58, 0.639, 0.722), base_rgb * 1.4, 0.25);
        }
        if (is_hovered) {
            let h_col = select(vec3<f32>(1.0, 0.231, 0.0), vec3<f32>(0.231, 0.510, 0.965), theme_invert > 0.5);
            border_rgb = mix(border_rgb, h_col, 0.78);
        }
        if (is_selected) {
            border_rgb = mix(border_rgb, vec3<f32>(1.0, 0.231, 0.0), 0.85);
        }
        if (pulse_ring > 0.001) {
            border_rgb = mix(border_rgb, pulse_color, clamp(pulse_ring, 0.0, 0.95));
        }
        let border_alpha = max(base_alpha, 0.96);
        shaded_rgb = mix(base_rgb, border_rgb, border_mask);
        shaded_alpha = mix(base_alpha, border_alpha, border_mask);
    } else if (is_hovered || is_selected || pulse_ring > 0.001) {
        let rim = smoothstep(-3.0 - aa, -3.0 + aa, d);
        var rim_color = select(vec3<f32>(0.42, 0.92, 1.0), vec3<f32>(1.0, 0.231, 0.0), is_selected || theme_invert <= 0.5);
        if (pulse_ring > 0.001 && !is_hovered && !is_selected) {
            rim_color = pulse_color;
        }
        let rim_strength = max(select(0.0, 0.45, is_hovered || is_selected), pulse_ring * 0.75);
        shaded_rgb = mix(shaded_rgb, rim_color, rim * rim_strength);
    }

    if (pulse_ring > 0.001) {
        shaded_rgb = mix(shaded_rgb, pulse_color, pulse_ring * 0.18);
    }

    // Z-layer focus isolation (fx.inspect_params.z = focus_z_rel, fx.inspect_params.w = isolation_strength)
    if (isolation > 0.001) {
        let z_sep = smoothstep(90.0, 320.0, abs(in.world_z_rel - fx.inspect_params.z)) * isolation;
        let iso_luma = dot(shaded_rgb, vec3<f32>(0.299, 0.587, 0.114));
        let dim_rgb = mix(shaded_rgb, vec3<f32>(iso_luma) * 0.38, 0.65);
        shaded_rgb = mix(shaded_rgb, dim_rgb, z_sep);
        shaded_alpha = shaded_alpha * mix(1.0, 0.16, z_sep);
    }

    // Screen-space Bayer 8x8 + IGN stipple dither dissolve + smooth near-eye fade-out
    let far_p = camera.planes_vel_time.y;
    let near_fade = smoothstep(130.0, 340.0, in.view_dist);
    let far_vis = 1.0 - smoothstep(far_p * 0.72, far_p, in.view_dist);
    let depth_vis = near_fade * far_vis;
    let p_bayer = vec2<u32>(floor(in.clip_pos.xy)) & vec2<u32>(7u, 7u);
    let m_bayer = p_bayer.x ^ p_bayer.y;
    let b_idx = (((((p_bayer.y & 1u) << 1u) | (m_bayer & 1u)) << 4u)
              | (((((p_bayer.y >> 1u) & 1u) << 1u) | ((m_bayer >> 1u) & 1u)) << 2u))
              | ((((p_bayer.y >> 2u) & 1u) << 1u) | ((m_bayer >> 2u) & 1u));
    let bayer = (f32(b_idx) + 0.5) / 64.0;
    let ign = fract(52.9829189 * fract(dot(floor(in.clip_pos.xy), vec2<f32>(0.06711056, 0.00583715))));
    let dither = mix(bayer, ign, 0.35);
    if (depth_vis < dither) {
        discard;
    }

    let final_rgb = shaded_rgb;
    let final_alpha = shaded_alpha * outer_mask * near_fade;

    if (final_alpha < 0.005) {
        discard;
    }

    return vec4<f32>(final_rgb, final_alpha);
}

@fragment
fn fs_opaque(in: VsOut) -> @location(0) vec4<f32> {
    let theme_invert = fx.instrument_params.x;
    let effective_radius = select(in.corner_radius, 0.0, theme_invert < 0.5);
    let d = sd_rounded_box(in.local_pos, in.half_size, effective_radius);
    let aa = max(fwidth(d), 0.75);
    let uv_norm = in.local_pos / max(in.half_size, vec2<f32>(0.001, 0.001));
    let min_half = max(min(in.half_size.x, in.half_size.y), 0.001);
    let uv_aspect = in.local_pos / min_half;
    let duv_dx = dpdx(uv_aspect);
    let duv_dy = dpdy(uv_aspect);
    let outer_mask = 1.0 - smoothstep(-aa, aa * 0.25, d);
    let kind = (in.flags >> 4u) & 0xFu;
    let is_translucent = (in.color.a < 0.85)
        || (kind == NODE_KIND_SDF_PORTAL)
        || (kind == NODE_KIND_MOIRE_RETICLE);

    if (outer_mask < 0.02 || (in.flags & NODE_FLAG_PORTAL) != 0u || is_translucent) {
        discard;
    }

    let is_hovered = (in.flags & NODE_FLAG_HOVERED) != 0u;
    let is_selected = (in.flags & NODE_FLAG_SELECTED) != 0u;
    let energy = clamp(fx.fx_flags.z, 0.18, 1.0);
    let isolation = clamp(fx.inspect_params.w, 0.0, 1.0);
    let lift = max(
        mix(0.45, 1.0, smoothstep(0.18, 0.85, energy)),
        select(0.0, 1.0, is_hovered || is_selected || isolation > 0.1),
    );

    var base_rgb = in.color.rgb;
    var base_alpha = in.color.a;

    if (kind == NODE_KIND_STANDARD && theme_invert > 0.5) {
        base_rgb = shade_standard_darkroom(base_rgb);
    } else if (kind == NODE_KIND_CA_RULE110) {
        let res = eval_ca_rule110(uv_norm * 0.5 + 0.5, camera.planes_vel_time.w, in.node_id, in.color.rgb);
        base_rgb = res.rgb;
        base_alpha = res.a;
    } else if (kind == NODE_KIND_OSCILLOSCOPE) {
        let res = eval_oscilloscope(uv_aspect, camera.planes_vel_time.w, camera.planes_vel_time.z, in.node_id, in.color.rgb);
        base_rgb = res.rgb;
        base_alpha = res.a;
    } else if (kind == NODE_KIND_CATOPTRIC_CYLINDER) {
        let res = eval_catoptric_cylinder(uv_aspect, in.parallax, in.color.rgb);
        base_rgb = res.rgb;
        base_alpha = res.a;
    } else if (kind == NODE_KIND_CATOPTRIC_CONE) {
        let res = eval_catoptric_cone(uv_aspect, in.parallax, in.color.rgb);
        base_rgb = res.rgb;
        base_alpha = res.a;
    } else if (kind == NODE_KIND_HYPER_SLICE_4D) {
        let res = eval_hyper_slice_4d(uv_norm, uv_aspect, in.parallax, camera.camera_pos.z, camera.planes_vel_time.w, in.node_id, in.color.rgb);
        base_rgb = res.rgb;
        base_alpha = res.a;
    } else if (kind == NODE_KIND_HOPF_MANIFOLD) {
        let res = eval_hopf_manifold(uv_aspect, in.parallax, camera.camera_pos.z, camera.planes_vel_time.w, in.node_id, in.color.rgb);
        base_rgb = res.rgb;
        base_alpha = res.a;
    } else if (kind == NODE_KIND_DROSTE_CONFORMAL) {
        let res = eval_droste_conformal(uv_aspect, camera.camera_pos.z, camera.planes_vel_time.w, in.color.rgb);
        base_rgb = res.rgb;
        base_alpha = res.a;
    } else if (kind == NODE_KIND_LOOP_BLINN_BEZIER) {
        let res = eval_loop_blinn_bezier(uv_aspect, duv_dx, duv_dy, camera.planes_vel_time.z, camera.planes_vel_time.w, in.color.rgb);
        base_rgb = res.rgb;
        base_alpha = res.a;
    } else if (kind == NODE_KIND_LOOKING_GLASS) {
        let res = eval_looking_glass(uv_aspect, in.world_z_rel, camera.camera_pos.z, camera.planes_vel_time.w, in.color.rgb, lift);
        base_rgb = res.rgb;
        base_alpha = res.a;
    } else if (kind == NODE_KIND_FLUID_RAYTRACE) {
        let res = eval_fluid_raytrace(uv_aspect, in.parallax, camera.planes_vel_time.w, in.color.rgb, theme_invert, lift);
        base_rgb = res.rgb;
        base_alpha = res.a;
    }

    if (theme_invert < 0.5 && kind != NODE_KIND_STANDARD && kind != NODE_KIND_FLUID_RAYTRACE) {
        base_rgb = grade_paper_print_plate(base_rgb);
    }

    return shade_node_finish(in, d, aa, outer_mask, theme_invert, kind, is_hovered, is_selected, isolation, base_rgb, base_alpha);
}

@fragment
fn fs_translucent(in: VsOut) -> @location(0) vec4<f32> {
    let theme_invert = fx.instrument_params.x;
    let effective_radius = select(in.corner_radius, 0.0, theme_invert < 0.5);
    let d = sd_rounded_box(in.local_pos, in.half_size, effective_radius);
    let aa = max(fwidth(d), 0.75);
    let min_half = max(min(in.half_size.x, in.half_size.y), 0.001);
    let uv_aspect = in.local_pos / min_half;
    let outer_mask = 1.0 - smoothstep(-aa, aa * 0.25, d);
    let kind = (in.flags >> 4u) & 0xFu;
    let is_translucent = (in.color.a < 0.85)
        || (kind == NODE_KIND_SDF_PORTAL)
        || (kind == NODE_KIND_MOIRE_RETICLE);

    if (outer_mask < 0.02 || (in.flags & NODE_FLAG_PORTAL) != 0u || !is_translucent) {
        discard;
    }

    let is_hovered = (in.flags & NODE_FLAG_HOVERED) != 0u;
    let is_selected = (in.flags & NODE_FLAG_SELECTED) != 0u;
    let energy = clamp(fx.fx_flags.z, 0.18, 1.0);
    let isolation = clamp(fx.inspect_params.w, 0.0, 1.0);
    let lift = max(
        mix(0.45, 1.0, smoothstep(0.18, 0.85, energy)),
        select(0.0, 1.0, is_hovered || is_selected || isolation > 0.1),
    );

    var base_rgb = in.color.rgb;
    var base_alpha = in.color.a;

    if (kind == NODE_KIND_SDF_PORTAL) {
        let res = eval_sdf_portal(uv_aspect, in.parallax, camera.planes_vel_time.w, in.node_id, in.color.rgb, lift);
        base_rgb = res.rgb;
        base_alpha = res.a;
    } else if (kind == NODE_KIND_MOIRE_RETICLE) {
        let res = eval_moire_reticle(uv_aspect, camera.camera_pos.z, camera.planes_vel_time.w, in.node_id, in.color.rgb, theme_invert);
        base_rgb = res.rgb;
        base_alpha = res.a;
    } else if (theme_invert > 0.5) {
        base_rgb = shade_standard_darkroom(base_rgb);
    }

    return shade_node_finish(in, d, aa, outer_mask, theme_invert, kind, is_hovered, is_selected, isolation, base_rgb, base_alpha);
}

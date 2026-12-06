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

struct VortexParticle {
    pos_life: vec4<f32>,
    vel_seed: vec4<f32>,
};

@group(0) @binding(0) var<uniform> camera: CameraUniform;
@group(0) @binding(1) var<uniform> fx: FxUniform;
@group(1) @binding(0) var<storage, read> particles: array<VortexParticle>;

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) @interpolate(linear) along_dist: f32,
    @location(1) @interpolate(linear) perp_dist: f32,
    @location(2) @interpolate(flat) seg_len: f32,
    @location(3) @interpolate(flat) half_width: f32,
    @location(4) view_dist: f32,
    @location(5) color: vec4<f32>,
};

@vertex
fn vs_main(
    @builtin(vertex_index) v_idx: u32,
    @builtin(instance_index) inst_idx: u32,
) -> VsOut {
    var endpoints = array<f32, 6>(0.0, 1.0, 1.0, 0.0, 1.0, 0.0);
    var cap_signs = array<f32, 6>(-1.0, 1.0, 1.0, -1.0, 1.0, -1.0);
    var side_signs = array<f32, 6>(-1.0, -1.0, 1.0, -1.0, 1.0, 1.0);

    let particle = particles[inst_idx];
    let p = particle.pos_life.xyz;
    let vel = particle.vel_seed.xyz;
    let seed = particle.vel_seed.w;

    let scroll_vel = abs(camera.planes_vel_time.z);
    let energy = clamp(fx.fx_flags.z, 0.18, 1.0);
    let motion_t = smoothstep(0.18, 0.85, energy);
    let warp_strength = clamp(fx.pulse_params.w, 0.0, 2.0);
    let streak_time = mix(0.014, 0.036, motion_t) + clamp(scroll_vel / 2200.0, 0.0, 0.12) * (0.4 + 0.6 * warp_strength);

    let p0 = p - vel * streak_time;
    let p1 = p + vel * streak_time + vec3<f32>(0.0, 0.0, -clamp(scroll_vel * 0.02 * warp_strength, 0.0, 75.0));

    var clip0 = camera.view_proj * vec4<f32>(p0, 1.0);
    var clip1 = camera.view_proj * vec4<f32>(p1, 1.0);

    let near_p = max(camera.planes_vel_time.x, 0.05);
    let far_p = camera.planes_vel_time.y;

    var out: VsOut;
    if ((clip0.w < near_p && clip1.w < near_p) || (clip0.w > far_p && clip1.w > far_p)) {
        out.clip_pos = vec4<f32>(0.0, 0.0, 2.0, 1.0);
        out.along_dist = 0.0;
        out.perp_dist = 0.0;
        out.seg_len = 0.0;
        out.half_width = 0.0;
        out.view_dist = 0.0;
        out.color = vec4<f32>(0.0);
        return out;
    }

    if (clip0.w < near_p) {
        let t = (near_p - clip0.w) / (clip1.w - clip0.w);
        clip0 = mix(clip0, clip1, t);
    } else if (clip1.w < near_p) {
        let t = (near_p - clip1.w) / (clip0.w - clip1.w);
        clip1 = mix(clip1, clip0, t);
    }

    let viewport = max(camera.viewport_scatter.xy, vec2<f32>(1.0, 1.0));
    let scr0 = (clip0.xy / clip0.w) * 0.5 * viewport;
    let scr1 = (clip1.xy / clip1.w) * 0.5 * viewport;

    let delta = scr1 - scr0;
    let seg_len = length(delta);
    let t_dir = select(vec2<f32>(1.0, 0.0), delta / seg_len, seg_len > 0.0001);
    let n_dir = vec2<f32>(-t_dir.y, t_dir.x);

    let half_width_px = mix(0.65, 1.05, motion_t) + seed * mix(0.40, 0.75, motion_t);
    let aa_pad = 1.0;
    let total_half_px = half_width_px + aa_pad;

    let endpoint = endpoints[v_idx];
    let cap_sign = cap_signs[v_idx];
    let side_sign = side_signs[v_idx];

    let base_clip = mix(clip0, clip1, endpoint);
    let scr_offset = t_dir * (cap_sign * total_half_px) + n_dir * (side_sign * total_half_px);
    let clip_offset = scr_offset * (2.0 / viewport) * base_clip.w;

    // Palette: Graphite & International Orange ink streaks on Paper vs electric HDR cyan on Phosphor
    let pulse_origin = fx.pulse_params.x;
    let pulse_radius = fx.pulse_params.y;
    let pulse_intensity = fx.pulse_params.z;
    let dist_to_wave = abs(abs(p.z - pulse_origin) - pulse_radius);
    let wave_glow = pulse_intensity * exp(-dist_to_wave * 0.012);
    let theme_invert = fx.instrument_params.x;

    let palette_t = fract(seed * 3.17);
    let paper_dust = mix(vec3<f32>(0.067, 0.067, 0.067), vec3<f32>(1.0, 0.231, 0.0), smoothstep(0.66, 0.96, palette_t));
    let phosphor_streak = mix(vec3<f32>(0.24, 1.05, 1.42), vec3<f32>(0.78, 0.48, 1.28), palette_t);
    var rgb = select(paper_dust, phosphor_streak, theme_invert > 0.5);
    let pulse_tint = select(vec3<f32>(1.0, 0.231, 0.0), vec3<f32>(0.75, 1.35, 1.55), theme_invert > 0.5);
    rgb = mix(rgb, pulse_tint, clamp(wave_glow, 0.0, 1.0));
    let life_pulse = 0.55 + 0.45 * sin(particle.pos_life.w * 6.2831853);
    let rest_alpha = select(0.15, 0.19, theme_invert > 0.5) * life_pulse;
    let active_alpha = select(0.44, 0.58, theme_invert > 0.5) * life_pulse;
    let vel_lift = clamp(scroll_vel / 1600.0, 0.0, 1.0);
    let base_alpha = mix(rest_alpha, active_alpha, clamp(max(motion_t, vel_lift), 0.0, 1.0));
    let alpha = clamp(base_alpha + wave_glow * 0.68, 0.08, 0.94);

    out.clip_pos = vec4<f32>(base_clip.xy + clip_offset, base_clip.z, base_clip.w);
    out.along_dist = endpoint * seg_len + cap_sign * total_half_px;
    out.perp_dist = side_sign * total_half_px;
    out.seg_len = seg_len;
    out.half_width = half_width_px;
    out.view_dist = base_clip.w;
    out.color = vec4<f32>(rgb, alpha);
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let clamped_x = clamp(in.along_dist, 0.0, in.seg_len);
    let dist_to_capsule = length(vec2<f32>(in.along_dist - clamped_x, in.perp_dist)) - in.half_width;
    let aa = 1.0 - smoothstep(-0.75, 0.75, dist_to_capsule);
    if (aa < 0.005) {
        discard;
    }

    let near_p = camera.planes_vel_time.x;
    let far_p = camera.planes_vel_time.y;
    let near_fade = smoothstep(near_p, near_p + max(near_p * 2.0, 40.0), in.view_dist);
    let far_fog = smoothstep(far_p * 0.8, far_p, in.view_dist);

    let final_rgb = mix(in.color.rgb, camera.bg_color.rgb, far_fog);
    let final_alpha = in.color.a * aa * near_fade * (1.0 - far_fog);
    if (final_alpha < 0.005) {
        discard;
    }

    return vec4<f32>(final_rgb, final_alpha);
}

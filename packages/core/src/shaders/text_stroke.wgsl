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

struct StrokeGpu {
    start_focal: vec4<f32>,
    end_thickness: vec4<f32>,
    color: vec4<f32>,
    scatter_meta: vec4<f32>,
};

@group(0) @binding(0) var<uniform> camera: CameraUniform;
@group(0) @binding(1) var<uniform> fx: FxUniform;
@group(1) @binding(0) var<storage, read> strokes: array<StrokeGpu>;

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
    @location(0) @interpolate(linear) along_dist: f32,
    @location(1) @interpolate(linear) perp_dist: f32,
    @location(2) @interpolate(flat) seg_len: f32,
    @location(3) @interpolate(flat) half_width: f32,
    @location(4) view_dist: f32,
    @location(5) color: vec4<f32>,
    @location(6) @interpolate(flat) bend_px: f32,
    @location(7) @interpolate(flat) focal_dist_z: f32,
    @location(8) world_z_rel: f32,
};

@vertex
fn vs_main(
    @builtin(vertex_index) v_idx: u32,
    @builtin(instance_index) inst_idx: u32,
) -> VsOut {
    // 2 triangles forming a screen-aligned quad around the line segment:
    // (endpoint in {0, 1}, cap_sign in {-1, +1}, side_sign in {-1, +1})
    var endpoints = array<f32, 6>(0.0, 1.0, 1.0, 0.0, 1.0, 0.0);
    var cap_signs = array<f32, 6>(-1.0, 1.0, 1.0, -1.0, 1.0, -1.0);
    var side_signs = array<f32, 6>(-1.0, -1.0, 1.0, -1.0, 1.0, 1.0);

    let stroke = strokes[inst_idx];
    var p0 = stroke.start_focal.xyz;
    var p1 = stroke.end_thickness.xyz;

    let focal_z = stroke.start_focal.w;
    let scatter_strength = camera.viewport_scatter.z;
    let scroll_vel = camera.planes_vel_time.z;
    let is_anamorphic = stroke.scatter_meta.y > 0.5;
    let vel_stretch = stroke.scatter_meta.z;

    if (is_anamorphic) {
        // Eye at focal depth sits at focal_z + 600.0 looking along -Z.
        // Shifting Z by +dz moves the point closer to focal eye by dz, so inversely
        // scaling XY around camera.xy by (focal_dist - dz) / focal_dist preserves
        // exact silhouette convergence when camera.camera_pos.z == focal_z.
        let focal_dist0 = max((focal_z + 600.0) - p0.z, 80.0);
        let focal_dist1 = max((focal_z + 600.0) - p1.z, 80.0);
        let max_dz = min(focal_dist0, focal_dist1) - 80.0;
        let dz = clamp(stroke.scatter_meta.x * scatter_strength, -2000.0, max_dz);
        let vel_dz = clamp(scroll_vel * 0.025 * vel_stretch, -180.0, 180.0);

        let scale0 = (focal_dist0 - dz) / focal_dist0;
        let scale1 = (focal_dist1 - dz) / focal_dist1;
        let cam_xy = camera.camera_pos.xy;

        p0 = vec3<f32>(cam_xy + (p0.xy - cam_xy) * scale0, p0.z + dz + vel_dz * 0.5);
        p1 = vec3<f32>(cam_xy + (p1.xy - cam_xy) * scale1, p1.z + dz - vel_dz * 0.5);
    } else if (abs(vel_stretch) > 0.001) {
        p1.z = p1.z + clamp(scroll_vel * 0.015 * vel_stretch, -120.0, 120.0);
    }

    // Z-space LiDAR shockwave displacement + electric-cyan energy flash
    let mid_z = 0.5 * (p0.z + p1.z);
    let pulse_origin = fx.pulse_params.x;
    let pulse_radius = fx.pulse_params.y;
    let pulse_intensity = fx.pulse_params.z;
    let warp_strength = clamp(fx.pulse_params.w, 0.0, 2.0);
    let pulse_dist = abs(abs(mid_z - pulse_origin) - pulse_radius);
    let pulse_wave = pulse_intensity * smoothstep(180.0, 0.0, pulse_dist);
    if (pulse_wave > 0.001) {
        let dir_z = select(-1.0, 1.0, mid_z >= pulse_origin);
        let z_kick = dir_z * pulse_wave * 24.0 * warp_strength;
        p0.z = p0.z + z_kick;
        p1.z = p1.z + z_kick;
    }

    p0 = apply_thurston_metric(p0);
    p1 = apply_thurston_metric(p1);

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
        out.bend_px = 0.0;
        out.focal_dist_z = 0.0;
        out.world_z_rel = 0.0;
        return out;
    }

    // Homogeneous clip against near_p so perspective divide never flips behind eye.
    if (clip0.w < near_p) {
        let t = (near_p - clip0.w) / (clip1.w - clip0.w);
        clip0 = mix(clip0, clip1, t);
    } else if (clip1.w < near_p) {
        let t = (near_p - clip1.w) / (clip0.w - clip1.w);
        clip1 = mix(clip1, clip0, t);
    }

    let viewport = max(camera.viewport_scatter.xy, vec2<f32>(1.0, 1.0));
    let ndc0 = clip0.xy / clip0.w;
    let ndc1 = clip1.xy / clip1.w;
    let scr0 = ndc0 * 0.5 * viewport;
    let scr1 = ndc1 * 0.5 * viewport;

    let delta = scr1 - scr0;
    let seg_len = length(delta);
    let t_dir = select(vec2<f32>(1.0, 0.0), delta / seg_len, seg_len > 0.0001);
    let n_dir = vec2<f32>(-t_dir.y, t_dir.x);

    let avg_w = 0.5 * (clip0.w + clip1.w);
    let px_per_world = 0.5 * viewport.y * camera.view_proj[1][1] / max(avg_w, 1.0);
    let half_width_px = max(0.5 * stroke.end_thickness.w * px_per_world, 1.25);
    let aa_pad = 1.25;
    let cap_pad = half_width_px + aa_pad;

    // Structural Loop-Blinn quadratic Bezier elastic curve bending during scroll acceleration
    let bend_px = clamp(scroll_vel * 0.012, -26.0, 26.0)
        * clamp(seg_len / 120.0, 0.08, 1.0)
        * (0.65 + 0.35 * max(vel_stretch, 0.0));
    let pos_pad = cap_pad + max(bend_px, 0.0);
    let neg_pad = cap_pad + max(-bend_px, 0.0);

    let endpoint = endpoints[v_idx];
    let cap_sign = cap_signs[v_idx];
    let side_sign = side_signs[v_idx];
    let side_pad = select(neg_pad, pos_pad, side_sign > 0.0);

    let base_clip = mix(clip0, clip1, endpoint);
    let scr_offset = t_dir * (cap_sign * cap_pad) + n_dir * (side_sign * side_pad);
    let clip_offset = scr_offset * (2.0 / viewport) * base_clip.w;

    // Edge-only velocity chromatic aberration (zero at rest |scroll_vel| < 80.0)
    var stroke_rgb = stroke.color.rgb;
    let theme_invert = fx.instrument_params.x;
    if (theme_invert > 0.5) {
        let luma = dot(stroke_rgb, vec3<f32>(0.299, 0.587, 0.114));
        let is_dark_ink = 1.0 - smoothstep(0.18, 0.32, luma);
        stroke_rgb = mix(stroke_rgb, vec3<f32>(0.92, 0.98, 1.05) * 1.45, is_dark_ink);
        if (is_anamorphic) {
            stroke_rgb = stroke_rgb * 1.28;
        }
    } else if (is_anamorphic) {
        stroke_rgb = stroke_rgb * 1.12;
    }
    let chroma_strength = clamp(fx.fx_flags.y, 0.0, 2.0);
    let vel_t = smoothstep(80.0, 1800.0, abs(scroll_vel));
    let ndc_mid = 0.5 * (ndc0 + ndc1);
    let edge_w = smoothstep(0.35, 1.05, length(ndc_mid));
    let chroma_shift = chroma_strength * vel_t * edge_w;
    if (chroma_shift > 0.001) {
        let doppler = select(vec3<f32>(1.25, 0.42, 0.72), vec3<f32>(0.38, 1.05, 1.32), scroll_vel <= 0.0);
        stroke_rgb = mix(stroke_rgb, doppler, clamp(chroma_shift * 0.65, 0.0, 0.80));
    }
    if (pulse_wave > 0.001) {
        let pulse_tint = select(vec3<f32>(1.0, 0.231, 0.0), vec3<f32>(0.55, 1.55, 1.65), theme_invert > 0.5);
        stroke_rgb = mix(stroke_rgb, pulse_tint, clamp(pulse_wave * 0.90, 0.0, 1.0));
    }

    out.clip_pos = vec4<f32>(base_clip.xy + clip_offset, base_clip.z, base_clip.w);
    out.along_dist = endpoint * seg_len + cap_sign * cap_pad;
    out.perp_dist = side_sign * side_pad;
    out.seg_len = seg_len;
    out.half_width = half_width_px;
    out.view_dist = base_clip.w;
    out.color = vec4<f32>(stroke_rgb, clamp(stroke.color.a + pulse_wave * 0.3, 0.0, 1.0));
    out.bend_px = bend_px;
    out.focal_dist_z = abs(camera.camera_pos.z - focal_z);
    out.world_z_rel = mix(p0.z, p1.z, endpoint);
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let t = clamp(in.along_dist / max(in.seg_len, 0.001), 0.0, 1.0);
    let curve_y = 4.0 * t * (1.0 - t) * in.bend_px;
    let slope = 4.0 * (1.0 - 2.0 * t) * in.bend_px / max(in.seg_len, 1.0);
    let cos_corr = inverseSqrt(1.0 + slope * slope);

    let clamped_x = clamp(in.along_dist, 0.0, in.seg_len);
    let dx = in.along_dist - clamped_x;
    let dy = (in.perp_dist - curve_y) * select(1.0, cos_corr, in.along_dist >= 0.0 && in.along_dist <= in.seg_len);
    let dist = length(vec2<f32>(dx, dy)) - in.half_width;
    let aa = max(fwidth(dist), 0.75);
    let alpha_aa = 1.0 - smoothstep(-aa * 0.65, aa * 0.65, dist);

    if (alpha_aa < 0.005) {
        discard;
    }

    // Screen-space Bayer 8x8 + IGN stipple dither dissolve
    let near_p = camera.planes_vel_time.x;
    let far_p = camera.planes_vel_time.y;
    let near_fade = smoothstep(near_p, near_p + max(near_p * 2.0, 40.0), in.view_dist);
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
    if (in.focal_dist_z >= 520.0 && depth_vis < dither) {
        discard;
    }

    var final_rgb = in.color.rgb;
    var final_alpha = in.color.a * alpha_aa;

    // Z-Layer Focus Isolation
    let iso_strength = clamp(fx.inspect_params.w, 0.0, 1.0);
    if (iso_strength > 0.01) {
        let z_sep = smoothstep(90.0, 320.0, abs(in.world_z_rel - fx.inspect_params.z)) * iso_strength;
        let iso_luma = dot(final_rgb, vec3<f32>(0.299, 0.587, 0.114));
        final_rgb = mix(final_rgb, vec3<f32>(iso_luma), z_sep * 0.72);
        final_alpha = final_alpha * (1.0 - z_sep * 0.68);
    }

    if (final_alpha < 0.005) {
        discard;
    }

    return vec4<f32>(final_rgb, final_alpha);
}

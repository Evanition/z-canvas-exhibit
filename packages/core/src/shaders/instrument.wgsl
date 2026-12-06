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

@group(0) @binding(0) var<uniform> camera: CameraUniform;
@group(0) @binding(1) var<uniform> fx: FxUniform;
@group(1) @binding(0) var<storage, read> fluid_state: array<vec2<f32>>;

fn sample_fluid_h(ix: i32, iy: i32) -> f32 {
    let cx = clamp(ix, 0, 63);
    let cy = clamp(iy, 0, 63);
    return fluid_state[u32(cy) * 64u + u32(cx)].x;
}

fn bspline_weights(t: f32) -> vec4<f32> {
    let inv = 1.0 - t;
    let w0 = (inv * inv * inv) / 6.0;
    let w1 = (3.0 * t * t * t - 6.0 * t * t + 4.0) / 6.0;
    let w2 = (-3.0 * t * t * t + 3.0 * t * t + 3.0 * t + 1.0) / 6.0;
    let w3 = (t * t * t) / 6.0;
    return vec4<f32>(w0, w1, w2, w3);
}

fn sample_fluid_bspline(uv: vec2<f32>) -> f32 {
    let g = clamp((uv * 0.5 + 0.5) * 63.0, vec2<f32>(1.0), vec2<f32>(62.0));
    let ix = i32(floor(g.x));
    let iy = i32(floor(g.y));
    let f = fract(g);
    let wx = bspline_weights(f.x);
    let wy = bspline_weights(f.y);

    var sum = 0.0;
    for (var dy: i32 = -1; dy <= 2; dy = dy + 1) {
        let wy_i = wy[dy + 1];
        var row = 0.0;
        for (var dx: i32 = -1; dx <= 2; dx = dx + 1) {
            row = row + sample_fluid_h(ix + dx, iy + dy) * wx[dx + 1];
        }
        sum = sum + row * wy_i;
    }
    return sum;
}

fn sample_fluid_field(uv: vec2<f32>) -> vec4<f32> {
    let eps = 2.0 / 63.0;
    let hc = sample_fluid_bspline(uv);
    let hl = sample_fluid_bspline(uv - vec2<f32>(eps, 0.0));
    let hr = sample_fluid_bspline(uv + vec2<f32>(eps, 0.0));
    let hd = sample_fluid_bspline(uv - vec2<f32>(0.0, eps));
    let hu = sample_fluid_bspline(uv + vec2<f32>(0.0, eps));

    let dhx = (hr - hl) * 0.5;
    let dhy = (hu - hd) * 0.5;
    let lap = hl + hr + hd + hu - 4.0 * hc;

    return vec4<f32>(hc, dhx, dhy, lap);
}

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) v_idx: u32) -> VsOut {
    var pos = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>( 3.0, -1.0),
        vec2<f32>(-1.0,  3.0),
    );
    var out: VsOut;
    out.clip_pos = vec4<f32>(pos[v_idx], 0.0, 1.0);
    return out;
}

@fragment
fn fs_main(@builtin(position) frag_coord: vec4<f32>) -> @location(0) vec4<f32> {
    let dpr = max(camera.viewport_scatter.w, 1.0);
    let phys_size = max(camera.viewport_scatter.xy * dpr, vec2<f32>(1.0, 1.0));
    let px = frag_coord.xy;

    let theme_invert = fx.instrument_params.x;
    let detent_lock = clamp(fx.instrument_params.y, 0.0, 1.0);
    let hover_active = clamp(fx.instrument_params.z, 0.0, 1.0);
    let energy = clamp(fx.fx_flags.z, 0.18, 1.0);
    let motion_t = smoothstep(0.18, 0.85, energy);
    let vel_t = smoothstep(80.0, 2000.0, abs(camera.planes_vel_time.z));
    let pulse_i = clamp(fx.pulse_params.z, 0.0, 1.0);

    let ink = select(vec3<f32>(0.067, 0.067, 0.067), vec3<f32>(0.86, 0.94, 1.0) * 1.35, theme_invert > 0.5);
    let orange = vec3<f32>(1.0, 0.231, 0.0) * select(1.0, 1.28, theme_invert > 0.5);

    var out_rgb = vec3<f32>(0.0);
    var out_alpha = 0.0;

    // 0. Smooth Global Snell-Refracted Optical Caustics (quiet at rest, alive in motion)
    let uv_vp = (px / phys_size) * 2.0 - 1.0;
    let field = sample_fluid_field(uv_vp);
    let grad_mag = length(vec2<f32>(field.y, field.z));
    let caustic_focus = smoothstep(0.0025, 0.042, max(0.0, -field.w));
    let wave_energy = smoothstep(0.002, 0.032, abs(field.x) + grad_mag * 1.8);
    let soft_wave = pow(0.5 + 0.5 * sin(field.x * 11.0), 2.2) * wave_energy;
    let crest_glint = smoothstep(0.012, 0.065, grad_mag) * (0.4 + 0.6 * pulse_i);
    let raw_caustic = clamp(caustic_focus * 0.68 + soft_wave * 0.42 + crest_glint * 0.34, 0.0, 1.0);
    if (raw_caustic > 0.005) {
        let cobalt_paper = vec3<f32>(0.0, 0.267, 0.80);
        let orange_paper = vec3<f32>(0.839, 0.184, 0.0);
        let caustic_paper = mix(cobalt_paper, orange_paper, clamp(crest_glint * 1.25, 0.0, 0.72));
        let caustic_phosphor = mix(vec3<f32>(0.18, 0.68, 1.0), vec3<f32>(0.36, 0.96, 1.0), clamp(caustic_focus, 0.0, 1.0));
        let max_fluid_a = mix(select(0.038, 0.046, theme_invert > 0.5), select(0.125, 0.145, theme_invert > 0.5), clamp(max(motion_t, pulse_i), 0.0, 1.0));
        out_rgb = select(caustic_paper, caustic_phosphor, theme_invert > 0.5);
        out_alpha = clamp(raw_caustic * max_fluid_a, 0.0, max_fluid_a);
    }

    // 1. Center Focal Reticle / Aperture Ring (whisper-quiet at rest, fades up on scroll/hover)
    let c = px - 0.5 * phys_size;
    let r = length(c);
    let ring_r = (22.0 - 9.0 * detent_lock + 10.0 * hover_active) * dpr;
    let ring_d = abs(r - ring_r);
    let seg_gap = step(2.5 * dpr, min(abs(c.x), abs(c.y)));
    let ring_cov = (1.0 - smoothstep(0.45 * dpr, 1.1 * dpr, ring_d)) * seg_gap;

    let cross_v = (1.0 - smoothstep(0.4 * dpr, 0.95 * dpr, abs(c.x)))
                * step(4.5 * dpr, abs(c.y)) * (1.0 - step(12.5 * dpr, abs(c.y)));
    let cross_h = (1.0 - smoothstep(0.4 * dpr, 0.95 * dpr, abs(c.y)))
                * step(4.5 * dpr, abs(c.x)) * (1.0 - step(12.5 * dpr, abs(c.x)));
    let reticle_cov = max(ring_cov, max(cross_v, cross_h));
    let inst_lift = clamp(max(motion_t, max(hover_active * 0.9, detent_lock * motion_t)), 0.0, 1.0);

    if (reticle_cov > 0.005) {
        let reticle_col = mix(ink, orange, detent_lock * 0.92);
        let reticle_a = reticle_cov * mix(0.18, 0.82, inst_lift);
        out_rgb = mix(out_rgb, reticle_col, clamp(reticle_a / max(reticle_a + out_alpha * (1.0 - reticle_a), 0.001), 0.0, 1.0));
        out_alpha = reticle_a + out_alpha * (1.0 - reticle_a);
    }

    // 2. Right-Edge Vernier Depth Gauge
    let from_right = phys_size.x - px.x;
    if (from_right >= 0.0 && from_right <= 44.0 * dpr && abs(c.y) <= phys_size.y * 0.42) {
        let z_px = camera.camera_pos.z - c.y / (0.14 * dpr);

        // Minor 100-unit & major 500-unit caliper ticks
        let tick_minor_d = abs(fract(z_px / 100.0 + 0.5) - 0.5) * (100.0 * 0.14 * dpr);
        let tick_major_d = abs(fract(z_px / 500.0 + 0.5) - 0.5) * (500.0 * 0.14 * dpr);

        let in_minor = step(from_right, 8.0 * dpr) * step(2.0 * dpr, from_right);
        let in_major = step(from_right, 15.0 * dpr) * step(2.0 * dpr, from_right);
        let minor_cov = (1.0 - smoothstep(0.4 * dpr, 0.95 * dpr, tick_minor_d)) * in_minor;
        let major_cov = (1.0 - smoothstep(0.4 * dpr, 0.95 * dpr, tick_major_d)) * in_major;

        // Chamber focal-plane index ticks in International Orange (#FF3B00)
        var detents = array<f32, 8>(0.0, -1050.0, -2000.0, -3100.0, -4200.0, -5900.0, -6800.0, -8800.0);
        var min_det_px = 1e6;
        for (var i: i32 = 0; i < 8; i = i + 1) {
            min_det_px = min(min_det_px, abs(z_px - detents[i]) * (0.14 * dpr));
        }
        let in_detent = step(from_right, 24.0 * dpr) * step(2.0 * dpr, from_right);
        let detent_cov = (1.0 - smoothstep(0.5 * dpr, 1.2 * dpr, min_det_px)) * in_detent;

        // Fixed center Vernier hairline pointer
        let pointer_cov = (1.0 - smoothstep(0.45 * dpr, 1.15 * dpr, abs(c.y)))
                        * step(from_right, 28.0 * dpr) * step(2.0 * dpr, from_right);

        let edge_fade = 1.0 - smoothstep(phys_size.y * 0.34, phys_size.y * 0.42, abs(c.y));
        let ruler_cov = max(minor_cov * 0.45, major_cov * 0.85) * edge_fade;
        let accent_cov = max(detent_cov * edge_fade, pointer_cov);

        if (accent_cov > 0.005 || ruler_cov > 0.005) {
            let gauge_col = select(ink, orange, accent_cov > ruler_cov * 0.7);
            let gauge_raw = max(ruler_cov * 0.52, accent_cov);
            let gauge_a = gauge_raw * mix(0.20, 0.84, inst_lift);
            if (gauge_a > out_alpha) {
                out_rgb = gauge_col;
                out_alpha = gauge_a;
            }
        }
    }

    // 3. Edge-Only Velocity Chromatic Dispersion Halo (zero at rest)
    let chroma_strength = clamp(fx.fx_flags.y, 0.0, 2.0);
    let edge_ndc = length(c / (0.5 * phys_size));
    let edge_halo = smoothstep(0.62, 1.28, edge_ndc) * vel_t * chroma_strength;
    if (edge_halo > 0.005) {
        let fringe = select(vec3<f32>(0.84, 0.22, 0.02), vec3<f32>(0.18, 0.62, 1.15), camera.planes_vel_time.z <= 0.0);
        let halo_a = clamp(edge_halo * 0.22, 0.0, 0.28);
        out_rgb = mix(out_rgb, fringe, select(0.5, 1.0, out_alpha < 0.01));
        out_alpha = max(out_alpha, halo_a);
    }

    if (out_alpha < 0.004) {
        discard;
    }

    return vec4<f32>(out_rgb, out_alpha);
}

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

struct BitpackGlyphGpu {
    pos_size: vec4<f32>,
    color: vec4<f32>,
    glyph_meta: vec4<u32>,
};

const GLYPH_FLAG_VISIBLE: u32 = 1u;
const GLYPH_FLAG_ACCENT: u32 = 2u;

// 5x6 bitpacked font table matching `packages/core/src/font_data.rs` (`BITPACK_FONT_64`).
// Bit layout: px in 0..5 (left->right), py in 0..6 (top->bottom), bit = py * 5u + px.
var<private> BITPACK_FONT_64: array<u32, 64> = array<u32, 64>(
    0x00000000u, 0x231fc62eu, 0x1f18be2fu, 0x3c10843eu,
    0x1f18c62fu, 0x3e10bc3fu, 0x0210bc3fu, 0x3d1e843eu,
    0x2318fe31u, 0x3e42109fu, 0x0c94211cu, 0x23149d31u,
    0x3e108421u, 0x2318d771u, 0x231cd671u, 0x1d18c62eu,
    0x0217c62fu, 0x2c9ac62eu, 0x2297c62fu, 0x1f08383eu,
    0x0842109fu, 0x1d18c631u, 0x08a8c631u, 0x23bac631u,
    0x22a21151u, 0x08421151u, 0x3e11111fu, 0x1d3ad72eu,
    0x1c4210c4u, 0x3e22222eu, 0x1f083a0fu, 0x108fa529u,
    0x1f083c3fu, 0x1d18bc2eu, 0x0842221fu, 0x1d18ba2eu,
    0x1d0f462eu, 0x0c600000u, 0x04460000u, 0x0c6018c0u,
    0x044018c0u, 0x00007c00u, 0x3e000000u, 0x02221110u,
    0x20821041u, 0x084f9080u, 0x000f83e0u, 0x01577dd5u,
    0x15f52beau, 0x1c1af62eu, 0x08021084u, 0x0802222eu,
    0x10410888u, 0x04442082u, 0x1c21084eu, 0x1c84210eu,
    0x30420898u, 0x06422083u, 0x00820888u, 0x00222082u,
    0x33a21173u, 0x2d149926u, 0x00000884u, 0x08421084u,
);

@group(0) @binding(0) var<uniform> camera: CameraUniform;
@group(0) @binding(1) var<uniform> fx: FxUniform;
@group(1) @binding(0) var<storage, read> glyphs: array<BitpackGlyphGpu>;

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
    @location(0) uv: vec2<f32>,
    @location(1) color: vec4<f32>,
    @location(2) glyph_z: f32,
    @location(3) view_dist: f32,
    @location(4) @interpolate(flat) char_index: u32,
    @location(5) @interpolate(flat) decrypt_threshold_bits: u32,
    @location(6) @interpolate(flat) hash_seed: u32,
    @location(7) @interpolate(flat) flags: u32,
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

    let glyph = glyphs[inst_idx];
    let flags = glyph.glyph_meta.w;

    var out: VsOut;
    if ((flags & GLYPH_FLAG_VISIBLE) == 0u || glyph.pos_size.w <= 0.0) {
        out.clip_pos = vec4<f32>(0.0, 0.0, 2.0, 1.0);
        out.uv = vec2<f32>(0.0);
        out.color = vec4<f32>(0.0);
        out.glyph_z = 0.0;
        out.view_dist = 0.0;
        out.char_index = 0u;
        out.decrypt_threshold_bits = 0u;
        out.hash_seed = 0u;
        out.flags = 0u;
        return out;
    }

    let c = corners[v_idx];
    let scale = glyph.pos_size.w;
    // Half-width = 0.4167 * scale (5/6 aspect), half-height = 0.5 * scale.
    let offset = vec2<f32>(c.x * 2.0 * 0.4167 * scale, c.y * scale);
    let world_pos = apply_thurston_metric(glyph.pos_size.xyz + vec3<f32>(offset, 0.0));
    let clip_pos = camera.view_proj * vec4<f32>(world_pos, 1.0);

    let near_p = camera.planes_vel_time.x;
    let far_p = camera.planes_vel_time.y;
    if (clip_pos.w < near_p || clip_pos.w > far_p) {
        out.clip_pos = vec4<f32>(0.0, 0.0, 2.0, 1.0);
        out.uv = vec2<f32>(0.0);
        out.color = vec4<f32>(0.0);
        out.glyph_z = 0.0;
        out.view_dist = 0.0;
        out.char_index = 0u;
        out.decrypt_threshold_bits = 0u;
        out.hash_seed = 0u;
        out.flags = 0u;
        return out;
    }

    out.clip_pos = clip_pos;
    // uv.x: 0 (left) -> 1 (right); uv.y: 0 (top, +Y) -> 1 (bottom, -Y)
    out.uv = vec2<f32>(c.x + 0.5, 0.5 - c.y);
    out.color = glyph.color;
    out.glyph_z = glyph.pos_size.z;
    out.view_dist = clip_pos.w;
    out.char_index = glyph.glyph_meta.x;
    out.decrypt_threshold_bits = glyph.glyph_meta.y;
    out.hash_seed = glyph.glyph_meta.z;
    out.flags = flags;
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    // Compute fwidth(in.uv) in uniform control flow for zoom/DPI-invariant cell AA
    let uv_fw = fwidth(in.uv) * vec2<f32>(5.0, 6.0);
    let cell_aa = clamp(max(uv_fw.x, uv_fw.y) * 0.65, 0.04, 0.22);

    if (in.char_index == 0u) {
        discard;
    }

    let px = min(u32(floor(clamp(in.uv.x, 0.0, 0.9999) * 5.0)), 4u);
    let py = min(u32(floor(clamp(in.uv.y, 0.0, 0.9999) * 6.0)), 5u);
    let bit_idx = py * 5u + px;

    var mask = BITPACK_FONT_64[min(in.char_index, 63u)];

    let dist_z = abs(in.glyph_z - camera.camera_pos.z);
    let norm_dist = clamp(dist_z / 1400.0, 0.0, 1.0);
    let decrypt_threshold = bitcast<f32>(in.decrypt_threshold_bits);
    let is_encrypted = (dist_z > 620.0) && (norm_dist > decrypt_threshold);

    // Z-space LiDAR shockwave shimmer & luminosity flash
    let pulse_dist = abs(abs(in.glyph_z - fx.pulse_params.x) - fx.pulse_params.y);
    let pulse_wave = fx.pulse_params.z * smoothstep(180.0, 0.0, pulse_dist);

    if (is_encrypted) {
        let quantized_time = u32(floor(camera.planes_vel_time.w * 7.5));
        let dist_bits = u32(floor(norm_dist * 32.0));
        var h = in.hash_seed ^ (quantized_time * 0x9e3779b9u) ^ (dist_bits * 0x85ebca6bu);
        h = (h ^ (h >> 16u)) * 0x7feb352du;
        h = (h ^ (h >> 15u)) * 0x846ca68bu;
        h = h ^ (h >> 16u);
        mask = (mask ^ h) & 0x3fffffffu;
    } else if (pulse_wave > 0.35) {
        let wave_step = u32(floor(fx.pulse_params.y * 0.06));
        var ph = in.hash_seed ^ (wave_step * 0x9e3779b9u);
        ph = (ph ^ (ph >> 16u)) * 0x7feb352du;
        mask = (mask ^ (ph & 0x0a5294a5u)) & 0x3fffffffu;
    }

    if (((mask >> bit_idx) & 1u) == 0u) {
        discard;
    }

    // Crisp LED-like subcell framing with fwidth()-derived anti-aliased edge
    let cell_uv = fract(in.uv * vec2<f32>(5.0, 6.0));
    let edge = min(min(cell_uv.x, 1.0 - cell_uv.x), min(cell_uv.y, 1.0 - cell_uv.y));
    let cell_alpha = smoothstep(0.02, 0.02 + cell_aa, edge);
    if (cell_alpha < 0.02) {
        discard;
    }

    var glyph_rgb = in.color.rgb;
    let theme_invert = fx.instrument_params.x;
    if (theme_invert > 0.5) {
        let luma = dot(glyph_rgb, vec3<f32>(0.299, 0.587, 0.114));
        let is_dark_ink = 1.0 - smoothstep(0.18, 0.32, luma);
        glyph_rgb = mix(glyph_rgb, vec3<f32>(0.92, 0.98, 1.05) * 1.45, is_dark_ink);
    } else {
        let luma = dot(glyph_rgb, vec3<f32>(0.299, 0.587, 0.114));
        let max_c = max(glyph_rgb.r, max(glyph_rgb.g, glyph_rgb.b));
        let min_c = min(glyph_rgb.r, min(glyph_rgb.g, glyph_rgb.b));
        if (luma < 0.78 && (max_c - min_c) < 0.35) {
            glyph_rgb = vec3<f32>(0.067, 0.067, 0.067);
        }
    }
    if (is_encrypted) {
        let enc_tint = select(vec3<f32>(1.0, 0.231, 0.0), vec3<f32>(0.42, 1.15, 1.32), theme_invert > 0.5);
        glyph_rgb = mix(glyph_rgb, enc_tint, 0.34);
    } else if ((in.flags & GLYPH_FLAG_ACCENT) != 0u) {
        glyph_rgb = glyph_rgb * select(1.05, 1.35, theme_invert > 0.5);
    }

    if (pulse_wave > 0.001) {
        let pulse_tint = select(vec3<f32>(1.0, 0.231, 0.0), vec3<f32>(0.62, 1.52, 1.62), theme_invert > 0.5);
        glyph_rgb = mix(glyph_rgb, pulse_tint, clamp(pulse_wave * 0.88, 0.0, 1.0));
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
    if (dist_z >= 620.0 && depth_vis < dither) {
        discard;
    }

    var final_rgb = glyph_rgb;
    var final_alpha = clamp(in.color.a + pulse_wave * 0.25, 0.0, 1.0) * cell_alpha;

    // Z-Layer Focus Isolation
    let iso_strength = clamp(fx.inspect_params.w, 0.0, 1.0);
    if (iso_strength > 0.01) {
        let z_sep = smoothstep(90.0, 320.0, abs(in.glyph_z - fx.inspect_params.z)) * iso_strength;
        let iso_luma = dot(final_rgb, vec3<f32>(0.299, 0.587, 0.114));
        final_rgb = mix(final_rgb, vec3<f32>(iso_luma), z_sep * 0.72);
        final_alpha = final_alpha * (1.0 - z_sep * 0.68);
    }

    if (final_alpha < 0.005) {
        discard;
    }

    return vec4<f32>(final_rgb, final_alpha);
}

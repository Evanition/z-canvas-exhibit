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
@group(1) @binding(0) var<storage, read> fluid_in: array<vec2<f32>>;
@group(1) @binding(1) var<storage, read_write> fluid_out: array<vec2<f32>>;

const FLUID_SIZE: u32 = 64u;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= FLUID_SIZE || gid.y >= FLUID_SIZE) {
        return;
    }

    let idx = gid.y * FLUID_SIZE + gid.x;

    // Zero Dirichlet boundary on the outer 1-cell border
    if (gid.x == 0u || gid.x == FLUID_SIZE - 1u || gid.y == 0u || gid.y == FLUID_SIZE - 1u) {
        fluid_out[idx] = vec2<f32>(0.0, 0.0);
        return;
    }

    let c = fluid_in[idx];
    let h_l = fluid_in[idx - 1u].x;
    let h_r = fluid_in[idx + 1u].x;
    let h_d = fluid_in[idx - FLUID_SIZE].x;
    let h_u = fluid_in[idx + FLUID_SIZE].x;

    let lap = h_l + h_r + h_d + h_u - 4.0 * c.x;
    var vel = (c.y + lap * 0.16) * 0.985;

    let uv = vec2<f32>(f32(gid.x), f32(gid.y)) / 63.0 * 2.0 - 1.0;
    let time = camera.planes_vel_time.w;

    // Subtle continuous dual-emitter capillary waves (serene at rest)
    let e1 = vec2<f32>(0.42 * cos(time * 0.85), 0.42 * sin(time * 1.05));
    let e2 = vec2<f32>(-0.38 * sin(time * 0.72), 0.36 * cos(time * 0.81));
    let d1 = length(uv - e1);
    let d2 = length(uv - e2);
    vel = vel + sin(time * 4.2) * 0.010 * exp(-d1 * d1 * 65.0);
    vel = vel + cos(time * 3.6) * 0.0085 * exp(-d2 * d2 * 65.0);

    // Cursor-wake ripples from pointer parallax (camera.camera_pos.xy) + hover state
    let ptr_uv = clamp(
        vec2<f32>(camera.camera_pos.x / 36.0, camera.camera_pos.y / 26.0) * 0.72,
        vec2<f32>(-0.82),
        vec2<f32>(0.82),
    );
    let ptr_mag = clamp(length(camera.camera_pos.xy) / 28.0, 0.0, 1.0);
    let hover_boost = clamp(fx.instrument_params.z, 0.0, 1.0);
    if (ptr_mag > 0.04 || hover_boost > 0.05) {
        let d_ptr = length(uv - ptr_uv);
        let wake_amp = 0.014 * ptr_mag + 0.016 * hover_boost;
        vel = vel + wake_amp * sin(time * 7.2 + d_ptr * 10.0) * exp(-d_ptr * d_ptr * 50.0);
    }

    // Scroll velocity wake ripple
    let vel_norm = clamp(abs(camera.planes_vel_time.z) / 1400.0, 0.0, 1.0);
    if (vel_norm > 0.02) {
        let wake_y = fract(time * 0.55) * 1.4 - 0.7;
        let d_wake = length(uv - vec2<f32>(0.0, wake_y));
        vel = vel + vel_norm * 0.032 * sin(time * 14.0) * exp(-d_wake * d_wake * 36.0);
    }

    // Sonar Ping stone-drop impulse + expanding ring (fx.pulse_params)
    let pulse_i = fx.pulse_params.z;
    if (pulse_i > 0.06) {
        let stone_d = length(uv);
        let drop_env = smoothstep(260.0, 20.0, fx.pulse_params.y) * pulse_i;
        let ring_r = clamp(fx.pulse_params.y / 1400.0, 0.05, 0.92);
        let ring_band = exp(-pow(stone_d - ring_r, 2.0) * 120.0);
        vel = vel - drop_env * 0.11 * exp(-stone_d * stone_d * 55.0);
        vel = vel + pulse_i * 0.022 * sin(time * 12.0) * ring_band;
    }

    // 3D Drag-Orbit gentle basin stir (fx.inspect_params.xy)
    let stir_mag = clamp(length(fx.inspect_params.xy) * 0.35, 0.0, 1.0);
    if (stir_mag > 0.02) {
        let stir_pos = clamp(
            vec2<f32>(sin(fx.inspect_params.x), sin(fx.inspect_params.y)) * 0.52,
            vec2<f32>(-0.65),
            vec2<f32>(0.65),
        );
        let d_stir = length(uv - stir_pos);
        vel = vel + stir_mag * 0.024 * cos(time * 6.0) * exp(-d_stir * d_stir * 48.0);
    }

    let h_next = clamp(c.x + vel, -1.0, 1.0);
    fluid_out[idx] = vec2<f32>(h_next, clamp(vel, -0.5, 0.5));
}

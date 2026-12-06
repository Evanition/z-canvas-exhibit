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
@group(1) @binding(0) var<storage, read_write> particles: array<VortexParticle>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    if (idx >= arrayLength(&particles)) {
        return;
    }

    var particle = particles[idx];
    var p = particle.pos_life.xyz;
    let seed = particle.vel_seed.w;

    let time = camera.planes_vel_time.w * 0.45;
    let scroll_vel = camera.planes_vel_time.z;
    let far_plane = max(camera.planes_vel_time.y, 600.0);
    let cam_xy = camera.camera_pos.xy;

    // 3D trigonometric curl-vortex field: curl(sin/cos potential)
    let freq = 0.0022;
    let fx_p = p.x * freq;
    let fy_p = p.y * freq;
    let fz_p = p.z * freq;

    let curl = vec3<f32>(
        -sin(fx_p + time) * sin(fy_p) - cos(fz_p - time) * cos(fx_p),
        -sin(fy_p + time) * sin(fz_p) - cos(fx_p + time) * cos(fy_p),
        -sin(fz_p - time) * sin(fx_p) - cos(fy_p + time) * cos(fz_p),
    );

    let energy = clamp(fx.fx_flags.z, 0.18, 1.0);
    let rel_xy = p.xy - cam_xy;
    let swirl = vec3<f32>(-rel_xy.y, rel_xy.x, 0.0) * 0.14;
    let vel_boost = (0.55 + 0.65 * energy) + clamp(abs(scroll_vel) / 1400.0, 0.0, 2.2);
    var vel = curl * (95.0 * vel_boost) + swirl;

    // Gentle drift along Z when scrolling fast
    vel.z = vel.z - clamp(scroll_vel * 0.12, -320.0, 320.0);

    // LiDAR shockwave excitation
    let pulse_origin = fx.pulse_params.x;
    let pulse_radius = fx.pulse_params.y;
    let pulse_intensity = fx.pulse_params.z;
    if (pulse_intensity > 0.001) {
        let dist_to_wave = abs(abs(p.z - pulse_origin) - pulse_radius);
        let wave_hit = pulse_intensity * exp(-dist_to_wave * 0.01);
        let raw_rad = vec3<f32>(rel_xy, (p.z - pulse_origin) * 0.35);
        let rad_len = length(raw_rad);
        let radial = select(vec3<f32>(0.0, 0.0, 1.0), raw_rad / rad_len, rad_len > 0.001);
        vel = vel + radial * (wave_hit * 460.0);
    }

    let dt = 0.016;
    p = p + vel * dt;

    // Seamlessly wrap Z into [camera_z - far_plane, camera_z + 550.0]
    let z_min = camera.camera_pos.z - far_plane;
    let z_max = camera.camera_pos.z + 550.0;
    let z_span = max(z_max - z_min, 100.0);
    if (p.z < z_min) {
        p.z = p.z + z_span * ceil((z_min - p.z) / z_span);
    } else if (p.z > z_max) {
        p.z = p.z - z_span * ceil((p.z - z_max) / z_span);
    }

    // Keep XY softly wrapped around active camera corridor
    let half_w = 1250.0;
    let half_h = 850.0;
    let dx = p.x - cam_xy.x;
    let dy = p.y - cam_xy.y;
    if (dx < -half_w) {
        p.x = p.x + 2.0 * half_w;
    } else if (dx > half_w) {
        p.x = p.x - 2.0 * half_w;
    }
    if (dy < -half_h) {
        p.y = p.y + 2.0 * half_h;
    } else if (dy > half_h) {
        p.y = p.y - 2.0 * half_h;
    }

    let life = fract(particle.pos_life.w + dt * (0.2 + seed * 0.15));
    particle.pos_life = vec4<f32>(p, life);
    particle.vel_seed = vec4<f32>(vel, seed);
    particles[idx] = particle;
}

//! Floating-origin Z-camera with critically damped spring-damper inertia and cubic fly-to easing.

use crate::types::CameraUniform;

/// Distance from `origin_shift` before re-centering `origin_shift = camera_z`.
pub const ORIGIN_SHIFT_THRESHOLD: f64 = 50_000.0;

/// Eye stands `+600` world units behind the focal plane (`z = camera_z`), looking toward `-Z`.
pub const EYE_FOCAL_OFFSET: f64 = 600.0;

/// Default vertical field of view in degrees (resting Vertigo Optics baseline).
pub const DEFAULT_FOV_Y_DEG: f32 = 46.0;

/// Minimum guaranteed world half-width at focal distance `600.0` across desktop and portrait viewports.
pub const SAFE_HALF_WIDTH: f32 = 310.0;

/// Chamber focal-plane depths for magnetic detent capture & Vernier gauge ticks.
pub const CHAMBER_DETENTS: [f64; 8] = [
    0.0, -1050.0, -2000.0, -3100.0, -4200.0, -5900.0, -6800.0, -8800.0,
];

/// Lower Z bound for user free-scroll clamping.
pub const Z_SCROLL_MIN: f64 = -8_950.0;

/// Upper Z bound for user free-scroll clamping.
pub const Z_SCROLL_MAX: f64 = 0.0;

#[derive(Clone, Debug)]
struct FlightState {
    start_x: f64,
    start_y: f64,
    start_z: f64,
    end_x: f64,
    end_y: f64,
    end_z: f64,
    elapsed_ms: f64,
    duration_ms: f32,
}

#[inline]
fn step_critically_damped(current: &mut f64, vel: &mut f64, target: f64, omega: f64, dt: f64) {
    let exp = (-omega * dt).exp();
    let delta = *current - target;
    let temp = (*vel + omega * delta) * dt;
    *vel = (*vel - omega * temp) * exp;
    *current = target + (delta + temp) * exp;
    if (*current - target).abs() < 1e-5 && vel.abs() < 1e-4 {
        *current = target;
        *vel = 0.0;
    }
}

#[inline]
fn cubic_ease_in_out(t: f64) -> f64 {
    let t = t.clamp(0.0, 1.0);
    if t < 0.5 {
        4.0 * t * t * t
    } else {
        1.0 - (-2.0 * t + 2.0).powi(3) / 2.0
    }
}

#[derive(Clone, Debug)]
pub struct Camera {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub origin_shift: f64,
    pub target_x: f64,
    pub target_y: f64,
    pub target_z: f64,
    pub vel_x: f64,
    pub vel_y: f64,
    pub vel_z: f64,
    pub parallax_x: f64,
    pub parallax_y: f64,
    pub parallax_target_x: f64,
    pub parallax_target_y: f64,
    pub near: f32,
    pub far: f32,
    pub fov_y_rad: f32,
    pub current_fov_rad: f32,
    pub reduced_motion: bool,
    pub scatter_strength: f32,
    pub elapsed_time: f32,
    flight: Option<FlightState>,
    free_scroll_active: bool,
}

impl Camera {
    pub fn new(near: f32, far: f32, reduced_motion: bool) -> Self {
        let near = near.max(0.05);
        let far = far.max(near + 10.0);
        Self {
            x: 0.0,
            y: 0.0,
            z: 0.0,
            origin_shift: 0.0,
            target_x: 0.0,
            target_y: 0.0,
            target_z: 0.0,
            vel_x: 0.0,
            vel_y: 0.0,
            vel_z: 0.0,
            parallax_x: 0.0,
            parallax_y: 0.0,
            parallax_target_x: 0.0,
            parallax_target_y: 0.0,
            near,
            far,
            fov_y_rad: DEFAULT_FOV_Y_DEG.to_radians(),
            current_fov_rad: DEFAULT_FOV_Y_DEG.to_radians(),
            reduced_motion,
            scatter_strength: 1.0,
            elapsed_time: 0.0,
            flight: None,
            free_scroll_active: true,
        }
    }

    /// Apply wheel / touch delta into Z travel (positive `delta_y` travels deeper into `-Z`).
    /// Incoming wheel deltas are capped to `[-450.0, 450.0]` and clamped to `[Z_SCROLL_MIN, Z_SCROLL_MAX]`.
    pub fn apply_wheel(&mut self, delta_x: f32, delta_y: f32, delta_z: f32, ctrl_or_meta: f32) {
        self.flight = None;
        self.free_scroll_active = true;
        let boost = if ctrl_or_meta > 0.5 { 2.5 } else { 1.0 };
        let dy = delta_y.clamp(-450.0, 450.0) as f64;
        let dz_in = delta_z.clamp(-450.0, 450.0) as f64;
        let dz = (dy + dz_in) * 2.2 * boost;
        let dx = (delta_x.clamp(-450.0, 450.0) as f64) * 0.45;
        self.target_z = (self.target_z - dz).clamp(Z_SCROLL_MIN, Z_SCROLL_MAX);
        self.target_x += dx;

        if self.reduced_motion {
            self.x = self.target_x;
            self.y = self.target_y;
            self.z = self.target_z.clamp(Z_SCROLL_MIN, Z_SCROLL_MAX);
            self.vel_x = 0.0;
            self.vel_y = 0.0;
            self.vel_z = 0.0;
        }
    }

    /// Apply keyboard navigation step (`dx, dy, dz` in logical steps; `modifiers & 1` = Shift boost).
    pub fn apply_key_step(&mut self, dx: f32, dy: f32, dz: f32, modifiers: f32) {
        self.flight = None;
        self.free_scroll_active = true;
        let mod_bits = modifiers as u32;
        let boost = if (mod_bits & 1) != 0 { 2.5 } else { 1.0 };
        self.target_x += (dx as f64) * 120.0 * boost;
        self.target_y += (dy as f64) * 120.0 * boost;
        self.target_z = (self.target_z + (dz as f64) * 240.0 * boost).clamp(Z_SCROLL_MIN, Z_SCROLL_MAX);

        if self.reduced_motion {
            self.x = self.target_x;
            self.y = self.target_y;
            self.z = self.target_z.clamp(Z_SCROLL_MIN, Z_SCROLL_MAX);
            self.vel_x = 0.0;
            self.vel_y = 0.0;
            self.vel_z = 0.0;
        }
    }

    /// Subtle X/Y parallax from normalized pointer coordinates `[-1.0, 1.0]`.
    /// Smoothly damps `parallax_x` toward `nx * 36.0` and `parallax_y` toward `-ny * 26.0`
    /// (zero when `reduced_motion == true`).
    pub fn set_pointer_ndc(&mut self, nx: f32, ny: f32) {
        if self.reduced_motion {
            self.parallax_target_x = 0.0;
            self.parallax_target_y = 0.0;
            return;
        }
        self.parallax_target_x = (nx.clamp(-1.0, 1.0) as f64) * 36.0;
        self.parallax_target_y = -(ny.clamp(-1.0, 1.0) as f64) * 26.0;
    }

    /// Backwards-compatible alias for `set_pointer_ndc`.
    pub fn set_pointer_parallax(&mut self, ndc_x: f32, ndc_y: f32) {
        self.set_pointer_ndc(ndc_x, ndc_y);
    }

    /// Smoothly fly camera to `(x, y, z)` over `duration_ms` (snaps immediately if `reduced_motion`).
    pub fn fly_to(&mut self, x: f64, y: f64, z: f64, duration_ms: f32) {
        self.free_scroll_active = false;
        self.target_x = x;
        self.target_y = y;
        self.target_z = z;

        if self.reduced_motion || duration_ms <= 0.0 {
            self.x = x;
            self.y = y;
            self.z = z;
            self.vel_x = 0.0;
            self.vel_y = 0.0;
            self.vel_z = 0.0;
            self.flight = None;
        } else {
            self.flight = Some(FlightState {
                start_x: self.x,
                start_y: self.y,
                start_z: self.z,
                end_x: x,
                end_y: y,
                end_z: z,
                elapsed_ms: 0.0,
                duration_ms,
            });
        }
    }

    pub fn set_reduced_motion(&mut self, enabled: bool) {
        self.reduced_motion = enabled;
        if enabled {
            self.x = self.target_x;
            self.y = self.target_y;
            self.z = self.target_z;
            self.vel_x = 0.0;
            self.vel_y = 0.0;
            self.vel_z = 0.0;
            self.parallax_x = 0.0;
            self.parallax_y = 0.0;
            self.parallax_target_x = 0.0;
            self.parallax_target_y = 0.0;
            self.flight = None;
        }
    }

    /// Advance camera simulation by `dt_sec`. Returns `true` if `origin_shift` updated.
    pub fn update(&mut self, dt_sec: f32) -> bool {
        let dt = (dt_sec as f64).clamp(0.0, 0.1);
        self.elapsed_time += dt_sec.max(0.0);

        if self.reduced_motion {
            self.x = self.target_x;
            self.y = self.target_y;
            self.z = self.target_z;
            self.vel_x = 0.0;
            self.vel_y = 0.0;
            self.vel_z = 0.0;
            self.parallax_x = 0.0;
            self.parallax_y = 0.0;
            self.flight = None;
        } else if let Some(mut flight) = self.flight.take() {
            flight.elapsed_ms += dt * 1000.0;
            let t = (flight.elapsed_ms / flight.duration_ms as f64).clamp(0.0, 1.0);
            let ease = cubic_ease_in_out(t);
            let prev_z = self.z;
            self.x = flight.start_x + (flight.end_x - flight.start_x) * ease;
            self.y = flight.start_y + (flight.end_y - flight.start_y) * ease;
            self.z = flight.start_z + (flight.end_z - flight.start_z) * ease;
            self.vel_x = 0.0;
            self.vel_y = 0.0;
            self.vel_z = if dt > 1e-6 { (self.z - prev_z) / dt } else { 0.0 };

            let p_lerp = 1.0 - (-8.0 * dt).exp();
            self.parallax_x += (self.parallax_target_x - self.parallax_x) * p_lerp;
            self.parallax_y += (self.parallax_target_y - self.parallax_y) * p_lerp;

            if t < 1.0 {
                self.flight = Some(flight);
            } else {
                self.vel_z = 0.0;
            }
        } else {
            // Magnetic detent capture when scroll velocity settles near a chamber focal plane
            if self.free_scroll_active
                && self.vel_z.abs() < 260.0
                && (self.z - self.target_z).abs() < 120.0
            {
                if let Some(&nearest) = CHAMBER_DETENTS
                    .iter()
                    .min_by(|a, b| (self.target_z - **a).abs().total_cmp(&(self.target_z - **b).abs()))
                {
                    if (self.target_z - nearest).abs() < 160.0 {
                        self.target_z += (nearest - self.target_z) * (dt * 3.5).min(1.0);
                    }
                }
            }

            const OMEGA: f64 = 11.0;
            step_critically_damped(&mut self.x, &mut self.vel_x, self.target_x, OMEGA, dt);
            step_critically_damped(&mut self.y, &mut self.vel_y, self.target_y, OMEGA, dt);
            step_critically_damped(&mut self.z, &mut self.vel_z, self.target_z, OMEGA, dt);

            let p_lerp = 1.0 - (-8.0 * dt).exp();
            self.parallax_x += (self.parallax_target_x - self.parallax_x) * p_lerp;
            self.parallax_y += (self.parallax_target_y - self.parallax_y) * p_lerp;
        }

        // Dynamic Vertigo Optics FOV: 46 deg at rest, widening smoothly up to 68 deg at high speed
        let base_fov = DEFAULT_FOV_Y_DEG.to_radians();
        if self.reduced_motion {
            self.current_fov_rad = base_fov;
        } else {
            let speed_t = (self.vel_z.abs() as f32 / 2200.0).clamp(0.0, 1.0);
            let target_fov = (DEFAULT_FOV_Y_DEG + 22.0 * speed_t * speed_t).to_radians();
            self.current_fov_rad += (target_fov - self.current_fov_rad) * ((dt as f32) * 6.0).min(1.0);
        }
        self.fov_y_rad = self.current_fov_rad;

        if self.free_scroll_active && self.flight.is_none() {
            self.clamp_free_scroll_bounds();
        }

        self.check_origin_shift()
    }

    /// Returns `1.0` when locked within `12.0` units of a chamber focal detent,
    /// tapering smoothly to `0.0` at `130.0` units.
    pub fn detent_lock(&self) -> f32 {
        let min_dist = CHAMBER_DETENTS
            .iter()
            .map(|&d| (self.z - d).abs())
            .fold(f64::INFINITY, f64::min);
        if min_dist <= 12.0 {
            1.0
        } else if min_dist >= 130.0 {
            0.0
        } else {
            let t = ((min_dist - 12.0) / (130.0 - 12.0)).clamp(0.0, 1.0) as f32;
            1.0 - (t * t * (3.0 - 2.0 * t))
        }
    }

    #[inline]
    fn clamp_free_scroll_bounds(&mut self) {
        self.target_z = self.target_z.clamp(Z_SCROLL_MIN, Z_SCROLL_MAX);
        if self.z >= Z_SCROLL_MAX {
            self.z = Z_SCROLL_MAX;
            if self.vel_z > 0.0 {
                self.vel_z = 0.0;
            }
        } else if self.z <= Z_SCROLL_MIN {
            self.z = Z_SCROLL_MIN;
            if self.vel_z < 0.0 {
                self.vel_z = 0.0;
            }
        }
    }

    /// Aspect-aware effective vertical FOV guaranteeing at least `SAFE_HALF_WIDTH` horizontal
    /// clearance at focal distance `EYE_FOCAL_OFFSET = 600.0` on desktop and portrait mobile.
    #[inline]
    pub fn effective_fov_rad(&self, aspect: f32) -> f32 {
        let min_tan_v = (SAFE_HALF_WIDTH / (EYE_FOCAL_OFFSET as f32 * aspect.max(0.35))).min(2.2);
        let tan_v = (self.current_fov_rad * 0.5).tan().max(min_tan_v);
        2.0 * tan_v.atan()
    }

    /// Re-center `origin_shift` when `|camera_z - origin_shift| > 50_000.0`.
    pub fn check_origin_shift(&mut self) -> bool {
        if (self.z - self.origin_shift).abs() > ORIGIN_SHIFT_THRESHOLD {
            self.origin_shift = self.z;
            true
        } else {
            false
        }
    }

    #[inline]
    pub fn effective_x(&self) -> f32 {
        (self.x + self.parallax_x) as f32
    }

    #[inline]
    pub fn effective_y(&self) -> f32 {
        (self.y + self.parallax_y) as f32
    }

    /// Logical focal plane Z relative to `origin_shift`.
    #[inline]
    pub fn z_rel(&self) -> f32 {
        (self.z - self.origin_shift) as f32
    }

    /// Perspective eye Z relative to `origin_shift` (`z_rel + 600.0`).
    #[inline]
    pub fn eye_z_rel(&self) -> f32 {
        (self.z - self.origin_shift + EYE_FOCAL_OFFSET) as f32
    }

    /// Orthonormal camera basis `(eye, right, up, forward)` in origin-relative space,
    /// incorporating damped pointer parallax and subtle look-tilt toward `(x + 0.18 * px, y + 0.18 * py, z_rel)`.
    pub fn camera_basis(&self) -> ([f32; 3], [f32; 3], [f32; 3], [f32; 3]) {
        let px = self.parallax_x as f32;
        let py = self.parallax_y as f32;
        let ex = (self.x as f32) + px;
        let ey = (self.y as f32) + py;
        let ez = self.eye_z_rel();
        let eye = [ex, ey, ez];

        if px.abs() < 1e-6 && py.abs() < 1e-6 {
            return (eye, [1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, -1.0]);
        }

        let tx = (self.x as f32) + px * 0.18;
        let ty = (self.y as f32) + py * 0.18;
        let tz = self.z_rel();

        let fx = tx - ex;
        let fy = ty - ey;
        let fz = tz - ez;
        let f_len = (fx * fx + fy * fy + fz * fz).sqrt().max(1e-6);
        let f = [fx / f_len, fy / f_len, fz / f_len];

        // right = normalize(cross(f, [0, 1, 0])) = normalize((-f.z, 0, f.x))
        let rx_raw = -f[2];
        let rz_raw = f[0];
        let r_len = (rx_raw * rx_raw + rz_raw * rz_raw).sqrt().max(1e-6);
        let r = [rx_raw / r_len, 0.0, rz_raw / r_len];

        // up = cross(r, f)
        let u = [
            r[1] * f[2] - r[2] * f[1],
            r[2] * f[0] - r[0] * f[2],
            r[0] * f[1] - r[1] * f[0],
        ];
        (eye, r, u, f)
    }

    /// Column-major right-handed WebGPU Reverse-Z `[1, 0]` NDC view-projection matrix relative to `origin_shift`.
    /// Maps `near` -> `1.0` and `far` -> `0.0` for maximum `Depth32Float` depth precision.
    pub fn view_proj_matrix(&self, width: u32, height: u32) -> [[f32; 4]; 4] {
        let w = width.max(1) as f32;
        let h = height.max(1) as f32;
        let aspect = w / h;
        let fov = self.effective_fov_rad(aspect);
        let f_len = 1.0 / (fov * 0.5).tan();
        let sx = f_len / aspect;
        let sy = f_len;

        let n = self.near;
        let far = self.far;
        let a = n / (far - n);
        let b = (far * n) / (far - n);

        let (eye, r, u, f) = self.camera_basis();
        let dot_r = r[0] * eye[0] + r[1] * eye[1] + r[2] * eye[2];
        let dot_u = u[0] * eye[0] + u[1] * eye[1] + u[2] * eye[2];
        let dot_f = f[0] * eye[0] + f[1] * eye[1] + f[2] * eye[2];

        [
            [sx * r[0], sy * u[0], -a * f[0], f[0]],
            [sx * r[1], sy * u[1], -a * f[1], f[1]],
            [sx * r[2], sy * u[2], -a * f[2], f[2]],
            [-sx * dot_r, -sy * dot_u, a * dot_f + b, -dot_f],
        ]
    }

    pub fn to_uniform(&self, width: u32, height: u32, dpr: f32, bg_color: [f32; 4]) -> CameraUniform {
        CameraUniform {
            view_proj: self.view_proj_matrix(width, height),
            camera_pos: [
                self.effective_x(),
                self.effective_y(),
                self.z_rel(),
                self.origin_shift as f32,
            ],
            planes_vel_time: [self.near, self.far, self.vel_z as f32, self.elapsed_time],
            viewport_scatter: [
                width.max(1) as f32,
                height.max(1) as f32,
                self.scatter_strength,
                dpr.max(1.0),
            ],
            bg_color,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mul_mat4_vec4(m: [[f32; 4]; 4], v: [f32; 4]) -> [f32; 4] {
        let mut out = [0.0f32; 4];
        for r in 0..4 {
            out[r] = m[0][r] * v[0] + m[1][r] * v[1] + m[2][r] * v[2] + m[3][r] * v[3];
        }
        out
    }

    #[test]
    fn view_proj_maps_near_far_to_webgpu_reverse_z_ndc() {
        let cam = Camera::new(1.0, 5000.0, false);
        let vp = cam.view_proj_matrix(1280, 720);

        // Eye is at Z = +600. Near plane is at Z = 600 - 1 = 599; Far plane is at Z = 600 - 5000 = -4400.
        let clip_near = mul_mat4_vec4(vp, [0.0, 0.0, 599.0, 1.0]);
        let ndc_near = clip_near[2] / clip_near[3];
        assert!((clip_near[3] - 1.0).abs() < 1e-4);
        assert!((ndc_near - 1.0).abs() < 1e-4);

        let clip_far = mul_mat4_vec4(vp, [0.0, 0.0, -4400.0, 1.0]);
        let ndc_far = clip_far[2] / clip_far[3];
        assert!((clip_far[3] - 5000.0).abs() < 1e-2);
        assert!((ndc_far - 0.0).abs() < 1e-4);

        // Focal plane Z = 0 -> clip.w = 600.0, ndc = (0, 0), strictly between far (0) and near (1)
        let clip_focal = mul_mat4_vec4(vp, [0.0, 0.0, 0.0, 1.0]);
        let ndc_focal = clip_focal[2] / clip_focal[3];
        assert!((clip_focal[3] - 600.0).abs() < 1e-4);
        assert!(clip_focal[0].abs() < 1e-5);
        assert!(clip_focal[1].abs() < 1e-5);
        assert!(ndc_near > ndc_focal && ndc_focal > ndc_far);
    }

    #[test]
    fn scroll_clamps_strictly_and_caps_extreme_wheel_spikes() {
        let mut cam = Camera::new(0.1, 50000.0, false);

        // Extreme upward wheel spike at Z = 0 must clamp strictly at Z = 0.0 with vel_z == 0.0
        cam.apply_wheel(0.0, -15_000.0, 0.0, 0.0);
        for _ in 0..60 {
            cam.update(1.0 / 60.0);
        }
        assert_eq!(cam.z, 0.0);
        assert_eq!(cam.target_z, 0.0);
        assert_eq!(cam.vel_z, 0.0);

        // Single extreme downward spike is capped at delta_y <= 450.0 (max step 450 * 2.2 = 990)
        cam.apply_wheel(0.0, 15_000.0, 0.0, 0.0);
        assert!((cam.target_z - (-990.0)).abs() < 1e-3);

        // Repeated downward scrolling clamps strictly at Z_SCROLL_MIN (-8950.0)
        for _ in 0..20 {
            cam.apply_wheel(0.0, 450.0, 0.0, 0.0);
        }
        assert_eq!(cam.target_z, Z_SCROLL_MIN);
        for _ in 0..240 {
            cam.update(1.0 / 60.0);
            assert!(cam.z >= Z_SCROLL_MIN && cam.z <= Z_SCROLL_MAX);
        }

        // Under reduced motion (no detent pull), Z settles strictly at Z_SCROLL_MIN (-8950.0) and Z_SCROLL_MAX (0.0)
        let mut rm_cam = Camera::new(0.1, 50000.0, true);
        rm_cam.apply_key_step(0.0, 0.0, -100.0, 0.0);
        assert_eq!(rm_cam.z, Z_SCROLL_MIN);
        rm_cam.apply_wheel(0.0, -15_000.0, 0.0, 0.0);
        assert!(rm_cam.z > Z_SCROLL_MIN && rm_cam.z <= Z_SCROLL_MAX);
        rm_cam.apply_key_step(0.0, 0.0, 100.0, 0.0);
        assert_eq!(rm_cam.z, Z_SCROLL_MAX);
    }

    #[test]
    fn floating_origin_shifts_at_50k_threshold() {
        let mut cam = Camera::new(0.1, 50000.0, true);
        cam.fly_to(0.0, 0.0, -49_999.0, 0.0);
        assert!(!cam.update(0.016));
        assert_eq!(cam.origin_shift, 0.0);

        cam.fly_to(0.0, 0.0, -50_001.0, 0.0);
        assert!(cam.update(0.016));
        assert_eq!(cam.origin_shift, -50_001.0);
        assert_eq!(cam.z_rel(), 0.0);
    }

    #[test]
    fn spring_damper_converges_without_overshoot() {
        let mut cam = Camera::new(0.1, 50000.0, false);
        // Scroll in two capped impulses to -1496 (outside any chamber detent's 160u capture radius)
        cam.apply_wheel(0.0, 340.0, 0.0, 0.0);
        cam.apply_wheel(0.0, 340.0, 0.0, 0.0);
        assert!(cam.target_z < 0.0);
        for _ in 0..120 {
            cam.update(1.0 / 60.0);
            // Critically damped spring from 0 toward negative target must stay >= target_z
            assert!(cam.z >= cam.target_z - 1e-3);
        }
        assert!((cam.z - cam.target_z).abs() < 0.05);
    }

    #[test]
    fn magnetic_detent_captures_slow_scroll_and_reports_lock() {
        let mut cam = Camera::new(0.1, 50000.0, false);
        assert_eq!(cam.detent_lock(), 1.0);

        // Scroll slightly past Chamber 3 (-2000) to -2090 (within 160u capture radius)
        for _ in 0..3 {
            cam.apply_wheel(0.0, 316.6667, 0.0, 0.0);
        }
        for _ in 0..240 {
            cam.update(1.0 / 60.0);
        }
        assert!((cam.z - (-2000.0)).abs() < 2.0);
        assert!(cam.detent_lock() > 0.99);

        // Away from all detents (e.g. -1500) -> detent_lock() == 0.0
        cam.fly_to(0.0, 0.0, -1500.0, 0.0);
        assert_eq!(cam.detent_lock(), 0.0);
    }

    #[test]
    fn dynamic_fov_widens_at_high_velocity_and_relaxes_to_46_deg() {
        let mut cam = Camera::new(0.1, 50000.0, false);
        let rest_fov = 46.0_f32.to_radians();
        assert!((cam.current_fov_rad - rest_fov).abs() < 1e-5);

        // High-speed impulse
        for _ in 0..4 {
            cam.apply_wheel(0.0, 450.0, 0.0, 0.0);
        }
        for _ in 0..10 {
            cam.update(1.0 / 60.0);
        }
        assert!(cam.current_fov_rad > rest_fov + 0.1);

        // Settle back to rest
        for _ in 0..300 {
            cam.update(1.0 / 60.0);
        }
        assert!((cam.current_fov_rad - rest_fov).abs() < 1e-3);
    }

    #[test]
    fn effective_fov_protects_portrait_horizontal_span() {
        let cam = Camera::new(0.1, 50000.0, false);
        let portrait_aspect = 390.0_f32 / 844.0_f32;
        let fov = cam.effective_fov_rad(portrait_aspect);
        let visible_half_width = (EYE_FOCAL_OFFSET as f32) * (fov * 0.5).tan() * portrait_aspect;
        assert!(visible_half_width >= SAFE_HALF_WIDTH - 1e-3);
    }

    #[test]
    fn damped_pointer_parallax_and_fly_to_fov_kick_work() {
        let mut cam = Camera::new(0.1, 50000.0, false);
        cam.set_pointer_ndc(1.0, -1.0);
        for _ in 0..90 {
            cam.update(1.0 / 60.0);
        }
        assert!((cam.parallax_x - 36.0).abs() < 0.25);
        assert!((cam.parallax_y - 26.0).abs() < 0.25);

        // Reduced motion zeroes pointer parallax immediately
        cam.set_reduced_motion(true);
        cam.set_pointer_ndc(0.5, 0.5);
        cam.update(1.0 / 60.0);
        assert_eq!(cam.parallax_x, 0.0);
        assert_eq!(cam.parallax_y, 0.0);

        // fly_to triggers velocity FOV widening and settles back to 46 deg
        let mut fly_cam = Camera::new(0.1, 50000.0, false);
        let rest_fov = 46.0_f32.to_radians();
        fly_cam.fly_to(0.0, 0.0, -4200.0, 700.0);
        for _ in 0..25 {
            fly_cam.update(1.0 / 60.0);
        }
        assert!(fly_cam.current_fov_rad > rest_fov + 0.15);
        for _ in 0..180 {
            fly_cam.update(1.0 / 60.0);
        }
        assert!((fly_cam.current_fov_rad - rest_fov).abs() < 1e-3);
    }

    #[test]
    fn fly_to_respects_reduced_motion_and_easing() {
        let mut cam = Camera::new(0.1, 50000.0, false);
        cam.fly_to(100.0, -50.0, -4000.0, 800.0);
        for _ in 0..4 {
            cam.update(0.1); // 400ms -> halfway
        }
        assert!((cam.z - (-2000.0)).abs() < 1.0);
        for _ in 0..5 {
            cam.update(0.1); // past 800ms -> arrived
        }
        assert_eq!(cam.x, 100.0);
        assert_eq!(cam.y, -50.0);
        assert_eq!(cam.z, -4000.0);

        let mut rm_cam = Camera::new(0.1, 50000.0, true);
        rm_cam.fly_to(10.0, 20.0, -9000.0, 800.0);
        assert_eq!(rm_cam.z, -9000.0);
        assert_eq!(rm_cam.vel_z, 0.0);
    }

    #[test]
    fn near_far_clamp_enforces_minimum_separation() {
        let cam = Camera::new(-100.0, 0.0, false);
        assert_eq!(cam.near, 0.05);
        assert!(cam.far >= cam.near + 10.0);
        assert!((cam.far - 10.05).abs() < 1e-6);
    }
}

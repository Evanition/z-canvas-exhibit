//! Pure-Rust `f64` Catoptric Anamorphosis geometric optics engine.
//!
//! Grounded in:
//! - Hunt, Nickel & Gigault (2000), *American Journal of Physics* 68(3), 232–237
//! - Rausch (2012), *Bridges Conference Proceedings* ("Anamorphic Art")
//! - Bridges Mathematical Art Archive (cylindrical, conical, and spherical mirror anamorphoses)

use crate::font_data::{hash_u32, StrokeRecord};

#[inline]
fn dot3(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[inline]
fn sub3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

#[inline]
fn norm3(v: [f64; 3]) -> f64 {
    dot3(v, v).sqrt()
}

#[inline]
fn normalize3(v: [f64; 3]) -> Option<[f64; 3]> {
    let len = norm3(v);
    if len <= 1e-12 || !len.is_finite() {
        None
    } else {
        Some([v[0] / len, v[1] / len, v[2] / len])
    }
}

/// Core Rausch (2012) specular law of reflection: `r = d - 2(d · n)n`.
#[inline]
pub fn reflect_ray(incident_unit: [f64; 3], normal_unit: [f64; 3]) -> [f64; 3] {
    let d_dot_n = dot3(incident_unit, normal_unit);
    let r = [
        incident_unit[0] - 2.0 * d_dot_n * normal_unit[0],
        incident_unit[1] - 2.0 * d_dot_n * normal_unit[1],
        incident_unit[2] - 2.0 * d_dot_n * normal_unit[2],
    ];
    normalize3(r).unwrap_or(r)
}

/// Intersect reflected ray `(p, r)` with the drawing base plane `z = 0`.
/// Valid only when `p_z > 0` (above the base plane) and `r_z < -1e-9` (traveling downward).
#[inline]
pub fn intersect_base_plane(p: [f64; 3], r: [f64; 3]) -> Option<[f64; 2]> {
    if p[2] > 0.0 && r[2] < -1e-9 {
        let t = -p[2] / r[2];
        if t.is_finite() && t > 0.0 {
            return Some([p[0] + t * r[0], p[1] + t * r[1]]);
        }
    }
    None
}

/// Exact cylindrical mirror reflection bijection (Hunt et al. 2000 / Rausch 2012).
///
/// Maps undistorted virtual image `(u, v) in [-1, 1]^2` onto the front arc of a vertical
/// cylinder `x^2 + y^2 = radius^2, z > 0` via exact ray-cylinder intersection from `eye`,
/// computes outward normal `n = (cos θ, sin θ, 0)`, reflects via `reflect_ray`, and
/// intersects `z = 0`.
pub fn map_cylindrical_point(
    u: f64,
    v: f64,
    radius: f64,
    eye: [f64; 3],
) -> Option<[f64; 2]> {
    if radius <= 1e-9 || eye[2] <= 1e-9 {
        return None;
    }
    let eye_r2 = eye[0] * eye[0] + eye[1] * eye[1];
    if eye_r2 <= radius * radius {
        return None;
    }

    // Virtual target plane through cylinder axis (`y = 0`), strictly below `eye[2]`
    let q = [
        u * (0.88 * radius),
        0.0,
        (0.38 + 0.28 * v) * eye[2],
    ];
    if q[2] <= 0.0 || q[2] >= eye[2] {
        return None;
    }

    let d_raw = sub3(q, eye);
    let d_unit = normalize3(d_raw)?;

    let a = d_unit[0] * d_unit[0] + d_unit[1] * d_unit[1];
    if a <= 1e-12 {
        return None;
    }
    let b = 2.0 * (eye[0] * d_unit[0] + eye[1] * d_unit[1]);
    let c = eye_r2 - radius * radius;
    let disc = b * b - 4.0 * a * c;
    if disc < 0.0 {
        return None;
    }

    let t = (-b - disc.sqrt()) / (2.0 * a);
    if t <= 0.0 {
        return None;
    }

    let p = [
        eye[0] + t * d_unit[0],
        eye[1] + t * d_unit[1],
        eye[2] + t * d_unit[2],
    ];
    let n = normalize3([p[0], p[1], 0.0])?;
    if dot3(d_unit, n) >= -1e-9 {
        return None;
    }
    let r = reflect_ray(d_unit, n);
    intersect_base_plane(p, r)
}

/// Exact conical mirror inside-out bijection (Hunt, Nickel & Gigault 2000, AJP 68(3)).
///
/// Upright cone `x^2 + y^2 = (R * (1 - z / H_c))^2` with half-angle `alpha = atan(R / H_c)`
/// and axial observer `(0, 0, eye_z)` (`eye_z > cone_height`). Maps `(u, v)` inside the
/// unit disk (`u^2 + v^2 <= 1`) inside-out onto the base annulus `r_base >= radius`.
pub fn map_conical_point(
    u: f64,
    v: f64,
    radius: f64,
    cone_height: f64,
    eye_z: f64,
) -> Option<[f64; 2]> {
    if radius <= 1e-9 || cone_height <= 1e-9 || eye_z <= cone_height {
        return None;
    }
    let r_disk = (u * u + v * v).sqrt();
    if r_disk > 1.0 + 1e-9 || r_disk < 1e-7 {
        return None;
    }
    if (r_disk - 1.0).abs() <= 1e-9 {
        return Some([u * radius, v * radius]);
    }

    let cos_theta = u / r_disk;
    let sin_theta = v / r_disk;
    let rho = r_disk * radius;

    // Ray from (0, 0, eye_z) toward (rho * cos_theta, rho * sin_theta, 0)
    // meets cone r = R * (1 - z / H_c) where s * rho = R * (1 - eye_z * (1 - s) / H_c)
    // => s * (R * (eye_z / H_c) - rho) = R * (eye_z / H_c - 1)
    let denom = radius * (eye_z / cone_height) - rho;
    if denom <= 1e-12 {
        return None;
    }
    let s = (radius * (eye_z / cone_height - 1.0)) / denom;
    if s <= 0.0 || s >= 1.0 {
        return None;
    }

    let p_r = s * rho;
    let p_z = eye_z * (1.0 - s);
    if p_z <= 0.0 || p_z >= cone_height {
        return None;
    }
    let p = [p_r * cos_theta, p_r * sin_theta, p_z];

    let d_unit = normalize3(sub3(p, [0.0, 0.0, eye_z]))?;
    let alpha = (radius / cone_height).atan();
    let cos_a = alpha.cos();
    let sin_a = alpha.sin();
    let n = [cos_a * cos_theta, cos_a * sin_theta, sin_a];

    if dot3(d_unit, n) >= -1e-9 {
        return None;
    }
    let r = reflect_ray(d_unit, n);
    intersect_base_plane(p, r)
}

/// Exact hemispherical mirror reflection bijection (Bridges Mathematical Art Archive).
///
/// Hemispherical mirror `x^2 + y^2 + z^2 = radius^2, z > 0` viewed by axial observer
/// `(0, 0, eye_z)` (`eye_z > radius`). Points in the downward-reflecting outer band
/// reflect onto `z = 0`.
pub fn map_spherical_point(
    u: f64,
    v: f64,
    radius: f64,
    eye_z: f64,
) -> Option<[f64; 2]> {
    if radius <= 1e-9 || eye_z <= radius {
        return None;
    }
    let r_disk = (u * u + v * v).sqrt();
    if r_disk >= 1.0 - 1e-6 {
        return None;
    }

    // Horizon circle on z = 0 tangent to the sphere from (0, 0, eye_z)
    let r_horizon = (radius * eye_z) / (eye_z * eye_z - radius * radius).sqrt();
    let target = [u * r_horizon, v * r_horizon, 0.0];
    let eye = [0.0, 0.0, eye_z];
    let d_unit = normalize3(sub3(target, eye))?;

    // Ray-sphere intersection: |eye + t * d_unit|^2 = radius^2
    let b = 2.0 * dot3(eye, d_unit);
    let c = eye_z * eye_z - radius * radius;
    let disc = b * b - 4.0 * c;
    if disc < 0.0 {
        return None;
    }
    let t = (-b - disc.sqrt()) * 0.5;
    if t <= 0.0 {
        return None;
    }

    let p = [
        eye[0] + t * d_unit[0],
        eye[1] + t * d_unit[1],
        eye[2] + t * d_unit[2],
    ];
    if p[2] <= 0.0 {
        return None;
    }
    let n = normalize3(p)?;
    if dot3(d_unit, n) >= -1e-9 {
        return None;
    }
    let r = reflect_ray(d_unit, n);
    intersect_base_plane(p, r)
}

#[inline]
#[allow(clippy::too_many_arguments)]
fn push_stroke(
    out: &mut Vec<StrokeRecord>,
    id: u32,
    p0: [f64; 3],
    p1: [f64; 3],
    cx: f32,
    cy: f32,
    cz: f64,
    world_scale: f64,
    thickness: f32,
    color: [f32; 4],
    focal_z: f64,
    scatter_dz: f32,
    group_id: u32,
) {
    let is_anamorphic = if scatter_dz.abs() > 1e-4 { 1.0 } else { 0.0 };
    let dz_offset = if is_anamorphic > 0.5 {
        let idx = out.len() as u32;
        let h = hash_u32(id ^ group_id.wrapping_mul(0x9E37_79B9) ^ idx);
        let unit = (h as f64 / u32::MAX as f64) as f32;
        (unit * 2.0 - 1.0) * scatter_dz
    } else {
        0.0
    };

    out.push(StrokeRecord {
        id,
        x0: cx + (p0[0] * world_scale) as f32,
        y0: cy + (p0[1] * world_scale) as f32,
        z0: cz + p0[2] * world_scale,
        x1: cx + (p1[0] * world_scale) as f32,
        y1: cy + (p1[1] * world_scale) as f32,
        z1: cz + p1[2] * world_scale,
        focal_z,
        thickness: thickness.max(0.5),
        color,
        dz_offset,
        is_anamorphic,
        velocity_stretch: 1.0,
        group_id,
    });
}

#[allow(clippy::too_many_arguments)]
fn emit_mapped_polyline<F>(
    out: &mut Vec<StrokeRecord>,
    samples: usize,
    id: u32,
    cx: f32,
    cy: f32,
    cz: f64,
    world_scale: f64,
    thickness: f32,
    color: [f32; 4],
    focal_z: f64,
    scatter_dz: f32,
    group_id: u32,
    point_at: F,
) where
    F: Fn(f64) -> Option<[f64; 2]>,
{
    let mut prev: Option<[f64; 2]> = None;
    for i in 0..=samples {
        let t = i as f64 / samples.max(1) as f64;
        let curr = point_at(t);
        if let (Some(a), Some(b)) = (prev, curr) {
            push_stroke(
                out,
                id,
                [a[0], a[1], 0.0],
                [b[0], b[1], 0.0],
                cx,
                cy,
                cz,
                world_scale,
                thickness,
                color,
                focal_z,
                scatter_dz,
                group_id,
            );
        }
        prev = curr;
    }
}

#[inline]
fn resolve_subdiv(detail: f32, min_n: usize, max_n: usize, default_n: usize) -> usize {
    if !detail.is_finite() || detail <= 0.0 {
        default_n
    } else if detail <= 1.0 {
        min_n + ((max_n - min_n) as f32 * detail).round() as usize
    } else {
        (detail.round() as usize).clamp(min_n, max_n)
    }
}

/// Generate a 3D cylindrical mirror anamorphosis sculpture around `(x, y, z)`.
///
/// Includes the distorted Cartesian grid + inscribed diamond on `z_local = 0`,
/// the cylindrical mirror wireframe, and 5 optical reflection rays `V -> P -> S`.
#[allow(clippy::too_many_arguments)]
pub fn generate_cylindrical_anamorph(
    id: u32,
    x: f32,
    y: f32,
    z: f64,
    scale: f32,
    detail: f32,
    thickness: f32,
    color: [f32; 4],
    focal_z: f64,
    scatter_dz: f32,
    group_id: u32,
) -> Vec<StrokeRecord> {
    let radius = 1.0;
    let eye = [0.0, -3.4, 2.7];
    let world_scale = (scale.max(10.0) as f64) * 0.20;
    let samples = resolve_subdiv(detail, 16, 48, 28);
    let mut out = Vec::new();

    let grid_vals = [-0.9, -0.6, -0.3, 0.0, 0.3, 0.6, 0.9];
    for &g in &grid_vals {
        // Horizontal line: u in [-0.9, 0.9], v = g
        emit_mapped_polyline(
            &mut out,
            samples,
            id,
            x,
            y,
            z,
            world_scale,
            thickness,
            color,
            focal_z,
            scatter_dz,
            group_id,
            |t| map_cylindrical_point(-0.9 + 1.8 * t, g, radius, eye),
        );
        // Vertical line: u = g, v in [-0.9, 0.9]
        emit_mapped_polyline(
            &mut out,
            samples,
            id,
            x,
            y,
            z,
            world_scale,
            thickness,
            color,
            focal_z,
            scatter_dz,
            group_id,
            |t| map_cylindrical_point(g, -0.9 + 1.8 * t, radius, eye),
        );
    }

    // Inscribed diamond emblem in virtual image space
    let diamond = [
        (0.0, 0.85),
        (0.85, 0.0),
        (0.0, -0.85),
        (-0.85, 0.0),
        (0.0, 0.85),
    ];
    let accent = [0.42, 0.96, 1.0, color[3]];
    for edge in diamond.windows(2) {
        let (u0, v0) = edge[0];
        let (u1, v1) = edge[1];
        emit_mapped_polyline(
            &mut out,
            samples,
            id,
            x,
            y,
            z,
            world_scale,
            thickness * 1.15,
            accent,
            focal_z,
            scatter_dz,
            group_id,
            |t| map_cylindrical_point(u0 + (u1 - u0) * t, v0 + (v1 - v0) * t, radius, eye),
        );
    }

    // Cylindrical mirror wireframe (base circle, top circle at z = 2.0, 8 vertical ribs)
    let mirror_color = [0.85, 0.92, 1.0, (color[3] * 0.72).clamp(0.2, 1.0)];
    let cyl_h = 2.0;
    let ring_segs = 32usize;
    for i in 0..ring_segs {
        let a0 = (i as f64 / ring_segs as f64) * std::f64::consts::TAU;
        let a1 = ((i + 1) as f64 / ring_segs as f64) * std::f64::consts::TAU;
        push_stroke(
            &mut out,
            id,
            [radius * a0.cos(), radius * a0.sin(), 0.0],
            [radius * a1.cos(), radius * a1.sin(), 0.0],
            x,
            y,
            z,
            world_scale,
            thickness * 0.85,
            mirror_color,
            focal_z,
            scatter_dz,
            group_id,
        );
        push_stroke(
            &mut out,
            id,
            [radius * a0.cos(), radius * a0.sin(), cyl_h],
            [radius * a1.cos(), radius * a1.sin(), cyl_h],
            x,
            y,
            z,
            world_scale,
            thickness * 0.85,
            mirror_color,
            focal_z,
            scatter_dz,
            group_id,
        );
    }
    for i in 0..8 {
        let a = (i as f64 / 8.0) * std::f64::consts::TAU;
        push_stroke(
            &mut out,
            id,
            [radius * a.cos(), radius * a.sin(), 0.0],
            [radius * a.cos(), radius * a.sin(), cyl_h],
            x,
            y,
            z,
            world_scale,
            thickness * 0.7,
            mirror_color,
            focal_z,
            scatter_dz,
            group_id,
        );
    }

    // 5 Optical reflection rays V -> P -> S
    let ray_color = [1.0, 0.45, 0.88, (color[3] * 0.8).clamp(0.2, 1.0)];
    for &u in &[-0.8, -0.4, 0.0, 0.4, 0.8] {
        if let Some(s_hit) = map_cylindrical_point(u, 0.0, radius, eye) {
            let q = [u * (0.88 * radius), 0.0, 0.38 * eye[2]];
            if let Some(d_unit) = normalize3(sub3(q, eye)) {
                let a = d_unit[0] * d_unit[0] + d_unit[1] * d_unit[1];
                let b = 2.0 * (eye[0] * d_unit[0] + eye[1] * d_unit[1]);
                let c = eye[0] * eye[0] + eye[1] * eye[1] - radius * radius;
                let disc = (b * b - 4.0 * a * c).max(0.0);
                let t = (-b - disc.sqrt()) / (2.0 * a);
                let p = [
                    eye[0] + t * d_unit[0],
                    eye[1] + t * d_unit[1],
                    eye[2] + t * d_unit[2],
                ];
                push_stroke(
                    &mut out,
                    id,
                    eye,
                    p,
                    x,
                    y,
                    z,
                    world_scale,
                    thickness * 0.65,
                    ray_color,
                    focal_z,
                    scatter_dz,
                    group_id,
                );
                push_stroke(
                    &mut out,
                    id,
                    p,
                    [s_hit[0], s_hit[1], 0.0],
                    x,
                    y,
                    z,
                    world_scale,
                    thickness * 0.65,
                    ray_color,
                    focal_z,
                    scatter_dz,
                    group_id,
                );
            }
        }
    }

    out
}

/// Generate a 3D conical mirror inside-out anamorphosis sculpture around `(x, y, z)`.
#[allow(clippy::too_many_arguments)]
pub fn generate_conical_anamorph(
    id: u32,
    x: f32,
    y: f32,
    z: f64,
    scale: f32,
    detail: f32,
    thickness: f32,
    color: [f32; 4],
    focal_z: f64,
    scatter_dz: f32,
    group_id: u32,
) -> Vec<StrokeRecord> {
    let radius = 1.0;
    let cone_height = 1.55;
    let eye_z = 4.2;
    let world_scale = (scale.max(10.0) as f64) * 0.16;
    let samples = resolve_subdiv(detail, 16, 48, 28);
    let mut out = Vec::new();

    // Cartesian grid inside the unit disk (|u|, |v| clipped inside r <= 0.96)
    let grid_vals = [-0.6, -0.3, 0.0, 0.3, 0.6];
    for &g in &grid_vals {
        let max_t = (0.95_f64 * 0.95 - g * g).max(0.0).sqrt();
        if max_t > 0.05 {
            emit_mapped_polyline(
                &mut out,
                samples,
                id,
                x,
                y,
                z,
                world_scale,
                thickness,
                color,
                focal_z,
                scatter_dz,
                group_id,
                |t| map_conical_point(-max_t + 2.0 * max_t * t, g, radius, cone_height, eye_z),
            );
            emit_mapped_polyline(
                &mut out,
                samples,
                id,
                x,
                y,
                z,
                world_scale,
                thickness,
                color,
                focal_z,
                scatter_dz,
                group_id,
                |t| map_conical_point(g, -max_t + 2.0 * max_t * t, radius, cone_height, eye_z),
            );
        }
    }

    // Concentric rings in virtual disk -> inside-out rings on base plane
    let accent = [0.42, 0.96, 1.0, color[3]];
    for &r_ring in &[0.32, 0.62, 0.92] {
        emit_mapped_polyline(
            &mut out,
            samples * 2,
            id,
            x,
            y,
            z,
            world_scale,
            thickness * 1.1,
            accent,
            focal_z,
            scatter_dz,
            group_id,
            |t| {
                let a = t * std::f64::consts::TAU;
                map_conical_point(r_ring * a.cos(), r_ring * a.sin(), radius, cone_height, eye_z)
            },
        );
    }

    // Conical mirror wireframe
    let mirror_color = [0.85, 0.92, 1.0, (color[3] * 0.72).clamp(0.2, 1.0)];
    let ring_segs = 32usize;
    for i in 0..ring_segs {
        let a0 = (i as f64 / ring_segs as f64) * std::f64::consts::TAU;
        let a1 = ((i + 1) as f64 / ring_segs as f64) * std::f64::consts::TAU;
        push_stroke(
            &mut out,
            id,
            [radius * a0.cos(), radius * a0.sin(), 0.0],
            [radius * a1.cos(), radius * a1.sin(), 0.0],
            x,
            y,
            z,
            world_scale,
            thickness * 0.85,
            mirror_color,
            focal_z,
            scatter_dz,
            group_id,
        );
    }
    for i in 0..10 {
        let a = (i as f64 / 10.0) * std::f64::consts::TAU;
        push_stroke(
            &mut out,
            id,
            [radius * a.cos(), radius * a.sin(), 0.0],
            [0.0, 0.0, cone_height],
            x,
            y,
            z,
            world_scale,
            thickness * 0.75,
            mirror_color,
            focal_z,
            scatter_dz,
            group_id,
        );
    }

    // 5 Optical reflection rays V -> P -> S
    let ray_color = [1.0, 0.52, 0.9, (color[3] * 0.8).clamp(0.2, 1.0)];
    let eye = [0.0, 0.0, eye_z];
    for i in 0..5 {
        let a = (i as f64 / 5.0) * std::f64::consts::TAU;
        let r_disk = 0.45;
        let u = r_disk * a.cos();
        let v = r_disk * a.sin();
        if let Some(s_hit) = map_conical_point(u, v, radius, cone_height, eye_z) {
            let rho = r_disk * radius;
            let denom = radius * (eye_z / cone_height) - rho;
            let s = (radius * (eye_z / cone_height - 1.0)) / denom;
            let p = [s * rho * a.cos(), s * rho * a.sin(), eye_z * (1.0 - s)];
            push_stroke(
                &mut out,
                id,
                eye,
                p,
                x,
                y,
                z,
                world_scale,
                thickness * 0.65,
                ray_color,
                focal_z,
                scatter_dz,
                group_id,
            );
            push_stroke(
                &mut out,
                id,
                p,
                [s_hit[0], s_hit[1], 0.0],
                x,
                y,
                z,
                world_scale,
                thickness * 0.65,
                ray_color,
                focal_z,
                scatter_dz,
                group_id,
            );
        }
    }

    out
}

/// Generate a 3D hemispherical mirror anamorphosis sculpture around `(x, y, z)`.
#[allow(clippy::too_many_arguments)]
pub fn generate_spherical_anamorph(
    id: u32,
    x: f32,
    y: f32,
    z: f64,
    scale: f32,
    detail: f32,
    thickness: f32,
    color: [f32; 4],
    focal_z: f64,
    scatter_dz: f32,
    group_id: u32,
) -> Vec<StrokeRecord> {
    let radius = 1.0;
    let eye_z = 6.5;
    let world_scale = (scale.max(10.0) as f64) * 0.14;
    let samples = resolve_subdiv(detail, 16, 48, 28);
    let mut out = Vec::new();

    // Polar rings in the downward-reflecting band r_disk in [0.78, 0.97]
    for &r_band in &[0.78, 0.84, 0.90, 0.96] {
        emit_mapped_polyline(
            &mut out,
            samples * 2,
            id,
            x,
            y,
            z,
            world_scale,
            thickness,
            color,
            focal_z,
            scatter_dz,
            group_id,
            |t| {
                let a = t * std::f64::consts::TAU;
                map_spherical_point(r_band * a.cos(), r_band * a.sin(), radius, eye_z)
            },
        );
    }

    // Radial spokes + sinusoidal rose modulation in the downward band
    let accent = [0.42, 0.96, 1.0, color[3]];
    for i in 0..12 {
        let a = (i as f64 / 12.0) * std::f64::consts::TAU;
        emit_mapped_polyline(
            &mut out,
            samples,
            id,
            x,
            y,
            z,
            world_scale,
            thickness,
            accent,
            focal_z,
            scatter_dz,
            group_id,
            |t| {
                let r_band = 0.78 + 0.18 * t;
                map_spherical_point(r_band * a.cos(), r_band * a.sin(), radius, eye_z)
            },
        );
    }

    // Hemispherical mirror wireframe
    let mirror_color = [0.85, 0.92, 1.0, (color[3] * 0.72).clamp(0.2, 1.0)];
    let ring_segs = 32usize;
    for &lat in &[0.0_f64, 0.5, 1.0] {
        let z_h = radius * lat.sin();
        let r_h = radius * lat.cos();
        if r_h > 0.05 {
            for i in 0..ring_segs {
                let a0 = (i as f64 / ring_segs as f64) * std::f64::consts::TAU;
                let a1 = ((i + 1) as f64 / ring_segs as f64) * std::f64::consts::TAU;
                push_stroke(
                    &mut out,
                    id,
                    [r_h * a0.cos(), r_h * a0.sin(), z_h],
                    [r_h * a1.cos(), r_h * a1.sin(), z_h],
                    x,
                    y,
                    z,
                    world_scale,
                    thickness * 0.8,
                    mirror_color,
                    focal_z,
                    scatter_dz,
                    group_id,
                );
            }
        }
    }
    for i in 0..6 {
        let az = (i as f64 / 6.0) * std::f64::consts::PI;
        let arc_segs = 24usize;
        for j in 0..arc_segs {
            let p0 = (j as f64 / arc_segs as f64) * std::f64::consts::PI;
            let p1 = ((j + 1) as f64 / arc_segs as f64) * std::f64::consts::PI;
            push_stroke(
                &mut out,
                id,
                [radius * p0.cos() * az.cos(), radius * p0.cos() * az.sin(), radius * p0.sin()],
                [radius * p1.cos() * az.cos(), radius * p1.cos() * az.sin(), radius * p1.sin()],
                x,
                y,
                z,
                world_scale,
                thickness * 0.7,
                mirror_color,
                focal_z,
                scatter_dz,
                group_id,
            );
        }
    }

    // 4 Optical reflection rays V -> P -> S
    let ray_color = [1.0, 0.45, 0.88, (color[3] * 0.8).clamp(0.2, 1.0)];
    let eye = [0.0, 0.0, eye_z];
    let r_horizon = (radius * eye_z) / (eye_z * eye_z - radius * radius).sqrt();
    for i in 0..4 {
        let a = (i as f64 / 4.0) * std::f64::consts::TAU + 0.4;
        let r_band = 0.86;
        let u = r_band * a.cos();
        let v = r_band * a.sin();
        if let Some(s_hit) = map_spherical_point(u, v, radius, eye_z) {
            if let Some(d_unit) = normalize3(sub3([u * r_horizon, v * r_horizon, 0.0], eye)) {
                let b = 2.0 * dot3(eye, d_unit);
                let c = eye_z * eye_z - radius * radius;
                let t = (-b - (b * b - 4.0 * c).max(0.0).sqrt()) * 0.5;
                let p = [
                    eye[0] + t * d_unit[0],
                    eye[1] + t * d_unit[1],
                    eye[2] + t * d_unit[2],
                ];
                push_stroke(
                    &mut out,
                    id,
                    eye,
                    p,
                    x,
                    y,
                    z,
                    world_scale,
                    thickness * 0.65,
                    ray_color,
                    focal_z,
                    scatter_dz,
                    group_id,
                );
                push_stroke(
                    &mut out,
                    id,
                    p,
                    [s_hit[0], s_hit[1], 0.0],
                    x,
                    y,
                    z,
                    world_scale,
                    thickness * 0.65,
                    ray_color,
                    focal_z,
                    scatter_dz,
                    group_id,
                );
            }
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn det3(a: [f64; 3], b: [f64; 3], c: [f64; 3]) -> f64 {
        a[0] * (b[1] * c[2] - b[2] * c[1])
            - a[1] * (b[0] * c[2] - b[2] * c[0])
            + a[2] * (b[0] * c[1] - b[1] * c[0])
    }

    #[test]
    fn law_of_reflection_holds_to_machine_precision() {
        let d = normalize3([0.35, 0.72, -0.59]).unwrap();
        let n = normalize3([-0.25, -0.60, 0.76]).unwrap();
        let r = reflect_ray(d, n);

        // Unit length
        assert!((norm3(r) - 1.0).abs() < 1e-12);
        // Equal angles of incidence and reflection: d · n == -r · n
        assert!((dot3(d, n) + dot3(r, n)).abs() < 1e-12);
        // Coplanarity: det[d, n, r] == 0
        assert!(det3(d, n, r).abs() < 1e-12);
    }

    #[test]
    fn conical_mapping_inverts_radially_inside_out() {
        let r = 1.0;
        let h = 1.6;
        let eye_z = 4.0;

        let s1 = map_conical_point(0.25, 0.0, r, h, eye_z).expect("inner point");
        let s2 = map_conical_point(0.75, 0.0, r, h, eye_z).expect("outer point");
        let s_edge = map_conical_point(0.99999, 0.0, r, h, eye_z).expect("edge point");

        let rb1 = (s1[0] * s1[0] + s1[1] * s1[1]).sqrt();
        let rb2 = (s2[0] * s2[0] + s2[1] * s2[1]).sqrt();
        let rb_edge = (s_edge[0] * s_edge[0] + s_edge[1] * s_edge[1]).sqrt();

        // Inside-out radial inversion: r1 < r2 => r_base(r1) > r_base(r2) > R
        assert!(rb1 > rb2 && rb2 > r);
        // Boundary continuity: r -> R => r_base -> R
        assert!((rb_edge - r).abs() < 1e-3);
    }

    #[test]
    fn cylindrical_mapping_preserves_left_right_symmetry() {
        let eye = [0.0, -3.5, 2.8];
        let left = map_cylindrical_point(-0.45, 0.25, 1.0, eye).expect("left");
        let right = map_cylindrical_point(0.45, 0.25, 1.0, eye).expect("right");
        assert!((left[0] + right[0]).abs() < 1e-12);
        assert!((left[1] - right[1]).abs() < 1e-12);
    }

    #[test]
    fn spherical_mapping_and_all_generators_produce_valid_strokes() {
        let sp = map_spherical_point(0.86, 0.0, 1.0, 6.5).expect("valid downward band");
        assert!(sp[0].is_finite() && sp[1].is_finite());
        assert!(sp[0] > 1.0);

        let cyl = generate_cylindrical_anamorph(
            1,
            0.0,
            0.0,
            -1000.0,
            240.0,
            0.5,
            1.5,
            [0.3, 0.9, 1.0, 1.0],
            -1000.0,
            0.0,
            1,
        );
        let cone = generate_conical_anamorph(
            2,
            0.0,
            0.0,
            -2000.0,
            240.0,
            0.5,
            1.5,
            [0.3, 0.9, 1.0, 1.0],
            -2000.0,
            0.0,
            2,
        );
        let sph = generate_spherical_anamorph(
            3,
            0.0,
            0.0,
            -3000.0,
            240.0,
            0.5,
            1.5,
            [0.3, 0.9, 1.0, 1.0],
            -3000.0,
            0.0,
            3,
        );

        assert!(cyl.len() > 100);
        assert!(cone.len() > 100);
        assert!(sph.len() > 100);
        for s in cyl.iter().chain(cone.iter()).chain(sph.iter()) {
            assert!(s.x0.is_finite() && s.y0.is_finite() && s.z0.is_finite());
            assert!(s.x1.is_finite() && s.y1.is_finite() && s.z1.is_finite());
        }
    }
}

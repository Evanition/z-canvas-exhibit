//! Deterministic pure-Rust 3D procedural vector generators (Lorenz, Thomas, Hilbert).

use crate::font_data::{hash_u32, StrokeRecord};

#[inline]
fn rk4_step<F>(pos: [f64; 3], dt: f64, deriv: F) -> [f64; 3]
where
    F: Fn([f64; 3]) -> [f64; 3],
{
    let k1 = deriv(pos);
    let p2 = [
        pos[0] + 0.5 * dt * k1[0],
        pos[1] + 0.5 * dt * k1[1],
        pos[2] + 0.5 * dt * k1[2],
    ];
    let k2 = deriv(p2);
    let p3 = [
        pos[0] + 0.5 * dt * k2[0],
        pos[1] + 0.5 * dt * k2[1],
        pos[2] + 0.5 * dt * k2[2],
    ];
    let k3 = deriv(p3);
    let p4 = [
        pos[0] + dt * k3[0],
        pos[1] + dt * k3[1],
        pos[2] + dt * k3[2],
    ];
    let k4 = deriv(p4);
    [
        pos[0] + (dt / 6.0) * (k1[0] + 2.0 * k2[0] + 2.0 * k3[0] + k4[0]),
        pos[1] + (dt / 6.0) * (k1[1] + 2.0 * k2[1] + 2.0 * k3[1] + k4[1]),
        pos[2] + (dt / 6.0) * (k1[2] + 2.0 * k2[2] + 2.0 * k3[2] + k4[2]),
    ]
}

#[inline]
fn resolve_segment_count(detail: f32) -> usize {
    if !detail.is_finite() || detail <= 0.0 {
        1200
    } else if detail <= 1.0 {
        400 + (detail * 1600.0).round() as usize
    } else if detail <= 10.0 {
        let norm = ((detail - 1.0) / 9.0).clamp(0.0, 1.0);
        400 + (norm * 1600.0).round() as usize
    } else {
        (detail.round() as usize).clamp(400, 2000)
    }
}

#[inline]
fn gradient_color(base: [f32; 4], t: f32) -> [f32; 4] {
    let wave = (t * std::f32::consts::PI).sin();
    [
        (base[0] * (0.82 + 0.28 * (1.0 - t)) + 0.08 * t).clamp(0.0, 1.0),
        (base[1] * (0.82 + 0.22 * wave) + 0.06 * (1.0 - t)).clamp(0.0, 1.0),
        (base[2] * (0.82 + 0.28 * t) + 0.08 * (1.0 - t)).clamp(0.0, 1.0),
        base[3],
    ]
}

#[allow(clippy::too_many_arguments)]
fn points_to_strokes(
    id: u32,
    points: &[[f64; 3]],
    cx: f32,
    cy: f32,
    cz: f64,
    scale: f32,
    thickness: f32,
    color: [f32; 4],
    focal_z: f64,
    scatter_dz: f32,
    group_id: u32,
) -> Vec<StrokeRecord> {
    if points.len() < 2 {
        return Vec::new();
    }

    let mut min_p = [f64::INFINITY; 3];
    let mut max_p = [f64::NEG_INFINITY; 3];
    for p in points {
        for i in 0..3 {
            if p[i] < min_p[i] {
                min_p[i] = p[i];
            }
            if p[i] > max_p[i] {
                max_p[i] = p[i];
            }
        }
    }

    let center = [
        0.5 * (min_p[0] + max_p[0]),
        0.5 * (min_p[1] + max_p[1]),
        0.5 * (min_p[2] + max_p[2]),
    ];
    let half_span = [
        0.5 * (max_p[0] - min_p[0]),
        0.5 * (max_p[1] - min_p[1]),
        0.5 * (max_p[2] - min_p[2]),
    ];
    let norm = half_span[0].max(half_span[1]).max(half_span[2]).max(1e-6);
    let half_scale = (scale.max(1.0) * 0.5) as f64;
    let inv_norm = half_scale / norm;

    let seg_count = points.len() - 1;
    let is_anamorphic = if scatter_dz.abs() > 1e-4 { 1.0 } else { 0.0 };
    let thick = thickness.max(0.5);

    let mut strokes = Vec::with_capacity(seg_count);
    for (idx, pair) in points.windows(2).enumerate() {
        let p0 = pair[0];
        let p1 = pair[1];
        let t = idx as f32 / seg_count.max(1) as f32;
        let dz_offset = if is_anamorphic > 0.5 {
            let h = hash_u32(id ^ group_id.wrapping_mul(0x9E37_79B9) ^ (idx as u32));
            let unit = (h as f64 / u32::MAX as f64) as f32;
            (unit * 2.0 - 1.0) * scatter_dz
        } else {
            0.0
        };

        strokes.push(StrokeRecord {
            id,
            x0: cx + ((p0[0] - center[0]) * inv_norm) as f32,
            y0: cy + ((p0[1] - center[1]) * inv_norm) as f32,
            z0: cz + (p0[2] - center[2]) * inv_norm,
            x1: cx + ((p1[0] - center[0]) * inv_norm) as f32,
            y1: cy + ((p1[1] - center[1]) * inv_norm) as f32,
            z1: cz + (p1[2] - center[2]) * inv_norm,
            focal_z,
            thickness: thick,
            color: gradient_color(color, t),
            dz_offset,
            is_anamorphic,
            velocity_stretch: 1.0,
            group_id,
        });
    }
    strokes
}

/// Generate a Lorenz strange attractor (`sigma=10, rho=28, beta=8/3`) via RK4 integration.
#[allow(clippy::too_many_arguments)]
pub fn generate_lorenz_attractor(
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
    const SIGMA: f64 = 10.0;
    const RHO: f64 = 28.0;
    const BETA: f64 = 8.0 / 3.0;
    const DT: f64 = 0.0065;

    let deriv = |p: [f64; 3]| -> [f64; 3] {
        [
            SIGMA * (p[1] - p[0]),
            p[0] * (RHO - p[2]) - p[1],
            p[0] * p[1] - BETA * p[2],
        ]
    };

    let mut pos = [0.1, 0.0, 0.0];
    for _ in 0..240 {
        pos = rk4_step(pos, DT, deriv);
    }

    let segments = resolve_segment_count(detail);
    let mut points = Vec::with_capacity(segments + 1);
    points.push(pos);
    for _ in 0..segments {
        pos = rk4_step(pos, DT, deriv);
        points.push(pos);
    }

    points_to_strokes(
        id,
        &points,
        x,
        y,
        z,
        scale,
        thickness,
        color,
        focal_z,
        scatter_dz,
        group_id,
    )
}

/// Generate a Thomas cyclically symmetric strange attractor (`b=0.208186`) via RK4 integration.
#[allow(clippy::too_many_arguments)]
pub fn generate_thomas_attractor(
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
    const B: f64 = 0.208186;
    const DT: f64 = 0.14;

    let deriv = |p: [f64; 3]| -> [f64; 3] {
        [
            p[1].sin() - B * p[0],
            p[2].sin() - B * p[1],
            p[0].sin() - B * p[2],
        ]
    };

    let mut pos = [1.1, 1.1, -0.01];
    for _ in 0..200 {
        pos = rk4_step(pos, DT, deriv);
    }

    let segments = resolve_segment_count(detail);
    let mut points = Vec::with_capacity(segments + 1);
    points.push(pos);
    for _ in 0..segments {
        pos = rk4_step(pos, DT, deriv);
        points.push(pos);
    }

    points_to_strokes(
        id,
        &points,
        x,
        y,
        z,
        scale,
        thickness,
        color,
        focal_z,
        scatter_dz,
        group_id,
    )
}

#[inline]
fn hilbert_d2xy(n: u32, mut d: u32) -> (u32, u32) {
    let mut x = 0u32;
    let mut y = 0u32;
    let mut s = 1u32;
    while s < n {
        let rx = 1 & (d / 2);
        let ry = 1 & (d ^ rx);
        if ry == 0 {
            if rx == 1 {
                x = s - 1 - x;
                y = s - 1 - y;
            }
            std::mem::swap(&mut x, &mut y);
        }
        x += s * rx;
        y += s * ry;
        d /= 4;
        s *= 2;
    }
    (x, y)
}

/// Generate a 2D space-filling Hilbert curve of order `1..=5` with subtle sinusoidal Z-relief.
#[allow(clippy::too_many_arguments)]
pub fn generate_hilbert_curve(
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
    let order: u32 = if !detail.is_finite() || detail <= 0.0 {
        3
    } else if detail < 1.0 {
        1 + (detail * 4.0).round() as u32
    } else {
        (detail.round() as u32).clamp(1, 5)
    };

    let n = 1u32 << order;
    let total_pts = n * n;
    let span = (n - 1).max(1) as f64;
    let s = scale.max(1.0) as f64;

    let mut points = Vec::with_capacity(total_pts as usize);
    for d in 0..total_pts {
        let (hx, hy) = hilbert_d2xy(n, d);
        let nx = (hx as f64 / span) - 0.5;
        let ny = (hy as f64 / span) - 0.5;
        let nz = (nx * std::f64::consts::TAU).sin()
            * (ny * std::f64::consts::TAU).cos()
            * 0.14;
        points.push([nx * s, ny * s, nz * s]);
    }

    let seg_count = points.len().saturating_sub(1);
    let is_anamorphic = if scatter_dz.abs() > 1e-4 { 1.0 } else { 0.0 };
    let thick = thickness.max(0.5);
    let mut strokes = Vec::with_capacity(seg_count);

    for (idx, pair) in points.windows(2).enumerate() {
        let p0 = pair[0];
        let p1 = pair[1];
        let t = idx as f32 / seg_count.max(1) as f32;
        let dz_offset = if is_anamorphic > 0.5 {
            let h = hash_u32(id ^ group_id.wrapping_mul(0x9E37_79B9) ^ (idx as u32));
            let unit = (h as f64 / u32::MAX as f64) as f32;
            (unit * 2.0 - 1.0) * scatter_dz
        } else {
            0.0
        };

        strokes.push(StrokeRecord {
            id,
            x0: x + p0[0] as f32,
            y0: y + p0[1] as f32,
            z0: z + p0[2],
            x1: x + p1[0] as f32,
            y1: y + p1[1] as f32,
            z1: z + p1[2],
            focal_z,
            thickness: thick,
            color: gradient_color(color, t),
            dz_offset,
            is_anamorphic,
            velocity_stretch: 1.0,
            group_id,
        });
    }

    strokes
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lorenz_attractor_generates_normalized_bounded_strokes() {
        let strokes = generate_lorenz_attractor(
            1,
            10.0,
            -20.0,
            -500.0,
            200.0,
            0.5,
            2.0,
            [0.2, 0.8, 1.0, 1.0],
            -500.0,
            0.0,
            3,
        );
        assert_eq!(strokes.len(), 1200);
        for s in &strokes {
            assert!((s.x0 - 10.0).abs() <= 100.0 + 1e-3);
            assert!((s.y0 - (-20.0)).abs() <= 100.0 + 1e-3);
            assert!((s.z0 - (-500.0)).abs() <= 100.0 + 1e-3);
            assert_eq!(s.is_anamorphic, 0.0);
        }
        // Verify deterministic
        let strokes2 = generate_lorenz_attractor(
            1,
            10.0,
            -20.0,
            -500.0,
            200.0,
            0.5,
            2.0,
            [0.2, 0.8, 1.0, 1.0],
            -500.0,
            0.0,
            3,
        );
        assert_eq!(strokes[0].x0, strokes2[0].x0);
        assert_eq!(strokes[600].z1, strokes2[600].z1);
    }

    #[test]
    fn thomas_attractor_respects_detail_bounds_and_scatter() {
        let low = generate_thomas_attractor(
            2,
            0.0,
            0.0,
            -2000.0,
            300.0,
            0.001,
            1.5,
            [1.0, 0.4, 0.8, 1.0],
            -2000.0,
            180.0,
            4,
        );
        assert!((400..=2000).contains(&low.len()));
        assert_eq!(low[0].is_anamorphic, 1.0);
        assert!(low.iter().all(|s| s.dz_offset.abs() <= 180.0));

        let high = generate_thomas_attractor(
            3,
            0.0,
            0.0,
            -2000.0,
            300.0,
            5000.0,
            1.5,
            [1.0, 0.4, 0.8, 1.0],
            -2000.0,
            0.0,
            4,
        );
        assert_eq!(high.len(), 2000);
    }

    #[test]
    fn hilbert_curve_matches_order_segment_counts() {
        let ord2 = generate_hilbert_curve(
            10,
            0.0,
            0.0,
            0.0,
            100.0,
            2.0,
            1.5,
            [0.5, 1.0, 0.7, 1.0],
            0.0,
            0.0,
            1,
        );
        assert_eq!(ord2.len(), 15); // 4^2 - 1

        let ord4 = generate_hilbert_curve(
            11,
            0.0,
            0.0,
            0.0,
            100.0,
            4.0,
            1.5,
            [0.5, 1.0, 0.7, 1.0],
            0.0,
            0.0,
            1,
        );
        assert_eq!(ord4.len(), 255); // 4^4 - 1

        let clamped = generate_hilbert_curve(
            12,
            0.0,
            0.0,
            0.0,
            100.0,
            9.0,
            1.5,
            [0.5, 1.0, 0.7, 1.0],
            0.0,
            0.0,
            1,
        );
        assert_eq!(clamped.len(), 1023); // clamped to order 5: 4^5 - 1
    }
}

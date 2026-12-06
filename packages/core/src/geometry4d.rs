//! Pure-Rust `f64` 4D Euclidean & Spherical Geometry engine ($SO(4)$, 24-cell `{3,4,3}`,
//! Hopf fibration $S^3 \to S^2$, and stereographically projected Clifford torus $S^1 \times S^1$).

use crate::font_data::{hash_u32, StrokeRecord};

#[inline]
fn givens(p: &mut [f64; 4], i: usize, j: usize, angle: f64) {
    if angle != 0.0 {
        let (s, c) = angle.sin_cos();
        let a = p[i];
        let b = p[j];
        p[i] = c * a - s * b;
        p[j] = s * a + c * b;
    }
}

/// 6-plane Givens rotation in $SO(4)$ (`xy, xz, xw, yz, yw, zw` angles in radians).
#[inline]
pub fn rotate_so4(
    mut p: [f64; 4],
    xy: f64,
    xz: f64,
    xw: f64,
    yz: f64,
    yw: f64,
    zw: f64,
) -> [f64; 4] {
    givens(&mut p, 0, 1, xy);
    givens(&mut p, 0, 2, xz);
    givens(&mut p, 0, 3, xw);
    givens(&mut p, 1, 2, yz);
    givens(&mut p, 1, 3, yw);
    givens(&mut p, 2, 3, zw);
    p
}

/// Stereographic projection from $\mathbb{R}^4$ (typically $S^3$) to $\mathbb{R}^3$ from pole `(0, 0, 0, pole_w)`.
#[inline]
pub fn stereographic_project(p: [f64; 4], pole_w: f64) -> [f64; 3] {
    let denom = pole_w - p[3];
    let safe_denom = if denom.abs() < 1e-4 {
        if denom >= 0.0 { 1e-4 } else { -1e-4 }
    } else {
        denom
    };
    [p[0] / safe_denom, p[1] / safe_denom, p[2] / safe_denom]
}

/// Exact 24 vertices of the regular 4D 24-cell (`{3,4,3}`) on unit $S^3$.
pub fn polytope_24cell_vertices() -> Vec<[f64; 4]> {
    let inv_sqrt2 = std::f64::consts::FRAC_1_SQRT_2;
    let mut verts = Vec::with_capacity(24);
    for i in 0..4 {
        for j in (i + 1)..4 {
            for &s1 in &[-1.0_f64, 1.0_f64] {
                for &s2 in &[-1.0_f64, 1.0_f64] {
                    let mut v = [0.0_f64; 4];
                    v[i] = s1 * inv_sqrt2;
                    v[j] = s2 * inv_sqrt2;
                    verts.push(v);
                }
            }
        }
    }
    verts
}

/// Exact 96 unit-length edges of the unit-$S^3$ 24-cell (`{3,4,3}`).
pub fn polytope_24cell_edges(verts: &[[f64; 4]]) -> Vec<(usize, usize)> {
    let mut edges = Vec::with_capacity(96);
    for a in 0..verts.len() {
        for b in (a + 1)..verts.len() {
            let dx = verts[a][0] - verts[b][0];
            let dy = verts[a][1] - verts[b][1];
            let dz = verts[a][2] - verts[b][2];
            let dw = verts[a][3] - verts[b][3];
            let d2 = dx * dx + dy * dy + dz * dz + dw * dw;
            if (d2 - 1.0).abs() < 1e-6 {
                edges.push((a, b));
            }
        }
    }
    edges
}

/// Exact Hopf fiber point on unit $S^3$ for latitude `eta`, fiber phase `xi1`, and base phase `xi2`.
#[inline]
pub fn hopf_fiber_point(eta: f64, xi1: f64, xi2: f64) -> [f64; 4] {
    let ce = eta.cos();
    let se = eta.sin();
    let a = xi1 + xi2;
    let b = xi1 - xi2;
    [ce * a.cos(), ce * a.sin(), se * b.cos(), se * b.sin()]
}

/// Exact point on the flat Clifford torus $S^1 \times S^1 \subset S^3$.
#[inline]
pub fn clifford_torus_point(u: f64, v: f64) -> [f64; 4] {
    let s = std::f64::consts::FRAC_1_SQRT_2;
    [s * u.cos(), s * u.sin(), s * v.cos(), s * v.sin()]
}

#[inline]
fn w_depth_color(base: [f32; 4], w_norm: f64) -> [f32; 4] {
    // Map w in [-1, 1] from luminous magenta (w < 0) to electric cyan (w > 0), tinted by `base`.
    let t = (0.5 * (w_norm.clamp(-1.0, 1.0) + 1.0)) as f32;
    let cyan = [0.18_f32, 0.94_f32, 1.0_f32];
    let magenta = [0.96_f32, 0.34_f32, 0.92_f32];
    [
        (0.65 * (magenta[0] * (1.0 - t) + cyan[0] * t) + 0.35 * base[0]).clamp(0.0, 1.0),
        (0.65 * (magenta[1] * (1.0 - t) + cyan[1] * t) + 0.35 * base[1]).clamp(0.0, 1.0),
        (0.65 * (magenta[2] * (1.0 - t) + cyan[2] * t) + 0.35 * base[2]).clamp(0.0, 1.0),
        base[3],
    ]
}

#[allow(clippy::too_many_arguments)]
fn emit_projected_segments(
    id: u32,
    segments: &[([f64; 3], [f64; 3], f64)],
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
    if segments.is_empty() {
        return Vec::new();
    }

    let mut max_r = 1e-6_f64;
    for &(p0, p1, _) in segments {
        for p in [p0, p1] {
            let r = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt();
            if r > max_r {
                max_r = r;
            }
        }
    }

    let half_scale = (scale.max(1.0) as f64) * 0.5;
    let inv_norm = half_scale / max_r;
    let is_anamorphic = if scatter_dz.abs() > 1e-4 { 1.0 } else { 0.0 };
    let thick = thickness.max(0.5);

    let mut out = Vec::with_capacity(segments.len());
    for (idx, &(p0, p1, w_avg)) in segments.iter().enumerate() {
        let dz_offset = if is_anamorphic > 0.5 {
            let h = hash_u32(id ^ group_id.wrapping_mul(0x9E37_79B9) ^ (idx as u32));
            let unit = (h as f64 / u32::MAX as f64) as f32;
            (unit * 2.0 - 1.0) * scatter_dz
        } else {
            0.0
        };

        out.push(StrokeRecord {
            id,
            x0: cx + (p0[0] * inv_norm) as f32,
            y0: cy + (p0[1] * inv_norm) as f32,
            z0: cz + p0[2] * inv_norm,
            x1: cx + (p1[0] * inv_norm) as f32,
            y1: cy + (p1[1] * inv_norm) as f32,
            z1: cz + p1[2] * inv_norm,
            focal_z,
            thickness: thick,
            color: w_depth_color(color, w_avg),
            dz_offset,
            is_anamorphic,
            velocity_stretch: 1.0,
            group_id,
        });
    }
    out
}

/// Generate the regular 4D 24-cell (`{3,4,3}`, 24 vertices, 96 edges) with $SO(4)$ rotation,
/// stereographic projection into $\mathbb{R}^3$, and $w$-depth cyan/magenta shading.
#[allow(clippy::too_many_arguments)]
pub fn generate_polytope_24cell(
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
    let verts = polytope_24cell_vertices();
    let edges = polytope_24cell_edges(&verts);

    let rot_verts: Vec<[f64; 4]> = verts
        .iter()
        .map(|&v| rotate_so4(v, 0.34, 0.21, 0.62, 0.19, 0.48, 0.27))
        .collect();
    let proj_verts: Vec<[f64; 3]> = rot_verts
        .iter()
        .map(|&v| stereographic_project(v, 1.85))
        .collect();

    let subdiv = if detail.is_finite() && detail >= 2.0 {
        (detail.round() as usize).clamp(1, 4)
    } else {
        2
    };

    let mut segs = Vec::with_capacity(edges.len() * subdiv);
    for (a, b) in edges {
        let va = rot_verts[a];
        let vb = rot_verts[b];
        if subdiv <= 1 {
            segs.push((proj_verts[a], proj_verts[b], 0.5 * (va[3] + vb[3])));
        } else {
            for s in 0..subdiv {
                let t0 = s as f64 / subdiv as f64;
                let t1 = (s + 1) as f64 / subdiv as f64;
                let p4_0 = [
                    va[0] + (vb[0] - va[0]) * t0,
                    va[1] + (vb[1] - va[1]) * t0,
                    va[2] + (vb[2] - va[2]) * t0,
                    va[3] + (vb[3] - va[3]) * t0,
                ];
                let p4_1 = [
                    va[0] + (vb[0] - va[0]) * t1,
                    va[1] + (vb[1] - va[1]) * t1,
                    va[2] + (vb[2] - va[2]) * t1,
                    va[3] + (vb[3] - va[3]) * t1,
                ];
                segs.push((
                    stereographic_project(p4_0, 1.85),
                    stereographic_project(p4_1, 1.85),
                    0.5 * (p4_0[3] + p4_1[3]),
                ));
            }
        }
    }

    emit_projected_segments(
        id, &segs, x, y, z, scale, thickness, color, focal_z, scatter_dz, group_id,
    )
}

/// Generate linked Villarceau circle fibers of the Hopf fibration $S^3 \to S^2$
/// stereographically projected into $\mathbb{R}^3$.
#[allow(clippy::too_many_arguments)]
pub fn generate_hopf_fibration(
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
    let quality = if !detail.is_finite() || detail <= 0.0 {
        1.0
    } else if detail <= 1.0 {
        0.5 + detail as f64 * 0.8
    } else {
        (detail as f64 / 4.0).clamp(0.5, 1.5)
    };

    let loop_steps = ((28.0 * quality).round() as usize).clamp(18, 44);
    let latitudes: &[(f64, usize)] = &[
        (0.28, 6),
        (0.52, 8),
        (0.7853981633974483, 10),
        (1.04, 8),
        (1.26, 6),
    ];

    let mut segs = Vec::new();
    for &(eta, fiber_count) in latitudes {
        let count = ((fiber_count as f64 * quality).round() as usize).max(4);
        for k in 0..count {
            let xi2 = (k as f64 / count as f64) * std::f64::consts::PI;
            let mut prev_3d = None;
            let mut prev_w = 0.0;
            for step in 0..=loop_steps {
                let xi1 = (step as f64 / loop_steps as f64) * std::f64::consts::TAU;
                let p4 = rotate_so4(
                    hopf_fiber_point(eta, xi1, xi2),
                    0.18,
                    0.22,
                    0.44,
                    0.15,
                    0.30,
                    0.20,
                );
                let p3 = stereographic_project(p4, 1.55);
                if let Some(p_prev) = prev_3d {
                    segs.push((p_prev, p3, 0.5 * (prev_w + p4[3])));
                }
                prev_3d = Some(p3);
                prev_w = p4[3];
            }
        }
    }

    emit_projected_segments(
        id, &segs, x, y, z, scale, thickness, color, focal_z, scatter_dz, group_id,
    )
}

/// Generate a flat Clifford torus $S^1 \times S^1 \subset S^3$ stereographically projected into
/// a Dupin cyclide meridian/parallel wireframe in $\mathbb{R}^3$.
#[allow(clippy::too_many_arguments)]
pub fn generate_clifford_torus(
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
    let quality = if !detail.is_finite() || detail <= 0.0 {
        1.0
    } else if detail <= 1.0 {
        0.5 + detail as f64 * 0.8
    } else {
        (detail as f64 / 4.0).clamp(0.5, 1.5)
    };

    let ring_count = ((14.0 * quality).round() as usize).clamp(8, 22);
    let ring_steps = ((28.0 * quality).round() as usize).clamp(18, 40);

    let mut segs = Vec::with_capacity(ring_count * ring_steps * 2);

    // Parallels (fixed u, sweeping v)
    for iu in 0..ring_count {
        let u = (iu as f64 / ring_count as f64) * std::f64::consts::TAU;
        let mut prev_3d = None;
        let mut prev_w = 0.0;
        for iv in 0..=ring_steps {
            let v = (iv as f64 / ring_steps as f64) * std::f64::consts::TAU;
            let p4 = rotate_so4(
                clifford_torus_point(u, v),
                0.20,
                0.24,
                0.58,
                0.16,
                0.36,
                0.22,
            );
            let p3 = stereographic_project(p4, 1.55);
            if let Some(p_prev) = prev_3d {
                segs.push((p_prev, p3, 0.5 * (prev_w + p4[3])));
            }
            prev_3d = Some(p3);
            prev_w = p4[3];
        }
    }

    // Meridians (fixed v, sweeping u)
    for iv in 0..ring_count {
        let v = (iv as f64 / ring_count as f64) * std::f64::consts::TAU;
        let mut prev_3d = None;
        let mut prev_w = 0.0;
        for iu in 0..=ring_steps {
            let u = (iu as f64 / ring_steps as f64) * std::f64::consts::TAU;
            let p4 = rotate_so4(
                clifford_torus_point(u, v),
                0.20,
                0.24,
                0.58,
                0.16,
                0.36,
                0.22,
            );
            let p3 = stereographic_project(p4, 1.55);
            if let Some(p_prev) = prev_3d {
                segs.push((p_prev, p3, 0.5 * (prev_w + p4[3])));
            }
            prev_3d = Some(p3);
            prev_w = p4[3];
        }
    }

    emit_projected_segments(
        id, &segs, x, y, z, scale, thickness, color, focal_z, scatter_dz, group_id,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn so4_rotation_preserves_4d_euclidean_norm() {
        let p: [f64; 4] = [0.42, -0.71, 0.33, 0.46];
        let norm_before = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2] + p[3] * p[3]).sqrt();
        let q = rotate_so4(p, 0.51, -1.12, 0.77, 0.33, -0.84, 1.41);
        let norm_after = (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]).sqrt();
        assert!((norm_before - norm_after).abs() < 1e-12);
    }

    #[test]
    fn polytope_24cell_has_exact_24_vertices_and_96_unit_edges() {
        let verts = polytope_24cell_vertices();
        assert_eq!(verts.len(), 24);
        for v in &verts {
            let norm = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2] + v[3] * v[3]).sqrt();
            assert!((norm - 1.0).abs() < 1e-12);
        }
        let edges = polytope_24cell_edges(&verts);
        assert_eq!(edges.len(), 96);
        for (a, b) in edges {
            let d2 = (0..4)
                .map(|k| (verts[a][k] - verts[b][k]).powi(2))
                .sum::<f64>();
            assert!((d2.sqrt() - 1.0).abs() < 1e-12);
        }
    }

    #[test]
    fn hopf_and_clifford_points_lie_on_unit_s3() {
        for &eta in &[0.2, 0.785, 1.3] {
            for &xi1 in &[0.0, 1.1, 2.7] {
                let p = hopf_fiber_point(eta, xi1, 0.8);
                let norm = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2] + p[3] * p[3]).sqrt();
                assert!((norm - 1.0).abs() < 1e-12);
            }
        }

        for &u in &[0.0, 0.9, 2.4] {
            for &v in &[0.3, 1.7, 4.2] {
                let c = clifford_torus_point(u, v);
                assert!(((c[0] * c[0] + c[1] * c[1]) - 0.5).abs() < 1e-12);
                assert!(((c[2] * c[2] + c[3] * c[3]) - 0.5).abs() < 1e-12);
            }
        }
    }

    #[test]
    fn all_three_4d_generators_produce_finite_non_empty_strokes() {
        let s24 = generate_polytope_24cell(
            1,
            0.0,
            0.0,
            -3200.0,
            260.0,
            2.0,
            1.5,
            [0.3, 0.9, 1.0, 1.0],
            -3200.0,
            0.0,
            7,
        );
        let shopf = generate_hopf_fibration(
            2,
            0.0,
            0.0,
            -3200.0,
            260.0,
            1.0,
            1.5,
            [0.3, 0.9, 1.0, 1.0],
            -3200.0,
            0.0,
            7,
        );
        let scliff = generate_clifford_torus(
            3,
            0.0,
            0.0,
            -3200.0,
            260.0,
            1.0,
            1.5,
            [0.3, 0.9, 1.0, 1.0],
            -3200.0,
            0.0,
            7,
        );

        assert_eq!(s24.len(), 96 * 2);
        assert!(shopf.len() > 200);
        assert!(scliff.len() > 200);
        for s in s24.iter().chain(shopf.iter()).chain(scliff.iter()) {
            assert!(s.x0.is_finite() && s.y0.is_finite() && s.z0.is_finite());
            assert!(s.x1.is_finite() && s.y1.is_finite() && s.z1.is_finite());
        }
    }
}

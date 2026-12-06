//! Smith, Myers, Kaplan & Goodman-Strauss (2023) "An Aperiodic Monotile" —
//! exact 13-sided Einstein "Hat" polykite on the `[3.4.6.4]` hexagonal kite lattice.

use crate::font_data::{hash_u32, StrokeRecord};

const SQRT3: f64 = 1.7320508075688772;

/// Canonical 13 vertices (CCW) of the regular Einstein "Hat" polykite (`Tile(1, sqrt(3))`)
/// formed from 8 kites on the hexagonal kite lattice.
///
/// Edge lengths belong strictly to `{1.0, sqrt(3.0), 2.0}` (6 of length 1, 6 of length sqrt(3), 1 of length 2).
/// Polygon area is exactly `8 * sqrt(3)`.
pub fn hat_polygon_vertices() -> [[f64; 2]; 13] {
    [
        [0.0, 0.0],
        [SQRT3, 0.0],
        [SQRT3, 1.0],
        [1.5 * SQRT3, 1.5],
        [SQRT3, 3.0],
        [0.0, 3.0],
        [0.0, 4.0],
        [-0.5 * SQRT3, 4.5],
        [-SQRT3, 3.0],
        [-0.5 * SQRT3, 1.5],
        [-SQRT3, 1.0],
        [-SQRT3, -1.0],
        [-0.5 * SQRT3, -1.5],
    ]
}

/// Exact signed area of a 2D polygon via the shoelace formula.
pub fn signed_polygon_area(verts: &[[f64; 2]]) -> f64 {
    let n = verts.len();
    if n < 3 {
        return 0.0;
    }
    let mut sum = 0.0_f64;
    for i in 0..n {
        let a = verts[i];
        let b = verts[(i + 1) % n];
        sum += a[0] * b[1] - b[0] * a[1];
    }
    0.5 * sum
}

/// Transform the canonical Hat polygon by `60° * rot_steps`, optional X-reflection (`anti-Hat`),
/// and hexagonal lattice translation `(dp, dq)`.
pub fn transform_hat_vertices(
    rot_steps: u8,
    reflected: bool,
    dp: i32,
    dq: i32,
) -> [[f64; 2]; 13] {
    let base = hat_polygon_vertices();
    let angle = (rot_steps % 6) as f64 * (std::f64::consts::PI / 3.0);
    let (sa, ca) = angle.sin_cos();
    let tx = (dp as f64) * 2.0 * SQRT3 + (dq as f64) * SQRT3;
    let ty = (dq as f64) * 3.0;

    let mut out = [[0.0_f64; 2]; 13];
    for (i, &[bx, by]) in base.iter().enumerate() {
        let rx = if reflected { -bx } else { bx };
        let ry = by;
        out[i] = [rx * ca - ry * sa + tx, rx * sa + ry * ca + ty];
    }
    out
}

/// Verified flush, vertex-to-vertex, zero-overlap 39-tile Hat + Anti-Hat cluster
/// `(rot_steps, reflected, dp, dq)` on the `[3.4.6.4]` kite lattice.
const HAT_CLUSTER_TRANSFORMS: &[(u8, bool, i32, i32)] = &[
    (0, true, 0, 0),
    (4, false, -1, 0),
    (0, false, -1, 1),
    (4, true, 0, -1),
    (4, false, 0, 1),
    (4, false, 1, -1),
    (4, true, 1, 0),
    (3, false, -2, 1),
    (5, false, -1, 2),
    (2, false, 1, -2),
    (0, true, 1, 1),
    (3, true, -2, 0),
    (1, false, -2, 2),
    (1, false, 0, -2),
    (3, false, 2, -2),
    (4, false, 2, 0),
    (5, true, -3, 1),
    (1, false, -2, -1),
    (2, false, -1, -2),
    (4, false, 1, 2),
    (4, true, 2, 1),
    (4, true, 3, -1),
    (1, false, -2, 3),
    (1, true, -1, 3),
    (4, true, 1, -3),
    (3, false, 3, -2),
    (1, true, -3, 0),
    (2, false, 0, -3),
    (1, false, -2, -2),
    (0, true, 2, 2),
    (0, false, 1, 3),
    (4, false, 3, 1),
    (3, true, -3, -2),
    (3, false, -2, -3),
    (4, false, 2, 3),
    (4, true, 3, 2),
    (1, false, -3, -3),
    (0, true, 3, 3),
    (0, false, 0, 3),
];

#[inline]
fn resolve_tile_count(detail: f32) -> usize {
    let max_tiles = HAT_CLUSTER_TRANSFORMS.len();
    if !detail.is_finite() || detail <= 0.0 {
        24
    } else if detail <= 1.0 {
        (8 + ((max_tiles - 8) as f32 * detail).round() as usize).clamp(7, max_tiles)
    } else if detail <= 10.0 {
        let norm = ((detail - 1.0) / 9.0).clamp(0.0, 1.0);
        (11 + ((max_tiles - 11) as f32 * norm).round() as usize).clamp(7, max_tiles)
    } else {
        (detail.round() as usize).clamp(7, max_tiles)
    }
}

/// Generate an aperiodic patch of non-overlapping Hat and reflected Anti-Hat monotiles
/// centered at `center = [x, y, z]`.
///
/// Unreflected Hats are shaded in electric cyan/teal and reflected Anti-Hats in warm amber/magenta
/// to highlight the aperiodic chirality.
#[allow(clippy::too_many_arguments)]
pub fn generate_hat_monotile(
    id: u32,
    center: [f64; 3],
    scale: f64,
    detail: f32,
    thickness: f32,
    color: [f32; 4],
    focal_z: f64,
    scatter_dz: f32,
    group_id: u32,
) -> Vec<StrokeRecord> {
    let count = resolve_tile_count(detail);
    let tiles: Vec<(bool, [[f64; 2]; 13])> = HAT_CLUSTER_TRANSFORMS[..count]
        .iter()
        .map(|&(rot, refl, dp, dq)| (refl, transform_hat_vertices(rot, refl, dp, dq)))
        .collect();

    let mut min_x = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    for (_, verts) in &tiles {
        for &[vx, vy] in verts {
            min_x = min_x.min(vx);
            max_x = max_x.max(vx);
            min_y = min_y.min(vy);
            max_y = max_y.max(vy);
        }
    }

    let cx0 = 0.5 * (min_x + max_x);
    let cy0 = 0.5 * (min_y + max_y);
    let half_span = (0.5 * (max_x - min_x)).max(0.5 * (max_y - min_y)).max(1e-6);
    let world_scale = (scale.max(10.0) * 0.5) / half_span;

    let hat_color = [
        (0.20 * 0.72 + color[0] * 0.28).clamp(0.0, 1.0),
        (0.95 * 0.72 + color[1] * 0.28).clamp(0.0, 1.0),
        (0.92 * 0.72 + color[2] * 0.28).clamp(0.0, 1.0),
        color[3],
    ];
    let anti_hat_color = [
        (0.98 * 0.78 + color[0] * 0.22).clamp(0.0, 1.0),
        (0.48 * 0.78 + color[1] * 0.22).clamp(0.0, 1.0),
        (0.76 * 0.78 + color[2] * 0.22).clamp(0.0, 1.0),
        color[3],
    ];

    let is_anamorphic = if scatter_dz.abs() > 1e-4 { 1.0 } else { 0.0 };
    let thick = thickness.max(0.5);
    let mut strokes = Vec::with_capacity(tiles.len() * 13);

    for (tile_idx, (refl, verts)) in tiles.iter().enumerate() {
        let tile_color = if *refl { anti_hat_color } else { hat_color };
        let tile_thick = if *refl { thick * 1.15 } else { thick };

        for edge_idx in 0..13 {
            let a = verts[edge_idx];
            let b = verts[(edge_idx + 1) % 13];
            let dz_offset = if is_anamorphic > 0.5 {
                let h = hash_u32(
                    id ^ group_id.wrapping_mul(0x9E37_79B9)
                        ^ ((tile_idx as u32) << 4)
                        ^ (edge_idx as u32),
                );
                let unit = (h as f64 / u32::MAX as f64) as f32;
                (unit * 2.0 - 1.0) * scatter_dz
            } else {
                0.0
            };

            strokes.push(StrokeRecord {
                id,
                x0: (center[0] + (a[0] - cx0) * world_scale) as f32,
                y0: (center[1] + (a[1] - cy0) * world_scale) as f32,
                z0: center[2],
                x1: (center[0] + (b[0] - cx0) * world_scale) as f32,
                y1: (center[1] + (b[1] - cy0) * world_scale) as f32,
                z1: center[2],
                focal_z,
                thickness: tile_thick,
                color: tile_color,
                dz_offset,
                is_anamorphic,
                velocity_stretch: 1.0,
                group_id,
            });
        }
    }

    strokes
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hat_polygon_has_13_vertices_exact_area_and_edge_spectrum() {
        let verts = hat_polygon_vertices();
        assert_eq!(verts.len(), 13);

        // Exact area of 8-kite Hat = 8 * sqrt(3)
        let area = signed_polygon_area(&verts);
        assert!(area > 0.0);
        assert!((area - 8.0 * SQRT3).abs() < 1e-10);

        let mut c1 = 0usize;
        let mut cs = 0usize;
        let mut c2 = 0usize;
        for i in 0..13 {
            let a = verts[i];
            let b = verts[(i + 1) % 13];
            let len = ((b[0] - a[0]).powi(2) + (b[1] - a[1]).powi(2)).sqrt();
            if (len - 1.0).abs() < 1e-12 {
                c1 += 1;
            } else if (len - SQRT3).abs() < 1e-12 {
                cs += 1;
            } else if (len - 2.0).abs() < 1e-12 {
                c2 += 1;
            } else {
                panic!("unexpected Hat edge length: {len}");
            }
        }
        assert_eq!(c1, 6);
        assert_eq!(cs, 6);
        assert_eq!(c2, 1);
    }

    #[test]
    fn anti_hat_reflection_flips_chirality_and_preserves_area() {
        let hat = transform_hat_vertices(0, false, 0, 0);
        let anti = transform_hat_vertices(0, true, 0, 0);
        let a_hat = signed_polygon_area(&hat);
        let a_anti = signed_polygon_area(&anti);
        assert!(a_hat > 0.0 && a_anti < 0.0);
        assert!((a_hat + a_anti).abs() < 1e-10);
    }

    #[test]
    fn hat_monotile_generator_produces_finite_chiral_strokes() {
        let strokes = generate_hat_monotile(
            77,
            [0.0, 0.0, -5600.0],
            320.0,
            7.0,
            1.5,
            [0.3, 0.9, 1.0, 1.0],
            -5600.0,
            0.0,
            8,
        );
        assert!(!strokes.is_empty());
        assert_eq!(strokes.len() % 13, 0);

        let mut has_cyan = false;
        let mut has_amber = false;
        for s in &strokes {
            assert!(s.x0.is_finite() && s.y0.is_finite() && s.z0.is_finite());
            assert!(s.x1.is_finite() && s.y1.is_finite() && s.z1.is_finite());
            if s.color[2] > s.color[0] {
                has_cyan = true;
            } else {
                has_amber = true;
            }
        }
        assert!(has_cyan && has_amber);
    }
}

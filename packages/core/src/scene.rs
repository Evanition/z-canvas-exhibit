//! CPU scene storage (`f64` Z coords), GPU buffer conversion, raycast hit-testing, and screen projection.

use std::collections::HashMap;

use crate::camera::{Camera, EYE_FOCAL_OFFSET};
use crate::font_data::{BitpackGlyphRecord, StrokeRecord};
use crate::types::{
    BitpackGlyphGpu, NodeGpu, StrokeGpu, NODE_FLAG_HOVERED, NODE_FLAG_INTERACTIVE,
    NODE_FLAG_VISIBLE,
};

/// CPU-side node record with authoritative `f64` Z coordinate.
#[derive(Clone, Debug)]
pub struct NodeRecord {
    pub id: u32,
    pub x: f32,
    pub y: f32,
    pub z: f64,
    pub scale: f32,
    pub width: f32,
    pub height: f32,
    pub rotation: f32,
    pub flags: u32,
    pub color: [f32; 4],
    pub chamber_id: u32,
    pub corner_radius: f32,
    pub border_width: f32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RaycastHit {
    pub node_id: u32,
    pub world_x: f32,
    pub world_y: f32,
    pub world_z: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ProjectedNode {
    pub screen_x: f32,
    pub screen_y: f32,
    pub scale: f32,
    pub visible: bool,
}

#[derive(Default)]
pub struct Scene {
    pub nodes: Vec<NodeRecord>,
    pub strokes: Vec<StrokeRecord>,
    pub glyphs: Vec<BitpackGlyphRecord>,
    node_index_by_id: HashMap<u32, usize>,
    pub hovered_node_id: Option<u32>,
    pub nodes_dirty: bool,
    pub strokes_dirty: bool,
    pub glyphs_dirty: bool,
}

impl Scene {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn add_node(&mut self, node: NodeRecord) {
        if let Some(&existing_idx) = self.node_index_by_id.get(&node.id) {
            self.nodes[existing_idx] = node;
        } else {
            let idx = self.nodes.len();
            self.node_index_by_id.insert(node.id, idx);
            self.nodes.push(node);
        }
        self.nodes_dirty = true;
    }

    pub fn add_stroke(&mut self, stroke: StrokeRecord) {
        self.strokes.push(stroke);
        self.strokes_dirty = true;
    }

    pub fn add_strokes<I: IntoIterator<Item = StrokeRecord>>(&mut self, iter: I) {
        self.strokes.extend(iter);
        self.strokes_dirty = true;
    }

    pub fn add_glyphs<I: IntoIterator<Item = BitpackGlyphRecord>>(&mut self, iter: I) {
        self.glyphs.extend(iter);
        self.glyphs_dirty = true;
    }

    pub fn mark_all_dirty(&mut self) {
        if !self.nodes.is_empty() {
            self.nodes_dirty = true;
        }
        if !self.strokes.is_empty() {
            self.strokes_dirty = true;
        }
        if !self.glyphs.is_empty() {
            self.glyphs_dirty = true;
        }
    }

    pub fn get_node(&self, node_id: u32) -> Option<&NodeRecord> {
        self.node_index_by_id
            .get(&node_id)
            .and_then(|&idx| self.nodes.get(idx))
    }

    /// Update hovered node flag. Returns `true` if `hovered_node_id` changed.
    pub fn set_hovered_node(&mut self, next_id: Option<u32>) -> bool {
        if self.hovered_node_id == next_id {
            return false;
        }
        if let Some(prev_id) = self.hovered_node_id {
            if let Some(&idx) = self.node_index_by_id.get(&prev_id) {
                self.nodes[idx].flags &= !NODE_FLAG_HOVERED;
                self.nodes_dirty = true;
            }
        }
        if let Some(id) = next_id {
            if let Some(&idx) = self.node_index_by_id.get(&id) {
                self.nodes[idx].flags |= NODE_FLAG_HOVERED;
                self.nodes_dirty = true;
            }
        }
        self.hovered_node_id = next_id;
        true
    }

    /// Build origin-relative `NodeGpu` slice for GPU upload.
    pub fn build_node_gpu_vec(&self, origin_shift: f64) -> Vec<NodeGpu> {
        self.nodes
            .iter()
            .map(|n| NodeGpu {
                pos_scale: [n.x, n.y, (n.z - origin_shift) as f32, n.scale],
                size_rot_flags: [n.width, n.height, n.rotation, f32::from_bits(n.flags)],
                color: n.color,
                extra: [
                    f32::from_bits(n.id),
                    f32::from_bits(n.chamber_id),
                    n.corner_radius,
                    n.border_width,
                ],
            })
            .collect()
    }

    /// Build origin-relative `StrokeGpu` slice for GPU upload.
    pub fn build_stroke_gpu_vec(&self, origin_shift: f64) -> Vec<StrokeGpu> {
        self.strokes
            .iter()
            .map(|s| StrokeGpu {
                start_focal: [
                    s.x0,
                    s.y0,
                    (s.z0 - origin_shift) as f32,
                    (s.focal_z - origin_shift) as f32,
                ],
                end_thickness: [s.x1, s.y1, (s.z1 - origin_shift) as f32, s.thickness],
                color: s.color,
                scatter_meta: [
                    s.dz_offset,
                    s.is_anamorphic,
                    s.velocity_stretch,
                    f32::from_bits(s.group_id),
                ],
            })
            .collect()
    }

    /// Build origin-relative `BitpackGlyphGpu` slice for GPU upload.
    pub fn build_glyph_gpu_vec(&self, origin_shift: f64) -> Vec<BitpackGlyphGpu> {
        self.glyphs
            .iter()
            .map(|g| BitpackGlyphGpu {
                pos_size: [g.x, g.y, (g.z - origin_shift) as f32, g.glyph_scale],
                color: g.color,
                glyph_meta: [
                    g.char_index,
                    g.decrypt_threshold.to_bits(),
                    g.hash_seed,
                    g.flags,
                ],
            })
            .collect()
    }

    /// Raycast against interactive visible nodes in `[near, far]` from `camera`'s eye.
    pub fn raycast(
        &self,
        camera: &Camera,
        ndc_x: f32,
        ndc_y: f32,
        aspect: f32,
        near: f32,
        far: f32,
    ) -> Option<RaycastHit> {
        let (eye, right, up, forward) = camera.camera_basis();
        let fov = camera.effective_fov_rad(aspect);
        let f_len = 1.0 / (fov * 0.5).tan();
        let sx = f_len / aspect.max(1e-4);
        let sy = f_len;

        let dir = [
            (ndc_x / sx) * right[0] + (ndc_y / sy) * up[0] + forward[0],
            (ndc_x / sx) * right[1] + (ndc_y / sy) * up[1] + forward[1],
            (ndc_x / sx) * right[2] + (ndc_y / sy) * up[2] + forward[2],
        ];
        if dir[2] >= -1e-6 {
            return None;
        }

        let mut best_dist = f32::INFINITY;
        let mut best_hit: Option<RaycastHit> = None;

        for n in &self.nodes {
            if (n.flags & NODE_FLAG_VISIBLE) == 0 || (n.flags & NODE_FLAG_INTERACTIVE) == 0 {
                continue;
            }
            let wz_rel = (n.z - camera.origin_shift) as f32;
            let dist = (wz_rel - eye[2]) / dir[2];
            if dist < near || dist > far || dist >= best_dist {
                continue;
            }

            let wx = eye[0] + dist * dir[0];
            let wy = eye[1] + dist * dir[1];

            let dx = wx - n.x;
            let dy = wy - n.y;
            let (lx, ly) = if n.rotation.abs() > 1e-6 {
                let c = n.rotation.cos();
                let s = n.rotation.sin();
                (dx * c + dy * s, -dx * s + dy * c)
            } else {
                (dx, dy)
            };

            let hw = 0.5 * n.width * n.scale;
            let hh = 0.5 * n.height * n.scale;
            if lx.abs() <= hw && ly.abs() <= hh {
                best_dist = dist;
                best_hit = Some(RaycastHit {
                    node_id: n.id,
                    world_x: wx,
                    world_y: wy,
                    world_z: n.z,
                });
            }
        }

        best_hit
    }

    /// Project a registered node's center into CSS-pixel screen coordinates.
    pub fn project_to_screen(
        &self,
        node_id: u32,
        camera: &Camera,
        width: u32,
        height: u32,
    ) -> ProjectedNode {
        let Some(node) = self.get_node(node_id) else {
            return ProjectedNode {
                screen_x: 0.0,
                screen_y: 0.0,
                scale: 0.0,
                visible: false,
            };
        };

        if (node.flags & NODE_FLAG_VISIBLE) == 0 {
            return ProjectedNode {
                screen_x: 0.0,
                screen_y: 0.0,
                scale: 0.0,
                visible: false,
            };
        }

        let vp = camera.view_proj_matrix(width, height);
        let wz_rel = (node.z - camera.origin_shift) as f32;
        let clip_x = vp[0][0] * node.x + vp[1][0] * node.y + vp[2][0] * wz_rel + vp[3][0];
        let clip_y = vp[0][1] * node.x + vp[1][1] * node.y + vp[2][1] * wz_rel + vp[3][1];
        let clip_z = vp[0][2] * node.x + vp[1][2] * node.y + vp[2][2] * wz_rel + vp[3][2];
        let clip_w = vp[0][3] * node.x + vp[1][3] * node.y + vp[2][3] * wz_rel + vp[3][3];

        if clip_w < camera.near || clip_w > camera.far || clip_w <= 1e-5 {
            return ProjectedNode {
                screen_x: 0.0,
                screen_y: 0.0,
                scale: 0.0,
                visible: false,
            };
        }

        let ndc_x = clip_x / clip_w;
        let ndc_y = clip_y / clip_w;
        let ndc_z = clip_z / clip_w;

        let w = width.max(1) as f32;
        let h = height.max(1) as f32;
        let screen_x = (ndc_x * 0.5 + 0.5) * w;
        let screen_y = (0.5 - ndc_y * 0.5) * h;
        let scale = (EYE_FOCAL_OFFSET as f32 / clip_w) * node.scale;
        let visible = ndc_z >= 0.0 && ndc_z <= 1.0 && ndc_x.abs() <= 1.0 && ndc_y.abs() <= 1.0;

        ProjectedNode {
            screen_x,
            screen_y,
            scale,
            visible,
        }
    }

    pub fn clear(&mut self) {
        self.nodes.clear();
        self.strokes.clear();
        self.glyphs.clear();
        self.node_index_by_id.clear();
        self.hovered_node_id = None;
        self.nodes_dirty = false;
        self.strokes_dirty = false;
        self.glyphs_dirty = false;
    }

    /// Remove all nodes, strokes, and bitpack glyphs belonging to `group_id` / `chamber_id`.
    pub fn clear_group(&mut self, group_id: u32) {
        let nodes_before = self.nodes.len();
        self.nodes.retain(|n| n.chamber_id != group_id);
        if self.nodes.len() != nodes_before {
            self.node_index_by_id.clear();
            for (idx, n) in self.nodes.iter().enumerate() {
                self.node_index_by_id.insert(n.id, idx);
            }
            if let Some(hid) = self.hovered_node_id {
                if !self.node_index_by_id.contains_key(&hid) {
                    self.hovered_node_id = None;
                }
            }
            self.nodes_dirty = true;
        }

        let strokes_before = self.strokes.len();
        self.strokes.retain(|s| s.group_id != group_id);
        if self.strokes.len() != strokes_before {
            self.strokes_dirty = true;
        }

        let glyphs_before = self.glyphs.len();
        self.glyphs.retain(|g| g.chamber_id != group_id);
        if self.glyphs.len() != glyphs_before {
            self.glyphs_dirty = true;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_node(id: u32, x: f32, y: f32, z: f64, width: f32, height: f32, flags: u32) -> NodeRecord {
        NodeRecord {
            id,
            x,
            y,
            z,
            scale: 1.0,
            width,
            height,
            rotation: 0.0,
            flags,
            color: [1.0, 1.0, 1.0, 1.0],
            chamber_id: 1,
            corner_radius: 8.0,
            border_width: 1.0,
        }
    }

    #[test]
    fn raycast_picks_closest_interactive_visible_node() {
        let mut scene = Scene::new();
        // Farther node
        scene.add_node(make_node(
            1,
            0.0,
            0.0,
            -500.0,
            200.0,
            200.0,
            NODE_FLAG_VISIBLE | NODE_FLAG_INTERACTIVE,
        ));
        // Closer node
        scene.add_node(make_node(
            2,
            0.0,
            0.0,
            -100.0,
            200.0,
            200.0,
            NODE_FLAG_VISIBLE | NODE_FLAG_INTERACTIVE,
        ));
        // Even closer, but NOT interactive
        scene.add_node(make_node(3, 0.0, 0.0, 100.0, 200.0, 200.0, NODE_FLAG_VISIBLE));
        // Behind camera near plane (eye at +600, z=650 -> dist = -50)
        scene.add_node(make_node(
            4,
            0.0,
            0.0,
            650.0,
            200.0,
            200.0,
            NODE_FLAG_VISIBLE | NODE_FLAG_INTERACTIVE,
        ));

        let cam = Camera::new(0.1, 50000.0, false);
        let hit = scene
            .raycast(&cam, 0.0, 0.0, 16.0 / 9.0, cam.near, cam.far)
            .expect("should hit node 2");
        assert_eq!(hit.node_id, 2);
        assert_eq!(hit.world_z, -100.0);
    }

    #[test]
    fn project_to_screen_centers_node_at_focal_plane() {
        let mut scene = Scene::new();
        scene.add_node(make_node(
            10,
            0.0,
            0.0,
            0.0,
            100.0,
            100.0,
            NODE_FLAG_VISIBLE | NODE_FLAG_INTERACTIVE,
        ));

        let cam = Camera::new(0.1, 50000.0, false);
        let proj = scene.project_to_screen(10, &cam, 1280, 720);
        assert!(proj.visible);
        assert!((proj.screen_x - 640.0).abs() < 1e-3);
        assert!((proj.screen_y - 360.0).abs() < 1e-3);
        assert!((proj.scale - 1.0).abs() < 1e-4);
    }

    #[test]
    fn origin_shifted_gpu_upload_preserves_precision() {
        let mut scene = Scene::new();
        scene.add_node(make_node(
            7,
            12.0,
            -8.0,
            -100_050.0,
            100.0,
            80.0,
            NODE_FLAG_VISIBLE,
        ));
        let gpu = scene.build_node_gpu_vec(-100_000.0);
        assert_eq!(gpu.len(), 1);
        assert!((gpu[0].pos_scale[2] - (-50.0)).abs() < 1e-4);
        assert_eq!(gpu[0].extra[0].to_bits(), 7);
    }

    #[test]
    fn clear_group_removes_only_matching_nodes_strokes_and_glyphs() {
        let mut scene = Scene::new();
        let mut n1 = make_node(1, 0.0, 0.0, -100.0, 100.0, 100.0, NODE_FLAG_VISIBLE);
        n1.chamber_id = 900;
        let mut n2 = make_node(2, 10.0, 0.0, -200.0, 100.0, 100.0, NODE_FLAG_VISIBLE);
        n2.chamber_id = 1;
        scene.add_node(n1);
        scene.add_node(n2);
        scene.set_hovered_node(Some(1));
        scene.nodes_dirty = false;

        scene.add_strokes(crate::font_data::generate_anamorphic_strokes(
            10,
            "AB",
            0.0,
            0.0,
            -100.0,
            24.0,
            [1.0; 4],
            -100.0,
            0.05,
            900,
        ));
        scene.add_strokes(crate::font_data::generate_anamorphic_strokes(
            11,
            "CD",
            0.0,
            0.0,
            -200.0,
            24.0,
            [1.0; 4],
            -200.0,
            0.05,
            1,
        ));
        scene.strokes_dirty = false;

        scene.add_glyphs(crate::font_data::generate_bitpack_glyphs(
            20,
            "EF",
            0.0,
            0.0,
            -100.0,
            16.0,
            [1.0; 4],
            0.05,
            900,
        ));
        scene.add_glyphs(crate::font_data::generate_bitpack_glyphs(
            21,
            "GH",
            0.0,
            0.0,
            -200.0,
            16.0,
            [1.0; 4],
            0.05,
            1,
        ));
        scene.glyphs_dirty = false;

        scene.clear_group(900);

        assert_eq!(scene.nodes.len(), 1);
        assert_eq!(scene.nodes[0].id, 2);
        assert!(scene.get_node(1).is_none());
        assert_eq!(scene.get_node(2).map(|n| n.id), Some(2));
        assert_eq!(scene.hovered_node_id, None);
        assert!(scene.nodes_dirty);

        assert!(!scene.strokes.is_empty());
        assert!(scene.strokes.iter().all(|s| s.group_id == 1));
        assert!(scene.strokes_dirty);

        assert!(!scene.glyphs.is_empty());
        assert!(scene.glyphs.iter().all(|g| g.chamber_id == 1));
        assert!(scene.glyphs_dirty);
    }
}

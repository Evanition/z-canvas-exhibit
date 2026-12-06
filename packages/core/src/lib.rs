//! Z-Canvas Rust/WASM engine core.

pub mod anamorphosis;
pub mod camera;
pub mod font_data;
pub mod geometry4d;
pub mod hat_monotile;
pub mod procedural;
#[cfg(target_arch = "wasm32")]
pub mod renderer;
pub mod scene;
pub mod types;

#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

use crate::anamorphosis::{
    generate_conical_anamorph, generate_cylindrical_anamorph, generate_spherical_anamorph,
};
use crate::camera::Camera;
use crate::font_data::{
    generate_anamorphic_strokes, generate_bitpack_glyphs, StrokeRecord,
};
use crate::geometry4d::{
    generate_clifford_torus, generate_hopf_fibration, generate_polytope_24cell,
};
use crate::hat_monotile::generate_hat_monotile;
use crate::procedural::{
    generate_hilbert_curve, generate_lorenz_attractor, generate_thomas_attractor,
};
#[cfg(target_arch = "wasm32")]
use crate::renderer::Renderer;
use crate::scene::{NodeRecord, RaycastHit, Scene};
use crate::types::{
    FxUniform, METRIC_EUCLIDEAN, METRIC_NIL, OP_ADD_LINE, OP_ADD_NODE, OP_ADD_PROCEDURAL,
    OP_CLEAR_GROUP, OP_DESTROY, OP_FLY_TO, OP_KEY_STEP, OP_POINTER_DOWN, OP_POINTER_MOVE,
    OP_POINTER_UP, OP_RESIZE, OP_SET_FX, OP_SET_ORBIT, OP_SET_PORTAL_ROOM,
    OP_SET_REDUCED_MOTION, OP_SET_SCATTER, OP_SET_THEME, OP_TRIGGER_PULSE, OP_WHEEL,
};

#[cfg(target_arch = "wasm32")]
#[inline]
fn set_prop(obj: &js_sys::Object, key: &str, val: &JsValue) {
    let _ = js_sys::Reflect::set(obj, &JsValue::from_str(key), val);
}

#[cfg(target_arch = "wasm32")]
fn make_pointer_event_js(
    kind: &str,
    node_id: Option<u32>,
    x: f32,
    y: f32,
    z: f64,
    screen_x: f32,
    screen_y: f32,
) -> JsValue {
    let obj = js_sys::Object::new();
    set_prop(&obj, "kind", &JsValue::from_str(kind));
    match node_id {
        Some(id) => set_prop(&obj, "nodeId", &JsValue::from_f64(id as f64)),
        None => set_prop(&obj, "nodeId", &JsValue::NULL),
    }
    set_prop(&obj, "x", &JsValue::from_f64(x as f64));
    set_prop(&obj, "y", &JsValue::from_f64(y as f64));
    set_prop(&obj, "z", &JsValue::from_f64(z));
    set_prop(&obj, "screenX", &JsValue::from_f64(screen_x as f64));
    set_prop(&obj, "screenY", &JsValue::from_f64(screen_y as f64));
    obj.into()
}

#[cfg(target_arch = "wasm32")]
fn make_destroy_js() -> JsValue {
    let obj = js_sys::Object::new();
    set_prop(&obj, "kind", &JsValue::from_str("destroy"));
    obj.into()
}

/// Pure-Rust command result used by both WASM bindings and native unit tests.
#[derive(Debug, PartialEq)]
pub enum CommandEvent {
    None,
    Hover {
        node_id: Option<u32>,
        x: f32,
        y: f32,
        z: f64,
        screen_x: f32,
        screen_y: f32,
    },
    Click {
        hit: RaycastHit,
        screen_x: f32,
        screen_y: f32,
    },
    Resize {
        width: u32,
        height: u32,
        dpr: f32,
    },
    Destroy,
}

/// Pure-Rust FX state (LiDAR pulse, curl vortex particles, chromatic aberration, warp, metric mode, theme, orbit/focus).
#[derive(Clone, Debug)]
pub struct FxState {
    pub vortex_enabled: bool,
    pub chromatic_strength: f32,
    pub warp_strength: f32,
    pub metric_mode: u32,
    pub theme_invert: f32,
    pub pulse_origin_z: f64,
    pub pulse_radius: f32,
    pub pulse_intensity: f32,
    pub orbit_yaw: f32,
    pub orbit_pitch: f32,
    pub focus_z: f64,
    pub focus_isolation: f32,
    pub active_portal_room: f32,
    pub portal_room_fade: f32,
}

impl Default for FxState {
    fn default() -> Self {
        Self {
            vortex_enabled: false,
            chromatic_strength: 0.75,
            warp_strength: 0.85,
            metric_mode: METRIC_EUCLIDEAN,
            theme_invert: 0.0,
            pulse_origin_z: 0.0,
            pulse_radius: 0.0,
            pulse_intensity: 0.0,
            orbit_yaw: 0.0,
            orbit_pitch: 0.0,
            focus_z: 0.0,
            focus_isolation: 0.0,
            active_portal_room: 0.0,
            portal_room_fade: 0.0,
        }
    }
}

impl FxState {
    pub fn trigger_pulse(&mut self, origin_z: f64) {
        self.pulse_origin_z = origin_z;
        self.pulse_radius = 0.0;
        self.pulse_intensity = 1.0;
    }

    pub fn update(&mut self, dt_sec: f32) {
        let dt = dt_sec.clamp(0.0, 0.1);
        if self.pulse_intensity > 0.0 {
            self.pulse_radius += dt * 3200.0;
            self.pulse_intensity = (self.pulse_intensity - dt * 0.42).max(0.0);
        }
    }

    pub fn to_uniform(
        &self,
        origin_shift: f64,
        detent_lock: f32,
        hover_active: bool,
        fov_rad: f32,
        activity_energy: f32,
    ) -> FxUniform {
        FxUniform {
            pulse_params: [
                (self.pulse_origin_z - origin_shift) as f32,
                self.pulse_radius,
                self.pulse_intensity,
                self.warp_strength,
            ],
            fx_flags: [
                if self.vortex_enabled { 1.0 } else { 0.0 },
                self.chromatic_strength,
                activity_energy.clamp(0.18, 1.0),
                self.metric_mode as f32,
            ],
            instrument_params: [
                self.theme_invert,
                detent_lock,
                if hover_active { 1.0 } else { 0.0 },
                fov_rad,
            ],
            inspect_params: [
                self.orbit_yaw,
                self.orbit_pitch,
                (self.focus_z - origin_shift) as f32,
                self.focus_isolation,
            ],
            portal_params: [self.active_portal_room, self.portal_room_fade, 0.0, 0.0],
        }
    }
}

/// Pure-Rust engine state (decoupled from WebGPU `Renderer` for unit testing).
pub struct EngineState {
    pub camera: Camera,
    pub scene: Scene,
    pub fx: FxState,
    pub width: u32,
    pub height: u32,
    pub dpr: f32,
    pub bg_color: [f32; 4],
    pub smoothed_fps: f32,
    pub activity_energy: f32,
    ptr_ndc: [f32; 2],
    last_ptr_ndc: [f32; 2],
    pointer_down_pos: Option<(f32, f32)>,
}

impl EngineState {
    pub fn new(
        near: f32,
        far: f32,
        bg_color: [f32; 4],
        width: u32,
        height: u32,
        dpr: f32,
        reduced_motion: bool,
    ) -> Self {
        Self {
            camera: Camera::new(near, far, reduced_motion),
            scene: Scene::new(),
            fx: FxState::default(),
            width: width.max(1),
            height: height.max(1),
            dpr: dpr.max(1.0),
            bg_color,
            smoothed_fps: 0.0,
            activity_energy: 0.18,
            ptr_ndc: [0.0, 0.0],
            last_ptr_ndc: [0.0, 0.0],
            pointer_down_pos: None,
        }
    }

    /// Advance camera, FX, and damped activity energy envelope (`[0.18, 1.0]`).
    /// Returns `true` if floating-origin shift updated.
    pub fn step_frame(&mut self, dt_sec: f32) -> bool {
        let shifted = self.camera.update(dt_sec);
        if shifted {
            self.scene.mark_all_dirty();
        }
        self.fx.update(dt_sec);

        let dt = dt_sec.clamp(0.0, 0.1);
        let scroll_ex = (self.camera.vel_z.abs() as f32 / 1400.0).clamp(0.0, 1.0);
        let ptr_dx = self.ptr_ndc[0] - self.last_ptr_ndc[0];
        let ptr_dy = self.ptr_ndc[1] - self.last_ptr_ndc[1];
        let ptr_ex = (ptr_dx.hypot(ptr_dy) * 12.0).clamp(0.0, 0.65);
        self.last_ptr_ndc = self.ptr_ndc;

        let hover_ex = if self.scene.hovered_node_id.is_some() { 0.22 } else { 0.0 };
        let inspect_ex = if self.fx.focus_isolation > 0.05
            || self.fx.orbit_yaw.abs() > 0.01
            || self.fx.orbit_pitch.abs() > 0.01
        {
            0.45
        } else {
            0.0
        };
        let pulse_ex = self.fx.pulse_intensity * 0.9;

        let mut target_energy = (0.18 + scroll_ex + ptr_ex + hover_ex + inspect_ex + pulse_ex).clamp(0.18, 1.0);
        if self.camera.reduced_motion {
            target_energy = target_energy.min(0.22);
        }

        let rate = if target_energy > self.activity_energy { 9.0 } else { 1.6 };
        let alpha = 1.0 - (-rate * dt).exp();
        self.activity_energy =
            (self.activity_energy + (target_energy - self.activity_energy) * alpha).clamp(0.18, 1.0);

        shifted
    }

    pub fn current_fx_uniform(&self) -> FxUniform {
        self.fx.to_uniform(
            self.camera.origin_shift,
            self.camera.detent_lock(),
            self.scene.hovered_node_id.is_some(),
            self.camera.current_fov_rad,
            self.activity_energy,
        )
    }

    pub fn pixel_dimensions(&self) -> (u32, u32) {
        let pw = ((self.width as f32) * self.dpr).round().max(1.0) as u32;
        let ph = ((self.height as f32) * self.dpr).round().max(1.0) as u32;
        (pw, ph)
    }

    #[inline]
    fn screen_to_ndc(&self, x: f32, y: f32) -> (f32, f32) {
        let w = self.width.max(1) as f32;
        let h = self.height.max(1) as f32;
        ((x / w) * 2.0 - 1.0, 1.0 - (y / h) * 2.0)
    }

    #[inline]
    fn aspect(&self) -> f32 {
        (self.width.max(1) as f32) / (self.height.max(1) as f32)
    }

    pub fn process_packet(&mut self, data: &[f32]) -> CommandEvent {
        if data.is_empty() {
            return CommandEvent::None;
        }
        let opcode = data[0] as u32;
        match opcode {
            OP_RESIZE if data.len() >= 4 => {
                self.width = (data[1].round().max(1.0)) as u32;
                self.height = (data[2].round().max(1.0)) as u32;
                self.dpr = data[3].max(1.0);
                let (pw, ph) = self.pixel_dimensions();
                CommandEvent::Resize {
                    width: pw,
                    height: ph,
                    dpr: self.dpr,
                }
            }
            OP_WHEEL if data.len() >= 7 => {
                self.camera
                    .apply_wheel(data[1], data[2], data[3], data[4]);
                CommandEvent::None
            }
            OP_POINTER_MOVE if data.len() >= 4 => {
                let x = data[1];
                let y = data[2];
                let (ndc_x, ndc_y) = self.screen_to_ndc(x, y);
                self.ptr_ndc = [ndc_x, ndc_y];
                self.camera.set_pointer_ndc(ndc_x, ndc_y);
                let hit = self.scene.raycast(
                    &self.camera,
                    ndc_x,
                    ndc_y,
                    self.aspect(),
                    self.camera.near,
                    self.camera.far,
                );
                let next_id = hit.map(|h| h.node_id);
                if self.scene.set_hovered_node(next_id) {
                    let (wx, wy, wz) = match hit {
                        Some(h) => (h.world_x, h.world_y, h.world_z),
                        None => (0.0, 0.0, 0.0),
                    };
                    CommandEvent::Hover {
                        node_id: next_id,
                        x: wx,
                        y: wy,
                        z: wz,
                        screen_x: x,
                        screen_y: y,
                    }
                } else {
                    CommandEvent::None
                }
            }
            OP_POINTER_DOWN if data.len() >= 5 => {
                let x = data[1];
                let y = data[2];
                let button = data[3] as i32;
                if button == 0 {
                    self.pointer_down_pos = Some((x, y));
                }
                let (ndc_x, ndc_y) = self.screen_to_ndc(x, y);
                let hit = self.scene.raycast(
                    &self.camera,
                    ndc_x,
                    ndc_y,
                    self.aspect(),
                    self.camera.near,
                    self.camera.far,
                );
                let next_id = hit.map(|h| h.node_id);
                if self.scene.set_hovered_node(next_id) {
                    let (wx, wy, wz) = match hit {
                        Some(h) => (h.world_x, h.world_y, h.world_z),
                        None => (0.0, 0.0, 0.0),
                    };
                    CommandEvent::Hover {
                        node_id: next_id,
                        x: wx,
                        y: wy,
                        z: wz,
                        screen_x: x,
                        screen_y: y,
                    }
                } else {
                    CommandEvent::None
                }
            }
            OP_POINTER_UP if data.len() >= 5 => {
                let x = data[1];
                let y = data[2];
                let button = data[3] as i32;
                if button != 0 {
                    return CommandEvent::None;
                }
                let is_click = self
                    .pointer_down_pos
                    .take()
                    .map_or(false, |(dx, dy)| (x - dx).hypot(y - dy) <= 10.0);
                if !is_click {
                    return CommandEvent::None;
                }
                let (ndc_x, ndc_y) = self.screen_to_ndc(x, y);
                if let Some(hit) = self.scene.raycast(
                    &self.camera,
                    ndc_x,
                    ndc_y,
                    self.aspect(),
                    self.camera.near,
                    self.camera.far,
                ) {
                    CommandEvent::Click {
                        hit,
                        screen_x: x,
                        screen_y: y,
                    }
                } else {
                    CommandEvent::None
                }
            }
            OP_KEY_STEP if data.len() >= 5 => {
                self.camera
                    .apply_key_step(data[1], data[2], data[3], data[4]);
                CommandEvent::None
            }
            OP_ADD_NODE if data.len() >= 16 => {
                let id = data[1].to_bits();
                let chamber_id = data[14].to_bits();
                let flags = data[15].to_bits();
                self.scene.add_node(NodeRecord {
                    id,
                    x: data[2],
                    y: data[3],
                    z: data[4] as f64,
                    scale: 1.0,
                    width: data[5],
                    height: data[6],
                    rotation: data[7],
                    flags,
                    color: [data[8], data[9], data[10], data[11]],
                    chamber_id,
                    corner_radius: data[12],
                    border_width: data[13],
                });
                CommandEvent::None
            }
            OP_ADD_LINE if data.len() >= 16 => {
                let id = data[1].to_bits();
                let group_id = data[15].to_bits();
                self.scene.add_stroke(StrokeRecord {
                    id,
                    x0: data[2],
                    y0: data[3],
                    z0: data[4] as f64,
                    x1: data[5],
                    y1: data[6],
                    z1: data[7] as f64,
                    focal_z: data[13] as f64,
                    thickness: data[8],
                    color: [data[9], data[10], data[11], data[12]],
                    dz_offset: data[14],
                    is_anamorphic: 0.0,
                    velocity_stretch: 1.0,
                    group_id,
                });
                CommandEvent::None
            }
            OP_SET_SCATTER if data.len() >= 2 => {
                self.camera.scatter_strength = data[1];
                CommandEvent::None
            }
            OP_FLY_TO if data.len() >= 5 => {
                self.camera.fly_to(
                    data[1] as f64,
                    data[2] as f64,
                    data[3] as f64,
                    data[4],
                );
                CommandEvent::None
            }
            OP_SET_REDUCED_MOTION if data.len() >= 2 => {
                self.camera.set_reduced_motion(data[1] > 0.5);
                CommandEvent::None
            }
            OP_DESTROY => {
                self.scene.clear();
                CommandEvent::Destroy
            }
            OP_TRIGGER_PULSE if data.len() >= 2 => {
                let origin_z = if data[1] > 0.5 && data.len() >= 3 {
                    data[2] as f64
                } else {
                    self.camera.z
                };
                self.fx.trigger_pulse(origin_z);
                CommandEvent::None
            }
            OP_SET_FX if data.len() >= 4 => {
                if data[1] >= 0.0 {
                    self.fx.vortex_enabled = data[1] > 0.5;
                }
                if data[2] >= 0.0 {
                    self.fx.chromatic_strength = data[2].clamp(0.0, 2.0);
                }
                if data[3] >= 0.0 {
                    self.fx.warp_strength = data[3].clamp(0.0, 2.0);
                }
                if data.len() >= 5 && data[4] >= 0.0 {
                    self.fx.metric_mode = (data[4].round() as u32).min(METRIC_NIL);
                }
                CommandEvent::None
            }
            OP_ADD_PROCEDURAL if data.len() >= 16 => {
                let id = data[1].to_bits();
                let kind = data[2].to_bits();
                let x = data[3];
                let y = data[4];
                let z = data[5] as f64;
                let scale = data[6];
                let detail = data[7];
                let thickness = data[8];
                let color = [data[9], data[10], data[11], data[12]];
                let focal_z = data[13] as f64;
                let scatter_dz = data[14];
                let group_id = data[15].to_bits();

                let strokes = match kind {
                    0 => generate_lorenz_attractor(
                        id, x, y, z, scale, detail, thickness, color, focal_z, scatter_dz,
                        group_id,
                    ),
                    1 => generate_thomas_attractor(
                        id, x, y, z, scale, detail, thickness, color, focal_z, scatter_dz,
                        group_id,
                    ),
                    2 => generate_hilbert_curve(
                        id, x, y, z, scale, detail, thickness, color, focal_z, scatter_dz,
                        group_id,
                    ),
                    3 => generate_cylindrical_anamorph(
                        id, x, y, z, scale, detail, thickness, color, focal_z, scatter_dz,
                        group_id,
                    ),
                    4 => generate_conical_anamorph(
                        id, x, y, z, scale, detail, thickness, color, focal_z, scatter_dz,
                        group_id,
                    ),
                    5 => generate_spherical_anamorph(
                        id, x, y, z, scale, detail, thickness, color, focal_z, scatter_dz,
                        group_id,
                    ),
                    6 => generate_polytope_24cell(
                        id, x, y, z, scale, detail, thickness, color, focal_z, scatter_dz,
                        group_id,
                    ),
                    7 => generate_hopf_fibration(
                        id, x, y, z, scale, detail, thickness, color, focal_z, scatter_dz,
                        group_id,
                    ),
                    8 => generate_clifford_torus(
                        id, x, y, z, scale, detail, thickness, color, focal_z, scatter_dz,
                        group_id,
                    ),
                    9 => generate_hat_monotile(
                        id, [x as f64, y as f64, z], scale as f64, detail, thickness, color,
                        focal_z, scatter_dz, group_id,
                    ),
                    _ => Vec::new(),
                };
                if !strokes.is_empty() {
                    self.scene.add_strokes(strokes);
                }
                CommandEvent::None
            }
            OP_SET_THEME if data.len() >= 6 => {
                self.fx.theme_invert = if data[1] > 0.5 { 1.0 } else { 0.0 };
                self.bg_color = [data[2], data[3], data[4], data[5]];
                CommandEvent::None
            }
            OP_SET_ORBIT if data.len() >= 3 => {
                if data[1].is_finite() {
                    self.fx.orbit_yaw = data[1];
                }
                if data[2].is_finite() {
                    self.fx.orbit_pitch = data[2];
                }
                if data.len() >= 4 && data[3].is_finite() {
                    self.fx.focus_z = data[3] as f64;
                }
                if data.len() >= 5 && data[4].is_finite() && data[4] >= 0.0 {
                    self.fx.focus_isolation = data[4].clamp(0.0, 1.0);
                }
                CommandEvent::None
            }
            OP_SET_PORTAL_ROOM if data.len() >= 3 => {
                if data[1].is_finite() {
                    self.fx.active_portal_room = data[1].clamp(0.0, 7.0);
                }
                if data[2].is_finite() {
                    self.fx.portal_room_fade = data[2].clamp(0.0, 1.0);
                }
                CommandEvent::None
            }
            OP_CLEAR_GROUP if data.len() >= 2 => {
                let group_id = data[1].to_bits();
                self.scene.clear_group(group_id);
                CommandEvent::None
            }
            _ => CommandEvent::None,
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn add_text(
        &mut self,
        id: u32,
        x: f32,
        y: f32,
        z: f32,
        mode: u32,
        font_size: f32,
        r: f32,
        g: f32,
        b: f32,
        a: f32,
        focal_z: f32,
        letter_spacing: f32,
        chamber_id: u32,
        text: &str,
    ) {
        let color = [r, g, b, a];
        if mode == 0 {
            let strokes = generate_anamorphic_strokes(
                id,
                text,
                x,
                y,
                z as f64,
                font_size,
                color,
                focal_z as f64,
                letter_spacing,
                chamber_id,
            );
            self.scene.add_strokes(strokes);
        } else {
            let glyphs = generate_bitpack_glyphs(
                id,
                text,
                x,
                y,
                z as f64,
                font_size,
                color,
                letter_spacing,
                chamber_id,
            );
            self.scene.add_glyphs(glyphs);
        }
    }
}

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen]
pub struct ZCanvasEngine {
    state: EngineState,
    renderer: Renderer,
}

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen]
impl ZCanvasEngine {
    #[allow(clippy::too_many_arguments)]
    pub async fn new(
        canvas: web_sys::OffscreenCanvas,
        near: f32,
        far: f32,
        bg_r: f32,
        bg_g: f32,
        bg_b: f32,
        bg_a: f32,
        width: u32,
        height: u32,
        dpr: f32,
        reduced_motion: bool,
    ) -> Result<ZCanvasEngine, JsValue> {
        let bg_color = [bg_r, bg_g, bg_b, bg_a];
        let state = EngineState::new(near, far, bg_color, width, height, dpr, reduced_motion);
        let (pw, ph) = state.pixel_dimensions();
        let renderer = Renderer::new(canvas, pw, ph, bg_color)
            .await
            .map_err(|err| JsValue::from_str(&err))?;
        Ok(Self { state, renderer })
    }

    pub fn process_command_packet(&mut self, data: &[f32]) -> JsValue {
        match self.state.process_packet(data) {
            CommandEvent::None => JsValue::NULL,
            CommandEvent::Resize { width, height, .. } => {
                self.renderer.resize(width, height);
                JsValue::NULL
            }
            CommandEvent::Hover {
                node_id,
                x,
                y,
                z,
                screen_x,
                screen_y,
            } => make_pointer_event_js("hover", node_id, x, y, z, screen_x, screen_y),
            CommandEvent::Click {
                hit,
                screen_x,
                screen_y,
            } => make_pointer_event_js(
                "click",
                Some(hit.node_id),
                hit.world_x,
                hit.world_y,
                hit.world_z,
                screen_x,
                screen_y,
            ),
            CommandEvent::Destroy => make_destroy_js(),
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn add_text(
        &mut self,
        id: u32,
        x: f32,
        y: f32,
        z: f32,
        mode: u32,
        font_size: f32,
        r: f32,
        g: f32,
        b: f32,
        a: f32,
        focal_z: f32,
        letter_spacing: f32,
        chamber_id: u32,
        text: &str,
    ) {
        self.state.add_text(
            id,
            x,
            y,
            z,
            mode,
            font_size,
            r,
            g,
            b,
            a,
            focal_z,
            letter_spacing,
            chamber_id,
            text,
        );
    }

    pub fn render_frame(&mut self, dt_sec: f32) -> JsValue {
        self.state.step_frame(dt_sec);

        let origin_shift = self.state.camera.origin_shift;

        if self.state.scene.nodes_dirty {
            let gpu_nodes = self.state.scene.build_node_gpu_vec(origin_shift);
            self.renderer.upload_nodes(&gpu_nodes);
            self.state.scene.nodes_dirty = false;
        }
        if self.state.scene.strokes_dirty {
            let gpu_strokes = self.state.scene.build_stroke_gpu_vec(origin_shift);
            self.renderer.upload_strokes(&gpu_strokes);
            self.state.scene.strokes_dirty = false;
        }
        if self.state.scene.glyphs_dirty {
            let gpu_glyphs = self.state.scene.build_glyph_gpu_vec(origin_shift);
            self.renderer.upload_glyphs(&gpu_glyphs);
            self.state.scene.glyphs_dirty = false;
        }

        let uniform = self.state.camera.to_uniform(
            self.state.width,
            self.state.height,
            self.state.dpr,
            self.state.bg_color,
        );
        self.renderer.update_camera(&uniform);

        let fx_uniform = self.state.current_fx_uniform();
        self.renderer.update_fx(&fx_uniform);

        let frame_stats = self.renderer.render();

        let dt_clamped = dt_sec.clamp(0.0005, 0.25);
        let inst_fps = 1.0 / dt_clamped;
        self.state.smoothed_fps = if self.state.smoothed_fps == 0.0 {
            inst_fps
        } else {
            self.state.smoothed_fps * 0.9 + inst_fps * 0.1
        };
        let frame_time_ms = 1000.0 / self.state.smoothed_fps.max(1.0);

        let node_count = self.state.scene.nodes.len() as u32;
        let visible_nodes = frame_stats.visible_nodes.min(node_count);
        let culled_count = node_count.saturating_sub(visible_nodes);

        let obj = js_sys::Object::new();
        set_prop(&obj, "fps", &JsValue::from_f64(self.state.smoothed_fps as f64));
        set_prop(&obj, "frameTimeMs", &JsValue::from_f64(frame_time_ms as f64));
        set_prop(&obj, "cameraZ", &JsValue::from_f64(self.state.camera.z));
        set_prop(
            &obj,
            "originShift",
            &JsValue::from_f64(self.state.camera.origin_shift),
        );
        set_prop(&obj, "nodeCount", &JsValue::from_f64(node_count as f64));
        set_prop(
            &obj,
            "visibleNodes",
            &JsValue::from_f64(visible_nodes as f64),
        );
        set_prop(
            &obj,
            "strokeCount",
            &JsValue::from_f64(self.state.scene.strokes.len() as f64),
        );
        set_prop(
            &obj,
            "glyphCount",
            &JsValue::from_f64(self.state.scene.glyphs.len() as f64),
        );
        set_prop(&obj, "culledCount", &JsValue::from_f64(culled_count as f64));
        set_prop(
            &obj,
            "drawCalls",
            &JsValue::from_f64(frame_stats.draw_calls as f64),
        );
        obj.into()
    }

    pub fn project_node(&self, node_id: u32) -> JsValue {
        let proj = self.state.scene.project_to_screen(
            node_id,
            &self.state.camera,
            self.state.width,
            self.state.height,
        );
        let obj = js_sys::Object::new();
        set_prop(&obj, "x", &JsValue::from_f64(proj.screen_x as f64));
        set_prop(&obj, "y", &JsValue::from_f64(proj.screen_y as f64));
        set_prop(&obj, "scale", &JsValue::from_f64(proj.scale as f64));
        set_prop(&obj, "visible", &JsValue::from_bool(proj.visible));
        obj.into()
    }

    pub fn adapter_name(&self) -> String {
        self.renderer.adapter_name()
    }

    pub fn destroy(&mut self) {
        self.state.scene.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::{NODE_FLAG_INTERACTIVE, NODE_FLAG_VISIBLE};

    #[test]
    fn command_packet_adds_node_and_handles_hover_click() {
        let mut engine = EngineState::new(
            0.1,
            50_000.0,
            [0.05, 0.05, 0.08, 1.0],
            1280,
            720,
            2.0,
            false,
        );

        let flags = NODE_FLAG_VISIBLE | NODE_FLAG_INTERACTIVE;
        let add_node_pkt = [
            OP_ADD_NODE as f32,
            f32::from_bits(99),
            0.0,
            0.0,
            0.0,
            200.0,
            120.0,
            0.0,
            0.2,
            0.6,
            1.0,
            1.0,
            12.0,
            2.0,
            f32::from_bits(1),
            f32::from_bits(flags),
        ];
        assert_eq!(engine.process_packet(&add_node_pkt), CommandEvent::None);
        assert_eq!(engine.scene.nodes.len(), 1);
        assert!(engine.scene.nodes_dirty);

        // Move pointer to center -> should hover node 99
        let hover_ev = engine.process_packet(&[OP_POINTER_MOVE as f32, 640.0, 360.0, 0.0]);
        match hover_ev {
            CommandEvent::Hover { node_id, .. } => assert_eq!(node_id, Some(99)),
            other => panic!("expected Hover, got {other:?}"),
        }

        // Click at center -> down + up emits Click
        engine.process_packet(&[OP_POINTER_DOWN as f32, 640.0, 360.0, 0.0, 1.0]);
        let click_ev = engine.process_packet(&[OP_POINTER_UP as f32, 640.0, 360.0, 0.0, 0.0]);
        match click_ev {
            CommandEvent::Click { hit, .. } => assert_eq!(hit.node_id, 99),
            other => panic!("expected Click, got {other:?}"),
        }

        // Stray OP_POINTER_UP without preceding OP_POINTER_DOWN must not trigger Click
        let stray_up_ev = engine.process_packet(&[OP_POINTER_UP as f32, 640.0, 360.0, 0.0, 0.0]);
        assert_eq!(stray_up_ev, CommandEvent::None);

        // Dragging further than 10px between DOWN and UP must not trigger Click
        engine.process_packet(&[OP_POINTER_DOWN as f32, 640.0, 360.0, 0.0, 1.0]);
        let drag_up_ev = engine.process_packet(&[OP_POINTER_UP as f32, 660.0, 360.0, 0.0, 0.0]);
        assert_eq!(drag_up_ev, CommandEvent::None);

        // Move pointer away -> hover leave (None)
        let leave_ev = engine.process_packet(&[OP_POINTER_MOVE as f32, 10.0, 10.0, 0.0]);
        match leave_ev {
            CommandEvent::Hover { node_id, .. } => assert_eq!(node_id, None),
            other => panic!("expected Hover(None), got {other:?}"),
        }
    }

    #[test]
    fn command_packet_adds_line_and_text_modes() {
        let mut engine = EngineState::new(0.1, 50_000.0, [0.0; 4], 800, 600, 1.0, false);
        let add_line_pkt = [
            OP_ADD_LINE as f32,
            f32::from_bits(5),
            -100.0,
            0.0,
            -500.0,
            100.0,
            50.0,
            -700.0,
            2.0,
            1.0,
            0.5,
            0.2,
            1.0,
            -600.0,
            0.0,
            f32::from_bits(2),
        ];
        engine.process_packet(&add_line_pkt);
        assert_eq!(engine.scene.strokes.len(), 1);
        assert_eq!(engine.scene.strokes[0].is_anamorphic, 0.0);

        engine.add_text(
            10,
            0.0,
            0.0,
            -2000.0,
            0,
            40.0,
            1.0,
            1.0,
            1.0,
            1.0,
            -2000.0,
            0.05,
            2,
            "CORE",
        );
        assert!(engine.scene.strokes.len() > 1);

        engine.add_text(
            11,
            0.0,
            -80.0,
            -2000.0,
            1,
            18.0,
            0.4,
            0.9,
            1.0,
            1.0,
            -2000.0,
            0.05,
            2,
            "OK",
        );
        assert_eq!(engine.scene.glyphs.len(), 2);
    }

    #[test]
    fn fx_uniform_layout_and_opcodes_13_to_17_work() {
        assert_eq!(std::mem::size_of::<FxUniform>(), 80);
        assert_eq!(std::mem::size_of::<FxUniform>() % 16, 0);

        let mut engine = EngineState::new(0.1, 50_000.0, [0.0; 4], 1280, 720, 1.0, true);
        assert!(!engine.fx.vortex_enabled);
        assert_eq!(engine.fx.chromatic_strength, 0.75);
        assert_eq!(engine.fx.warp_strength, 0.85);
        assert_eq!(engine.fx.metric_mode, METRIC_EUCLIDEAN);
        assert_eq!(engine.fx.theme_invert, 0.0);

        // OP_SET_FX: 4-float backward compatibility preserves metric_mode
        engine.process_packet(&[OP_SET_FX as f32, 1.0, -1.0, 1.5]);
        assert!(engine.fx.vortex_enabled);
        assert_eq!(engine.fx.chromatic_strength, 0.75);
        assert_eq!(engine.fx.warp_strength, 1.5);
        assert_eq!(engine.fx.metric_mode, METRIC_EUCLIDEAN);

        // OP_SET_FX: 5-float sets metric_mode = Nil (2)
        engine.process_packet(&[OP_SET_FX as f32, -1.0, -1.0, -1.0, 2.0]);
        assert_eq!(engine.fx.metric_mode, METRIC_NIL);

        // OP_SET_THEME: inverted phosphor mode + custom background
        engine.process_packet(&[OP_SET_THEME as f32, 1.0, 0.027, 0.035, 0.051, 1.0]);
        assert_eq!(engine.fx.theme_invert, 1.0);
        assert_eq!(engine.bg_color, [0.027, 0.035, 0.051, 1.0]);

        // OP_TRIGGER_PULSE with custom Z = -4200
        engine.process_packet(&[OP_TRIGGER_PULSE as f32, 1.0, -4200.0]);
        assert_eq!(engine.fx.pulse_origin_z, -4200.0);
        assert_eq!(engine.fx.pulse_radius, 0.0);
        assert_eq!(engine.fx.pulse_intensity, 1.0);

        engine.fx.update(0.1);
        assert!((engine.fx.pulse_radius - 320.0).abs() < 1e-3);
        assert!((engine.fx.pulse_intensity - 0.958).abs() < 1e-3);

        // OP_SET_ORBIT: partial NaN preserves untouched slots
        engine.process_packet(&[OP_SET_ORBIT as f32, 0.45, -0.25, f32::NAN, -1.0]);
        assert!((engine.fx.orbit_yaw - 0.45).abs() < 1e-6);
        assert!((engine.fx.orbit_pitch - (-0.25)).abs() < 1e-6);
        assert_eq!(engine.fx.focus_isolation, 0.0);

        engine.process_packet(&[OP_SET_ORBIT as f32, f32::NAN, f32::NAN, -4200.0, 0.85]);
        assert!((engine.fx.orbit_yaw - 0.45).abs() < 1e-6);
        assert_eq!(engine.fx.focus_z, -4200.0);
        assert!((engine.fx.focus_isolation - 0.85).abs() < 1e-6);

        let u = engine.fx.to_uniform(
            -1000.0,
            engine.camera.detent_lock(),
            true,
            engine.camera.current_fov_rad,
            0.64,
        );
        assert!((u.pulse_params[0] - (-3200.0)).abs() < 1e-3);
        assert_eq!(u.fx_flags[0], 1.0);
        assert!((u.fx_flags[2] - 0.64).abs() < 1e-5);
        assert_eq!(u.fx_flags[3], 2.0);
        assert_eq!(u.instrument_params[0], 1.0);
        assert_eq!(u.instrument_params[1], 1.0);
        assert_eq!(u.instrument_params[2], 1.0);
        assert!((u.instrument_params[3] - 46.0_f32.to_radians()).abs() < 1e-5);
        assert!((u.inspect_params[0] - 0.45).abs() < 1e-6);
        assert!((u.inspect_params[1] - (-0.25)).abs() < 1e-6);
        assert!((u.inspect_params[2] - (-3200.0)).abs() < 1e-3);
        assert!((u.inspect_params[3] - 0.85).abs() < 1e-6);

        // OP_ADD_PROCEDURAL: 0=Lorenz..2=Hilbert, 3=Cylindrical..5=Spherical, 6=24cell..8=Clifford, 9=Hat
        for kind in 0u32..10u32 {
            let before = engine.scene.strokes.len();
            let pkt = [
                OP_ADD_PROCEDURAL as f32,
                f32::from_bits(100 + kind),
                f32::from_bits(kind),
                0.0,
                0.0,
                -2000.0,
                250.0,
                if kind == 2 { 3.0 } else { 0.5 },
                2.0,
                0.2,
                0.8,
                1.0,
                1.0,
                -2000.0,
                0.0,
                f32::from_bits(2),
            ];
            engine.process_packet(&pkt);
            assert!(engine.scene.strokes.len() > before);
        }
    }

    #[test]
    fn activity_energy_rests_at_baseline_rises_on_motion_and_decays() {
        let mut engine = EngineState::new(0.1, 50_000.0, [0.95, 0.94, 0.91, 1.0], 1280, 720, 1.0, false);
        assert!((engine.activity_energy - 0.18).abs() < 1e-5);

        // Resting stationary frames keep baseline ~0.18
        for _ in 0..30 {
            engine.step_frame(1.0 / 60.0);
        }
        assert!((engine.activity_energy - 0.18).abs() < 1e-3);

        // Wheel scroll + Sonar Ping rapidly raise activity_energy
        engine.process_packet(&[OP_WHEEL as f32, 0.0, 450.0, 0.0, 0.0, 640.0, 360.0]);
        engine.process_packet(&[OP_TRIGGER_PULSE as f32, 0.0, 0.0]);
        for _ in 0..10 {
            engine.step_frame(1.0 / 60.0);
        }
        assert!(engine.activity_energy > 0.75);
        assert!((engine.current_fx_uniform().fx_flags[2] - engine.activity_energy).abs() < 1e-6);

        // Stationary decay returns smoothly back to ~0.18
        for _ in 0..420 {
            engine.step_frame(1.0 / 60.0);
        }
        assert!((engine.activity_energy - 0.18).abs() < 0.01);
    }

    #[test]
    fn portal_room_and_clear_group_opcodes_update_uniform_and_scene() {
        assert_eq!(std::mem::size_of::<FxUniform>(), 80);

        let mut engine = EngineState::new(0.1, 50_000.0, [0.0, 0.0, 0.0, 1.0], 1280, 720, 1.0, false);
        assert_eq!(engine.current_fx_uniform().portal_params, [0.0, 0.0, 0.0, 0.0]);

        // OP_SET_PORTAL_ROOM = [18, roomId, roomFade]
        engine.process_packet(&[OP_SET_PORTAL_ROOM as f32, 3.0, 0.85]);
        assert!((engine.fx.active_portal_room - 3.0).abs() < 1e-6);
        assert!((engine.fx.portal_room_fade - 0.85).abs() < 1e-6);
        let fx_u = engine.current_fx_uniform();
        assert_eq!(fx_u.portal_params, [3.0, 0.85, 0.0, 0.0]);

        // Populate group 900 (ephemeral) and group 2 (persistent)
        engine.process_packet(&[
            OP_ADD_NODE as f32,
            f32::from_bits(9001),
            0.0,
            0.0,
            -2000.0,
            200.0,
            120.0,
            0.0,
            1.0,
            1.0,
            1.0,
            1.0,
            8.0,
            1.0,
            f32::from_bits(900),
            f32::from_bits(3),
        ]);
        engine.process_packet(&[
            OP_ADD_NODE as f32,
            f32::from_bits(2001),
            100.0,
            0.0,
            -2000.0,
            200.0,
            120.0,
            0.0,
            1.0,
            1.0,
            1.0,
            1.0,
            8.0,
            1.0,
            f32::from_bits(2),
            f32::from_bits(3),
        ]);
        engine.add_text(
            9002,
            0.0,
            0.0,
            -2000.0,
            0,
            20.0,
            1.0,
            1.0,
            1.0,
            1.0,
            -2000.0,
            0.05,
            900,
            "VOL",
        );
        engine.add_text(
            9003,
            0.0,
            40.0,
            -2000.0,
            1,
            16.0,
            1.0,
            1.0,
            1.0,
            1.0,
            -2000.0,
            0.05,
            900,
            "HEX",
        );
        engine.add_text(
            2002,
            0.0,
            -40.0,
            -2000.0,
            1,
            16.0,
            1.0,
            1.0,
            1.0,
            1.0,
            -2000.0,
            0.05,
            2,
            "KEEP",
        );

        assert_eq!(engine.scene.nodes.len(), 2);
        assert!(!engine.scene.strokes.is_empty());
        assert_eq!(engine.scene.glyphs.len(), 7);

        // OP_CLEAR_GROUP = [19, groupId(u32_bits)]
        engine.process_packet(&[OP_CLEAR_GROUP as f32, f32::from_bits(900)]);

        assert_eq!(engine.scene.nodes.len(), 1);
        assert_eq!(engine.scene.nodes[0].id, 2001);
        assert!(engine.scene.strokes.is_empty());
        assert_eq!(engine.scene.glyphs.len(), 4);
        assert!(engine.scene.glyphs.iter().all(|g| g.chamber_id == 2));
    }
}

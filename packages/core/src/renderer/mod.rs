use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use wgpu::util::DeviceExt;

use crate::types::{
    BitpackGlyphGpu, CameraUniform, DrawIndirectArgs, FxUniform, NodeGpu, RenderFrameStats,
    StrokeGpu, NODE_FLAG_PORTAL, NODE_KIND_FLUID_RAYTRACE, NODE_KIND_MASK,
    NODE_KIND_MOIRE_RETICLE, NODE_KIND_SDF_PORTAL, NODE_KIND_SHIFT, NODE_PORTAL_ID_MASK,
    NODE_PORTAL_ID_SHIFT,
};

const CULL_WORKGROUP_SIZE: u32 = 64;
const VORTEX_PARTICLE_COUNT: u32 = 2048;
const FLUID_GRID_SIZE: u32 = 64;
const FLUID_WORKGROUP_SIZE: u32 = 8;
const FLUID_CELL_COUNT: usize = (FLUID_GRID_SIZE * FLUID_GRID_SIZE) as usize;
const PORTAL_SLOT_COUNT: usize = 6;
const INITIAL_CAPACITY: usize = 64;
const STAGING_RING_SIZE: usize = 3;

const STAGING_FREE: u8 = 0;
const STAGING_MAPPING: u8 = 1;
const STAGING_READY_OK: u8 = 2;
const STAGING_READY_ERR: u8 = 3;

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct CullParams {
    node_count: u32,
    _pad0: u32,
    _pad1: u32,
    _pad2: u32,
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct VortexParticle {
    pos_life: [f32; 4],
    vel_seed: [f32; 4],
}
const _: () = assert!(std::mem::size_of::<VortexParticle>() == 32);

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
struct PortalIdUniform {
    id: u32,
    _pad0: u32,
    _pad1: u32,
    _pad2: u32,
}
const _: () = assert!(std::mem::size_of::<PortalIdUniform>() == 16);

struct StagingSlot {
    buffer: wgpu::Buffer,
    state: Arc<AtomicU8>,
}

pub struct Renderer {
    device: wgpu::Device,
    queue: wgpu::Queue,
    surface: wgpu::Surface<'static>,
    surface_config: wgpu::SurfaceConfiguration,
    depth_texture: wgpu::Texture,
    depth_view: wgpu::TextureView,
    adapter_name: String,
    bg_color: [f32; 4],

    // Uniforms & BindGroup 0 (shared camera + fx)
    camera_buffer: wgpu::Buffer,
    fx_buffer: wgpu::Buffer,
    camera_bind_group: wgpu::BindGroup,
    vortex_enabled: bool,

    // Cull pipeline & buffers
    cull_pipeline: wgpu::ComputePipeline,
    cull_bind_group_layout: wgpu::BindGroupLayout,
    cull_bind_group: wgpu::BindGroup,
    cull_params_buffer: wgpu::Buffer,

    // GPU-only curl-vortex particle pipelines
    vortex_compute_pipeline: wgpu::ComputePipeline,
    vortex_compute_bind_group: wgpu::BindGroup,
    vortex_render_pipeline: wgpu::RenderPipeline,
    vortex_render_bind_group: wgpu::BindGroup,

    // GPU-only 64x64 shallow-water fluid compute ping-pong
    fluid_compute_pipeline: wgpu::ComputePipeline,
    fluid_buffers: [wgpu::Buffer; 2],
    fluid_compute_bgs: [wgpu::BindGroup; 2],
    instrument_fluid_bgs: [wgpu::BindGroup; 2],
    fluid_ping: usize,
    has_fluid_nodes: bool,

    // Node render pipelines & buffers (opaque depth-writing + translucent non-writing)
    opaque_node_pipeline: wgpu::RenderPipeline,
    translucent_node_pipeline: wgpu::RenderPipeline,
    node_bind_group_layout: wgpu::BindGroupLayout,
    node_bind_groups: [wgpu::BindGroup; 2],
    node_buffer: wgpu::Buffer,
    node_capacity: usize,
    node_count: u32,
    portal_id_mask: u8,
    has_translucent_nodes: bool,
    portal_room_active: f32,
    portal_room_fade: f32,
    visible_indices_buffer: wgpu::Buffer,
    indirect_buffer: wgpu::Buffer,

    // Hardware stencil-buffer multi-portal (1..6), Z-room & diegetic instrument overlay pipelines
    portal_id_bgs: [wgpu::BindGroup; PORTAL_SLOT_COUNT],
    portal_mask_pipeline: wgpu::RenderPipeline,
    portal_interior_pipeline: wgpu::RenderPipeline,
    portal_border_pipeline: wgpu::RenderPipeline,
    portal_room_fullscreen_pipeline: wgpu::RenderPipeline,
    instrument_pipeline: wgpu::RenderPipeline,

    // Stroke render pipeline & buffers
    stroke_pipeline: wgpu::RenderPipeline,
    stroke_bind_group_layout: wgpu::BindGroupLayout,
    stroke_bind_group: wgpu::BindGroup,
    stroke_buffer: wgpu::Buffer,
    stroke_capacity: usize,
    stroke_count: u32,

    // Bitpack glyph render pipeline & buffers
    glyph_pipeline: wgpu::RenderPipeline,
    glyph_bind_group_layout: wgpu::BindGroupLayout,
    glyph_bind_group: wgpu::BindGroup,
    glyph_buffer: wgpu::Buffer,
    glyph_capacity: usize,
    glyph_count: u32,

    // Non-blocking indirect-count readback ring
    staging_ring: Vec<StagingSlot>,
    last_visible_nodes: u32,
}

impl Renderer {
    pub async fn new(
        canvas: web_sys::OffscreenCanvas,
        width: u32,
        height: u32,
        bg_color: [f32; 4],
    ) -> Result<Self, String> {
        let width = width.max(1);
        let height = height.max(1);

        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor {
            backends: wgpu::Backends::BROWSER_WEBGPU,
            ..wgpu::InstanceDescriptor::new_without_display_handle()
        });

        let surface = instance
            .create_surface(wgpu::SurfaceTarget::OffscreenCanvas(canvas))
            .map_err(|e| format!("Failed to create OffscreenCanvas surface: {e}"))?;

        let adapter = instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::HighPerformance,
                compatible_surface: Some(&surface),
                force_fallback_adapter: false,
                ..Default::default()
            })
            .await
            .map_err(|e| format!("No compatible WebGPU adapter found: {e}"))?;

        let info = adapter.get_info();
        let adapter_name = if info.name.is_empty() {
            format!("{:?}", info.backend)
        } else {
            info.name
        };

        let required_limits = wgpu::Limits::default().using_resolution(adapter.limits());

        let (device, queue) = adapter
            .request_device(&wgpu::DeviceDescriptor {
                label: Some("z-canvas-device"),
                required_features: wgpu::Features::empty(),
                required_limits,
                memory_hints: wgpu::MemoryHints::Performance,
                trace: wgpu::Trace::Off,
                experimental_features: wgpu::ExperimentalFeatures::disabled(),
            })
            .await
            .map_err(|e| format!("Failed to request WebGPU device: {e}"))?;

        let caps = surface.get_capabilities(&adapter);
        let format = if caps.formats.contains(&wgpu::TextureFormat::Rgba16Float) {
            wgpu::TextureFormat::Rgba16Float
        } else {
            caps.formats
                .iter()
                .copied()
                .find(|f| !f.is_srgb())
                .or_else(|| caps.formats.first().copied())
                .ok_or_else(|| "Surface reported no supported texture formats".to_string())?
        };

        let supported_cs = caps.color_spaces(format);
        let color_space = if format == wgpu::TextureFormat::Rgba16Float {
            if supported_cs.contains(wgpu::SurfaceColorSpaces::EXTENDED_DISPLAY_P3) {
                wgpu::SurfaceColorSpace::ExtendedDisplayP3
            } else if supported_cs.contains(wgpu::SurfaceColorSpaces::EXTENDED_SRGB) {
                wgpu::SurfaceColorSpace::ExtendedSrgb
            } else if supported_cs.contains(wgpu::SurfaceColorSpaces::DISPLAY_P3) {
                wgpu::SurfaceColorSpace::DisplayP3
            } else {
                wgpu::SurfaceColorSpace::Auto
            }
        } else if supported_cs.contains(wgpu::SurfaceColorSpaces::DISPLAY_P3) {
            wgpu::SurfaceColorSpace::DisplayP3
        } else {
            wgpu::SurfaceColorSpace::Auto
        };

        let present_mode = if caps.present_modes.contains(&wgpu::PresentMode::AutoVsync) {
            wgpu::PresentMode::AutoVsync
        } else if caps.present_modes.contains(&wgpu::PresentMode::Fifo) {
            wgpu::PresentMode::Fifo
        } else {
            caps.present_modes
                .first()
                .copied()
                .unwrap_or(wgpu::PresentMode::Fifo)
        };

        let alpha_mode = caps
            .alpha_modes
            .iter()
            .copied()
            .find(|m| *m == wgpu::CompositeAlphaMode::Opaque)
            .or_else(|| caps.alpha_modes.first().copied())
            .unwrap_or(wgpu::CompositeAlphaMode::Auto);

        let surface_config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format,
            color_space,
            width,
            height,
            present_mode,
            alpha_mode,
            view_formats: vec![],
            desired_maximum_frame_latency: 2,
        };
        surface.configure(&device, &surface_config);

        let (depth_texture, depth_view) = create_depth_texture(&device, width, height);

        // Shared Group 0: CameraUniform (binding 0) + FxUniform (binding 1)
        let camera_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("z-canvas-camera-uniform"),
            contents: bytemuck::bytes_of(&CameraUniform::zeroed()),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        let initial_fx = FxUniform {
            pulse_params: [0.0, 0.0, 0.0, 0.85],
            fx_flags: [0.0, 0.75, 0.18, 0.0],
            instrument_params: [0.0, 1.0, 0.0, 38.0_f32.to_radians()],
            inspect_params: [0.0; 4],
            portal_params: [0.0; 4],
        };
        let fx_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("z-canvas-fx-uniform"),
            contents: bytemuck::bytes_of(&initial_fx),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        let camera_bind_group_layout =
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("z-canvas-camera-bgl"),
                entries: &[
                    wgpu::BindGroupLayoutEntry {
                        binding: 0,
                        visibility: wgpu::ShaderStages::COMPUTE
                            | wgpu::ShaderStages::VERTEX
                            | wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Buffer {
                            ty: wgpu::BufferBindingType::Uniform,
                            has_dynamic_offset: false,
                            min_binding_size: std::num::NonZeroU64::new(
                                std::mem::size_of::<CameraUniform>() as u64,
                            ),
                        },
                        count: None,
                    },
                    wgpu::BindGroupLayoutEntry {
                        binding: 1,
                        visibility: wgpu::ShaderStages::COMPUTE
                            | wgpu::ShaderStages::VERTEX
                            | wgpu::ShaderStages::FRAGMENT,
                        ty: wgpu::BindingType::Buffer {
                            ty: wgpu::BufferBindingType::Uniform,
                            has_dynamic_offset: false,
                            min_binding_size: std::num::NonZeroU64::new(
                                std::mem::size_of::<FxUniform>() as u64,
                            ),
                        },
                        count: None,
                    },
                ],
            });

        let camera_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("z-canvas-camera-bg"),
            layout: &camera_bind_group_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: camera_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: fx_buffer.as_entire_binding(),
                },
            ],
        });

        // Storage & Indirect buffers
        let node_buffer =
            create_storage_buffer::<NodeGpu>(&device, "z-canvas-nodes", INITIAL_CAPACITY);
        let visible_indices_buffer = create_rw_storage_buffer::<u32>(
            &device,
            "z-canvas-visible-indices",
            INITIAL_CAPACITY,
        );
        let indirect_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("z-canvas-draw-indirect"),
            contents: bytemuck::bytes_of(&DrawIndirectArgs {
                vertex_count: 6,
                instance_count: 0,
                first_vertex: 0,
                first_instance: 0,
            }),
            usage: wgpu::BufferUsages::STORAGE
                | wgpu::BufferUsages::INDIRECT
                | wgpu::BufferUsages::COPY_DST
                | wgpu::BufferUsages::COPY_SRC,
        });
        let cull_params_buffer = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("z-canvas-cull-params"),
            contents: bytemuck::bytes_of(&CullParams::zeroed()),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        let stroke_buffer =
            create_storage_buffer::<StrokeGpu>(&device, "z-canvas-strokes", INITIAL_CAPACITY);
        let glyph_buffer =
            create_storage_buffer::<BitpackGlyphGpu>(&device, "z-canvas-glyphs", INITIAL_CAPACITY);

        // Compute Culling Pipeline
        let cull_bind_group_layout =
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("z-canvas-cull-bgl"),
                entries: &[
                    storage_read_entry(0, wgpu::ShaderStages::COMPUTE),
                    storage_rw_entry(1, wgpu::ShaderStages::COMPUTE),
                    storage_rw_entry(2, wgpu::ShaderStages::COMPUTE),
                    wgpu::BindGroupLayoutEntry {
                        binding: 3,
                        visibility: wgpu::ShaderStages::COMPUTE,
                        ty: wgpu::BindingType::Buffer {
                            ty: wgpu::BufferBindingType::Uniform,
                            has_dynamic_offset: false,
                            min_binding_size: std::num::NonZeroU64::new(
                                std::mem::size_of::<CullParams>() as u64,
                            ),
                        },
                        count: None,
                    },
                ],
            });
        let cull_bind_group = create_cull_bind_group(
            &device,
            &cull_bind_group_layout,
            &node_buffer,
            &visible_indices_buffer,
            &indirect_buffer,
            &cull_params_buffer,
        );

        let cull_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("cull.wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/cull.wgsl").into()),
        });
        let cull_pipeline_layout =
            device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("z-canvas-cull-pl"),
                bind_group_layouts: &[
                    Some(&camera_bind_group_layout),
                    Some(&cull_bind_group_layout),
                ],
                immediate_size: 0,
            });
        let cull_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("z-canvas-cull-pipeline"),
            layout: Some(&cull_pipeline_layout),
            module: &cull_shader,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });

        // GPU-only Curl-Vortex Particle Pipeline (2,048 particles * 32B = 64 KB VRAM)
        let initial_particles = generate_initial_vortex_particles(VORTEX_PARTICLE_COUNT);
        let vortex_particle_buffer =
            device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("z-canvas-vortex-particles"),
                contents: bytemuck::cast_slice(&initial_particles),
                usage: wgpu::BufferUsages::STORAGE,
            });

        let vortex_compute_bgl =
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("z-canvas-vortex-compute-bgl"),
                entries: &[storage_rw_entry(0, wgpu::ShaderStages::COMPUTE)],
            });
        let vortex_compute_bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("z-canvas-vortex-compute-bg"),
            layout: &vortex_compute_bgl,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: vortex_particle_buffer.as_entire_binding(),
            }],
        });
        let vortex_compute_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vortex_compute.wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/vortex_compute.wgsl").into(),
            ),
        });
        let vortex_compute_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("z-canvas-vortex-compute-pl"),
            bind_group_layouts: &[
                Some(&camera_bind_group_layout),
                Some(&vortex_compute_bgl),
            ],
            immediate_size: 0,
        });
        let vortex_compute_pipeline =
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some("z-canvas-vortex-compute-pipeline"),
                layout: Some(&vortex_compute_pl),
                module: &vortex_compute_shader,
                entry_point: Some("main"),
                compilation_options: Default::default(),
                cache: None,
            });

        let vortex_render_bgl =
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("z-canvas-vortex-render-bgl"),
                entries: &[storage_read_entry(0, wgpu::ShaderStages::VERTEX)],
            });
        let vortex_render_bind_group = create_single_storage_bind_group(
            &device,
            &vortex_render_bgl,
            &vortex_particle_buffer,
            "z-canvas-vortex-render-bg",
        );
        let vortex_render_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vortex_render.wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/vortex_render.wgsl").into()),
        });
        let vortex_render_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("z-canvas-vortex-render-pl"),
            bind_group_layouts: &[
                Some(&camera_bind_group_layout),
                Some(&vortex_render_bgl),
            ],
            immediate_size: 0,
        });
        let vortex_render_pipeline = create_alpha_render_pipeline(
            &device,
            "z-canvas-vortex-render-pipeline",
            &vortex_render_pl,
            &vortex_render_shader,
            "fs_main",
            format,
            false,
            wgpu::DepthBiasState::default(),
        );

        // GPU-only 64x64 Shallow-Water Fluid Compute Ping-Pong (4096 cells * 8B = 32 KB each)
        let fluid_zero = vec![0u8; FLUID_CELL_COUNT * 8];
        let fluid_buffers = [
            device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("z-canvas-fluid-0"),
                contents: &fluid_zero,
                usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            }),
            device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some("z-canvas-fluid-1"),
                contents: &fluid_zero,
                usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            }),
        ];
        let fluid_compute_bgl =
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("z-canvas-fluid-compute-bgl"),
                entries: &[
                    storage_read_entry(0, wgpu::ShaderStages::COMPUTE),
                    storage_rw_entry(1, wgpu::ShaderStages::COMPUTE),
                ],
            });
        let fluid_compute_bgs = [
            create_fluid_compute_bind_group(
                &device,
                &fluid_compute_bgl,
                &fluid_buffers[0],
                &fluid_buffers[1],
                "z-canvas-fluid-compute-bg-0",
            ),
            create_fluid_compute_bind_group(
                &device,
                &fluid_compute_bgl,
                &fluid_buffers[1],
                &fluid_buffers[0],
                "z-canvas-fluid-compute-bg-1",
            ),
        ];
        let fluid_compute_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("fluid_compute.wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/fluid_compute.wgsl").into(),
            ),
        });
        let fluid_compute_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("z-canvas-fluid-compute-pl"),
            bind_group_layouts: &[
                Some(&camera_bind_group_layout),
                Some(&fluid_compute_bgl),
            ],
            immediate_size: 0,
        });
        let fluid_compute_pipeline =
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some("z-canvas-fluid-compute-pipeline"),
                layout: Some(&fluid_compute_pl),
                module: &fluid_compute_shader,
                entry_point: Some("main"),
                compilation_options: Default::default(),
                cache: None,
            });

        // Node Render Pipeline
        let node_bind_group_layout =
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("z-canvas-node-bgl"),
                entries: &[
                    storage_read_entry(0, wgpu::ShaderStages::VERTEX),
                    storage_read_entry(1, wgpu::ShaderStages::VERTEX),
                    storage_read_entry(2, wgpu::ShaderStages::FRAGMENT),
                ],
            });
        let node_bind_groups = create_node_bind_groups(
            &device,
            &node_bind_group_layout,
            &node_buffer,
            &visible_indices_buffer,
            &fluid_buffers,
        );

        let node_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("node.wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/node.wgsl").into()),
        });
        let node_pipeline_layout =
            device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("z-canvas-node-pl"),
                bind_group_layouts: &[
                    Some(&camera_bind_group_layout),
                    Some(&node_bind_group_layout),
                ],
                immediate_size: 0,
            });
        let opaque_node_pipeline = create_alpha_render_pipeline(
            &device,
            "z-canvas-opaque-node-pipeline",
            &node_pipeline_layout,
            &node_shader,
            "fs_opaque",
            format,
            true,
            wgpu::DepthBiasState {
                constant: -2,
                slope_scale: -1.0,
                clamp: 0.0,
            },
        );
        let translucent_node_pipeline = create_alpha_render_pipeline(
            &device,
            "z-canvas-translucent-node-pipeline",
            &node_pipeline_layout,
            &node_shader,
            "fs_translucent",
            format,
            false,
            wgpu::DepthBiasState::default(),
        );

        // Stroke Render Pipeline
        let stroke_bind_group_layout =
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("z-canvas-stroke-bgl"),
                entries: &[storage_read_entry(0, wgpu::ShaderStages::VERTEX)],
            });
        let stroke_bind_group = create_single_storage_bind_group(
            &device,
            &stroke_bind_group_layout,
            &stroke_buffer,
            "z-canvas-stroke-bg",
        );

        let stroke_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("text_stroke.wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/text_stroke.wgsl").into()),
        });
        let stroke_pipeline_layout =
            device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("z-canvas-stroke-pl"),
                bind_group_layouts: &[
                    Some(&camera_bind_group_layout),
                    Some(&stroke_bind_group_layout),
                ],
                immediate_size: 0,
            });
        let stroke_pipeline = create_alpha_render_pipeline(
            &device,
            "z-canvas-stroke-pipeline",
            &stroke_pipeline_layout,
            &stroke_shader,
            "fs_main",
            format,
            false,
            wgpu::DepthBiasState::default(),
        );

        // Bitpack Glyph Render Pipeline
        let glyph_bind_group_layout =
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("z-canvas-glyph-bgl"),
                entries: &[storage_read_entry(0, wgpu::ShaderStages::VERTEX)],
            });
        let glyph_bind_group = create_single_storage_bind_group(
            &device,
            &glyph_bind_group_layout,
            &glyph_buffer,
            "z-canvas-glyph-bg",
        );

        let glyph_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("text_bitpack.wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/text_bitpack.wgsl").into()),
        });
        let glyph_pipeline_layout =
            device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("z-canvas-glyph-pl"),
                bind_group_layouts: &[
                    Some(&camera_bind_group_layout),
                    Some(&glyph_bind_group_layout),
                ],
                immediate_size: 0,
            });
        let glyph_pipeline = create_alpha_render_pipeline(
            &device,
            "z-canvas-glyph-pipeline",
            &glyph_pipeline_layout,
            &glyph_shader,
            "fs_main",
            format,
            false,
            wgpu::DepthBiasState::default(),
        );

        // Hardware Stencil-Buffer Multi-Portal (1..6), Z-Room & Diegetic Instrument Overlay Pipelines
        let portal_id_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("z-canvas-portal-id-bgl"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: std::num::NonZeroU64::new(
                        std::mem::size_of::<PortalIdUniform>() as u64,
                    ),
                },
                count: None,
            }],
        });
        let portal_id_bgs: [wgpu::BindGroup; PORTAL_SLOT_COUNT] = std::array::from_fn(|idx| {
            let pid = (idx as u32) + 1;
            let buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
                label: Some(&format!("z-canvas-portal-id-{pid}")),
                contents: bytemuck::bytes_of(&PortalIdUniform {
                    id: pid,
                    _pad0: 0,
                    _pad1: 0,
                    _pad2: 0,
                }),
                usage: wgpu::BufferUsages::UNIFORM,
            });
            device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some(&format!("z-canvas-portal-id-bg-{pid}")),
                layout: &portal_id_bgl,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: buf.as_entire_binding(),
                }],
            })
        });
        let portal_pipeline_layout =
            device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
                label: Some("z-canvas-portal-pl"),
                bind_group_layouts: &[
                    Some(&camera_bind_group_layout),
                    Some(&node_bind_group_layout),
                    Some(&portal_id_bgl),
                ],
                immediate_size: 0,
            });
        let portal_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("portal.wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/portal.wgsl").into()),
        });
        let portal_mask_pipeline = create_portal_mask_pipeline(
            &device,
            &portal_pipeline_layout,
            &portal_shader,
            format,
        );
        let portal_interior_pipeline = create_portal_interior_pipeline(
            &device,
            &portal_pipeline_layout,
            &portal_shader,
            format,
        );
        let portal_border_pipeline = create_portal_border_pipeline(
            &device,
            &portal_pipeline_layout,
            &portal_shader,
            format,
        );
        let portal_room_fullscreen_pipeline = create_portal_room_fullscreen_pipeline(
            &device,
            &portal_pipeline_layout,
            &portal_shader,
            format,
        );
        let instrument_fluid_bgl =
            device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("z-canvas-instrument-fluid-bgl"),
                entries: &[storage_read_entry(0, wgpu::ShaderStages::FRAGMENT)],
            });
        let instrument_fluid_bgs = [
            create_single_storage_bind_group(
                &device,
                &instrument_fluid_bgl,
                &fluid_buffers[0],
                "z-canvas-instrument-fluid-bg-0",
            ),
            create_single_storage_bind_group(
                &device,
                &instrument_fluid_bgl,
                &fluid_buffers[1],
                "z-canvas-instrument-fluid-bg-1",
            ),
        ];
        let instrument_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("z-canvas-instrument-pl"),
            bind_group_layouts: &[
                Some(&camera_bind_group_layout),
                Some(&instrument_fluid_bgl),
            ],
            immediate_size: 0,
        });
        let instrument_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("instrument.wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/instrument.wgsl").into()),
        });
        let instrument_pipeline = create_instrument_pipeline(
            &device,
            &instrument_pl,
            &instrument_shader,
            format,
        );

        // Staging ring for non-blocking DrawIndirectArgs.instance_count readback
        let mut staging_ring = Vec::with_capacity(STAGING_RING_SIZE);
        for i in 0..STAGING_RING_SIZE {
            let buffer = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some(&format!("z-canvas-indirect-readback-{i}")),
                size: std::mem::size_of::<DrawIndirectArgs>() as u64,
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            });
            staging_ring.push(StagingSlot {
                buffer,
                state: Arc::new(AtomicU8::new(STAGING_FREE)),
            });
        }

        Ok(Self {
            device,
            queue,
            surface,
            surface_config,
            depth_texture,
            depth_view,
            adapter_name,
            bg_color,
            camera_buffer,
            fx_buffer,
            camera_bind_group,
            vortex_enabled: false,
            cull_pipeline,
            cull_bind_group_layout,
            cull_bind_group,
            cull_params_buffer,
            vortex_compute_pipeline,
            vortex_compute_bind_group,
            vortex_render_pipeline,
            vortex_render_bind_group,
            fluid_compute_pipeline,
            fluid_buffers,
            fluid_compute_bgs,
            instrument_fluid_bgs,
            fluid_ping: 0,
            has_fluid_nodes: false,
            opaque_node_pipeline,
            translucent_node_pipeline,
            node_bind_group_layout,
            node_bind_groups,
            node_buffer,
            node_capacity: INITIAL_CAPACITY,
            node_count: 0,
            portal_id_mask: 0,
            has_translucent_nodes: false,
            portal_room_active: 0.0,
            portal_room_fade: 0.0,
            visible_indices_buffer,
            indirect_buffer,
            portal_id_bgs,
            portal_mask_pipeline,
            portal_interior_pipeline,
            portal_border_pipeline,
            portal_room_fullscreen_pipeline,
            instrument_pipeline,
            stroke_pipeline,
            stroke_bind_group_layout,
            stroke_bind_group,
            stroke_buffer,
            stroke_capacity: INITIAL_CAPACITY,
            stroke_count: 0,
            glyph_pipeline,
            glyph_bind_group_layout,
            glyph_bind_group,
            glyph_buffer,
            glyph_capacity: INITIAL_CAPACITY,
            glyph_count: 0,
            staging_ring,
            last_visible_nodes: 0,
        })
    }

    pub fn resize(&mut self, width: u32, height: u32) {
        if width == 0 || height == 0 {
            return;
        }
        if self.surface_config.width == width && self.surface_config.height == height {
            return;
        }
        self.surface_config.width = width;
        self.surface_config.height = height;
        self.surface.configure(&self.device, &self.surface_config);
        let (depth_texture, depth_view) = create_depth_texture(&self.device, width, height);
        self.depth_texture = depth_texture;
        self.depth_view = depth_view;
    }

    pub fn upload_nodes(&mut self, nodes: &[NodeGpu]) {
        self.node_count = nodes.len() as u32;
        let mut portal_mask = 0u8;
        let mut has_translucent = false;
        for n in nodes {
            let flags = n.size_rot_flags[3].to_bits();
            if (flags & NODE_FLAG_PORTAL) != 0 {
                let raw_pid = (flags & NODE_PORTAL_ID_MASK) >> NODE_PORTAL_ID_SHIFT;
                let pid = if raw_pid == 0 { 1 } else { raw_pid.clamp(1, 6) };
                portal_mask |= 1u8 << (pid - 1);
            } else {
                let kind = (flags & NODE_KIND_MASK) >> NODE_KIND_SHIFT;
                if n.color[3] < 0.85
                    || kind == NODE_KIND_SDF_PORTAL
                    || kind == NODE_KIND_MOIRE_RETICLE
                {
                    has_translucent = true;
                }
            }
        }
        self.portal_id_mask = portal_mask;
        self.has_translucent_nodes = has_translucent;
        self.has_fluid_nodes = nodes.iter().any(|n| {
            ((n.size_rot_flags[3].to_bits() & NODE_KIND_MASK) >> NODE_KIND_SHIFT)
                == NODE_KIND_FLUID_RAYTRACE
        });
        if nodes.len() > self.node_capacity {
            let new_cap = nodes.len().next_power_of_two().max(INITIAL_CAPACITY);
            self.node_buffer =
                create_storage_buffer::<NodeGpu>(&self.device, "z-canvas-nodes", new_cap);
            self.visible_indices_buffer = create_rw_storage_buffer::<u32>(
                &self.device,
                "z-canvas-visible-indices",
                new_cap,
            );
            self.node_capacity = new_cap;
            self.cull_bind_group = create_cull_bind_group(
                &self.device,
                &self.cull_bind_group_layout,
                &self.node_buffer,
                &self.visible_indices_buffer,
                &self.indirect_buffer,
                &self.cull_params_buffer,
            );
            self.node_bind_groups = create_node_bind_groups(
                &self.device,
                &self.node_bind_group_layout,
                &self.node_buffer,
                &self.visible_indices_buffer,
                &self.fluid_buffers,
            );
        }

        if !nodes.is_empty() {
            self.queue
                .write_buffer(&self.node_buffer, 0, bytemuck::cast_slice(nodes));
        }

        let params = CullParams {
            node_count: self.node_count,
            _pad0: 0,
            _pad1: 0,
            _pad2: 0,
        };
        self.queue
            .write_buffer(&self.cull_params_buffer, 0, bytemuck::bytes_of(&params));
    }

    pub fn upload_strokes(&mut self, strokes: &[StrokeGpu]) {
        self.stroke_count = strokes.len() as u32;
        if strokes.len() > self.stroke_capacity {
            let new_cap = strokes.len().next_power_of_two().max(INITIAL_CAPACITY);
            self.stroke_buffer =
                create_storage_buffer::<StrokeGpu>(&self.device, "z-canvas-strokes", new_cap);
            self.stroke_capacity = new_cap;
            self.stroke_bind_group = create_single_storage_bind_group(
                &self.device,
                &self.stroke_bind_group_layout,
                &self.stroke_buffer,
                "z-canvas-stroke-bg",
            );
        }
        if !strokes.is_empty() {
            self.queue
                .write_buffer(&self.stroke_buffer, 0, bytemuck::cast_slice(strokes));
        }
    }

    pub fn upload_glyphs(&mut self, glyphs: &[BitpackGlyphGpu]) {
        self.glyph_count = glyphs.len() as u32;
        if glyphs.len() > self.glyph_capacity {
            let new_cap = glyphs.len().next_power_of_two().max(INITIAL_CAPACITY);
            self.glyph_buffer = create_storage_buffer::<BitpackGlyphGpu>(
                &self.device,
                "z-canvas-glyphs",
                new_cap,
            );
            self.glyph_capacity = new_cap;
            self.glyph_bind_group = create_single_storage_bind_group(
                &self.device,
                &self.glyph_bind_group_layout,
                &self.glyph_buffer,
                "z-canvas-glyph-bg",
            );
        }
        if !glyphs.is_empty() {
            self.queue
                .write_buffer(&self.glyph_buffer, 0, bytemuck::cast_slice(glyphs));
        }
    }

    pub fn update_camera(&mut self, uniform: &CameraUniform) {
        self.bg_color = uniform.bg_color;
        self.queue
            .write_buffer(&self.camera_buffer, 0, bytemuck::bytes_of(uniform));
    }

    pub fn update_fx(&mut self, fx: &FxUniform) {
        self.vortex_enabled = fx.fx_flags[0] > 0.5;
        self.portal_room_active = fx.portal_params[0];
        self.portal_room_fade = fx.portal_params[1].clamp(0.0, 1.0);
        let mut uploaded = *fx;
        uploaded.fx_flags[2] = uploaded.fx_flags[2].clamp(0.18, 1.0);
        self.queue
            .write_buffer(&self.fx_buffer, 0, bytemuck::bytes_of(&uploaded));
    }

    pub fn render(&mut self) -> RenderFrameStats {
        // Harvest any completed non-blocking readback from prior frames
        let _ = self.device.poll(wgpu::PollType::Poll);
        self.harvest_staging_ring();

        let frame = match self.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(f)
            | wgpu::CurrentSurfaceTexture::Suboptimal(f) => f,
            wgpu::CurrentSurfaceTexture::Lost | wgpu::CurrentSurfaceTexture::Outdated => {
                self.surface.configure(&self.device, &self.surface_config);
                return RenderFrameStats {
                    visible_nodes: if self.node_count == 0 {
                        0
                    } else {
                        self.last_visible_nodes
                    },
                    draw_calls: 0,
                };
            }
            wgpu::CurrentSurfaceTexture::Timeout
            | wgpu::CurrentSurfaceTexture::Occluded
            | wgpu::CurrentSurfaceTexture::Validation => {
                return RenderFrameStats {
                    visible_nodes: if self.node_count == 0 {
                        0
                    } else {
                        self.last_visible_nodes
                    },
                    draw_calls: 0,
                };
            }
        };

        let view = frame
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());

        // Step 1: Reset DrawIndirectArgs.instance_count = 0
        let reset_args = DrawIndirectArgs {
            vertex_count: 6,
            instance_count: 0,
            first_vertex: 0,
            first_instance: 0,
        };
        self.queue
            .write_buffer(&self.indirect_buffer, 0, bytemuck::bytes_of(&reset_args));

        let mut encoder = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("z-canvas-frame-encoder"),
            });

        // Step 2: Compute passes (frustum culling + optional curl-vortex + global fluid wave step)
        let run_fluid = self.stroke_count > 0 || self.glyph_count > 0 || self.has_fluid_nodes;
        if self.node_count > 0 || self.vortex_enabled || run_fluid {
            let mut cpass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("z-canvas-compute-pass"),
                timestamp_writes: None,
            });
            if self.node_count > 0 {
                cpass.set_pipeline(&self.cull_pipeline);
                cpass.set_bind_group(0, &self.camera_bind_group, &[]);
                cpass.set_bind_group(1, &self.cull_bind_group, &[]);
                let groups = (self.node_count + CULL_WORKGROUP_SIZE - 1) / CULL_WORKGROUP_SIZE;
                cpass.dispatch_workgroups(groups, 1, 1);
            }
            if self.vortex_enabled {
                cpass.set_pipeline(&self.vortex_compute_pipeline);
                cpass.set_bind_group(0, &self.camera_bind_group, &[]);
                cpass.set_bind_group(1, &self.vortex_compute_bind_group, &[]);
                let groups = (VORTEX_PARTICLE_COUNT + CULL_WORKGROUP_SIZE - 1) / CULL_WORKGROUP_SIZE;
                cpass.dispatch_workgroups(groups, 1, 1);
            }
            if run_fluid {
                cpass.set_pipeline(&self.fluid_compute_pipeline);
                cpass.set_bind_group(0, &self.camera_bind_group, &[]);
                cpass.set_bind_group(1, &self.fluid_compute_bgs[self.fluid_ping], &[]);
                let groups = FLUID_GRID_SIZE / FLUID_WORKGROUP_SIZE;
                cpass.dispatch_workgroups(groups, groups, 1);
                self.fluid_ping ^= 1;
            }
        }

        // Step 3: Render pass (nodes indirect + optional vortex + strokes + bitpack glyphs)
        let mut draw_calls = 0u32;
        {
            let mut rpass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("z-canvas-render-pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &view,
                    resolve_target: None,
                    depth_slice: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color {
                            r: self.bg_color[0] as f64,
                            g: self.bg_color[1] as f64,
                            b: self.bg_color[2] as f64,
                            a: self.bg_color[3] as f64,
                        }),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &self.depth_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(0.0),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(0),
                        store: wgpu::StoreOp::Store,
                    }),
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });

            let active_node_bg = &self.node_bind_groups[self.fluid_ping];

            if self.portal_room_active > 0.5 && self.portal_room_fade > 0.005 {
                let room_idx = ((self.portal_room_active.round() as i32).clamp(1, 6) - 1) as usize;
                rpass.set_pipeline(&self.portal_room_fullscreen_pipeline);
                rpass.set_bind_group(0, &self.camera_bind_group, &[]);
                rpass.set_bind_group(1, active_node_bg, &[]);
                rpass.set_bind_group(2, &self.portal_id_bgs[room_idx], &[]);
                rpass.draw(0..3, 0..1);
                draw_calls += 1;
            }

            if self.node_count > 0 {
                rpass.set_pipeline(&self.opaque_node_pipeline);
                rpass.set_bind_group(0, &self.camera_bind_group, &[]);
                rpass.set_bind_group(1, active_node_bg, &[]);
                rpass.draw_indirect(&self.indirect_buffer, 0);
                draw_calls += 1;

                if self.has_translucent_nodes {
                    rpass.set_pipeline(&self.translucent_node_pipeline);
                    rpass.set_bind_group(0, &self.camera_bind_group, &[]);
                    rpass.set_bind_group(1, active_node_bg, &[]);
                    rpass.draw_indirect(&self.indirect_buffer, 0);
                    draw_calls += 1;
                }

                if self.portal_room_active < 0.5 && self.portal_id_mask != 0 {
                    for pid in 1u32..=(PORTAL_SLOT_COUNT as u32) {
                        if (self.portal_id_mask & (1u8 << (pid - 1))) != 0 {
                            let pid_bg = &self.portal_id_bgs[(pid - 1) as usize];
                            rpass.set_stencil_reference(pid);
                            rpass.set_pipeline(&self.portal_mask_pipeline);
                            rpass.set_bind_group(0, &self.camera_bind_group, &[]);
                            rpass.set_bind_group(1, active_node_bg, &[]);
                            rpass.set_bind_group(2, pid_bg, &[]);
                            rpass.draw_indirect(&self.indirect_buffer, 0);
                            draw_calls += 1;

                            rpass.set_pipeline(&self.portal_interior_pipeline);
                            rpass.set_bind_group(0, &self.camera_bind_group, &[]);
                            rpass.set_bind_group(1, active_node_bg, &[]);
                            rpass.set_bind_group(2, pid_bg, &[]);
                            rpass.draw(0..3, 0..1);
                            draw_calls += 1;
                        }
                    }

                    rpass.set_pipeline(&self.portal_border_pipeline);
                    rpass.set_bind_group(0, &self.camera_bind_group, &[]);
                    rpass.set_bind_group(1, active_node_bg, &[]);
                    rpass.set_bind_group(2, &self.portal_id_bgs[0], &[]);
                    rpass.draw_indirect(&self.indirect_buffer, 0);
                    draw_calls += 1;
                }
            }

            if self.vortex_enabled {
                rpass.set_pipeline(&self.vortex_render_pipeline);
                rpass.set_bind_group(0, &self.camera_bind_group, &[]);
                rpass.set_bind_group(1, &self.vortex_render_bind_group, &[]);
                rpass.draw(0..6, 0..VORTEX_PARTICLE_COUNT);
                draw_calls += 1;
            }

            if self.stroke_count > 0 {
                rpass.set_pipeline(&self.stroke_pipeline);
                rpass.set_bind_group(0, &self.camera_bind_group, &[]);
                rpass.set_bind_group(1, &self.stroke_bind_group, &[]);
                rpass.draw(0..6, 0..self.stroke_count);
                draw_calls += 1;
            }

            if self.glyph_count > 0 {
                rpass.set_pipeline(&self.glyph_pipeline);
                rpass.set_bind_group(0, &self.camera_bind_group, &[]);
                rpass.set_bind_group(1, &self.glyph_bind_group, &[]);
                rpass.draw(0..6, 0..self.glyph_count);
                draw_calls += 1;
            }

            // Diegetic GPU instrument overlay (global fluid caustics + Vernier gauge + focal aperture reticle)
            rpass.set_pipeline(&self.instrument_pipeline);
            rpass.set_bind_group(0, &self.camera_bind_group, &[]);
            rpass.set_bind_group(1, &self.instrument_fluid_bgs[self.fluid_ping], &[]);
            rpass.draw(0..3, 0..1);
            if self.stroke_count > 0 || self.glyph_count > 0 {
                draw_calls += 1;
            }
        }

        // Step 4: Queue non-blocking staging copy for GPU-culled instance_count readback
        let map_slot_idx = if self.node_count > 0 {
            self.staging_ring
                .iter()
                .position(|s| s.state.load(Ordering::Acquire) == STAGING_FREE)
                .map(|idx| {
                    encoder.copy_buffer_to_buffer(
                        &self.indirect_buffer,
                        0,
                        &self.staging_ring[idx].buffer,
                        0,
                        std::mem::size_of::<DrawIndirectArgs>() as u64,
                    );
                    idx
                })
        } else {
            self.last_visible_nodes = 0;
            None
        };

        self.queue.submit(std::iter::once(encoder.finish()));
        self.queue.present(frame);

        if let Some(idx) = map_slot_idx {
            let slot = &self.staging_ring[idx];
            slot.state.store(STAGING_MAPPING, Ordering::Release);
            let state_clone = Arc::clone(&slot.state);
            slot.buffer
                .slice(..)
                .map_async(wgpu::MapMode::Read, move |res| {
                    let next = if res.is_ok() {
                        STAGING_READY_OK
                    } else {
                        STAGING_READY_ERR
                    };
                    state_clone.store(next, Ordering::Release);
                });
            let _ = self.device.poll(wgpu::PollType::Poll);
        }

        RenderFrameStats {
            visible_nodes: if self.node_count == 0 {
                0
            } else {
                self.last_visible_nodes.min(self.node_count)
            },
            draw_calls,
        }
    }

    pub fn adapter_name(&self) -> String {
        self.adapter_name.clone()
    }

    fn harvest_staging_ring(&mut self) {
        for slot in &self.staging_ring {
            let st = slot.state.load(Ordering::Acquire);
            if st == STAGING_READY_OK {
                if let Ok(view) = slot.buffer.slice(..).get_mapped_range() {
                    if view.len() >= std::mem::size_of::<DrawIndirectArgs>() {
                        let args: &DrawIndirectArgs = bytemuck::from_bytes(
                            &view[..std::mem::size_of::<DrawIndirectArgs>()],
                        );
                        self.last_visible_nodes = args.instance_count;
                    }
                }
                slot.buffer.unmap();
                slot.state.store(STAGING_FREE, Ordering::Release);
            } else if st == STAGING_READY_ERR {
                slot.state.store(STAGING_FREE, Ordering::Release);
            }
        }
    }
}

fn generate_initial_vortex_particles(count: u32) -> Vec<VortexParticle> {
    let mut state: u32 = 0x5A17_C4FE;
    let mut next_f32 = || -> f32 {
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        (state as f32) / (u32::MAX as f32)
    };

    (0..count)
        .map(|_| {
            let x = (next_f32() * 2.0 - 1.0) * 1150.0;
            let y = (next_f32() * 2.0 - 1.0) * 780.0;
            let z = -2200.0 + next_f32() * 2700.0;
            let life = next_f32();
            let seed = next_f32();
            VortexParticle {
                pos_life: [x, y, z, life],
                vel_seed: [0.0, 0.0, 0.0, seed],
            }
        })
        .collect()
}

fn create_depth_texture(
    device: &wgpu::Device,
    width: u32,
    height: u32,
) -> (wgpu::Texture, wgpu::TextureView) {
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("z-canvas-depth"),
        size: wgpu::Extent3d {
            width: width.max(1),
            height: height.max(1),
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Depth24PlusStencil8,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
    });
    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
    (texture, view)
}

fn create_storage_buffer<T: Pod>(
    device: &wgpu::Device,
    label: &str,
    capacity: usize,
) -> wgpu::Buffer {
    let size = (capacity.max(1) * std::mem::size_of::<T>()) as u64;
    device.create_buffer(&wgpu::BufferDescriptor {
        label: Some(label),
        size,
        usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

fn create_rw_storage_buffer<T: Pod>(
    device: &wgpu::Device,
    label: &str,
    capacity: usize,
) -> wgpu::Buffer {
    let size = (capacity.max(1) * std::mem::size_of::<T>()) as u64;
    device.create_buffer(&wgpu::BufferDescriptor {
        label: Some(label),
        size,
        usage: wgpu::BufferUsages::STORAGE
            | wgpu::BufferUsages::COPY_DST
            | wgpu::BufferUsages::COPY_SRC,
        mapped_at_creation: false,
    })
}

fn storage_read_entry(binding: u32, visibility: wgpu::ShaderStages) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only: true },
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

fn storage_rw_entry(binding: u32, visibility: wgpu::ShaderStages) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only: false },
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

fn create_cull_bind_group(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    node_buffer: &wgpu::Buffer,
    visible_indices_buffer: &wgpu::Buffer,
    indirect_buffer: &wgpu::Buffer,
    cull_params_buffer: &wgpu::Buffer,
) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("z-canvas-cull-bg"),
        layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: node_buffer.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: visible_indices_buffer.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 2,
                resource: indirect_buffer.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 3,
                resource: cull_params_buffer.as_entire_binding(),
            },
        ],
    })
}

fn create_fluid_compute_bind_group(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    fluid_in: &wgpu::Buffer,
    fluid_out: &wgpu::Buffer,
    label: &str,
) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some(label),
        layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: fluid_in.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: fluid_out.as_entire_binding(),
            },
        ],
    })
}

fn create_node_bind_groups(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    node_buffer: &wgpu::Buffer,
    visible_indices_buffer: &wgpu::Buffer,
    fluid_buffers: &[wgpu::Buffer; 2],
) -> [wgpu::BindGroup; 2] {
    [
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("z-canvas-node-bg-0"),
            layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: node_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: visible_indices_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: fluid_buffers[0].as_entire_binding(),
                },
            ],
        }),
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("z-canvas-node-bg-1"),
            layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: node_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: visible_indices_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: fluid_buffers[1].as_entire_binding(),
                },
            ],
        }),
    ]
}

fn create_single_storage_bind_group(
    device: &wgpu::Device,
    layout: &wgpu::BindGroupLayout,
    buffer: &wgpu::Buffer,
    label: &str,
) -> wgpu::BindGroup {
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some(label),
        layout,
        entries: &[wgpu::BindGroupEntry {
            binding: 0,
            resource: buffer.as_entire_binding(),
        }],
    })
}

fn create_alpha_render_pipeline(
    device: &wgpu::Device,
    label: &str,
    layout: &wgpu::PipelineLayout,
    shader: &wgpu::ShaderModule,
    fs_entry: &str,
    format: wgpu::TextureFormat,
    depth_write_enabled: bool,
    depth_bias: wgpu::DepthBiasState,
) -> wgpu::RenderPipeline {
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some(label),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some("vs_main"),
            buffers: &[],
            compilation_options: Default::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: shader,
            entry_point: Some(fs_entry),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: Default::default(),
        }),
        primitive: wgpu::PrimitiveState {
            topology: wgpu::PrimitiveTopology::TriangleList,
            strip_index_format: None,
            front_face: wgpu::FrontFace::Ccw,
            cull_mode: None,
            unclipped_depth: false,
            polygon_mode: wgpu::PolygonMode::Fill,
            conservative: false,
        },
        depth_stencil: Some(wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth24PlusStencil8,
            depth_write_enabled: Some(depth_write_enabled),
            depth_compare: Some(wgpu::CompareFunction::GreaterEqual),
            stencil: wgpu::StencilState::default(),
            bias: depth_bias,
        }),
        multisample: wgpu::MultisampleState::default(),
        multiview_mask: None,
        cache: None,
    })
}

fn create_portal_mask_pipeline(
    device: &wgpu::Device,
    layout: &wgpu::PipelineLayout,
    shader: &wgpu::ShaderModule,
    format: wgpu::TextureFormat,
) -> wgpu::RenderPipeline {
    let stencil_replace = wgpu::StencilFaceState {
        compare: wgpu::CompareFunction::Always,
        fail_op: wgpu::StencilOperation::Keep,
        depth_fail_op: wgpu::StencilOperation::Keep,
        pass_op: wgpu::StencilOperation::Replace,
    };
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("z-canvas-portal-mask-pipeline"),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some("vs_mask"),
            buffers: &[],
            compilation_options: Default::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: shader,
            entry_point: Some("fs_mask"),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: None,
                write_mask: wgpu::ColorWrites::empty(),
            })],
            compilation_options: Default::default(),
        }),
        primitive: wgpu::PrimitiveState {
            topology: wgpu::PrimitiveTopology::TriangleList,
            strip_index_format: None,
            front_face: wgpu::FrontFace::Ccw,
            cull_mode: None,
            unclipped_depth: false,
            polygon_mode: wgpu::PolygonMode::Fill,
            conservative: false,
        },
        depth_stencil: Some(wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth24PlusStencil8,
            depth_write_enabled: Some(false),
            depth_compare: Some(wgpu::CompareFunction::GreaterEqual),
            stencil: wgpu::StencilState {
                front: stencil_replace,
                back: stencil_replace,
                read_mask: 0xFF,
                write_mask: 0xFF,
            },
            bias: wgpu::DepthBiasState::default(),
        }),
        multisample: wgpu::MultisampleState::default(),
        multiview_mask: None,
        cache: None,
    })
}

fn create_portal_border_pipeline(
    device: &wgpu::Device,
    layout: &wgpu::PipelineLayout,
    shader: &wgpu::ShaderModule,
    format: wgpu::TextureFormat,
) -> wgpu::RenderPipeline {
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("z-canvas-portal-border-pipeline"),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some("vs_mask"),
            buffers: &[],
            compilation_options: Default::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: shader,
            entry_point: Some("fs_border"),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: Default::default(),
        }),
        primitive: wgpu::PrimitiveState {
            topology: wgpu::PrimitiveTopology::TriangleList,
            strip_index_format: None,
            front_face: wgpu::FrontFace::Ccw,
            cull_mode: None,
            unclipped_depth: false,
            polygon_mode: wgpu::PolygonMode::Fill,
            conservative: false,
        },
        depth_stencil: Some(wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth24PlusStencil8,
            depth_write_enabled: Some(false),
            depth_compare: Some(wgpu::CompareFunction::GreaterEqual),
            stencil: wgpu::StencilState::default(),
            bias: wgpu::DepthBiasState::default(),
        }),
        multisample: wgpu::MultisampleState::default(),
        multiview_mask: None,
        cache: None,
    })
}

fn create_portal_interior_pipeline(
    device: &wgpu::Device,
    layout: &wgpu::PipelineLayout,
    shader: &wgpu::ShaderModule,
    format: wgpu::TextureFormat,
) -> wgpu::RenderPipeline {
    let stencil_equal = wgpu::StencilFaceState {
        compare: wgpu::CompareFunction::Equal,
        fail_op: wgpu::StencilOperation::Keep,
        depth_fail_op: wgpu::StencilOperation::Keep,
        pass_op: wgpu::StencilOperation::Keep,
    };
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("z-canvas-portal-interior-pipeline"),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some("vs_interior"),
            buffers: &[],
            compilation_options: Default::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: shader,
            entry_point: Some("fs_interior"),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: Default::default(),
        }),
        primitive: wgpu::PrimitiveState {
            topology: wgpu::PrimitiveTopology::TriangleList,
            strip_index_format: None,
            front_face: wgpu::FrontFace::Ccw,
            cull_mode: None,
            unclipped_depth: false,
            polygon_mode: wgpu::PolygonMode::Fill,
            conservative: false,
        },
        depth_stencil: Some(wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth24PlusStencil8,
            depth_write_enabled: Some(false),
            depth_compare: Some(wgpu::CompareFunction::Always),
            stencil: wgpu::StencilState {
                front: stencil_equal,
                back: stencil_equal,
                read_mask: 0xFF,
                write_mask: 0x00,
            },
            bias: wgpu::DepthBiasState::default(),
        }),
        multisample: wgpu::MultisampleState::default(),
        multiview_mask: None,
        cache: None,
    })
}

fn create_portal_room_fullscreen_pipeline(
    device: &wgpu::Device,
    layout: &wgpu::PipelineLayout,
    shader: &wgpu::ShaderModule,
    format: wgpu::TextureFormat,
) -> wgpu::RenderPipeline {
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("z-canvas-portal-room-fullscreen-pipeline"),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some("vs_interior"),
            buffers: &[],
            compilation_options: Default::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: shader,
            entry_point: Some("fs_room"),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: Default::default(),
        }),
        primitive: wgpu::PrimitiveState {
            topology: wgpu::PrimitiveTopology::TriangleList,
            strip_index_format: None,
            front_face: wgpu::FrontFace::Ccw,
            cull_mode: None,
            unclipped_depth: false,
            polygon_mode: wgpu::PolygonMode::Fill,
            conservative: false,
        },
        depth_stencil: Some(wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth24PlusStencil8,
            depth_write_enabled: Some(false),
            depth_compare: Some(wgpu::CompareFunction::Always),
            stencil: wgpu::StencilState::default(),
            bias: wgpu::DepthBiasState::default(),
        }),
        multisample: wgpu::MultisampleState::default(),
        multiview_mask: None,
        cache: None,
    })
}

fn create_instrument_pipeline(
    device: &wgpu::Device,
    layout: &wgpu::PipelineLayout,
    shader: &wgpu::ShaderModule,
    format: wgpu::TextureFormat,
) -> wgpu::RenderPipeline {
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("z-canvas-instrument-pipeline"),
        layout: Some(layout),
        vertex: wgpu::VertexState {
            module: shader,
            entry_point: Some("vs_main"),
            buffers: &[],
            compilation_options: Default::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: shader,
            entry_point: Some("fs_main"),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: Default::default(),
        }),
        primitive: wgpu::PrimitiveState {
            topology: wgpu::PrimitiveTopology::TriangleList,
            strip_index_format: None,
            front_face: wgpu::FrontFace::Ccw,
            cull_mode: None,
            unclipped_depth: false,
            polygon_mode: wgpu::PolygonMode::Fill,
            conservative: false,
        },
        depth_stencil: Some(wgpu::DepthStencilState {
            format: wgpu::TextureFormat::Depth24PlusStencil8,
            depth_write_enabled: Some(false),
            depth_compare: Some(wgpu::CompareFunction::Always),
            stencil: wgpu::StencilState::default(),
            bias: wgpu::DepthBiasState::default(),
        }),
        multisample: wgpu::MultisampleState::default(),
        multiview_mask: None,
        cache: None,
    })
}

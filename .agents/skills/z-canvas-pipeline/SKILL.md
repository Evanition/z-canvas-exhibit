---
name: z-canvas-pipeline
description: >-
  Single-command build, WGSL/contract lint, WASM packaging, and WebGPU E2E/perf verification pipeline for z-canvas-monorepo.
  Use when linting WGSL shaders, extending GPU/IPC contracts, building Rust/WASM + @z-canvas/sdk + portfolio, or verifying changes in a swarm.
---

# Z-Canvas Build & Verification Pipeline

All build, lint, WASM compilation, and WebGPU test stages run through `scripts/pipeline.mjs` and `scripts/wgsl-lint.mjs` (zero extra dependencies, Node ESM) from `C:\Users\deway\.gemini\antigravity\scratch\z-canvas-monorepo`.

## Commands

| Command | When to Use | What It Does |
| :--- | :--- | :--- |
| `npm run wgsl:lint` | Immediately after editing `.wgsl`, `types.rs`, or `protocol.ts` | Checks WGSL reserved keywords, balanced `{}` braces, `@group(0)` bindings, and `NODE_KIND_*` / `OP_*` constant parity between Rust and TS |
| `npm run pipeline:fast` | Default during iterative TS / shader / portfolio work | Runs lint -> `cargo test` -> skips `wasm-pack` if `.wasm` is newer than `packages/core/src` -> SDK build/test -> portfolio build -> perf -> E2E |
| `npm run pipeline` | Full clean verification after Rust/WGSL changes | Runs all 7 stages including `wasm-pack build packages/core --target web --release --out-dir ../sdk/src/wasm` |
| `node scripts/pipeline.mjs --only-lint` | Pre-flight check only | Runs `scripts/wgsl-lint.mjs` |
| `node scripts/pipeline.mjs --skip-e2e --skip-perf` | Fast compile + unit check without headless Chromium | Runs lint, `cargo test`, `wasm-pack`, SDK build/test, and portfolio Vite build |

## WGSL Reserved-Keyword Pre-Flight Rules

WGSL reserves many identifiers that compile in Rust/GLSL/TS but **fail WebGPU shader module creation** in Chrome Dawn/Tint (silently dropping the render pipeline):
- Never name locals, parameters, or struct fields: `target`, `ref`, `self`, `using`, `virtual`, `class`, `try`, `match`, `yield`, `static`, `super`, `type`, `null`, `void`, `inline`, `extern`.
- Always bind `@group(0) @binding(0) var<uniform> camera: CameraUniform;` in every shader, and `@group(0) @binding(1) var<uniform> fx: FxUniform;` in every render/vortex shader.
- Always run `npm run wgsl:lint` before compiling WASM.

## Contract Extension Checklist

When adding a new shader kind, procedural generator, uniform, or IPC opcode:
1. **`contracts/protocol.md` & `contracts/api.d.ts`**: Lock the exact struct bytes/alignment, bitfield/opcode IDs, and TypeScript types first.
2. **`packages/core/src/types.rs`**: Add matching `pub const NODE_KIND_*` / `OP_*` constants and `#[repr(C)]` `bytemuck::Pod + Zeroable` structs with `size_of` assertions.
3. **`packages/sdk/src/protocol.ts` & `types.ts`**: Mirror the exact `NODE_KIND_*` / `OP_*` constants and encoder/decoder slots (`wgsl:lint` enforces parity with `types.rs`).
4. **WGSL & Rust implementation**: Implement shader branch in `packages/core/src/shaders/*.wgsl` and/or Rust generator, then run `npm run wgsl:lint`.
5. **Portfolio (`apps/portfolio/src/`)**: Wire via `@z-canvas/sdk` only (zero raw WebGPU).
6. **Verify**: Run `npm run pipeline` (`BypassSandbox: true` on Windows).

## Windows Sandbox & Environment Notes

- **PATH**: `scripts/pipeline.mjs` automatically prepends `%USERPROFILE%\.cargo\bin` to `PATH` on Windows. For standalone `cargo` / `wasm-pack` shell calls, prepend `$env:USERPROFILE\.cargo\bin` to `$env:PATH`.
- **Linker**: Windows uses the `stable-x86_64-pc-windows-gnu` default toolchain (bundled MinGW linker) for `cargo test`.
- **BypassSandbox: true**: Always run `wasm-pack` (caches in `%LOCALAPPDATA%\.wasm-pack`), `npm run pipeline`, `npm run test:perf`, and `npm run test:e2e` (launches headless Chromium with `--enable-unsafe-webgpu --ignore-gpu-blocklist`) with `BypassSandbox: true` on Windows.

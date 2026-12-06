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
| `npm run pipeline:pre-commit` | Fast pre-commit / post-edit gate | Runs ONLY `wgsl_lint`, `rust_test`, and `sdk_test` using the SHA-256 stage cache (0.00s per unchanged stage) |
| `npm run pipeline:fast` | Default during iterative TS / shader / portfolio work | Runs cached stages -> skips `wasm_build` if `.wasm` is newer than `packages/core/src` -> SDK build/test -> portfolio build -> perf -> E2E |
| `npm run pipeline` | Full verification (SHA-256 cached per stage) | Runs all 8 stages (`wgsl_lint`, `rust_test`, `wasm_build`, `sdk_build`, `sdk_test`, `portfolio_build`, `perf_test`, `e2e_test`), skipping unchanged passing stages as `CACHED` |
| `npm run pipeline:force` | Cold rebuild/retest ignoring cache | Equivalent to `node scripts/pipeline.mjs --force` (`--no-cache` alias also supported) |
| `node scripts/pipeline.mjs --only-lint` | Pre-flight check only | Runs `wgsl_lint` |
| `node scripts/pipeline.mjs --skip-e2e --skip-perf` | Compile + unit check without headless Chromium | Skips `perf_test` and `e2e_test` |

## SHA-256 Per-Stage Caching

`scripts/pipeline.mjs` hashes each stage's exact inputs and checks required outputs against `.cache/pipeline-state.json` (git-ignored):
- `wgsl_lint`: `packages/core/src/shaders/*.wgsl`, `packages/core/src/types.rs`, `packages/sdk/src/protocol.ts`
- `rust_test`: `packages/core/Cargo.toml`, `packages/core/src/**`
- `wasm_build`: `packages/core/Cargo.toml`, `packages/core/src/**` -> `packages/sdk/src/wasm/z_canvas_core_bg.wasm`
- `sdk_build`: `packages/sdk/package.json`, `packages/sdk/tsconfig.json`, `packages/sdk/src/**` -> `packages/sdk/dist/index.js`
- `sdk_test`: `packages/sdk/package.json`, `packages/sdk/src/**`
- `portfolio_build`: `apps/portfolio/{package.json,tsconfig.json,vite.config.ts,index.html,src/**,scripts/**,public/**}` + `packages/sdk/dist/**` + `packages/sdk/src/wasm/z_canvas_core_bg.wasm` -> `apps/portfolio/dist/index.html`
- `perf_test`: `tests/perf/**` + `packages/sdk/dist/**` + `packages/sdk/src/wasm/z_canvas_core_bg.wasm`
- `e2e_test`: `tests/e2e/**` + `apps/portfolio/dist/**`

If a stage's SHA-256 matches and its outputs exist (and `--force` / `--no-cache` is not passed), it reports `CACHED` in `0.00s`.

## Git & Antigravity Lifecycle Hooks

- **Git hooks (`.githooks/`):** Configured via `git config core.hooksPath .githooks` (also wired in `npm run prepare`):
  - `.githooks/pre-commit`: runs `node scripts/pipeline.mjs --pre-commit`
  - `.githooks/pre-push`: runs `node scripts/pipeline.mjs`
- **Antigravity lifecycle hook (`.agents/hooks.json`):** `z-canvas-test-hook` runs on `PostToolUse` (`edit_file|write_file`) with `node ../scripts/pipeline.mjs --pre-commit --hook-json` (`timeout: 30`), returning `{}` JSON on stdout while routing pipeline logs to stderr.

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

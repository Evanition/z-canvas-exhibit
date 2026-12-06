# z-canvas-monorepo

Infinite 3D Z-space WebGPU canvas engine (`packages/core`), zero-COOP/COEP Web Worker SDK (`packages/sdk`), showcase portfolio (`apps/portfolio`), and automated verification suite (`tests/`).

## Monorepo Structure

```text
z-canvas-monorepo/
├── contracts/                  # Locked cross-layer protocol & TypeScript API contracts
│   ├── protocol.md             # wgpu/WGSL GPU structs, floating-origin rule, Worker IPC
│   └── api.d.ts                # Public TypeScript contract for @z-canvas/sdk
├── packages/
│   ├── core/                   # Rust + wgpu 30.0.2 + WGSL engine compiled to wasm32
│   │   └── src/
│   │       ├── renderer/       # WebGPU pipeline, culling, floating-origin & buffers
│   │       └── shaders/        # WGSL compute/render shaders (nodes, strokes, bitpack glyphs)
│   └── sdk/                    # @z-canvas/sdk (OffscreenCanvas Worker host & TS wrapper)
│       └── src/
├── apps/
│   └── portfolio/              # Z-depth showcase portfolio app
│       └── src/
├── tests/
│   ├── e2e/                    # Playwright WebGPU & interaction E2E tests
│   └── perf/                   # Performance & memory/precision benchmarks
├── Cargo.toml                  # Rust workspace root (members = ["packages/core"])
└── package.json                # npm workspaces root
```

## Prerequisites

- **Node.js** `>= 20` (verified on `v22.x`)
- **Rust** (`rustup`, `rustc`, `cargo`) with `wasm32-unknown-unknown` target:
  ```bash
  rustup target add wasm32-unknown-unknown
  ```
- **wasm-pack** for building `packages/core` to WebAssembly

On Windows, ensure `%USERPROFILE%\.cargo\bin` is in `PATH` and either MSVC Build Tools (`link.exe`) or the GNU Rust target is available for native `cargo test`.

## Build & Run Commands

```bash
# Install JS workspace dependencies
npm install

# Build Rust/WASM core -> packages/sdk/src/wasm
npm run build:wasm

# Build everything (WASM core + @z-canvas/sdk + portfolio app)
npm run build

# Start portfolio dev server
npm run dev

# Run Rust unit tests and JS/Playwright tests
npm test
npm run test:rust
npm run test:e2e
npm run test:perf
```

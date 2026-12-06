import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const CACHE_DIR = path.join(ROOT, '.cache');
const CACHE_FILE = path.join(CACHE_DIR, 'pipeline-state.json');

const HOOK_JSON = process.argv.includes('--hook-json');
const log = (...args) => {
  if (HOOK_JSON) {
    console.error(...args);
  } else {
    console.log(...args);
  }
};

function ensureCargoInPath() {
  if (process.platform !== 'win32') return;
  const cargoBin = path.join(os.homedir(), '.cargo', 'bin');
  if (fs.existsSync(cargoBin)) {
    const current = process.env.PATH ?? '';
    const entries = current.split(';').map((p) => p.toLowerCase());
    if (!entries.includes(cargoBin.toLowerCase())) {
      process.env.PATH = `${cargoBin};${current}`;
    }
  }
}

function collectFiles(relTarget, outSet, filterFn = null) {
  const abs = path.join(ROOT, relTarget);
  if (!fs.existsSync(abs)) return;
  const stat = fs.statSync(abs);
  if (!stat.isDirectory()) {
    const norm = relTarget.replace(/\\/g, '/');
    if (!filterFn || filterFn(norm)) outSet.add(norm);
    return;
  }
  const entries = fs.readdirSync(abs, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'target' || entry.name === '.git' || entry.name === '.cache') {
      continue;
    }
    const childRel = path.join(relTarget, entry.name);
    if (entry.isDirectory()) {
      collectFiles(childRel, outSet, filterFn);
    } else {
      const norm = childRel.replace(/\\/g, '/');
      if (!filterFn || filterFn(norm)) outSet.add(norm);
    }
  }
}

function hashInputs(specs) {
  const files = new Set();
  for (const spec of specs) {
    if (typeof spec === 'string') {
      collectFiles(spec, files);
    } else {
      collectFiles(spec.path, files, spec.filter);
    }
  }
  const sorted = Array.from(files).sort();
  const h = crypto.createHash('sha256');
  for (const rel of sorted) {
    h.update(rel);
    h.update('\0');
    h.update(fs.readFileSync(path.join(ROOT, rel)));
    h.update('\0');
  }
  return { hash: h.digest('hex'), fileCount: sorted.length };
}

function outputsExist(outputs) {
  if (!outputs || outputs.length === 0) return true;
  return outputs.every((rel) => fs.existsSync(path.join(ROOT, rel)));
}

function loadCache() {
  if (!fs.existsSync(CACHE_FILE)) return { stages: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.stages && typeof parsed.stages === 'object') {
      return parsed;
    }
  } catch {
    // Ignore corrupted cache file and rebuild cleanly.
  }
  return { stages: {} };
}

function saveCache(cache) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2) + '\n', 'utf8');
}

function maxMtimeRecursive(targetPath) {
  if (!fs.existsSync(targetPath)) return 0;
  const stat = fs.statSync(targetPath);
  if (!stat.isDirectory()) return stat.mtimeMs;
  let max = stat.mtimeMs;
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    const full = path.join(targetPath, entry.name);
    const childMax = entry.isDirectory() ? maxMtimeRecursive(full) : fs.statSync(full).mtimeMs;
    if (childMax > max) max = childMax;
  }
  return max;
}

function isWasmUpToDate() {
  const wasmOut = path.join(ROOT, 'packages', 'sdk', 'src', 'wasm', 'z_canvas_core_bg.wasm');
  if (!fs.existsSync(wasmOut)) return false;
  const wasmMtime = fs.statSync(wasmOut).mtimeMs;
  const cargoTomlMtime = maxMtimeRecursive(path.join(ROOT, 'packages', 'core', 'Cargo.toml'));
  const coreSrcMtime = maxMtimeRecursive(path.join(ROOT, 'packages', 'core', 'src'));
  return wasmMtime >= Math.max(cargoTomlMtime, coreSrcMtime);
}

function getWasmBundleNote() {
  const assetsDir = path.join(ROOT, 'apps', 'portfolio', 'dist', 'assets');
  if (!fs.existsSync(assetsDir)) return '';
  const wasmFile = fs.readdirSync(assetsDir).find((f) => f.endsWith('.wasm'));
  if (!wasmFile) return '';
  const buf = fs.readFileSync(path.join(assetsDir, wasmFile));
  const gz = zlib.gzipSync(buf, { level: 9 });
  return `${wasmFile}: ${(buf.length / 1024).toFixed(2)} kB raw / ${(gz.length / 1024).toFixed(2)} kB gzip`;
}

function runCommand(command, args) {
  return spawnSync(command, args, {
    cwd: ROOT,
    stdio: HOOK_JSON ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    shell: process.platform === 'win32',
    env: process.env,
    encoding: 'utf8',
  });
}

function printSummary(results, totalMs) {
  log('\n=== Pipeline Summary ===');
  const colStage = 26;
  const colStatus = 8;
  const colTime = 10;
  log(`${'Stage'.padEnd(colStage)} ${'Status'.padEnd(colStatus)} ${'Time'.padEnd(colTime)} Notes`);
  log('-'.repeat(78));
  for (const r of results) {
    const timeStr = r.status === 'SKIP' ? '-' : `${(r.ms / 1000).toFixed(2)}s`;
    log(
      `${r.name.padEnd(colStage)} ${r.status.padEnd(colStatus)} ${timeStr.padEnd(colTime)} ${r.note}`
    );
  }
  log('-'.repeat(78));
  log(`Total wall time: ${(totalMs / 1000).toFixed(2)}s`);
}

function defineStages() {
  return [
    {
      id: 'wgsl_lint',
      name: 'WGSL Lint & Parity',
      command: 'node',
      args: ['scripts/wgsl-lint.mjs'],
      inputs: [
        { path: 'packages/core/src/shaders', filter: (p) => p.endsWith('.wgsl') },
        'packages/core/src/types.rs',
        'packages/sdk/src/protocol.ts',
      ],
      outputs: [],
    },
    {
      id: 'rust_test',
      name: 'Rust Core Tests',
      command: 'cargo',
      args: ['test', '--workspace'],
      inputs: ['packages/core/Cargo.toml', 'packages/core/src'],
      outputs: [],
    },
    {
      id: 'wasm_build',
      name: 'WASM Release Build',
      command: 'wasm-pack',
      args: ['build', 'packages/core', '--target', 'web', '--release', '--out-dir', '../sdk/src/wasm'],
      inputs: ['packages/core/Cargo.toml', 'packages/core/src'],
      outputs: ['packages/sdk/src/wasm/z_canvas_core_bg.wasm'],
    },
    {
      id: 'sdk_build',
      name: 'SDK Build',
      command: 'npm',
      args: ['run', 'build', '--workspace=packages/sdk'],
      inputs: ['packages/sdk/package.json', 'packages/sdk/tsconfig.json', 'packages/sdk/src'],
      outputs: ['packages/sdk/dist/index.js'],
    },
    {
      id: 'sdk_test',
      name: 'SDK Unit Tests',
      command: 'npm',
      args: ['run', 'test', '--workspace=packages/sdk'],
      inputs: ['packages/sdk/package.json', 'packages/sdk/src'],
      outputs: [],
    },
    {
      id: 'portfolio_build',
      name: 'Portfolio Build',
      command: 'npm',
      args: ['run', 'build', '--workspace=apps/portfolio'],
      inputs: [
        'apps/portfolio/package.json',
        'apps/portfolio/tsconfig.json',
        'apps/portfolio/vite.config.ts',
        'apps/portfolio/index.html',
        'apps/portfolio/src',
        'apps/portfolio/scripts',
        'apps/portfolio/public',
        'packages/sdk/dist',
        'packages/sdk/src/wasm/z_canvas_core_bg.wasm',
      ],
      outputs: ['apps/portfolio/dist/index.html'],
      noteFn: getWasmBundleNote,
    },
    {
      id: 'perf_test',
      name: '10k Perf Suite',
      command: 'npm',
      args: ['run', 'test:perf', '--workspace=tests'],
      inputs: [
        'tests/perf',
        'packages/sdk/dist',
        'packages/sdk/src/wasm/z_canvas_core_bg.wasm',
      ],
      outputs: [],
    },
    {
      id: 'e2e_test',
      name: 'Portfolio E2E Suite',
      command: 'npm',
      args: ['run', 'test:e2e', '--workspace=tests'],
      inputs: ['tests/e2e', 'apps/portfolio/dist'],
      outputs: [],
    },
  ];
}

function main() {
  ensureCargoInPath();

  const args = new Set(process.argv.slice(2));
  const fast = args.has('--fast');
  const skipE2e = args.has('--skip-e2e');
  const skipPerf = args.has('--skip-perf');
  const onlyLint = args.has('--only-lint');
  const preCommit = args.has('--pre-commit');
  const force = args.has('--force') || args.has('--no-cache');

  const cache = loadCache();
  const results = [];
  const pipelineStart = performance.now();

  const selectedIds = onlyLint
    ? new Set(['wgsl_lint'])
    : preCommit
      ? new Set(['wgsl_lint', 'rust_test', 'sdk_test'])
      : null;

  const stages = defineStages();

  const abort = (failedStage) => {
    printSummary(results, Math.round(performance.now() - pipelineStart));
    if (HOOK_JSON) {
      const msg = failedStage
        ? `[z-canvas-pipeline] ${failedStage.name} failed (${failedStage.note}).`
        : '[z-canvas-pipeline] failed.';
      console.log(JSON.stringify({ overwriteResult: msg }));
    }
    process.exit(1);
  };

  for (const stage of stages) {
    if (selectedIds && !selectedIds.has(stage.id)) {
      continue;
    }
    if (stage.id === 'perf_test' && skipPerf) {
      results.push({ name: stage.name, status: 'SKIP', ms: 0, note: '--skip-perf' });
      continue;
    }
    if (stage.id === 'e2e_test' && skipE2e) {
      results.push({ name: stage.name, status: 'SKIP', ms: 0, note: '--skip-e2e' });
      continue;
    }

    const { hash, fileCount } = hashInputs(stage.inputs);
    const cached = cache.stages[stage.id];
    const hasOutputs = outputsExist(stage.outputs);

    if (!force && cached && cached.hash === hash && hasOutputs) {
      const extra = stage.noteFn ? stage.noteFn() : '';
      const note = extra ? `sha256:${hash.slice(0, 8)} (${fileCount} files) | ${extra}` : `sha256:${hash.slice(0, 8)} (${fileCount} files)`;
      results.push({ name: stage.name, status: 'CACHED', ms: 0, note });
      continue;
    }

    if (stage.id === 'wasm_build' && fast && !force && isWasmUpToDate()) {
      log(`\n=== [${stage.name}] (skipped via --fast; up-to-date) ===`);
      results.push({ name: stage.name, status: 'SKIP', ms: 0, note: 'up-to-date (--fast)' });
      continue;
    }

    const stageStart = performance.now();
    log(`\n=== [${stage.name}] ===`);
    const res = runCommand(stage.command, stage.args);
    const ms = Math.round(performance.now() - stageStart);

    if (HOOK_JSON) {
      if (res.stdout) process.stderr.write(res.stdout);
      if (res.stderr) process.stderr.write(res.stderr);
    }

    if (res.status !== 0) {
      const failed = { name: stage.name, status: 'FAIL', ms, note: `exit ${res.status ?? 1}` };
      results.push(failed);
      abort(failed);
    }

    cache.stages[stage.id] = {
      hash,
      fileCount,
      updatedAt: new Date().toISOString(),
    };
    saveCache(cache);

    const extra = stage.noteFn ? stage.noteFn() : '';
    const note = extra
      ? `sha256:${hash.slice(0, 8)} | ${extra}`
      : `sha256:${hash.slice(0, 8)} (${fileCount} files)`;
    results.push({ name: stage.name, status: 'PASS', ms, note });
  }

  printSummary(results, Math.round(performance.now() - pipelineStart));
  if (HOOK_JSON) {
    console.log('{}');
  }
}

main();

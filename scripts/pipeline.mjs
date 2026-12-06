import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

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

function runStage(name, command, args, results, extraNoteFn = null) {
  const start = performance.now();
  console.log(`\n=== [${name}] ===`);
  const res = spawnSync(command, args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: process.env,
  });
  const ms = Math.round(performance.now() - start);
  const ok = res.status === 0;
  const note = ok && extraNoteFn ? extraNoteFn() : ok ? '' : `exit ${res.status ?? 1}`;
  results.push({ name, status: ok ? 'PASS' : 'FAIL', ms, note });
  return ok;
}

function printSummary(results, totalMs) {
  console.log('\n=== Pipeline Summary ===');
  const colStage = 26;
  const colStatus = 8;
  const colTime = 10;
  console.log(
    `${'Stage'.padEnd(colStage)} ${'Status'.padEnd(colStatus)} ${'Time'.padEnd(colTime)} Notes`
  );
  console.log('-'.repeat(72));
  for (const r of results) {
    const timeStr = r.status === 'SKIP' ? '-' : `${(r.ms / 1000).toFixed(2)}s`;
    console.log(
      `${r.name.padEnd(colStage)} ${r.status.padEnd(colStatus)} ${timeStr.padEnd(colTime)} ${r.note}`
    );
  }
  console.log('-'.repeat(72));
  console.log(`Total wall time: ${(totalMs / 1000).toFixed(2)}s`);
}

function main() {
  ensureCargoInPath();

  const args = new Set(process.argv.slice(2));
  const fast = args.has('--fast');
  const skipE2e = args.has('--skip-e2e');
  const skipPerf = args.has('--skip-perf');
  const onlyLint = args.has('--only-lint');

  const results = [];
  const pipelineStart = performance.now();

  const abort = () => {
    printSummary(results, Math.round(performance.now() - pipelineStart));
    process.exit(1);
  };

  // 1. WGSL Lint & Contract Parity
  if (!runStage('WGSL Lint & Parity', 'node', ['scripts/wgsl-lint.mjs'], results)) {
    abort();
  }

  if (onlyLint) {
    printSummary(results, Math.round(performance.now() - pipelineStart));
    return;
  }

  // 2. Cargo Test
  if (!runStage('Rust Core Tests', 'cargo', ['test', '--workspace'], results)) {
    abort();
  }

  // 3. WASM Build
  if (fast && isWasmUpToDate()) {
    console.log('\n=== [WASM Release Build] (skipped via --fast; up-to-date) ===');
    results.push({ name: 'WASM Release Build', status: 'SKIP', ms: 0, note: 'up-to-date (--fast)' });
  } else {
    if (
      !runStage(
        'WASM Release Build',
        'wasm-pack',
        ['build', 'packages/core', '--target', 'web', '--release', '--out-dir', '../sdk/src/wasm'],
        results
      )
    ) {
      abort();
    }
  }

  // 4. SDK Build & Unit Tests
  if (!runStage('SDK Build', 'npm', ['run', 'build', '--workspace=packages/sdk'], results)) {
    abort();
  }
  if (!runStage('SDK Unit Tests', 'npm', ['run', 'test', '--workspace=packages/sdk'], results)) {
    abort();
  }

  // 5. Portfolio Build
  if (
    !runStage(
      'Portfolio Build',
      'npm',
      ['run', 'build', '--workspace=apps/portfolio'],
      results,
      getWasmBundleNote
    )
  ) {
    abort();
  }

  // 6. Perf Suite
  if (skipPerf) {
    results.push({ name: '10k Perf Suite', status: 'SKIP', ms: 0, note: '--skip-perf' });
  } else if (!runStage('10k Perf Suite', 'npm', ['run', 'test:perf', '--workspace=tests'], results)) {
    abort();
  }

  // 7. E2E Suite
  if (skipE2e) {
    results.push({ name: 'Portfolio E2E Suite', status: 'SKIP', ms: 0, note: '--skip-e2e' });
  } else if (!runStage('Portfolio E2E Suite', 'npm', ['run', 'test:e2e', '--workspace=tests'], results)) {
    abort();
  }

  printSummary(results, Math.round(performance.now() - pipelineStart));
}

main();

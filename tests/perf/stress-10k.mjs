import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testsRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(testsRoot, '..');
const PORT = 4173;
const URL = `http://localhost:${PORT}/`;

function findCachedChromiumExecutable() {
  const defaultPath = chromium.executablePath();
  if (defaultPath && fs.existsSync(defaultPath)) {
    return defaultPath;
  }
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return undefined;
  const cacheDir = path.join(localAppData, 'ms-playwright');
  if (!fs.existsSync(cacheDir)) return undefined;
  const dirs = fs.readdirSync(cacheDir).filter((d) => d.startsWith('chromium-')).sort().reverse();
  for (const dir of dirs) {
    const candidate = path.join(cacheDir, dir, 'chrome-win64', 'chrome.exe');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

async function waitForServer(url, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Server not ready yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Vite dev server at ${url} did not become ready within ${timeoutMs}ms`);
}

function startViteServer() {
  const viteBin = path.join(repoRoot, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(process.execPath, [viteBin, '--config', path.join(__dirname, 'vite.config.ts'), '--port', String(PORT)], {
    cwd: testsRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', (chunk) => {
    logs += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    logs += chunk.toString();
  });
  return { child, getLogs: () => logs };
}

async function stopViteServer(child) {
  if (!child) return;
  try {
    child.stdout?.destroy();
    child.stderr?.destroy();
  } catch {
    // ignore stream destroy errors
  }
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  await new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      finish();
    }, 2000);
    child.once('exit', finish);
    try {
      child.kill('SIGTERM');
    } catch {
      finish();
    }
  });
}

const FLAG_PROFILES = [
  {
    name: 'headless-webgpu-default',
    args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
  },
  {
    name: 'headless-webgpu-d3d12',
    args: ['--enable-unsafe-webgpu', '--use-angle=d3d11', '--enable-features=Vulkan', '--ignore-gpu-blocklist'],
  },
  {
    name: 'headless-webgpu-vulkan-swiftshader',
    args: [
      '--enable-unsafe-webgpu',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
  },
];

async function runWithFlags(profile, executablePath) {
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: profile.args,
  });

  const consoleErrors = [];
  const webgpuWarnings = [];
  const pageErrors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();

    page.on('console', (msg) => {
      const text = msg.text();
      if (msg.type() === 'error') {
        const loc = msg.location()?.url ? ` (${msg.location().url})` : '';
        consoleErrors.push(`${text}${loc}`);
      } else if (/validation error|webgpu|wgpu/i.test(text) && /error|warn|panic/i.test(text)) {
        webgpuWarnings.push(`[${msg.type()}] ${text}`);
      }
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        consoleErrors.push(`HTTP ${res.status()} ${res.url()}`);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.goto(URL, { waitUntil: 'networkidle', timeout: 20_000 });

    // Wait for either ready + stats with nodeCount >= 10000 or an error
    await page.waitForFunction(
      () => {
        const s = window.__Z_CANVAS_PERF__;
        if (!s) return false;
        if (s.error) return true;
        return (
          s.ready &&
          s.statsHistory.some(
            (st) => st.nodeCount >= 10_000 && st.visibleNodes > 0 && st.visibleNodes < st.nodeCount
          )
        );
      },
      null,
      { timeout: 15_000 }
    );

    // Let animation / flyTo run for ~1.2s more to gather steady-state FPS & post-flight culling samples
    await page.waitForTimeout(1200);

    const result = await page.evaluate(() => window.__Z_CANVAS_PERF__);
    return {
      profile: profile.name,
      args: profile.args,
      consoleErrors,
      webgpuWarnings,
      pageErrors,
      result,
    };
  } finally {
    await browser.close();
  }
}

async function main() {
  const executablePath = findCachedChromiumExecutable();
  console.log(`[perf] Chromium executable: ${executablePath ?? 'playwright default'}`);

  const server = startViteServer();
  try {
    await waitForServer(URL);
    console.log(`[perf] Vite server ready at ${URL}`);

    let finalReport = null;
    for (const profile of FLAG_PROFILES) {
      console.log(`[perf] Trying Chromium profile: ${profile.name} (${profile.args.join(' ')})`);
      const attempt = await runWithFlags(profile, executablePath);
      finalReport = attempt;

      if (!attempt.result?.error && attempt.result?.latestStats?.nodeCount >= 10_000) {
        break;
      }
      console.warn(
        `[perf] Profile ${profile.name} failed or no WebGPU stats: error=${attempt.result?.error ?? 'none'}`
      );
    }

    if (!finalReport || !finalReport.result) {
      throw new Error('Perf harness produced no result');
    }

    const { result, consoleErrors, webgpuWarnings, pageErrors, profile, args } = finalReport;

    console.log(`[perf] Selected profile: ${profile}`);
    console.log(`[perf] Flags: ${args.join(' ')}`);
    console.log(`[perf] Adapter: ${result.adapterDescription || '(none)'}`);
    console.log(`[perf] Console errors: ${consoleErrors.length}`);
    console.log(`[perf] WebGPU warnings: ${webgpuWarnings.length}`);
    console.log(`[perf] Page errors: ${pageErrors.length}`);

    if (consoleErrors.length > 0) {
      console.error('[perf] Console errors detected:\n' + consoleErrors.join('\n'));
    }
    if (webgpuWarnings.length > 0) {
      console.error('[perf] WebGPU warnings detected:\n' + webgpuWarnings.join('\n'));
    }
    if (pageErrors.length > 0) {
      console.error('[perf] Page errors detected:\n' + pageErrors.join('\n'));
    }

    if (result.error) {
      throw new Error(`Harness reported init/runtime error: ${result.error}`);
    }

    const validSamples = result.statsHistory.filter((s) => s.nodeCount >= 10_000);
    if (validSamples.length === 0) {
      throw new Error('No stats samples recorded with nodeCount >= 10000');
    }

    const first10k = validSamples[0];
    const latest = result.latestStats;
    const settledSamples = validSamples.slice(Math.max(0, validSamples.length - 10));
    const avgFps =
      settledSamples.reduce((acc, s) => acc + s.fps, 0) / settledSamples.length;
    const avgFrameMs =
      settledSamples.reduce((acc, s) => acc + s.frameTimeMs, 0) / settledSamples.length;

    console.log('[perf] First 10k sample:', JSON.stringify(first10k));
    console.log('[perf] Latest sample:', JSON.stringify(latest));
    console.log(
      `[perf] Settled avg (${settledSamples.length} samples): ${avgFps.toFixed(1)} FPS, ${avgFrameMs.toFixed(2)} ms/frame`
    );

    if (consoleErrors.length > 0 || pageErrors.length > 0 || webgpuWarnings.length > 0) {
      throw new Error('Zero console/page/WebGPU validation errors requirement failed');
    }
    if (latest.nodeCount < 10_000) {
      throw new Error(`Expected nodeCount >= 10000, got ${latest.nodeCount}`);
    }
    if (!(latest.visibleNodes > 0 && latest.visibleNodes < latest.nodeCount)) {
      throw new Error(
        `Expected 0 < visibleNodes < nodeCount, got visibleNodes=${latest.visibleNodes}, nodeCount=${latest.nodeCount}`
      );
    }
    if (latest.culledCount !== latest.nodeCount - latest.visibleNodes) {
      throw new Error(
        `Expected culledCount=${latest.nodeCount - latest.visibleNodes}, got ${latest.culledCount}`
      );
    }
    if (latest.drawCalls !== 1) {
      throw new Error(`Expected drawCalls === 1 with vortex disabled, got ${latest.drawCalls}`);
    }

    console.log('[perf] PASS: 10,000-node WebGPU GPU culling and error-free render verified.');
  } finally {
    await stopViteServer(server.child);
  }
}

main().catch((err) => {
  console.error('[perf] FAILED:', err);
  process.exit(1);
});

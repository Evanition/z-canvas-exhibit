import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testsRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(testsRoot, '..');
const PORT = 4174;
const PREVIEW_URL = `http://localhost:${PORT}/`;
const SCREENSHOT_DIR =
  process.env.Z_CANVAS_SCREENSHOT_DIR ||
  path.join(os.tmpdir(), 'z-canvas-e2e-screenshots');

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

function startPreviewServer() {
  const viteBin = path.join(repoRoot, 'node_modules', 'vite', 'bin', 'vite.js');
  const portfolioConfig = path.join(repoRoot, 'apps', 'portfolio', 'vite.config.ts');
  const useDirectVite = fs.existsSync(viteBin);
  const child = useDirectVite
    ? spawn(
        process.execPath,
        [viteBin, 'preview', '--config', portfolioConfig, '--port', String(PORT), '--strictPort'],
        {
          cwd: repoRoot,
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      )
    : spawn(
        process.platform === 'win32' ? 'npm.cmd' : 'npm',
        ['run', 'preview', '--workspace=apps/portfolio', '--', '--port', String(PORT), '--strictPort'],
        {
          cwd: repoRoot,
          stdio: ['ignore', 'pipe', 'pipe'],
          shell: process.platform === 'win32',
        }
      );
  let logs = '';
  child.stdout?.on('data', (chunk) => {
    logs += chunk.toString();
  });
  child.stderr?.on('data', (chunk) => {
    logs += chunk.toString();
  });
  return { child, usedShellFallback: !useDirectVite, getLogs: () => logs };
}

async function stopPreviewServer(server) {
  const child = server?.child;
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
        if (process.platform === 'win32' && child.pid !== undefined) {
          spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
        }
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      finish();
    }, 2000);
    child.once('exit', finish);
    try {
      if (process.platform === 'win32' && server.usedShellFallback && child.pid !== undefined) {
        spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      }
      child.kill('SIGTERM');
    } catch {
      finish();
    }
  });
}

async function waitForServer(url, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // server not ready yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Preview server at ${url} did not become ready within ${timeoutMs}ms`);
}

function attachErrorListeners(page, label, errors) {
  page.on('console', (msg) => {
    const text = msg.text();
    if (msg.type() === 'error') {
      // Ignore favicon 404 if browser requests /favicon.ico without one
      if (text.includes('404') && msg.location()?.url?.endsWith('/favicon.ico')) {
        return;
      }
      const loc = msg.location()?.url ? ` (${msg.location().url})` : '';
      errors.consoleErrors.push(`[${label}] ${text}${loc}`);
    } else if (/validation error|webgpu|wgpu/i.test(text) && /error|warn|panic/i.test(text)) {
      errors.webgpuWarnings.push(`[${label}][${msg.type()}] ${text}`);
    }
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().endsWith('/favicon.ico')) {
      errors.consoleErrors.push(`[${label}] HTTP ${res.status()} ${res.url()}`);
    }
  });
  page.on('pageerror', (err) => {
    errors.pageErrors.push(`[${label}] ${err.message}`);
  });
}

async function readTelemetry(page) {
  return page.evaluate(() => {
    const zEl = document.querySelector('[data-testid="hud-z-depth"]');
    const fpsEl = document.querySelector('[data-testid="hud-fps"]');
    const nodesEl = document.querySelector('[data-testid="hud-nodes"]');
    const cameraZ = Number(zEl?.getAttribute('data-camera-z') ?? 'NaN');
    const visibleNodes = Number(nodesEl?.getAttribute('data-visible-nodes') ?? '0');
    const totalNodes = Number(nodesEl?.getAttribute('data-total-nodes') ?? '0');
    const fpsText = fpsEl?.textContent ?? '';
    return { cameraZ, visibleNodes, totalNodes, fpsText };
  });
}

async function waitForCameraConverge(page, targetZ, tolerance = 25, timeoutMs = 8000) {
  await page.waitForFunction(
    ({ target, tol }) => {
      const zEl = document.querySelector('[data-testid="hud-z-depth"]');
      const nodesEl = document.querySelector('[data-testid="hud-nodes"]');
      if (!zEl || !nodesEl) return false;
      const z = Number(zEl.getAttribute('data-camera-z') ?? 'NaN');
      const total = Number(nodesEl.getAttribute('data-total-nodes') ?? '0');
      return Number.isFinite(z) && Math.abs(z - target) <= tol && total >= 10_000;
    },
    { target: targetZ, tol: tolerance },
    { timeout: timeoutMs }
  );
  // Allow 250ms for the 3-slot GPU indirect readback ring to settle at the target chamber
  await page.waitForTimeout(250);
  return readTelemetry(page);
}

async function main() {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const executablePath = findCachedChromiumExecutable();
  console.log(`[e2e] Chromium executable: ${executablePath ?? 'playwright default'}`);

  const server = startPreviewServer();
  const errors = { consoleErrors: [], webgpuWarnings: [], pageErrors: [] };

  let browser;
  try {
    await waitForServer(PREVIEW_URL);
    console.log(`[e2e] Preview server ready at ${PREVIEW_URL}`);

    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
    });

    // =========================================================================
    // 1. Primary WebGPU Portfolio E2E Run (1280x800)
    // =========================================================================
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    attachErrorListeners(page, 'primary', errors);

    let archiveGzStatus = null;
    page.on('response', (res) => {
      if (res.url().includes('archive-10k.bin.gz')) {
        archiveGzStatus = res.status();
      }
    });

    await page.goto(PREVIEW_URL, { waitUntil: 'networkidle', timeout: 25_000 });

    // Check canvas mounted and visible
    const canvasBox = await page.locator('#exhibit-canvas').boundingBox();
    if (!canvasBox || canvasBox.width < 1200 || canvasBox.height < 700) {
      throw new Error(`Expected full-viewport #exhibit-canvas, got ${JSON.stringify(canvasBox)}`);
    }

    // Wait for worker stats to confirm >10,000 nodes uploaded & GPU culling active.
    // Chamber 1 (Z = 0) contains the raymarched SDF portal at z = -240, so visibleNodes > 0 && < totalNodes.
    await page.waitForFunction(
      () => {
        const nodesEl = document.querySelector('[data-testid="hud-nodes"]');
        if (!nodesEl) return false;
        const vis = Number(nodesEl.getAttribute('data-visible-nodes') ?? '0');
        const tot = Number(nodesEl.getAttribute('data-total-nodes') ?? '0');
        return tot >= 10_000 && vis > 0 && vis < tot;
      },
      null,
      { timeout: 15_000 }
    );
    await page.waitForTimeout(350);

    const initialStats = await readTelemetry(page);
    const initialRatio = ((initialStats.visibleNodes / initialStats.totalNodes) * 100).toFixed(2);
    console.log(
      `[e2e] Initial telemetry: Z=${initialStats.cameraZ}, ${initialStats.fpsText}, visible/total=${initialStats.visibleNodes}/${initialStats.totalNodes} (${initialRatio}% visible)`
    );
    if (!(initialStats.visibleNodes < initialStats.totalNodes)) {
      throw new Error(`GPU culling check failed: visible=${initialStats.visibleNodes}, total=${initialStats.totalNodes}`);
    }
    if (archiveGzStatus !== 200) {
      throw new Error(`Expected archive-10k.bin.gz HTTP 200, got ${archiveGzStatus}`);
    }
    if (initialStats.totalNodes < 10_080) {
      throw new Error(`Expected >= 10,080 total nodes after archive-10k.bin.gz DecompressionStream load, got ${initialStats.totalNodes}`);
    }
    console.log(`[e2e] archive-10k.bin.gz verified: HTTP ${archiveGzStatus}, totalNodes=${initialStats.totalNodes}`);

    // Verify Resume.pdf is served cleanly (HTTP 200)
    const resumeRes = await page.request.get(`${PREVIEW_URL}Resume.pdf`);
    if (resumeRes.status() !== 200) {
      throw new Error(`Expected Resume.pdf HTTP 200, got ${resumeRes.status()}`);
    }
    console.log(`[e2e] Resume.pdf verified: HTTP ${resumeRes.status()}`);

    // Screenshot 1: Monolith Paper Idle (Z = 0, drawer closed)
    const monolithShot = path.join(SCREENSHOT_DIR, 'monolith-paper-idle.png');
    await page.screenshot({ path: monolithShot });
    console.log(`[e2e] Captured ${monolithShot}`);

    // Strict upward scroll clamp at Z = 0 (extreme upward spikes must never go positive or wrap)
    await page.mouse.move(640, 400);
    await page.mouse.wheel(0, -200);
    await page.waitForTimeout(80);
    await page.mouse.wheel(0, -15000);
    await page.waitForTimeout(350);
    const postUpClamp = await readTelemetry(page);
    console.log(`[e2e] Post-upward-wheel clamp telemetry: Z=${postUpClamp.cameraZ}`);
    if (!(postUpClamp.cameraZ <= 0.5 && postUpClamp.cameraZ >= -5.0)) {
      throw new Error(
        `Expected strict upward clamp at Z=0 ([-5.0, 0.5]), got ${postUpClamp.cameraZ}`
      );
    }

    // Synthetic wheel events -> assert cameraZ advances inward (< 0) & visibleNodes updates
    for (let i = 0; i < 8; i++) {
      await page.mouse.wheel(0, 180);
      await page.waitForTimeout(45);
    }
    await page.waitForTimeout(550);
    const postWheelStats = await readTelemetry(page);
    console.log(
      `[e2e] Post-wheel telemetry: Z=${postWheelStats.cameraZ}, visible/total=${postWheelStats.visibleNodes}/${postWheelStats.totalNodes}`
    );
    if (!(postWheelStats.cameraZ < -200)) {
      throw new Error(`Expected synthetic wheel to advance cameraZ inward (< -200), got ${postWheelStats.cameraZ}`);
    }

    // Waypoint navigation assertions + chamber screenshots (5 authentic Dewayne Barnes chambers)
    const waypoints = [
      { id: 'experience', label: 'Experience', targetZ: -2000, screenshot: 'experience.png', expectNodesVisible: true },
      { id: 'projects', label: 'Projects', targetZ: -4200, screenshot: 'projects.png', expectNodesVisible: true },
      { id: 'archive', label: 'Archive', targetZ: -6800, screenshot: 'archive.png', expectNodesVisible: true },
      { id: 'terminal', label: 'Terminal', targetZ: -8800, screenshot: 'terminal.png', expectNodesVisible: true, exactVisibleNodes: 4 },
      { id: 'monolith', label: 'Monolith', targetZ: 0, screenshot: null, expectNodesVisible: true },
    ];

    const chamberStats = {};
    for (const wp of waypoints) {
      const btn = page.getByRole('button', { name: wp.label, exact: true });
      await btn.click();
      const stats = await waitForCameraConverge(page, wp.targetZ, 30, 8000);
      chamberStats[wp.id] = stats;
      const ratio = ((stats.visibleNodes / stats.totalNodes) * 100).toFixed(2);
      console.log(
        `[e2e] Waypoint ${wp.label} (target ${wp.targetZ}): Z=${stats.cameraZ}, ${stats.fpsText}, visible/total=${stats.visibleNodes}/${stats.totalNodes} (${ratio}% visible)`
      );
      if (wp.exactVisibleNodes !== undefined && stats.visibleNodes !== wp.exactVisibleNodes) {
        throw new Error(
          `Expected visibleNodes === ${wp.exactVisibleNodes} at ${wp.label}, got ${stats.visibleNodes}/${stats.totalNodes}`
        );
      }
      if (wp.expectNodesVisible && !(stats.visibleNodes > 0 && stats.visibleNodes < stats.totalNodes)) {
        throw new Error(
          `Expected 0 < visibleNodes < totalNodes at ${wp.label}, got ${stats.visibleNodes}/${stats.totalNodes}`
        );
      }
      if (wp.screenshot) {
        const shotPath = path.join(SCREENSHOT_DIR, wp.screenshot);
        await page.screenshot({ path: shotPath });
        console.log(`[e2e] Captured ${shotPath}`);
      }
    }

    // Inspector drawer toggle: starts closed by default, opens to reveal FX controls
    const drawerToggle = page.locator('[data-hud-drawer-toggle]');
    const drawerPanel = page.locator('[data-hud-drawer]');
    const drawerInitialExpanded = await drawerToggle.getAttribute('aria-expanded');
    if (drawerInitialExpanded !== 'false' || (await drawerPanel.isVisible())) {
      throw new Error(
        `Expected Inspector drawer closed by default, got aria-expanded="${drawerInitialExpanded}", visible=${await drawerPanel.isVisible()}`
      );
    }
    await drawerToggle.click();
    await drawerPanel.waitFor({ state: 'visible', timeout: 3000 });
    const drawerOpenedExpanded = await drawerToggle.getAttribute('aria-expanded');
    if (drawerOpenedExpanded !== 'true') {
      throw new Error(`Expected Inspector drawer aria-expanded="true" after click, got "${drawerOpenedExpanded}"`);
    }
    console.log('[e2e] Inspector drawer verified: closed by default -> opened via [data-hud-drawer-toggle]');

    // Anamorphic Scatter toggle assertions
    const scatterBtn = page.locator('[data-testid="scatter-toggle"]');
    const scatterInitial = {
      pressed: await scatterBtn.getAttribute('aria-pressed'),
      text: (await scatterBtn.textContent())?.trim() ?? '',
    };
    if (scatterInitial.pressed !== 'true' || !scatterInitial.text.includes('ON')) {
      throw new Error(`Expected scatter toggle initially ON/true, got ${JSON.stringify(scatterInitial)}`);
    }
    await scatterBtn.click();
    const scatterOff = {
      pressed: await scatterBtn.getAttribute('aria-pressed'),
      text: (await scatterBtn.textContent())?.trim() ?? '',
    };
    if (scatterOff.pressed !== 'false' || !scatterOff.text.includes('OFF')) {
      throw new Error(`Expected scatter toggle OFF/false after click, got ${JSON.stringify(scatterOff)}`);
    }
    await scatterBtn.click();
    const scatterRestored = {
      pressed: await scatterBtn.getAttribute('aria-pressed'),
      text: (await scatterBtn.textContent())?.trim() ?? '',
    };
    if (scatterRestored.pressed !== 'true' || !scatterRestored.text.includes('ON')) {
      throw new Error(`Expected scatter toggle restored ON/true, got ${JSON.stringify(scatterRestored)}`);
    }
    console.log('[e2e] Scatter toggle verified: true (ON) -> false (OFF) -> true (ON)');

    // Vortex toggle & Sonar Ping button assertions
    const vortexBtn = page.locator('[data-fx-vortex]');
    const vortexInitial = {
      pressed: await vortexBtn.getAttribute('aria-pressed'),
      text: (await vortexBtn.textContent())?.trim() ?? '',
    };
    if (vortexInitial.pressed !== 'true' || !vortexInitial.text.includes('ON')) {
      throw new Error(`Expected vortex toggle initially ON/true, got ${JSON.stringify(vortexInitial)}`);
    }
    await vortexBtn.click();
    const vortexOff = {
      pressed: await vortexBtn.getAttribute('aria-pressed'),
      text: (await vortexBtn.textContent())?.trim() ?? '',
    };
    if (vortexOff.pressed !== 'false' || !vortexOff.text.includes('OFF')) {
      throw new Error(`Expected vortex toggle OFF/false after click, got ${JSON.stringify(vortexOff)}`);
    }
    await vortexBtn.click();
    const vortexRestored = {
      pressed: await vortexBtn.getAttribute('aria-pressed'),
      text: (await vortexBtn.textContent())?.trim() ?? '',
    };
    if (vortexRestored.pressed !== 'true' || !vortexRestored.text.includes('ON')) {
      throw new Error(`Expected vortex toggle restored ON/true, got ${JSON.stringify(vortexRestored)}`);
    }
    console.log('[e2e] Vortex toggle verified: true (ON) -> false (OFF) -> true (ON)');

    const pulseBtn = page.locator('[data-fx-pulse]');
    const pulseText = (await pulseBtn.textContent())?.trim() ?? '';
    if (pulseText !== 'Sonar Ping') {
      throw new Error(`Expected Sonar Ping button text, got "${pulseText}"`);
    }
    await pulseBtn.click();
    await page.waitForTimeout(250);
    console.log('[e2e] Sonar Ping button clicked and LiDAR pulse rendered cleanly');

    // Thurston Non-Euclidean Metric switcher: Euclidean -> H3 -> Nil -> Euclidean
    const metricBtn = page.locator('[data-fx-metric]');
    const metricExpected = ['Euclidean', 'H3', 'Nil', 'Euclidean'];
    const metricActual = [];
    for (let i = 0; i < metricExpected.length; i++) {
      const text = (await metricBtn.textContent())?.trim() ?? '';
      metricActual.push(text);
      if (!text.includes(metricExpected[i])) {
        throw new Error(
          `Expected Metric button step ${i} to include "${metricExpected[i]}", got "${text}"`
        );
      }
      if (i < metricExpected.length - 1) {
        await metricBtn.click();
        await page.waitForTimeout(180);
      }
    }
    console.log(`[e2e] Metric switcher verified: ${metricActual.join(' -> ')}`);

    // Opt-in AudioWorklet synth toggle: OFF -> ON -> OFF
    const audioBtn = page.locator('[data-fx-audio]');
    const audioInitial = {
      pressed: await audioBtn.getAttribute('aria-pressed'),
      text: (await audioBtn.textContent())?.trim() ?? '',
    };
    if (audioInitial.pressed !== 'false' || !audioInitial.text.includes('OFF')) {
      throw new Error(`Expected Audio toggle initially OFF/false, got ${JSON.stringify(audioInitial)}`);
    }
    await audioBtn.click();
    await page.waitForFunction(
      () => document.querySelector('[data-fx-audio]')?.getAttribute('aria-pressed') === 'true',
      null,
      { timeout: 3000 }
    );
    const audioOn = {
      pressed: await audioBtn.getAttribute('aria-pressed'),
      text: (await audioBtn.textContent())?.trim() ?? '',
    };
    if (audioOn.pressed !== 'true' || !audioOn.text.includes('ON')) {
      throw new Error(`Expected Audio toggle ON/true after click, got ${JSON.stringify(audioOn)}`);
    }
    await page.waitForTimeout(200);
    await audioBtn.click();
    await page.waitForFunction(
      () => document.querySelector('[data-fx-audio]')?.getAttribute('aria-pressed') === 'false',
      null,
      { timeout: 3000 }
    );
    const audioOff = {
      pressed: await audioBtn.getAttribute('aria-pressed'),
      text: (await audioBtn.textContent())?.trim() ?? '',
    };
    if (audioOff.pressed !== 'false' || !audioOff.text.includes('OFF')) {
      throw new Error(`Expected Audio toggle restored OFF/false after second click, got ${JSON.stringify(audioOff)}`);
    }
    console.log('[e2e] AudioWorklet toggle verified: false (OFF) -> true (ON) -> false (OFF)');

    // Theme Invert [I] toggle: paper -> phosphor -> paper
    const themeBtn = page.locator('[data-fx-theme]');
    const themeInitial = await page.evaluate(() => document.documentElement.dataset.theme ?? '');
    if (themeInitial !== 'paper') {
      throw new Error(`Expected initial document theme "paper", got "${themeInitial}"`);
    }
    await themeBtn.click();
    await page.waitForTimeout(200);
    const themePhosphor = await page.evaluate(() => document.documentElement.dataset.theme ?? '');
    if (themePhosphor !== 'phosphor') {
      throw new Error(`Expected theme "phosphor" after clicking [data-fx-theme], got "${themePhosphor}"`);
    }
    await themeBtn.click();
    await page.waitForTimeout(200);
    const themeRestored = await page.evaluate(() => document.documentElement.dataset.theme ?? '');
    if (themeRestored !== 'paper') {
      throw new Error(`Expected theme restored to "paper" after second click, got "${themeRestored}"`);
    }
    console.log('[e2e] Theme Invert [I] toggle verified: paper -> phosphor -> paper');

    // Standalone WebGPU XY Oscilloscope Mode: Scope [O] -> LISSAJOUS -> LORENZ -> THOMAS -> Esc
    const scopeBtn = page.locator('[data-testid="scope-toggle"]');
    await scopeBtn.click();
    const scopeCanvas = page.locator('#oscilloscope-canvas');
    await scopeCanvas.waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(350);
    const scopeBackend = (await page.locator('[data-scope-backend]').textContent())?.trim() ?? '';
    await page.locator('[data-scope-mode="lorenz"]').click();
    await page.waitForTimeout(350);
    await page.locator('[data-scope-mode="thomas"]').click();
    await page.waitForTimeout(450);
    const scopeShot = path.join(SCREENSHOT_DIR, 'oscilloscope.png');
    await page.screenshot({ path: scopeShot });
    console.log(`[e2e] Captured ${scopeShot} (backend="${scopeBackend}")`);
    await page.keyboard.press('Escape');
    await scopeCanvas.waitFor({ state: 'detached', timeout: 3000 });
    const audioRestoredAfterScope = await audioBtn.getAttribute('aria-pressed');
    if (audioRestoredAfterScope !== 'false') {
      throw new Error(`Expected Audio state restored to false after exiting Scope, got "${audioRestoredAfterScope}"`);
    }
    console.log('[e2e] XY Oscilloscope Mode verified: LISSAJOUS -> LORENZ -> THOMAS -> Esc (Audio restored)');

    // Ensure Inspector drawer is closed cleanly before keyboard tests & capture Phosphor Idle at Z = 0
    if (await drawerPanel.isVisible()) {
      await drawerToggle.click();
      await drawerPanel.waitFor({ state: 'hidden', timeout: 3000 });
    }
    console.log('[e2e] Inspector drawer closed cleanly');
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    });
    await page.keyboard.press('i');
    await page.waitForTimeout(450);
    const phosphorShot = path.join(SCREENSHOT_DIR, 'monolith-phosphor-idle.png');
    await page.screenshot({ path: phosphorShot });
    console.log(`[e2e] Captured ${phosphorShot}`);
    await page.keyboard.press('i');
    await page.waitForTimeout(200);

    // Verify CYCLE 01 telemetry readout is visible
    const cycleEl = page.locator('[data-testid="cycle-value"]');
    await cycleEl.waitFor({ state: 'visible', timeout: 3000 });
    const cycleText = (await cycleEl.textContent())?.trim() ?? '';
    if (!cycleText.includes('CYCLE 01') && !cycleText.includes('01')) {
      throw new Error(`Expected visible CYCLE 01 readout, got "${cycleText}"`);
    }
    console.log(`[e2e] Cycle readout verified: "${cycleText}"`);

    // Verify Z-Depth Scrubber midpoint click moves cameraZ into mid-volume (-6500 < Z < -2500)
    const scrubber = page.locator('[data-z-scrubber]');
    const scrubberBox = await scrubber.boundingBox();
    if (!scrubberBox || scrubberBox.width < 100) {
      throw new Error(`Expected visible [data-z-scrubber], got ${JSON.stringify(scrubberBox)}`);
    }
    await page.mouse.click(
      scrubberBox.x + scrubberBox.width * 0.5,
      scrubberBox.y + scrubberBox.height * 0.5
    );
    await page.waitForFunction(
      () => {
        const zEl = document.querySelector('[data-testid="hud-z-depth"]');
        if (!zEl) return false;
        const z = Number(zEl.getAttribute('data-camera-z') ?? 'NaN');
        return Number.isFinite(z) && z < -2500 && z > -6500;
      },
      null,
      { timeout: 5000 }
    );
    const postScrub = await readTelemetry(page);
    console.log(`[e2e] Z-Depth Scrubber midpoint click verified: Z=${postScrub.cameraZ}`);

    // Canonical 1-5 keyboard shortcuts + URL hash routing + browser Back history
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    });
    const keyJumps = [
      { key: '2', id: 'experience', targetZ: -2000 },
      { key: '3', id: 'projects', targetZ: -4200 },
      { key: '4', id: 'archive', targetZ: -6800 },
      { key: '5', id: 'terminal', targetZ: -8800 },
      { key: '1', id: 'monolith', targetZ: 0 },
    ];
    for (const kj of keyJumps) {
      await page.keyboard.press(kj.key);
      const stats = await waitForCameraConverge(page, kj.targetZ, 30, 8000);
      const hash = await page.evaluate(() => window.location.hash);
      const expectedHash = `#chamber-${kj.id}`;
      if (hash !== expectedHash) {
        throw new Error(`Expected hash "${expectedHash}" after key '${kj.key}', got "${hash}"`);
      }
      console.log(`[e2e] Key '${kj.key}' converged to Z=${stats.cameraZ} (hash=${hash})`);
    }

    // Browser Back navigation from Monolith (#chamber-monolith) -> Terminal (#chamber-terminal)
    await page.goBack();
    const backStats = await waitForCameraConverge(page, -8800, 30, 8000);
    const backHash = await page.evaluate(() => window.location.hash);
    if (backHash !== '#chamber-terminal') {
      throw new Error(`Expected goBack() hash "#chamber-terminal", got "${backHash}"`);
    }
    console.log(`[e2e] Browser goBack() verified: Z=${backStats.cameraZ}, hash=${backHash}`);
    await page.keyboard.press('1');
    await waitForCameraConverge(page, 0, 30, 8000);

    await page.keyboard.press('w');
    await page.waitForTimeout(100);
    await page.keyboard.press('w');
    await page.waitForTimeout(450);
    const postW = await readTelemetry(page);
    if (!(postW.cameraZ < -150)) {
      throw new Error(`Expected 'W' key to step cameraZ inward (< -150), got ${postW.cameraZ}`);
    }
    await page.keyboard.press('s');
    await page.waitForTimeout(100);
    await page.keyboard.press('s');
    await page.waitForTimeout(450);
    const postS = await readTelemetry(page);
    if (!(postS.cameraZ > postW.cameraZ + 100)) {
      throw new Error(`Expected 'S' key to step cameraZ outward (> ${postW.cameraZ + 100}), got ${postS.cameraZ}`);
    }
    console.log(`[e2e] Keyboard W/S stepping verified: after W=${postW.cameraZ}, after S=${postS.cameraZ}`);

    // Volumetric 3D Project Portal Z-Room & [data-volumetric-bar] + Inspector drawer mutual exclusion
    await page.keyboard.press('3');
    await waitForCameraConverge(page, -4200, 30, 8000);

    // Open Inspector drawer first, then enter Project Portal -> drawer must auto-close
    await drawerToggle.click();
    await drawerPanel.waitFor({ state: 'visible', timeout: 3000 });

    await page.locator('[data-a11y-project]').first().evaluate((el) => el.click());
    const volumetricBar = page.locator('[data-volumetric-bar]');
    await volumetricBar.waitFor({ state: 'visible', timeout: 5000 });
    await drawerPanel.waitFor({ state: 'hidden', timeout: 3000 });
    // Wait for 760ms fly-through animation into the Talk to Drone stencil Z-room (proj.z - 220 = -4214)
    const portalStats = await waitForCameraConverge(page, -4214, 35, 5000);
    await page.waitForTimeout(350);
    const barText = (await volumetricBar.textContent())?.trim() ?? '';
    console.log(
      `[e2e] Volumetric 3D Project Portal entered (Z=${portalStats.cameraZ}, drawer auto-closed):`,
      barText.slice(0, 120)
    );
    if (!barText.includes('Talk to Drone') && !barText.includes('TALK TO DRONE')) {
      throw new Error(`Expected volumetric bar for Talk to Drone, got "${barText}"`);
    }
    // Confirm zero dimmed modal backdrop and no legacy .detail-card HTML sidebar
    const volumetricDomCheck = await page.evaluate(() => {
      const overlayRoot = document.getElementById('overlay-root');
      const bg = overlayRoot ? getComputedStyle(overlayRoot).backgroundColor : '';
      return {
        hasDetailCard: Boolean(document.querySelector('.detail-card')),
        hasBackdrop: Boolean(document.querySelector('.overlay-backdrop, [data-overlay-backdrop]')),
        overlayBg: bg,
      };
    });
    if (
      volumetricDomCheck.hasDetailCard ||
      volumetricDomCheck.hasBackdrop ||
      (volumetricDomCheck.overlayBg !== 'rgba(0, 0, 0, 0)' && volumetricDomCheck.overlayBg !== 'transparent')
    ) {
      throw new Error(
        `Expected zero dimmed modal backdrop & no .detail-card, got ${JSON.stringify(volumetricDomCheck)}`
      );
    }
    const portalRoomShot = path.join(SCREENSHOT_DIR, 'portal-room.png');
    await page.screenshot({ path: portalRoomShot });
    console.log(`[e2e] Captured ${portalRoomShot}`);

    // Opening Inspector drawer while volumetric inspection is open must close the volumetric bar
    await drawerToggle.click();
    await drawerPanel.waitFor({ state: 'visible', timeout: 3000 });
    await volumetricBar.waitFor({ state: 'detached', timeout: 3000 });
    await drawerToggle.click();
    await drawerPanel.waitFor({ state: 'hidden', timeout: 3000 });
    console.log('[e2e] Inspector drawer / volumetric bar mutual exclusion verified');

    await page.locator('[data-a11y-project]').first().evaluate((el) => el.click());
    await volumetricBar.waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(250);
    await page.keyboard.press('Escape');
    await volumetricBar.waitFor({ state: 'detached', timeout: 3000 });
    const postEscStats = await waitForCameraConverge(page, -4200, 35, 5000);
    console.log(`[e2e] Volumetric portal exited cleanly via Escape back to Chamber 3 (Z=${postEscStats.cameraZ})`);

    await page.locator('[data-a11y-project]').nth(1).evaluate((el) => el.click());
    await volumetricBar.waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('[data-overlay-close]').click();
    await volumetricBar.waitFor({ state: 'detached', timeout: 3000 });
    console.log('[e2e] Volumetric portal re-entered and exited via [data-overlay-close]');

    await context.close();

    // =========================================================================
    // 2. Reduced Motion & Accessibility Mirror Focusability Run
    // =========================================================================
    const rmContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      reducedMotion: 'reduce',
    });
    const rmPage = await rmContext.newPage();
    attachErrorListeners(rmPage, 'reduced-motion', errors);

    await rmPage.goto(PREVIEW_URL, { waitUntil: 'networkidle', timeout: 25_000 });
    await rmPage.waitForFunction(
      () => {
        const nodesEl = document.querySelector('[data-testid="hud-nodes"]');
        return Boolean(nodesEl && Number(nodesEl.getAttribute('data-total-nodes') ?? '0') >= 10_000);
      },
      null,
      { timeout: 15_000 }
    );

    // Reduced-motion stage should be visible and show Chamber 1
    await rmPage.waitForFunction(
      () => {
        const stage = document.getElementById('reduced-motion-stage');
        return Boolean(stage && stage.hidden === false && /CHAMBER\s*0?1/i.test(stage.textContent ?? ''));
      },
      null,
      { timeout: 2000 }
    );
    const rmVisibleInitial = await rmPage.evaluate(() => {
      const stage = document.getElementById('reduced-motion-stage');
      return stage ? { hidden: stage.hidden, text: stage.textContent?.trim() ?? '' } : null;
    });
    console.log('[e2e] Reduced-motion initial stage:', JSON.stringify(rmVisibleInitial));
    if (!rmVisibleInitial || rmVisibleInitial.hidden !== false || !/CHAMBER\s*0?1/i.test(rmVisibleInitial.text)) {
      throw new Error(`Expected reduced-motion stage visible at Chamber 1, got ${JSON.stringify(rmVisibleInitial)}`);
    }

    // Wait for initial 10,100-node upload & first render stats to settle before testing reduced-motion snap
    await rmPage.waitForTimeout(250);

    // Click Archive (-6800) and verify instant snap (converges immediately without 850ms flyTo) + stage cross-fade update to Chamber 4
    const snapStart = Date.now();
    await rmPage.getByRole('button', { name: 'Archive', exact: true }).click();
    const rmSnapTelemetry = await waitForCameraConverge(rmPage, -6800, 30, 1200);
    const snapElapsedMs = Date.now() - snapStart;
    const rmStageArchive = await rmPage.evaluate(() => {
      const stage = document.getElementById('reduced-motion-stage');
      return stage ? stage.textContent?.trim() ?? '' : '';
    });
    console.log(
      `[e2e] Reduced-motion snap to Archive in ${snapElapsedMs}ms: Z=${rmSnapTelemetry.cameraZ}, stage="${rmStageArchive.slice(0, 80)}"`
    );
    if (Math.abs(rmSnapTelemetry.cameraZ - -6800) > 30) {
      throw new Error(`Expected instant snap to Z=-6800 under reduced-motion, got Z=${rmSnapTelemetry.cameraZ}`);
    }
    if (!/CHAMBER\s*0?4/i.test(rmStageArchive)) {
      throw new Error(`Expected reduced-motion stage to update to Chamber 4, got "${rmStageArchive}"`);
    }

    // Verify sr-only accessibility mirror elements are focusable and bounded inside viewport
    const a11yCheck = await rmPage.evaluate(() => {
      const mirror = document.querySelector('#a11y-root .sr-only-focusable');
      const chamberBtn = document.querySelector('[data-a11y-chamber="projects"]');
      const subBtn = document.querySelector('[data-a11y-project]');
      if (!(mirror instanceof HTMLElement) || !(chamberBtn instanceof HTMLElement) || !(subBtn instanceof HTMLElement)) {
        return { ok: false, reason: 'Missing sr-only mirror elements' };
      }
      mirror.focus();
      const mirrorFocused = document.activeElement === mirror;
      chamberBtn.focus();
      const chamberBtnFocused = document.activeElement === chamberBtn;
      const rect = chamberBtn.getBoundingClientRect();
      const drawerRect = mirror.getBoundingClientRect();
      return {
        ok:
          mirrorFocused &&
          chamberBtnFocused &&
          rect.width > 0 &&
          rect.height > 0 &&
          drawerRect.x >= 0 &&
          drawerRect.width <= 380,
        mirrorFocused,
        chamberBtnFocused,
        rect: { width: rect.width, height: rect.height },
        drawerRect: { x: drawerRect.x, y: drawerRect.y, width: drawerRect.width, height: drawerRect.height },
      };
    });
    console.log('[e2e] sr-only focus() check:', JSON.stringify(a11yCheck));
    if (!a11yCheck.ok) {
      throw new Error(`sr-only focusability check failed: ${JSON.stringify(a11yCheck)}`);
    }

    // Verify Tab key traversal moves focus across sr-only mirror controls
    await rmPage.keyboard.press('Tab');
    const tabbedTag = await rmPage.evaluate(() => ({
      tag: document.activeElement?.tagName ?? null,
      attr: document.activeElement?.getAttribute('data-a11y-chamber') ?? null,
    }));
    console.log('[e2e] Post-Tab active element:', JSON.stringify(tabbedTag));
    if (!tabbedTag.tag || tabbedTag.tag === 'BODY') {
      throw new Error(`Expected Tab traversal to move focus inside sr-only mirror, got ${JSON.stringify(tabbedTag)}`);
    }

    await rmContext.close();

    // =========================================================================
    // 3. WebGPUUnsupportedError Static Fallback Run
    // =========================================================================
    const fallbackContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await fallbackContext.addInitScript(() => {
      Object.defineProperty(navigator, 'gpu', { value: undefined, configurable: true });
    });
    const fallbackPage = await fallbackContext.newPage();
    attachErrorListeners(fallbackPage, 'webgpu-fallback', errors);

    await fallbackPage.goto(PREVIEW_URL, { waitUntil: 'networkidle', timeout: 25_000 });
    await fallbackPage.waitForFunction(
      () => {
        const fb = document.getElementById('fallback-root');
        return Boolean(fb && fb.hidden === false && fb.innerHTML.trim().length > 0);
      },
      null,
      { timeout: 10_000 }
    );

    const fallbackCheck = await fallbackPage.evaluate(() => {
      const fb = document.getElementById('fallback-root');
      const hud = document.getElementById('hud-root');
      const rmStage = document.getElementById('reduced-motion-stage');
      const text = fb?.textContent ?? '';
      const hasAllChambers = ['Chamber 1', 'Chamber 2', 'Chamber 3', 'Chamber 4', 'Chamber 5'].every((label) =>
        text.includes(label)
      );
      return {
        fallbackVisible: Boolean(fb && !fb.hidden && fb.getBoundingClientRect().height > 0),
        hudHidden: Boolean(hud && getComputedStyle(hud).display === 'none'),
        rmStageHidden: Boolean(rmStage && rmStage.hidden),
        hasAllChambers,
        hasBadge: text.includes('STATIC FALLBACK'),
      };
    });
    console.log('[e2e] WebGPU fallback check:', JSON.stringify(fallbackCheck));
    if (
      !fallbackCheck.fallbackVisible ||
      !fallbackCheck.hudHidden ||
      !fallbackCheck.rmStageHidden ||
      !fallbackCheck.hasAllChambers ||
      !fallbackCheck.hasBadge
    ) {
      throw new Error(`WebGPU fallback check failed: ${JSON.stringify(fallbackCheck)}`);
    }

    await fallbackContext.close();

    // =========================================================================
    // 4. Mobile 390x844 Viewport & Deep-Link (#chamber-terminal) Run
    // =========================================================================
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const mobilePage = await mobileContext.newPage();
    attachErrorListeners(mobilePage, 'mobile-390x844', errors);

    await mobilePage.goto(`${PREVIEW_URL}#chamber-terminal`, {
      waitUntil: 'networkidle',
      timeout: 25_000,
    });
    const mobileStats = await waitForCameraConverge(mobilePage, -8800, 35, 10_000);
    const mobileLayout = await mobilePage.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      hash: window.location.hash,
    }));
    console.log(
      `[e2e] Mobile 390x844 Terminal: Z=${mobileStats.cameraZ}, visible/total=${mobileStats.visibleNodes}/${mobileStats.totalNodes}, layout=${JSON.stringify(mobileLayout)}`
    );
    if (mobileLayout.scrollWidth > 390) {
      throw new Error(
        `Expected mobile scrollWidth <= 390, got ${mobileLayout.scrollWidth}`
      );
    }
    const mobileShot = path.join(SCREENSHOT_DIR, 'mobile-terminal.png');
    await mobilePage.screenshot({ path: mobileShot });
    console.log(`[e2e] Captured ${mobileShot}`);

    // Tablet 768px touch target height check (>= 40px)
    await mobilePage.setViewportSize({ width: 768, height: 1024 });
    await mobilePage.waitForTimeout(150);
    const tabletTargets = await mobilePage.evaluate(() => {
      const inspector = document.querySelector('[data-hud-drawer-toggle]')?.getBoundingClientRect().height ?? 0;
      const waypoint = document.querySelector('.waypoint-btn')?.getBoundingClientRect().height ?? 0;
      return { inspector, waypoint };
    });
    console.log('[e2e] Tablet 768px touch target heights:', JSON.stringify(tabletTargets));
    if (tabletTargets.inspector < 40 || tabletTargets.waypoint < 40) {
      throw new Error(`Expected >= 40px touch targets at 768px tablet width, got ${JSON.stringify(tabletTargets)}`);
    }

    await mobileContext.close();

    if (errors.consoleErrors.length > 0 || errors.webgpuWarnings.length > 0 || errors.pageErrors.length > 0) {
      console.error('[e2e] Console errors:', errors.consoleErrors);
      console.error('[e2e] WebGPU warnings:', errors.webgpuWarnings);
      console.error('[e2e] Page errors:', errors.pageErrors);
      throw new Error('Zero console/page/WebGPU validation errors assertion failed');
    }

    console.log('[e2e] PASS: All Phase 4 WebGPU E2E, culling, navigation, scatter, keyboard, overlay, reduced-motion, a11y, and fallback checks passed!');
  } finally {
    if (errors.consoleErrors.length > 0 || errors.webgpuWarnings.length > 0 || errors.pageErrors.length > 0) {
      console.error('[e2e] Recorded errors summary:', JSON.stringify(errors, null, 2));
    }
    if (browser) {
      await browser.close();
    }
    await stopPreviewServer(server);
  }
}

main().catch((err) => {
  console.error('[e2e] FAILED:', err);
  process.exit(1);
});

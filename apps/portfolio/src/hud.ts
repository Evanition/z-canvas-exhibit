import type { CanvasStats, MetricMode, ThemeMode } from '@z-canvas/sdk';
import { WAYPOINTS, type ChamberId } from './content.js';

export interface HoverTelemetry {
  nodeId: number;
  kicker: string;
  title: string;
  meta: string;
}

export interface HudCallbacks {
  onSelectWaypoint: (z: number, id: ChamberId) => void;
  onScrubZ?: (z: number) => void;
  onDrawerToggle?: (open: boolean) => void;
  onToggleScatter: (enabled: boolean) => void;
  onToggleVortex: (enabled: boolean) => void;
  onTriggerPulse: () => void;
  onCycleMetric: () => void;
  onToggleAudio: () => void;
  onToggleTheme: () => void;
  onToggleScope?: () => void;
}

export interface HudOptions {
  initialVortexEnabled?: boolean;
  initialMetricMode?: MetricMode;
  initialAudioEnabled?: boolean;
  initialThemeMode?: ThemeMode;
}

export interface HudController {
  updateStats: (stats: CanvasStats) => void;
  setHoverTelemetry: (info: HoverTelemetry | null) => void;
  setHoverInfo: (info: HoverTelemetry | null) => void;
  setActiveChamberByZ: (z: number) => void;
  getScatterEnabled: () => boolean;
  setVortexEnabled: (enabled: boolean) => void;
  setMetricMode: (mode: MetricMode) => void;
  setAudioEnabled: (enabled: boolean) => void;
  setThemeMode: (mode: ThemeMode) => void;
  setScopeEnabled: (enabled: boolean) => void;
  setCycleCount: (cycle: number) => void;
  setDrawerOpen: (open: boolean) => void;
  toggleDrawer: () => boolean;
  flashPulseIndicator: () => void;
}

function formatMetricLabel(mode: MetricMode): string {
  switch (mode) {
    case 'hyperbolic':
      return 'Metric: H3';
    case 'nil':
      return 'Metric: Nil';
    default:
      return 'Metric: Euclidean';
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function createHud(
  container: HTMLElement,
  callbacks: HudCallbacks,
  options: HudOptions = {}
): HudController {
  let scatterEnabled = true;
  let vortexEnabled = options.initialVortexEnabled ?? true;
  let metricMode: MetricMode = options.initialMetricMode ?? 'euclidean';
  let audioEnabled = options.initialAudioEnabled ?? false;
  let themeMode: ThemeMode = options.initialThemeMode ?? 'paper';
  let drawerOpen = false;
  let pulseFlashTimer: number | null = null;

  const isTouchCoarse =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const standbyHoverTitle = isTouchCoarse
    ? 'Tap a Role, Project, or Archive Node'
    : 'Hover a Role, Project, or Archive Node';

  const Z_SCRUB_MAX_DEPTH = 8950;
  const FRUSTUM_SPAN = 2050;
  const zToPct = (z: number): number =>
    Math.max(0, Math.min(100, (-z / Z_SCRUB_MAX_DEPTH) * 100));

  const waypointButtonsHtml = WAYPOINTS.map(
    (wp, idx) =>
      `<button type="button" class="waypoint-btn${idx === 0 ? ' is-active' : ''}" data-waypoint="${wp.id}" data-waypoint-z="${wp.z}" title="${escapeHtml(wp.title)} (Key ${wp.chamberNumber})">${wp.label}</button>`
  ).join('');

  const scrubberTicksHtml = WAYPOINTS.map(
    (wp) =>
      `<span class="scrubber-tick" style="left: ${zToPct(wp.z).toFixed(2)}%" title="${escapeHtml(wp.label)} (Z: ${wp.z})"></span>`
  ).join('');

  const blueprintLeftPct = zToPct(-4000);
  const blueprintWidthPct = zToPct(-4800) - blueprintLeftPct;
  const archiveLeftPct = zToPct(-6000);
  const archiveWidthPct = zToPct(-7800) - archiveLeftPct;

  container.innerHTML = `
    <div class="hud-top">
      <div class="hud-identity-bar" role="status" aria-label="Portfolio Identity and Depth">
        <span class="hud-brand-title">Dewayne Barnes // Z-Canvas</span>
        <span class="hud-divider" aria-hidden="true"></span>
        <span class="telemetry-value telemetry-value--accent" data-testid="hud-z-depth" data-hud-z data-camera-z="0.00">Z: 0.0</span>
        <span class="hud-divider" aria-hidden="true"></span>
        <span class="telemetry-value telemetry-value--cobalt" data-testid="cycle-value" data-hud-cycle>CYCLE 01</span>
      </div>

      <div class="hud-inspector-wrap">
        <button
          type="button"
          class="hud-inspector-toggle"
          data-hud-drawer-toggle
          data-testid="inspector-toggle"
          aria-expanded="false"
          aria-controls="hud-inspector-drawer"
          title="Open Inspector & FX Controls (H or /)"
        >Inspector</button>

        <aside
          id="hud-inspector-drawer"
          class="hud-drawer"
          data-hud-drawer
          aria-label="Spatial Engine Inspector and Controls"
          hidden
        >
          <div class="hud-drawer-stats">
            <div class="telemetry-cell">
              <span class="telemetry-label">Frame Rate</span>
              <span class="telemetry-value" data-testid="hud-fps" data-hud-fps>-- FPS</span>
            </div>
            <div class="telemetry-cell">
              <span class="telemetry-label">Visible / Total Nodes</span>
              <span
                class="telemetry-value"
                data-testid="hud-nodes"
                data-hud-nodes
                data-visible-nodes="0"
                data-total-nodes="0"
              >0 / 0</span>
            </div>
          </div>

          <div class="hud-drawer-controls">
            <button
              type="button"
              class="hud-toggle-btn"
              data-testid="scatter-toggle"
              aria-pressed="true"
            >Anamorphic Scatter: ON</button>
            <button
              type="button"
              class="hud-toggle-btn"
              data-testid="vortex-toggle"
              data-fx-vortex
              aria-pressed="${String(vortexEnabled)}"
            >Vortex: ${vortexEnabled ? 'ON' : 'OFF'}</button>
            <button
              type="button"
              class="hud-toggle-btn"
              data-testid="metric-toggle"
              data-fx-metric
              aria-pressed="${String(metricMode !== 'euclidean')}"
              title="Cycle Thurston Geometry Metric (M): Euclidean -> H3 -> Nil"
            >${formatMetricLabel(metricMode)}</button>
            <button
              type="button"
              class="hud-toggle-btn"
              data-testid="audio-toggle"
              data-fx-audio
              aria-pressed="${String(audioEnabled)}"
              title="Toggle Procedural AudioWorklet Synth (A)"
            >Audio: ${audioEnabled ? 'ON' : 'OFF'}</button>
            <button
              type="button"
              class="hud-toggle-btn"
              data-testid="theme-toggle"
              data-fx-theme
              aria-pressed="${String(themeMode === 'phosphor')}"
              title="Invert Paper / HDR Phosphor Theme (I)"
            >Invert [I]</button>
            <button
              type="button"
              class="hud-toggle-btn hud-action-btn"
              data-testid="sonar-ping"
              data-fx-pulse
              title="Emit Z-Space LiDAR Sonar Pulse (Space)"
            >Sonar Ping</button>
            <button
              type="button"
              class="hud-toggle-btn hud-action-btn"
              data-testid="scope-toggle"
              data-fx-scope
              aria-pressed="false"
              title="Toggle Standalone XY Vector Oscilloscope (O)"
            >Scope [O]</button>
          </div>

          <div class="hud-hover-card" data-testid="hud-hover-telemetry" data-hud-hover>
            <div class="hud-hover-header">
              <span data-hover-kicker>NODE TELEMETRY // STANDBY</span>
              <span data-hover-id>--</span>
            </div>
            <div class="hud-hover-title" data-hover-title>${standbyHoverTitle}</div>
            <div class="hud-hover-meta" data-hover-meta>10,080+ indexed nodes · Dewayne Barnes (UPenn CS '25)</div>
          </div>

          <div class="hud-drawer-hints" aria-hidden="true">
            Scroll / W·S: Z · 1–5: Chambers · H or /: Inspector · O: Scope · I: Invert · M: Metric · A: Audio · Space: Ping
          </div>
        </aside>
      </div>
    </div>

    <div class="hud-bottom">
      <div class="hud-bottom-dock">
        <div
          class="hud-z-scrubber"
          data-z-scrubber
          role="slider"
          tabindex="0"
          aria-label="Z-Depth Scrubber"
          aria-valuemin="-8950"
          aria-valuemax="0"
          aria-valuenow="0"
          title="Click or drag to scrub Z depth (0 to -8950)"
        >
          <span
            class="scrubber-span scrubber-span--blueprint"
            style="left: ${blueprintLeftPct.toFixed(2)}%; width: ${blueprintWidthPct.toFixed(2)}%;"
            title="Projects Span (Z: -4000 to -4800)"
          ></span>
          <span
            class="scrubber-span scrubber-span--archive"
            style="left: ${archiveLeftPct.toFixed(2)}%; width: ${archiveWidthPct.toFixed(2)}%;"
            title="Archive Tunnel Span (Z: -6000 to -7800)"
          ></span>
          ${scrubberTicksHtml}
          <span
            class="scrubber-frustum"
            data-scrubber-frustum
            style="left: 0%; width: ${((FRUSTUM_SPAN / Z_SCRUB_MAX_DEPTH) * 100).toFixed(2)}%;"
          ></span>
          <span class="scrubber-needle" data-scrubber-needle style="left: 0%;"></span>
        </div>

        <nav class="hud-waypoints" aria-label="Chamber Waypoints">
          ${waypointButtonsHtml}
        </nav>
      </div>
    </div>
  `;

  const zEl = container.querySelector<HTMLElement>('[data-hud-z]')!;
  const fpsEl = container.querySelector<HTMLElement>('[data-hud-fps]')!;
  const nodesEl = container.querySelector<HTMLElement>('[data-hud-nodes]')!;
  const cycleEl = container.querySelector<HTMLElement>('[data-hud-cycle]')!;
  const drawerToggleBtn = container.querySelector<HTMLButtonElement>('[data-hud-drawer-toggle]')!;
  const drawerEl = container.querySelector<HTMLElement>('[data-hud-drawer]')!;
  const scrubberEl = container.querySelector<HTMLElement>('[data-z-scrubber]')!;
  const scrubberFrustumEl = container.querySelector<HTMLElement>('[data-scrubber-frustum]')!;
  const scrubberNeedleEl = container.querySelector<HTMLElement>('[data-scrubber-needle]')!;
  const scatterBtn = container.querySelector<HTMLButtonElement>('[data-testid="scatter-toggle"]')!;
  const vortexBtn = container.querySelector<HTMLButtonElement>('[data-fx-vortex]')!;
  const metricBtn = container.querySelector<HTMLButtonElement>('[data-fx-metric]')!;
  const audioBtn = container.querySelector<HTMLButtonElement>('[data-fx-audio]')!;
  const themeBtn = container.querySelector<HTMLButtonElement>('[data-fx-theme]')!;
  const pulseBtn = container.querySelector<HTMLButtonElement>('[data-fx-pulse]')!;
  const scopeBtn = container.querySelector<HTMLButtonElement>('[data-fx-scope]')!;
  const hoverKickerEl = container.querySelector<HTMLElement>('[data-hover-kicker]')!;
  const hoverIdEl = container.querySelector<HTMLElement>('[data-hover-id]')!;
  const hoverTitleEl = container.querySelector<HTMLElement>('[data-hover-title]')!;
  const hoverMetaEl = container.querySelector<HTMLElement>('[data-hover-meta]')!;
  const waypointBtns = Array.from(
    container.querySelectorAll<HTMLButtonElement>('[data-waypoint]')
  );

  const setDrawerOpen = (open: boolean, notify = false): void => {
    const changed = drawerOpen !== open;
    drawerOpen = open;
    drawerEl.hidden = !open;
    drawerToggleBtn.setAttribute('aria-expanded', String(open));
    drawerToggleBtn.classList.toggle('is-active', open);
    if (notify && changed) {
      callbacks.onDrawerToggle?.(open);
    }
  };

  const toggleDrawer = (): boolean => {
    setDrawerOpen(!drawerOpen, true);
    return drawerOpen;
  };

  drawerToggleBtn.addEventListener('click', () => {
    toggleDrawer();
  });

  for (const btn of waypointBtns) {
    btn.addEventListener('click', () => {
      const z = Number(btn.dataset.waypointZ ?? 0);
      const id = (btn.dataset.waypoint ?? 'monolith') as ChamberId;
      callbacks.onSelectWaypoint(z, id);
    });
  }

  let latestScrubZ = 0;
  let scrubberDragging = false;
  const scrubFromClientX = (clientX: number): void => {
    const rect = scrubberEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const targetZ = -ratio * Z_SCRUB_MAX_DEPTH;
    latestScrubZ = targetZ;
    callbacks.onScrubZ?.(targetZ);
  };

  scrubberEl.addEventListener('pointerdown', (event: PointerEvent) => {
    event.preventDefault();
    scrubberDragging = true;
    try {
      scrubberEl.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic pointer capture failure in tests
    }
    scrubFromClientX(event.clientX);
  });

  scrubberEl.addEventListener('pointermove', (event: PointerEvent) => {
    if (!scrubberDragging) return;
    scrubFromClientX(event.clientX);
  });

  const endScrub = (event: PointerEvent): void => {
    if (!scrubberDragging) return;
    scrubberDragging = false;
    try {
      scrubberEl.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore release failures
    }
  };
  scrubberEl.addEventListener('pointerup', endScrub);
  scrubberEl.addEventListener('pointercancel', endScrub);

  scrubberEl.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      const nextZ = Math.max(-Z_SCRUB_MAX_DEPTH, latestScrubZ - 450);
      latestScrubZ = nextZ;
      callbacks.onScrubZ?.(nextZ);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      const nextZ = Math.min(0, latestScrubZ + 450);
      latestScrubZ = nextZ;
      callbacks.onScrubZ?.(nextZ);
    }
  });

  const syncVortexButton = (enabled: boolean): void => {
    vortexEnabled = enabled;
    vortexBtn.setAttribute('aria-pressed', String(enabled));
    vortexBtn.textContent = `Vortex: ${enabled ? 'ON' : 'OFF'}`;
  };

  const syncMetricButton = (mode: MetricMode): void => {
    metricMode = mode;
    metricBtn.setAttribute('aria-pressed', String(mode !== 'euclidean'));
    metricBtn.textContent = formatMetricLabel(mode);
  };

  const syncAudioButton = (enabled: boolean): void => {
    audioEnabled = enabled;
    audioBtn.setAttribute('aria-pressed', String(enabled));
    audioBtn.textContent = `Audio: ${enabled ? 'ON' : 'OFF'}`;
  };

  const syncThemeButton = (mode: ThemeMode): void => {
    themeMode = mode;
    themeBtn.setAttribute('aria-pressed', String(mode === 'phosphor'));
  };

  const syncScopeButton = (enabled: boolean): void => {
    scopeBtn.setAttribute('aria-pressed', String(enabled));
  };

  const flashPulseIndicator = (): void => {
    pulseBtn.classList.add('is-pulsing');
    if (pulseFlashTimer !== null) window.clearTimeout(pulseFlashTimer);
    pulseFlashTimer = window.setTimeout(() => {
      pulseBtn.classList.remove('is-pulsing');
    }, 360);
  };

  scatterBtn.addEventListener('click', () => {
    scatterEnabled = !scatterEnabled;
    scatterBtn.setAttribute('aria-pressed', String(scatterEnabled));
    scatterBtn.textContent = `Anamorphic Scatter: ${scatterEnabled ? 'ON' : 'OFF'}`;
    callbacks.onToggleScatter(scatterEnabled);
  });

  vortexBtn.addEventListener('click', () => {
    syncVortexButton(!vortexEnabled);
    callbacks.onToggleVortex(vortexEnabled);
  });

  metricBtn.addEventListener('click', () => {
    callbacks.onCycleMetric();
  });

  audioBtn.addEventListener('click', () => {
    callbacks.onToggleAudio();
  });

  themeBtn.addEventListener('click', () => {
    callbacks.onToggleTheme();
  });

  pulseBtn.addEventListener('click', () => {
    flashPulseIndicator();
    callbacks.onTriggerPulse();
  });

  scopeBtn.addEventListener('click', () => {
    callbacks.onToggleScope?.();
  });

  const setActiveChamberByZ = (z: number): void => {
    let closest = WAYPOINTS[0]!;
    let minDist = Math.abs(z - closest.z);
    for (const wp of WAYPOINTS) {
      const d = Math.abs(z - wp.z);
      if (d < minDist) {
        minDist = d;
        closest = wp;
      }
    }
    for (const btn of waypointBtns) {
      const isActive = btn.dataset.waypoint === closest.id;
      btn.classList.toggle('is-active', isActive);
      if (isActive) {
        btn.setAttribute('aria-current', 'location');
      } else {
        btn.removeAttribute('aria-current');
      }
    }
  };

  const setHoverTelemetry = (info: HoverTelemetry | null): void => {
    if (!info) {
      hoverKickerEl.textContent = 'NODE TELEMETRY // STANDBY';
      hoverIdEl.textContent = '--';
      hoverTitleEl.textContent = standbyHoverTitle;
      hoverMetaEl.textContent = "10,080+ indexed nodes · Dewayne Barnes (UPenn CS '25)";
      return;
    }
    hoverKickerEl.textContent = info.kicker;
    hoverIdEl.textContent = `#${info.nodeId}`;
    hoverTitleEl.textContent = info.title;
    hoverMetaEl.textContent = info.meta;
  };

  return {
    updateStats(stats: CanvasStats): void {
      latestScrubZ = stats.cameraZ;
      zEl.textContent = `Z: ${stats.cameraZ.toFixed(1)}`;
      zEl.dataset.cameraZ = stats.cameraZ.toFixed(2);
      fpsEl.textContent = `${Math.round(stats.fps)} FPS`;
      nodesEl.textContent = `${stats.visibleNodes.toLocaleString()} / ${stats.nodeCount.toLocaleString()}`;
      nodesEl.dataset.visibleNodes = String(stats.visibleNodes);
      nodesEl.dataset.totalNodes = String(stats.nodeCount);

      const startPct = zToPct(stats.cameraZ);
      const endPct = zToPct(stats.cameraZ - FRUSTUM_SPAN);
      scrubberNeedleEl.style.left = `${startPct.toFixed(2)}%`;
      scrubberFrustumEl.style.left = `${startPct.toFixed(2)}%`;
      scrubberFrustumEl.style.width = `${Math.max(1.5, endPct - startPct).toFixed(2)}%`;
      scrubberEl.setAttribute('aria-valuenow', String(Math.round(stats.cameraZ)));

      setActiveChamberByZ(stats.cameraZ);
    },
    setHoverTelemetry,
    setHoverInfo: setHoverTelemetry,
    setActiveChamberByZ,
    getScatterEnabled: () => scatterEnabled,
    setVortexEnabled: syncVortexButton,
    setMetricMode: syncMetricButton,
    setAudioEnabled: syncAudioButton,
    setThemeMode: syncThemeButton,
    setScopeEnabled: syncScopeButton,
    setCycleCount(cycle: number): void {
      const padded = String(Math.max(1, Math.floor(cycle))).padStart(2, '0');
      cycleEl.textContent = `CYCLE ${padded}`;
    },
    setDrawerOpen,
    toggleDrawer,
    flashPulseIndicator,
  };
}

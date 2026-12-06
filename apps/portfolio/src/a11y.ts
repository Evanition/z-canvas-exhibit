import {
  ARCHITECTURE_LAYERS,
  ARCHIVE_COUNT,
  ARCHIVE_HIGHLIGHTS,
  CATOPTRIC_BENCHES,
  CATOPTRIC_SPHERICAL_SUMMARY,
  HYPERSPACE_24CELL_SUMMARY,
  HYPERSPACE_BENCHES,
  MILESTONES,
  MONOLITH_COPY,
  NON_EUC_BENCHES,
  NON_EUC_PAPERS_SUMMARY,
  TERMINAL_ACTIONS,
  WAYPOINTS,
  type CatoptricBenchSpec,
  type ChamberId,
  type HyperspaceBenchSpec,
  type NonEucBenchSpec,
  type SubsystemNodeSpec,
  type TerminalActionSpec,
} from './content.js';

export interface A11yMirrorCallbacks {
  onJumpToChamber: (z: number, id: ChamberId) => void;
  onInspectCatoptric: (spec: CatoptricBenchSpec) => void;
  onInspectHyperspace: (spec: HyperspaceBenchSpec) => void;
  onInspectNonEuc: (spec: NonEucBenchSpec) => void;
  onInspectSubsystem: (spec: SubsystemNodeSpec) => void;
  onInspectArchiveIndex: (index: number) => void;
  onTriggerTerminalAction: (spec: TerminalActionSpec) => void;
}

function getWaypoint(id: ChamberId) {
  return WAYPOINTS.find((w) => w.id === id) ?? WAYPOINTS[0]!;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function mountA11yMirror(
  container: HTMLElement,
  callbacks: A11yMirrorCallbacks
): void {
  const navItems = WAYPOINTS.map(
    (wp) =>
      `<li><button type="button" data-a11y-chamber="${wp.id}" data-a11y-z="${wp.z}">${wp.chamberNumber}. ${escapeHtml(wp.label)} (Z = ${wp.z})</button></li>`
  ).join('');

  const milestonesHtml = MILESTONES.map(
    (m) => `
      <article>
        <h4>${escapeHtml(m.year)} — ${escapeHtml(m.role)} (Z = ${m.z})</h4>
        <p><strong>${escapeHtml(m.highlight)}:</strong> ${escapeHtml(m.details)}</p>
      </article>
    `
  ).join('');

  const layersHtml = ARCHITECTURE_LAYERS.map((layer) => {
    const subs = layer.subsystems
      .map(
        (sub) => `
        <li>
          <button type="button" data-a11y-subsystem="${sub.id}">
            Inspect ${escapeHtml(sub.title)} (Z = ${sub.z})
          </button>
          <p>${escapeHtml(sub.summary)}</p>
        </li>`
      )
      .join('');
    return `
      <section aria-label="${escapeHtml(layer.name)}">
        <h4>${escapeHtml(layer.name)} (Z = ${layer.z})</h4>
        <p>${escapeHtml(layer.description)}</p>
        <ul>${subs}</ul>
      </section>
    `;
  }).join('');

  const archiveHtml = ARCHIVE_HIGHLIGHTS.map(
    (entry) => `
      <li>
        <button type="button" data-a11y-archive-index="${entry.index}">
          ${escapeHtml(entry.code)} — ${escapeHtml(entry.title)} (Z = ${entry.z})
        </button>
      </li>
    `
  ).join('');

  const terminalHtml = TERMINAL_ACTIONS.map((action) => {
    if (action.href) {
      return `<li><a href="${escapeHtml(action.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(action.label)} — ${escapeHtml(action.sublabel)}</a></li>`;
    }
    return `<li><button type="button" data-a11y-terminal="${action.id}">${escapeHtml(action.label)} — ${escapeHtml(action.sublabel)}</button></li>`;
  }).join('');

  const opticsHtml = CATOPTRIC_BENCHES.map(
    (bench) => `
      <article>
        <h4>${escapeHtml(bench.title)} (Z = ${bench.z})</h4>
        <p>${escapeHtml(bench.summary)}</p>
        <p><em>${escapeHtml(bench.citations)}</em></p>
        <pre><code>${escapeHtml(bench.codeSnippet)}</code></pre>
        <button type="button" data-a11y-optics="${bench.id}">Inspect ${escapeHtml(bench.label)}</button>
      </article>
    `
  ).join('');

  const hyperspaceHtml = HYPERSPACE_BENCHES.map(
    (bench) => `
      <article>
        <h4>${escapeHtml(bench.title)} (Z = ${bench.z})</h4>
        <p>${escapeHtml(bench.summary)}</p>
        <pre><code>${escapeHtml(bench.codeSnippet)}</code></pre>
        <button type="button" data-a11y-hyperspace="${bench.id}">Inspect ${escapeHtml(bench.label)}</button>
      </article>
    `
  ).join('');

  const nonEucHtml = NON_EUC_BENCHES.map(
    (bench) => `
      <article>
        <h4>${escapeHtml(bench.title)} (Z = ${bench.z})</h4>
        <p>${escapeHtml(bench.summary)}</p>
        <p><em>${escapeHtml(bench.citations)}</em></p>
        <pre><code>${escapeHtml(bench.codeSnippet)}</code></pre>
        <button type="button" data-a11y-noneuc="${bench.id}">Inspect ${escapeHtml(bench.label)}</button>
      </article>
    `
  ).join('');

  const wpMonolith = getWaypoint('monolith');
  const wpOptics = getWaypoint('optics');
  const wpStrata = getWaypoint('strata');
  const wpHyperspace = getWaypoint('hyperspace');
  const wpBlueprint = getWaypoint('blueprint');
  const wpNonEuc = getWaypoint('noneuc');
  const wpArchive = getWaypoint('archive');
  const wpTerminal = getWaypoint('terminal');

  container.innerHTML = `
    <div class="sr-only sr-only-focusable" tabindex="0" role="region" aria-label="Accessible Semantic Portfolio Mirror">
      <h1>The Depth-First Exhibit — Accessible Navigation</h1>
      <p>${escapeHtml(MONOLITH_COPY.narrative)}</p>

      <nav aria-label="Jump to Spatial Chamber">
        <ul class="a11y-nav-list">${navItems}</ul>
      </nav>

      <section id="a11y-chamber-monolith">
        <h2>${escapeHtml(wpMonolith.title)}</h2>
        <p>${escapeHtml(MONOLITH_COPY.eyebrow)} — ${escapeHtml(MONOLITH_COPY.titleLine1)} ${escapeHtml(MONOLITH_COPY.titleLine2)}. ${escapeHtml(MONOLITH_COPY.tagline)}.</p>
      </section>

      <section id="a11y-chamber-optics">
        <h2>${escapeHtml(wpOptics.title)}</h2>
        <p>${escapeHtml(CATOPTRIC_SPHERICAL_SUMMARY.summary)}</p>
        ${opticsHtml}
      </section>

      <section id="a11y-chamber-strata">
        <h2>${escapeHtml(wpStrata.title)}</h2>
        ${milestonesHtml}
      </section>

      <section id="a11y-chamber-hyperspace">
        <h2>${escapeHtml(wpHyperspace.title)}</h2>
        <p>${escapeHtml(HYPERSPACE_24CELL_SUMMARY.summary)}</p>
        ${hyperspaceHtml}
      </section>

      <section id="a11y-chamber-blueprint">
        <h2>${escapeHtml(wpBlueprint.title)}</h2>
        ${layersHtml}
      </section>

      <section id="a11y-chamber-noneuc">
        <h2>${escapeHtml(wpNonEuc.title)}</h2>
        <p>${escapeHtml(NON_EUC_PAPERS_SUMMARY.hatSummary)}</p>
        <p>${escapeHtml(NON_EUC_PAPERS_SUMMARY.thurstonSummary)}</p>
        ${nonEucHtml}
      </section>

      <section id="a11y-chamber-archive">
        <h2>${escapeHtml(wpArchive.title)}</h2>
        <p>${ARCHIVE_COUNT.toLocaleString()} interactive Fibonacci helix archive entries spanning Z = -6000 to Z = -7800. Representative nodes:</p>
        <ul>${archiveHtml}</ul>
      </section>

      <section id="a11y-chamber-terminal">
        <h2>${escapeHtml(wpTerminal.title)}</h2>
        <ul>${terminalHtml}</ul>
      </section>
    </div>
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-a11y-optics]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const bench = CATOPTRIC_BENCHES.find((b) => b.id === btn.dataset.a11yOptics);
      if (bench) callbacks.onInspectCatoptric(bench);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-a11y-hyperspace]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const bench = HYPERSPACE_BENCHES.find((b) => b.id === btn.dataset.a11yHyperspace);
      if (bench) callbacks.onInspectHyperspace(bench);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-a11y-noneuc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const bench = NON_EUC_BENCHES.find((b) => b.id === btn.dataset.a11yNoneuc);
      if (bench) callbacks.onInspectNonEuc(bench);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-a11y-chamber]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.a11yChamber as ChamberId;
      const z = Number(btn.dataset.a11yZ ?? 0);
      callbacks.onJumpToChamber(z, id);
    });
  });

  const subsystemMap = new Map<string, SubsystemNodeSpec>();
  for (const layer of ARCHITECTURE_LAYERS) {
    for (const sub of layer.subsystems) {
      subsystemMap.set(sub.id, sub);
    }
  }

  container.querySelectorAll<HTMLButtonElement>('[data-a11y-subsystem]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const spec = subsystemMap.get(btn.dataset.a11ySubsystem ?? '');
      if (spec) callbacks.onInspectSubsystem(spec);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-a11y-archive-index]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.a11yArchiveIndex ?? 0);
      callbacks.onInspectArchiveIndex(idx);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-a11y-terminal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const spec = TERMINAL_ACTIONS.find((a) => a.id === btn.dataset.a11yTerminal);
      if (spec) callbacks.onTriggerTerminalAction(spec);
    });
  });
}

export interface ReducedMotionStageController {
  setEnabled: (enabled: boolean, currentZ?: number) => void;
  showChamber: (z: number) => void;
}

export function createReducedMotionStage(
  container: HTMLElement
): ReducedMotionStageController {
  let enabled = false;
  let activeId: ChamberId | null = null;
  let fadeTimer: number | null = null;

  const renderChamber = (z: number): void => {
    let closest = WAYPOINTS[0]!;
    let bestDist = Math.abs(z - closest.z);
    for (const wp of WAYPOINTS) {
      const d = Math.abs(z - wp.z);
      if (d < bestDist) {
        bestDist = d;
        closest = wp;
      }
    }
    const isInitialRender = container.innerHTML === '';
    if (closest.id === activeId && (!isInitialRender || fadeTimer !== null)) return;
    activeId = closest.id;

    const writeContent = (): void => {
      container.innerHTML = `
        <div class="rm-kicker">REDUCED MOTION SNAP // CHAMBER ${closest.chamberNumber} · Z: ${closest.z}</div>
        <h2 class="rm-title">${escapeHtml(closest.title)}</h2>
        <p class="rm-summary">${escapeHtml(closest.summary)}</p>
      `;
      container.classList.remove('is-fading');
    };

    if (fadeTimer !== null) {
      window.clearTimeout(fadeTimer);
      fadeTimer = null;
    }

    if (isInitialRender) {
      writeContent();
      return;
    }

    container.classList.add('is-fading');
    fadeTimer = window.setTimeout(() => {
      fadeTimer = null;
      writeContent();
    }, 60);
  };

  return {
    setEnabled(next: boolean, currentZ = 0): void {
      enabled = next;
      container.hidden = !enabled;
      if (enabled) {
        renderChamber(currentZ);
      }
    },
    showChamber(z: number): void {
      if (!enabled) return;
      renderChamber(z);
    },
  };
}

export function renderWebGPUFallback(
  container: HTMLElement,
  reason: string
): void {
  const milestonesHtml = MILESTONES.map(
    (m) => `
      <div class="fallback-card">
        <h3>${escapeHtml(m.year)} · ${escapeHtml(m.role)}</h3>
        <p><strong>${escapeHtml(m.highlight)}</strong></p>
        <p>${escapeHtml(m.details)}</p>
      </div>
    `
  ).join('');

  const layersHtml = ARCHITECTURE_LAYERS.map((layer) => {
    const cards = layer.subsystems
      .map(
        (sub) => `
        <div class="fallback-card">
          <h3>${escapeHtml(sub.title)}</h3>
          <p>${escapeHtml(sub.summary)}</p>
          <pre><code>${escapeHtml(sub.codeSnippet)}</code></pre>
        </div>`
      )
      .join('');
    return `
      <div class="fallback-layer">
        <h3>${escapeHtml(layer.name)} (Z = ${layer.z})</h3>
        <p>${escapeHtml(layer.description)}</p>
        <div class="fallback-grid">${cards}</div>
      </div>
    `;
  }).join('');

  const archiveHtml = ARCHIVE_HIGHLIGHTS.map(
    (entry) => `
      <div class="fallback-card">
        <h3>${escapeHtml(entry.code)} · ${escapeHtml(entry.category)}</h3>
        <p>${escapeHtml(entry.title)}</p>
        <p>${escapeHtml(entry.metricLabel)}: ${escapeHtml(entry.metricValue)}</p>
      </div>
    `
  ).join('');

  const terminalHtml = TERMINAL_ACTIONS.filter((t) => t.id !== 'warp')
    .map((action) => {
      if (action.href) {
        return `<a class="detail-link" href="${escapeHtml(action.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(action.label)} — ${escapeHtml(action.sublabel)}</a>`;
      }
      return `<div class="fallback-card"><h3>${escapeHtml(action.label)}</h3><p>${escapeHtml(action.summary)}</p><pre><code>${escapeHtml(action.codeSnippet)}</code></pre></div>`;
    })
    .join('');

  const opticsFallbackHtml = CATOPTRIC_BENCHES.map(
    (bench) => `
      <div class="fallback-card">
        <h3>${escapeHtml(bench.title)}</h3>
        <p>${escapeHtml(bench.summary)}</p>
        <p class="detail-coords">${escapeHtml(bench.citations)}</p>
        <pre><code>${escapeHtml(bench.codeSnippet)}</code></pre>
      </div>
    `
  ).join('');

  const hyperspaceFallbackHtml = HYPERSPACE_BENCHES.map(
    (bench) => `
      <div class="fallback-card">
        <h3>${escapeHtml(bench.title)}</h3>
        <p>${escapeHtml(bench.summary)}</p>
        <pre><code>${escapeHtml(bench.codeSnippet)}</code></pre>
      </div>
    `
  ).join('');

  const nonEucFallbackHtml = NON_EUC_BENCHES.map(
    (bench) => `
      <div class="fallback-card">
        <h3>${escapeHtml(bench.title)}</h3>
        <p>${escapeHtml(bench.summary)}</p>
        <p class="detail-coords">${escapeHtml(bench.citations)}</p>
        <pre><code>${escapeHtml(bench.codeSnippet)}</code></pre>
      </div>
    `
  ).join('');

  container.hidden = false;
  container.innerHTML = `
    <main class="fallback-container" aria-label="Static Portfolio Fallback">
      <header class="fallback-banner">
        <span class="fallback-badge">STATIC FALLBACK MODE // WEBGPU UNAVAILABLE</span>
        <h1>The Depth-First Exhibit</h1>
        <p>${escapeHtml(MONOLITH_COPY.narrative)}</p>
        <p class="detail-coords">Renderer notice: ${escapeHtml(reason)}</p>
      </header>

      <section class="fallback-section">
        <h2>Chamber 1 — The Anamorphic Monolith (Z = 0)</h2>
        <div class="fallback-grid">
          <div class="fallback-card">
            <h3>${escapeHtml(MONOLITH_COPY.titleLine1)} ${escapeHtml(MONOLITH_COPY.titleLine2)}</h3>
            <p><strong>${escapeHtml(MONOLITH_COPY.eyebrow)}</strong></p>
            <p>${escapeHtml(getWaypoint('monolith').summary)}</p>
          </div>
          <div class="fallback-card">
            <h3>56 Wireframe Depth Shards</h3>
            <p><strong>${escapeHtml(MONOLITH_COPY.tagline)}</strong></p>
            <p>Single-stroke anamorphic vector typography and 56 depth-scattered wireframe shards spanning Z = +400 to -600 around focalZ = 0.</p>
          </div>
        </div>
      </section>

      <section class="fallback-section">
        <h2>Chamber 2 — Catoptric Anamorphosis Optics Lab (Z = -1050)</h2>
        <p>${escapeHtml(CATOPTRIC_SPHERICAL_SUMMARY.summary)}</p>
        <div class="fallback-grid">${opticsFallbackHtml}</div>
      </section>

      <section class="fallback-section">
        <h2>Chamber 3 — Chronological Core Sample (Z = -1500 to -2500)</h2>
        <div class="fallback-grid">${milestonesHtml}</div>
      </section>

      <section class="fallback-section">
        <h2>Chamber 4 — 4D Hyperspace Gallery (Z = -3100)</h2>
        <p>${escapeHtml(HYPERSPACE_24CELL_SUMMARY.summary)}</p>
        <div class="fallback-grid">${hyperspaceFallbackHtml}</div>
      </section>

      <section class="fallback-section">
        <h2>Chamber 5 — The Exploded Blueprint (Z = -4200)</h2>
        <p>${escapeHtml(getWaypoint('blueprint').summary)}</p>
        ${layersHtml}
      </section>

      <section class="fallback-section">
        <h2>Chamber 6 — Non-Euclidean &amp; Illusion Lab (Z = -5900)</h2>
        <p>${escapeHtml(NON_EUC_PAPERS_SUMMARY.hatSummary)}</p>
        <p>${escapeHtml(NON_EUC_PAPERS_SUMMARY.thurstonSummary)}</p>
        <div class="fallback-grid">${nonEucFallbackHtml}</div>
      </section>

      <section class="fallback-section">
        <h2>Chamber 7 — 10,080-Node Archive Highlights (Z = -6000 to -7800)</h2>
        <div class="fallback-grid">${archiveHtml}</div>
      </section>

      <section class="fallback-section">
        <h2>Chamber 8 — Kinetic Terminal (Z = -8800)</h2>
        <div class="fallback-actions">${terminalHtml}</div>
      </section>
    </main>
  `;
}

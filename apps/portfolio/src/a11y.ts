import {
  ARCHIVE_HIGHLIGHTS,
  EXPERIENCES,
  HOBBIES,
  MONOLITH_COPY,
  PROFILE,
  PROJECT_TIERS,
  SKILL_GROUPS,
  TERMINAL_ACTIONS,
  WAYPOINTS,
  type ExperienceItemSpec,
  type ProjectNodeSpec,
  type TerminalActionSpec,
} from './content.js';

export interface A11yCallbacks {
  onJumpToChamber: (z: number) => void;
  onInspectExperience: (exp: ExperienceItemSpec) => void;
  onInspectProject: (project: ProjectNodeSpec) => void;
  onInspectArchiveIndex: (index: number) => void;
  onTriggerTerminalAction: (action: TerminalActionSpec) => void;
  onToggleScope?: () => void;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getWaypoint(id: (typeof WAYPOINTS)[number]['id']): (typeof WAYPOINTS)[number] {
  const found = WAYPOINTS.find((wp) => wp.id === id);
  if (!found) {
    throw new Error(`Missing waypoint spec for ${id}`);
  }
  return found;
}

export function mountA11yMirror(container: HTMLElement, callbacks: A11yCallbacks): void {
  const navItems = WAYPOINTS.map(
    (wp) =>
      `<li><button type="button" data-a11y-chamber="${wp.id}" data-z="${wp.z}">${escapeHtml(wp.title)}</button></li>`
  ).join('');

  const experiencesHtml = EXPERIENCES.map(
    (exp) => `
      <article>
        <h4>${escapeHtml(exp.role)} — ${escapeHtml(exp.org)} (${escapeHtml(exp.period)})</h4>
        <p>${escapeHtml(exp.summary)}</p>
        <ul>${exp.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}</ul>
        <p><em>${escapeHtml(exp.tags.join(' · '))}</em></p>
        <button type="button" data-a11y-exp="${exp.id}">Inspect ${escapeHtml(exp.shortLabel)}</button>
      </article>
    `
  ).join('');

  const tiersHtml = PROJECT_TIERS.map((tier) => {
    const cards = tier.projects
      .map(
        (proj) => `
        <li>
          <button type="button" data-a11y-project="${proj.id}">
            Inspect ${escapeHtml(proj.title)} — ${escapeHtml(proj.subtitle)} (Z = ${proj.z})
          </button>
          <p>${escapeHtml(proj.summary)} (${escapeHtml(proj.stack.join(', '))})</p>
        </li>`
      )
      .join('');
    return `
      <section aria-label="${escapeHtml(tier.name)}">
        <h4>${escapeHtml(tier.name)} (Z = ${tier.z})</h4>
        <p>${escapeHtml(tier.subtitle)}</p>
        <ul>${cards}</ul>
      </section>
    `;
  }).join('');

  const archiveHtml = ARCHIVE_HIGHLIGHTS.map(
    (entry) => `
      <li>
        <button type="button" data-a11y-archive-index="${entry.index}">
          ${escapeHtml(entry.code)} — ${escapeHtml(entry.title)} (${escapeHtml(entry.metricValue)})
        </button>
      </li>
    `
  ).join('');

  const skillsHtml = SKILL_GROUPS.map(
    (group) =>
      `<li><strong>${escapeHtml(group.title)}:</strong> ${escapeHtml(group.items.join(', '))}</li>`
  ).join('');

  const terminalHtml = TERMINAL_ACTIONS.map((action) => {
    if (action.href) {
      return `<li><a href="${escapeHtml(action.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(action.label)} — ${escapeHtml(action.sublabel)}</a></li>`;
    }
    return `<li><button type="button" data-a11y-terminal="${action.id}">${escapeHtml(action.label)} — ${escapeHtml(action.sublabel)}</button></li>`;
  }).join('');

  const wpMonolith = getWaypoint('monolith');
  const wpExperience = getWaypoint('experience');
  const wpProjects = getWaypoint('projects');
  const wpArchive = getWaypoint('archive');
  const wpTerminal = getWaypoint('terminal');

  container.innerHTML = `
    <div class="sr-only sr-only-focusable" tabindex="0" role="region" aria-label="Accessible Semantic Portfolio Mirror">
      <h1>${escapeHtml(PROFILE.name)} — ${escapeHtml(PROFILE.title)}</h1>
      <p>${escapeHtml(PROFILE.quote)} — ${escapeHtml(PROFILE.quoteAuthor)}</p>
      <p>${escapeHtml(MONOLITH_COPY.narrative)}</p>

      <nav aria-label="Jump to Spatial Chamber">
        <ul class="a11y-nav-list">${navItems}</ul>
      </nav>

      <section id="a11y-chamber-monolith">
        <h2>${escapeHtml(wpMonolith.title)}</h2>
        <p>${escapeHtml(MONOLITH_COPY.eyebrow)} — ${escapeHtml(MONOLITH_COPY.titleLine1)} · ${escapeHtml(MONOLITH_COPY.titleLine2)}. ${escapeHtml(PROFILE.degree)}.</p>
      </section>

      <section id="a11y-chamber-experience">
        <h2>${escapeHtml(wpExperience.title)}</h2>
        ${experiencesHtml}
      </section>

      <section id="a11y-chamber-projects">
        <h2>${escapeHtml(wpProjects.title)}</h2>
        ${tiersHtml}
      </section>

      <section id="a11y-chamber-archive">
        <h2>${escapeHtml(wpArchive.title)}</h2>
        <p>10,080+ indexed artifacts spanning Z = -6000 to Z = -7800: archive experiments, field notes/hobbies, UPenn coursework, and engineering skills.</p>
        <ul>${archiveHtml}</ul>
        <h3>Technical Skills</h3>
        <ul>${skillsHtml}</ul>
        <h3>UPenn Coursework</h3>
        <p>${escapeHtml(PROFILE.coursework.join(' · '))}</p>
      </section>

      <section id="a11y-chamber-terminal">
        <h2>${escapeHtml(wpTerminal.title)}</h2>
        <p>Direct contact: ${escapeHtml(PROFILE.emailPrimary)} / ${escapeHtml(PROFILE.emailPenn)}</p>
        <ul>${terminalHtml}</ul>
        <button type="button" data-a11y-scope>Launch XY Vector Oscilloscope [O]</button>
      </section>
      <div class="sr-only" data-a11y-live aria-live="polite"></div>
    </div>
  `;

  container.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    const chamberBtn = target.closest<HTMLButtonElement>('[data-a11y-chamber]');
    if (chamberBtn) {
      callbacks.onJumpToChamber(Number(chamberBtn.dataset.z ?? 0));
      return;
    }

    const expBtn = target.closest<HTMLButtonElement>('[data-a11y-exp]');
    if (expBtn) {
      const id = expBtn.dataset.a11yExp;
      const found = EXPERIENCES.find((e) => e.id === id);
      if (found) callbacks.onInspectExperience(found);
      return;
    }

    const projBtn = target.closest<HTMLButtonElement>('[data-a11y-project]');
    if (projBtn) {
      const id = projBtn.dataset.a11yProject;
      for (const tier of PROJECT_TIERS) {
        const found = tier.projects.find((p) => p.id === id);
        if (found) {
          callbacks.onInspectProject(found);
          return;
        }
      }
      return;
    }

    const archiveBtn = target.closest<HTMLButtonElement>('[data-a11y-archive-index]');
    if (archiveBtn) {
      const idx = Number(archiveBtn.dataset.a11yArchiveIndex ?? 0);
      callbacks.onInspectArchiveIndex(idx);
      return;
    }

    const termBtn = target.closest<HTMLButtonElement>('[data-a11y-terminal]');
    if (termBtn) {
      const id = termBtn.dataset.a11yTerminal;
      const found = TERMINAL_ACTIONS.find((t) => t.id === id);
      if (found) callbacks.onTriggerTerminalAction(found);
      return;
    }

    const scopeBtn = target.closest<HTMLButtonElement>('[data-a11y-scope]');
    if (scopeBtn) {
      callbacks.onToggleScope?.();
    }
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
  let activeId = WAYPOINTS[0]!.id;
  let fadeTimer: number | null = null;

  const findClosestChamber = (z: number) => {
    let best = WAYPOINTS[0]!;
    let bestDist = Math.abs(z - best.z);
    for (const wp of WAYPOINTS) {
      const dist = Math.abs(z - wp.z);
      if (dist < bestDist) {
        bestDist = dist;
        best = wp;
      }
    }
    return best;
  };

  const renderChamber = (z: number): void => {
    const wp = findClosestChamber(z);
    const hasContent = container.childElementCount > 0;
    if (wp.id === activeId && hasContent) return;
    activeId = wp.id;
    if (fadeTimer !== null) {
      window.clearTimeout(fadeTimer);
    }

    container.innerHTML = `
      <div class="rm-kicker">REDUCED MOTION SNAP // Z = ${wp.z}</div>
      <h2 class="rm-title">${escapeHtml(wp.title)}</h2>
      <p class="rm-summary">${escapeHtml(wp.summary)}</p>
    `;

    if (hasContent) {
      container.classList.add('is-fading');
      fadeTimer = window.setTimeout(() => {
        container.classList.remove('is-fading');
      }, 90);
    } else {
      container.classList.remove('is-fading');
    }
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
  const experiencesHtml = EXPERIENCES.map(
    (exp) => `
      <div class="fallback-card">
        <h3>${escapeHtml(exp.role)} · ${escapeHtml(exp.org)}</h3>
        <p><strong>${escapeHtml(exp.period)} · ${escapeHtml(exp.location)}</strong></p>
        <p>${escapeHtml(exp.summary)}</p>
        <ul>${exp.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}</ul>
        <p class="detail-coords">${escapeHtml(exp.tags.join(' · '))}</p>
      </div>
    `
  ).join('');

  const tiersHtml = PROJECT_TIERS.map((tier) => {
    const cards = tier.projects
      .map(
        (proj) => `
        <div class="fallback-card">
          <h3>${escapeHtml(proj.title)} — ${escapeHtml(proj.subtitle)}</h3>
          <p><strong>${escapeHtml(proj.period)} · ${escapeHtml(proj.category)}</strong></p>
          <p>${escapeHtml(proj.summary)}</p>
          <ul>${proj.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}</ul>
          <p class="detail-coords">${escapeHtml(proj.stack.join(' · '))}</p>
        </div>`
      )
      .join('');
    return `
      <div class="fallback-layer">
        <h3>${escapeHtml(tier.name)} (Z = ${tier.z})</h3>
        <p>${escapeHtml(tier.subtitle)}</p>
        <div class="fallback-grid">${cards}</div>
      </div>
    `;
  }).join('');

  const archiveHtml = ARCHIVE_HIGHLIGHTS.map(
    (entry) => `
      <div class="fallback-card">
        <h3>${escapeHtml(entry.code)} · ${escapeHtml(entry.category)}</h3>
        <p><strong>${escapeHtml(entry.title)}</strong> (${escapeHtml(entry.metricValue)})</p>
        <p>${escapeHtml(entry.summary)}</p>
      </div>
    `
  ).join('');

  const hobbiesHtml = HOBBIES.map(
    (h) => `
      <div class="fallback-card">
        <h3>${escapeHtml(h.title)} · ${escapeHtml(h.metric)}</h3>
        <p>${escapeHtml(h.narrative)}</p>
      </div>
    `
  ).join('');

  const skillsHtml = SKILL_GROUPS.map(
    (g) => `
      <div class="fallback-card">
        <h3>${escapeHtml(g.title)}</h3>
        <p>${escapeHtml(g.items.join(' · '))}</p>
      </div>
    `
  ).join('');

  const terminalHtml = TERMINAL_ACTIONS.filter((t) => t.id !== 'warp')
    .map((action) => {
      if (action.href) {
        return `<a class="detail-link" href="${escapeHtml(action.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(action.label)} — ${escapeHtml(action.sublabel)}</a>`;
      }
      return `<div class="fallback-card"><h3>${escapeHtml(action.label)}</h3><p>${escapeHtml(action.summary)}</p></div>`;
    })
    .join('');

  container.hidden = false;
  container.innerHTML = `
    <div class="fallback-container">
      <div class="fallback-banner">
        <span class="fallback-badge">STATIC FALLBACK PORTFOLIO // WEBGPU UNAVAILABLE</span>
        <h1>${escapeHtml(PROFILE.name)} — ${escapeHtml(PROFILE.title)}</h1>
        <p><strong>${escapeHtml(PROFILE.school)} · ${escapeHtml(PROFILE.degree)} · ${escapeHtml(PROFILE.location)}</strong></p>
        <p><em>${escapeHtml(PROFILE.quote)}</em> — ${escapeHtml(PROFILE.quoteAuthor)}</p>
        <p>${escapeHtml(PROFILE.heroEditorial)}</p>
        <p class="detail-coords">Renderer fallback reason: ${escapeHtml(reason)}</p>
      </div>

      <section class="fallback-section">
        <h2>Chamber 1 — Monolith · ${escapeHtml(PROFILE.name)}</h2>
        <p>${escapeHtml(MONOLITH_COPY.eyebrow)} — ${escapeHtml(MONOLITH_COPY.titleLine1)} · ${escapeHtml(MONOLITH_COPY.titleLine2)}</p>
      </section>

      <section class="fallback-section">
        <h2>Chamber 2 — Experience</h2>
        <div class="fallback-grid">${experiencesHtml}</div>
      </section>

      <section class="fallback-section">
        <h2>Chamber 3 — Projects</h2>
        ${tiersHtml}
      </section>

      <section class="fallback-section">
        <h2>Chamber 4 — Archive Experiments, Field Notes &amp; Skills</h2>
        <div class="fallback-grid">${archiveHtml}</div>
        <h3 style="margin-top: 16px;">Field Notes &amp; Hobbies</h3>
        <div class="fallback-grid">${hobbiesHtml}</div>
        <h3 style="margin-top: 16px;">Engineering Stack</h3>
        <div class="fallback-grid">${skillsHtml}</div>
        <p style="margin-top: 12px;"><strong>UPenn Coursework:</strong> ${escapeHtml(PROFILE.coursework.join(' · '))}</p>
      </section>

      <section class="fallback-section">
        <h2>Chamber 5 — Direct Uplinks</h2>
        <p>Email: ${escapeHtml(PROFILE.emailPrimary)} / ${escapeHtml(PROFILE.emailPenn)}</p>
        <div class="fallback-actions">${terminalHtml}</div>
      </section>
    </div>
  `;
}

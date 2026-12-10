/**
 * engine/main.js
 * Application bootstrap, responsive layout manager, keyboard/pointer loop,
 * HUD updater, Case Log modal controller, and Reset confirmation wiring.
 * Zero story or character content is hardcoded here.
 */

import { loadGameContent } from './loader.js';
import { validateContent } from './validator.js';
import { StateManager } from './stateManager.js';
import { RetroAudio } from './audio.js';
import { StoryEngine } from './storyEngine.js';
import { MapRenderer } from './mapRenderer.js';
import { HandheldUI } from './handheldUI.js';
import { DebugTools } from './debugTools.js';

function formatCoord(value) {
  const n = Math.round(Math.max(0, Math.min(1000, value)));
  return String(n).padStart(3, '0');
}

async function bootstrap() {
  // 1. Load & validate all data-driven files from content/
  const content = await loadGameContent('./content/manifest.json');
  const validation = validateContent(content);

  // 2. Wire up non-crashing validator banner if authoring errors/warnings exist
  const validatorBanner = document.getElementById('validator-banner');
  const validatorTitle = document.getElementById('validator-banner-title');
  const validatorList = document.getElementById('validator-banner-list');
  const dismissValidatorBtn = document.getElementById('btn-dismiss-validator');

  if (validation.issues.length > 0 && validatorBanner && validatorList) {
    validatorTitle.textContent = `CONTENT SCHEMA NOTICE (${validation.errors.length} ERROR(S), ${validation.warnings.length} WARNING(S))`;
    validatorList.innerHTML = '';
    for (const msg of validation.issues) {
      const li = document.createElement('li');
      li.textContent = msg;
      validatorList.appendChild(li);
    }
    validatorBanner.classList.remove('hidden');
  }
  dismissValidatorBtn?.addEventListener('click', () => {
    validatorBanner?.classList.add('hidden');
  });

  // 3. Initialize StateManager, Web Audio Synth, MapRenderer, and HandheldUI
  const storageKey = content.world?.storageKey || 'coastal_city_dispatch_save_v1';
  const statDefs = content.world?.stats || {};
  const stateManager = new StateManager(storageKey, statDefs);
  const audio = new RetroAudio(stateManager.isMuted());

  // Unlock Web Audio on first user interaction anywhere in the document
  const unlockOnce = () => audio.unlock();
  window.addEventListener('pointerdown', unlockOnce, { passive: true });
  window.addEventListener('keydown', unlockOnce, { passive: true });

  // DOM References
  const stageTitleEl = document.getElementById('hud-stage-title');
  const coordsEl = document.getElementById('hud-coords');
  const progressTextEl = document.getElementById('hud-progress-text');
  const signalBarsEl = document.getElementById('hud-signal-bars');
  const batteryFillEl = document.getElementById('hud-battery-fill');
  const muteBtnEl = document.getElementById('btn-mute');
  const caseLogBtnEl = document.getElementById('btn-case-log');
  const logBadgeEl = document.getElementById('hud-log-badge');
  const resetBtnEl = document.getElementById('btn-reset');
  const toastEl = document.getElementById('dispatch-toast');

  const caseLogModalEl = document.getElementById('case-log-modal');
  const closeLogBtnEl = document.getElementById('btn-close-log');
  const resetModalEl = document.getElementById('reset-modal');
  const confirmResetBtnEl = document.getElementById('btn-confirm-reset');
  const cancelResetBtnEl = document.getElementById('btn-cancel-reset');

  if (stageTitleEl) {
    stageTitleEl.textContent = content.world?.title || 'COASTAL CITY • WORLD MAP';
  }
  if (content.world?.title) {
    document.title = content.world.title;
  }

  let toastTimer = null;
  function showToast(message, durationMs = 2800) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.add('hidden');
    }, durationMs);
  }

  const mapCanvas = document.getElementById('map-canvas');
  const mapRenderer = new MapRenderer(mapCanvas, content.world);

  // Set default coordinate display from world.json if provided
  const initCoords = content.world?.ambient?.defaultCoords || { x: 104, y: 87 };
  mapRenderer.setCursorNormalized(initCoords.x, initCoords.y);
  if (coordsEl) {
    coordsEl.textContent = `X:${formatCoord(initCoords.x)} Y:${formatCoord(initCoords.y)}`;
  }

  let storyEngine = null;
  let debugTools = null;

  const handheldUI = new HandheldUI({
    audio,
    onPressButton: (slot) => {
      storyEngine?.pressButton(slot);
    },
  });

  function syncHudStatus() {
    const muted = stateManager.isMuted();
    audio.setMuted(muted);
    if (muteBtnEl) {
      muteBtnEl.textContent = muted ? 'SFX:OFF' : 'SFX:ON';
      muteBtnEl.setAttribute('aria-pressed', String(muted));
    }

    const totalStories = content.stories.length;
    const completedCount = content.stories.filter((s) =>
      stateManager.isStoryCompleted(s.id)
    ).length;

    if (progressTextEl) {
      progressTextEl.textContent = `${completedCount}/${totalStories}`;
    }
    if (logBadgeEl) {
      logBadgeEl.textContent = String(stateManager.getCaseLog().length);
    }

    // Light signal bars proportionally to unlocked/completed progress
    if (signalBarsEl) {
      const bars = signalBarsEl.querySelectorAll('.bar');
      const activeOrDone = storyEngine
        ? storyEngine.getStoryStates().filter((s) => s.status !== 'locked').length
        : 1;
      const litBars = totalStories > 0
        ? Math.max(1, Math.min(4, Math.ceil((activeOrDone / totalStories) * 4)))
        : 1;
      bars.forEach((bar, idx) => {
        bar.classList.toggle('lit', idx < litBars);
      });
    }

    if (batteryFillEl) {
      const pct = totalStories > 0
        ? Math.max(20, Math.round((completedCount / totalStories) * 100))
        : 100;
      batteryFillEl.style.width = `${pct}%`;
    }

    // Refresh standby button B label if in standby
    if (storyEngine && !storyEngine.activeSession) {
      handheldUI.setSessionView(storyEngine.getSessionView());
    }
  }

  function renderCaseLogModal() {
    const statsBar = document.getElementById('log-stats-bar');
    const activeLeadsEl = document.getElementById('log-active-leads');
    const completedListEl = document.getElementById('log-completed-list');
    const flagsSummaryEl = document.getElementById('log-flags-summary');

    if (statsBar) {
      statsBar.innerHTML = '';
      const total = content.stories.length;
      const done = content.stories.filter((s) => stateManager.isStoryCompleted(s.id)).length;
      const casesPill = document.createElement('span');
      casesPill.className = 'log-stat-pill';
      casesPill.textContent = `CASES RESOLVED: ${done}/${total}`;
      statsBar.appendChild(casesPill);

      const currentStats = stateManager.getStats();
      for (const [key, val] of Object.entries(currentStats)) {
        const label = content.world?.stats?.[key]?.label || key.toUpperCase();
        const pill = document.createElement('span');
        pill.className = 'log-stat-pill';
        pill.textContent = `${label}: ${val}`;
        statsBar.appendChild(pill);
      }
    }

    if (activeLeadsEl && storyEngine) {
      activeLeadsEl.innerHTML = '';
      const activeItems = storyEngine.getStoryStates().filter((s) => s.status === 'active');
      if (activeItems.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'log-empty';
        empty.textContent = 'NO UNRESOLVED DISPATCH LEADS CURRENTLY ACTIVE.';
        activeLeadsEl.appendChild(empty);
      } else {
        for (const item of activeItems) {
          const card = document.createElement('div');
          card.className = 'log-card';

          const header = document.createElement('div');
          header.className = 'log-card-header';
          const pin = item.story.mapPin;
          const coordText = pin
            ? `X:${formatCoord(pin.x)} Y:${formatCoord(pin.y)} • ${pin.label || 'PIN'}`
            : 'RADIO CHANNEL';

          const titleSpan = document.createElement('span');
          titleSpan.textContent = item.story.title;

          const connectBtn = document.createElement('button');
          connectBtn.type = 'button';
          connectBtn.className = 'hud-btn';
          connectBtn.textContent = 'INVESTIGATE';
          connectBtn.addEventListener('click', () => {
            closeModals();
            if (pin) mapRenderer.centerOnNormalized(pin.x, pin.y);
            audio.playMapPinClick();
            storyEngine.startStory(item.story.id);
          });

          header.append(titleSpan, connectBtn);

          const meta = document.createElement('div');
          meta.className = 'log-card-meta';
          meta.textContent = coordText;

          const body = document.createElement('div');
          body.className = 'log-card-body';
          body.textContent =
            item.story.leadSummary ||
            `Signal active at ${pin?.label || 'municipal channel'}. Select map pin or click INVESTIGATE.`;

          card.append(header, meta, body);
          activeLeadsEl.appendChild(card);
        }
      }
    }

    if (completedListEl) {
      completedListEl.innerHTML = '';
      const entries = stateManager.getCaseLog();
      if (entries.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'log-empty';
        empty.textContent = 'NO DISPATCH INCIDENTS FILED YET.';
        completedListEl.appendChild(empty);
      } else {
        for (const item of entries) {
          const card = document.createElement('div');
          card.className = 'log-card';

          const header = document.createElement('div');
          header.className = 'log-card-header';
          const t = document.createElement('span');
          t.textContent = `#${String(item.order).padStart(2, '0')} ${item.title}`;
          const loc = document.createElement('span');
          loc.className = 'log-card-meta';
          loc.textContent = `${item.pinLabel || 'DISPATCH'} ✓`;
          header.append(t, loc);

          const body = document.createElement('div');
          body.className = 'log-card-body';
          body.textContent = item.entry;

          card.append(header, body);
          completedListEl.appendChild(card);
        }
      }
    }

    if (flagsSummaryEl) {
      flagsSummaryEl.innerHTML = '';
      const flags = stateManager.getActiveFlags();
      if (flags.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'log-empty';
        empty.textContent = 'NO DECISION FLAGS RECORDED.';
        flagsSummaryEl.appendChild(empty);
      } else {
        for (const f of flags) {
          const tag = document.createElement('span');
          tag.className = 'log-flag-tag';
          tag.textContent = f.toUpperCase();
          flagsSummaryEl.appendChild(tag);
        }
      }
    }
  }

  function openCaseLog() {
    renderCaseLogModal();
    caseLogModalEl?.classList.remove('hidden');
  }

  function closeModals() {
    caseLogModalEl?.classList.add('hidden');
    resetModalEl?.classList.add('hidden');
  }

  function toggleMute() {
    stateManager.setMuted(!stateManager.isMuted());
    syncHudStatus();
  }

  // 4. Initialize StoryEngine
  storyEngine = new StoryEngine({
    world: content.world,
    characters: content.characters,
    stories: content.stories,
    stateManager,
    callbacks: {
      onSessionUpdate: (sessionView) => {
        handheldUI.setSessionView(sessionView);
        debugTools?.render();
      },
      onWorldUpdate: (storyStates) => {
        mapRenderer.setStoryStates(storyStates);
        syncHudStatus();
        debugTools?.render();
      },
      onLeadsUnlocked: (newStories) => {
        audio.playUnlockChime();
        const names = newStories
          .map((s) => s.mapPin?.label || s.title)
          .join(', ');
        showToast(`NEW MAP LEAD UNLOCKED: ${names}`);
      },
      onStoryCompleted: (story) => {
        audio.playCompleteChime();
        showToast(`CASE LOG UPDATED: ${story.title.toUpperCase()}`);
      },
      onAction: (actionName) => {
        if (actionName === 'openLog') {
          openCaseLog();
        } else if (actionName === 'toggleMute') {
          toggleMute();
        }
      },
    },
  });

  // 5. Initialize Creator Debug Tools (?debug=1 or press D)
  debugTools = new DebugTools({
    storyEngine,
    stateManager,
    validationResult: validation,
    onShowToast: (msg) => showToast(msg),
    onPlayBeep: () => audio.playCopyBeep(),
    onRedraw: () => {
      mapRenderer.setPinPickerActive(debugTools.isPinPickerActive());
    },
  });
  mapRenderer.setPinPickerActive(debugTools.isPinPickerActive());

  stateManager.subscribe(() => {
    syncHudStatus();
    debugTools?.render();
  });

  storyEngine.init();
  syncHudStatus();

  // 6. HUD & Modal Button Events
  muteBtnEl?.addEventListener('click', () => {
    audio.unlock();
    toggleMute();
    if (!stateManager.isMuted()) {
      audio.playButtonClick('A');
    }
  });

  caseLogBtnEl?.addEventListener('click', () => {
    audio.unlock();
    audio.playButtonClick('A');
    openCaseLog();
  });

  closeLogBtnEl?.addEventListener('click', () => {
    audio.playButtonClick('B');
    closeModals();
  });

  resetBtnEl?.addEventListener('click', () => {
    audio.unlock();
    audio.playButtonClick('B');
    resetModalEl?.classList.remove('hidden');
  });

  cancelResetBtnEl?.addEventListener('click', () => {
    audio.playButtonClick('B');
    closeModals();
  });

  confirmResetBtnEl?.addEventListener('click', () => {
    audio.stopRingtone();
    stateManager.reset();
    storyEngine.resetRuntime();
    closeModals();
    showToast('DISPATCH SAVE RESET — CAMPAIGN RESTARTED');
  });

  // Close modal when clicking backdrop outside dialog card
  for (const backdrop of [caseLogModalEl, resetModalEl]) {
    backdrop?.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModals();
    });
  }

  // 7. Map Pointer Events (Live Coordinates, Hover Tooltips, Pin Click & Touch Drag Pan)
  let dragState = null;

  mapCanvas.addEventListener('pointerdown', (e) => {
    audio.unlock();
    dragState = {
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      moved: false,
    };
  });

  mapCanvas.addEventListener('pointermove', (e) => {
    const norm = mapRenderer.screenToNormalized(e.clientX, e.clientY);
    mapRenderer.setCursorNormalized(norm.x, norm.y);
    if (coordsEl) {
      coordsEl.textContent = `X:${formatCoord(norm.x)} Y:${formatCoord(norm.y)}`;
    }

    if (dragState) {
      const totalMove = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
      if (totalMove > 6) {
        dragState.moved = true;
      }
      if (dragState.moved) {
        mapRenderer.panByCssPixels(e.clientX - dragState.lastX, e.clientY - dragState.lastY);
        dragState.lastX = e.clientX;
        dragState.lastY = e.clientY;
        return;
      }
    }

    mapRenderer.updateHover(e.clientX, e.clientY);
  });

  window.addEventListener('pointerup', (e) => {
    if (!dragState) return;
    const wasMoved = dragState.moved;
    dragState = null;

    if (e.target !== mapCanvas || wasMoved) return;

    const norm = mapRenderer.screenToNormalized(e.clientX, e.clientY);
    mapRenderer.setCursorNormalized(norm.x, norm.y);
    if (coordsEl) {
      coordsEl.textContent = `X:${formatCoord(norm.x)} Y:${formatCoord(norm.y)}`;
    }

    // Creator Pin Picker mode copies JSON coordinates directly
    if (debugTools.isPinPickerActive()) {
      debugTools.handleMapPick(norm.x, norm.y);
      return;
    }

    // Otherwise check map pin click
    const hitPin = mapRenderer.findPinAtScreen(e.clientX, e.clientY);
    if (hitPin) {
      audio.playMapPinClick();
      if (hitPin.status === 'completed') {
        openCaseLog();
      } else {
        storyEngine.startStory(hitPin.story.id);
      }
    }
  });

  // 8. Global Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    const modalOpen =
      !caseLogModalEl?.classList.contains('hidden') ||
      !resetModalEl?.classList.contains('hidden');

    if (modalOpen) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeModals();
      }
      return;
    }

    if (e.key === ' ') {
      if (handheldUI.isTypewriterActive()) {
        e.preventDefault();
        handheldUI.completeTypewriter();
      }
      return;
    }

    const k = e.key.toLowerCase();
    if (k === '1' || k === 'a' || e.key === 'Enter') {
      // Avoid double-triggering if focus is already on a button element and Enter is pressed
      if (e.key === 'Enter' && tag === 'BUTTON') return;
      e.preventDefault();
      handheldUI.triggerButtonPressVisual('A');
      audio.playButtonClick('A');
      storyEngine.pressButton('A');
    } else if (k === '2' || k === 'b' || e.key === 'Escape') {
      e.preventDefault();
      handheldUI.triggerButtonPressVisual('B');
      audio.playButtonClick('B');
      storyEngine.pressButton('B');
    } else if (k === 'd') {
      e.preventDefault();
      debugTools.toggleVisible();
    } else if (k === 'm') {
      e.preventDefault();
      toggleMute();
    } else if (k === 'l') {
      e.preventDefault();
      openCaseLog();
    }
  });

  window.addEventListener('resize', () => {
    mapRenderer.resize();
  });

  // 9. Main 60 FPS Animation Loop
  function frame(now) {
    mapRenderer.render(now);
    handheldUI.updateAndRender(now);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

bootstrap();

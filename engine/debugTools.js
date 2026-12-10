/**
 * engine/debugTools.js
 * Built-in Creator / Debug Mode (?debug=1 URL parameter or press D).
 * Provides live flag toggling, stat display, "Jump to Story" playtesting,
 * and one-click Map Coordinate Pin Picker ("x": ###, "y": ###).
 */

export class DebugTools {
  constructor({ storyEngine, stateManager, validationResult, onShowToast, onPlayBeep, onRedraw }) {
    this.storyEngine = storyEngine;
    this.state = stateManager;
    this.validationResult = validationResult;
    this.onShowToast = onShowToast;
    this.onPlayBeep = onPlayBeep;
    this.onRedraw = onRedraw;

    this.visible = false;
    this.pinPickerActive = false;

    this.panelEl = document.getElementById('debug-panel');
    this.schemaBadgeEl = document.getElementById('debug-schema-badge');
    this.closeBtnEl = document.getElementById('btn-debug-close');
    this.pinPickerBtnEl = document.getElementById('btn-pin-picker');
    this.pickedCoordsEl = document.getElementById('debug-picked-coords');
    this.storiesListEl = document.getElementById('debug-stories-list');
    this.flagsListEl = document.getElementById('debug-flags-list');
    this.statsListEl = document.getElementById('debug-stats-list');
    this.addFlagFormEl = document.getElementById('debug-add-flag-form');
    this.flagInputEl = document.getElementById('debug-flag-input');

    this._bindEvents();

    const params = new URLSearchParams(window.location.search);
    if (params.get('debug') === '1' || params.get('debug') === 'true') {
      this.setVisible(true);
    } else {
      this.render();
    }
  }

  _bindEvents() {
    this.closeBtnEl?.addEventListener('click', () => this.setVisible(false));

    this.pinPickerBtnEl?.addEventListener('click', () => {
      this.pinPickerActive = !this.pinPickerActive;
      this._syncPinPickerButton();
      this.onRedraw?.();
    });

    this.addFlagFormEl?.addEventListener('submit', (e) => {
      e.preventDefault();
      const raw = this.flagInputEl?.value?.trim();
      if (!raw) return;
      this.state.setFlag(raw, true);
      this.flagInputEl.value = '';
      this.storyEngine.evaluateUnlocks({ initialBoot: false });
      this.render();
    });
  }

  isVisible() {
    return this.visible;
  }

  isPinPickerActive() {
    return this.visible && this.pinPickerActive;
  }

  toggleVisible() {
    this.setVisible(!this.visible);
  }

  setVisible(visible) {
    this.visible = Boolean(visible);
    if (!this.visible) {
      this.pinPickerActive = false;
      this._syncPinPickerButton();
    }
    this.panelEl?.classList.toggle('hidden', !this.visible);
    this.render();
    this.onRedraw?.();
  }

  _syncPinPickerButton() {
    if (!this.pinPickerBtnEl) return;
    this.pinPickerBtnEl.classList.toggle('active', this.pinPickerActive);
    this.pinPickerBtnEl.textContent = this.pinPickerActive
      ? 'PIN PICKER: ON (CLICK MAP)'
      : 'PIN PICKER: OFF';
  }

  async handleMapPick(nx, ny) {
    const rx = Math.round(Math.max(0, Math.min(1000, nx)));
    const ry = Math.round(Math.max(0, Math.min(1000, ny)));
    const snippet = `"x": ${rx}, "y": ${ry}`;

    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(snippet);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = snippet;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }

    if (this.pickedCoordsEl) {
      this.pickedCoordsEl.textContent = copied ? `Copied: ${snippet}` : `Picked: ${snippet}`;
    }
    this.onPlayBeep?.();
    this.onShowToast?.(copied ? `COPIED ${snippet}` : `COORDS: ${snippet}`);
  }

  render() {
    if (!this.panelEl) return;

    // Schema badge
    if (this.schemaBadgeEl && this.validationResult) {
      const issueCount = this.validationResult.issues.length;
      this.schemaBadgeEl.textContent = issueCount === 0 ? 'SCHEMA OK' : `${issueCount} ISSUE(S)`;
      this.schemaBadgeEl.classList.toggle('warn', issueCount > 0);
    }

    if (!this.visible) return;

    // Stories list with Jump buttons
    if (this.storiesListEl) {
      this.storiesListEl.innerHTML = '';
      for (const item of this.storyEngine.getStoryStates()) {
        const row = document.createElement('div');
        row.className = 'debug-story-row';

        const info = document.createElement('span');
        info.className = 'debug-story-info';
        const tag = item.status === 'completed' ? 'DONE' : item.status === 'active' ? 'OPEN' : 'LOCK';
        info.textContent = `[${tag}] ${item.story.id}`;
        info.title = `${item.story.title} (${item.story._sourcePath || ''})`;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'debug-mini-btn';
        btn.textContent = 'JUMP';
        btn.addEventListener('click', () => {
          this.storyEngine.startStory(item.story.id, { force: true });
          this.render();
        });

        row.append(info, btn);
        this.storiesListEl.appendChild(row);
      }
    }

    // Active flags
    if (this.flagsListEl) {
      this.flagsListEl.innerHTML = '';
      const flags = this.state.getActiveFlags();
      if (flags.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'debug-coords-readout';
        empty.textContent = '(none set)';
        this.flagsListEl.appendChild(empty);
      } else {
        for (const flag of flags) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'debug-chip';
          chip.title = 'Click to clear flag';
          chip.textContent = `${flag} ×`;
          chip.addEventListener('click', () => {
            this.state.setFlag(flag, false);
            this.storyEngine.evaluateUnlocks({ initialBoot: false });
            this.render();
          });
          this.flagsListEl.appendChild(chip);
        }
      }
    }

    // Stats
    if (this.statsListEl) {
      this.statsListEl.innerHTML = '';
      const entries = Object.entries(this.state.getStats());
      if (entries.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'debug-coords-readout';
        empty.textContent = '(no stats)';
        this.statsListEl.appendChild(empty);
      } else {
        for (const [k, v] of entries) {
          const pill = document.createElement('span');
          pill.className = 'debug-chip';
          pill.style.cursor = 'default';
          pill.textContent = `${k.toUpperCase()}:${v}`;
          this.statsListEl.appendChild(pill);
        }
      }
    }
  }
}

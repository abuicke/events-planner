/**
 * engine/stateManager.js
 * Manages active flags, civic stats, completed stories, Case Log entries,
 * and audio mute state with automatic localStorage persistence.
 */

export class StateManager {
  constructor(storageKey = 'coastal_city_dispatch_save_v1', statDefinitions = {}) {
    this.storageKey = storageKey;
    this.statDefinitions = statDefinitions || {};
    this.listeners = new Set();
    this.state = this._createDefaultState();
    this.load();
  }

  _createDefaultState() {
    const initialStats = {};
    for (const [key, def] of Object.entries(this.statDefinitions)) {
      initialStats[key] = typeof def?.initial === 'number' ? def.initial : 0;
    }
    return {
      flags: {},
      stats: initialStats,
      completedStories: [],
      caseLog: [],
      muted: false,
    };
  }

  load() {
    try {
      const raw = window.localStorage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;

      const base = this._createDefaultState();
      this.state = {
        flags: parsed.flags && typeof parsed.flags === 'object' ? { ...parsed.flags } : {},
        stats: {
          ...base.stats,
          ...(parsed.stats && typeof parsed.stats === 'object' ? parsed.stats : {}),
        },
        completedStories: Array.isArray(parsed.completedStories) ? [...parsed.completedStories] : [],
        caseLog: Array.isArray(parsed.caseLog) ? [...parsed.caseLog] : [],
        muted: Boolean(parsed.muted),
      };
    } catch {
      // If storage is unavailable or corrupted, keep clean default state
    }
  }

  save() {
    try {
      window.localStorage.setItem(this.storageKey, JSON.stringify(this.state));
    } catch {
      // Ignore quota or private-mode restrictions gracefully
    }
    this._emit();
  }

  reset() {
    this.state = this._createDefaultState();
    try {
      window.localStorage.removeItem(this.storageKey);
    } catch {
      // Ignore storage removal errors
    }
    this._emit();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _emit() {
    for (const fn of this.listeners) {
      fn(this.state);
    }
  }

  hasFlag(flag) {
    return Boolean(this.state.flags[flag]);
  }

  getActiveFlags() {
    return Object.keys(this.state.flags).filter((k) => this.state.flags[k]);
  }

  setFlag(flag, value = true) {
    if (!flag || typeof flag !== 'string') return;
    const trimmed = flag.trim();
    if (!trimmed) return;
    if (value) {
      this.state.flags[trimmed] = true;
    } else {
      delete this.state.flags[trimmed];
    }
    this.save();
  }

  toggleFlag(flag) {
    this.setFlag(flag, !this.hasFlag(flag));
  }

  setFlags(flags = []) {
    if (!Array.isArray(flags) || flags.length === 0) return;
    let changed = false;
    for (const f of flags) {
      if (typeof f === 'string' && f.trim() && !this.state.flags[f.trim()]) {
        this.state.flags[f.trim()] = true;
        changed = true;
      }
    }
    if (changed) this.save();
  }

  clearFlags(flags = []) {
    if (!Array.isArray(flags) || flags.length === 0) return;
    let changed = false;
    for (const f of flags) {
      if (typeof f === 'string' && this.state.flags[f]) {
        delete this.state.flags[f];
        changed = true;
      }
    }
    if (changed) this.save();
  }

  satisfiesConditions(requiresFlags = [], forbidsFlags = []) {
    if (Array.isArray(requiresFlags)) {
      for (const req of requiresFlags) {
        if (!this.hasFlag(req)) return false;
      }
    }
    if (Array.isArray(forbidsFlags)) {
      for (const forb of forbidsFlags) {
        if (this.hasFlag(forb)) return false;
      }
    }
    return true;
  }

  addStats(deltas = {}) {
    if (!deltas || typeof deltas !== 'object') return;
    let changed = false;
    for (const [stat, delta] of Object.entries(deltas)) {
      if (typeof delta === 'number' && !Number.isNaN(delta) && delta !== 0) {
        this.state.stats[stat] = (this.state.stats[stat] || 0) + delta;
        changed = true;
      }
    }
    if (changed) this.save();
  }

  getStats() {
    return { ...this.state.stats };
  }

  isStoryCompleted(storyId) {
    return this.state.completedStories.includes(storyId);
  }

  getCompletedStories() {
    return [...this.state.completedStories];
  }

  markStoryCompleted(story, logEntryText) {
    if (!story || !story.id) return false;
    const alreadyDone = this.isStoryCompleted(story.id);
    if (!alreadyDone) {
      this.state.completedStories.push(story.id);
    }

    const entryText =
      typeof logEntryText === 'string' && logEntryText.trim()
        ? logEntryText.trim()
        : `Completed dispatch incident: ${story.title || story.id}.`;

    const existingIdx = this.state.caseLog.findIndex((item) => item.storyId === story.id);
    const record = {
      storyId: story.id,
      title: story.title || story.id,
      pinLabel: story.mapPin?.label || 'DISPATCH',
      entry: entryText,
      order: existingIdx >= 0 ? this.state.caseLog[existingIdx].order : this.state.caseLog.length + 1,
    };

    if (existingIdx >= 0) {
      this.state.caseLog[existingIdx] = record;
    } else {
      this.state.caseLog.push(record);
    }

    this.save();
    return !alreadyDone;
  }

  getCaseLog() {
    return [...this.state.caseLog];
  }

  isMuted() {
    return Boolean(this.state.muted);
  }

  setMuted(muted) {
    this.state.muted = Boolean(muted);
    this.save();
  }
}

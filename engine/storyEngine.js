/**
 * engine/storyEngine.js
 * Traverses modular story nodes, evaluates conditional branches and flags,
 * manages multi-page linear dialogue, and schedules newly unlocked stories.
 */

export class StoryEngine {
  constructor({ world, characters, stories, stateManager, callbacks = {} }) {
    this.world = world || {};
    this.characters = characters || {};
    this.stories = stories || [];
    this.state = stateManager;
    this.callbacks = callbacks;

    this.activeSession = null; // { story, nodeId, node, pageIndex, pages, buttonA, buttonB }
    this.knownUnlockedIds = new Set();
    this.scheduledAutoIds = new Set();
    this.pendingAutoQueue = [];
    this.autoTimers = new Map();
  }

  init() {
    this.evaluateUnlocks({ initialBoot: true });
    this._emitSession();
  }

  dispose() {
    for (const timer of this.autoTimers.values()) {
      clearTimeout(timer);
    }
    this.autoTimers.clear();
  }

  resetRuntime() {
    this.dispose();
    this.activeSession = null;
    this.knownUnlockedIds.clear();
    this.scheduledAutoIds.clear();
    this.pendingAutoQueue = [];
    this.evaluateUnlocks({ initialBoot: true });
    this._emitSession();
  }

  getStoryById(storyId) {
    return this.stories.find((s) => s.id === storyId) || null;
  }

  isStoryUnlocked(story) {
    if (!story) return false;
    const req = story.trigger?.requiresFlags || [];
    const forb = story.trigger?.forbidsFlags || [];
    return this.state.satisfiesConditions(req, forb);
  }

  getStoryRuntimeStatus(story) {
    if (!story) return 'locked';
    if (this.state.isStoryCompleted(story.id)) return 'completed';
    if (this.isStoryUnlocked(story)) return 'active';
    return 'locked';
  }

  getStoryStates() {
    return this.stories.map((story) => {
      const status = this.getStoryRuntimeStatus(story);
      const isCurrentCall = this.activeSession?.story?.id === story.id;
      const isRinging =
        isCurrentCall &&
        String(this.activeSession?.node?.status || '')
          .toUpperCase()
          .includes('INCOMING');
      const isQueued = this.pendingAutoQueue.includes(story.id) || this.autoTimers.has(story.id);
      return {
        story,
        status,
        isCurrentCall,
        isRinging,
        isQueued,
      };
    });
  }

  evaluateUnlocks({ initialBoot = false } = {}) {
    const newlyUnlocked = [];

    for (const story of this.stories) {
      const status = this.getStoryRuntimeStatus(story);

      // Cancel pending auto-trigger if story became forbidden or completed
      if (status !== 'active') {
        if (this.autoTimers.has(story.id)) {
          clearTimeout(this.autoTimers.get(story.id));
          this.autoTimers.delete(story.id);
        }
        this.pendingAutoQueue = this.pendingAutoQueue.filter((id) => id !== story.id);
        if (status === 'completed') {
          this.knownUnlockedIds.add(story.id);
        }
        continue;
      }

      if (!this.knownUnlockedIds.has(story.id)) {
        this.knownUnlockedIds.add(story.id);
        if (!initialBoot) {
          newlyUnlocked.push(story);
        }
      }

      if (story.trigger?.type === 'auto' && !this.scheduledAutoIds.has(story.id)) {
        this.scheduledAutoIds.add(story.id);
        const delayMs = Math.max(0, Number(story.trigger.delaySeconds ?? 1.5) * 1000);
        const timer = setTimeout(() => {
          this.autoTimers.delete(story.id);
          this._triggerOrQueueAutoStory(story.id);
        }, delayMs);
        this.autoTimers.set(story.id, timer);
      }
    }

    if (newlyUnlocked.length > 0 && this.callbacks.onLeadsUnlocked) {
      this.callbacks.onLeadsUnlocked(newlyUnlocked);
    }
    if (this.callbacks.onWorldUpdate) {
      this.callbacks.onWorldUpdate(this.getStoryStates());
    }
  }

  _triggerOrQueueAutoStory(storyId) {
    const story = this.getStoryById(storyId);
    if (!story || this.getStoryRuntimeStatus(story) !== 'active') return;

    if (this.activeSession) {
      if (!this.pendingAutoQueue.includes(storyId) && this.activeSession.story.id !== storyId) {
        this.pendingAutoQueue.push(storyId);
        if (this.callbacks.onWorldUpdate) {
          this.callbacks.onWorldUpdate(this.getStoryStates());
        }
      }
      return;
    }
    this.startStory(storyId);
  }

  _drainAutoQueueSoon() {
    while (this.pendingAutoQueue.length > 0) {
      const nextId = this.pendingAutoQueue.shift();
      const nextStory = this.getStoryById(nextId);
      if (nextStory && this.getStoryRuntimeStatus(nextStory) === 'active') {
        const timer = setTimeout(() => {
          this.autoTimers.delete(nextId);
          if (!this.activeSession && this.getStoryRuntimeStatus(nextStory) === 'active') {
            this.startStory(nextId);
          } else if (this.getStoryRuntimeStatus(nextStory) === 'active') {
            this.pendingAutoQueue.unshift(nextId);
          }
        }, 900);
        this.autoTimers.set(nextId, timer);
        break;
      }
    }
  }

  startStory(storyId, { force = false } = {}) {
    const story = this.getStoryById(storyId);
    if (!story) return false;

    const status = this.getStoryRuntimeStatus(story);
    if (!force && status === 'locked') return false;

    // Clear any pending auto timer for this story since player opened it directly
    if (this.autoTimers.has(storyId)) {
      clearTimeout(this.autoTimers.get(storyId));
      this.autoTimers.delete(storyId);
    }
    this.pendingAutoQueue = this.pendingAutoQueue.filter((id) => id !== storyId);

    const entryNodeId = this._resolveStartNode(story);
    this._enterNode(story, entryNodeId, 0);
    return true;
  }

  _resolveStartNode(story) {
    if (Array.isArray(story.conditionalStart)) {
      const matched = this._matchBranchList(story.conditionalStart);
      if (matched !== undefined) return matched;
    }
    return story.startNode;
  }

  _matchBranchList(rules) {
    if (!Array.isArray(rules)) return undefined;
    for (const rule of rules) {
      if (!rule || typeof rule !== 'object') continue;
      if (rule.next === undefined) continue;
      const req = rule.requiresFlags || rule.ifFlags || [];
      const forb = rule.forbidsFlags || [];
      if (this.state.satisfiesConditions(req, forb)) {
        return rule.next;
      }
    }
    return undefined;
  }

  _resolveTarget(obj) {
    if (!obj || typeof obj !== 'object') return null;
    const fromCond = this._matchBranchList(obj.conditionalNext);
    if (fromCond !== undefined) return fromCond;
    const fromBranches = this._matchBranchList(obj.branches);
    if (fromBranches !== undefined) return fromBranches;
    return obj.next ?? null;
  }

  _resolveText(node) {
    if (Array.isArray(node.conditionalText)) {
      for (const variant of node.conditionalText) {
        const req = variant.requiresFlags || variant.ifFlags || [];
        const forb = variant.forbidsFlags || [];
        if (variant.text && this.state.satisfiesConditions(req, forb)) {
          return Array.isArray(variant.text) ? variant.text : [String(variant.text)];
        }
      }
    }
    if (Array.isArray(node.text)) {
      return node.text.map((t) => String(t));
    }
    return [String(node.text || '')];
  }

  _resolveLogEntry(story, node) {
    if (Array.isArray(node.conditionalLog)) {
      for (const item of node.conditionalLog) {
        const req = item.requiresFlags || item.ifFlags || [];
        const forb = item.forbidsFlags || [];
        if (item.logEntry && this.state.satisfiesConditions(req, forb)) {
          return item.logEntry;
        }
      }
    }
    return node.logEntry || `Completed dispatch incident: ${story.title}.`;
  }

  _resolveSingleButton(btnConfig) {
    if (!btnConfig || typeof btnConfig !== 'object') return null;
    const req = btnConfig.requiresFlags || btnConfig.ifFlags || [];
    const forb = btnConfig.forbidsFlags || [];
    if (!this.state.satisfiesConditions(req, forb)) {
      return btnConfig.fallback ? this._resolveSingleButton(btnConfig.fallback) : null;
    }
    return btnConfig;
  }

  _resolveNodeButtons(node, pageIndex, pagesCount) {
    // Multi-page array stepping before presenting node's terminal buttons
    if (pageIndex < pagesCount - 1) {
      return {
        buttonA: { label: 'NEXT', _internalAction: 'nextPage' },
        buttonB: { label: 'SKIP', _internalAction: 'lastPage' },
      };
    }

    let btnA = this._resolveSingleButton(node.buttonA);
    let btnB = this._resolveSingleButton(node.buttonB);

    // Multi-page linear node support: "next" set on node without explicit choice buttons
    const nodeNext = this._resolveTarget(node);
    if (!btnA && !btnB) {
      if (nodeNext) {
        btnA = { label: node.nextLabel || 'NEXT', next: nodeNext };
        btnB = node.skipTo
          ? { label: node.skipLabel || 'SKIP', next: node.skipTo }
          : { label: node.skipLabel || 'HANG UP', action: 'hangUp', next: null };
      } else {
        btnA = { label: 'CLOSE', next: null };
        btnB = { label: 'LOG', action: 'openLog', next: null };
      }
    }

    return { buttonA: btnA, buttonB: btnB };
  }

  _enterNode(story, nodeId, pageIndex = 0, redirectDepth = 0) {
    if (!nodeId) {
      this.closeSession();
      return;
    }

    const node = story.nodes?.[nodeId];
    if (!node) {
      this.closeSession();
      return;
    }

    if (pageIndex === 0) {
      if (node.clearFlags) this.state.clearFlags(node.clearFlags);
      if (node.setFlags) this.state.setFlags(node.setFlags);
      if (node.addStats) this.state.addStats(node.addStats);

      // Support pure conditional router nodes in JSON
      if (node.autoRedirect && redirectDepth < 10) {
        const target = this._resolveTarget(node);
        this._enterNode(story, target, 0, redirectDepth + 1);
        return;
      }

      if (node.completeStory) {
        const logText = this._resolveLogEntry(story, node);
        const newlyCompleted = this.state.markStoryCompleted(story, logText);
        if (newlyCompleted && this.callbacks.onStoryCompleted) {
          this.callbacks.onStoryCompleted(story, logText);
        }
        this.evaluateUnlocks({ initialBoot: false });
      }
    }

    const pages = this._resolveText(node);
    const clampedPage = Math.max(0, Math.min(pageIndex, pages.length - 1));
    const { buttonA, buttonB } = this._resolveNodeButtons(node, clampedPage, pages.length);

    this.activeSession = {
      story,
      nodeId,
      node,
      pages,
      pageIndex: clampedPage,
      buttonA,
      buttonB,
    };

    this._emitSession();
  }

  closeSession() {
    this.activeSession = null;
    this._emitSession();
    this._drainAutoQueueSoon();
  }

  pressButton(slot = 'A') {
    if (!this.activeSession) {
      // Standby shortcuts on the handheld
      if (slot === 'A') {
        if (this.pendingAutoQueue.length > 0) {
          const nextId = this.pendingAutoQueue.shift();
          this.startStory(nextId);
        } else if (this.callbacks.onAction) {
          this.callbacks.onAction('openLog');
        }
      } else if (slot === 'B' && this.callbacks.onAction) {
        this.callbacks.onAction('toggleMute');
      }
      return;
    }

    const btn = slot === 'A' ? this.activeSession.buttonA : this.activeSession.buttonB;
    if (!btn) return;

    const { story, nodeId, pageIndex, pages } = this.activeSession;

    if (btn._internalAction === 'nextPage') {
      this._enterNode(story, nodeId, pageIndex + 1);
      return;
    }
    if (btn._internalAction === 'lastPage') {
      this._enterNode(story, nodeId, pages.length - 1);
      return;
    }

    if (btn.clearFlags) this.state.clearFlags(btn.clearFlags);
    if (btn.setFlags) this.state.setFlags(btn.setFlags);
    if (btn.addStats) this.state.addStats(btn.addStats);

    // Re-check unlocks whenever button choices mutate flags
    if (btn.setFlags || btn.clearFlags) {
      this.evaluateUnlocks({ initialBoot: false });
    }

    if (btn.action) {
      if (btn.action === 'hangUp' || btn.action === 'closeCall') {
        this.closeSession();
        return;
      }
      if (this.callbacks.onAction) {
        this.callbacks.onAction(btn.action);
      }
      if (btn.next === undefined) {
        return;
      }
    }

    const nextNodeId = this._resolveTarget(btn);
    if (nextNodeId) {
      this._enterNode(story, nextNodeId, 0);
    } else {
      this.closeSession();
    }
  }

  getSessionView() {
    if (!this.activeSession) {
      const hasQueued = this.pendingAutoQueue.length > 0;
      const activeLeads = this.getStoryStates().filter((s) => s.status === 'active').length;
      return {
        mode: 'standby',
        status: 'STANDBY',
        substatus: activeLeads > 0 ? `${activeLeads} ACTIVE LEAD${activeLeads > 1 ? 'S' : ''}` : 'ALL CLEAR',
        speakerId: null,
        character: null,
        speakerName: this.world.dispatcherTitle || 'DISPATCH UNIT 01',
        speakerRole: this.world.agencyName || 'COASTAL MUNICIPAL COMM',
        text:
          this.world.standbyText ||
          'CHANNELS OPEN. CLICK A PULSING MAP PIN TO INVESTIGATE OR AWAIT INCOMING CALL.',
        isRinging: false,
        buttonA: { label: hasQueued ? 'NEXT CALL' : 'CASE LOG', enabled: true },
        buttonB: { label: this.state.isMuted() ? 'UNMUTE' : 'MUTE SFX', enabled: true },
      };
    }

    const { story, node, pages, pageIndex, buttonA, buttonB } = this.activeSession;
    const character = this.characters[node.speaker] || {
      name: String(node.speaker || 'UNKNOWN').toUpperCase(),
      role: 'UNVERIFIED SIGNAL',
      voicePitch: 210,
      avatarSeed: {},
    };
    const statusText = String(node.status || 'CONNECTED').toUpperCase();
    const isRinging = statusText.includes('INCOMING');
    const pageTag = pages.length > 1 ? ` [${pageIndex + 1}/${pages.length}]` : '';

    return {
      mode: isRinging ? 'ringing' : 'call',
      storyId: story.id,
      nodeId: this.activeSession.nodeId,
      status: statusText,
      substatus: isRinging ? 'CALLING...' : `${story.mapPin?.label || 'CH.04'}${pageTag}`,
      speakerId: node.speaker,
      character,
      speakerName: character.name,
      speakerRole: character.role || 'CONTACT',
      text: pages[pageIndex] || '',
      isRinging,
      buttonA: buttonA ? { label: buttonA.label, enabled: true } : { label: '---', enabled: false },
      buttonB: buttonB ? { label: buttonB.label, enabled: true } : { label: '---', enabled: false },
    };
  }

  _emitSession() {
    if (this.callbacks.onSessionUpdate) {
      this.callbacks.onSessionUpdate(this.getSessionView());
    }
    if (this.callbacks.onWorldUpdate) {
      this.callbacks.onWorldUpdate(this.getStoryStates());
    }
  }
}

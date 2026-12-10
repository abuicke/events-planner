/**
 * engine/audio.js
 * Zero-asset 8-bit Web Audio API synthesizer.
 * Respects browser autoplay policies (instantiates AudioContext only on user gesture)
 * and the HUD mute toggle.
 */

export class RetroAudio {
  constructor(initialMuted = false) {
    this.ctx = null;
    this.muted = Boolean(initialMuted);
    this.unlocked = false;
    this.ringing = false;
    this.ringTimer = null;
    this.lastBlipAt = 0;
  }

  unlock() {
    if (this.unlocked && this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      this.ctx = new AudioCtx();
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      this.unlocked = true;
      if (this.ringing && !this.muted && !this.ringTimer) {
        this._scheduleRingLoop();
      }
    } catch {
      // Ignore audio hardware initialization restrictions
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted) {
      this._clearRingLoop();
    } else if (this.ringing && this.unlocked) {
      this._scheduleRingLoop();
    }
  }

  isMuted() {
    return this.muted;
  }

  _canPlay() {
    return Boolean(this.unlocked && this.ctx && !this.muted && this.ctx.state === 'running');
  }

  _tone({ freq = 440, type = 'square', duration = 0.06, delay = 0, volume = 0.08, slideTo = null }) {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  playButtonClick(which = 'A') {
    if (!this._canPlay()) return;
    if (which === 'A') {
      this._tone({ freq: 540, type: 'square', duration: 0.035, volume: 0.09 });
      this._tone({ freq: 820, type: 'square', duration: 0.045, delay: 0.03, volume: 0.08 });
    } else {
      this._tone({ freq: 420, type: 'square', duration: 0.035, volume: 0.09 });
      this._tone({ freq: 300, type: 'square', duration: 0.045, delay: 0.03, volume: 0.07 });
    }
  }

  playMapPinClick() {
    if (!this._canPlay()) return;
    this._tone({ freq: 660, type: 'square', duration: 0.04, volume: 0.07 });
    this._tone({ freq: 990, type: 'square', duration: 0.06, delay: 0.04, volume: 0.07 });
  }

  playTypewriterBlip(voicePitch = 210) {
    if (!this._canPlay()) return;
    const nowMs = performance.now();
    if (nowMs - this.lastBlipAt < 42) return;
    this.lastBlipAt = nowMs;
    const jitter = (Math.random() - 0.5) * 26;
    const freq = Math.max(95, Math.min(620, voicePitch + jitter));
    this._tone({
      freq,
      type: 'triangle',
      duration: 0.032,
      volume: 0.055,
    });
  }

  startRingtone() {
    this.ringing = true;
    if (!this.muted && this.unlocked && !this.ringTimer) {
      this._scheduleRingLoop();
    }
  }

  stopRingtone() {
    this.ringing = false;
    this._clearRingLoop();
  }

  _clearRingLoop() {
    if (this.ringTimer) {
      clearInterval(this.ringTimer);
      this.ringTimer = null;
    }
  }

  _playRingBurst() {
    if (!this._canPlay() || !this.ringing) return;
    // Retro dual-burst 8-bit communicator trill
    for (let burst = 0; burst < 2; burst++) {
      const baseDelay = burst * 0.24;
      for (let i = 0; i < 4; i++) {
        this._tone({
          freq: i % 2 === 0 ? 880 : 1174,
          type: 'square',
          duration: 0.042,
          delay: baseDelay + i * 0.045,
          volume: 0.06,
        });
      }
    }
  }

  _scheduleRingLoop() {
    this._clearRingLoop();
    this._playRingBurst();
    this.ringTimer = setInterval(() => {
      if (!this.ringing || this.muted) {
        this._clearRingLoop();
        return;
      }
      this._playRingBurst();
    }, 1550);
  }

  playUnlockChime() {
    if (!this._canPlay()) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this._tone({
        freq,
        type: 'square',
        duration: 0.08,
        delay: idx * 0.065,
        volume: 0.07,
      });
    });
  }

  playCompleteChime() {
    if (!this._canPlay()) return;
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((freq, idx) => {
      this._tone({
        freq,
        type: 'triangle',
        duration: idx === 3 ? 0.16 : 0.075,
        delay: idx * 0.07,
        volume: 0.085,
      });
    });
  }

  playCopyBeep() {
    if (!this._canPlay()) return;
    this._tone({ freq: 1040, type: 'square', duration: 0.05, volume: 0.06 });
  }
}

/**
 * engine/handheldUI.js
 * Renders the bottom-right 8-bit curved lime-green handheld device:
 *  - Pixel-art boomerang casing with Bayer dithering, telescoping antenna,
 *    recessed LCD bezel, and two angled tactile red oval buttons.
 *  - Dynamic backlit monochrome green LCD readout with scanlines, animated
 *    waveform bars, scrollable typewriter text, and character portraits
 *    (custom PNG with automatic crisp 8-bit avatarSeed fallback).
 */

const CASING_W = 300;
const CASING_H = 220;

const BAYER2 = [
  [0, 2],
  [3, 1],
];

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay + 1e-9)));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function sdRoundedBox(px, py, cx, cy, hx, hy, r) {
  const qx = Math.abs(px - cx) - hx + r;
  const qy = Math.abs(py - cy) - hy + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function smin(a, b, k = 18) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function hexToRgb(hex, fallback = [180, 180, 160]) {
  if (typeof hex !== 'string' || !hex.startsWith('#') || hex.length < 7) return fallback;
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function shadeHex(hex, factor) {
  const [r, g, b] = hexToRgb(hex);
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${clamp(r * factor)}, ${clamp(g * factor)}, ${clamp(b * factor)})`;
}

export class HandheldUI {
  constructor({ audio, onPressButton }) {
    this.audio = audio;
    this.onPressButton = onPressButton;

    this.deviceEl = document.getElementById('handheld-device');
    this.casingCanvas = document.getElementById('handheld-casing-canvas');
    this.casingCtx = this.casingCanvas.getContext('2d');

    this.portraitCanvas = document.getElementById('lcd-portrait-canvas');
    this.portraitCtx = this.portraitCanvas.getContext('2d');

    this.waveCanvas = document.getElementById('lcd-wave-canvas');
    this.waveCtx = this.waveCanvas.getContext('2d');

    this.statusEl = document.getElementById('lcd-status');
    this.substatusEl = document.getElementById('lcd-substatus');
    this.roleEl = document.getElementById('lcd-speaker-role');
    this.nameEl = document.getElementById('lcd-speaker-name');
    this.dialogueEl = document.getElementById('lcd-dialogue');

    this.chipAEl = document.getElementById('lcd-action-a');
    this.chipBEl = document.getElementById('lcd-action-b');
    this.labelAEl = document.getElementById('lcd-label-a');
    this.labelBEl = document.getElementById('lcd-label-b');

    this.btnAEl = document.getElementById('handheld-btn-a');
    this.btnBEl = document.getElementById('handheld-btn-b');

    // Offscreen static shell canvas (body without antenna flash or button press)
    this.shellCanvas = document.createElement('canvas');
    this.shellCanvas.width = CASING_W;
    this.shellCanvas.height = CASING_H;

    this.portraitCache = new Map(); // path -> { status: 'loading'|'ok'|'error', img }

    this.pressedA = false;
    this.pressedB = false;
    this.isRinging = false;

    // Typewriter state
    this.currentView = null;
    this.fullText = '';
    this.visibleChars = 0;
    this.lastCharTime = 0;
    this.isTyping = false;

    this._buildStaticPixelShell();
    this._bindInteractions();
  }

  _bindInteractions() {
    const triggerSlot = (slot) => {
      this.audio?.unlock();
      this.triggerButtonPressVisual(slot);
      this.audio?.playButtonClick(slot);
      this.onPressButton?.(slot);
    };

    this.btnAEl?.addEventListener('click', (e) => {
      e.stopPropagation();
      triggerSlot('A');
    });

    this.btnBEl?.addEventListener('click', (e) => {
      e.stopPropagation();
      triggerSlot('B');
    });

    this.chipAEl?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!this.chipAEl.disabled) triggerSlot('A');
    });

    this.chipBEl?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!this.chipBEl.disabled) triggerSlot('B');
    });

    // Clicking the dialogue box fast-forwards typewriter text
    this.dialogueEl?.addEventListener('click', () => {
      if (this.isTyping) {
        this.completeTypewriter();
      }
    });
  }

  triggerButtonPressVisual(slot) {
    if (slot === 'A') {
      this.pressedA = true;
      setTimeout(() => {
        this.pressedA = false;
      }, 140);
    } else {
      this.pressedB = true;
      setTimeout(() => {
        this.pressedB = false;
      }, 140);
    }
  }

  isTypewriterActive() {
    return this.isTyping;
  }

  completeTypewriter() {
    if (!this.isTyping) return;
    this.visibleChars = this.fullText.length;
    this.isTyping = false;
    if (this.dialogueEl) {
      this.dialogueEl.textContent = this.fullText;
    }
  }

  setSessionView(view) {
    const prevKey = this.currentView
      ? `${this.currentView.mode}:${this.currentView.storyId || ''}:${this.currentView.nodeId || ''}:${this.currentView.substatus || ''}:${this.currentView.text}`
      : '';
    const nextKey = `${view.mode}:${view.storyId || ''}:${view.nodeId || ''}:${view.substatus || ''}:${view.text}`;

    this.currentView = view;
    this.isRinging = Boolean(view.isRinging);
    this.deviceEl?.classList.toggle('ringing', this.isRinging);

    if (this.isRinging) {
      this.audio?.startRingtone();
    } else {
      this.audio?.stopRingtone();
    }

    if (this.statusEl) this.statusEl.textContent = view.status || 'STANDBY';
    if (this.substatusEl) this.substatusEl.textContent = view.substatus || '';
    if (this.roleEl) this.roleEl.textContent = view.speakerRole || '';
    if (this.nameEl) this.nameEl.textContent = view.speakerName || '';

    if (this.labelAEl) this.labelAEl.textContent = view.buttonA?.label || '---';
    if (this.labelBEl) this.labelBEl.textContent = view.buttonB?.label || '---';
    if (this.chipAEl) this.chipAEl.disabled = !view.buttonA?.enabled;
    if (this.chipBEl) this.chipBEl.disabled = !view.buttonB?.enabled;
    if (this.btnAEl) {
      this.btnAEl.title = `Button A: ${view.buttonA?.label || '---'} (1 / A / Enter)`;
      this.btnAEl.disabled = !view.buttonA?.enabled;
    }
    if (this.btnBEl) {
      this.btnBEl.title = `Button B: ${view.buttonB?.label || '---'} (2 / B / Esc)`;
      this.btnBEl.disabled = !view.buttonB?.enabled;
    }

    // Ensure custom character portrait starts loading if specified
    const portraitPath = view.character?.portrait;
    if (typeof portraitPath === 'string' && portraitPath.trim()) {
      this._ensurePortraitLoaded(portraitPath.trim());
    }

    if (prevKey !== nextKey) {
      this.fullText = view.text || '';
      if (view.mode === 'standby') {
        this.visibleChars = this.fullText.length;
        this.isTyping = false;
        if (this.dialogueEl) this.dialogueEl.textContent = this.fullText;
      } else {
        this.visibleChars = 0;
        this.isTyping = this.fullText.length > 0;
        this.lastCharTime = performance.now();
        if (this.dialogueEl) {
          this.dialogueEl.textContent = '';
          this.dialogueEl.scrollTop = 0;
        }
      }
    }
  }

  _ensurePortraitLoaded(path) {
    if (this.portraitCache.has(path)) return;
    const entry = { status: 'loading', img: new Image() };
    this.portraitCache.set(path, entry);
    entry.img.onload = () => {
      entry.status = 'ok';
    };
    entry.img.onerror = () => {
      entry.status = 'error';
    };
    entry.img.src = path;
  }

  // =========================================================================
  // PIXEL-ART BOOMERANG CASING & ANTENNA (300x220 NATIVE PIXELS)
  // =========================================================================
  _casingSdf(x, y) {
    // 1. Main horizontal rounded LCD body
    const upperBody = sdRoundedBox(x, y, 147, 112, 139, 46, 36);
    // 2. Top-left molded bumper ridge (matching reference image)
    const topRidge = sdRoundedBox(x, y, 86, 65, 42, 7, 4);
    // 3. Ergonomic angled right handgrip lobe
    const gripLobe = sdSegment(x, y, 245, 106, 245, 178) - 41.5;

    const combined = smin(upperBody, gripLobe, 20);
    return Math.min(combined, topRidge);
  }

  _buildStaticPixelShell() {
    const ctx = this.shellCanvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    // 1. Telescoping angled grey metallic antenna (top-right shoulder)
    const ax0 = 244;
    const ay0 = 72;
    const ax1 = 267;
    const ay1 = 9;
    const steps = 66;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const px = Math.round(ax0 + (ax1 - ax0) * t);
      const py = Math.round(ay0 + (ay1 - ay0) * t);
      const w = t < 0.35 ? 6 : 5;
      ctx.fillStyle = '#151b12';
      ctx.fillRect(px - 2, py - 1, w + 2, 3);
      ctx.fillStyle = '#c4ced6';
      ctx.fillRect(px - 1, py, 2, 2);
      ctx.fillStyle = '#8b96a0';
      ctx.fillRect(px + 1, py, w - 3, 2);
      ctx.fillStyle = '#58626b';
      ctx.fillRect(px + w - 2, py, 1, 2);
    }
    // Base grommet collar & antenna T-cap
    ctx.fillStyle = '#151b12';
    ctx.fillRect(239, 64, 12, 7);
    ctx.fillStyle = '#4e5861';
    ctx.fillRect(240, 65, 10, 5);

    ctx.fillStyle = '#151b12';
    ctx.fillRect(261, 5, 13, 5);
    ctx.fillStyle = '#aeb8c2';
    ctx.fillRect(262, 6, 11, 3);
    ctx.fillStyle = '#e2ebf2';
    ctx.fillRect(263, 6, 5, 1);

    // 2. Rasterize curved lime-green boomerang shell with Bayer pixel dithering
    const imgData = ctx.getImageData(0, 0, CASING_W, CASING_H);
    const data = imgData.data;

    for (let y = 52; y < CASING_H; y++) {
      for (let x = 0; x < CASING_W; x++) {
        const d = this._casingSdf(x, y);
        if (d > 0) continue;

        const p = (y * CASING_W + x) * 4;
        const bayer = BAYER2[y & 1][x & 1];

        // Crisp 2.4px dark pixel outline
        if (d > -2.5) {
          data[p] = 20;
          data[p + 1] = 26;
          data[p + 2] = 16;
          data[p + 3] = 255;
          continue;
        }

        // Directional surface normal via finite difference for pixel bevel lighting
        const nx = this._casingSdf(x + 1, y) - this._casingSdf(x - 1, y);
        const ny = this._casingSdf(x, y + 1) - this._casingSdf(x, y - 1);
        const light = (-nx * 0.55 - ny * 0.82);

        let rgb;
        // Specular highlight arc on upper-left nose & top bevel
        if (d > -9 && d < -3.8 && light > 0.72 && x < 245) {
          rgb = d > -6.5 && x < 70 ? [232, 248, 156] : [196, 232, 104];
        } else if (d > -6 && light < -0.55) {
          // Deep underside rim shadow
          rgb = bayer < 2 ? [88, 120, 28] : [104, 138, 36];
        } else if (d > -13 && light < -0.25) {
          // Bayer-dithered lower bevel shadow
          rgb = bayer < 2 ? [120, 160, 44] : [146, 188, 58];
        } else if (y < 80 || (x < 34 && y < 126)) {
          // Lit upper lime shelf
          rgb = bayer === 0 ? [182, 220, 86] : [166, 206, 72];
        } else {
          // Rich classic handheld lime-green midtone
          rgb = bayer === 3 ? [146, 188, 58] : [158, 200, 68];
        }

        data[p] = rgb[0];
        data[p + 1] = rgb[1];
        data[p + 2] = rgb[2];
        data[p + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);

    // 3. Recessed Dark-Green LCD Bezel (outer 25..217, 73..153; inner screen 28..214, 76..150)
    // Outer bevel highlight on bottom/right of bezel cutout
    ctx.fillStyle = '#6f9628';
    ctx.fillRect(24, 72, 194, 2);
    ctx.fillRect(24, 72, 2, 82);
    ctx.fillStyle = '#c2e66a';
    ctx.fillRect(25, 153, 193, 2);
    ctx.fillRect(217, 73, 2, 81);

    // Dark bezel frame
    ctx.fillStyle = '#0d1c10';
    ctx.fillRect(25, 73, 192, 80);
    ctx.fillStyle = '#1b3620';
    ctx.fillRect(27, 75, 188, 76);
    ctx.fillStyle = '#132e1a';
    ctx.fillRect(28, 76, 186, 74);

    // Subtle speaker grille dots between LCD and grip buttons
    ctx.fillStyle = '#54731c';
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        ctx.fillRect(226 + col * 4, 96 + row * 5, 2, 2);
      }
    }
  }

  _drawAngledRedButton(ctx, cx, cy, pressed, labelChar) {
    const angle = (38 * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const rx = 16;
    const ry = 9.5;

    for (let dy = -18; dy <= 18; dy++) {
      for (let dx = -18; dx <= 18; dx++) {
        // Rotate into oval's local frame
        const lx = dx * cos + dy * sin;
        const ly = -dx * sin + dy * cos;

        // Outer dark socket rim
        const socketDist = (lx * lx) / ((rx + 2.2) * (rx + 2.2)) + (ly * ly) / ((ry + 2.2) * (ry + 2.2));
        if (socketDist > 1) continue;

        const px = cx + dx;
        const py = cy + dy;

        if (socketDist > 0.78) {
          ctx.fillStyle = dy > 2 ? '#b8de62' : '#182012';
          ctx.fillRect(px, py, 1, 1);
          continue;
        }

        // Shift cap down slightly when pressed
        const capY = pressed ? ly - 1.4 : ly + 0.4;
        const capX = pressed ? lx - 0.5 : lx + 0.3;
        const capDist = (capX * capX) / ((rx - 0.5) * (rx - 0.5)) + (capY * capY) / ((ry - 0.5) * (ry - 0.5));

        if (capDist > 1) {
          ctx.fillStyle = '#241010';
          ctx.fillRect(px, py, 1, 1);
        } else if (capY < -ry * 0.38 && Math.abs(capX) < rx * 0.55) {
          // Crisp pixel specular highlight bar
          ctx.fillStyle = pressed ? '#d94848' : '#ff8c8c';
          ctx.fillRect(px, py, 1, 1);
        } else if (capY < ry * 0.25) {
          ctx.fillStyle = pressed ? '#b52626' : '#e03e3e';
          ctx.fillRect(px, py, 1, 1);
        } else {
          ctx.fillStyle = pressed ? '#7d1717' : '#a82222';
          ctx.fillRect(px, py, 1, 1);
        }
      }
    }

    // Subtle dark embossed A / B letter on button surface
    ctx.fillStyle = pressed ? '#5e1010' : '#7a1515';
    const ox = pressed ? cx + 1 : cx;
    const oy = pressed ? cy + 1 : cy;
    if (labelChar === 'A') {
      ctx.fillRect(ox - 1, oy - 3, 3, 1);
      ctx.fillRect(ox - 2, oy - 2, 1, 5);
      ctx.fillRect(ox + 2, oy - 2, 1, 5);
      ctx.fillRect(ox - 1, oy, 3, 1);
    } else {
      ctx.fillRect(ox - 2, oy - 3, 4, 1);
      ctx.fillRect(ox - 2, oy - 2, 1, 5);
      ctx.fillRect(ox - 1, oy, 3, 1);
      ctx.fillRect(ox - 2, oy + 2, 4, 1);
      ctx.fillRect(ox + 2, oy - 2, 1, 2);
      ctx.fillRect(ox + 2, oy + 1, 1, 1);
    }
  }

  _renderCasing(timeMs) {
    const ctx = this.casingCtx;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, CASING_W, CASING_H);
    ctx.drawImage(this.shellCanvas, 0, 0);

    // Flashing antenna tip & radio arcs on incoming call
    if (this.isRinging) {
      const blink = Math.floor(timeMs / 180) % 2 === 0;
      if (blink) {
        ctx.fillStyle = '#ff3b3b';
        ctx.fillRect(262, 5, 11, 4);
        ctx.fillStyle = '#ffe770';
        ctx.fillRect(264, 6, 6, 2);

        // Pixel signal wave brackets around antenna tip
        ctx.fillStyle = '#d8ff7a';
        ctx.fillRect(255, 4, 2, 6);
        ctx.fillRect(251, 2, 2, 10);
        ctx.fillRect(278, 4, 2, 6);
        ctx.fillRect(282, 2, 2, 10);
      }
    }

    // Two angled red oval hardware buttons
    this._drawAngledRedButton(ctx, 250, 148, this.pressedA, 'A');
    this._drawAngledRedButton(ctx, 238, 182, this.pressedB, 'B');
  }

  // =========================================================================
  // LCD PORTRAIT (CUSTOM PNG + AUTOMATIC 8-BIT AVATARSEED FALLBACK)
  // =========================================================================
  _renderPortrait(timeMs) {
    const ctx = this.portraitCtx;
    const W = 48;
    const H = 48;
    ctx.imageSmoothingEnabled = false;

    if (!this.currentView || this.currentView.mode === 'standby' || !this.currentView.character) {
      this._drawStandbyRadarPortrait(ctx, W, H, timeMs);
      return;
    }

    const ch = this.currentView.character;
    const portraitPath = typeof ch.portrait === 'string' ? ch.portrait.trim() : '';
    if (portraitPath) {
      const cached = this.portraitCache.get(portraitPath);
      if (cached && cached.status === 'ok') {
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(cached.img, 0, 0, W, H);
        return;
      }
    }

    // Automatic crisp 8-bit procedural fallback portrait from avatarSeed
    this._drawProceduralAvatar(ctx, ch.avatarSeed || {}, timeMs);
  }

  _drawStandbyRadarPortrait(ctx, W, H, timeMs) {
    ctx.fillStyle = '#14331c';
    ctx.fillRect(0, 0, W, H);

    // Subtle radar grid
    ctx.fillStyle = '#1f4d2a';
    for (let i = 8; i < W; i += 8) {
      ctx.fillRect(i, 0, 1, H);
      ctx.fillRect(0, i, W, 1);
    }

    // Radar circle & sweeping beam
    ctx.strokeStyle = '#5ca844';
    ctx.lineWidth = 1;
    ctx.strokeRect(8, 8, 32, 32);
    ctx.strokeRect(15, 15, 18, 18);

    const angle = (timeMs * 0.0022) % (Math.PI * 2);
    const rx = Math.round(24 + Math.cos(angle) * 14);
    const ry = Math.round(24 + Math.sin(angle) * 14);
    ctx.strokeStyle = '#b4f272';
    ctx.beginPath();
    ctx.moveTo(24, 24);
    ctx.lineTo(rx, ry);
    ctx.stroke();

    // Blinking harbor blip
    if (Math.floor(timeMs / 400) % 2 === 0) {
      ctx.fillStyle = '#d4ff88';
      ctx.fillRect(29, 17, 3, 3);
    }
    ctx.fillStyle = '#9ee35f';
    ctx.fillRect(23, 23, 2, 2);
  }

  _drawProceduralAvatar(ctx, seed, timeMs) {
    const skin = seed.skin || '#c98e63';
    const skinHi = shadeHex(skin, 1.1);
    const skinSh = shadeHex(skin, 0.82);
    const hair = seed.hair || '#262428';
    const shirt = seed.shirt || '#2f6b5e';
    const shirtHi = shadeHex(shirt, 1.14);
    const shirtSh = shadeHex(shirt, 0.78);
    const bg = seed.background || '#d6d2b8';
    const accessory = String(seed.accessory || 'none').toLowerCase();
    const outline = '#181e1a';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 48, 48);

    // Dithered top backdrop
    ctx.fillStyle = '#e5e1c8';
    for (let y = 0; y < 12; y += 2) {
      for (let x = (y / 2) % 2; x < 48; x += 2) {
        ctx.fillRect(x, y, 1, 1);
      }
    }

    // Shoulders & uniform
    ctx.fillStyle = outline;
    ctx.fillRect(8, 37, 32, 11);
    ctx.fillStyle = shirt;
    ctx.fillRect(9, 38, 30, 10);
    ctx.fillStyle = shirtHi;
    ctx.fillRect(9, 38, 13, 10);
    ctx.fillStyle = shirtSh;
    ctx.fillRect(27, 39, 12, 9);

    // Collar
    ctx.fillStyle = '#ece8d8';
    ctx.fillRect(20, 37, 8, 4);

    // Neck & Ears
    ctx.fillStyle = outline;
    ctx.fillRect(19, 31, 10, 7);
    ctx.fillStyle = skinSh;
    ctx.fillRect(20, 32, 8, 5);
    ctx.fillStyle = outline;
    ctx.fillRect(12, 20, 3, 6);
    ctx.fillRect(33, 20, 3, 6);
    ctx.fillStyle = skinSh;
    ctx.fillRect(13, 21, 2, 4);
    ctx.fillRect(33, 21, 2, 4);

    // Head
    ctx.fillStyle = outline;
    ctx.fillRect(15, 11, 18, 21);
    ctx.fillRect(14, 13, 20, 16);
    ctx.fillStyle = skin;
    ctx.fillRect(16, 12, 16, 19);
    ctx.fillRect(15, 14, 18, 14);
    ctx.fillStyle = skinSh;
    ctx.fillRect(26, 13, 7, 16);
    ctx.fillStyle = skinHi;
    ctx.fillRect(16, 13, 4, 11);

    // Hair base
    ctx.fillStyle = outline;
    ctx.fillRect(14, 9, 20, 5);
    ctx.fillStyle = hair;
    ctx.fillRect(15, 10, 18, 4);
    ctx.fillRect(14, 13, 2, 6);
    ctx.fillRect(32, 13, 2, 6);

    // Eyebrows & Blinking Eyes
    ctx.fillStyle = hair;
    ctx.fillRect(17, 18, 5, 1);
    ctx.fillRect(26, 18, 5, 1);

    const isBlinking = Math.floor(timeMs / 160) % 23 === 0;
    if (isBlinking) {
      ctx.fillStyle = outline;
      ctx.fillRect(17, 21, 4, 1);
      ctx.fillRect(27, 21, 4, 1);
    } else {
      ctx.fillStyle = '#f4f4ec';
      ctx.fillRect(17, 20, 4, 3);
      ctx.fillRect(27, 20, 4, 3);
      ctx.fillStyle = '#182022';
      ctx.fillRect(19, 20, 2, 3);
      ctx.fillRect(28, 20, 2, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(19, 20, 1, 1);
      ctx.fillRect(28, 20, 1, 1);
    }

    // Nose & animated talking mouth
    ctx.fillStyle = skinSh;
    ctx.fillRect(23, 21, 2, 5);
    const mouthOpen = this.isTyping && Math.floor(timeMs / 95) % 2 === 0;
    ctx.fillStyle = '#5c3428';
    ctx.fillRect(20, 28, 8, mouthOpen ? 2 : 1);

    // Optional accessory from avatarSeed
    if (accessory === 'cap') {
      ctx.fillStyle = outline;
      ctx.fillRect(12, 6, 24, 8);
      ctx.fillStyle = '#254263';
      ctx.fillRect(13, 7, 22, 5);
      ctx.fillStyle = '#e0b03c';
      ctx.fillRect(13, 12, 22, 1);
    } else if (accessory === 'hardhat') {
      ctx.fillStyle = outline;
      ctx.fillRect(12, 6, 24, 8);
      ctx.fillStyle = '#ebb424';
      ctx.fillRect(13, 7, 22, 6);
      ctx.fillStyle = '#ffe270';
      ctx.fillRect(22, 7, 4, 6);
    } else if (accessory === 'glasses') {
      ctx.fillStyle = '#1c2226';
      ctx.fillRect(16, 19, 7, 1);
      ctx.fillRect(16, 23, 7, 1);
      ctx.fillRect(25, 19, 7, 1);
      ctx.fillRect(25, 23, 7, 1);
      ctx.fillRect(23, 20, 2, 1);
    } else if (accessory === 'headset') {
      // Tactical power-grid dispatcher headset + mic boom
      ctx.fillStyle = '#222a30';
      ctx.fillRect(13, 8, 22, 2);
      ctx.fillRect(11, 18, 3, 8);
      ctx.fillRect(34, 18, 3, 8);
      ctx.fillStyle = '#5ce1e6';
      ctx.fillRect(12, 20, 1, 4);
      ctx.fillRect(35, 20, 1, 4);
      ctx.fillStyle = '#222a30';
      ctx.fillRect(13, 25, 7, 1);
      ctx.fillRect(19, 26, 2, 2);
    }

    ctx.strokeStyle = '#3c4d3a';
    ctx.strokeRect(0.5, 0.5, 47, 47);
  }

  // =========================================================================
  // TYPEWRITER & WAVEFORM TICK
  // =========================================================================
  updateAndRender(timeMs) {
    // Advance typewriter
    if (this.isTyping && this.fullText) {
      const elapsed = timeMs - this.lastCharTime;
      const stepMs = 24;
      if (elapsed >= stepMs) {
        const addCount = Math.max(1, Math.floor(elapsed / stepMs));
        const prevChars = this.visibleChars;
        this.visibleChars = Math.min(this.fullText.length, this.visibleChars + addCount);
        this.lastCharTime = timeMs;

        const nextSlice = this.fullText.slice(0, this.visibleChars);
        if (this.dialogueEl) {
          this.dialogueEl.textContent = nextSlice;
          this.dialogueEl.scrollTop = this.dialogueEl.scrollHeight;
        }

        const latestChar = this.fullText[prevChars];
        if (latestChar && latestChar.trim()) {
          const pitch = this.currentView?.character?.voicePitch || 210;
          this.audio?.playTypewriterBlip(pitch);
        }

        if (this.visibleChars >= this.fullText.length) {
          this.isTyping = false;
        }
      }
    }

    this._renderCasing(timeMs);
    this._renderPortrait(timeMs);
    this._renderWaveform(timeMs);
  }

  _renderWaveform(timeMs) {
    const ctx = this.waveCtx;
    const W = this.waveCanvas.width;
    const H = this.waveCanvas.height;
    ctx.clearRect(0, 0, W, H);

    const activeAudio = this.isRinging || this.isTyping;
    const midY = Math.floor(H / 2);

    for (let x = 2; x < W - 2; x += 3) {
      let barH = 2;
      if (activeAudio) {
        const wave =
          Math.sin(timeMs * 0.018 + x * 0.45) * 0.5 +
          Math.cos(timeMs * 0.031 - x * 0.28) * 0.5;
        barH = Math.max(2, Math.min(H, Math.round(2 + Math.abs(wave) * (H - 2))));
      } else if (this.currentView?.mode === 'call') {
        barH = (x + Math.floor(timeMs / 260)) % 9 === 0 ? 4 : 2;
      }
      ctx.fillStyle = barH > 4 ? '#b6f274' : '#6cb543';
      ctx.fillRect(x, Math.round(midY - barH / 2), 2, barH);
    }
  }
}

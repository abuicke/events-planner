/**
 * engine/mapRenderer.js
 * Renders the full-screen 8-bit/16-bit isometric pixel-art Coastal City world map,
 * supports optional custom backgroundImage overrides from content/world.json,
 * animates water ripples, boats, road traffic, smokestacks, and renders interactive
 * normalized (0-1000) story map pins and debug crosshairs.
 */

const WORLD_W = 640;
const WORLD_H = 360;

// 2x2 Bayer matrix for crisp retro dithering
const BAYER2 = [
  [0, 2],
  [3, 1],
];

function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function distToPolyline(px, py, pts) {
  let minD = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = distToSegment(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (d < minD) minD = d;
  }
  return minD;
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

// Landmass polygons in 640x360 internal pixel coordinates
const CITY_PENINSULA = [
  [-10, 126],
  [38, 145],
  [84, 162],
  [120, 152],
  [164, 138],
  [198, 154],
  [244, 186],
  [275, 214],
  [292, 240],
  [324, 266],
  [364, 294],
  [330, 320],
  [296, 314],
  [260, 326],
  [215, 344],
  [180, 365],
  [-10, 365],
];

const NORTH_MAINLAND = [
  [124, -8],
  [376, -8],
  [372, 24],
  [355, 55],
  [362, 84],
  [374, 108],
  [345, 132],
  [306, 158],
  [264, 144],
  [242, 136],
  [205, 118],
  [175, 102],
  [196, 82],
  [178, 56],
  [148, 36],
  [120, 14],
];

const EAST_MAINLAND = [
  [398, -8],
  [650, -8],
  [650, 146],
  [624, 134],
  [592, 116],
  [552, 118],
  [512, 110],
  [468, 102],
  [432, 98],
  [398, 104],
  [384, 82],
  [376, 54],
  [392, 24],
];

// Sandy beach zones (polygons where coast is golden sand rather than vertical cliff/seawall)
const BEACH_ZONES = [
  // South palm cove beach
  [
    [166, 365],
    [214, 325],
    [275, 308],
    [304, 322],
    [225, 365],
  ],
  // Northwest cove beach
  [
    [152, 32],
    [192, 48],
    [206, 86],
    [168, 86],
  ],
  // East river-mouth curved sandy beach
  [
    [332, 126],
    [374, 104],
    [486, 96],
    [526, 115],
    [475, 126],
    [350, 148],
  ],
];

// Rocky high cliff coastlines (draws 3D vertical brown rock strata below green rim)
const CLIFF_SEGMENTS = [
  [
    [122, 12],
    [150, 36],
    [176, 54],
  ],
  [
    [195, 82],
    [176, 102],
    [206, 118],
  ],
  [
    [524, 112],
    [554, 118],
    [592, 116],
    [624, 134],
    [646, 144],
  ],
];

// Paved Harbor / Urban Gray Zones on City Peninsula & Industrial North
const URBAN_PAVED_ZONES = [
  // Downtown + Harbor + Industrial Dock apron
  [
    [82, 160],
    [166, 138],
    [204, 156],
    [364, 294],
    [326, 320],
    [282, 294],
    [226, 250],
    [146, 212],
  ],
  // North Power Plant industrial pad
  [
    [208, 92],
    [262, 76],
    [298, 104],
    [252, 134],
  ],
];

// Lush Park Blocks
const PARK_ZONES = [
  // Central City Park
  [
    [86, 254],
    [142, 226],
    [194, 252],
    [138, 280],
  ],
  // North Civic Hall Courtyard
  [
    [280, 68],
    [318, 50],
    [350, 66],
    [312, 84],
  ],
];

// Road network polylines in 640x360 pixel space
const ROAD_NETWORK = [
  // Peninsula main NW-SE arterial boulevards
  [[-4, 136], [136, 206], [286, 281], [336, 306]],
  [[-4, 178], [142, 251], [248, 304]],
  [[-4, 226], [138, 297], [194, 325]],
  [[-4, 274], [116, 334]],
  // Peninsula SW-NE cross avenues
  [[20, 328], [196, 240], [268, 204]],
  [[68, 344], [228, 264], [296, 230]],
  [[0, 294], [186, 201], [236, 176]],
  [[0, 246], [174, 159]],
  // Bridge connectors across central channel
  [[184, 171], [248, 139], [312, 107], [352, 87]],
  [[224, 198], [306, 157], [346, 126], [374, 108]],
  // Northern winding cliff highway & civic loop
  [[192, -4], [228, 18], [210, 42], [234, 68], [308, 105]],
  [[234, 68], [296, 37], [348, 63], [312, 84]],
  // East coastal bridge & Northeast suburban highway
  [[374, 108], [432, 96], [516, 54], [612, 6]],
  [[466, 79], [526, 109], [586, 79], [526, 49]],
  [[348, 63], [392, 66], [448, 38], [526, 49]],
];

export class MapRenderer {
  constructor(canvas, worldConfig = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.worldConfig = worldConfig;

    // Offscreen 640x360 pixel-art static terrain & city base canvas
    this.baseCanvas = document.createElement('canvas');
    this.baseCanvas.width = WORLD_W;
    this.baseCanvas.height = WORLD_H;
    this.baseCtx = this.baseCanvas.getContext('2d');

    // Frame buffer at 640x360 so animated sprites & water also stay pixel-aligned
    this.frameCanvas = document.createElement('canvas');
    this.frameCanvas.width = WORLD_W;
    this.frameCanvas.height = WORLD_H;
    this.frameCtx = this.frameCanvas.getContext('2d');

    this.customBgImage = null;
    this.customBgLoaded = false;

    this.terrainMask = new Uint8Array(WORLD_W * WORLD_H); // 0=water, 1=land, 2=beach
    this.storyStates = [];
    this.hoveredStoryId = null;
    this.cursorNorm = { x: 104, y: 87 };
    this.pinPickerActive = false;

    // Viewport transform state (supports drag-pan when cropped on narrow portrait screens)
    this.panOffsetNorm = { x: 0, y: 0 };
    this.viewTransform = { scale: 2, offsetX: 0, offsetY: 0 };

    this._initTrafficAndBoats();
    this._buildProceduralBaseMap();
    this._loadOptionalBackgroundImage();
    this.resize();
  }

  _loadOptionalBackgroundImage() {
    const bgPath = this.worldConfig?.backgroundImage;
    if (typeof bgPath !== 'string' || !bgPath.trim()) return;
    const img = new Image();
    img.onload = () => {
      this.customBgImage = img;
      this.customBgLoaded = true;
    };
    img.onerror = () => {
      console.warn(`[MapRenderer] Custom backgroundImage "${bgPath}" failed to load; using procedural map.`);
    };
    img.src = bgPath;
  }

  _initTrafficAndBoats() {
    this.vehicles = [
      { path: [[-4, 178], [248, 304]], speed: 0.055, progress: 0.15, color: '#e24a3b' },
      { path: [[248, 304], [-4, 178]], speed: 0.048, progress: 0.62, color: '#f2c94c' },
      { path: [[20, 328], [268, 204]], speed: 0.06, progress: 0.33, color: '#56ccf2' },
      { path: [[224, 198], [306, 157]], speed: 0.085, progress: 0.2, color: '#f2994a' },
      { path: [[306, 157], [224, 198]], speed: 0.08, progress: 0.72, color: '#eb5757' },
      { path: [[184, 171], [248, 139]], speed: 0.09, progress: 0.45, color: '#f2f2e8' },
      { path: [[374, 108], [612, 6]], speed: 0.042, progress: 0.28, color: '#e04f4f' },
      { path: [[612, 6], [374, 108]], speed: 0.046, progress: 0.71, color: '#f2c94c' },
      { path: [[192, -4], [228, 18], [210, 42], [234, 68]], speed: 0.065, progress: 0.4, color: '#4ea8de' },
    ];

    this.boats = [
      // Freighter cruising northwest harbor bay
      { x1: 72, y1: 74, x2: 142, y2: 112, speed: 0.018, t: 0.35, dir: 1, type: 'freighter' },
      // Coast Guard launch patrolling outer bay
      { x1: 356, y1: 185, x2: 452, y2: 148, speed: 0.025, t: 0.2, dir: 1, type: 'patrol' },
    ];

    this.smokestacks = [
      { x: 233, y: 78 },
      { x: 241, y: 82 },
      { x: 325, y: 263 },
      { x: 332, y: 267 },
    ];
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.floor(rect.width * dpr));
    const h = Math.max(1, Math.floor(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this._recomputeTransform(rect.width, rect.height);
  }

  _recomputeTransform(cssW, cssH) {
    if (!cssW || !cssH) return;
    // Aspect-preserving cover scale so pixels remain square and map fills viewport edge-to-edge
    const scale = Math.max(cssW / WORLD_W, cssH / WORLD_H);
    const drawnW = WORLD_W * scale;
    const drawnH = WORLD_H * scale;
    const maxSlackX = Math.max(0, (drawnW - cssW) * 0.5);
    const maxSlackY = Math.max(0, (drawnH - cssH) * 0.5);

    // On narrow portrait viewports, bias default view slightly left toward city & harbor pins
    const defaultBiasX = drawnW > cssW * 1.2 ? maxSlackX * 0.24 : 0;
    const panPxX = Math.max(-maxSlackX, Math.min(maxSlackX, defaultBiasX + this.panOffsetNorm.x * maxSlackX));
    const panPxY = Math.max(-maxSlackY, Math.min(maxSlackY, this.panOffsetNorm.y * maxSlackY));

    const offsetX = (cssW - drawnW) * 0.5 + panPxX;
    const offsetY = (cssH - drawnH) * 0.5 + panPxY;

    this.viewTransform = { scale, offsetX, offsetY, cssW, cssH, maxSlackX, maxSlackY };
  }

  panByCssPixels(dx, dy) {
    const { maxSlackX, maxSlackY } = this.viewTransform;
    if (maxSlackX > 1) {
      this.panOffsetNorm.x = Math.max(-1, Math.min(1, this.panOffsetNorm.x + dx / maxSlackX));
    }
    if (maxSlackY > 1) {
      this.panOffsetNorm.y = Math.max(-1, Math.min(1, this.panOffsetNorm.y + dy / maxSlackY));
    }
    const rect = this.canvas.getBoundingClientRect();
    this._recomputeTransform(rect.width, rect.height);
  }

  centerOnNormalized(nx, ny) {
    const { cssW, cssH, scale, maxSlackX, maxSlackY } = this.viewTransform;
    if (!cssW || !scale) return;
    const targetWorldX = (nx / 1000) * WORLD_W * scale;
    const targetWorldY = (ny / 1000) * WORLD_H * scale;
    const drawnW = WORLD_W * scale;
    const drawnH = WORLD_H * scale;
    if (maxSlackX > 1) {
      const desiredOffset = cssW * 0.42 - targetWorldX;
      const rawPan = desiredOffset - (cssW - drawnW) * 0.5;
      this.panOffsetNorm.x = Math.max(-1, Math.min(1, rawPan / maxSlackX));
    }
    if (maxSlackY > 1) {
      const desiredOffsetY = cssH * 0.45 - targetWorldY;
      const rawPanY = desiredOffsetY - (cssH - drawnH) * 0.5;
      this.panOffsetNorm.y = Math.max(-1, Math.min(1, rawPanY / maxSlackY));
    }
    this._recomputeTransform(cssW, cssH);
  }

  screenToNormalized(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const { scale, offsetX, offsetY } = this.viewTransform;
    const wx = (localX - offsetX) / scale;
    const wy = (localY - offsetY) / scale;
    return {
      x: Math.max(0, Math.min(1000, (wx / WORLD_W) * 1000)),
      y: Math.max(0, Math.min(1000, (wy / WORLD_H) * 1000)),
    };
  }

  normalizedToWorld(nx, ny) {
    return {
      x: (nx / 1000) * WORLD_W,
      y: (ny / 1000) * WORLD_H,
    };
  }

  setStoryStates(states) {
    this.storyStates = states || [];
  }

  setCursorNormalized(nx, ny) {
    this.cursorNorm = { x: nx, y: ny };
  }

  setPinPickerActive(active) {
    this.pinPickerActive = Boolean(active);
  }

  findPinAtScreen(clientX, clientY) {
    const norm = this.screenToNormalized(clientX, clientY);
    const pt = this.normalizedToWorld(norm.x, norm.y);

    // Search visible pins from front to back with generous hit radius
    const visible = this._getVisiblePins();
    let best = null;
    let bestDist = 17; // 17 internal world px (~34-45 CSS px hit radius)
    for (const item of visible) {
      const p = this.normalizedToWorld(item.story.mapPin.x, item.story.mapPin.y);
      // Pin graphic rises ~12px above anchor point (p.x, p.y - 6)
      const d = Math.hypot(pt.x - p.x, pt.y - (p.y - 6));
      if (d < bestDist) {
        bestDist = d;
        best = item;
      }
    }
    return best;
  }

  updateHover(clientX, clientY) {
    const hit = this.findPinAtScreen(clientX, clientY);
    this.hoveredStoryId = hit ? hit.story.id : null;
    this.canvas.classList.toggle('pointer-pin', Boolean(hit) && !this.pinPickerActive);
    return hit;
  }

  _getVisiblePins() {
    return this.storyStates.filter(
      (item) =>
        (item.status === 'active' || item.status === 'completed') &&
        item.story?.mapPin &&
        typeof item.story.mapPin.x === 'number' &&
        typeof item.story.mapPin.y === 'number'
    );
  }

  // =========================================================================
  // PROCEDURAL 8-BIT / 16-BIT ISOMETRIC COASTAL CITY GENERATOR
  // =========================================================================
  _buildProceduralBaseMap() {
    const ctx = this.baseCtx;
    ctx.imageSmoothingEnabled = false;
    const imgData = ctx.createImageData(WORLD_W, WORLD_H);
    const data = imgData.data;

    // 1. Classify land vs water & compute distance-to-coast for ocean depth bands
    for (let y = 0; y < WORLD_H; y++) {
      for (let x = 0; x < WORLD_W; x++) {
        const inLand =
          pointInPoly(x, y, CITY_PENINSULA) ||
          pointInPoly(x, y, NORTH_MAINLAND) ||
          pointInPoly(x, y, EAST_MAINLAND);

        if (inLand) {
          let isBeach = false;
          for (const bz of BEACH_ZONES) {
            if (pointInPoly(x, y, bz)) {
              isBeach = true;
              break;
            }
          }
          this.terrainMask[y * WORLD_W + x] = isBeach ? 2 : 1;
        } else {
          this.terrainMask[y * WORLD_W + x] = 0;
        }
      }
    }

    // Distance field to nearest land pixel (up to 26px) for coastal shelf shading
    const coastDist = new Uint8Array(WORLD_W * WORLD_H);
    coastDist.fill(28);
    const queue = [];
    for (let y = 0; y < WORLD_H; y++) {
      for (let x = 0; x < WORLD_W; x++) {
        const idx = y * WORLD_W + x;
        if (this.terrainMask[idx] > 0) {
          coastDist[idx] = 0;
          queue.push(idx);
        }
      }
    }
    let head = 0;
    while (head < queue.length) {
      const curr = queue[head++];
      const cd = coastDist[curr];
      if (cd >= 26) continue;
      const cx = curr % WORLD_W;
      const cy = (curr - cx) / WORLD_W;
      const neighbors = [
        cx > 0 ? curr - 1 : -1,
        cx < WORLD_W - 1 ? curr + 1 : -1,
        cy > 0 ? curr - WORLD_W : -1,
        cy < WORLD_H - 1 ? curr + WORLD_W : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && coastDist[n] > cd + 1) {
          coastDist[n] = cd + 1;
          queue.push(n);
        }
      }
    }
    this.coastDist = coastDist;

    // Rasterize crisp pixel terrain with Bayer 2x2 dithering
    for (let y = 0; y < WORLD_H; y++) {
      for (let x = 0; x < WORLD_W; x++) {
        const idx = y * WORLD_W + x;
        const bayer = BAYER2[y & 1][x & 1];
        const m = this.terrainMask[idx];
        let rgb;

        if (m === 0) {
          const d = coastDist[idx];
          if (d === 1) {
            rgb = [224, 248, 255]; // Crisp shoreline surf foam
          } else if (d <= 3) {
            rgb = bayer < 2 ? [142, 214, 236] : [88, 176, 214];
          } else if (d <= 8) {
            rgb = bayer < 2 ? [62, 146, 194] : [48, 126, 176];
          } else if (d <= 17) {
            rgb = bayer < 2 ? [45, 114, 164] : [38, 99, 148];
          } else {
            // Subtle ocean swell bands
            const wave = ((x * 3 + y * 7) % 29) < 4 && bayer === 0;
            rgb = wave ? [44, 108, 158] : bayer === 3 ? [31, 84, 130] : [36, 94, 143];
          }
        } else if (m === 2) {
          // Golden sandy beach
          const nearWater =
            (y + 1 < WORLD_H && this.terrainMask[(y + 1) * WORLD_W + x] === 0) ||
            (x + 1 < WORLD_W && this.terrainMask[y * WORLD_W + x + 1] === 0);
          if (nearWater) {
            rgb = [204, 179, 120];
          } else {
            rgb = bayer < 2 ? [230, 210, 154] : [218, 195, 138];
          }
        } else {
          // Check paved urban apron vs park vs grass hills
          let isPaved = false;
          for (const uz of URBAN_PAVED_ZONES) {
            if (pointInPoly(x, y, uz)) {
              isPaved = true;
              break;
            }
          }
          let isPark = false;
          for (const pz of PARK_ZONES) {
            if (pointInPoly(x, y, pz)) {
              isPark = true;
              break;
            }
          }

          if (isPark) {
            rgb = bayer === 0 ? [132, 188, 88] : [116, 173, 76];
          } else if (isPaved) {
            rgb = bayer === 0 ? [168, 170, 164] : [156, 158, 152];
          } else {
            // Rolling green terrain with northern hilltop elevation bands
            const hillVal = Math.sin(x * 0.035) * 14 + Math.cos(y * 0.05) * 10 - y * 0.18;
            if (y < 42 && hillVal > -4) {
              rgb = bayer < 2 ? [136, 186, 88] : [118, 168, 74];
            } else {
              rgb = bayer === 0 ? [122, 172, 79] : bayer === 3 ? [98, 148, 62] : [110, 160, 70];
            }
          }
        }

        const p = idx * 4;
        data[p] = rgb[0];
        data[p + 1] = rgb[1];
        data[p + 2] = rgb[2];
        data[p + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);

    // 2. Coastal Seawalls & Rocky 3D Brown Cliff Faces
    this._drawRockyCliffs(ctx);
    this._drawHarborSeawallsAndPiers(ctx);

    // 3. Park walkways & plazas
    this._drawParkDetails(ctx);

    // 4. Isometric Road Network
    this._drawRoads(ctx);

    // 5. Four Isometric Bridges (Steel Truss, Bay Suspension, East Arch, Upper River)
    this._drawBridges(ctx);

    // 6. Moored Harbor Vessels & Pier 4 Cargo Barge
    this._drawMooredShips(ctx);

    // 7. Depth-Sorted 3D Isometric Buildings, Skyscrapers, Power Plants, Houses & Trees
    this._drawCityStructuresAndFoliage(ctx);
  }

  _drawRockyCliffs(ctx) {
    for (const seg of CLIFF_SEGMENTS) {
      for (let i = 0; i < seg.length - 1; i++) {
        const [x1, y1] = seg[i];
        const [x2, y2] = seg[i + 1];
        const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1)));
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const x = Math.round(x1 + (x2 - x1) * t);
          const y = Math.round(y1 + (y2 - y1) * t);
          const h = 9 + ((x * 5 + y * 3) % 5);
          // Dark outline top & base
          ctx.fillStyle = '#241a12';
          ctx.fillRect(x, y, 2, h + 2);
          // Rock strata shading
          ctx.fillStyle = (x + s) % 3 === 0 ? '#6e4d30' : '#8f6844';
          ctx.fillRect(x, y + 1, 2, h);
          ctx.fillStyle = '#ad865e';
          ctx.fillRect(x, y + 1, 1, 3);
          // White foam at cliff foot
          ctx.fillStyle = '#dff6ff';
          ctx.fillRect(x, y + h + 1, 2, 1);
        }
      }
    }
  }

  _drawHarborSeawallsAndPiers(ctx) {
    // Concrete seawall edge along Downtown -> Pier 4 -> South Factory waterfront
    const seawallPts = [
      [84, 162],
      [164, 138],
      [198, 154],
      [244, 186],
      [292, 240],
      [364, 294],
      [330, 320],
    ];
    for (let i = 0; i < seawallPts.length - 1; i++) {
      const [x1, y1] = seawallPts[i];
      const [x2, y2] = seawallPts[i + 1];
      const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1));
      for (let s = 0; s <= steps; s++) {
        const x = Math.round(x1 + ((x2 - x1) * s) / steps);
        const y = Math.round(y1 + ((y2 - y1) * s) / steps);
        ctx.fillStyle = '#242b30';
        ctx.fillRect(x, y, 2, 5);
        ctx.fillStyle = '#7b8288';
        ctx.fillRect(x, y, 2, 2);
        ctx.fillStyle = '#535a60';
        ctx.fillRect(x, y + 2, 2, 2);
      }
    }

    // Wooden & concrete piers jutting into the water
    const drawIsoPier = (x, y, dx, dy, len, width, deckColor = '#8a6240') => {
      // Pilings / dark shadow underneath
      for (let s = 0; s < len; s++) {
        const px = Math.round(x + dx * s);
        const py = Math.round(y + dy * s);
        ctx.fillStyle = '#1e2830';
        ctx.fillRect(px, py + 2, width, 4);
        if (s % 5 === 0) {
          ctx.fillStyle = '#3b2818';
          ctx.fillRect(px, py + 3, 2, 4);
        }
      }
      for (let s = 0; s < len; s++) {
        const px = Math.round(x + dx * s);
        const py = Math.round(y + dy * s);
        ctx.fillStyle = '#231a12';
        ctx.fillRect(px - 1, py - 1, width + 2, 3);
        ctx.fillStyle = s % 2 === 0 ? deckColor : '#755032';
        ctx.fillRect(px, py, width, 2);
      }
    };

    // 1. Northwest Harbor Wooden Pier
    drawIsoPier(82, 156, -0.85, -0.42, 34, 7, '#8f6642');
    drawIsoPier(64, 147, 0.85, -0.42, 22, 6, '#8f6642');

    // 2. Pier 4 U-Shaped Cargo Docks (Story 1 location around nx:475, ny:650 -> px:304, py:234)
    drawIsoPier(286, 232, 0.88, -0.44, 34, 8, '#8d6340');
    drawIsoPier(304, 248, 0.88, -0.44, 34, 8, '#8d6340');
    drawIsoPier(312, 219, 0.55, 0.55, 28, 7, '#7d5636');

    // 3. South Industrial Factory Pier
    drawIsoPier(352, 294, 0.88, 0.44, 30, 7, '#767d82');
  }

  _drawParkDetails(ctx) {
    // Central City Park walkways & fountain plaza
    const cx = 140;
    const cy = 253;
    ctx.fillStyle = '#d4c69e';
    for (let t = -24; t <= 24; t++) {
      ctx.fillRect(cx + t * 2, cy + t, 3, 2);
      ctx.fillRect(cx + t * 2, cy - t, 3, 2);
    }
    // Fountain basin
    ctx.fillStyle = '#8b9196';
    ctx.fillRect(cx - 6, cy - 3, 12, 7);
    ctx.fillStyle = '#62cbe3';
    ctx.fillRect(cx - 4, cy - 2, 8, 5);
    ctx.fillStyle = '#e8fbff';
    ctx.fillRect(cx - 1, cy - 1, 2, 2);

    // North Civic Courtyard fountain
    const ncx = 315;
    const ncy = 67;
    ctx.fillStyle = '#d4c69e';
    for (let t = -14; t <= 14; t++) {
      ctx.fillRect(ncx + t * 2, ncy + t, 2, 2);
      ctx.fillRect(ncx + t * 2, ncy - t, 2, 2);
    }
    ctx.fillStyle = '#8b9196';
    ctx.fillRect(ncx - 5, ncy - 2, 10, 5);
    ctx.fillStyle = '#62cbe3';
    ctx.fillRect(ncx - 3, ncy - 1, 6, 3);

    // Suburban backyard swimming pool (northeast neighborhood)
    ctx.fillStyle = '#d8d4c4';
    ctx.fillRect(514, 82, 11, 6);
    ctx.fillStyle = '#4fc3dc';
    ctx.fillRect(515, 83, 9, 4);
  }

  _drawRoads(ctx) {
    // Pass 1: Sidewalk curb outline
    for (const road of ROAD_NETWORK) {
      this._strokePixelPolyline(ctx, road, 6, '#9ca2a6', true);
    }
    // Pass 2: Dark asphalt roadway
    for (const road of ROAD_NETWORK) {
      this._strokePixelPolyline(ctx, road, 4, '#50565c', true);
    }
    // Pass 3: Dashed center lane markings
    for (const road of ROAD_NETWORK) {
      this._strokeDashedPolyline(ctx, road, '#d8d8b4');
    }
  }

  _strokePixelPolyline(ctx, pts, width, color, landOnly = false) {
    ctx.fillStyle = color;
    const half = Math.floor(width / 2);
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[i + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1)));
      for (let s = 0; s <= steps; s++) {
        const px = Math.round(x1 + ((x2 - x1) * s) / steps);
        const py = Math.round(y1 + ((y2 - y1) * s) / steps);
        if (px < 0 || px >= WORLD_W || py < 0 || py >= WORLD_H) continue;
        if (landOnly && this.terrainMask[py * WORLD_W + px] === 0) continue;
        ctx.fillRect(px - half, py - Math.floor(half * 0.7), width, Math.max(2, Math.ceil(width * 0.7)));
      }
    }
  }

  _strokeDashedPolyline(ctx, pts, color) {
    ctx.fillStyle = color;
    let counter = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[i + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1)));
      for (let s = 0; s <= steps; s++) {
        counter++;
        if (counter % 7 !== 0) continue;
        const px = Math.round(x1 + ((x2 - x1) * s) / steps);
        const py = Math.round(y1 + ((y2 - y1) * s) / steps);
        if (px < 0 || px >= WORLD_W || py < 0 || py >= WORLD_H) continue;
        if (this.terrainMask[py * WORLD_W + px] === 0) continue;
        ctx.fillRect(px, py, 1, 1);
      }
    }
  }

  _drawBridges(ctx) {
    const drawBridgeDeck = (x1, y1, x2, y2) => {
      const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1));
      // Water shadow beneath bridge
      ctx.fillStyle = 'rgba(16, 42, 68, 0.55)';
      for (let s = 0; s <= steps; s++) {
        const px = Math.round(x1 + ((x2 - x1) * s) / steps);
        const py = Math.round(y1 + ((y2 - y1) * s) / steps);
        ctx.fillRect(px - 3, py + 7, 7, 3);
      }
      // Deck edges & asphalt
      for (let s = 0; s <= steps; s++) {
        const px = Math.round(x1 + ((x2 - x1) * s) / steps);
        const py = Math.round(y1 + ((y2 - y1) * s) / steps);
        ctx.fillStyle = '#20262b';
        ctx.fillRect(px - 4, py - 2, 9, 6);
        ctx.fillStyle = '#aeb6bc';
        ctx.fillRect(px - 3, py - 2, 7, 1);
        ctx.fillRect(px - 3, py + 2, 7, 1);
        ctx.fillStyle = '#555c63';
        ctx.fillRect(px - 3, py - 1, 7, 3);
        if (s % 6 === 0) {
          ctx.fillStyle = '#e0e0be';
          ctx.fillRect(px, py, 1, 1);
        }
      }
    };

    // 1. West Steel Truss Arch Bridge (196,165 -> 248,139)
    drawBridgeDeck(196, 165, 248, 139);
    const trussSteps = 52;
    for (let s = 4; s <= trussSteps - 4; s++) {
      const t = s / trussSteps;
      const px = Math.round(196 + (248 - 196) * t);
      const py = Math.round(165 + (139 - 165) * t);
      const archH = Math.round(Math.sin(Math.PI * t) * 11);
      ctx.fillStyle = '#cfd6dc';
      ctx.fillRect(px, py - archH - 2, 2, 2);
      if (s % 6 === 0) {
        ctx.fillStyle = '#8b959e';
        ctx.fillRect(px, py - archH, 1, archH);
      }
    }

    // 2. Iconic Twin-Tower Bay Suspension Bridge (236,192 -> 306,157) (Story 2 Pin!)
    drawBridgeDeck(236, 192, 306, 157);
    const towers = [
      { t: 0.28, x: Math.round(236 + 70 * 0.28), y: Math.round(192 - 35 * 0.28) },
      { t: 0.72, x: Math.round(236 + 70 * 0.72), y: Math.round(192 - 35 * 0.72) },
    ];
    // Concrete piers in water + tall towers
    for (const tw of towers) {
      ctx.fillStyle = '#5c646b';
      ctx.fillRect(tw.x - 3, tw.y + 3, 6, 8);
      ctx.fillStyle = '#dfe6ec';
      ctx.fillRect(tw.x - 3, tw.y + 8, 6, 1);
      // Tower pillars
      ctx.fillStyle = '#1e2428';
      ctx.fillRect(tw.x - 3, tw.y - 19, 7, 22);
      ctx.fillStyle = '#abb4bc';
      ctx.fillRect(tw.x - 2, tw.y - 18, 2, 20);
      ctx.fillStyle = '#7e8891';
      ctx.fillRect(tw.x + 1, tw.y - 18, 2, 20);
      // Crossbars
      ctx.fillStyle = '#cfd7de';
      ctx.fillRect(tw.x - 2, tw.y - 14, 5, 2);
      ctx.fillRect(tw.x - 2, tw.y - 8, 5, 2);
    }
    // Suspension cables & vertical hangers
    const suspSteps = 70;
    for (let s = 0; s <= suspSteps; s++) {
      const t = s / suspSteps;
      const px = Math.round(236 + 70 * t);
      const py = Math.round(192 - 35 * t);
      let cableH;
      if (t < 0.28) {
        const u = t / 0.28;
        cableH = Math.round(18 * u * u);
      } else if (t <= 0.72) {
        const u = (t - 0.5) / 0.22;
        cableH = Math.round(4 + 14 * u * u);
      } else {
        const u = (1 - t) / 0.28;
        cableH = Math.round(18 * u * u);
      }
      if (s % 5 === 0 && cableH > 2) {
        ctx.fillStyle = '#8b959e';
        ctx.fillRect(px, py - cableH, 1, cableH - 1);
      }
      ctx.fillStyle = '#dce4ec';
      ctx.fillRect(px, py - cableH - 1, 1, 2);
    }

    // 3. East Coastal Highway Arch Bridge (372,108 -> 434,96)
    drawBridgeDeck(372, 108, 434, 96);
    for (let s = 0; s <= 62; s++) {
      const t = s / 62;
      const px = Math.round(372 + 62 * t);
      const py = Math.round(108 - 12 * t);
      const archDrop = Math.round((1 - Math.sin(Math.PI * t)) * 5);
      ctx.fillStyle = '#9aa2a8';
      ctx.fillRect(px, py + 3 + archDrop, 1, 2);
    }

    // 4. Upper River Stone Arch Bridge (358,62 -> 390,66)
    drawBridgeDeck(358, 62, 390, 66);
  }

  _drawMooredShips(ctx) {
    // Helper to draw a crisp pixel cargo ship / barge
    const drawShip = (x, y, hullColor, cabinColor, scale = 1) => {
      const w = Math.round(22 * scale);
      // Waterline reflection
      ctx.fillStyle = '#cbeeff';
      ctx.fillRect(x - 1, y + 6, w + 2, 1);
      // Dark outline & hull
      ctx.fillStyle = '#182026';
      ctx.fillRect(x, y + 1, w, 5);
      ctx.fillStyle = hullColor;
      ctx.fillRect(x + 1, y + 2, w - 2, 3);
      // Red lower hull stripe
      ctx.fillStyle = '#a8362c';
      ctx.fillRect(x + 2, y + 4, w - 4, 1);
      // Deck & cabin
      ctx.fillStyle = '#6c737a';
      ctx.fillRect(x + 3, y, w - 6, 2);
      ctx.fillStyle = cabinColor;
      ctx.fillRect(x + w - 8, y - 4, 5, 4);
      ctx.fillStyle = '#1b242c';
      ctx.fillRect(x + w - 7, y - 3, 3, 1);
    };

    // Unmarked dark cargo barge off Pier 4 (Story 1!)
    drawShip(306, 206, '#2d3740', '#8f98a0', 0.95);
    // Red/navy merchant ship moored south of Pier 4
    drawShip(320, 236, '#294866', '#ecece2', 1.15);
    // Cargo vessel by south industrial pier
    drawShip(326, 316, '#3b4d5c', '#e6e4d5', 1.0);
  }

  _drawIsoBox(ctx, cx, by, wLeft, wRight, height, palette) {
    // Isometric box with base front corner at (cx, by)
    // Left face recedes (-1, -0.5), Right face recedes (+1, -0.5)
    const { left, right, roof, outline = '#182024', windows = null } = palette;
    const hL = Math.floor(wLeft * 0.5);
    const hR = Math.floor(wRight * 0.5);

    // Left vertical face
    for (let dx = 0; dx < wLeft; dx++) {
      const x = cx - dx;
      const yBottom = by - Math.floor(dx * 0.5);
      const yTop = yBottom - height;
      ctx.fillStyle = left;
      ctx.fillRect(x, yTop, 1, height);
      // Window grid on tall buildings
      if (windows && dx > 1 && dx < wLeft - 1 && dx % 3 === 1) {
        for (let wy = yTop + 3; wy < yBottom - 2; wy += 4) {
          ctx.fillStyle = windows;
          ctx.fillRect(x, wy, 1, 2);
        }
      }
      ctx.fillStyle = outline;
      ctx.fillRect(x, yBottom, 1, 1);
      ctx.fillRect(x, yTop, 1, 1);
    }

    // Right vertical face
    for (let dx = 0; dx < wRight; dx++) {
      const x = cx + 1 + dx;
      const yBottom = by - Math.floor(dx * 0.5);
      const yTop = yBottom - height;
      ctx.fillStyle = right;
      ctx.fillRect(x, yTop, 1, height);
      if (windows && dx > 1 && dx < wRight - 1 && dx % 3 === 1) {
        for (let wy = yTop + 3; wy < yBottom - 2; wy += 4) {
          ctx.fillStyle = '#33526b';
          ctx.fillRect(x, wy, 1, 2);
        }
      }
      ctx.fillStyle = outline;
      ctx.fillRect(x, yBottom, 1, 1);
      ctx.fillRect(x, yTop, 1, 1);
    }

    // Solid isometric roof diamond (2px horizontal span per (u,v) cell prevents parity gaps)
    for (let u = 0; u < wLeft; u++) {
      for (let v = 0; v < wRight; v++) {
        const rx = cx - u + v;
        const ry = by - height - Math.floor((u + v) * 0.5);
        ctx.fillStyle = roof;
        ctx.fillRect(rx, ry, 2, 1);
      }
    }
    // Crisp dark pixel roof perimeter outline
    ctx.fillStyle = outline;
    for (let u = 0; u < wLeft; u++) {
      ctx.fillRect(cx - u, by - height - Math.floor(u * 0.5), 1, 1);
      ctx.fillRect(
        cx - u + (wRight - 1),
        by - height - Math.floor((u + wRight - 1) * 0.5) - 1,
        2,
        1
      );
    }
    for (let v = 0; v < wRight; v++) {
      ctx.fillRect(cx + 1 + v, by - height - Math.floor(v * 0.5), 1, 1);
      ctx.fillRect(
        cx - (wLeft - 1) + v,
        by - height - Math.floor((wLeft - 1 + v) * 0.5) - 1,
        2,
        1
      );
    }
    // Subtle rooftop mechanical unit on larger buildings
    if (wLeft >= 10 && wRight >= 10 && height >= 18) {
      const mcx = cx - Math.floor(wLeft * 0.45) + Math.floor(wRight * 0.45);
      const mcy = by - height - Math.floor((wLeft + wRight) * 0.23);
      ctx.fillStyle = right;
      ctx.fillRect(mcx - 2, mcy - 2, 5, 3);
      ctx.fillStyle = outline;
      ctx.strokeRect(mcx - 2, mcy - 2, 5, 3);
    }

    // Vertical corner edges
    ctx.fillStyle = outline;
    ctx.fillRect(cx - wLeft + 1, by - hL - height, 1, height + 1);
    ctx.fillRect(cx + wRight, by - hR - height, 1, height + 1);
    ctx.fillRect(cx, by - height, 1, height + 1);
  }

  _drawHouse(ctx, cx, by, roofColor, wallLeft = '#dfd8c2', wallRight = '#b5ae98', size = 6) {
    this._drawIsoBox(ctx, cx, by, size, size, 5, {
      left: wallLeft,
      right: wallRight,
      roof: roofColor,
    });
    // Pitched ridge highlight
    ctx.fillStyle = roofColor;
    ctx.fillRect(cx - 2, by - 9, 5, 3);
    ctx.fillStyle = '#1d2226';
    ctx.fillRect(cx - 2, by - 10, 5, 1);
  }

  _drawTree(ctx, x, y, variant = 0) {
    // Trunk & ground shadow
    ctx.fillStyle = 'rgba(20, 38, 18, 0.45)';
    ctx.fillRect(x - 2, y + 1, 6, 2);
    ctx.fillStyle = '#4f3622';
    ctx.fillRect(x, y - 2, 2, 3);

    if (variant === 1) {
      // Conifer / pine tree for northern & eastern bluffs
      ctx.fillStyle = '#1e381e';
      ctx.fillRect(x - 3, y - 6, 8, 5);
      ctx.fillStyle = '#366e34';
      ctx.fillRect(x - 2, y - 9, 6, 7);
      ctx.fillStyle = '#529448';
      ctx.fillRect(x - 1, y - 11, 3, 6);
    } else if (variant === 2) {
      // Beach palm tree
      ctx.fillStyle = '#7c5836';
      ctx.fillRect(x, y - 7, 1, 7);
      ctx.fillRect(x + 1, y - 9, 1, 3);
      ctx.fillStyle = '#4e963a';
      ctx.fillRect(x - 2, y - 10, 7, 2);
      ctx.fillRect(x - 1, y - 11, 5, 1);
    } else {
      // Lush deciduous park tree
      ctx.fillStyle = '#244220';
      ctx.fillRect(x - 3, y - 8, 8, 6);
      ctx.fillStyle = '#4f8c3a';
      ctx.fillRect(x - 2, y - 9, 6, 6);
      ctx.fillStyle = '#7cc258';
      ctx.fillRect(x - 2, y - 9, 3, 3);
    }
  }

  _drawSmokestackColumn(ctx, x, baseY, height = 20) {
    ctx.fillStyle = '#181e22';
    ctx.fillRect(x - 2, baseY - height - 1, 6, height + 2);
    for (let dy = 0; dy < height; dy++) {
      const stripe = Math.floor(dy / 4) % 2 === 0;
      ctx.fillStyle = stripe ? '#c94c38' : '#dedcd0';
      ctx.fillRect(x - 1, baseY - height + dy, 2, 1);
      ctx.fillStyle = stripe ? '#8f3223' : '#a8a69a';
      ctx.fillRect(x + 1, baseY - height + dy, 2, 1);
    }
  }

  _drawCityStructuresAndFoliage(ctx) {
    const items = [];
    const addBox = (cx, by, wl, wr, h, pal, extraFn = null) => {
      items.push({ sortY: by, draw: () => { this._drawIsoBox(ctx, cx, by, wl, wr, h, pal); extraFn?.(); } });
    };
    const addHouse = (cx, by, roof, wl, wr, sz = 6) => {
      items.push({ sortY: by, draw: () => this._drawHouse(ctx, cx, by, roof, wl, wr, sz) });
    };
    const addTree = (x, y, v = 0) => {
      items.push({ sortY: y, draw: () => this._drawTree(ctx, x, y, v) });
    };

    // Palettes
    const glassBlue = { left: '#4c80a8', right: '#2c506e', roof: '#7eb2d6', windows: '#a8dcf7' };
    const glassTeal = { left: '#4a8c8c', right: '#2d5c5e', roof: '#7ec2c2', windows: '#b4f0ec' };
    const whiteTower = { left: '#e2e4da', right: '#aeb2a6', roof: '#f4f6ee', windows: '#6a8ea6' };
    const tanOffice = { left: '#ccb48e', right: '#96805e', roof: '#e2cfa8', windows: '#4a5a66' };
    const brickBlock = { left: '#b5654a', right: '#7d412d', roof: '#998e82', windows: '#e8d8a8' };
    const warehouse = { left: '#8d969e', right: '#5e666e', roof: '#aeb8c0' };
    const factoryBrick = { left: '#9e563e', right: '#6b3624', roof: '#7a7874', windows: '#f2cf7e' };

    // --- A. Downtown Skyscraper Cluster (Southwest Peninsula north end) ---
    addBox(148, 174, 11, 11, 34, glassBlue);
    addBox(166, 168, 10, 10, 44, whiteTower, () => {
      // Stepped crown & radio spire
      this._drawIsoBox(ctx, 166, 124, 6, 6, 8, whiteTower);
      ctx.fillStyle = '#cfd6dc';
      ctx.fillRect(166, 104, 1, 13);
    });
    addBox(188, 176, 12, 11, 40, glassBlue);
    addBox(132, 188, 10, 10, 28, glassTeal);
    addBox(154, 194, 11, 10, 31, whiteTower);
    addBox(176, 198, 11, 11, 35, glassBlue);
    addBox(200, 194, 9, 9, 22, tanOffice);
    addBox(118, 202, 9, 9, 20, tanOffice);
    addBox(142, 212, 10, 10, 24, tanOffice);
    addBox(166, 216, 10, 10, 26, whiteTower);
    addBox(190, 214, 10, 9, 19, brickBlock);
    addBox(214, 212, 9, 9, 17, tanOffice);
    addBox(102, 176, 10, 8, 11, warehouse);
    addBox(86, 168, 8, 8, 9, warehouse);

    // --- B. Pier 4 Warehouses & South Industrial Harbor Complex ---
    addBox(246, 224, 12, 9, 10, warehouse);
    addBox(262, 236, 12, 9, 11, warehouse);
    addBox(280, 250, 11, 8, 10, tanOffice);
    // Cargo container stacks by Pier 4
    addBox(294, 240, 5, 4, 4, { left: '#d46a38', right: '#9c4820', roof: '#eb8854' });
    addBox(301, 245, 5, 4, 4, { left: '#3c78a8', right: '#265073', roof: '#5ca0d4' });

    // South Waterfront Factory & Powerhouse
    addBox(282, 276, 13, 10, 13, warehouse);
    addBox(304, 290, 13, 11, 14, warehouse);
    addBox(328, 286, 14, 12, 15, factoryBrick, () => {
      this._drawSmokestackColumn(ctx, 325, 282, 19);
      this._drawSmokestackColumn(ctx, 332, 286, 19);
    });
    addBox(312, 310, 13, 10, 10, warehouse);

    // --- C. Peninsula Residential & Civic Neighborhoods ---
    const houseBlocks = [
      [24, 204, '#b8523b'], [40, 212, '#546e82'], [58, 222, '#916846'],
      [76, 230, '#b8523b'], [18, 236, '#8c6444'], [36, 245, '#b8523b'],
      [54, 254, '#4f6b80'], [72, 263, '#a6583c'], [22, 270, '#b8523b'],
      [42, 280, '#5a7386'], [62, 290, '#916846'], [82, 300, '#b8523b'],
      [104, 310, '#546e82'], [134, 306, '#a6583c'], [156, 316, '#8c6444'],
      [178, 300, '#b8523b'], [198, 288, '#546e82'], [216, 276, '#a6583c'],
      [234, 266, '#b8523b'], [250, 258, '#8c6444'],
    ];
    for (const [hx, hy, roof] of houseBlocks) {
      addHouse(hx, hy, roof);
    }
    // Civic Library near south beach
    addBox(96, 336, 12, 10, 11, whiteTower);

    // --- D. North Cliff Power Substation (Story 3!) & Midtown Civic District ---
    addBox(238, 104, 15, 12, 14, factoryBrick, () => {
      this._drawSmokestackColumn(ctx, 233, 98, 20);
      this._drawSmokestackColumn(ctx, 241, 102, 20);
    });
    // High-voltage transformer yard units next to North Power Substation
    addBox(220, 110, 7, 7, 7, warehouse);
    addBox(256, 116, 8, 8, 9, warehouse);

    // Midtown commercial & Classical City Hall overlooking courtyard
    addBox(258, 86, 10, 9, 16, tanOffice);
    addBox(276, 96, 10, 9, 15, brickBlock);
    addBox(296, 114, 10, 9, 16, brickBlock);
    addBox(318, 122, 11, 9, 14, glassBlue);
    addBox(288, 56, 16, 11, 13, whiteTower); // Classical City Hall
    addBox(262, 46, 10, 9, 12, glassTeal);
    addHouse(344, 86, '#b8523b');

    // --- E. Northeastern Suburbs & River Valley ---
    addBox(418, 54, 13, 9, 10, { left: '#c4ab82', right: '#8f7956', roof: '#8c533e' });
    addBox(476, 48, 10, 8, 11, warehouse, () => {
      this._drawSmokestackColumn(ctx, 472, 44, 14);
    });
    addBox(506, 42, 9, 9, 10, glassTeal);

    const eastHouses = [
      [446, 72, '#8c6444'], [462, 80, '#b8523b'], [480, 88, '#546e82'],
      [504, 76, '#b8523b'], [526, 72, '#8c6444'], [546, 82, '#b8523b'],
      [502, 96, '#a6583c'], [528, 98, '#b8523b'], [558, 66, '#546e82'],
      [574, 74, '#b8523b'],
    ];
    for (const [hx, hy, roof] of eastHouses) {
      addHouse(hx, hy, roof);
    }

    // --- F. Park Trees, Hillside Pines & Beach Palms ---
    const parkTrees = [
      [104, 254], [116, 244], [134, 236], [156, 240], [174, 252],
      [160, 266], [138, 272], [118, 265], [96, 218], [112, 224],
      [212, 246], [226, 238], [286, 72], [338, 68], [312, 54],
      [182, 28], [202, 18], [326, 24], [344, 34],
    ];
    for (const [tx, ty] of parkTrees) addTree(tx, ty, 0);

    const pineTrees = [
      [566, 36], [578, 42], [590, 34], [598, 48], [608, 40],
      [584, 56], [614, 58], [602, 74], [618, 82], [626, 68],
      [406, 24], [422, 18], [156, 18], [168, 26],
    ];
    for (const [tx, ty] of pineTrees) addTree(tx, ty, 1);

    const beachPalms = [
      [190, 342], [204, 336], [236, 326], [420, 108],
    ];
    for (const [tx, ty] of beachPalms) addTree(tx, ty, 2);

    // Painter's algorithm sort back-to-front
    items.sort((a, b) => a.sortY - b.sortY);
    for (const item of items) {
      item.draw();
    }
  }

  // =========================================================================
  // LIVE 60 FPS FRAME RENDERING (ANIMATIONS, PINS, TOOLTIPS, CROSSHAIR)
  // =========================================================================
  render(timeMs = 0) {
    const fctx = this.frameCtx;
    fctx.imageSmoothingEnabled = false;

    // 1. Base map layer (custom PNG override or procedural isometric pixel art)
    if (this.customBgLoaded && this.customBgImage) {
      fctx.drawImage(this.customBgImage, 0, 0, WORLD_W, WORLD_H);
    } else {
      fctx.drawImage(this.baseCanvas, 0, 0);
      this._drawAnimatedWaterAndWorld(fctx, timeMs);
    }

    // 2. Render frameCanvas onto main viewport canvas with crisp integer/pixel scaling
    const dpr = window.devicePixelRatio || 1;
    const ctx = this.ctx;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#18446b';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    const { scale, offsetX, offsetY } = this.viewTransform;
    ctx.drawImage(
      this.frameCanvas,
      Math.round(offsetX * dpr),
      Math.round(offsetY * dpr),
      Math.round(WORLD_W * scale * dpr),
      Math.round(WORLD_H * scale * dpr)
    );

    // 3. Crisp overlay layer: Story Map Pins, Hover Tooltips & Debug Crosshair
    ctx.scale(dpr, dpr);
    this._drawMapPinsOverlay(ctx, timeMs);
    if (this.pinPickerActive) {
      this._drawDebugCrosshair(ctx);
    }
    ctx.restore();
  }

  _drawAnimatedWaterAndWorld(fctx, timeMs) {
    const tSec = timeMs * 0.001;
    const phase = Math.floor(tSec * 3);

    // Animated water sparkles & surf shimmer
    for (let i = 0; i < 65; i++) {
      const wx = (i * 97 + phase * 3) % WORLD_W;
      const wy = (i * 53 + ((i % 3) * 11)) % WORLD_H;
      const idx = wy * WORLD_W + wx;
      if (this.terrainMask[idx] === 0 && this.coastDist[idx] > 2) {
        fctx.fillStyle = (i + phase) % 2 === 0 ? '#74bce0' : '#4a98c4';
        fctx.fillRect(wx, wy, 3, 1);
      }
    }

    // Cruising boats with animated pixel wakes
    for (const boat of this.boats) {
      const cycle = (tSec * boat.speed + boat.t) % 2;
      const u = cycle <= 1 ? cycle : 2 - cycle;
      const forward = cycle <= 1;
      const bx = Math.round(boat.x1 + (boat.x2 - boat.x1) * u);
      const by = Math.round(boat.y1 + (boat.y2 - boat.y1) * u);

      // Wake trail behind boat
      const wakeDirX = forward ? -1 : 1;
      fctx.fillStyle = '#bfeaff';
      fctx.fillRect(bx + wakeDirX * 8, by + 3, 4, 1);
      fctx.fillStyle = '#7ec8e8';
      fctx.fillRect(bx + wakeDirX * 13, by + 3, 3, 1);

      if (boat.type === 'freighter') {
        fctx.fillStyle = '#18222a';
        fctx.fillRect(bx - 8, by, 17, 5);
        fctx.fillStyle = '#2c4863';
        fctx.fillRect(bx - 7, by + 1, 15, 3);
        fctx.fillStyle = '#b84032';
        fctx.fillRect(bx - 6, by + 3, 13, 1);
        fctx.fillStyle = '#ecece0';
        fctx.fillRect(bx - 2, by - 3, 5, 3);
      } else {
        fctx.fillStyle = '#1a2832';
        fctx.fillRect(bx - 5, by, 10, 4);
        fctx.fillStyle = '#e8f0f4';
        fctx.fillRect(bx - 4, by + 1, 8, 2);
        fctx.fillStyle = '#3c8cd4';
        fctx.fillRect(bx - 1, by - 2, 3, 2);
      }
    }

    // Moving street vehicles
    for (const car of this.vehicles) {
      const segCount = car.path.length - 1;
      const p = ((tSec * car.speed + car.progress) % 1) * segCount;
      const segIdx = Math.min(segCount - 1, Math.floor(p));
      const localT = p - segIdx;
      const [x1, y1] = car.path[segIdx];
      const [x2, y2] = car.path[segIdx + 1];
      const cx = Math.round(x1 + (x2 - x1) * localT);
      const cy = Math.round(y1 + (y2 - y1) * localT);
      if (cx >= 0 && cx < WORLD_W && cy >= 0 && cy < WORLD_H) {
        fctx.fillStyle = '#1a1e22';
        fctx.fillRect(cx - 2, cy - 1, 4, 3);
        fctx.fillStyle = car.color;
        fctx.fillRect(cx - 1, cy - 1, 3, 2);
      }
    }

    // Rising smokestack pixel puffs
    for (let sIdx = 0; sIdx < this.smokestacks.length; sIdx++) {
      const st = this.smokestacks[sIdx];
      for (let p = 0; p < 3; p++) {
        const age = (tSec * 0.65 + p * 0.33 + sIdx * 0.19) % 1;
        const px = Math.round(st.x + age * 8);
        const py = Math.round(st.y - 2 - age * 11);
        const sz = age < 0.4 ? 3 : 4;
        fctx.fillStyle = age > 0.65 ? 'rgba(220, 226, 230, 0.45)' : 'rgba(232, 236, 238, 0.78)';
        fctx.fillRect(px, py, sz, sz - 1);
      }
    }
  }

  _worldToCss(wx, wy) {
    const { scale, offsetX, offsetY } = this.viewTransform;
    return {
      x: Math.round(offsetX + wx * scale),
      y: Math.round(offsetY + wy * scale),
    };
  }

  _drawMapPinsOverlay(ctx, timeMs) {
    const tSec = timeMs * 0.001;
    const pins = this._getVisiblePins();
    let hoveredItem = null;

    for (const item of pins) {
      const { story, status, isCurrentCall, isRinging } = item;
      const { x: nx, y: ny, label = 'LEAD', color = '#ff4d4d' } = story.mapPin;
      const wpt = this.normalizedToWorld(nx, ny);
      const pos = this._worldToCss(wpt.x, wpt.y);
      const isHovered = this.hoveredStoryId === story.id;
      if (isHovered) hoveredItem = { item, pos };

      if (status === 'completed') {
        // Dimmed checkmarked state for completed stories
        ctx.fillStyle = '#0d1911';
        ctx.fillRect(pos.x - 10, pos.y - 18, 20, 18);
        ctx.fillStyle = isHovered ? '#66a854' : '#3e6e3a';
        ctx.fillRect(pos.x - 8, pos.y - 16, 16, 14);
        ctx.fillStyle = '#0d1911';
        ctx.fillRect(pos.x - 2, pos.y, 4, 4);

        // Crisp pixel checkmark
        ctx.fillStyle = '#d4f7b0';
        ctx.fillRect(pos.x - 4, pos.y - 9, 2, 2);
        ctx.fillRect(pos.x - 2, pos.y - 7, 2, 2);
        ctx.fillRect(pos.x, pos.y - 9, 2, 2);
        ctx.fillRect(pos.x + 2, pos.y - 11, 2, 2);
        ctx.fillRect(pos.x + 4, pos.y - 13, 2, 2);
        continue;
      }

      // Active / Urgent Lead Pin: pulsing rings + bobbing 8-bit beacon marker
      const pulseRate = isRinging ? 3.2 : 1.5;
      const pulse = (tSec * pulseRate) % 1;
      const ringRadius = Math.round(8 + pulse * 18);
      const alpha = Math.max(0, 0.85 * (1 - pulse));
      const [cr, cg, cb] = hexToRgb(color);

      // Stepped pixel pulse ring
      ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.strokeRect(
        pos.x - ringRadius,
        pos.y - Math.round(ringRadius * 0.55),
        ringRadius * 2,
        Math.round(ringRadius * 1.1)
      );

      if (isRinging || isCurrentCall) {
        const pulse2 = (tSec * pulseRate + 0.5) % 1;
        const r2 = Math.round(8 + pulse2 * 20);
        ctx.strokeStyle = `rgba(255, 245, 160, ${(0.75 * (1 - pulse2)).toFixed(2)})`;
        ctx.strokeRect(pos.x - r2, pos.y - Math.round(r2 * 0.55), r2 * 2, Math.round(r2 * 1.1));
      }

      // Ground anchor shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillRect(pos.x - 5, pos.y - 2, 10, 4);

      const bob = Math.round(Math.sin(tSec * 4.5) * 3);
      const py = pos.y + bob;

      // 8-bit pin stem & head
      ctx.fillStyle = '#111618';
      ctx.fillRect(pos.x - 3, py - 9, 6, 8);
      ctx.fillRect(pos.x - 11, py - 27, 22, 20);

      ctx.fillStyle = color;
      ctx.fillRect(pos.x - 9, py - 25, 18, 16);
      ctx.fillRect(pos.x - 1, py - 9, 2, 6);

      // Top highlight & center pixel core
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(pos.x - 7, py - 23, 5, 2);
      ctx.fillStyle = '#151c1e';
      ctx.fillRect(pos.x - 3, py - 19, 6, 6);
      ctx.fillStyle = isHovered || isRinging ? '#fff7b2' : '#ffffff';
      ctx.fillRect(pos.x - 2, py - 18, 4, 4);

      // Compact pixel label tag above pin
      ctx.font = '9px CoastalPixel, monospace';
      const tagText = isRinging ? `! ${label}` : label;
      const tw = Math.ceil(ctx.measureText(tagText).width);
      const boxW = tw + 10;
      const boxX = Math.round(pos.x - boxW / 2);
      const boxY = py - 43;

      ctx.fillStyle = 'rgba(7, 14, 10, 0.92)';
      ctx.fillRect(boxX, boxY, boxW, 14);
      ctx.strokeStyle = isHovered ? '#ffffff' : color;
      ctx.lineWidth = 2;
      ctx.strokeRect(boxX, boxY, boxW, 14);
      ctx.fillStyle = '#eef4c8';
      ctx.textBaseline = 'middle';
      ctx.fillText(tagText, boxX + 5, boxY + 7);
    }

    // Hover Tooltip Box
    if (hoveredItem && !this.pinPickerActive) {
      this._drawPinTooltip(ctx, hoveredItem.item, hoveredItem.pos);
    }
  }

  _drawPinTooltip(ctx, item, pos) {
    const { story, status, isRinging } = item;
    const pin = story.mapPin;
    const line1 = `${pin.label || 'LOCATION'}  [X:${String(Math.round(pin.x)).padStart(3, '0')} Y:${String(Math.round(pin.y)).padStart(3, '0')}]`;
    const line2 = story.title || story.id;
    const line3 =
      status === 'completed'
        ? 'CASE FILED ✓ (CLICK TO REVIEW)'
        : isRinging
          ? 'INCOMING SIGNAL — CLICK TO ANSWER'
          : 'ACTIVE LEAD — CLICK TO INVESTIGATE';

    ctx.font = '10px CoastalPixel, monospace';
    const w1 = ctx.measureText(line1).width;
    const w2 = ctx.measureText(line2).width;
    const w3 = ctx.measureText(line3).width;
    const boxW = Math.ceil(Math.max(w1, w2, w3)) + 18;
    const boxH = 52;

    const { cssW } = this.viewTransform;
    let bx = Math.round(pos.x - boxW / 2);
    bx = Math.max(8, Math.min((cssW || 800) - boxW - 8, bx));
    let by = pos.y - 98;
    if (by < 8) by = pos.y + 14;

    ctx.fillStyle = 'rgba(6, 15, 9, 0.96)';
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.strokeStyle = status === 'completed' ? '#6cb858' : pin.color || '#a2e864';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, boxW, boxH);

    ctx.textBaseline = 'top';
    ctx.fillStyle = '#b9f574';
    ctx.fillText(line1, bx + 9, by + 7);
    ctx.fillStyle = '#f2f4d0';
    ctx.fillText(line2, bx + 9, by + 21);
    ctx.fillStyle = status === 'completed' ? '#7ec468' : '#ffcf66';
    ctx.fillText(line3, bx + 9, by + 35);
  }

  _drawDebugCrosshair(ctx) {
    const wpt = this.normalizedToWorld(this.cursorNorm.x, this.cursorNorm.y);
    const pos = this._worldToCss(wpt.x, wpt.y);
    const rx = Math.round(this.cursorNorm.x);
    const ry = Math.round(this.cursorNorm.y);

    ctx.strokeStyle = '#c8ff68';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pos.x - 14, pos.y);
    ctx.lineTo(pos.x + 14, pos.y);
    ctx.moveTo(pos.x, pos.y - 14);
    ctx.lineTo(pos.x, pos.y + 14);
    ctx.stroke();

    ctx.strokeRect(pos.x - 5, pos.y - 5, 10, 10);

    const label = `"x": ${rx}, "y": ${ry}`;
    ctx.font = '10px CoastalPixel, monospace';
    const tw = Math.ceil(ctx.measureText(label).width) + 12;
    const lx = Math.min((this.viewTransform.cssW || 800) - tw - 8, pos.x + 12);
    const ly = Math.max(8, pos.y - 26);

    ctx.fillStyle = 'rgba(8, 18, 10, 0.94)';
    ctx.fillRect(lx, ly, tw, 18);
    ctx.strokeStyle = '#c8ff68';
    ctx.strokeRect(lx, ly, tw, 18);
    ctx.fillStyle = '#e8ffb8';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, lx + 6, ly + 9);
  }
}

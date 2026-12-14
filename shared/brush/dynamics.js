(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const TWO_PI = Math.PI * 2;
  const TEX_SIZE = 256;
  const TEX_MASK = TEX_SIZE - 1;
  const TIP_SIZE = 64;

  function clamp01(v) {
    return v <= 0 ? 0 : v >= 1 ? 1 : v;
  }

  function applyCurve(x, curve) {
    if (ns.pressure && typeof ns.pressure.applyPressureCurve === 'function') {
      return ns.pressure.applyPressureCurve(x, curve);
    }
    const c = curve || { low: 0, high: 1, bend: 0 };
    const low = c.low || 0;
    const high = c.high !== undefined ? c.high : 1;
    const bend = c.bend || 0;
    if (x <= low) return 0;
    if (x >= high || high <= low) return 1;
    const t = (x - low) / (high - low);
    if (Math.abs(bend) < 1e-6) return t;
    const gamma = Math.pow(2, -bend);
    return clamp01(Math.pow(t, gamma));
  }

  // ==================== SEEDED PRNG (Mulberry32 — DY4, M44) ====================
  // Never uses Math.random(); reset with the same seed per stroke so replays are bit-identical.
  function createSeededRng(seed) {
    let state = (seed === undefined ? 0x9e3779b9 : (seed | 0)) >>> 0;
    return {
      seed: state,
      next: function () {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      },
      reset: function (newSeed) {
        state = (newSeed === undefined ? this.seed : (newSeed | 0)) >>> 0;
      }
    };
  }

  // ==================== SPEED TRACKER (Screen px/s from sample timestamps — DY2, M44) ====================
  function SpeedTracker(opts) {
    const o = opts || {};
    this.maxSpeedPxPerSec = o.maxSpeedPxPerSec > 0 ? o.maxSpeedPxPerSec : 2000;
    this.smoothingAlpha = o.smoothingAlpha !== undefined ? clamp01(o.smoothingAlpha) : 0.35;
    this.reset();
  }

  SpeedTracker.prototype.reset = function () {
    this.hasLast = false;
    this.hasSpeed = false;
    this.lastScreenX = 0;
    this.lastScreenY = 0;
    this.lastTimeMs = 0;
    this.pendingDist = 0;
    this.speedPxPerSec = 0;
  };

  // Feed screen-space (x, y) and sample timestamp (timeMs) — NEVER doc coords or frame times!
  SpeedTracker.prototype.push = function (screenX, screenY, timeMs) {
    if (!this.hasLast) {
      this.hasLast = true;
      this.lastScreenX = screenX;
      this.lastScreenY = screenY;
      this.lastTimeMs = timeMs;
      this.pendingDist = 0;
      this.speedPxPerSec = 0;
      return 0;
    }
    const dist = Math.hypot(screenX - this.lastScreenX, screenY - this.lastScreenY);
    const dtMs = timeMs - this.lastTimeMs;
    this.lastScreenX = screenX;
    this.lastScreenY = screenY;
    if (dtMs <= 1e-6) {
      // Two samples with identical timestamp (e.g. burst): accumulate distance until time advances
      this.pendingDist += dist;
      return this.speedPxPerSec;
    }
    const totalDist = this.pendingDist + dist;
    this.pendingDist = 0;
    this.lastTimeMs = timeMs;
    const inst = (totalDist * 1000) / dtMs;
    if (!this.hasSpeed) {
      this.speedPxPerSec = inst;
      this.hasSpeed = true;
    } else {
      this.speedPxPerSec = this.speedPxPerSec + (inst - this.speedPxPerSec) * this.smoothingAlpha;
    }
    return this.speedPxPerSec;
  };

  SpeedTracker.prototype.getNormalized = function () {
    return clamp01(this.speedPxPerSec / this.maxSpeedPxPerSec);
  };

  // ==================== DYNAMICS EVALUATION (DY1) ====================

  const DYNAMIC_INPUTS = ['pressure', 'tiltAmount', 'tiltDirection', 'twist', 'speed', 'random'];
  const DYNAMIC_SETTINGS = ['size', 'opacity', 'flow', 'angle', 'scatter', 'strength'];

  function normalizeAngle01(rad) {
    const wrapped = ((rad % TWO_PI) + TWO_PI) % TWO_PI;
    return wrapped / TWO_PI;
  }

  function normalizeDeg01(deg) {
    const wrapped = ((deg % 360) + 360) % 360;
    return wrapped / 360;
  }

  function buildInputState(sample, speedNormalized, randomVal) {
    const alt = sample.altitude !== undefined ? sample.altitude : (Math.PI * 0.5);
    const az = sample.azimuth !== undefined ? sample.azimuth : 0;
    const twistDeg = sample.twist !== undefined ? sample.twist : 0;
    return {
      pressure: clamp01(sample.pressure !== undefined ? sample.pressure : 1),
      tiltAmount: clamp01(1 - alt / (Math.PI * 0.5)),
      tiltDirection: normalizeAngle01(az),
      twist: normalizeDeg01(twistDeg),
      speed: clamp01(speedNormalized || 0),
      random: clamp01(randomVal !== undefined ? randomVal : 0.5)
    };
  }

  // Evaluate all enabled pairings against base brush settings.
  // Multiplicative settings (size, opacity, flow, strength) scale by curve(input).
  // Angle adds curve(input) * 2*PI. Scatter produces a sideways offset factor.
  function evaluateDynamics(base, pairings, inputState, scatterSign) {
    const out = {
      size: base.size !== undefined ? base.size : 16,
      opacity: base.opacity !== undefined ? base.opacity : 1,
      flow: base.flow !== undefined ? base.flow : 1,
      strength: base.strength !== undefined ? base.strength : 0.7,
      angleRad: base.angleRad !== undefined ? base.angleRad : 0,
      scatterPx: 0
    };
    const baseScatter = base.scatter || 0;
    let scatterMod = baseScatter > 0 ? 1 : 0;
    let hasScatterPairing = false;

    if (Array.isArray(pairings)) {
      for (let i = 0; i < pairings.length; i++) {
        const p = pairings[i];
        if (!p || p.enabled === false) continue;
        const rawIn = inputState[p.input];
        if (rawIn === undefined) continue;
        const y = applyCurve(rawIn, p.curve);
        switch (p.setting) {
          case 'size':
            out.size *= y;
            break;
          case 'opacity':
            out.opacity *= y;
            break;
          case 'flow':
            out.flow *= y;
            break;
          case 'strength':
            out.strength *= y;
            break;
          case 'angle':
            out.angleRad += y * TWO_PI;
            break;
          case 'scatter':
            hasScatterPairing = true;
            scatterMod = hasScatterPairing && scatterMod === 1 ? y : scatterMod * y;
            break;
        }
      }
    }

    if (baseScatter > 0 || hasScatterPairing) {
      const sign = scatterSign !== undefined ? scatterSign : ((inputState.random - 0.5) * 2);
      const amp = baseScatter > 0 ? baseScatter : (out.size * 0.5);
      out.scatterPx = sign * amp * (hasScatterPairing ? scatterMod : 1);
    }
    return out;
  }

  // ==================== PROCEDURAL GREYSCALE TIPS (Backward Bilinear + Mirror Flip) ====================

  function buildRoundTip(size) {
    const data = new Float32Array(size * size);
    const half = (size - 1) * 0.5;
    for (let y = 0; y < size; y++) {
      const ny = (y - half) / half;
      for (let x = 0; x < size; x++) {
        const nx = (x - half) / half;
        const d = Math.hypot(nx, ny);
        if (d >= 1) data[y * size + x] = 0;
        else if (d <= 0.85) data[y * size + x] = 1;
        else {
          const t = clamp01((1 - d) / 0.15);
          data[y * size + x] = t * t * (3 - 2 * t);
        }
      }
    }
    return { id: 'round', label: 'Round', size, data, isCircle: true };
  }

  // Flat calligraphy chisel: wide along local X (angle=0 -> horizontal), thin along local Y (~0.18 aspect)
  function buildChiselTip(size) {
    const data = new Float32Array(size * size);
    const half = (size - 1) * 0.5;
    const rx = 0.94;
    const ry = 0.18;
    const feather = 0.08;
    for (let y = 0; y < size; y++) {
      const ny = Math.abs((y - half) / half);
      for (let x = 0; x < size; x++) {
        const nx = Math.abs((x - half) / half);
        // Rounded stadium box
        const dx = Math.max(0, nx - (rx - ry));
        const dy = ny;
        const d = Math.hypot(dx, dy);
        if (d >= ry) data[y * size + x] = 0;
        else if (d <= ry - feather) data[y * size + x] = 1;
        else {
          const t = clamp01((ry - d) / feather);
          data[y * size + x] = t * t * (3 - 2 * t);
        }
      }
    }
    return { id: 'chisel', label: 'Chisel', size, data, isCircle: false };
  }

  // Multi-bristle tip (deterministic seeded bristles)
  function buildBristleTip(size) {
    const data = new Float32Array(size * size);
    const half = (size - 1) * 0.5;
    const rng = createSeededRng(0x51a7beef);
    const bristles = [];
    for (let i = 0; i < 42; i++) {
      const a = rng.next() * TWO_PI;
      const r = Math.sqrt(rng.next()) * 0.82;
      bristles.push({
        x: Math.cos(a) * r,
        y: Math.sin(a) * r * 0.65,
        rad: 0.07 + rng.next() * 0.09,
        w: 0.65 + rng.next() * 0.35
      });
    }
    for (let y = 0; y < size; y++) {
      const ny = (y - half) / half;
      for (let x = 0; x < size; x++) {
        const nx = (x - half) / half;
        let maxV = 0;
        for (let b = 0; b < bristles.length; b++) {
          const br = bristles[b];
          const d = Math.hypot(nx - br.x, ny - br.y);
          if (d < br.rad) {
            const v = br.w * (1 - (d / br.rad) * (d / br.rad));
            if (v > maxV) maxV = v;
          }
        }
        data[y * size + x] = clamp01(maxV);
      }
    }
    return { id: 'bristle', label: 'Bristle', size, data, isCircle: false };
  }

  // Rough textured charcoal tip
  function buildCharcoalTip(size) {
    const data = new Float32Array(size * size);
    const half = (size - 1) * 0.5;
    const rng = createSeededRng(0x3c4a9107);
    const noise = new Float32Array(size * size);
    for (let i = 0; i < noise.length; i++) noise[i] = rng.next();
    for (let y = 0; y < size; y++) {
      const ny = (y - half) / half;
      for (let x = 0; x < size; x++) {
        const nx = (x - half) / half;
        const d = Math.hypot(nx, ny * 1.15);
        if (d >= 0.96) { data[y * size + x] = 0; continue; }
        const base = clamp01((0.96 - d) / 0.35);
        // Smooth-ish multi-octave noise
        const n0 = noise[y * size + x];
        const n1 = noise[(y >> 1) * size + (x >> 1)];
        const n2 = noise[(y >> 2) * size + (x >> 2)];
        const g = 0.25 + 0.75 * (n0 * 0.3 + n1 * 0.4 + n2 * 0.3);
        data[y * size + x] = clamp01(base * g * 1.35);
      }
    }
    return { id: 'charcoal', label: 'Charcoal', size, data, isCircle: false };
  }

  // Explicitly lopsided / chiral "L-flag" tip (asymmetric in BOTH X and Y — catches rotate-vs-mirror bugs in SY1!)
  function buildLopsidedTip(size) {
    const data = new Float32Array(size * size);
    const half = (size - 1) * 0.5;
    for (let y = 0; y < size; y++) {
      const ny = (y - half) / half; // -1..1
      for (let x = 0; x < size; x++) {
        const nx = (x - half) / half; // -1..1
        // Strong vertical bar on the LEFT (nx in [-0.75, -0.15], ny in [-0.75, 0.75])
        // + flag arm sticking RIGHT at the TOP ONLY (nx in [-0.15, 0.75], ny in [-0.75, -0.15])
        const inBar = (nx >= -0.75 && nx <= -0.15 && ny >= -0.75 && ny <= 0.75);
        const inFlag = (nx >= -0.15 && nx <= 0.75 && ny >= -0.75 && ny <= -0.15);
        data[y * size + x] = (inBar || inFlag) ? 1.0 : 0.0;
      }
    }
    return { id: 'lopsided', label: 'Lopsided (L)', size, data, isCircle: false };
  }

  const TIPS = {
    round: buildRoundTip(TIP_SIZE),
    chisel: buildChiselTip(TIP_SIZE),
    bristle: buildBristleTip(TIP_SIZE),
    charcoal: buildCharcoalTip(TIP_SIZE),
    lopsided: buildLopsidedTip(TIP_SIZE)
  };
  const TIP_LIST = [TIPS.round, TIPS.chisel, TIPS.bristle, TIPS.charcoal, TIPS.lopsided];

  function getTip(id) {
    return TIPS[id] || TIPS.round;
  }

  // Bilinear sample from normalized tip coordinates u, v in [-1, 1]
  function sampleTipBilinear(tip, u, v) {
    if (u < -1 || u > 1 || v < -1 || v > 1) return 0;
    const s = tip.size;
    const sm1 = s - 1;
    const fx = (u * 0.5 + 0.5) * sm1;
    const fy = (v * 0.5 + 0.5) * sm1;
    const x0 = fx | 0;
    const y0 = fy | 0;
    const x1 = x0 < sm1 ? x0 + 1 : sm1;
    const y1 = y0 < sm1 ? y0 + 1 : sm1;
    const tx = fx - x0;
    const ty = fy - y0;
    const d = tip.data;
    const r0 = y0 * s;
    const r1 = y1 * s;
    const v0 = d[r0 + x0] + (d[r0 + x1] - d[r0 + x0]) * tx;
    const v1 = d[r1 + x0] + (d[r1 + x1] - d[r1 + x0]) * tx;
    return v0 + (v1 - v0) * ty;
  }

  function resolveTipAngle(mode, fixedAngleRad, strokeDirRad, docTiltAzimuthRad) {
    const base = fixedAngleRad || 0;
    if (mode === 'stroke') return (strokeDirRad || 0) + base;
    if (mode === 'tilt') return (docTiltAzimuthRad || 0) + base;
    return base;
  }

  // ==================== DOCUMENT-FIXED TEXTURE LUTs (256x256 precomputed) ====================

  function buildPaperTexture() {
    const lut = new Float32Array(TEX_SIZE * TEX_SIZE);
    const freq = TWO_PI / TEX_SIZE;
    for (let y = 0; y < TEX_SIZE; y++) {
      for (let x = 0; x < TEX_SIZE; x++) {
        const a = Math.sin(x * 13 * freq + y * 7 * freq);
        const b = Math.cos(x * 29 * freq - y * 23 * freq);
        const c = Math.sin((x + y) * 19 * freq) * Math.cos((x - y) * 11 * freq);
        let h = ((x * 374761393 + y * 668265263) ^ ((x * 1274126177) >>> 0)) >>> 0;
        h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
        const hash = ((h ^ (h >>> 16)) >>> 0) / 4294967295;
        const v = 0.5 + 0.2 * a + 0.15 * b + 0.1 * c + 0.18 * (hash - 0.5);
        lut[(y << 8) | x] = clamp01(v);
      }
    }
    return { id: 'paper', label: 'Paper Grain', size: TEX_SIZE, mask: TEX_MASK, lut };
  }

  function buildCanvasTexture() {
    const lut = new Float32Array(TEX_SIZE * TEX_SIZE);
    const period = 8; // 8-px weave repeat, divides 256 cleanly!
    const k = TWO_PI / period;
    for (let y = 0; y < TEX_SIZE; y++) {
      const cy = Math.cos(y * k);
      for (let x = 0; x < TEX_SIZE; x++) {
        const cx = Math.cos(x * k);
        // Alternating warp/weft bump
        const checker = (((x >> 2) + (y >> 2)) & 1) ? 1 : -1;
        const weave = 0.55 + 0.25 * cx + 0.25 * cy + 0.12 * checker * (cx - cy);
        lut[(y << 8) | x] = clamp01(weave);
      }
    }
    return { id: 'canvas', label: 'Canvas Weave', size: TEX_SIZE, mask: TEX_MASK, lut };
  }

  function buildStippleTexture() {
    const lut = new Float32Array(TEX_SIZE * TEX_SIZE);
    const rng = createSeededRng(0x7e571bb1);
    for (let i = 0; i < lut.length; i++) {
      const r = rng.next();
      // High-contrast toothy stipple
      lut[i] = r < 0.28 ? 0.12 : r > 0.72 ? 1.0 : 0.45 + (r - 0.28) * 1.1;
    }
    return { id: 'stipple', label: 'Stipple', size: TEX_SIZE, mask: TEX_MASK, lut };
  }

  const TEXTURES = {
    none: { id: 'none', label: 'None', size: 0, mask: 0, lut: null },
    paper: buildPaperTexture(),
    canvas: buildCanvasTexture(),
    stipple: buildStippleTexture()
  };
  const TEXTURE_LIST = [TEXTURES.none, TEXTURES.paper, TEXTURES.canvas, TEXTURES.stipple];

  function getTexture(id) {
    return TEXTURES[id] || TEXTURES.none;
  }

  function sampleTexture(tex, px, py, scale, strength) {
    if (!tex || !tex.lut || !(strength > 0)) return 1;
    const invScale = scale > 0 ? (1 / scale) : 1;
    const tx = Math.floor(px * invScale) & TEX_MASK;
    const ty = Math.floor(py * invScale) & TEX_MASK;
    return (1 - strength) + strength * tex.lut[(ty << 8) | tx];
  }

  const api = {
    DYNAMIC_INPUTS,
    DYNAMIC_SETTINGS,
    applyCurve,
    createSeededRng,
    SpeedTracker,
    buildInputState,
    evaluateDynamics,
    TIPS,
    TIP_LIST,
    getTip,
    sampleTipBilinear,
    resolveTipAngle,
    TEXTURES,
    TEXTURE_LIST,
    getTexture,
    sampleTexture
  };
  ns.dynamics = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

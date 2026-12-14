(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});

  function clamp01(v) {
    return v <= 0 ? 0 : v >= 1 ? 1 : v;
  }

  // Exact sRGB <-> linear light conversions (Part 3, 5-blend-modes-and-colour.md, BM4)
  function toLinear(c) {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function toSrgb(c) {
    const x = clamp01(c);
    return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  }

  // Artist-grouped blend mode menu (Part 3, 5-blend-modes-and-colour.md & stage-3a-compositing.md)
  const BLEND_MODE_GROUPS = [
    { label: 'Normal', modes: [{ id: 'normal', label: 'Normal' }] },
    {
      label: 'Darkening',
      modes: [
        { id: 'multiply', label: 'Multiply' },
        { id: 'darken', label: 'Darken' },
        { id: 'color-burn', label: 'Colour burn' }
      ]
    },
    {
      label: 'Lightening',
      modes: [
        { id: 'screen', label: 'Screen' },
        { id: 'lighten', label: 'Lighten' },
        { id: 'color-dodge', label: 'Colour dodge' },
        { id: 'add', label: 'Add' }
      ]
    },
    {
      label: 'Contrast',
      modes: [
        { id: 'overlay', label: 'Overlay' },
        { id: 'soft-light', label: 'Soft light' },
        { id: 'hard-light', label: 'Hard light' }
      ]
    },
    {
      label: 'Comparing',
      modes: [
        { id: 'difference', label: 'Difference' },
        { id: 'exclusion', label: 'Exclusion' }
      ]
    },
    {
      label: 'Colour',
      modes: [
        { id: 'hue', label: 'Hue' },
        { id: 'saturation', label: 'Saturation' },
        { id: 'color', label: 'Colour' },
        { id: 'luminosity', label: 'Luminosity' }
      ]
    }
  ];

  const ALL_BLEND_MODES = [];
  const BLEND_MODE_LABELS = {};
  for (let gi = 0; gi < BLEND_MODE_GROUPS.length; gi++) {
    const ms = BLEND_MODE_GROUPS[gi].modes;
    for (let mi = 0; mi < ms.length; mi++) {
      ALL_BLEND_MODES.push(ms[mi].id);
      BLEND_MODE_LABELS[ms[mi].id] = ms[mi].label;
    }
  }

  // Separable channel formula B(cb, cs) for values in [0, 1] (W3C Compositing and Blending + Add)
  function blendChannel(mode, cb, cs) {
    switch (mode) {
      case 'normal': return cs;
      case 'multiply': return cb * cs;
      case 'darken': return cb < cs ? cb : cs;
      case 'color-burn':
        if (cb >= 1) return 1;
        if (cs <= 0) return 0;
        return 1 - Math.min(1, (1 - cb) / cs);
      case 'screen': return cb + cs - cb * cs;
      case 'lighten': return cb > cs ? cb : cs;
      case 'color-dodge':
        if (cb <= 0) return 0;
        if (cs >= 1) return 1;
        return Math.min(1, cb / (1 - cs));
      case 'add': return Math.min(1, cb + cs);
      case 'overlay':
        return cb <= 0.5 ? (2 * cb * cs) : (1 - 2 * (1 - cb) * (1 - cs));
      case 'hard-light':
        return cs <= 0.5 ? (2 * cb * cs) : (1 - 2 * (1 - cb) * (1 - cs));
      case 'soft-light':
        if (cs <= 0.5) {
          return cb - (1 - 2 * cs) * cb * (1 - cb);
        } else {
          const d = cb <= 0.25 ? ((16 * cb - 12) * cb + 4) * cb : Math.sqrt(cb);
          return cb + (2 * cs - 1) * (d - cb);
        }
      case 'difference': return Math.abs(cb - cs);
      case 'exclusion': return cb + cs - 2 * cb * cs;
      default: return cs;
    }
  }

  // W3C non-separable helpers: Lum, Sat, ClipColor, SetLum, SetSat
  function lum(r, g, b) {
    return 0.3 * r + 0.59 * g + 0.11 * b;
  }

  function sat(r, g, b) {
    const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
    return mx - mn;
  }

  function clipColor(r, g, b, out) {
    const l = lum(r, g, b);
    const n = r < g ? (r < b ? r : b) : (g < b ? g : b);
    const x = r > g ? (r > b ? r : b) : (g > b ? g : b);
    if (n < 0) {
      const denom = l - n;
      if (denom > 1e-12) {
        r = l + ((r - l) * l) / denom;
        g = l + ((g - l) * l) / denom;
        b = l + ((b - l) * l) / denom;
      } else {
        r = g = b = l;
      }
    }
    if (x > 1) {
      const denom = x - l;
      if (denom > 1e-12) {
        r = l + ((r - l) * (1 - l)) / denom;
        g = l + ((g - l) * (1 - l)) / denom;
        b = l + ((b - l) * (1 - l)) / denom;
      } else {
        r = g = b = l;
      }
    }
    out[0] = clamp01(r);
    out[1] = clamp01(g);
    out[2] = clamp01(b);
  }

  function setLum(r, g, b, l, out) {
    const d = l - lum(r, g, b);
    clipColor(r + d, g + d, b + d, out);
  }

  function setSat(r, g, b, s, out) {
    // Identify min, mid, max channel indices without heap allocations
    let c0 = r, c1 = g, c2 = b;
    let iMin, iMid, iMax;
    if (c0 <= c1) {
      if (c1 <= c2) { iMin = 0; iMid = 1; iMax = 2; }
      else if (c0 <= c2) { iMin = 0; iMid = 2; iMax = 1; }
      else { iMin = 2; iMid = 0; iMax = 1; }
    } else {
      if (c0 <= c2) { iMin = 1; iMid = 0; iMax = 2; }
      else if (c1 <= c2) { iMin = 1; iMid = 2; iMax = 0; }
      else { iMin = 2; iMid = 1; iMax = 0; }
    }
    const vals = [c0, c1, c2];
    const vMin = vals[iMin], vMid = vals[iMid], vMax = vals[iMax];
    if (vMax > vMin) {
      vals[iMid] = ((vMid - vMin) * s) / (vMax - vMin);
      vals[iMax] = s;
    } else {
      vals[iMid] = 0;
      vals[iMax] = 0;
    }
    vals[iMin] = 0;
    out[0] = vals[0];
    out[1] = vals[1];
    out[2] = vals[2];
  }

  const _satTmp = [0, 0, 0];

  // Blend straight RGB (0..1) backdrop (br,bg,bb) and source (sr,sg,sb) into out[0..2]
  function blendRgb(mode, br, bg, bb, sr, sg, sb, out) {
    if (mode === 'normal') {
      out[0] = sr; out[1] = sg; out[2] = sb; return;
    }
    if (mode === 'hue') {
      setSat(sr, sg, sb, sat(br, bg, bb), _satTmp);
      setLum(_satTmp[0], _satTmp[1], _satTmp[2], lum(br, bg, bb), out);
      return;
    }
    if (mode === 'saturation') {
      setSat(br, bg, bb, sat(sr, sg, sb), _satTmp);
      setLum(_satTmp[0], _satTmp[1], _satTmp[2], lum(br, bg, bb), out);
      return;
    }
    if (mode === 'color') {
      setLum(sr, sg, sb, lum(br, bg, bb), out);
      return;
    }
    if (mode === 'luminosity') {
      setLum(br, bg, bb, lum(sr, sg, sb), out);
      return;
    }
    out[0] = blendChannel(mode, br, sr);
    out[1] = blendChannel(mode, bg, sg);
    out[2] = blendChannel(mode, bb, sb);
  }

  // ==================== ADJUSTMENTS (Part 3, 7-adjustment-layers.md, AJ1-AJ3) ====================

  function createDefaultAdjustmentParams(adjustType) {
    if (adjustType === 'hsl') return { hue: 0, saturation: 0, lightness: 0 };
    if (adjustType === 'levels') return { inBlack: 0, inWhite: 1, gamma: 1, outBlack: 0, outWhite: 1 };
    return {}; // invert
  }

  function rgbToHsl(r, g, b, out) {
    const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
    const l = (mx + mn) * 0.5;
    const d = mx - mn;
    let h = 0, s = 0;
    if (d > 1e-9) {
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
      else if (mx === g) h = ((b - r) / d + 2) * 60;
      else h = ((r - g) / d + 4) * 60;
    }
    out[0] = h;
    out[1] = s;
    out[2] = l;
  }

  function hue2rgb(p, q, t) {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 0.5) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  }

  function hslToRgb(h, s, l, out) {
    if (s <= 1e-9) {
      out[0] = out[1] = out[2] = clamp01(l);
      return;
    }
    const hn = (((h % 360) + 360) % 360) / 360;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    out[0] = clamp01(hue2rgb(p, q, hn + 1 / 3));
    out[1] = clamp01(hue2rgb(p, q, hn));
    out[2] = clamp01(hue2rgb(p, q, hn - 1 / 3));
  }

  function buildLevelsLut(params) {
    const p = params || {};
    const inB = clamp01(p.inBlack !== undefined ? p.inBlack : 0);
    const inW = clamp01(p.inWhite !== undefined ? p.inWhite : 1);
    const gamma = Math.max(0.05, Math.min(10, p.gamma !== undefined ? p.gamma : 1));
    const outB = clamp01(p.outBlack !== undefined ? p.outBlack : 0);
    const outW = clamp01(p.outWhite !== undefined ? p.outWhite : 1);
    const invSpan = inW > inB + 1e-6 ? 1 / (inW - inB) : 0;
    const invGamma = 1 / gamma;
    const lut = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const c = i / 255;
      let t = invSpan > 0 ? clamp01((c - inB) * invSpan) : (c >= inW ? 1 : 0);
      if (t > 0 && t < 1 && invGamma !== 1) t = Math.pow(t, invGamma);
      lut[i] = clamp01(outB + t * (outW - outB));
    }
    return lut;
  }

  function applyLevelsChannel(c, params) {
    const p = params || {};
    const inB = clamp01(p.inBlack !== undefined ? p.inBlack : 0);
    const inW = clamp01(p.inWhite !== undefined ? p.inWhite : 1);
    const gamma = Math.max(0.05, Math.min(10, p.gamma !== undefined ? p.gamma : 1));
    const outB = clamp01(p.outBlack !== undefined ? p.outBlack : 0);
    const outW = clamp01(p.outWhite !== undefined ? p.outWhite : 1);
    let t = inW > inB + 1e-6 ? clamp01((c - inB) / (inW - inB)) : (c >= inW ? 1 : 0);
    if (t > 0 && t < 1 && gamma !== 1) t = Math.pow(t, 1 / gamma);
    return clamp01(outB + t * (outW - outB));
  }

  const _hslTmp = [0, 0, 0];

  // Apply adjustment to straight RGB (0..1) into out[0..2]
  function applyAdjustmentRgb(adjustType, params, r, g, b, out, levelsLut) {
    if (adjustType === 'invert') {
      out[0] = 1 - r;
      out[1] = 1 - g;
      out[2] = 1 - b;
      return;
    }
    if (adjustType === 'levels') {
      if (levelsLut) {
        out[0] = levelsLut[(r * 255 + 0.5) | 0];
        out[1] = levelsLut[(g * 255 + 0.5) | 0];
        out[2] = levelsLut[(b * 255 + 0.5) | 0];
      } else {
        out[0] = applyLevelsChannel(r, params);
        out[1] = applyLevelsChannel(g, params);
        out[2] = applyLevelsChannel(b, params);
      }
      return;
    }
    if (adjustType === 'hsl') {
      const p = params || {};
      const hueShift = p.hue || 0;
      const satAdj = p.saturation || 0;
      const lightAdj = p.lightness || 0;
      rgbToHsl(r, g, b, _hslTmp);
      let h = _hslTmp[0] + hueShift;
      let s = clamp01(_hslTmp[1] * (1 + satAdj));
      let l = _hslTmp[2];
      if (lightAdj > 0) l = l + (1 - l) * lightAdj;
      else if (lightAdj < 0) l = l * (1 + lightAdj);
      l = clamp01(l);
      hslToRgb(h, s, l, out);
      return;
    }
    out[0] = r; out[1] = g; out[2] = b;
  }

  const api = {
    BLEND_MODE_GROUPS,
    ALL_BLEND_MODES,
    BLEND_MODE_LABELS,
    toLinear,
    toSrgb,
    blendChannel,
    blendRgb,
    lum,
    sat,
    createDefaultAdjustmentParams,
    buildLevelsLut,
    applyLevelsChannel,
    applyAdjustmentRgb
  };
  ns.blend = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

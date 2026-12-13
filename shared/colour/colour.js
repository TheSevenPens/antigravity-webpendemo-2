(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function clampByte(v) {
    return clamp(Math.round(v), 0, 255);
  }

  function normHue(h) {
    if (!Number.isFinite(h)) return 0;
    let x = h % 360;
    if (x < 0) x += 360;
    return x;
  }

  // Exact RGB (0..255) -> HSV (h in [0,360), s in [0,1], v in [0,1]).
  // Preserves fallbackHue when saturation is 0 (greys & black — K2).
  function rgbToHsv(r, g, b, fallbackHue) {
    const rn = clamp(r, 0, 255) / 255;
    const gn = clamp(g, 0, 255) / 255;
    const bn = clamp(b, 0, 255) / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;
    const v = max;
    const s = max === 0 ? 0 : d / max;
    let h;
    if (d === 0) {
      h = normHue(fallbackHue !== undefined ? fallbackHue : 0);
    } else {
      if (max === rn) h = 60 * (((gn - bn) / d) % 6);
      else if (max === gn) h = 60 * ((bn - rn) / d + 2);
      else h = 60 * ((rn - gn) / d + 4);
      h = normHue(h);
    }
    return { h, s, v };
  }

  // Exact HSV -> RGB (0..255 integer bytes).
  function hsvToRgb(h, s, v) {
    const hn = normHue(h);
    const sn = clamp(s, 0, 1);
    const vn = clamp(v, 0, 1);
    const c = vn * sn;
    const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
    const m = vn - c;
    let r1 = 0, g1 = 0, b1 = 0;
    if (hn < 60) { r1 = c; g1 = x; b1 = 0; }
    else if (hn < 120) { r1 = x; g1 = c; b1 = 0; }
    else if (hn < 180) { r1 = 0; g1 = c; b1 = x; }
    else if (hn < 240) { r1 = 0; g1 = x; b1 = c; }
    else if (hn < 300) { r1 = x; g1 = 0; b1 = c; }
    else { r1 = c; g1 = 0; b1 = x; }
    return {
      r: clampByte((r1 + m) * 255),
      g: clampByte((g1 + m) * 255),
      b: clampByte((b1 + m) * 255)
    };
  }

  function rgbToUnit(rgb) {
    return {
      r: clamp(rgb.r, 0, 255) / 255,
      g: clamp(rgb.g, 0, 255) / 255,
      b: clamp(rgb.b, 0, 255) / 255
    };
  }

  function rgbToHex(r, g, b) {
    const hex2 = n => clampByte(n).toString(16).padStart(2, '0');
    return '#' + hex2(r) + hex2(g) + hex2(b);
  }

  // Parse #rgb, rgb, #rrggbb, rrggbb. Reject anything else with null (K3).
  function parseHex(str) {
    if (typeof str !== 'string') return null;
    const s = str.trim();
    const m3 = /^#?([0-9a-fA-F]{3})$/.exec(s);
    if (m3) {
      const h = m3[1];
      return {
        r: parseInt(h[0] + h[0], 16),
        g: parseInt(h[1] + h[1], 16),
        b: parseInt(h[2] + h[2], 16)
      };
    }
    const m6 = /^#?([0-9a-fA-F]{6})$/.exec(s);
    if (m6) {
      const h = m6[1];
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16)
      };
    }
    return null;
  }

  // sRGB (0..255) -> Oklab/OKLCH perceptual lightness L in [0, 1] (Björn Ottosson 2020 — K9).
  function srgbToLinear(c) {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function rgbToOklchLightness(r, g, b) {
    const rl = srgbToLinear(clamp(r, 0, 255) / 255);
    const gl = srgbToLinear(clamp(g, 0, 255) / 255);
    const bl = srgbToLinear(clamp(b, 0, 255) / 255);
    const l = 0.4122214708 * rl + 0.5363325363 * gl + 0.0514459929 * bl;
    const m = 0.2119034982 * rl + 0.6806995451 * gl + 0.1073969566 * bl;
    const s = 0.0883024619 * rl + 0.2817188376 * gl + 0.6299787005 * bl;
    const l_ = Math.cbrt(l);
    const m_ = Math.cbrt(m);
    const s_ = Math.cbrt(s);
    return clamp(0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_, 0, 1);
  }

  // Stateful foreground/background HSV + recent colours used on canvas (max 8, newest first, no duplicates).
  function ColourState(options) {
    const o = options || {};
    this.maxRecent = o.maxRecent || 8;
    // Default foreground: dark ink blue-charcoal (#141a24); background: white (#ffffff)
    this.fg = o.fgHsv ? { h: normHue(o.fgHsv.h), s: clamp(o.fgHsv.s, 0, 1), v: clamp(o.fgHsv.v, 0, 1) }
      : rgbToHsv(20, 26, 36, 218);
    this.bg = o.bgHsv ? { h: normHue(o.bgHsv.h), s: clamp(o.bgHsv.s, 0, 1), v: clamp(o.bgHsv.v, 0, 1) }
      : { h: 218, s: 0, v: 1 };
    this.recent = [];
  }

  ColourState.prototype.getFgRgb = function () {
    return hsvToRgb(this.fg.h, this.fg.s, this.fg.v);
  };

  ColourState.prototype.getBgRgb = function () {
    return hsvToRgb(this.bg.h, this.bg.s, this.bg.v);
  };

  ColourState.prototype.getFgUnit = function () {
    return rgbToUnit(this.getFgRgb());
  };

  ColourState.prototype.getFgHex = function () {
    const c = this.getFgRgb();
    return rgbToHex(c.r, c.g, c.b);
  };

  ColourState.prototype.getBgHex = function () {
    const c = this.getBgRgb();
    return rgbToHex(c.r, c.g, c.b);
  };

  ColourState.prototype.getFgOklchPercent = function () {
    const c = this.getFgRgb();
    return rgbToOklchLightness(c.r, c.g, c.b) * 100;
  };

  ColourState.prototype.setFgHsv = function (h, s, v) {
    if (h !== undefined && h !== null) this.fg.h = normHue(h);
    if (s !== undefined && s !== null) this.fg.s = clamp(s, 0, 1);
    if (v !== undefined && v !== null) this.fg.v = clamp(v, 0, 1);
    return this.getFgRgb();
  };

  // External RGB (eyedropper, RGB fields, recent swatch): preserve current hue when grey/black (K2).
  ColourState.prototype.setFgRgb = function (r, g, b) {
    const hsv = rgbToHsv(r, g, b, this.fg.h);
    this.fg.h = hsv.h;
    this.fg.s = hsv.s;
    this.fg.v = hsv.v;
    return this.getFgRgb();
  };

  // Hex input: accept valid #rgb/#rrggbb, reject invalid WITHOUT changing colour (K3).
  ColourState.prototype.setFgHex = function (str) {
    const parsed = parseHex(str);
    if (!parsed) return false;
    this.setFgRgb(parsed.r, parsed.g, parsed.b);
    return true;
  };

  // Exact swap foreground <-> background (K7).
  ColourState.prototype.swapFgBg = function () {
    const tmp = this.fg;
    this.fg = this.bg;
    this.bg = tmp;
  };

  // Called ONLY when a stroke paints with the current colour (K5, K6).
  ColourState.prototype.recordStrokeColor = function (rgbOverride) {
    const c = rgbOverride ? { r: clampByte(rgbOverride.r), g: clampByte(rgbOverride.g), b: clampByte(rgbOverride.b) } : this.getFgRgb();
    const hex = rgbToHex(c.r, c.g, c.b);
    const idx = this.recent.findIndex(item => item.r === c.r && item.g === c.g && item.b === c.b);
    if (idx !== -1) this.recent.splice(idx, 1);
    this.recent.unshift({ r: c.r, g: c.g, b: c.b, hex });
    if (this.recent.length > this.maxRecent) {
      this.recent.length = this.maxRecent;
    }
    return this.recent;
  };

  const api = {
    rgbToHsv,
    hsvToRgb,
    rgbToUnit,
    rgbToHex,
    parseHex,
    rgbToOklchLightness,
    ColourState
  };
  ns.colour = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

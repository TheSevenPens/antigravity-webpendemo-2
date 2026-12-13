(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});

  function clamp01(v) {
    return v <= 0 ? 0 : v >= 1 ? 1 : v;
  }

  // Endpoints + bend curve (Part 2, 3-pressure-and-smoothing.md, Q1, Q6)
  function applyCurve(p, curve) {
    const low = curve && curve.low !== undefined ? curve.low : 0;
    const high = curve && curve.high !== undefined ? curve.high : 1;
    const bend = curve && curve.bend !== undefined ? curve.bend : 0;
    if (!(p > low)) return 0; // dead zone and p <= 0 -> 0 (NO ink)
    if (p >= high) return 1;
    const span = high - low;
    if (span <= 1e-9) return 1;
    const t = (p - low) / span;
    return Math.pow(t, Math.pow(4, -bend)); // bend +1 -> t^0.25 (soft), bend -1 -> t^4 (firm)
  }

  function smoothstep01(t) {
    const c = clamp01(t);
    return c * c * (3 - 2 * c);
  }

  function computeTaperFactor(distFromStart, totalDist, taperLen, includeEnd) {
    if (!(taperLen > 0)) return 1;
    let f = smoothstep01(distFromStart / taperLen);
    if (includeEnd && totalDist >= 0) {
      const distFromEnd = Math.max(0, totalDist - distFromStart);
      f = Math.min(f, smoothstep01(distFromEnd / taperLen));
    }
    return f;
  }

  // Diameter rule: 0 when curvedPressure === 0 (dead zone draws nothing — Q6),
  // otherwise max(minWidth, size * curvedPressure * taperFactor) (Q5).
  function computeDiameter(size, curvedPressure, minWidth, taperFactor) {
    if (!(curvedPressure > 0)) return 0;
    const tf = taperFactor === undefined ? 1 : taperFactor;
    return Math.max(minWidth || 0, size * curvedPressure * tf);
  }

  // Per-stroke sample pipeline:
  //   1. Pressure EMA (raw pressure -> smoothed pressure) BEFORE the curve!
  //   2. Pressure curve (smoothed pressure -> curved pressure)
  //   3. Position EMA (separate strength) in document pixels
  //   4. Catch-up to last contact position on pen-up (Q4, M35)
  function StrokePipeline(options) {
    const o = options || {};
    this.curve = o.curve ? { low: o.curve.low, high: o.curve.high, bend: o.curve.bend } : { low: 0, high: 1, bend: 0 };
    this.pressureSmoothing = clamp01(o.pressureSmoothing || 0);
    this.positionSmoothing = clamp01(o.positionSmoothing || 0);
    this.reset();
  }

  StrokePipeline.prototype.reset = function () {
    this.started = false;
    this.smX = 0;
    this.smY = 0;
    this.smP = 0;
    this.lastContactX = 0;
    this.lastContactY = 0;
    this.lastAzimuth = 0;
    this.lastAltitude = Math.PI * 0.5;
    this.lastTimeUs = 0;
  };

  StrokePipeline.prototype.pushContact = function (sample) {
    const rawP = clamp01(sample.pressure || 0);
    const x = sample.x;
    const y = sample.y;

    if (!this.started) {
      this.started = true;
      this.smX = x;
      this.smY = y;
      this.smP = rawP;
    } else {
      const pAlpha = 1 - this.pressureSmoothing;
      const posAlpha = 1 - this.positionSmoothing;
      this.smP = this.smP + (rawP - this.smP) * pAlpha;
      this.smX = this.smX + (x - this.smX) * posAlpha;
      this.smY = this.smY + (y - this.smY) * posAlpha;
    }

    this.lastContactX = x;
    this.lastContactY = y;
    this.lastAzimuth = sample.azimuth !== undefined ? sample.azimuth : this.lastAzimuth;
    this.lastAltitude = sample.altitude !== undefined ? sample.altitude : this.lastAltitude;
    this.lastTimeUs = sample.timeUs !== undefined ? sample.timeUs : this.lastTimeUs;

    const curvedP = applyCurve(this.smP, this.curve);
    return {
      x: this.smX,
      y: this.smY,
      rawPressure: rawP,
      smoothedPressure: this.smP,
      curvedPressure: curvedP,
      azimuth: this.lastAzimuth,
      altitude: this.lastAltitude,
      timeUs: this.lastTimeUs
    };
  };

  // Generate straight-line catch-up points from current smoothed pos to last contact pos (Q4, M35)
  StrokePipeline.prototype.finishCatchUp = function () {
    if (!this.started) return [];
    const dx = this.lastContactX - this.smX;
    const dy = this.lastContactY - this.smY;
    const dist = Math.hypot(dx, dy);
    if (dist <= 1e-4) return [];

    const steps = Math.max(1, Math.min(32, Math.ceil(dist / 2)));
    const curvedP = applyCurve(this.smP, this.curve);
    const out = [];
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      out.push({
        x: this.smX + dx * t,
        y: this.smY + dy * t,
        rawPressure: this.smP,
        smoothedPressure: this.smP,
        curvedPressure: curvedP,
        azimuth: this.lastAzimuth,
        altitude: this.lastAltitude,
        timeUs: this.lastTimeUs
      });
    }
    this.smX = this.lastContactX;
    this.smY = this.lastContactY;
    return out;
  };

  const api = { applyCurve, smoothstep01, computeTaperFactor, computeDiameter, StrokePipeline };
  ns.pressure = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

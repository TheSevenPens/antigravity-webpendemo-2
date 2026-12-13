(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const S = ns.surface;
  const U = ns.pointerUtils;

  const CURVES = {
    linear: function (p) { return p; },
    soft: function (p) { return Math.pow(Math.max(0, Math.min(1, p)), 0.6); },
    firm: function (p) { return Math.pow(Math.max(0, Math.min(1, p)), 1.8); }
  };

  function lerpAngleRad(a, b, t) {
    let diff = b - a;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }

  function lerpAngleDeg(a, b, t) {
    let diff = ((b - a + 540) % 360) - 180;
    return ((a + diff * t) % 360 + 360) % 360;
  }

  function sampleAngles(sample) {
    if (typeof sample.azimuth === 'number' && Number.isFinite(sample.azimuth) &&
        typeof sample.altitude === 'number' && Number.isFinite(sample.altitude)) {
      return { azimuth: sample.azimuth, altitude: sample.altitude };
    }
    return U.tiltToSpherical(sample.tiltX || 0, sample.tiltY || 0);
  }

  function BrushEngine(layerStack, options) {
    this.layers = layerStack;
    this.options = Object.assign({
      mode: 'width',            // 'width' | 'opacity' | 'tilt-direction' | 'tilt-amount' | 'rotation'
      size: 20,                 // nominal diameter in document px
      minSizeFraction: 0.1,
      spacing: 0.15,
      minSpacingPx: 0.5,
      opacity: 1.0,             // stroke opacity (applied once on composite/commit)
      flow: 1.0,                // per-dab alpha when blend === 'flow'
      hardness: 1.0,
      blend: 'stroke',          // 'stroke' (max on stroke layer) | 'flow' (source-over build-up)
      placement: 'distance',    // 'distance' | 'every-sample' | 'new-position'
      opacityFromPressure: false,
      airbrushRateHz: 0,
      curve: CURVES.linear,
      color: { r: 0.08, g: 0.1, b: 0.14 },
      eraserColor: { r: 0.85, g: 0.15, b: 0.15 },
      useEraserColor: true,
      strokeMode: 'over',       // 'over' | 'erase'
      recordDabs: false
    }, options || {});

    this.active = false;
    this.lastSample = null;
    this.lastDab = null;
    this.carry = 0;
    this.lastAirbrushTimeUs = 0;
    this.currentIsEraser = false;
    this.dabLog = [];
  }

  BrushEngine.prototype.setOptions = function (patch) {
    Object.assign(this.options, patch);
  };

  BrushEngine.prototype._evalCurve = function (p) {
    const clamped = p <= 0 ? 0 : p >= 1 ? 1 : p;
    const c = this.options.curve;
    if (typeof c === 'function') return Math.max(0, Math.min(1, c(clamped)));
    if (typeof c === 'string' && CURVES[c]) return CURVES[c](clamped);
    return clamped;
  };

  BrushEngine.prototype.computeDabGeometry = function (sample) {
    const o = this.options;
    const cp = this._evalCurve(sample.pressure || 0);
    const mode = o.mode || 'width';

    let diameter = o.size;
    let rx = o.size * 0.5;
    let ry = o.size * 0.5;
    let angleRad = 0;
    let isEllipse = false;
    let dabAlpha = o.blend === 'flow' ? o.flow : 1.0;

    if (mode === 'width') {
      diameter = o.size * (o.minSizeFraction + (1 - o.minSizeFraction) * cp);
      rx = diameter * 0.5;
      ry = rx;
      if (o.opacityFromPressure) dabAlpha = cp * (o.blend === 'flow' ? o.flow : 1.0);
    } else if (mode === 'opacity') {
      // Fixed width, opacity follows pressure (Stage 1 Opacity brush, B9)
      diameter = o.size;
      rx = diameter * 0.5;
      ry = rx;
      dabAlpha = cp;
    } else if (mode === 'tilt-direction') {
      isEllipse = true;
      const base = o.size * (o.minSizeFraction + (1 - o.minSizeFraction) * cp);
      const ang = sampleAngles(sample);
      angleRad = ang.azimuth;
      rx = Math.max(1.5, base * 0.85);
      ry = Math.max(1.0, base * 0.32);
      diameter = ry * 2; // space by short axis (Layer 5)
    } else if (mode === 'tilt-amount') {
      isEllipse = true;
      const base = o.size * (o.minSizeFraction + (1 - o.minSizeFraction) * cp);
      const ang = sampleAngles(sample);
      angleRad = ang.azimuth;
      // altitude: pi/2 upright -> tiltFrac=0 (round), 0 flat -> tiltFrac=1 (elongated)
      const tiltFrac = Math.max(0, Math.min(1, 1 - ang.altitude / (Math.PI * 0.5)));
      const stretch = 1 + tiltFrac * 2.5;
      ry = Math.max(1.0, base * 0.42);
      rx = ry * stretch;
      diameter = ry * 2; // space by short axis
    } else if (mode === 'rotation') {
      isEllipse = true;
      const base = o.size * (o.minSizeFraction + (1 - o.minSizeFraction) * cp);
      // Rotation brush turns ONLY by barrel twist (degrees); tilt has no effect
      angleRad = ((sample.twist || 0) * Math.PI) / 180;
      rx = Math.max(1.5, base * 0.85);
      ry = Math.max(1.0, base * 0.30);
      diameter = ry * 2; // space by short axis
    }

    return {
      x: sample.x,
      y: sample.y,
      diameter,
      rx,
      ry,
      angleRad,
      isEllipse,
      alpha: dabAlpha,
      spacingStep: Math.max(o.minSpacingPx, o.spacing * diameter)
    };
  };

  BrushEngine.prototype._stamp = function (geom) {
    const o = this.options;
    const rgb = (this.currentIsEraser && o.useEraserColor) ? o.eraserColor : o.color;
    const col = S.premulColor(rgb.r, rgb.g, rgb.b, geom.alpha);
    const blendMode = o.blend === 'flow' ? 'over' : 'max';

    let rect;
    if (geom.isEllipse) {
      rect = this.layers.stroke.stampEllipticalDab(
        geom.x, geom.y, geom.rx, geom.ry, geom.angleRad, col, blendMode);
    } else {
      rect = this.layers.stroke.stampRoundDab(
        geom.x, geom.y, geom.rx, col, blendMode, o.hardness);
    }
    if (rect) this.layers.markStrokeTouched(rect);
    this.lastDab = geom;
    if (o.recordDabs) {
      this.dabLog.push({
        x: geom.x, y: geom.y, diameter: geom.diameter,
        rx: geom.rx, ry: geom.ry, angleRad: geom.angleRad, alpha: geom.alpha
      });
    }
  };

  BrushEngine.prototype.begin = function (sample) {
    const o = this.options;
    this.active = true;
    this.carry = 0;
    this.currentIsEraser = Boolean(sample.eraser || ((sample.buttons || 0) & 32));
    this.layers.strokeOpacity = o.opacity;
    this.layers.strokeMode = o.strokeMode;
    this.lastSample = Object.assign({}, sample);
    this.lastAirbrushTimeUs = sample.timeUs || 0;

    // Stamp first dab at pen-down so a tap always leaves a mark (Layer 5)
    const geom = this.computeDabGeometry(sample);
    this._stamp(geom);
  };

  BrushEngine.prototype.move = function (sample) {
    if (!this.active || !this.lastSample) return;
    const o = this.options;
    const prev = this.lastSample;
    const dx = sample.x - prev.x;
    const dy = sample.y - prev.y;
    const segLen = Math.hypot(dx, dy);

    // Optional time-spaced airbrush stamps (using sample timestamps so replay is deterministic — B10)
    if (o.airbrushRateHz > 0) {
      const intervalUs = 1000000 / o.airbrushRateHz;
      const t0 = prev.timeUs || 0;
      const t1 = sample.timeUs || t0;
      const dt = t1 - t0;
      while (this.lastAirbrushTimeUs + intervalUs <= t1 + 1e-6) {
        this.lastAirbrushTimeUs += intervalUs;
        const frac = dt > 0 ? Math.max(0, Math.min(1, (this.lastAirbrushTimeUs - t0) / dt)) : 1;
        const interp = this._interpolateSample(prev, sample, frac);
        const airGeom = this.computeDabGeometry(interp);
        this._stamp(airGeom);
      }
    }

    if (o.placement === 'every-sample') {
      this._stamp(this.computeDabGeometry(sample));
      this.lastSample = Object.assign({}, sample);
      return;
    }

    if (o.placement === 'new-position') {
      if (segLen > 1e-9) {
        this._stamp(this.computeDabGeometry(sample));
      }
      this.lastSample = Object.assign({}, sample);
      return;
    }

    // Default: distance-spaced with carry from the LAST DAB's spacing (Layer 5, B1, B2, B3)
    if (segLen > 1e-12) {
      let walked = 0;
      while (true) {
        const step = this.lastDab ? this.lastDab.spacingStep : Math.max(o.minSpacingPx, o.spacing * o.size);
        const need = step - this.carry;
        if (walked + need <= segLen + 1e-12) {
          walked += need;
          this.carry = 0;
          const frac = Math.min(1, walked / segLen);
          const interp = this._interpolateSample(prev, sample, frac);
          const geom = this.computeDabGeometry(interp);
          this._stamp(geom);
        } else {
          this.carry += (segLen - walked);
          break;
        }
      }
    }

    this.lastSample = Object.assign({}, sample);
  };

  BrushEngine.prototype._interpolateSample = function (a, b, t) {
    const angA = sampleAngles(a);
    const angB = sampleAngles(b);
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      pressure: (a.pressure || 0) + ((b.pressure || 0) - (a.pressure || 0)) * t,
      azimuth: lerpAngleRad(angA.azimuth, angB.azimuth, t),
      altitude: angA.altitude + (angB.altitude - angA.altitude) * t,
      twist: lerpAngleDeg(a.twist || 0, b.twist || 0, t),
      buttons: b.buttons,
      eraser: this.currentIsEraser,
      timeUs: (a.timeUs || 0) + ((b.timeUs || 0) - (a.timeUs || 0)) * t
    };
  };

  // End stroke: draw to release sample ONLY if its pressure > 0 (Layer 5 & Layer 6, I9)
  BrushEngine.prototype.end = function (sample) {
    if (!this.active) return { tilesCommitted: 0 };
    if (sample && (sample.pressure || 0) > 0) {
      this.move(sample);
    }
    const info = this.layers.commitStroke();
    this.active = false;
    this.lastSample = null;
    this.lastDab = null;
    this.carry = 0;
    return info;
  };

  BrushEngine.prototype.cancel = function () {
    if (!this.active) return;
    this.layers.cancelStroke();
    this.active = false;
    this.lastSample = null;
    this.lastDab = null;
    this.carry = 0;
  };

  BrushEngine.prototype.playStroke = function (samples) {
    if (!samples || samples.length === 0) return;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      if (i === 0 || s.phase === 'd') {
        if (this.active) this.end(null);
        this.begin(s);
      } else if (s.phase === 'u') {
        this.end(s);
      } else {
        this.move(s);
      }
    }
    if (this.active) {
      this.end(null);
    }
  };

  const api = { BrushEngine, CURVES, lerpAngleRad, lerpAngleDeg };
  ns.brush = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

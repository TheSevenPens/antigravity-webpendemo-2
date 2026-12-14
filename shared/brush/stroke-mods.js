(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const TWO_PI = Math.PI * 2;

  function normRad(a) {
    let r = a % TWO_PI;
    if (r > Math.PI) r -= TWO_PI;
    if (r <= -Math.PI) r += TWO_PI;
    return r;
  }

  // ==================== PULLED-STRING STABILISER (Screen Pixels — ST1, ST2) ====================
  function PulledStringStabiliser(opts) {
    const o = opts || {};
    this.lengthPx = Math.max(0, o.lengthPx || 0);
    this.catchUp = o.catchUp !== false; // default ON
    this.active = false;
    this.bx = 0;
    this.by = 0;
    this.penX = 0;
    this.penY = 0;
  }

  PulledStringStabiliser.prototype.configure = function (opts) {
    const o = opts || {};
    if (o.lengthPx !== undefined) this.lengthPx = Math.max(0, o.lengthPx);
    if (o.catchUp !== undefined) this.catchUp = Boolean(o.catchUp);
  };

  PulledStringStabiliser.prototype.begin = function (screenX, screenY, extra) {
    this.active = true;
    this.bx = screenX;
    this.by = screenY;
    this.penX = screenX;
    this.penY = screenY;
    return Object.assign({}, extra || {}, { screenX: this.bx, screenY: this.by });
  };

  // Returns null while pen is within string length (brush does NOT move);
  // pulls brush straight towards pen to remain exactly lengthPx behind once farther.
  PulledStringStabiliser.prototype.push = function (screenX, screenY, extra) {
    this.penX = screenX;
    this.penY = screenY;
    if (!this.active) return this.begin(screenX, screenY, extra);
    if (!(this.lengthPx > 0)) {
      this.bx = screenX;
      this.by = screenY;
      return Object.assign({}, extra || {}, { screenX: this.bx, screenY: this.by });
    }
    const dx = screenX - this.bx;
    const dy = screenY - this.by;
    const dist = Math.hypot(dx, dy);
    if (dist <= this.lengthPx) {
      return null; // string is slack — brush holds steady
    }
    const move = dist - this.lengthPx;
    this.bx += (dx / dist) * move;
    this.by += (dy / dist) * move;
    // Brush takes the pulling pen sample's pressure/tilt/twist/timestamp (10-stabilisers-and-symmetry.md)
    return Object.assign({}, extra || {}, { screenX: this.bx, screenY: this.by });
  };

  // On pen-up: if catchUp is ON, pull the brush smoothly to the pen-up point; if OFF, stop where the brush is!
  PulledStringStabiliser.prototype.end = function (screenX, screenY, extra) {
    if (!this.active) return [];
    this.active = false;
    const px = screenX !== undefined ? screenX : this.penX;
    const py = screenY !== undefined ? screenY : this.penY;
    if (!(this.lengthPx > 0) || !this.catchUp) {
      return [];
    }
    const dx = px - this.bx;
    const dy = py - this.by;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-4) return [];
    const steps = Math.max(1, Math.min(16, Math.ceil(dist / 3)));
    const out = [];
    const sx = this.bx, sy = this.by;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      out.push(Object.assign({}, extra || {}, {
        screenX: sx + dx * t,
        screenY: sy + dy * t
      }));
    }
    this.bx = px;
    this.by = py;
    return out;
  };

  // ==================== SYMMETRY TRANSFORM (Document Space — SY1, SY2, M45) ====================
  // Modes: 'off' | 'mirror-h' | 'mirror-v' | 'both' | 'radial'
  // Transforms position, tilt azimuth (pi-a / -a / +theta), twist (-twist / +thetaDeg),
  // tip angle AND mirror flip flags (flipX / flipY) so asymmetric tips are true reflections!
  function expandSymmetryDab(dab, sym) {
    const mode = sym && sym.mode ? sym.mode : 'off';
    const base = {
      x: dab.x,
      y: dab.y,
      azimuth: dab.azimuth || 0,
      altitude: dab.altitude !== undefined ? dab.altitude : Math.PI * 0.5,
      twist: dab.twist || 0,
      angleRad: dab.angleRad || 0,
      strokeDirRad: dab.strokeDirRad || 0,
      flipX: false,
      flipY: false,
      armIndex: 0
    };
    if (mode === 'off') return [base];

    const ax = sym.axisX !== undefined ? sym.axisX : 0;
    const ay = sym.axisY !== undefined ? sym.axisY : 0;
    const copies = [base];

    if (mode === 'mirror-h') {
      copies.push({
        x: 2 * ax - dab.x,
        y: dab.y,
        azimuth: normRad(Math.PI - base.azimuth),
        altitude: base.altitude,
        twist: -base.twist,
        angleRad: -base.angleRad,
        strokeDirRad: normRad(Math.PI - base.strokeDirRad),
        flipX: true,
        flipY: false,
        armIndex: 1
      });
    } else if (mode === 'mirror-v') {
      copies.push({
        x: dab.x,
        y: 2 * ay - dab.y,
        azimuth: normRad(-base.azimuth),
        altitude: base.altitude,
        twist: -base.twist,
        angleRad: -base.angleRad,
        strokeDirRad: normRad(-base.strokeDirRad),
        flipX: false,
        flipY: true,
        armIndex: 1
      });
    } else if (mode === 'both') {
      copies.push({
        x: 2 * ax - dab.x,
        y: dab.y,
        azimuth: normRad(Math.PI - base.azimuth),
        altitude: base.altitude,
        twist: -base.twist,
        angleRad: -base.angleRad,
        strokeDirRad: normRad(Math.PI - base.strokeDirRad),
        flipX: true,
        flipY: false,
        armIndex: 1
      });
      copies.push({
        x: dab.x,
        y: 2 * ay - dab.y,
        azimuth: normRad(-base.azimuth),
        altitude: base.altitude,
        twist: -base.twist,
        angleRad: -base.angleRad,
        strokeDirRad: normRad(-base.strokeDirRad),
        flipX: false,
        flipY: true,
        armIndex: 2
      });
      copies.push({
        x: 2 * ax - dab.x,
        y: 2 * ay - dab.y,
        azimuth: normRad(base.azimuth + Math.PI),
        altitude: base.altitude,
        twist: base.twist + 180,
        angleRad: normRad(base.angleRad + Math.PI),
        strokeDirRad: normRad(base.strokeDirRad + Math.PI),
        flipX: false,
        flipY: false,
        armIndex: 3
      });
    } else if (mode === 'radial') {
      const n = Math.max(2, Math.min(12, Math.round(sym.radialCount || 6)));
      const rx = dab.x - ax;
      const ry = dab.y - ay;
      for (let k = 1; k < n; k++) {
        const theta = (k * TWO_PI) / n;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        copies.push({
          x: ax + rx * cosT - ry * sinT,
          y: ay + rx * sinT + ry * cosT,
          azimuth: normRad(base.azimuth + theta),
          altitude: base.altitude,
          twist: base.twist + (theta * 180) / Math.PI,
          angleRad: normRad(base.angleRad + theta),
          strokeDirRad: normRad(base.strokeDirRad + theta),
          flipX: false,
          flipY: false,
          armIndex: k
        });
      }
    }
    return copies;
  }

  const api = {
    PulledStringStabiliser,
    expandSymmetryDab
  };
  ns.strokeMods = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

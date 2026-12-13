(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const P = ns.pressure;

  function createDefaultBrushConfigs() {
    return {
      round: {
        id: 'round',
        label: 'Round',
        size: 16,
        opacity: 1.0,
        hardness: 1.0,
        spacing: 0.15,
        minWidth: 1.5,
        taper: 0,
        positionSmoothing: 0,
        pressureSmoothing: 0,
        curve: { low: 0, high: 1, bend: 0 }
      },
      airbrush: {
        id: 'airbrush',
        label: 'Airbrush',
        size: 48,
        opacity: 1.0,
        hardness: 0.0,
        spacing: 0.25,
        flow: 0.04,
        rateHz: 60,
        minWidth: 6,
        taper: 0,
        positionSmoothing: 0,
        pressureSmoothing: 0,
        curve: { low: 0, high: 1, bend: 0 }
      },
      pencil: {
        id: 'pencil',
        label: 'Pencil',
        size: 14,
        opacity: 0.9,
        spacing: 0.15,
        grain: 0.45,
        minWidth: 1.2,
        taper: 0,
        positionSmoothing: 0,
        pressureSmoothing: 0,
        curve: { low: 0, high: 1, bend: 0 }
      },
      eraser: {
        id: 'eraser',
        label: 'Eraser',
        size: 28,
        opacity: 1.0,
        hardness: 0.9,
        spacing: 0.15,
        minWidth: 2.0,
        taper: 0,
        positionSmoothing: 0,
        pressureSmoothing: 0,
        curve: { low: 0, high: 1, bend: 0 }
      }
    };
  }

  function lerpAngleRad(a, b, t) {
    let diff = b - a;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }

  // PainterBrushEngine: drives a PainterDocument with full pipeline (curve, smoothers, catch-up,
  // taper + end-taper redraw, min width, hardness, airbrush clock, pencil tilt & doc-fixed grain).
  // Used identically for live strokes AND the brush-settings recorded-stroke preview!
  function PainterBrushEngine(doc) {
    this.doc = doc;
    this.active = false;
    this.config = null;
    this.pipeline = null;
    this.lastPt = null;
    this.carry = 0;
    this.lastStep = 1;
    this.distSoFar = 0;
    this.dabs = []; // kept for exact end-taper redraw on pen-up
    this.lastAirbrushTimeMs = 0;
  }

  PainterBrushEngine.prototype.setDocument = function (doc) {
    this.doc = doc;
  };

  PainterBrushEngine.prototype._stampSingleDab = function (dab, cfg, includeEndTaper, totalDist) {
    if (!(dab.curvedP > 0)) return 0; // dead zone draws NOTHING (Q6)
    const tf = P.computeTaperFactor(dab.dist, totalDist, cfg.taper || 0, includeEndTaper);
    const diam = P.computeDiameter(cfg.size, dab.curvedP, cfg.minWidth || 0, tf);
    if (!(diam > 0)) return 0;

    if (cfg.id === 'pencil') {
      const tiltFrac = Math.max(0, Math.min(1, 1 - dab.altitude / (Math.PI * 0.5)));
      const ry = Math.max(0.75, diam * 0.5);
      const rx = ry * (1 + tiltFrac * 2.0); // up to 3x width when flat (4-brushes-and-tools.md, T2)
      this.doc.stampMaskEllipse(dab.x, dab.y, rx, ry, dab.azimuth, 1.0, cfg.grain !== undefined ? cfg.grain : 0.45);
      return Math.max(0.5, (cfg.spacing || 0.15) * (ry * 2));
    }

    if (cfg.id === 'airbrush') {
      const flow = (cfg.flow !== undefined ? cfg.flow : 0.04) * dab.curvedP;
      this.doc.stampMaskRound(dab.x, dab.y, diam * 0.5, flow, 0.0);
      return Math.max(1.0, (cfg.spacing || 0.25) * diam);
    }

    // Round or Eraser (with hardness 0..1)
    const hard = cfg.hardness !== undefined ? cfg.hardness : 1.0;
    this.doc.stampMaskRound(dab.x, dab.y, diam * 0.5, 1.0, hard);
    return Math.max(0.5, (cfg.spacing || 0.15) * diam);
  };

  PainterBrushEngine.prototype.begin = function (sample, cfg, strokeOpts) {
    const so = strokeOpts || {};
    this.config = cfg;
    this.active = true;
    this.carry = 0;
    this.distSoFar = 0;
    this.dabs = [];
    this.lastAirbrushTimeMs = sample.timeMs !== undefined ? sample.timeMs : ((sample.timeUs || 0) / 1000);

    const isAirbrush = cfg.id === 'airbrush';
    this.doc.beginStroke({
      color: so.color || { r: 0.08, g: 0.1, b: 0.14 },
      opacity: cfg.opacity !== undefined ? cfg.opacity : 1.0,
      erase: Boolean(so.erase || cfg.id === 'eraser'),
      blend: isAirbrush ? 'flow' : 'max'
    });

    this.pipeline = new P.StrokePipeline({
      curve: cfg.curve,
      pressureSmoothing: cfg.pressureSmoothing || 0,
      positionSmoothing: cfg.positionSmoothing || 0
    });

    const pt = this.pipeline.pushContact(sample);
    this.lastPt = pt;

    const dab = { x: pt.x, y: pt.y, curvedP: pt.curvedPressure, azimuth: pt.azimuth, altitude: pt.altitude, dist: 0 };
    if (dab.curvedP > 0) {
      this.dabs.push(dab);
      const step = this._stampSingleDab(dab, cfg, false, 0);
      this.lastStep = step > 0 ? step : Math.max(0.5, (cfg.spacing || 0.15) * cfg.size);
    } else {
      this.lastStep = Math.max(0.5, (cfg.spacing || 0.15) * Math.max(1, cfg.minWidth || 2));
    }
    return pt;
  };

  PainterBrushEngine.prototype._walkTo = function (nextPt) {
    const prev = this.lastPt;
    const cfg = this.config;
    const dx = nextPt.x - prev.x;
    const dy = nextPt.y - prev.y;
    const segLen = Math.hypot(dx, dy);

    if (segLen > 1e-12) {
      let walked = 0;
      while (true) {
        const need = this.lastStep - this.carry;
        if (walked + need <= segLen + 1e-12) {
          walked += need;
          this.carry = 0;
          const t = Math.min(1, walked / segLen);
          const curDist = this.distSoFar + walked;
          const cp = prev.curvedPressure + (nextPt.curvedPressure - prev.curvedPressure) * t;
          const dab = {
            x: prev.x + dx * t,
            y: prev.y + dy * t,
            curvedP: cp,
            azimuth: lerpAngleRad(prev.azimuth, nextPt.azimuth, t),
            altitude: prev.altitude + (nextPt.altitude - prev.altitude) * t,
            dist: curDist
          };
          if (cp > 0) {
            this.dabs.push(dab);
            const step = this._stampSingleDab(dab, cfg, false, curDist);
            this.lastStep = step > 0 ? step : Math.max(0.5, (cfg.spacing || 0.15) * Math.max(1, cfg.minWidth || 2));
          } else {
            this.lastStep = Math.max(0.5, (cfg.spacing || 0.15) * Math.max(1, cfg.minWidth || 2));
          }
        } else {
          this.carry += (segLen - walked);
          break;
        }
      }
      this.distSoFar += segLen;
    }
    this.lastPt = nextPt;
  };

  PainterBrushEngine.prototype.move = function (sample) {
    if (!this.active || !this.pipeline) return null;
    const nextPt = this.pipeline.pushContact(sample);

    // Advance replay airbrush clock by sample timestamp if provided
    if (this.config.id === 'airbrush' && sample.timeMs !== undefined) {
      this.advanceAirbrushClock(sample.timeMs, nextPt);
    }

    this._walkTo(nextPt);
    return nextPt;
  };

  // Airbrush clock: sprays at rateHz while pen is still, capped at 10 dabs per tick against stalls (T1, M36)
  PainterBrushEngine.prototype.advanceAirbrushClock = function (nowMs, overridePt) {
    if (!this.active || !this.config || this.config.id !== 'airbrush') return 0;
    const rate = this.config.rateHz || 60;
    if (rate <= 0) return 0;
    const intervalMs = 1000 / rate;
    const pt = overridePt || this.lastPt;
    if (!pt || !(pt.curvedPressure > 0)) {
      this.lastAirbrushTimeMs = nowMs;
      return 0;
    }
    let added = 0;
    const maxCatchUp = 10;
    while (this.lastAirbrushTimeMs + intervalMs <= nowMs + 1e-6 && added < maxCatchUp) {
      this.lastAirbrushTimeMs += intervalMs;
      const dab = {
        x: pt.x, y: pt.y, curvedP: pt.curvedPressure,
        azimuth: pt.azimuth, altitude: pt.altitude, dist: this.distSoFar
      };
      this.dabs.push(dab);
      this._stampSingleDab(dab, this.config, false, this.distSoFar);
      added++;
    }
    if (added === maxCatchUp && this.lastAirbrushTimeMs + intervalMs < nowMs) {
      // Stall clamp: jump clock forward so we don't dump a blob on next tick
      this.lastAirbrushTimeMs = nowMs;
    }
    return added;
  };

  // End stroke: optional contact release (if pressure > 0), smoothing catch-up to last contact,
  // and exact end-taper redraw into stroke mask before commit!
  PainterBrushEngine.prototype.end = function (releaseSample, commitFn) {
    if (!this.active) return null;
    if (releaseSample && (releaseSample.pressure || 0) > 0) {
      this.move(releaseSample);
    }
    const catchUpPts = this.pipeline.finishCatchUp();
    for (let i = 0; i < catchUpPts.length; i++) {
      this._walkTo(catchUpPts[i]);
    }

    // End taper: re-stamp recorded dabs with both start & end taper into stroke mask before committing (Q5).
    // Subdivide coarse dab intervals inside the end-taper zone so shrunk tail dabs never bead or leave gaps!
    if ((this.config.taper || 0) > 0 && this.dabs.length > 0 && this.distSoFar > 0) {
      this.doc.clearStrokeMask(true);
      const total = this.distSoFar;
      const taperLen = this.config.taper;
      const spacing = this.config.spacing || 0.15;
      const tailStart = Math.max(0, total - taperLen);
      for (let i = 0; i < this.dabs.length; i++) {
        const d1 = this.dabs[i];
        if (i > 0 && d1.dist >= tailStart) {
          const d0 = this.dabs[i - 1];
          const seg = Math.hypot(d1.x - d0.x, d1.y - d0.y);
          const tfMid = P.computeTaperFactor((d0.dist + d1.dist) * 0.5, total, taperLen, true);
          const midDiam = P.computeDiameter(this.config.size, (d0.curvedP + d1.curvedP) * 0.5, this.config.minWidth || 0, tfMid);
          const fineStep = Math.max(0.5, spacing * Math.max(1, midDiam));
          if (seg > fineStep * 1.1) {
            const sub = Math.min(32, Math.ceil(seg / fineStep));
            for (let k = 1; k < sub; k++) {
              const t = k / sub;
              this._stampSingleDab({
                x: d0.x + (d1.x - d0.x) * t,
                y: d0.y + (d1.y - d0.y) * t,
                curvedP: d0.curvedP + (d1.curvedP - d0.curvedP) * t,
                azimuth: lerpAngleRad(d0.azimuth, d1.azimuth, t),
                altitude: d0.altitude + (d1.altitude - d0.altitude) * t,
                dist: d0.dist + (d1.dist - d0.dist) * t
              }, this.config, true, total);
            }
          }
        }
        this._stampSingleDab(d1, this.config, true, total);
      }
    }

    const res = typeof commitFn === 'function' ? commitFn() : this.doc.commitStroke();
    this.active = false;
    this.lastPt = null;
    this.pipeline = null;
    this.dabs = [];
    return res;
  };

  PainterBrushEngine.prototype.cancel = function () {
    if (!this.active) return;
    this.doc.cancelStroke();
    this.active = false;
    this.lastPt = null;
    this.pipeline = null;
    this.dabs = [];
  };

  // Replay an array of samples through this exact engine (used for tests & Brush Settings preview)
  PainterBrushEngine.prototype.playStroke = function (samples, cfg, strokeOpts) {
    if (!samples || samples.length === 0) return;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const withMs = Object.assign({}, s, { timeMs: s.timeMs !== undefined ? s.timeMs : (s.timeUs || 0) / 1000 });
      if (i === 0 || s.phase === 'd') {
        if (this.active) this.end(null);
        this.begin(withMs, cfg, strokeOpts);
      } else if (s.phase === 'u') {
        this.end(withMs);
      } else {
        this.move(withMs);
      }
    }
    if (this.active) this.end(null);
  };

  const api = { PainterBrushEngine, createDefaultBrushConfigs };
  ns.painterBrush = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

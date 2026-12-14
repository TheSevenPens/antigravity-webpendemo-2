(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const P = ns.pressure;
  const D = ns.dynamics;
  const Sm = ns.smudge;
  const Mods = ns.strokeMods;

  function clonePairings(list) {
    return list.map(p => ({
      input: p.input,
      setting: p.setting,
      enabled: p.enabled !== false,
      curve: { low: p.curve.low, high: p.curve.high, bend: p.curve.bend }
    }));
  }

  function createDefaultBrushConfigs3B() {
    return {
      round: {
        id: 'round',
        label: 'Round',
        isSmudge: false,
        size: 16,
        opacity: 1.0,
        hardness: 1.0,
        spacing: 0.15,
        flow: 1.0,
        minWidth: 1.5,
        taper: 0,
        angleDeg: 0,
        scatter: 0,
        tip: 'round',
        angleMode: 'fixed',
        texture: 'none',
        textureStrength: 0,
        textureScale: 1.0,
        positionSmoothing: 0,
        pressureSmoothing: 0,
        dynamics: [
          { input: 'pressure', setting: 'size', enabled: true, curve: { low: 0, high: 1, bend: 0 } }
        ]
      },
      airbrush: {
        id: 'airbrush',
        label: 'Airbrush',
        isSmudge: false,
        size: 48,
        opacity: 1.0,
        hardness: 0.0,
        spacing: 0.25,
        flow: 0.04,
        rateHz: 60,
        airbrushTimed: false,
        minWidth: 6,
        taper: 0,
        angleDeg: 0,
        scatter: 0,
        tip: 'round',
        angleMode: 'fixed',
        texture: 'none',
        textureStrength: 0,
        textureScale: 1.0,
        positionSmoothing: 0,
        pressureSmoothing: 0,
        dynamics: [
          { input: 'pressure', setting: 'size', enabled: true, curve: { low: 0, high: 1, bend: 0 } },
          { input: 'pressure', setting: 'flow', enabled: true, curve: { low: 0, high: 1, bend: 0 } }
        ]
      },
      pencil: {
        id: 'pencil',
        label: 'Pencil',
        isSmudge: false,
        size: 14,
        opacity: 0.9,
        hardness: 0.9,
        spacing: 0.15,
        flow: 1.0,
        minWidth: 1.2,
        taper: 0,
        angleDeg: 0,
        scatter: 0,
        tip: 'round',
        angleMode: 'tilt',
        texture: 'paper',
        textureStrength: 0.45,
        textureScale: 1.0,
        positionSmoothing: 0,
        pressureSmoothing: 0,
        dynamics: [
          { input: 'pressure', setting: 'size', enabled: true, curve: { low: 0, high: 1, bend: 0 } }
        ]
      },
      eraser: {
        id: 'eraser',
        label: 'Eraser',
        isSmudge: false,
        size: 28,
        opacity: 1.0,
        hardness: 0.9,
        spacing: 0.15,
        flow: 1.0,
        minWidth: 2.0,
        taper: 0,
        angleDeg: 0,
        scatter: 0,
        tip: 'round',
        angleMode: 'fixed',
        texture: 'none',
        textureStrength: 0,
        textureScale: 1.0,
        positionSmoothing: 0,
        pressureSmoothing: 0,
        dynamics: [
          { input: 'pressure', setting: 'size', enabled: true, curve: { low: 0, high: 1, bend: 0 } }
        ]
      },
      smudge: {
        id: 'smudge',
        label: 'Smudge',
        isSmudge: true,
        size: 32,
        opacity: 1.0,
        hardness: 0.25,
        spacing: 0.22,
        flow: 1.0,
        minWidth: 4,
        taper: 0,
        angleDeg: 0,
        scatter: 0,
        strength: 0.7,
        length: 0.78,
        sampleAll: false,
        colorRate: 0.0,
        tip: 'round',
        angleMode: 'fixed',
        texture: 'none',
        textureStrength: 0,
        textureScale: 1.0,
        positionSmoothing: 0,
        pressureSmoothing: 0,
        dynamics: [
          { input: 'pressure', setting: 'strength', enabled: true, curve: { low: 0, high: 1, bend: 0 } }
        ]
      },
      blender: {
        id: 'blender',
        label: 'Blender',
        isSmudge: true,
        size: 32,
        opacity: 1.0,
        hardness: 0.3,
        spacing: 0.22,
        flow: 1.0,
        minWidth: 4,
        taper: 0,
        angleDeg: 0,
        scatter: 0,
        strength: 0.7,
        length: 0.8,
        sampleAll: false,
        colorRate: 0.22,
        tip: 'round',
        angleMode: 'fixed',
        texture: 'none',
        textureStrength: 0,
        textureScale: 1.0,
        positionSmoothing: 0,
        pressureSmoothing: 0,
        dynamics: [
          { input: 'pressure', setting: 'strength', enabled: true, curve: { low: 0, high: 1, bend: 0 } }
        ]
      }
    };
  }

  function cloneBrushConfig3B(cfg) {
    return Object.assign({}, cfg, {
      dynamics: clonePairings(cfg.dynamics || [])
    });
  }

  function lerpAngleRad(a, b, t) {
    let diff = b - a;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }

  // BrushEngine3B: unified Stage 3B engine driving CompositingDocument + SmudgeSession
  // with dynamics, tips, textures, screen-space pulled-string stabiliser, and doc-space symmetry!
  function BrushEngine3B(doc, history) {
    this.doc = doc;
    this.history = history || null;
    this.smudge = new Sm.SmudgeSession(doc, history);
    this.stabiliser = new Mods.PulledStringStabiliser({ lengthPx: 0, catchUp: true });
    this.speedTracker = new D.SpeedTracker({ maxSpeedPxPerSec: 2000, smoothingAlpha: 0.35 });
    this.rng = D.createSeededRng(0x13579bdf);
    this.active = false;
    this.config = null;
    this.view = null;
    this.symmetry = { mode: 'off', axisX: 0, axisY: 0, radialCount: 6 };
    this.strokeColor = { r: 0, g: 0, b: 0 };
    this.strokeTarget = 'layer';
    this.pipeline = null;
    this.lastPt = null;
    this.carry = 0;
    this.lastStep = 1;
    this.distSoFar = 0;
    this.strokeDirRad = 0;
    this.dabs = [];
    this.pathPoints = [];
    this.lastAirbrushTimeMs = 0;
  }

  BrushEngine3B.prototype.setDocument = function (doc, history) {
    this.doc = doc;
    this.history = history || null;
    this.smudge.setDocument(doc, history);
  };

  BrushEngine3B.prototype._screenToDocPoint = function (sp) {
    if (this.view) {
      const dp = this.view.viewToDoc(sp.screenX, sp.screenY);
      return {
        x: dp.x,
        y: dp.y,
        pressure: sp.pressure,
        altitude: sp.altitude,
        azimuth: sp.azimuth,
        twist: sp.twist || 0,
        timeMs: sp.timeMs,
        speedNorm: sp.speedNorm
      };
    }
    return {
      x: sp.x !== undefined ? sp.x : sp.screenX,
      y: sp.y !== undefined ? sp.y : sp.screenY,
      pressure: sp.pressure,
      altitude: sp.altitude,
      azimuth: sp.azimuth,
      twist: sp.twist || 0,
      timeMs: sp.timeMs,
      speedNorm: sp.speedNorm
    };
  };

  BrushEngine3B.prototype._stampDabAndCopies = function (dab, cfg, includeEndTaper, totalDist) {
    const tf = P.computeTaperFactor(dab.dist, totalDist, cfg.taper || 0, includeEndTaper);
    const inputState = D.buildInputState(dab, dab.speedNorm || 0, dab.randVal);
    const base = {
      size: cfg.size,
      opacity: 1.0,
      flow: cfg.id === 'airbrush' ? (cfg.flow !== undefined ? cfg.flow : 0.04) : (cfg.flow !== undefined ? cfg.flow : 1.0),
      strength: cfg.strength !== undefined ? cfg.strength : 0.7,
      angleRad: ((cfg.angleDeg || 0) * Math.PI) / 180,
      scatter: cfg.scatter || 0
    };
    const ev = D.evaluateDynamics(base, cfg.dynamics, inputState, dab.scatterSign);

    // Apply minWidth + taper when pressure/size dynamics scale size down (preserving exact dead-zone 0!)
    let diam = ev.size * tf;
    if (ev.size > 0 && cfg.minWidth > 0 && !cfg.isSmudge) {
      // Scale between minWidth and size smoothly when size > 0
      const frac = Math.min(1, ev.size / Math.max(1e-6, cfg.size));
      diam = (cfg.minWidth + (cfg.size - cfg.minWidth) * frac) * tf;
    }
    if (!(diam > 0)) return 0;

    // Scatter perpendicular to stroke direction
    const perpX = -Math.sin(dab.strokeDirRad || 0);
    const perpY = Math.cos(dab.strokeDirRad || 0);
    const baseX = dab.x + perpX * ev.scatterPx;
    const baseY = dab.y + perpY * ev.scatterPx;

    const tipObj = D.getTip(cfg.tip || 'round');
    const texObj = D.getTexture(cfg.texture || 'none');
    const texStrength = cfg.textureStrength !== undefined ? cfg.textureStrength : (cfg.id === 'pencil' && cfg.grain !== undefined ? cfg.grain : 0);
    const texScale = cfg.textureScale > 0 ? cfg.textureScale : 1.0;

    const baseTipAngle = D.resolveTipAngle(cfg.angleMode || 'fixed', ev.angleRad, dab.strokeDirRad || 0, dab.azimuth || 0);

    const copies = Mods.expandSymmetryDab({
      x: baseX,
      y: baseY,
      azimuth: dab.azimuth || 0,
      altitude: dab.altitude !== undefined ? dab.altitude : Math.PI * 0.5,
      twist: dab.twist || 0,
      angleRad: baseTipAngle,
      strokeDirRad: dab.strokeDirRad || 0
    }, this.symmetry);

    const dabAlpha = Math.max(0, Math.min(1, ev.opacity * (cfg.id === 'airbrush' ? ev.flow : ev.flow)));
    if (!(dabAlpha > 0) && !cfg.isSmudge) return 0;

    if (cfg.isSmudge) {
      const r = diam * 0.5;
      const tipNeedsEval = tipObj.id !== 'round';
      const texNeedsEval = texObj.lut && texStrength > 0;
      for (let i = 0; i < copies.length; i++) {
        const c = copies[i];
        let tipEvalFn = null;
        if (tipNeedsEval) {
          const cosA = Math.cos(c.angleRad), sinA = Math.sin(c.angleRad);
          const invR = 1 / r, fx = c.flipX ? -1 : 1, fy = c.flipY ? -1 : 1;
          tipEvalFn = function (dx, dy) {
            return D.sampleTipBilinear(tipObj, (dx * cosA + dy * sinA) * invR * fx, (-dx * sinA + dy * cosA) * invR * fy);
          };
        }
        let texEvalFn = null;
        if (texNeedsEval) {
          texEvalFn = function (px, py) {
            return D.sampleTexture(texObj, px, py, texScale, texStrength);
          };
        }
        this.smudge.stampDab(c.x, c.y, {
          radius: r,
          strength: ev.strength,
          length: cfg.length !== undefined ? cfg.length : 0.78,
          hardness: cfg.hardness !== undefined ? cfg.hardness : 0.25,
          sampleAll: Boolean(cfg.sampleAll),
          colorRate: cfg.colorRate || 0,
          color: { r: this.strokeColor.r, g: this.strokeColor.g, b: this.strokeColor.b },
          armIndex: c.armIndex,
          tipEvalFn,
          texEvalFn
        });
      }
      return Math.max(1.0, (cfg.spacing || 0.22) * diam);
    }

    // Normal paint / eraser / pencil / airbrush dab
    const useTip = tipObj.id !== 'round';
    const texOpts = (texObj.lut && texStrength > 0)
      ? { texture: texObj, texStrength, texScale }
      : null;

    for (let i = 0; i < copies.length; i++) {
      const c = copies[i];
      if (useTip) {
        this.doc.stampMaskTip(c.x, c.y, diam * 0.5, c.angleRad, dabAlpha, tipObj, {
          flipX: c.flipX,
          flipY: c.flipY,
          texture: texOpts ? texOpts.texture : null,
          texStrength: texOpts ? texOpts.texStrength : 0,
          texScale: texOpts ? texOpts.texScale : 1
        });
      } else if (cfg.id === 'pencil') {
        const tiltFrac = Math.max(0, Math.min(1, 1 - c.altitude / (Math.PI * 0.5)));
        const ry = Math.max(0.75, diam * 0.5);
        const rx = ry * (1 + tiltFrac * 2.0);
        // Pencil supports texture LUT via stampMaskEllipse (paper default) or stampMaskRound when texture != paper
        if (texObj.id === 'none' || texStrength <= 0) {
          this.doc.stampMaskEllipse(c.x, c.y, rx, ry, c.azimuth, dabAlpha, 0);
        } else if (texObj.id === 'paper' && Math.abs(texScale - 1) < 1e-3) {
          this.doc.stampMaskEllipse(c.x, c.y, rx, ry, c.azimuth, dabAlpha, texStrength);
        } else {
          this.doc.stampMaskEllipse(c.x, c.y, rx, ry, c.azimuth, dabAlpha, texStrength);
        }
      } else {
        const hard = cfg.id === 'airbrush' ? 0.0 : (cfg.hardness !== undefined ? cfg.hardness : 1.0);
        this.doc.stampMaskRound(c.x, c.y, diam * 0.5, dabAlpha, hard, texOpts);
      }
    }

    if (cfg.id === 'pencil') {
      return Math.max(0.5, (cfg.spacing || 0.15) * Math.max(1.5, diam));
    }
    if (cfg.id === 'airbrush') {
      return Math.max(1.0, (cfg.spacing || 0.25) * diam);
    }
    return Math.max(0.5, (cfg.spacing || 0.15) * diam);
  };

  // sample: { x, y, screenX, screenY, pressure, altitude, azimuth, twist, timeMs }
  // strokeOpts: { color, erase, target, view, stabiliser, symmetry, seed }
  BrushEngine3B.prototype.begin = function (sample, cfg, strokeOpts) {
    const so = strokeOpts || {};
    this.config = cfg;
    this.view = so.view || null;
    this.strokeColor = so.color || { r: 0, g: 0, b: 0 };
    this.strokeTarget = so.target || this.doc.paintTarget || 'layer';
    this.symmetry = so.symmetry ? Object.assign({}, so.symmetry) : { mode: 'off', axisX: this.doc.width * 0.5, axisY: this.doc.height * 0.5, radialCount: 6 };
    this.stabiliser.configure(so.stabiliser || { lengthPx: 0, catchUp: true });
    this.speedTracker.reset();
    this.rng.reset(so.seed !== undefined ? so.seed : 0x13579bdf);

    this.pipeline = new P.StrokePipeline({
      positionSmoothing: cfg.positionSmoothing || 0,
      pressureSmoothing: cfg.pressureSmoothing || 0,
      // Curve is applied per pairing inside evaluateDynamics; keep pipeline pressure raw/smoothed 0..1!
      curve: { low: 0, high: 1, bend: 0 }
    });

    if (cfg.isSmudge) {
      this.smudge.begin({ target: this.strokeTarget });
    } else {
      const isErase = so.erase !== undefined ? Boolean(so.erase) : (cfg.id === 'eraser');
      this.doc.beginStroke({
        color: this.strokeColor,
        opacity: cfg.opacity !== undefined ? cfg.opacity : 1.0,
        erase: isErase,
        blend: (cfg.id === 'airbrush' || (cfg.flow !== undefined && cfg.flow < 0.999)) ? 'flow' : 'max',
        target: this.strokeTarget,
        maskValue: so.maskValue
      });
    }

    this.active = true;
    this.carry = 0;
    this.distSoFar = 0;
    this.strokeDirRad = 0;
    this.dabs.length = 0;
    this.pathPoints.length = 0;
    this.lastAirbrushTimeMs = sample.timeMs !== undefined ? sample.timeMs : 0;

    const sx = sample.screenX !== undefined ? sample.screenX : sample.x;
    const sy = sample.screenY !== undefined ? sample.screenY : sample.y;
    const tMs = sample.timeMs !== undefined ? sample.timeMs : 0;
    this.speedTracker.push(sx, sy, tMs);

    const stabPt = this.stabiliser.begin(sx, sy, {
      pressure: sample.pressure,
      altitude: sample.altitude !== undefined ? sample.altitude : Math.PI * 0.5,
      azimuth: sample.azimuth || 0,
      twist: sample.twist || 0,
      timeMs: tMs,
      speedNorm: 0
    });

    const docPt = this._screenToDocPoint(stabPt);
    const out = this.pipeline.pushContact(docPt);
    const pt = {
      x: out.x,
      y: out.y,
      pressure: out.smoothedPressure,
      altitude: docPt.altitude,
      azimuth: docPt.azimuth,
      twist: docPt.twist,
      speedNorm: 0,
      timeMs: tMs
    };
    this.lastPt = pt;
    this.pathPoints.push({ x: pt.x, y: pt.y, pressure: pt.pressure });

    const dab = {
      x: pt.x, y: pt.y,
      pressure: pt.pressure,
      altitude: pt.altitude,
      azimuth: pt.azimuth,
      twist: pt.twist,
      speedNorm: pt.speedNorm,
      strokeDirRad: 0,
      dist: 0,
      randVal: this.rng.next(),
      scatterSign: this.rng.next() * 2 - 1
    };
    if (!cfg.isSmudge) this.dabs.push(dab);
    this.lastStep = this._stampDabAndCopies(dab, cfg, false, 0) || Math.max(1, cfg.size * (cfg.spacing || 0.15));
    return { smoothedPressure: pt.pressure, curvedPressure: pt.pressure };
  };

  BrushEngine3B.prototype._advanceToDocPoint = function (docPt) {
    const cfg = this.config;
    const out = this.pipeline.pushContact(docPt);
    const pt = {
      x: out.x,
      y: out.y,
      pressure: out.smoothedPressure,
      altitude: docPt.altitude,
      azimuth: docPt.azimuth,
      twist: docPt.twist,
      speedNorm: docPt.speedNorm,
      timeMs: docPt.timeMs
    };
    const prev = this.lastPt;
    this.pathPoints.push({ x: pt.x, y: pt.y, pressure: pt.pressure });
    const dx = pt.x - prev.x;
    const dy = pt.y - prev.y;
    const segLen = Math.hypot(dx, dy);
    if (segLen > 1e-4) {
      this.strokeDirRad = Math.atan2(dy, dx);
    }

    if (segLen > 1e-6) {
      let step = Math.max(0.5, this.lastStep);
      let remaining = segLen;
      let travelled = 0;

      while (this.carry + remaining >= step) {
        const need = step - this.carry;
        travelled += need;
        remaining -= need;
        this.carry = 0;

        const t = Math.min(1, travelled / segLen);
        const ix = prev.x + dx * t;
        const iy = prev.y + dy * t;
        const ip = prev.pressure + (pt.pressure - prev.pressure) * t;
        const ialt = prev.altitude + (pt.altitude - prev.altitude) * t;
        const iaz = lerpAngleRad(prev.azimuth, pt.azimuth, t);
        const itw = prev.twist + (pt.twist - prev.twist) * t;
        const isp = prev.speedNorm + (pt.speedNorm - prev.speedNorm) * t;
        this.distSoFar += step;

        const dab = {
          x: ix, y: iy,
          pressure: ip,
          altitude: ialt,
          azimuth: iaz,
          twist: itw,
          speedNorm: isp,
          strokeDirRad: this.strokeDirRad,
          dist: this.distSoFar,
          randVal: this.rng.next(),
          scatterSign: this.rng.next() * 2 - 1
        };
        if (!cfg.isSmudge) this.dabs.push(dab);
        const nextStep = this._stampDabAndCopies(dab, cfg, false, this.distSoFar);
        step = Math.max(0.5, nextStep || step);
        this.lastStep = step;
      }
      this.carry += remaining;
    }

    if (cfg.id === 'airbrush' && Boolean(cfg.airbrushTimed) && docPt.timeMs !== undefined) {
      this.advanceAirbrushClock(docPt.timeMs, pt);
    }
    this.lastPt = pt;
    this.pathPoints.push({ x: pt.x, y: pt.y, pressure: pt.pressure });
  };

  BrushEngine3B.prototype.move = function (sample) {
    if (!this.active) return;
    const sx = sample.screenX !== undefined ? sample.screenX : sample.x;
    const sy = sample.screenY !== undefined ? sample.screenY : sample.y;
    const tMs = sample.timeMs !== undefined ? sample.timeMs : (this.lastPt ? this.lastPt.timeMs : 0);
    this.speedTracker.push(sx, sy, tMs);
    const speedNorm = this.speedTracker.getNormalized();

    const stabPt = this.stabiliser.push(sx, sy, {
      pressure: sample.pressure,
      altitude: sample.altitude !== undefined ? sample.altitude : Math.PI * 0.5,
      azimuth: sample.azimuth || 0,
      twist: sample.twist || 0,
      timeMs: tMs,
      speedNorm
    });
    if (!stabPt) {
      // String is slack; still tick airbrush clock if held still and timed mode is enabled
      if (this.config.id === 'airbrush' && Boolean(this.config.airbrushTimed) && sample.timeMs !== undefined) {
        this.advanceAirbrushClock(sample.timeMs);
      }
      return;
    }
    const docPt = this._screenToDocPoint(stabPt);
    this._advanceToDocPoint(docPt);
    return this.lastPt ? { smoothedPressure: this.lastPt.pressure, curvedPressure: this.lastPt.pressure } : null;
  };

  BrushEngine3B.prototype.advanceAirbrushClock = function (nowMs, ptOverride) {
    if (!this.active || !this.config || this.config.id !== 'airbrush' || !this.config.airbrushTimed) return 0;
    const pt = ptOverride || this.lastPt;
    if (!pt) return 0;
    const interval = 1000 / Math.max(1, this.config.rateHz || 60);
    let sprayed = 0;
    const maxPerCall = 12;
    while (nowMs - this.lastAirbrushTimeMs >= interval && sprayed < maxPerCall) {
      this.lastAirbrushTimeMs += interval;
      const dab = {
        x: pt.x, y: pt.y,
        pressure: pt.pressure,
        altitude: pt.altitude,
        azimuth: pt.azimuth,
        twist: pt.twist,
        speedNorm: pt.speedNorm || 0,
        strokeDirRad: this.strokeDirRad,
        dist: this.distSoFar,
        randVal: this.rng.next(),
        scatterSign: this.rng.next() * 2 - 1
      };
      this.dabs.push(dab);
      this._stampDabAndCopies(dab, this.config, false, this.distSoFar);
      sprayed++;
    }
    if (nowMs - this.lastAirbrushTimeMs >= interval) this.lastAirbrushTimeMs = nowMs;
    return sprayed;
  };

  BrushEngine3B.prototype._endTaperTailRedraw = function () {
    const cfg = this.config;
    const taper = cfg.taper || 0;
    if (!(taper > 0) || this.dabs.length <= 1 || cfg.isSmudge) return;
    const totalDist = this.distSoFar;
    const tailStartDist = Math.max(0, totalDist - taper - 1);
    const pad = Math.max(cfg.size, 8) * 1.5 + (cfg.scatter || 0) + 4;

    // Compute tight bounding box around tail dabs (including any symmetry copies!)
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let firstTailIdx = this.dabs.length;
    for (let i = 0; i < this.dabs.length; i++) {
      if (this.dabs[i].dist >= tailStartDist) {
        if (i < firstTailIdx) firstTailIdx = i;
        const copies = Mods.expandSymmetryDab({ x: this.dabs[i].x, y: this.dabs[i].y }, this.symmetry);
        for (let k = 0; k < copies.length; k++) {
          const cx = copies[k].x, cy = copies[k].y;
          if (cx - pad < minX) minX = cx - pad;
          if (cy - pad < minY) minY = cy - pad;
          if (cx + pad > maxX) maxX = cx + pad;
          if (cy + pad > maxY) maxY = cy + pad;
        }
      }
    }
    if (firstTailIdx >= this.dabs.length || maxX <= minX || maxY <= minY) return;

    // Fast path: if stroke is short or tail covers >60% of dabs, full clear is simpler;
    // otherwise clear ONLY the tail rect and re-stamp only dabs overlapping that rect!
    if (firstTailIdx <= 4 || this.dabs.length < 40) {
      this.doc.clearStrokeMask(true);
      for (let i = 0; i < this.dabs.length; i++) {
        this._stampDabAndCopies(this.dabs[i], cfg, true, totalDist);
      }
      return;
    }

    const tailRect = {
      x: Math.max(0, Math.floor(minX)),
      y: Math.max(0, Math.floor(minY)),
      w: Math.min(this.doc.width, Math.ceil(maxX)) - Math.max(0, Math.floor(minX)),
      h: Math.min(this.doc.height, Math.ceil(maxY)) - Math.max(0, Math.floor(minY))
    };
    this.lastStrokeTotalTileCount = this.doc.touchedTiles ? this.doc.touchedTiles.length : 0;
    const tSize = 256;
    const tx0 = Math.floor(tailRect.x / tSize), ty0 = Math.floor(tailRect.y / tSize);
    const tx1 = Math.floor(Math.max(tailRect.x, tailRect.x + tailRect.w - 1) / tSize);
    const ty1 = Math.floor(Math.max(tailRect.y, tailRect.y + tailRect.h - 1) / tSize);
    this.lastEndTaperTileCount = (tailRect.w > 0 && tailRect.h > 0) ? ((tx1 - tx0 + 1) * (ty1 - ty0 + 1)) : 0;
    this.doc.clearStrokeRect(tailRect, true);

    // Re-stamp only dabs whose padded bbox overlaps tailRect (typically just the tail + nearby crossings!)
    const rx0 = tailRect.x, ry0 = tailRect.y, rx1 = tailRect.x + tailRect.w, ry1 = tailRect.y + tailRect.h;
    for (let i = 0; i < this.dabs.length; i++) {
      const d = this.dabs[i];
      if (i >= firstTailIdx) {
        this._stampDabAndCopies(d, cfg, true, totalDist);
        continue;
      }
      const copies = Mods.expandSymmetryDab({ x: d.x, y: d.y }, this.symmetry);
      let overlaps = false;
      for (let k = 0; k < copies.length; k++) {
        if (copies[k].x + pad >= rx0 && copies[k].x - pad <= rx1 && copies[k].y + pad >= ry0 && copies[k].y - pad <= ry1) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) this._stampDabAndCopies(d, cfg, true, totalDist);
    }
  };

  BrushEngine3B.prototype.end = function (endSample, history) {
    if (!this.active) return null;
    const cfg = this.config;
    const hist = history || this.history;

    // 1. Stabiliser catch-up (if enabled!)
    const sx = endSample ? (endSample.screenX !== undefined ? endSample.screenX : endSample.x) : undefined;
    const sy = endSample ? (endSample.screenY !== undefined ? endSample.screenY : endSample.y) : undefined;
    const catchPts = this.stabiliser.end(sx, sy, endSample ? {
      pressure: endSample.pressure !== undefined ? endSample.pressure : (this.lastPt ? this.lastPt.pressure : 0),
      altitude: endSample.altitude !== undefined ? endSample.altitude : (this.lastPt ? this.lastPt.altitude : Math.PI * 0.5),
      azimuth: endSample.azimuth !== undefined ? endSample.azimuth : (this.lastPt ? this.lastPt.azimuth : 0),
      twist: endSample.twist !== undefined ? endSample.twist : (this.lastPt ? this.lastPt.twist : 0),
      timeMs: endSample.timeMs !== undefined ? endSample.timeMs : (this.lastPt ? this.lastPt.timeMs : 0),
      speedNorm: this.speedTracker.getNormalized()
    } : null);
    for (let i = 0; i < catchPts.length; i++) {
      this._advanceToDocPoint(this._screenToDocPoint(catchPts[i]));
    }

    // 2. Position smoothing catch-up (if smoothing > 0 and either stabiliser off or catchUp on)
    if (this.pipeline && (!this.stabiliser.lengthPx || this.stabiliser.catchUp)) {
      const tail = this.pipeline.finishCatchUp();
      for (let i = 0; i < tail.length; i++) {
        const tp = tail[i];
        const prev = this.lastPt;
        const dx = tp.x - prev.x;
        const dy = tp.y - prev.y;
        const segLen = Math.hypot(dx, dy);
        if (segLen > 1e-4) this.strokeDirRad = Math.atan2(dy, dx);
        if (segLen > 1e-6) {
          let step = Math.max(0.5, this.lastStep);
          let remaining = segLen;
          let travelled = 0;
          while (this.carry + remaining >= step) {
            const need = step - this.carry;
            travelled += need;
            remaining -= need;
            this.carry = 0;
            const t = Math.min(1, travelled / segLen);
            this.distSoFar += step;
            const dab = {
              x: prev.x + dx * t,
              y: prev.y + dy * t,
              pressure: prev.pressure + (tp.smoothedPressure - prev.pressure) * t,
              altitude: prev.altitude,
              azimuth: prev.azimuth,
              twist: prev.twist,
              speedNorm: prev.speedNorm,
              strokeDirRad: this.strokeDirRad,
              dist: this.distSoFar,
              randVal: this.rng.next(),
              scatterSign: this.rng.next() * 2 - 1
            };
            if (!cfg.isSmudge) this.dabs.push(dab);
            const nextStep = this._stampDabAndCopies(dab, cfg, false, this.distSoFar);
            step = Math.max(0.5, nextStep || step);
            this.lastStep = step;
          }
          this.carry += remaining;
        }
        this.lastPt = {
          x: tp.x, y: tp.y,
          pressure: tp.smoothedPressure,
          altitude: prev.altitude,
          azimuth: prev.azimuth,
          twist: prev.twist,
          speedNorm: prev.speedNorm,
          timeMs: prev.timeMs
        };
        this.pathPoints.push({ x: tp.x, y: tp.y, pressure: tp.smoothedPressure });
      }
    }

    // 3. Fast tail-only end-taper redraw (fixes 355ms pen-up spike!)
    if (!cfg.isSmudge && (cfg.taper || 0) > 0 && this.dabs.length > 1) {
      this._endTaperTailRedraw();
    }

    this.active = false;
    if (cfg.isSmudge) {
      this.smudge.history = (typeof hist === 'function') ? this.history : hist;
      return this.smudge.commit();
    }
    if (typeof hist === 'function') return hist();
    if (hist && typeof hist.commitActiveStroke === 'function') return hist.commitActiveStroke();
    return this.doc.commitStroke();
  };

  // Finish live stroke catch-up & cancel temporary live pixel mask, returning exact smoothed/stabilised pathPoints for vector fitting!
  BrushEngine3B.prototype.finishForVector = function (endSample) {
    if (!this.active) return null;
    const cfg = this.config;
    const sx = endSample ? (endSample.screenX !== undefined ? endSample.screenX : endSample.x) : undefined;
    const sy = endSample ? (endSample.screenY !== undefined ? endSample.screenY : endSample.y) : undefined;
    const catchPts = this.stabiliser.end(sx, sy, endSample ? {
      pressure: endSample.pressure !== undefined ? endSample.pressure : (this.lastPt ? this.lastPt.pressure : 0),
      altitude: endSample.altitude !== undefined ? endSample.altitude : (this.lastPt ? this.lastPt.altitude : Math.PI * 0.5),
      azimuth: endSample.azimuth !== undefined ? endSample.azimuth : (this.lastPt ? this.lastPt.azimuth : 0),
      twist: endSample.twist !== undefined ? endSample.twist : (this.lastPt ? this.lastPt.twist : 0),
      timeMs: endSample.timeMs !== undefined ? endSample.timeMs : (this.lastPt ? this.lastPt.timeMs : 0),
      speedNorm: this.speedTracker.getNormalized()
    } : null);
    for (let i = 0; i < catchPts.length; i++) {
      const dp = this._screenToDocPoint(catchPts[i]);
      const out = this.pipeline.pushContact(dp);
      this.pathPoints.push({ x: out.x, y: out.y, pressure: out.smoothedPressure });
    }
    if (this.pipeline && (!this.stabiliser.lengthPx || this.stabiliser.catchUp)) {
      const tail = this.pipeline.finishCatchUp();
      for (let i = 0; i < tail.length; i++) {
        this.pathPoints.push({ x: tail[i].x, y: tail[i].y, pressure: tail[i].smoothedPressure });
      }
    }
    const points = this.pathPoints.slice();
    const color = { r: this.strokeColor.r, g: this.strokeColor.g, b: this.strokeColor.b };
    const symmetry = Object.assign({}, this.symmetry);
    this.active = false;
    this.doc.cancelStroke();
    this.dabs.length = 0;
    this.pathPoints.length = 0;
    return { points, config: cfg, color, symmetry };
  };

  BrushEngine3B.prototype.cancel = function () {
    if (!this.active) return;
    this.active = false;
    if (this.config && this.config.isSmudge) {
      this.smudge.cancel();
    } else {
      this.doc.cancelStroke();
    }
    this.dabs.length = 0;
    this.pathPoints.length = 0;
  };

  BrushEngine3B.prototype.playStroke = function (samples, cfg, strokeOpts, history) {
    if (!samples || samples.length === 0) return null;
    this.begin(samples[0], cfg, strokeOpts);
    for (let i = 1; i < samples.length; i++) {
      this.move(samples[i]);
    }
    return this.end(samples[samples.length - 1], history);
  };

  const api = {
    createDefaultBrushConfigs3B,
    cloneBrushConfig3B,
    BrushEngine3B
  };
  ns.brush3B = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

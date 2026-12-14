(function (global) {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  if (!params.has('selftest')) return;

  const C = global.PenKernel.compositing;
  const Dyn = global.PenKernel.dynamics;
  const Sm = global.PenKernel.smudge;
  const Mods = global.PenKernel.strokeMods;
  const B3 = global.PenKernel.brush3B;
  const V = global.PenKernel.view;

  function near(a, b, tol) { return Math.abs(a - b) <= (tol !== undefined ? tol : 1e-4); }
  function fillRect(lay, x0, y0, w, h, r, g, b, a) {
    const af = a / 255, pr = Math.round(r * af), pg = Math.round(g * af), pb = Math.round(b * af);
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const o = (y * lay.width + x) * 4;
      lay.pixels[o] = pr; lay.pixels[o + 1] = pg; lay.pixels[o + 2] = pb; lay.pixels[o + 3] = a;
    }
  }
  function arraysEqual(a, b) { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }
  function runSmudgeLine(sess, x0, y0, x1, y1, step, opts) {
    sess.begin({ target: opts.target || 'layer' });
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.round(dist / step));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      sess.stampDab(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, opts);
    }
    return sess.commit();
  }

  function runAllChecks() {
    const app = global.__stage3BApp;
    if (!app) { setTimeout(runAllChecks, 50); return; }

    const results = [];
    function check(id, name, pass, detail) { results.push({ id, name, pass: Boolean(pass), detail }); }
    try {

    // ---- SM1..SM5 ----
    {
      const d = new C.CompositingDocument(80, 40, { initialLayers: 1 });
      fillRect(d.rootChildren[0], 0, 0, 40, 40, 255, 0, 0, 255);
      fillRect(d.rootChildren[0], 40, 0, 40, 40, 0, 0, 255, 255);
      const before = new Uint8ClampedArray(d.rootChildren[0].pixels);
      const h = new C.CompositingHistory(d);
      const s = new Sm.SmudgeSession(d, h);
      runSmudgeLine(s, 20, 20, 60, 20, 4, { radius: 8, strength: 0, length: 0.8, hardness: 0.25 });
      const str0Ok = arraysEqual(d.rootChildren[0].pixels, before);
      runSmudgeLine(s, 20, 20, 60, 20, 4, { radius: 8, strength: 0.75, length: 0.8, hardness: 0.25 });
      const px = d.rootChildren[0].pixels;
      let maxG = 0, mixed = false, sumErr = 0;
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 1] > maxG) maxG = px[i + 1];
        if (px[i] > 20 && px[i + 2] > 20) mixed = true;
        sumErr = Math.max(sumErr, Math.abs(px[i] + px[i + 2] - 255));
      }
      h.undo();
      const undoOk = arraysEqual(d.rootChildren[0].pixels, before);
      check('SM1', 'Smudge strength 0 unchanged; red->blue stays strictly between red & blue; undo exact',
        str0Ok && mixed && maxG === 0 && sumErr <= 3 && undoOk,
        `str0=${str0Ok}, mixed=${mixed}, maxG=${maxG}, sumErr=${sumErr}, undo=${undoOk}`);
    }
    {
      function measureAt(len) {
        const d = new C.CompositingDocument(80, 40, { initialLayers: 1 });
        fillRect(d.rootChildren[0], 0, 0, 30, 40, 255, 0, 0, 255);
        fillRect(d.rootChildren[0], 30, 0, 50, 40, 0, 0, 255, 255);
        const s = new Sm.SmudgeSession(d, null);
        runSmudgeLine(s, 15, 20, 60, 20, 4, { radius: 8, strength: 0.65, length: len, hardness: 0.25 });
        const px = d.rootChildren[0].pixels;
        return [px[(20 * 80 + 34) * 4], px[(20 * 80 + 38) * 4], px[(20 * 80 + 42) * 4]];
      }
      const sR = measureAt(0.3), lR = measureAt(0.9);
      check('SM2', 'Colour travels right in stroke direction, further with length 0.9 than 0.3',
        sR[0] > sR[2] && lR[1] > sR[1] + 40 && lR[2] > sR[2] + 60,
        `len0.3=[${sR.join(',')}], len0.9=[${lR.join(',')}]`);
    }
    {
      const d = new C.CompositingDocument(80, 40, { initialLayers: 1 });
      fillRect(d.rootChildren[0], 0, 0, 30, 40, 255, 0, 0, 255);
      const s = new Sm.SmudgeSession(d, null);
      runSmudgeLine(s, 15, 20, 55, 20, 4, { radius: 8, strength: 0.65, length: 0.8, hardness: 0.25 });
      const px = d.rootChildren[0].pixels;
      let dragged = false, maxFringe = 0;
      for (let x = 31; x < 64; x++) {
        const o = (20 * 80 + x) * 4, r = px[o], g = px[o + 1], b = px[o + 2], a = px[o + 3];
        if (a > 10 && a < 245) {
          dragged = true;
          maxFringe = Math.max(maxFringe, Math.abs(Math.round((r / a) * 255) - 255), g, b);
        }
      }
      check('SM3', 'Red smudged into transparency thins out staying pure red (0 dark fringe)',
        dragged && maxFringe <= 3, `dragged=${dragged}, maxFringe=${maxFringe}/255`);
    }
    {
      const d = new C.CompositingDocument(80, 40, { initialLayers: 2, paperVisible: false });
      fillRect(d.rootChildren[0], 0, 0, 40, 40, 255, 0, 0, 255);
      const botBefore = new Uint8ClampedArray(d.rootChildren[0].pixels);
      d.activeLayerId = d.rootChildren[1].id;
      const s = new Sm.SmudgeSession(d, null);
      runSmudgeLine(s, 20, 20, 60, 20, 4, { radius: 8, strength: 0.85, length: 0.85, sampleAll: false });
      let maxCurA = 0;
      for (let i = 3; i < d.rootChildren[1].pixels.length; i += 4) if (d.rootChildren[1].pixels[i] > maxCurA) maxCurA = d.rootChildren[1].pixels[i];
      runSmudgeLine(s, 20, 20, 60, 20, 4, { radius: 8, strength: 0.85, length: 0.85, sampleAll: true });
      const topR = d.rootChildren[1].pixels[(20 * 80 + 45) * 4];
      const botIntact = arraysEqual(d.rootChildren[0].pixels, botBefore);
      check('SM4', 'Sample current ignores layers below; sample all picks below onto current layer only',
        maxCurA === 0 && topR > 80 && botIntact, `curMaxA=${maxCurA}, allTopR=${topR}, botIntact=${botIntact}`);
    }
    {
      const d = new C.CompositingDocument(80, 40, { initialLayers: 1 });
      fillRect(d.rootChildren[0], 0, 0, 80, 40, 0, 0, 255, 255);
      const s = new Sm.SmudgeSession(d, null);
      runSmudgeLine(s, 12, 20, 68, 20, 4, { radius: 8, strength: 0.7, length: 0.85, colorRate: 0.22, color: { r: 1, g: 1, b: 0 } });
      const px = d.rootChildren[0].pixels;
      const g1 = px[(20 * 80 + 16) * 4 + 1], g2 = px[(20 * 80 + 60) * 4 + 1];
      check('SM5', 'Blender mixes brush colour (yellow) progressively along stroke',
        g1 > 20 && g2 > g1 + 40, `g@16=${g1}, g@60=${g2}`);
    }

    // ---- DY1..DY4 ----
    {
      const base = { size: 32, opacity: 0.5, flow: 1, strength: 0.7, angleRad: 0, scatter: 0 };
      const pairings = [
        { input: 'pressure', setting: 'size', enabled: true, curve: { low: 0.1, high: 0.8, bend: 0 } },
        { input: 'tiltAmount', setting: 'opacity', enabled: true, curve: { low: 0, high: 1, bend: 0 } }
      ];
      const s0 = Dyn.evaluateDynamics(base, pairings, { pressure: 0.05, tiltAmount: 1, tiltDirection: 0, twist: 0, speed: 0, random: 0.5 });
      const s1 = Dyn.evaluateDynamics(base, pairings, { pressure: 0.45, tiltAmount: 1, tiltDirection: 0, twist: 0, speed: 0, random: 0.5 });
      const s2 = Dyn.evaluateDynamics(base, pairings, { pressure: 0.90, tiltAmount: 1, tiltDirection: 0, twist: 0, speed: 0, random: 0.5 });
      const o0 = Dyn.evaluateDynamics(base, pairings, { pressure: 0.90, tiltAmount: 0.0, tiltDirection: 0, twist: 0, speed: 0, random: 0.5 });
      const o1 = Dyn.evaluateDynamics(base, pairings, { pressure: 0.90, tiltAmount: 0.5, tiltDirection: 0, twist: 0, speed: 0, random: 0.5 });
      const o2 = Dyn.evaluateDynamics(base, pairings, { pressure: 0.90, tiltAmount: 1.0, tiltDirection: 0, twist: 0, speed: 0, random: 0.5 });
      check('DY1', 'Dynamics pairings scale only their own setting by their curve (0/16/32; 0/0.25/0.5)',
        near(s0.size, 0) && near(s1.size, 16) && near(s2.size, 32) && near(o0.opacity, 0) && near(o1.opacity, 0.25) && near(o2.opacity, 0.5) && near(s1.opacity, 0.5) && near(o1.size, 32),
        `sz=[${s0.size.toFixed(1)},${s1.size.toFixed(1)},${s2.size.toFixed(1)}], op=[${o0.opacity.toFixed(2)},${o1.opacity.toFixed(2)},${o2.opacity.toFixed(2)}]`);
    }
    {
      const trA = new Dyn.SpeedTracker({ maxSpeedPxPerSec: 2000 });
      for (let i = 0; i < 12; i++) trA.push(100 + i * 10, 50, 1000 + i * 10);
      const trB = new Dyn.SpeedTracker({ maxSpeedPxPerSec: 2000 });
      for (let b = 0; b < 3; b++) for (let k = 0; k < 4; k++) { const i = b * 4 + k; trB.push(100 + i * 10, 50, 1000 + i * 10); }
      check('DY2', 'Speed is 1000 screen px/s for 10 px every 10 ms regardless of coalesced grouping',
        near(trA.speedPxPerSec, 1000, 1) && near(trB.speedPxPerSec, 1000, 1),
        `single=${trA.speedPxPerSec.toFixed(1)}, burst=${trB.speedPxPerSec.toFixed(1)}`);
    }
    {
      function measureScreenAspect(angleDeg, flipH, screenAzRad) {
        const d = new C.CompositingDocument(120, 120, { initialLayers: 1 });
        const vw = new V.ViewTransform(120, 120);
        vw.angleDeg = angleDeg; vw.flipH = flipH;
        const docAz = vw.viewAzimuthToDoc(screenAzRad);
        d.beginStroke({ color: { r: 0, g: 0, b: 0 }, opacity: 1 });
        d.stampMaskTip(60, 60, 24, Dyn.resolveTipAngle('tilt', 0, 0, docAz), 1, Dyn.getTip('chisel'));
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (let y = 0; y < 120; y++) for (let x = 0; x < 120; x++) {
          if (d.strokeMask[y * 120 + x] > 0.5) {
            const sp = vw.docToView(x + 0.5, y + 0.5);
            if (sp.x < minX) minX = sp.x; if (sp.x > maxX) maxX = sp.x;
            if (sp.y < minY) minY = sp.y; if (sp.y > maxY) maxY = sp.y;
          }
        }
        return { w: maxX - minX, h: maxY - minY };
      }
      const p0 = measureScreenAspect(0, false, 0);
      const p1 = measureScreenAspect(90, true, 0);
      check('DY3', 'Chisel following tilt aligns with screen lean in plain view and 90° rotated + mirrored view',
        p0.w > p0.h * 3.5 && p1.w > p1.h * 3.5 && Math.abs(p0.w - p1.w) < 1,
        `plain=${p0.w.toFixed(1)}x${p0.h.toFixed(1)}, rot90+flipH=${p1.w.toFixed(1)}x${p1.h.toFixed(1)}`);
    }
    {
      function replayRandomStroke(seed) {
        const d = new C.CompositingDocument(120, 60, { initialLayers: 1 });
        const eng = new B3.BrushEngine3B(d, null);
        const cfg = B3.createDefaultBrushConfigs3B().round;
        cfg.scatter = 12;
        cfg.dynamics = [
          { input: 'random', setting: 'size', enabled: true, curve: { low: 0.2, high: 1, bend: 0 } },
          { input: 'random', setting: 'scatter', enabled: true, curve: { low: 0, high: 1, bend: 0 } }
        ];
        const pts = [];
        for (let i = 0; i <= 20; i++) pts.push({ x: 15 + i * 4.5, y: 30, screenX: 15 + i * 4.5, screenY: 30, pressure: 1, timeMs: i * 10 });
        eng.playStroke(pts, cfg, { color: { r: 0.1, g: 0.2, b: 0.8 }, seed });
        return d.rootChildren[0].pixels;
      }
      const a = replayRandomStroke(777), b = replayRandomStroke(777), c = replayRandomStroke(888);
      check('DY4', 'Seeded random dynamics repeat bit-identically on replay',
        arraysEqual(a, b) && !arraysEqual(a, c), `sameSeedExact=${arraysEqual(a, b)}, diffSeedDiffers=${!arraysEqual(a, c)}`);
    }

    // ---- ST1 & ST2 (Pulled-String Stabiliser) ----
    {
      // ST1: Line with +/-3 px sinusoidal wobble through 20 px string stays within 1 px of y=50!
      const stab = new Mods.PulledStringStabiliser({ lengthPx: 20, catchUp: true });
      const out = [stab.begin(10, 50, { pressure: 1 })];
      for (let i = 1; i <= 200; i++) {
        const x = 10 + i * 1.5;
        const y = 50 + Math.sin(i * 0.9) * 3.0;
        const pt = stab.push(x, y, { pressure: 1 });
        if (pt) out.push(pt);
      }
      let maxDev = 0;
      for (let i = 0; i < out.length; i++) maxDev = Math.max(maxDev, Math.abs(out[i].screenY - 50));
      check('ST1', 'Pulled-string stabiliser (20 px) smooths 3 px wobble to within 1 px of average line',
        out.length > 50 && maxDev <= 1.0, `pts=${out.length}, maxYDev=${maxDev.toFixed(3)}px`);
    }
    {
      // ST2: Brush lags by exact 20 px while drawing; ends at pen with catchUp=true, 20 px short with catchUp=false
      function runLine(catchUp) {
        const stab = new Mods.PulledStringStabiliser({ lengthPx: 20, catchUp });
        const pts = [stab.begin(20, 50, { pressure: 0.8 })];
        for (let x = 22; x <= 140; x += 2) {
          const p = stab.push(x, 50, { pressure: 0.8 });
          if (p) pts.push(p);
        }
        const midLag = 140 - pts[pts.length - 1].screenX;
        const tail = stab.end(140, 50, { pressure: 0.8 });
        const all = pts.concat(tail);
        return { midLag, endX: all[all.length - 1].screenX };
      }
      const withCU = runLine(true);
      const noCU = runLine(false);
      check('ST2', 'Stabiliser lags by 20 px while drawing; ends at pen (140) with catch-up, 20 px short (120) without',
        near(withCU.midLag, 20, 0.05) && near(withCU.endX, 140, 0.05) && near(noCU.endX, 120, 0.05),
        `lag=${withCU.midLag.toFixed(2)}px, withCatchUpEndX=${withCU.endX.toFixed(2)}, noCatchUpEndX=${noCU.endX.toFixed(2)}`);
    }

    // ---- SY1 & SY2 (Symmetry: pixel-exact mirror of lopsided tip, radial 90°, tilted pencil, tilt & twist math) ----
    {
      // SY1-Mirror: lopsided tip mirrored left-right across exact pixel edge x = 60 in 120x120 doc
      const d = new C.CompositingDocument(120, 120, { initialLayers: 1 });
      const eng = new B3.BrushEngine3B(d, null);
      const cfg = B3.createDefaultBrushConfigs3B().round;
      cfg.size = 36; cfg.tip = 'lopsided'; cfg.angleDeg = 20;
      cfg.dynamics = [];
      eng.playStroke([{ x: 32, y: 60, screenX: 32, screenY: 60, pressure: 1, timeMs: 0 }], cfg, {
        color: { r: 0, g: 0, b: 0 },
        symmetry: { mode: 'mirror-h', axisX: 60, axisY: 60, radialCount: 2 }
      });
      const px = d.rootChildren[0].pixels;
      let maxDiff = 0, inkL = 0, inkR = 0;
      for (let y = 0; y < 120; y++) {
        for (let x = 0; x < 60; x++) {
          const aL = px[(y * 120 + x) * 4 + 3];
          const aR = px[(y * 120 + (119 - x)) * 4 + 3];
          if (aL > 20) inkL++; if (aR > 20) inkR++;
          const diff = Math.abs(aL - aR);
          if (diff > maxDiff) maxDiff = diff;
        }
      }

      // SY1-Radial: lopsided tip with 4-way radial symmetry around exact pixel edge (60, 60) -> exact 90° quarter turn!
      const dR = new C.CompositingDocument(120, 120, { initialLayers: 1 });
      const engR = new B3.BrushEngine3B(dR, null);
      engR.playStroke([{ x: 32, y: 32, screenX: 32, screenY: 32, pressure: 1, timeMs: 0 }], cfg, {
        color: { r: 0, g: 0, b: 0 },
        symmetry: { mode: 'radial', axisX: 60, axisY: 60, radialCount: 4 }
      });
      const pxR = dR.rootChildren[0].pixels;
      let maxRadDiff = 0, radInk = 0;
      // Rotate pixel center (x+0.5, y+0.5) by +90° CW around (60, 60): (x', y') = (119 - y, x)
      for (let y = 0; y < 60; y++) {
        for (let x = 0; x < 60; x++) {
          const a0 = pxR[(y * 120 + x) * 4 + 3];
          const a1 = pxR[(x * 120 + (119 - y)) * 4 + 3];
          if (a0 > 20) radInk++;
          const diff = Math.abs(a0 - a1);
          if (diff > maxRadDiff) maxRadDiff = diff;
        }
      }

      // SY1-Pencil: tilted pencil ellipse mirrored left-right (with grain=0 for exact geometric comparison)
      const dP = new C.CompositingDocument(120, 120, { initialLayers: 1 });
      const engP = new B3.BrushEngine3B(dP, null);
      const pCfg = B3.createDefaultBrushConfigs3B().pencil;
      pCfg.size = 18; pCfg.texture = 'none'; pCfg.textureStrength = 0; pCfg.dynamics = [];
      engP.playStroke([{ x: 32, y: 60, screenX: 32, screenY: 60, pressure: 1, altitude: 0.4, azimuth: 0.5, timeMs: 0 }], pCfg, {
        color: { r: 0, g: 0, b: 0 },
        symmetry: { mode: 'mirror-h', axisX: 60, axisY: 60, radialCount: 2 }
      });
      const pxP = dP.rootChildren[0].pixels;
      let maxPenDiff = 0, penInk = 0;
      for (let y = 0; y < 120; y++) for (let x = 0; x < 60; x++) {
        const aL = pxP[(y * 120 + x) * 4 + 3], aR = pxP[(y * 120 + (119 - x)) * 4 + 3];
        if (aL > 20) penInk++;
        if (Math.abs(aL - aR) > maxPenDiff) maxPenDiff = Math.abs(aL - aR);
      }

      check('SY1', 'Mirrored lopsided tip, 90° radial copy, and tilted pencil are pixel-exact mirrors/rotations',
        inkL > 150 && inkL === inkR && maxDiff === 0 && radInk > 150 && maxRadDiff === 0 && penInk > 100 && maxPenDiff === 0,
        `mirrorMaxDiff=${maxDiff} (ink=${inkL}), radial90MaxDiff=${maxRadDiff} (ink=${radInk}), pencilMaxDiff=${maxPenDiff} (ink=${penInk})`);
    }
    {
      // SY2: Mirroring turns tilt azimuth to pi-a (L-R) or -a (T-B) and twist to -twist; smudge carries per arm independently
      const cH = Mods.expandSymmetryDab({ x: 20, y: 30, azimuth: 0.6, twist: 40, angleRad: 0.6 }, { mode: 'mirror-h', axisX: 50, axisY: 50 });
      const cV = Mods.expandSymmetryDab({ x: 20, y: 30, azimuth: 0.6, twist: 40, angleRad: 0.6 }, { mode: 'mirror-v', axisX: 50, axisY: 50 });
      const azHOk = near(cH[1].azimuth, Math.PI - 0.6, 1e-5) && near(cH[1].twist, -40, 1e-5) && cH[1].flipX === true;
      const azVOk = near(cV[1].azimuth, -0.6, 1e-5) && near(cV[1].twist, -40, 1e-5) && cV[1].flipY === true;

      // Also verify Smudge symmetry picks up independently per arm (left red -> white, right blue -> white)
      const dS = new C.CompositingDocument(120, 40, { initialLayers: 1 });
      fillRect(dS.rootChildren[0], 0, 0, 25, 40, 255, 0, 0, 255);   // red on far left
      fillRect(dS.rootChildren[0], 95, 0, 25, 40, 0, 0, 255, 255);  // blue on far right
      const engS = new B3.BrushEngine3B(dS, null);
      const sCfg = B3.createDefaultBrushConfigs3B().smudge;
      sCfg.size = 14; sCfg.strength = 0.85; sCfg.length = 0.85; sCfg.dynamics = [];
      const pts = [];
      for (let i = 0; i <= 12; i++) pts.push({ x: 15 + i * 2.5, y: 20, screenX: 15 + i * 2.5, screenY: 20, pressure: 1, timeMs: i * 10 });
      engS.playStroke(pts, sCfg, { symmetry: { mode: 'mirror-h', axisX: 60, axisY: 20 } });
      const leftDragR = dS.rootChildren[0].pixels[(20 * 120 + 36) * 4];
      const leftDragB = dS.rootChildren[0].pixels[(20 * 120 + 36) * 4 + 2];
      const rightDragR = dS.rootChildren[0].pixels[(20 * 120 + 83) * 4];
      const rightDragB = dS.rootChildren[0].pixels[(20 * 120 + 83) * 4 + 2];
      const armsIndep = leftDragR > 100 && leftDragB === 0 && rightDragB > 100 && rightDragR === 0;

      check('SY2', 'Mirror transforms tilt (pi-a / -a) & twist (-twist); smudge symmetry carriers stay independent per arm',
        azHOk && azVOk && armsIndep,
        `azH=${cH[1].azimuth.toFixed(3)}, twistH=${cH[1].twist}, azV=${cV[1].azimuth.toFixed(3)}, left=(R${leftDragR},B${leftDragB}), right=(R${rightDragR},B${rightDragB})`);
    }

    // ---- Combined Stage 3B App Integration Checks ----
    {
      // CF3B-1: Smudge on a clipped layer AND on a layer mask both work and undo cleanly
      const d = new C.CompositingDocument(100, 60, { initialLayers: 2, paperVisible: false });
      const baseLay = d.rootChildren[0], clipLay = d.rootChildren[1];
      fillRect(baseLay, 20, 10, 60, 40, 200, 200, 200, 255); // opaque base in x=20..80
      fillRect(clipLay, 0, 0, 50, 60, 255, 0, 0, 255);
      fillRect(clipLay, 50, 0, 50, 60, 0, 0, 255, 255);
      clipLay.clipped = true;
      d.activeLayerId = clipLay.id;
      const h = new C.CompositingHistory(d);
      const eng = new B3.BrushEngine3B(d, h);
      const sCfg = B3.createDefaultBrushConfigs3B().smudge;
      sCfg.size = 16; sCfg.strength = 0.8; sCfg.length = 0.85; sCfg.dynamics = [];
      const pts = [];
      for (let i = 0; i <= 10; i++) pts.push({ x: 35 + i * 3, y: 30, screenX: 35 + i * 3, screenY: 30, pressure: 1, timeMs: i * 10 });
      eng.playStroke(pts, sCfg, { target: 'layer' }, h);
      const insidePx = d.sampleCompositePixel(56, 30, false);
      const outsidePx = d.sampleCompositePixel(5, 30, false);
      // Now add a mask to baseLay, paint a black half on mask, smudge the mask edge!
      h.addMask(baseLay.id);
      for (let y = 0; y < 60; y++) for (let x = 0; x < 50; x++) baseLay.mask.data[y * 100 + x] = 0;
      const maskBefore = new Uint8ClampedArray(baseLay.mask.data);
      d.activeLayerId = baseLay.id;
      eng.playStroke(pts, sCfg, { target: 'mask' }, h);
      const maskDragged = baseLay.mask.data[30 * 100 + 54] < 220;
      h.undo();
      const maskUndoExact = arraysEqual(baseLay.mask.data, maskBefore);
      check('CF3B-1', 'Smudge works on clipped layers and on layer masks with exact tile undo',
        insidePx[0] > 80 && outsidePx[3] === 0 && maskDragged && maskUndoExact,
        `clippedInR=${insidePx[0]}, clippedOutA=${outsidePx[3]}, maskDragged=${maskDragged}, maskUndo=${maskUndoExact}`);
    }
    {
      // CF3B-2: Brush Settings panel categories, live preview for Round & Smudge, inline Dynamics editor, and Reset brush
      app.setBrush('smudge');
      app.openBrushSettings('smudge');
      const catsCount = document.querySelectorAll('.bs-cat-btn').length;
      const pvData = app.previewCanvas.getContext('2d').getImageData(0, 0, app.previewCanvas.width, app.previewCanvas.height).data;
      let nonWhite = 0;
      for (let i = 0; i < pvData.length; i += 4) if (pvData[i] < 245 || pvData[i + 1] < 245 || pvData[i + 2] < 245) nonWhite++;
      // Click dynamics button for strength -> opens dynamics editor
      const dynBtn = document.querySelector('[data-dyn-setting="strength"]');
      dynBtn.click();
      const dynOpen = document.getElementById('dyn-editor-box').classList.contains('open');
      const inputChecks = document.querySelectorAll('#dyn-inputs-grid input[type="checkbox"]').length;
      app.closeBrushSettings();
      app.setBrush('round');
      check('CF3B-2', 'Brush Settings panel organizes 7 categories, renders live smudge preview, and opens 6-input dynamics editor',
        catsCount === 7 && nonWhite > 1000 && dynOpen && inputChecks === 6,
        `cats=${catsCount}, previewNonWhite=${nonWhite}, dynOpen=${dynOpen}, inputs=${inputChecks}`);
    }

    } catch (err) {
      check('ERR', 'Uncaught exception during Stage 3B selftest', false, String(err && (err.stack || err.message || err)));
    }

    const passed = results.filter(r => r.pass).length;
    global.__selftest = { done: true, stage: 'stage-3b', passed, total: results.length, results };
    const ov = document.getElementById('selftest-overlay');
    if (ov) {
      ov.style.display = 'block';
      ov.textContent = `STAGE 3B SELFTEST ${passed}/${results.length}\n` + results.map(r => `[${r.pass ? 'PASS' : 'FAIL'}] ${r.id}: ${r.name} (${r.detail})`).join('\n');
    }
    console.log(`SELFTEST ${passed}/${results.length}`);
  }

  requestAnimationFrame(runAllChecks);
})(window);

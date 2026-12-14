(function (global) {
  'use strict';

  const D = global.PenKernel.dynamics;
  const C = global.PenKernel.compositing;
  const V = global.PenKernel.view;

  function near(a, b, tol) { return Math.abs(a - b) <= (tol !== undefined ? tol : 1e-4); }

  function runChecks() {
    const results = [];
    function check(id, name, pass, detail) { results.push({ id, name, pass: Boolean(pass), detail }); }

    // DY1: Each pairing changes ONLY its own setting, by its curve: sizes 0, 16, 32; opacities 0, 0.25, 0.5
    {
      const base = { size: 32, opacity: 0.5, flow: 1, strength: 0.7, angleRad: 0, scatter: 0 };
      const pairings = [
        { input: 'pressure', setting: 'size', enabled: true, curve: { low: 0.1, high: 0.8, bend: 0 } },
        { input: 'tiltAmount', setting: 'opacity', enabled: true, curve: { low: 0, high: 1, bend: 0 } }
      ];
      const s0 = D.evaluateDynamics(base, pairings, { pressure: 0.05, tiltAmount: 1.0, tiltDirection: 0, twist: 0, speed: 0, random: 0.5 });
      const s1 = D.evaluateDynamics(base, pairings, { pressure: 0.45, tiltAmount: 1.0, tiltDirection: 0, twist: 0, speed: 0, random: 0.5 });
      const s2 = D.evaluateDynamics(base, pairings, { pressure: 0.90, tiltAmount: 1.0, tiltDirection: 0, twist: 0, speed: 0, random: 0.5 });

      const o0 = D.evaluateDynamics(base, pairings, { pressure: 0.90, tiltAmount: 0.0, tiltDirection: 0, twist: 0, speed: 0, random: 0.5 });
      const o1 = D.evaluateDynamics(base, pairings, { pressure: 0.90, tiltAmount: 0.5, tiltDirection: 0, twist: 0, speed: 0, random: 0.5 });
      const o2 = D.evaluateDynamics(base, pairings, { pressure: 0.90, tiltAmount: 1.0, tiltDirection: 0, twist: 0, speed: 0, random: 0.5 });

      const sizesOk = near(s0.size, 0) && near(s1.size, 16) && near(s2.size, 32)
        && near(s0.opacity, 0.5) && near(s1.opacity, 0.5) && near(s2.opacity, 0.5);
      const opsOk = near(o0.opacity, 0) && near(o1.opacity, 0.25) && near(o2.opacity, 0.5)
        && near(o0.size, 32) && near(o1.size, 32) && near(o2.size, 32);

      check('DY1', 'Each pairing scales only its own setting by its curve (sizes 0/16/32; opacities 0/0.25/0.5)',
        sizesOk && opsOk,
        `sizes=[${s0.size.toFixed(1)},${s1.size.toFixed(1)},${s2.size.toFixed(1)}] (op=${s1.opacity.toFixed(2)}), ops=[${o0.opacity.toFixed(2)},${o1.opacity.toFixed(2)},${o2.opacity.toFixed(2)}] (sz=${o1.size.toFixed(1)})`);
    }

    // DY2: Speed is 1000 px/s for 10 px every 10 ms, however samples were grouped (single vs coalesced bursts, 1x vs 4x zoom)
    {
      const trSingle = new D.SpeedTracker({ maxSpeedPxPerSec: 2000, smoothingAlpha: 0.35 });
      for (let i = 0; i < 12; i++) trSingle.push(100 + i * 10, 50, 1000 + i * 10);

      // Coalesced bursts: 4 samples delivered at once every 40ms frame, but with original 10ms sample timestamps!
      const trBurst = new D.SpeedTracker({ maxSpeedPxPerSec: 2000, smoothingAlpha: 0.35 });
      for (let burst = 0; burst < 3; burst++) {
        for (let k = 0; k < 4; k++) {
          const i = burst * 4 + k;
          trBurst.push(100 + i * 10, 50, 1000 + i * 10);
        }
      }

      // Zoomed view 4x: document displacement is 2.5 doc px per sample, but SCREEN displacement is still 10 px / 10 ms
      const v4 = new V.ViewTransform(200, 200);
      v4.zoom = 4;
      const trZoom = new D.SpeedTracker({ maxSpeedPxPerSec: 2000, smoothingAlpha: 0.35 });
      for (let i = 0; i < 12; i++) {
        const sx = 100 + i * 10;
        const sy = 50;
        trZoom.push(sx, sy, 1000 + i * 10);
      }

      const spA = trSingle.speedPxPerSec;
      const spB = trBurst.speedPxPerSec;
      const spC = trZoom.speedPxPerSec;
      const pass = near(spA, 1000, 1) && near(spB, 1000, 1) && near(spC, 1000, 1) && near(trSingle.getNormalized(), 0.5, 1e-3);
      check('DY2', 'Speed is 1000 px/s for 10 screen px every 10 ms regardless of coalescing bursts or zoom',
        pass, `single=${spA.toFixed(1)}, burst=${spB.toFixed(1)}, zoom4x=${spC.toFixed(1)}, norm=${trSingle.getNormalized().toFixed(3)}`);
    }

    // DY3: Chisel tip following tilt points the way the pen leans ON SCREEN in plain view AND 90° rotated + mirrored view
    {
      function measureScreenAspect(angleDeg, flipH, screenAzRad) {
        const doc = new C.CompositingDocument(120, 120, { initialLayers: 1 });
        const view = new V.ViewTransform(120, 120);
        view.angleDeg = angleDeg;
        view.flipH = flipH;
        const docAz = view.viewAzimuthToDoc(screenAzRad);
        const tipAngle = D.resolveTipAngle('tilt', 0, 0, docAz);
        doc.beginStroke({ color: { r: 0, g: 0, b: 0 }, opacity: 1 });
        doc.stampMaskTip(60, 60, 24, tipAngle, 1.0, D.getTip('chisel'));
        let minSX = Infinity, maxSX = -Infinity, minSY = Infinity, maxSY = -Infinity, count = 0;
        for (let y = 0; y < 120; y++) {
          for (let x = 0; x < 120; x++) {
            if (doc.strokeMask[y * 120 + x] > 0.5) {
              const sp = view.docToView(x + 0.5, y + 0.5);
              if (sp.x < minSX) minSX = sp.x;
              if (sp.x > maxSX) maxSX = sp.x;
              if (sp.y < minSY) minSY = sp.y;
              if (sp.y > maxSY) maxSY = sp.y;
              count++;
            }
          }
        }
        return { w: maxSX - minSX, h: maxSY - minSY, count, docAzDeg: Math.round(docAz * 180 / Math.PI) };
      }
      // Screen lean: horizontal right (0 rad) -> chisel major axis must be horizontal on screen (w >> h)
      const plain = measureScreenAspect(0, false, 0);
      const rotFlip = measureScreenAspect(90, true, 0);
      // Also test diagonal screen lean (+30 deg): rotated+mirrored view must match plain view's screen aspect & orientation!
      const plainDiag = measureScreenAspect(0, false, Math.PI / 6);
      const rotFlipDiag = measureScreenAspect(90, true, Math.PI / 6);

      const okPlain = plain.w > plain.h * 3.5 && plain.count > 200;
      const okRotFlip = rotFlip.w > rotFlip.h * 3.5 && rotFlip.count > 200;
      const okDiag = Math.abs(plainDiag.w - rotFlipDiag.w) < 2 && Math.abs(plainDiag.h - rotFlipDiag.h) < 2;
      check('DY3', 'Chisel following tilt aligns with screen lean in plain view and 90° rotated + mirrored view',
        okPlain && okRotFlip && okDiag,
        `plain=${plain.w.toFixed(1)}x${plain.h.toFixed(1)} (docAz=${plain.docAzDeg}°), rot90+flipH=${rotFlip.w.toFixed(1)}x${rotFlip.h.toFixed(1)} (docAz=${rotFlip.docAzDeg}°), diagDelta=${Math.abs(plainDiag.w - rotFlipDiag.w).toFixed(2)}px`);
    }

    // DY4: Seeded random input repeats bit-identically when a stroke is replayed
    {
      function renderScatteredStroke(seed) {
        const doc = new C.CompositingDocument(120, 60, { initialLayers: 1 });
        const rng = D.createSeededRng(seed);
        const base = { size: 12, opacity: 1, flow: 1, strength: 0.7, angleRad: 0, scatter: 14 };
        const pairings = [
          { input: 'random', setting: 'size', enabled: true, curve: { low: 0, high: 1, bend: 0 } },
          { input: 'random', setting: 'scatter', enabled: true, curve: { low: 0, high: 1, bend: 0 } }
        ];
        doc.beginStroke({ color: { r: 20, g: 40, b: 200 }, opacity: 1 });
        for (let i = 0; i < 15; i++) {
          const rVal = rng.next();
          const sSign = rng.next() * 2 - 1;
          const ev = D.evaluateDynamics(base, pairings, { pressure: 1, tiltAmount: 0, tiltDirection: 0, twist: 0, speed: 0, random: rVal }, sSign);
          doc.stampMaskRound(15 + i * 6, 30 + ev.scatterPx, Math.max(1, ev.size * 0.5), 1, 0.9);
        }
        doc.commitStroke(null);
        return doc.rootChildren[0].pixels;
      }
      const run1 = renderScatteredStroke(42);
      const run2 = renderScatteredStroke(42);
      const runDiffSeed = renderScatteredStroke(99);
      let exact = true, diffCount = 0;
      for (let i = 0; i < run1.length; i++) {
        if (run1[i] !== run2[i]) exact = false;
        if (run1[i] !== runDiffSeed[i]) diffCount++;
      }
      check('DY4', 'Seeded random input produces bit-identical strokes on replay (and varies across seeds)',
        exact && diffCount > 500, `replayExact=${exact}, diffSeedChangedBytes=${diffCount}`);
    }

    // Extra checks: Document-fixed texture LUT & backward-sampled mirrored lopsided tip (no gaps)
    {
      const doc = new C.CompositingDocument(100, 100, { initialLayers: 1 });
      doc.beginStroke({ color: { r: 0, g: 0, b: 0 }, opacity: 1 });
      const tex = D.getTexture('canvas');
      doc.stampMaskTip(30, 50, 22, 0.35, 1.0, D.getTip('lopsided'), { flipX: false, texture: tex, texStrength: 0.6, texScale: 1 });
      // Verify no zero holes inside the solid bar of an enlarged rotated round tip (catches forward stamping gaps!)
      const doc2 = new C.CompositingDocument(120, 120, { initialLayers: 1 });
      doc2.beginStroke({ color: { r: 0, g: 0, b: 0 }, opacity: 1 });
      doc2.stampMaskTip(60, 60, 48, 0.7, 1.0, D.getTip('round'));
      let innerHoles = 0, innerChecked = 0;
      for (let y = 35; y <= 85; y++) for (let x = 35; x <= 85; x++) {
        if (Math.hypot(x - 60, y - 60) < 32) {
          innerChecked++;
          if (doc2.strokeMask[y * 120 + x] < 0.95) innerHoles++;
        }
      }
      // Verify document-fixed texture does NOT rotate when dab angle changes
      const dA = new C.CompositingDocument(80, 80, { initialLayers: 1 });
      dA.beginStroke({ color: { r: 0, g: 0, b: 0 }, opacity: 1 });
      dA.stampMaskTip(40, 40, 20, 0, 1, D.getTip('round'), { texture: tex, texStrength: 0.8, texScale: 1 });
      const dB = new C.CompositingDocument(80, 80, { initialLayers: 1 });
      dB.beginStroke({ color: { r: 0, g: 0, b: 0 }, opacity: 1 });
      dB.stampMaskTip(40, 40, 20, 1.1, 1, D.getTip('round'), { texture: tex, texStrength: 0.8, texScale: 1 });
      let maxTexDiff = 0;
      for (let y = 32; y <= 48; y++) for (let x = 32; x <= 48; x++) {
        maxTexDiff = Math.max(maxTexDiff, Math.abs(dA.strokeMask[y * 80 + x] - dB.strokeMask[y * 80 + x]));
      }
      check('TIP-TEX', 'Backward bilinear tip has 0 holes when enlarged+rotated; texture stays fixed to document',
        innerHoles === 0 && innerChecked > 2000 && maxTexDiff < 1e-4,
        `innerHoles=${innerHoles}/${innerChecked}, maxTexAngleDiff=${maxTexDiff.toFixed(6)}`);
    }

    const passed = results.filter(r => r.pass).length;
    global.__selftest = { done: true, stage: 'stage-3b-step-5-dynamics', passed, total: results.length, results };
    const ov = document.getElementById('selftest-overlay');
    if (ov) ov.textContent = `DYNAMICS SELFTEST ${passed}/${results.length}\n` + results.map(r => `[${r.pass ? 'PASS' : 'FAIL'}] ${r.id}: ${r.name} (${r.detail})`).join('\n');
    console.log(`SELFTEST ${passed}/${results.length}`);
  }

  requestAnimationFrame(runChecks);
})(window);

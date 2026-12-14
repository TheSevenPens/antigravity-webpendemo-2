(function (global) {
  'use strict';

  const C = global.PenKernel.compositing;
  const Sel = global.PenKernel.selection;
  const Tr = global.PenKernel.transform;

  function arraysEqual(a, b) { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }
  function fillPattern(lay, x0, y0, w, h) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = ((y0 + y) * lay.width + (x0 + x)) * 4;
      lay.pixels[o] = (x * 11 + 30) & 255;
      lay.pixels[o + 1] = (y * 13 + 40) & 255;
      lay.pixels[o + 2] = ((x ^ y) * 9 + 60) & 255;
      lay.pixels[o + 3] = 255;
    }
  }
  function fillRect(lay, x0, y0, w, h, r, g, b, a) {
    const af = a / 255, pr = Math.round(r * af), pg = Math.round(g * af), pb = Math.round(b * af);
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const o = (y * lay.width + x) * 4;
      lay.pixels[o] = pr; lay.pixels[o + 1] = pg; lay.pixels[o + 2] = pb; lay.pixels[o + 3] = a;
    }
  }

  function runChecks() {
    const results = [];
    function check(id, name, pass, detail) { results.push({ id, name, pass: Boolean(pass), detail }); }

    // TR1: Whole-pixel move (+13, -7 -> -13, +7) AND four 90-degree quarter turns give back exact original (nearest & bilinear)
    {
      function testExactMethod(method) {
        const d = new C.CompositingDocument(100, 100, { initialLayers: 1 });
        fillPattern(d.rootChildren[0], 30, 30, 21, 21); // odd size too!
        const orig = new Uint8ClampedArray(d.rootChildren[0].pixels);
        const h = new C.CompositingHistory(d);
        const tr = new Tr.TransformSession();

        // Move +13, -7 and apply; then move -13, +7 and apply
        tr.begin(d, h, null); tr.setTransform({ tx: 13, ty: -7, resampling: method }); tr.apply();
        tr.begin(d, h, null); tr.setTransform({ tx: -13, ty: 7, resampling: method }); tr.apply();
        const moveExact = arraysEqual(d.rootChildren[0].pixels, orig);

        // Four separate applied 90° turns about a pixel corner
        for (let k = 0; k < 4; k++) {
          tr.begin(d, h, null);
          tr.setTransform({ pivotX: 40, pivotY: 40, angleDeg: 90, resampling: method });
          tr.apply();
        }
        const turn4Exact = arraysEqual(d.rootChildren[0].pixels, orig);
        return { moveExact, turn4Exact };
      }
      const nr = testExactMethod('nearest');
      const bl = testExactMethod('bilinear');
      check('TR1', 'Whole-pixel move & four applied 90° quarter turns restore bit-exact original with nearest and bilinear',
        nr.moveExact && nr.turn4Exact && bl.moveExact && bl.turn4Exact,
        `nearest(move=${nr.moveExact},turn4=${nr.turn4Exact}), bilinear(move=${bl.moveExact},turn4=${bl.turn4Exact})`);
    }

    // TR2: Floating selection dragged off-canvas and back loses 0 pixels; applied half-off warns ~50%, keeps half, undo restores 100%
    {
      const d = new C.CompositingDocument(100, 100, { initialLayers: 1 });
      fillRect(d.rootChildren[0], 30, 30, 40, 40, 255, 0, 0, 255); // 1600 red px
      const orig = new Uint8ClampedArray(d.rootChildren[0].pixels);
      const h = new C.CompositingHistory(d);
      const tr = new Tr.TransformSession();
      tr.begin(d, h, null);
      // Drag 100% off-canvas to the right, then back to 0 -> must lose NOTHING!
      tr.setTransform({ tx: 120, ty: 0 });
      tr.setTransform({ tx: 0, ty: 0 });
      const backExact = arraysEqual(d.rootChildren[0].pixels, orig);

      // Drag half off the right edge: x=30..70 shifted +50 -> x=80..120 (80..100 inside = 20x40 = 800 px = 50%!)
      tr.setTransform({ tx: 50, ty: 0 });
      const warn = tr.getOutsideCanvasInfo();
      tr.apply();
      let keptPx = 0;
      const px = d.rootChildren[0].pixels;
      for (let i = 3; i < px.length; i += 4) if (px[i] === 255) keptPx++;

      h.undo();
      const undoExact = arraysEqual(d.rootChildren[0].pixels, orig);

      check('TR2', 'Floating off-canvas & back keeps 100%; half-off warns ~50% before Apply, keeps half, undo restores all',
        backExact && warn.willClip && Math.abs(warn.outsidePercent - 50) <= 2 && keptPx === 800 && undoExact,
        `backExact=${backExact}, warnPct=${warn.outsidePercent}% ("${warn.warningText}"), keptPx=${keptPx}/1600, undoExact=${undoExact}`);
    }

    // TR3: Previewing at 50% then back to 100% BEFORE apply is bit-exact; applying at 50% then scaling back up blurs!
    {
      const d = new C.CompositingDocument(100, 100, { initialLayers: 1 });
      fillPattern(d.rootChildren[0], 30, 30, 40, 40);
      const orig = new Uint8ClampedArray(d.rootChildren[0].pixels);
      const h = new C.CompositingHistory(d);
      const tr = new Tr.TransformSession();

      // Scale 50% -> 100% while floating (must sample from origRgba -> bit-exact!)
      tr.begin(d, h, null);
      tr.setTransform({ scaleX: 0.5, scaleY: 0.5, resampling: 'bilinear' });
      tr.setTransform({ scaleX: 1.0, scaleY: 1.0, resampling: 'bilinear' });
      const floatExact = arraysEqual(d.rootChildren[0].pixels, orig);
      tr.cancel();

      // Now APPLY at 50%, then start a second transform and scale 200% -> must differ (quality lost once per apply)
      tr.begin(d, h, null); tr.setTransform({ scaleX: 0.5, scaleY: 0.5, resampling: 'bilinear' }); tr.apply();
      tr.begin(d, h, null); tr.setTransform({ scaleX: 2.0, scaleY: 2.0, resampling: 'bilinear' }); tr.apply();
      const compoundedDiffers = !arraysEqual(d.rootChildren[0].pixels, orig);

      check('TR3', 'Previewing 50%->100% before Apply is bit-exact (samples original); applying at 50% then 200% blurs',
        floatExact && compoundedDiffers, `floatRoundTripExact=${floatExact}, applyThenScaleDiffers=${compoundedDiffers}`);
    }

    // TR4: Red square turned 30° stays pure red at ALL soft edge pixels (0 dark fringe!) with bilinear & bicubic
    {
      function checkRedTurn(method) {
        const d = new C.CompositingDocument(100, 100, { initialLayers: 1 });
        fillRect(d.rootChildren[0], 30, 30, 40, 40, 255, 0, 0, 255);
        const tr = new Tr.TransformSession();
        tr.begin(d, null, null);
        tr.setTransform({ angleDeg: 30, resampling: method });
        tr.apply();
        const px = d.rootChildren[0].pixels;
        let softCount = 0, maxFringeErr = 0, premulViol = 0;
        for (let i = 0; i < px.length; i += 4) {
          const r = px[i], g = px[i + 1], b = px[i + 2], a = px[i + 3];
          if (r > a || g > a || b > a) premulViol++;
          if (a > 10 && a < 245) {
            softCount++;
            const straightR = Math.round((r / a) * 255);
            maxFringeErr = Math.max(maxFringeErr, Math.abs(straightR - 255), g, b);
          }
        }
        return { softCount, maxFringeErr, premulViol };
      }
      const bi = checkRedTurn('bilinear');
      const bc = checkRedTurn('bicubic');
      check('TR4', 'Red square turned 30° keeps pure red at soft edges (0 dark fringe, premul valid) in bilinear & bicubic',
        bi.softCount > 40 && bi.maxFringeErr <= 3 && bi.premulViol === 0 && bc.softCount > 40 && bc.maxFringeErr <= 3 && bc.premulViol === 0,
        `bilinear(soft=${bi.softCount},err=${bi.maxFringeErr},viol=${bi.premulViol}), bicubic(soft=${bc.softCount},err=${bc.maxFringeErr},viol=${bc.premulViol})`);
    }

    // Extra: Cut, Copy & Paste into new layer at exact same coordinates
    {
      const d = new C.CompositingDocument(80, 80, { initialLayers: 1 });
      const h = new C.CompositingHistory(d);
      fillRect(d.rootChildren[0], 20, 20, 20, 20, 40, 180, 90, 255);
      const s = new Sel.SelectionMask(80, 80);
      s.selectRect(20, 20, 20, 20);
      d.selectionMask = s.getDocMaskRef();
      const clip = Tr.cutSelection(d, h, s);
      const cutGone = d.rootChildren[0].pixels[(30 * 80 + 30) * 4 + 3] === 0;
      const pasted = Tr.pasteClipboard(d, h, clip);
      const pastedG = pasted.pixels[(30 * 80 + 30) * 4 + 1];
      check('CCP', 'Cut removes selected pixels; Paste creates new layer above at exact same coordinates',
        cutGone && d.rootChildren.length === 2 && pastedG === 180, `cutGone=${cutGone}, layers=${d.rootChildren.length}, pastedG=${pastedG}`);
    }

    const passed = results.filter(r => r.pass).length;
    global.__selftest = { done: true, stage: 'stage-3c-step-8-transforms', passed, total: results.length, results };
    const ov = document.getElementById('selftest-overlay');
    if (ov) ov.textContent = `TRANSFORMS SELFTEST ${passed}/${results.length}\n` + results.map(r => `[${r.pass ? 'PASS' : 'FAIL'}] ${r.id}: ${r.name} (${r.detail})`).join('\n');
    console.log(`SELFTEST ${passed}/${results.length}`);
  }

  requestAnimationFrame(runChecks);
})(window);

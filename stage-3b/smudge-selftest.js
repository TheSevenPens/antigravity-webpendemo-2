(function (global) {
  'use strict';

  const C = global.PenKernel.compositing;
  const Sm = global.PenKernel.smudge;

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

  function runChecks() {
    const results = [];
    function check(id, name, pass, detail) { results.push({ id, name, pass: Boolean(pass), detail }); }

    // SM1: Strength 0 changes nothing; red smudged into blue produces ONLY colours between red and blue (G === 0)
    {
      const d0 = new C.CompositingDocument(80, 40, { initialLayers: 1 });
      fillRect(d0.rootChildren[0], 0, 0, 40, 40, 255, 0, 0, 255);
      fillRect(d0.rootChildren[0], 40, 0, 40, 40, 0, 0, 255, 255);
      const before = new Uint8ClampedArray(d0.rootChildren[0].pixels);
      const s0 = new Sm.SmudgeSession(d0, new C.CompositingHistory(d0));
      runSmudgeLine(s0, 20, 20, 60, 20, 2, { radius: 8, strength: 0, length: 0.8, hardness: 0.8 });
      const str0Unchanged = arraysEqual(d0.rootChildren[0].pixels, before);

      // Now smudge with strength 0.85 across red->blue boundary
      const h1 = new C.CompositingHistory(d0);
      const s1 = new Sm.SmudgeSession(d0, h1);
      runSmudgeLine(s1, 20, 20, 60, 20, 2, { radius: 8, strength: 0.85, length: 0.8, hardness: 0.8 });
      const px = d0.rootChildren[0].pixels;
      let maxGreen = 0, mixedFound = false, sumErr = 0;
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 1] > maxGreen) maxGreen = px[i + 1];
        if (px[i] > 20 && px[i + 2] > 20) mixedFound = true;
        sumErr = Math.max(sumErr, Math.abs((px[i] + px[i + 2]) - 255));
      }
      // Verify before-first-touch undo restores exact pre-smudge pixels!
      h1.undo();
      const undoExact = arraysEqual(d0.rootChildren[0].pixels, before);
      check('SM1', 'Strength 0 unchanged; red->blue smudge stays strictly between red and blue; undo exact',
        str0Unchanged && mixedFound && maxGreen === 0 && sumErr <= 3 && undoExact,
        `str0=${str0Unchanged}, mixed=${mixedFound}, maxG=${maxGreen}, sumErr=${sumErr}, undoExact=${undoExact}`);
    }

    // SM2: Colour travels in stroke direction, further with length 0.9 than 0.3
    {
      function measureAt(len) {
        const d = new C.CompositingDocument(80, 40, { initialLayers: 1 });
        fillRect(d.rootChildren[0], 0, 0, 30, 40, 255, 0, 0, 255);
        fillRect(d.rootChildren[0], 30, 0, 50, 40, 0, 0, 255, 255);
        const s = new Sm.SmudgeSession(d, new C.CompositingHistory(d));
        runSmudgeLine(s, 15, 20, 60, 20, 4, { radius: 8, strength: 0.65, length: len, hardness: 0.25 });
        const px = d.rootChildren[0].pixels;
        return [px[(20 * 80 + 34) * 4], px[(20 * 80 + 38) * 4], px[(20 * 80 + 42) * 4]];
      }
      const shortR = measureAt(0.3);
      const longR = measureAt(0.9);
      check('SM2', 'Red travels right into blue, further with length 0.9 than 0.3',
        shortR[0] > shortR[2] && longR[1] > shortR[1] + 40 && longR[2] > shortR[2] + 60,
        `len0.3=[${shortR.join(',')}], len0.9=[${longR.join(',')}]`);
    }

    // SM3: Red smudged into transparency thins out staying pure red (no black fringe!)
    {
      const d = new C.CompositingDocument(80, 40, { initialLayers: 1 });
      fillRect(d.rootChildren[0], 0, 0, 30, 40, 255, 0, 0, 255);
      // Right side (x>=30) is completely transparent (0,0,0,0)!
      const s = new Sm.SmudgeSession(d, new C.CompositingHistory(d));
      runSmudgeLine(s, 15, 20, 55, 20, 4, { radius: 8, strength: 0.65, length: 0.8, hardness: 0.25 });
      const px = d.rootChildren[0].pixels;
      let draggedFound = false, maxFringeErr = 0, sampleAlpha = [];
      for (let x = 31; x < 64; x++) {
        const o = (20 * 80 + x) * 4;
        const r = px[o], g = px[o + 1], b = px[o + 2], a = px[o + 3];
        if (x === 34 || x === 42 || x === 50) sampleAlpha.push(a);
        if (a > 10 && a < 245) {
          draggedFound = true;
          const straightR = Math.round((r / a) * 255);
          maxFringeErr = Math.max(maxFringeErr, Math.abs(straightR - 255), g, b);
        }
      }
      check('SM3', 'Red smudged into transparency thins out staying pure red (no dark fringe)',
        draggedFound && sampleAlpha[0] > sampleAlpha[2] && maxFringeErr <= 3,
        `dragged=${draggedFound}, alpha@34/42/50=[${sampleAlpha.join(',')}], maxFringeErr=${maxFringeErr}/255`);
    }

    // SM4: Sample current layer picks nothing from below; sample all layers picks below and paints current layer only!
    {
      const d = new C.CompositingDocument(80, 40, { initialLayers: 2, paperVisible: false });
      fillRect(d.rootChildren[0], 0, 0, 40, 40, 255, 0, 0, 255);
      const botBefore = new Uint8ClampedArray(d.rootChildren[0].pixels);
      d.activeLayerId = d.rootChildren[1].id; // blank upper layer!
      const s = new Sm.SmudgeSession(d, new C.CompositingHistory(d));
      // sampleAll = false -> picks up nothing
      runSmudgeLine(s, 20, 20, 60, 20, 2, { radius: 8, strength: 0.85, length: 0.85, sampleAll: false });
      let maxCurA = 0;
      for (let i = 3; i < d.rootChildren[1].pixels.length; i += 4) if (d.rootChildren[1].pixels[i] > maxCurA) maxCurA = d.rootChildren[1].pixels[i];

      // sampleAll = true -> picks red from bottom and deposits on upper layer ONLY!
      runSmudgeLine(s, 20, 20, 60, 20, 2, { radius: 8, strength: 0.85, length: 0.85, sampleAll: true });
      const topAt45 = d.rootChildren[1].pixels[(20 * 80 + 45) * 4];
      const botIntact = arraysEqual(d.rootChildren[0].pixels, botBefore);
      check('SM4', 'Sample current picks nothing from below; sample all picks below onto current layer only',
        maxCurA === 0 && topAt45 > 80 && botIntact, `curLayerMaxA=${maxCurA}, allLayersTopR@45=${topAt45}, botIntact=${botIntact}`);
    }

    // SM5: Blender mixes brush colour (yellow) in, increasing further along the stroke
    {
      const d = new C.CompositingDocument(80, 40, { initialLayers: 1 });
      fillRect(d.rootChildren[0], 0, 0, 80, 40, 0, 0, 255, 255); // solid blue
      const s = new Sm.SmudgeSession(d, new C.CompositingHistory(d));
      runSmudgeLine(s, 12, 20, 68, 20, 3, {
        radius: 8, strength: 0.7, length: 0.85, colorRate: 0.2,
        color: { r: 1, g: 1, b: 0 } // yellow
      });
      const px = d.rootChildren[0].pixels;
      const gStart = px[(20 * 80 + 16) * 4 + 1];
      const gEnd = px[(20 * 80 + 60) * 4 + 1];
      check('SM5', 'Blender mixes brush colour (yellow) in, more further along the stroke',
        gStart > 20 && gEnd > gStart + 40, `greenAt16=${gStart}, greenAt60=${gEnd}`);
    }

    const passed = results.filter(r => r.pass).length;
    global.__selftest = { done: true, stage: 'stage-3b-step-4-smudge', passed, total: results.length, results };
    const ov = document.getElementById('selftest-overlay');
    if (ov) ov.textContent = `SMUDGE SELFTEST ${passed}/${results.length}\n` + results.map(r => `[${r.pass ? 'PASS' : 'FAIL'}] ${r.id}: ${r.name} (${r.detail})`).join('\n');
    console.log(`SELFTEST ${passed}/${results.length}`);
  }

  requestAnimationFrame(runChecks);
})(window);

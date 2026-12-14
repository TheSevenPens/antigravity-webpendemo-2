(function (global) {
  'use strict';

  const C = global.PenKernel.compositing;
  const Sel = global.PenKernel.selection;
  const B3 = global.PenKernel.brush3B;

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

    // SE1: Rectangle exact area & half-covered edge; Ellipse area & partial AA edges
    {
      const s = new Sel.SelectionMask(80, 80);
      s.selectRect(10.5, 10, 20, 20, { antiAlias: true });
      const rectArea = s.getArea();
      const leftEdge = s.mask.data[20 * 80 + 10]; // half covered -> 128
      const midVal = s.mask.data[20 * 80 + 20];   // full -> 255
      const outVal = s.mask.data[20 * 80 + 5];    // 0

      s.selectEllipse(40, 40, 15, 15, { antiAlias: true, mode: 'replace' });
      const ellArea = s.getArea();
      const expectedEll = Math.PI * 15 * 15;
      let partialCount = 0;
      for (let i = 0; i < s.mask.data.length; i++) if (s.mask.data[i] > 0 && s.mask.data[i] < 255) partialCount++;

      const ok = Math.abs(rectArea - 400) < 0.5 && Math.abs(leftEdge - 128) <= 1 && midVal === 255 && outVal === 0
        && Math.abs(ellArea - expectedEll) < expectedEll * 0.015 && partialCount > 30;
      check('SE1', 'Rect exact area & 0.5 edge pixel; Ellipse area matches pi*r^2 with AA edges',
        ok, `rectArea=${rectArea.toFixed(1)} (edge=${leftEdge}), ellArea=${ellArea.toFixed(1)}/${expectedEll.toFixed(1)} (aaPx=${partialCount})`);
    }

    // SE2: Self-crossing 5-point star AND double-circled square stay solid under non-zero, hollow under even-odd
    {
      const s = new Sel.SelectionMask(100, 100);
      // 5-pointed pentagram star centered at (50, 50), radius 35
      const star = [];
      for (let i = 0; i < 5; i++) {
        const ang = -Math.PI / 2 + ((i * 2) % 5) * (Math.PI * 2 / 5);
        star.push({ x: 50 + Math.cos(ang) * 35, y: 50 + Math.sin(ang) * 35 });
      }
      s.selectLasso(star); // default non-zero!
      const starNzCenter = s.mask.data[50 * 100 + 50];
      s.selectPolygon(star, { fillRule: 'evenodd' });
      const starEoCenter = s.mask.data[50 * 100 + 50];

      // Square circled twice in the same winding direction
      const dblSq = [
        { x: 20, y: 20 }, { x: 80, y: 20 }, { x: 80, y: 80 }, { x: 20, y: 80 },
        { x: 20, y: 20 }, { x: 80, y: 20 }, { x: 80, y: 80 }, { x: 20, y: 80 }
      ];
      s.selectLasso(dblSq);
      const dblNzCenter = s.mask.data[50 * 100 + 50];
      s.selectPolygon(dblSq, { fillRule: 'evenodd' });
      const dblEoCenter = s.mask.data[50 * 100 + 50];

      check('SE2', 'Self-crossing star & double-circled square solid under non-zero, holes under even-odd',
        starNzCenter === 255 && starEoCenter === 0 && dblNzCenter === 255 && dblEoCenter === 0,
        `star(nz=${starNzCenter},eo=${starEoCenter}), dblSquare(nz=${dblNzCenter},eo=${dblEoCenter})`);
    }

    // SE3: Add, subtract, intersect areas; invert; feather keeps area & interior solid; grow/shrink
    {
      const s = new Sel.SelectionMask(80, 80);
      s.selectRect(10, 10, 20, 20);
      s.selectRect(20, 10, 20, 20, { mode: 'add' });
      const addArea = Math.round(s.getArea()); // 600

      s.selectRect(10, 10, 20, 20, { mode: 'replace' });
      s.selectRect(20, 10, 20, 20, { mode: 'subtract' });
      const subArea = Math.round(s.getArea()); // 200

      s.selectRect(10, 10, 20, 20, { mode: 'replace' });
      s.selectRect(20, 10, 20, 20, { mode: 'intersect' });
      const intArea = Math.round(s.getArea()); // 200

      s.invert();
      const invArea = Math.round(s.getArea()); // 6400 - 200 = 6200

      // Feather a 40x40 square by 4 px: total area stays ~1600, center stays 255, soft border appears
      s.selectRect(20, 20, 40, 40, { mode: 'replace' });
      const beforeF = s.getArea();
      s.feather(4);
      const afterF = s.getArea();
      const centerF = s.mask.data[40 * 80 + 40];
      const edgeF = s.mask.data[40 * 80 + 20];

      // Cached marching ants segments check
      s.selectRect(20, 20, 40, 40, { mode: 'replace' });
      const segs = s.getOutlineSegments(); // 4 merged sides = 16 numbers!

      const ok = addArea === 600 && subArea === 200 && intArea === 200 && invArea === 6200
        && Math.abs(afterF - beforeF) < beforeF * 0.02 && centerF === 255 && edgeF > 80 && edgeF < 200
        && segs.length === 16;
      check('SE3', 'Add/subtract/intersect/invert exact; feather keeps area & center; merged marching ants cached',
        ok, `add=${addArea}, sub=${subArea}, int=${intArea}, inv=${invArea}, featherArea=${afterF.toFixed(1)}/${beforeF}, center=${centerF}, edge=${edgeF}, antSegs=${segs.length / 4}`);
    }

    // SE4: Brushes, Smudge, Eraser & Clear respect selection (0 outside, full inside, half on 0.5 edge)
    {
      const d = new C.CompositingDocument(80, 60, { initialLayers: 1, paperVisible: false });
      const h = new C.CompositingHistory(d);
      const s = new Sel.SelectionMask(80, 60);
      s.selectRect(20.5, 10, 20, 40, { antiAlias: true }); // x=20 is exact 50% (128)!
      d.selectionMask = s.getDocMaskRef();

      // 1. Paint solid black across the whole canvas width (x=5..75)
      const eng = new B3.BrushEngine3B(d, h);
      const rCfg = B3.createDefaultBrushConfigs3B().round;
      rCfg.size = 30; rCfg.hardness = 1; rCfg.dynamics = [];
      const pts = [];
      for (let x = 5; x <= 75; x += 5) pts.push({ x, y: 30, screenX: x, screenY: 30, pressure: 1, timeMs: x * 2 });
      eng.playStroke(pts, rCfg, { color: { r: 1, g: 0, b: 0 } }, h);

      const px = d.rootChildren[0].pixels;
      const outA = px[(30 * 80 + 10) * 4 + 3];
      const halfA = px[(30 * 80 + 20) * 4 + 3];
      const inA = px[(30 * 80 + 30) * 4 + 3];

      // 2. Smudge across x=25 -> x=60 (must NOT drag any paint outside selection x>41!)
      const smCfg = B3.createDefaultBrushConfigs3B().smudge;
      smCfg.size = 20; smCfg.strength = 0.9; smCfg.length = 0.9; smCfg.dynamics = [];
      const smPts = [];
      for (let x = 25; x <= 60; x += 3) smPts.push({ x, y: 30, screenX: x, screenY: 30, pressure: 1, timeMs: x * 2 });
      eng.playStroke(smPts, smCfg, {}, h);
      const smudgeOutA = px[(30 * 80 + 50) * 4 + 3];

      // 3. Fill entire layer red, then Clear with selection -> outside stays 255, inside becomes 0, half edge ~128!
      fillRect(d.rootChildren[0], 0, 0, 80, 60, 0, 0, 255, 255);
      h.clearActive();
      const clrOutA = px[(30 * 80 + 10) * 4 + 3];
      const clrHalfA = px[(30 * 80 + 20) * 4 + 3];
      const clrInA = px[(30 * 80 + 30) * 4 + 3];

      const ok = outA === 0 && Math.abs(halfA - 128) <= 2 && inA === 255 && smudgeOutA === 0
        && clrOutA === 255 && Math.abs(clrHalfA - 127) <= 2 && clrInA === 0;
      check('SE4', 'Brush, Smudge, and Clear respect selection: 0 outside, 100% inside, 50% at half-covered edge',
        ok, `paint(out=${outA},half=${halfA},in=${inA}), smudgeOut=${smudgeOutA}, clear(out=${clrOutA},half=${clrHalfA},in=${clrInA})`);
    }

    // SE5: Magic wand contiguous vs non-contiguous, tolerance, and sample current vs all layers
    {
      const d = new C.CompositingDocument(60, 40, { initialLayers: 2, paperVisible: false });
      const lay0 = d.rootChildren[0];
      fillRect(lay0, 5, 10, 6, 6, 255, 0, 0, 255);      // red #1 (36 px)
      fillRect(lay0, 25, 10, 6, 6, 255, 0, 0, 255);     // red #2 (36 px, separate!)
      fillRect(lay0, 45, 10, 6, 6, 255, 100, 100, 255); // pink (36 px)
      d.activeLayerId = lay0.id;

      const s = new Sel.SelectionMask(60, 40);
      const cContig = s.selectMagicWand(d, 7, 12, { tolerance: 20, contiguous: true, sampleAll: false });
      const cGlobal = s.selectMagicWand(d, 7, 12, { tolerance: 20, contiguous: false, sampleAll: false });
      const cWide = s.selectMagicWand(d, 7, 12, { tolerance: 120, contiguous: false, sampleAll: false });

      // Sample all layers from blank top layer
      d.activeLayerId = d.rootChildren[1].id;
      const cAll = s.selectMagicWand(d, 7, 12, { tolerance: 20, contiguous: true, sampleAll: true });

      check('SE5', 'Magic wand selects 36 contiguous, 72 global, 108 wide tolerance, and 36 via sampleAll on empty layer',
        cContig === 36 && cGlobal === 72 && cWide === 108 && cAll === 36,
        `contig=${cContig}, global=${cGlobal}, wideTol=${cWide}, sampleAll=${cAll}`);
    }

    const passed = results.filter(r => r.pass).length;
    global.__selftest = { done: true, stage: 'stage-3c-step-7-selections', passed, total: results.length, results };
    const ov = document.getElementById('selftest-overlay');
    if (ov) ov.textContent = `SELECTIONS SELFTEST ${passed}/${results.length}\n` + results.map(r => `[${r.pass ? 'PASS' : 'FAIL'}] ${r.id}: ${r.name} (${r.detail})`).join('\n');
    console.log(`SELFTEST ${passed}/${results.length}`);
  }

  requestAnimationFrame(runChecks);
})(window);

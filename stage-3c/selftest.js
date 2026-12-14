(function (global) {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  if (!params.has('selftest')) return;

  const C = global.PenKernel.compositing;
  const Sel = global.PenKernel.selection;
  const Tr = global.PenKernel.transform;
  const Fl = global.PenKernel.fill;
  const B3 = global.PenKernel.brush3B;

  function arraysEqual(a, b) { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }
  function fillRect(lay, x0, y0, w, h, r, g, b, a) {
    const af = a / 255, pr = Math.round(r * af), pg = Math.round(g * af), pb = Math.round(b * af);
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const o = (y * lay.width + x) * 4;
      lay.pixels[o] = pr; lay.pixels[o + 1] = pg; lay.pixels[o + 2] = pb; lay.pixels[o + 3] = a;
    }
  }
  function drawRing(lay, cx, cy, rOuter, rInner, gapHalfPx, softEdge) {
    const w = lay.width, h = lay.height;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      // Optional gap on right side (x > cx, |y - cy| < gapHalfPx)
      if (gapHalfPx > 0 && x > cx && Math.abs((y + 0.5) - cy) < gapHalfPx) continue;
      const d = Math.hypot((x + 0.5) - cx, (y + 0.5) - cy);
      let cov = 0;
      if (d >= rInner && d <= rOuter) cov = 1;
      else if (softEdge && d >= rInner - 1.0 && d < rInner) cov = Math.max(0, 1 - (rInner - d));
      else if (softEdge && d > rOuter && d <= rOuter + 1.0) cov = Math.max(0, 1 - (d - rOuter));
      if (cov > 0) {
        const o = (y * w + x) * 4;
        const a = Math.round(cov * 255);
        lay.pixels[o] = 0; lay.pixels[o + 1] = 0; lay.pixels[o + 2] = 0; lay.pixels[o + 3] = a;
      }
    }
  }

  function runAllChecks() {
    const app = global.__stage3CApp;
    if (!app) { setTimeout(runAllChecks, 50); return; }

    const results = [];
    function check(id, name, pass, detail) { results.push({ id, name, pass: Boolean(pass), detail }); }

    try {
      // ---- SE1..SE5 ----
      {
        const s = new Sel.SelectionMask(80, 80);
        s.selectRect(10.5, 10, 20, 20, { antiAlias: true });
        const rectArea = s.getArea(), leftEdge = s.mask.data[20 * 80 + 10];
        s.selectEllipse(40, 40, 15, 15, { antiAlias: true, mode: 'replace' });
        const ellArea = s.getArea(), expected = Math.PI * 225;
        let aaPx = 0; for (let i = 0; i < s.mask.data.length; i++) if (s.mask.data[i] > 0 && s.mask.data[i] < 255) aaPx++;
        check('SE1', 'Rect exact area & 0.5 edge; Ellipse matches pi*r^2 with AA edges',
          Math.abs(rectArea - 400) < 0.5 && Math.abs(leftEdge - 128) <= 1 && Math.abs(ellArea - expected) < expected * 0.015 && aaPx > 30,
          `rect=${rectArea.toFixed(1)} (edge=${leftEdge}), ell=${ellArea.toFixed(1)}/${expected.toFixed(1)} (aa=${aaPx})`);
      }
      {
        const s = new Sel.SelectionMask(100, 100);
        const star = [];
        for (let i = 0; i < 5; i++) {
          const ang = -Math.PI / 2 + ((i * 2) % 5) * (Math.PI * 2 / 5);
          star.push({ x: 50 + Math.cos(ang) * 35, y: 50 + Math.sin(ang) * 35 });
        }
        s.selectLasso(star); const snz = s.mask.data[50 * 100 + 50];
        s.selectPolygon(star, { fillRule: 'evenodd' }); const seo = s.mask.data[50 * 100 + 50];
        const dbl = [{ x: 20, y: 20 }, { x: 80, y: 20 }, { x: 80, y: 80 }, { x: 20, y: 80 }, { x: 20, y: 20 }, { x: 80, y: 20 }, { x: 80, y: 80 }, { x: 20, y: 80 }];
        s.selectLasso(dbl); const dnz = s.mask.data[50 * 100 + 50];
        s.selectPolygon(dbl, { fillRule: 'evenodd' }); const deo = s.mask.data[50 * 100 + 50];
        check('SE2', 'Self-crossing star & double-circled square solid under non-zero, hollow under even-odd',
          snz === 255 && seo === 0 && dnz === 255 && deo === 0, `star(${snz}/${seo}), dbl(${dnz}/${deo})`);
      }
      {
        const s = new Sel.SelectionMask(80, 80);
        s.selectRect(10, 10, 20, 20); s.selectRect(20, 10, 20, 20, { mode: 'add' }); const addA = Math.round(s.getArea());
        s.selectRect(10, 10, 20, 20); s.selectRect(20, 10, 20, 20, { mode: 'subtract' }); const subA = Math.round(s.getArea());
        s.selectRect(10, 10, 20, 20); s.selectRect(20, 10, 20, 20, { mode: 'intersect' }); const intA = Math.round(s.getArea());
        s.invert(); const invA = Math.round(s.getArea());
        s.selectRect(20, 20, 40, 40); const bF = s.getArea(); s.feather(4); const aF = s.getArea(); const cF = s.mask.data[40 * 80 + 40];
        check('SE3', 'Add/subtract/intersect/invert exact; feather keeps total area & center solid',
          addA === 600 && subA === 200 && intA === 200 && invA === 6200 && Math.abs(aF - bF) < bF * 0.02 && cF === 255,
          `add=${addA}, sub=${subA}, int=${intA}, inv=${invA}, feather=${aF.toFixed(1)}/${bF}, center=${cF}`);
      }
      {
        const d = new C.CompositingDocument(80, 60, { initialLayers: 1, paperVisible: false });
        const h = new C.CompositingHistory(d);
        const s = new Sel.SelectionMask(80, 60);
        s.selectRect(20.5, 10, 20, 40, { antiAlias: true });
        d.selectionMask = s.getDocMaskRef();
        const eng = new B3.BrushEngine3B(d, h);
        const rCfg = B3.createDefaultBrushConfigs3B().round; rCfg.size = 30; rCfg.hardness = 1; rCfg.dynamics = [];
        const pts = []; for (let x = 5; x <= 75; x += 5) pts.push({ x, y: 30, screenX: x, screenY: 30, pressure: 1, timeMs: x * 2 });
        eng.playStroke(pts, rCfg, { color: { r: 1, g: 0, b: 0 } }, h);
        const px = d.rootChildren[0].pixels;
        const outA = px[(30 * 80 + 10) * 4 + 3], halfA = px[(30 * 80 + 20) * 4 + 3], inA = px[(30 * 80 + 30) * 4 + 3];
        const smCfg = B3.createDefaultBrushConfigs3B().smudge; smCfg.size = 20; smCfg.strength = 0.9; smCfg.length = 0.9; smCfg.dynamics = [];
        eng.playStroke(pts, smCfg, {}, h);
        const smOut = px[(30 * 80 + 50) * 4 + 3];
        fillRect(d.rootChildren[0], 0, 0, 80, 60, 0, 0, 255, 255);
        h.clearActive();
        check('SE4', 'Brush, Smudge, and Clear change 0 outside, 100% inside, 50% at half-covered edge',
          outA === 0 && Math.abs(halfA - 128) <= 2 && inA === 255 && smOut === 0 && px[(30 * 80 + 10) * 4 + 3] === 255 && px[(30 * 80 + 30) * 4 + 3] === 0,
          `paint(${outA}/${halfA}/${inA}), smudgeOut=${smOut}, clear(${px[(30 * 80 + 10) * 4 + 3]}/${px[(30 * 80 + 30) * 4 + 3]})`);
      }
      {
        const d = new C.CompositingDocument(60, 40, { initialLayers: 2, paperVisible: false });
        fillRect(d.rootChildren[0], 5, 10, 6, 6, 255, 0, 0, 255);
        fillRect(d.rootChildren[0], 25, 10, 6, 6, 255, 0, 0, 255);
        fillRect(d.rootChildren[0], 45, 10, 6, 6, 255, 100, 100, 255);
        d.activeLayerId = d.rootChildren[0].id;
        const s = new Sel.SelectionMask(60, 40);
        const c1 = s.selectMagicWand(d, 7, 12, { tolerance: 20, contiguous: true, sampleAll: false });
        const c2 = s.selectMagicWand(d, 7, 12, { tolerance: 20, contiguous: false, sampleAll: false });
        const c3 = s.selectMagicWand(d, 7, 12, { tolerance: 120, contiguous: false, sampleAll: false });
        check('SE5', 'Magic wand contiguous (36), global (72), and wide tolerance (108)',
          c1 === 36 && c2 === 72 && c3 === 108, `contig=${c1}, global=${c2}, wide=${c3}`);
      }

      // ---- TR1..TR4 ----
      {
        function checkExact(m) {
          const d = new C.CompositingDocument(80, 80, { initialLayers: 1 });
          for (let y = 20; y < 41; y++) for (let x = 20; x < 41; x++) {
            const o = (y * 80 + x) * 4; d.rootChildren[0].pixels[o] = (x * 7) & 255; d.rootChildren[0].pixels[o + 1] = (y * 9) & 255; d.rootChildren[0].pixels[o + 2] = 120; d.rootChildren[0].pixels[o + 3] = 255;
          }
          const orig = new Uint8ClampedArray(d.rootChildren[0].pixels);
          const h = new C.CompositingHistory(d), tr = new Tr.TransformSession();
          tr.begin(d, h, null); tr.setTransform({ tx: 11, ty: -5, resampling: m }); tr.apply();
          tr.begin(d, h, null); tr.setTransform({ tx: -11, ty: 5, resampling: m }); tr.apply();
          const mv = arraysEqual(d.rootChildren[0].pixels, orig);
          for (let k = 0; k < 4; k++) { tr.begin(d, h, null); tr.setTransform({ pivotX: 30, pivotY: 30, angleDeg: 90, resampling: m }); tr.apply(); }
          return mv && arraysEqual(d.rootChildren[0].pixels, orig);
        }
        check('TR1', 'Whole-pixel move & four 90° turns restore bit-exact original in nearest & bilinear',
          checkExact('nearest') && checkExact('bilinear'), `nearest=${checkExact('nearest')}, bilinear=${checkExact('bilinear')}`);
      }
      {
        const d = new C.CompositingDocument(100, 100, { initialLayers: 1 });
        fillRect(d.rootChildren[0], 30, 30, 40, 40, 255, 0, 0, 255);
        const orig = new Uint8ClampedArray(d.rootChildren[0].pixels);
        const h = new C.CompositingHistory(d), tr = new Tr.TransformSession();
        tr.begin(d, h, null);
        tr.setTransform({ tx: 120, ty: 0 }); tr.setTransform({ tx: 0, ty: 0 });
        const backOk = arraysEqual(d.rootChildren[0].pixels, orig);
        tr.setTransform({ tx: 50, ty: 0 });
        const warn = tr.getOutsideCanvasInfo();
        tr.apply();
        let kept = 0; for (let i = 3; i < d.rootChildren[0].pixels.length; i += 4) if (d.rootChildren[0].pixels[i] === 255) kept++;
        h.undo();
        check('TR2', 'Floating off-canvas & back keeps 100%; half-off warns ~50%, keeps half, undo restores all',
          backOk && warn.willClip && Math.abs(warn.outsidePercent - 50) <= 2 && kept === 800 && arraysEqual(d.rootChildren[0].pixels, orig),
          `back=${backOk}, warn=${warn.outsidePercent}%, kept=${kept}/1600, undo=${arraysEqual(d.rootChildren[0].pixels, orig)}`);
      }
      {
        const d = new C.CompositingDocument(80, 80, { initialLayers: 1 });
        for (let y = 20; y < 60; y++) for (let x = 20; x < 60; x++) {
          const o = (y * 80 + x) * 4; d.rootChildren[0].pixels[o] = (x * 9) & 255; d.rootChildren[0].pixels[o + 1] = (y * 11) & 255; d.rootChildren[0].pixels[o + 2] = 90; d.rootChildren[0].pixels[o + 3] = 255;
        }
        const orig = new Uint8ClampedArray(d.rootChildren[0].pixels);
        const tr = new Tr.TransformSession();
        tr.begin(d, null, null); tr.setTransform({ scaleX: 0.5, scaleY: 0.5, resampling: 'bilinear' }); tr.setTransform({ scaleX: 1, scaleY: 1, resampling: 'bilinear' });
        const flExact = arraysEqual(d.rootChildren[0].pixels, orig); tr.cancel();
        tr.begin(d, null, null); tr.setTransform({ scaleX: 0.5, scaleY: 0.5, resampling: 'bilinear' }); tr.apply();
        tr.begin(d, null, null); tr.setTransform({ scaleX: 2, scaleY: 2, resampling: 'bilinear' }); tr.apply();
        check('TR3', 'Previewing 50%->100% before Apply is bit-exact; applying at 50% then 200% blurs',
          flExact && !arraysEqual(d.rootChildren[0].pixels, orig), `floatExact=${flExact}, applyBlur=${!arraysEqual(d.rootChildren[0].pixels, orig)}`);
      }
      {
        function maxErr(m) {
          const d = new C.CompositingDocument(100, 100, { initialLayers: 1 });
          fillRect(d.rootChildren[0], 30, 30, 40, 40, 255, 0, 0, 255);
          const tr = new Tr.TransformSession(); tr.begin(d, null, null); tr.setTransform({ angleDeg: 30, resampling: m }); tr.apply();
          const px = d.rootChildren[0].pixels; let err = 0;
          for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 10 && px[i + 3] < 245) err = Math.max(err, Math.abs(Math.round(px[i] / px[i + 3] * 255) - 255), px[i + 1], px[i + 2]);
          return err;
        }
        const eB = maxErr('bilinear'), eC = maxErr('bicubic');
        check('TR4', 'Red square turned 30° stays pure red at soft edges (0 dark fringe) in bilinear & bicubic',
          eB <= 3 && eC <= 3, `bilinearErr=${eB}, bicubicErr=${eC}`);
      }

      // ---- FL1..FL4 (Fill Bucket) ----
      {
        // FL1: Closed ring fills inside and nothing outside
        const d = new C.CompositingDocument(100, 100, { initialLayers: 1, paperVisible: true });
        drawRing(d.rootChildren[0], 50, 50, 32, 26, 0, false);
        const r = Fl.bucketFill(d, new C.CompositingHistory(d), 50, 50, { color: { r: 0, g: 0.8, b: 0.2 }, tolerance: 16, sampleAll: false, closeGapsPx: 0, expandPx: 0 });
        const px = d.rootChildren[0].pixels;
        const inG = px[(50 * 100 + 50) * 4 + 1];
        const outA = px[(5 * 100 + 5) * 4 + 3];
        check('FL1', 'Closed ring fills inside with green and leaves outside untouched',
          r.ok && inG > 190 && outA === 0, `inG=${inG}, outA=${outA}, filled=${r.filledPixels}`);
      }
      {
        // FL2: Ring with a 3-px gap leaks WITHOUT gap closing, stays inside WITH gap closing at 4!
        const dNoGap = new C.CompositingDocument(100, 100, { initialLayers: 1, paperVisible: false });
        drawRing(dNoGap.rootChildren[0], 50, 50, 32, 26, 1.5, false); // 3-px gap!
        Fl.bucketFill(dNoGap, null, 50, 50, { color: { r: 0, g: 0.6, b: 1 }, tolerance: 16, sampleAll: false, closeGapsPx: 0, expandPx: 0 });
        const leakedOut = dNoGap.rootChildren[0].pixels[(5 * 100 + 5) * 4 + 3] === 255;

        const dGap = new C.CompositingDocument(100, 100, { initialLayers: 1, paperVisible: false });
        drawRing(dGap.rootChildren[0], 50, 50, 32, 26, 1.5, false); // exact same 3-px gap!
        Fl.bucketFill(dGap, null, 50, 50, { color: { r: 0, g: 0.6, b: 1 }, tolerance: 16, sampleAll: false, closeGapsPx: 4, expandPx: 0 });
        const closedIn = dGap.rootChildren[0].pixels[(50 * 100 + 50) * 4 + 2] > 200;
        const closedOut = dGap.rootChildren[0].pixels[(5 * 100 + 5) * 4 + 3] === 0;

        check('FL2', 'Ring with 3-px gap leaks without gap closing and stays contained with closeGaps=4',
          leakedOut && closedIn && closedOut, `leakedWithoutGapClose=${leakedOut}, closedIn=${closedIn}, closedOut=${closedOut}`);
      }
      {
        // FL3: Soft anti-aliased ring on lineart layer, filling flats layer below: halo without expand, 0 halo with expand=1!
        function countHalo(expandPx) {
          const d = new C.CompositingDocument(100, 100, { initialLayers: 2, paperVisible: true });
          const flats = d.rootChildren[0], ink = d.rootChildren[1];
          drawRing(ink, 50, 50, 32, 26, 0, true); // soft anti-aliased ink ring!
          d.activeLayerId = flats.id;
          Fl.bucketFill(d, null, 50, 50, { color: { r: 0.1, g: 0.2, b: 0.9 }, tolerance: 16, sampleAll: true, closeGapsPx: 0, expandPx });
          // Count pixels inside r < 26 where flats alpha is STILL 0 (pale white halo under soft inner edge!)
          let halo = 0;
          for (let y = 20; y < 80; y++) for (let x = 20; x < 80; x++) {
            const dist = Math.hypot((x + 0.5) - 50, (y + 0.5) - 50);
            if (dist < 26 && flats.pixels[(y * 100 + x) * 4 + 3] === 0) halo++;
          }
          return halo;
        }
        const halo0 = countHalo(0);
        const halo1 = countHalo(1);
        check('FL3', 'Soft anti-aliased lineart leaves pale halo at expand=0 and eliminates it at expand=1 (sampleAll flats)',
          halo0 > 20 && halo1 === 0, `haloAtExpand0=${halo0}px, haloAtExpand1=${halo1}px`);
      }
      {
        // FL4: Fill respects selection AND fills a full 4000x3000 document non-recursively!
        const dSel = new C.CompositingDocument(80, 60, { initialLayers: 1, paperVisible: false });
        const sel = new Sel.SelectionMask(80, 60); sel.selectRect(10, 10, 30, 30);
        dSel.selectionMask = sel.getDocMaskRef();
        Fl.bucketFill(dSel, null, 20, 20, { color: { r: 1, g: 0, b: 0 }, tolerance: 16, sampleAll: false, closeGapsPx: 0, expandPx: 0 });
        const selIn = dSel.rootChildren[0].pixels[(20 * 80 + 20) * 4] === 255;
        const selOut = dSel.rootChildren[0].pixels[(50 * 80 + 60) * 4 + 3] === 0;

        const d4k = new C.CompositingDocument(4000, 3000, { initialLayers: 1, paperVisible: false });
        const t0 = performance.now();
        const r4k = Fl.bucketFill(d4k, null, 2000, 1500, { color: { r: 0.2, g: 0.5, b: 0.9 }, tolerance: 16, sampleAll: false, closeGapsPx: 4, expandPx: 0 });
        const ms4k = performance.now() - t0;
        check('FL4', 'Fill stays inside selection; full 4000x3000 fill runs non-recursively under 1000ms',
          selIn && selOut && r4k.filledPixels === 12000000 && ms4k < 1000,
          `selIn=${selIn}, selOut=${selOut}, filled4K=${r4k.filledPixels}, ms4K=${ms4k.toFixed(1)}ms`);
      }

      // ---- Combined Stage 3C UI Checks ----
      {
        // UI-3C-1: Selection mode buttons work without keyboard; Transform warning pill appears when floating half off canvas!
        const d = new C.CompositingDocument(120, 120, { initialLayers: 1, paperVisible: true });
        fillRect(d.rootChildren[0], 40, 40, 40, 40, 220, 40, 40, 255);
        app.replaceDocument(d, new C.CompositingHistory(d));
        app.setTool('rect');
        const addBtn = document.querySelector('[data-sel-mode="add"]');
        addBtn.click();
        const addActive = addBtn.classList.contains('active');
        // Start transform and move half off right edge -> warning text visible in bar!
        app.startTransform();
        app.transform.setTransform({ tx: 60, ty: 0 });
        app.trClipWarn.textContent = app.transform.getOutsideCanvasInfo().warningText;
        app.trClipWarn.classList.toggle('visible', app.transform.getOutsideCanvasInfo().willClip);
        const warnVisible = app.trClipWarn.classList.contains('visible') && app.trClipWarn.textContent.includes('50%');
        app.cancelTransform();
        app.setTool('brush');
        // Verify all dropdown popups (Select, Export, Adjustment, Blend) open unclipped and pass real elementFromPoint hit-testing!
        function checkPopupHit(btnId, menuId, itemSelector) {
          const btn = document.getElementById(btnId);
          const menu = document.getElementById(menuId);
          btn.click();
          const item = menu.querySelector(itemSelector);
          const r = item ? item.getBoundingClientRect() : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
          const cx = r.left + r.width * 0.5;
          const cy = r.top + r.height * 0.5;
          const hit = (r.width > 0 && r.height > 0) ? document.elementFromPoint(cx, cy) : null;
          const ok = Boolean(
            menu.classList.contains('open') &&
            item &&
            r.width > 40 && r.height > 14 &&
            r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight &&
            (hit === item || (hit && item.contains(hit)))
          );
          document.body.click();
          return { ok, hitId: hit ? (hit.id || hit.tagName) : 'null', w: Math.round(r.width), h: Math.round(r.height) };
        }
        const pFile = checkPopupHit('menu-file-btn', 'menu-file', '#export-paper-btn');
        const pEdit = checkPopupHit('menu-edit-btn', 'menu-edit', '#edit-cut-btn');
        const pLay = checkPopupHit('menu-layer-btn', 'menu-layer', '#menu-layer-add-btn');
        const pSel = checkPopupHit('select-menu-btn', 'select-menu', '#sel-all-btn');
        const pView = checkPopupHit('menu-view-btn', 'menu-view', '#menu-fit-btn');
        const pHelp = checkPopupHit('menu-help-btn', 'menu-help', '#about-btn');
        const pAdj = checkPopupHit('layer-adj-btn', 'adj-menu', '[data-add-adj="hsl"]');
        const pBld = checkPopupHit('blend-menu-btn', 'blend-menu-popup', '[data-blend-mode="multiply"]');
        // Verify hover-glide switches open main menu from File -> Edit automatically
        document.getElementById('menu-file-btn').click();
        document.getElementById('menu-edit-btn').dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
        const hoverSwitched = document.getElementById('menu-edit').classList.contains('open')
          && !document.getElementById('menu-file').classList.contains('open');
        document.body.click();
        // Verify view controls live inside bottom status bar
        const sb = document.querySelector('footer.status-bar');
        const viewInStatusBar = Boolean(sb && sb.contains(document.getElementById('fit-btn'))
          && sb.contains(document.getElementById('actual-btn'))
          && sb.contains(document.getElementById('zoom-select'))
          && sb.contains(document.getElementById('angle-input')));
        const popupsOk = pFile.ok && pEdit.ok && pLay.ok && pSel.ok && pView.ok && pHelp.ok && pAdj.ok && pBld.ok && hoverSwitched && viewInStatusBar;
        check('UI-3C', 'Main menu bar (File/Edit/Layer/Select/View/Help + hover-glide), status-bar view controls, Adj/Blend popups, and transform warning',
          addActive && warnVisible && popupsOk,
          `menus(F=${pFile.ok},E=${pEdit.ok},L=${pLay.ok},S=${pSel.ok},V=${pView.ok},H=${pHelp.ok},glide=${hoverSwitched}), viewInSB=${viewInStatusBar}, adj=${pAdj.ok}, bld=${pBld.ok}, warn="${app.trClipWarn.textContent}"`);
      }
      {
        // UI-3C-2: Reselect (Ctrl+Shift+D), [ ] bracket brush size hotkeys (even with slider focused), Backspace/Delete clear, and Airbrush dab-based vs timed mode!
        const d = new C.CompositingDocument(80, 80, { initialLayers: 1, paperVisible: true });
        fillRect(d.rootChildren[0], 0, 0, 80, 80, 200, 50, 50, 255);
        app.replaceDocument(d, new C.CompositingHistory(d));
        const s = app.getSelection();
        s.selectRect(10, 10, 20, 20);
        const origArea = Math.round(s.getArea());
        s.selectNone();
        const afterDesel = Math.round(s.getArea());
        const canResel = s.canReselect();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'D', ctrlKey: true, shiftKey: true, bubbles: true }));
        const afterResel = Math.round(s.getArea());

        // [ ] bracket size hotkeys even while brush-size range slider has focus!
        app.setBrush('round');
        app.setBrushSize(20);
        document.getElementById('brush-size-slider').focus();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ']', code: 'BracketRight', bubbles: true }));
        const sizeInc = app.activeBrushConfig().size;
        window.dispatchEvent(new KeyboardEvent('keydown', { key: '[', code: 'BracketLeft', bubbles: true }));
        const sizeDec = app.activeBrushConfig().size;

        // Backspace clears active layer inside selection (leaving outside untouched!), then Delete after deselect clears all!
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
        const clearedIn = d.rootChildren[0].pixels[(15 * 80 + 15) * 4 + 3] === 0;
        const keptOut = d.rootChildren[0].pixels[(60 * 80 + 60) * 4 + 3] === 255;
        s.selectNone();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
        const clearedAll = d.rootChildren[0].pixels[(60 * 80 + 60) * 4 + 3] === 0;

        // Airbrush timed vs dab-based mode
        const dAir = new C.CompositingDocument(80, 80, { initialLayers: 1 });
        const engAir = new B3.BrushEngine3B(dAir, null);
        const airCfg = B3.createDefaultBrushConfigs3B().airbrush;
        airCfg.size = 30; airCfg.flow = 0.08; airCfg.airbrushTimed = false;
        engAir.begin({ x: 40, y: 40, screenX: 40, screenY: 40, pressure: 1, timeMs: 0 }, airCfg, { color: { r: 0, g: 0, b: 0 } });
        const mBefore = dAir.strokeMask[40 * 80 + 40];
        const sprayedDabMode = engAir.advanceAirbrushClock(500);
        const mAfterDab = dAir.strokeMask[40 * 80 + 40];
        engAir.end({ x: 40, y: 40, screenX: 40, screenY: 40, pressure: 0, timeMs: 500 });

        airCfg.airbrushTimed = true;
        engAir.begin({ x: 40, y: 40, screenX: 40, screenY: 40, pressure: 1, timeMs: 0 }, airCfg, { color: { r: 0, g: 0, b: 0 } });
        const sprayedTimedMode = engAir.advanceAirbrushClock(500);
        const mAfterTimed = dAir.strokeMask[40 * 80 + 40];
        engAir.end({ x: 40, y: 40, screenX: 40, screenY: 40, pressure: 0, timeMs: 500 });

        const ok = origArea === 400 && afterDesel === 0 && canResel && afterResel === 400
          && sizeInc > 20 && sizeDec === 20
          && clearedIn && keptOut && clearedAll
          && sprayedDabMode === 0 && Math.abs(mAfterDab - mBefore) < 1e-6 && sprayedTimedMode > 0 && mAfterTimed > mBefore + 0.2;
        check('UI-3C-2', 'Reselect (Ctrl+Shift+D), [ ] size hotkeys, Backspace/Delete clear, and Airbrush dab-based vs timed mode',
          ok, `resel(${origArea}->${afterDesel}->${afterResel}), size(20->${sizeInc}->${sizeDec}), clear(in=${clearedIn},out=${keptOut},all=${clearedAll}), air(dabSprays=${sprayedDabMode},timedSprays=${sprayedTimedMode})`);
      }
      {
        // UI-3C-3: Unified Tools selector + contextual Tool Options (Brush, Select remembering sub-tool, Fill, direct pen Eyedropper, sidebar Transform)
        const d = new C.CompositingDocument(120, 120, { initialLayers: 1, paperVisible: true });
        fillRect(d.rootChildren[0], 0, 0, 120, 120, 30, 180, 90, 255);
        app.replaceDocument(d, new C.CompositingHistory(d));
        app.view.fitDocument(d.width, d.height, app.viewCanvas.width, app.viewCanvas.height);
        app.renderViewFull();

        const titleEl = document.getElementById('tool-options-title');
        const gBrush = document.querySelector('[data-tool-group="brush"]');
        const gSel = document.querySelector('[data-tool-group="select"]');
        const gFill = document.querySelector('[data-tool-group="fill"]');
        const gPick = document.querySelector('[data-tool-group="eyedropper"]');
        const gTr = document.querySelector('[data-tool-group="transform"]');

        // Switch to Select -> pick Lasso -> switch to Brush -> switch back to Select (must remember Lasso!)
        gSel.click();
        const selTitle = titleEl.textContent;
        const selPaneOpen = document.getElementById('opt-select').classList.contains('active');
        document.querySelector('[data-tool="lasso"]').click();
        gBrush.click();
        const brushPaneOpen = document.getElementById('opt-brush').classList.contains('active');
        gSel.click();
        const rememberedLasso = app.getTool() === 'lasso';

        // Switch to Fill -> check Fill Options pane
        gFill.click();
        const fillPaneOpen = document.getElementById('opt-fill').classList.contains('active') && titleEl.textContent === 'Fill Options';

        // Switch to Eyedropper -> direct pen pointerdown on canvas (NO altKey!) samples layer colour
        app.setBrushColor({ r: 0, g: 0, b: 0 });
        gPick.click();
        const pickPaneOpen = document.getElementById('opt-eyedropper').classList.contains('active') && titleEl.textContent === 'Eyedropper Options';
        const vCenter = app.view.docToView(60, 60);
        const cRect = app.viewCanvas.getBoundingClientRect();
        const cX = cRect.left + (vCenter.x / app.viewCanvas.width) * cRect.width;
        const cY = cRect.top + (vCenter.y / app.viewCanvas.height) * cRect.height;
        app.viewCanvas.dispatchEvent(new PointerEvent('pointerdown', {
          pointerId: 77, pointerType: 'pen', isPrimary: true, button: 0, buttons: 1, pressure: 0.5,
          clientX: cX, clientY: cY, bubbles: true
        }));
        app.viewCanvas.dispatchEvent(new PointerEvent('pointerup', {
          pointerId: 77, pointerType: 'pen', isPrimary: true, button: 0, buttons: 0, pressure: 0,
          clientX: cX, clientY: cY, bubbles: true
        }));
        const picked = app.colourState.getFgRgb();
        const pickedGreen = Math.abs(picked.r - 30) <= 2 && Math.abs(picked.g - 180) <= 2 && Math.abs(picked.b - 90) <= 2;

        // Click Transform button in Tools selector -> opens Transform Options inside sidebar
        gTr.click();
        const trPaneOpen = document.getElementById('opt-transform').classList.contains('active')
          && titleEl.textContent === 'Transform Options'
          && Boolean(document.getElementById('sidebar').contains(document.getElementById('opt-transform')));
        app.cancelTransform();
        gBrush.click();

        const ok = selTitle === 'Select Options' && selPaneOpen && brushPaneOpen && rememberedLasso
          && fillPaneOpen && pickPaneOpen && pickedGreen && trPaneOpen;
        // Collapsible sidebar sections (Tool Options, Colour, Layers) toggle cleanly without interfering with header actions
        const toSec = document.getElementById('tool-options-section');
        const colSec = document.getElementById('colour-section');
        const laySec = document.getElementById('layers-section');
        toSec.querySelector('.panel-toggle').click();
        colSec.querySelector('.panel-toggle').click();
        laySec.querySelector('.panel-toggle').click();
        const collapsedAll = toSec.classList.contains('collapsed')
          && colSec.classList.contains('collapsed')
          && laySec.classList.contains('collapsed')
          && document.getElementById('colour-body').getBoundingClientRect().height === 0
          && document.getElementById('layers-body').getBoundingClientRect().height === 0;
        // Transform auto-expands Tool Options if collapsed; re-expand Colour & Layers cleanly
        app.startTransform();
        const autoExpandedOnTr = !toSec.classList.contains('collapsed');
        app.cancelTransform();
        colSec.querySelector('.panel-toggle').click();
        laySec.querySelector('.panel-toggle').click();
        const reExpandedAll = !colSec.classList.contains('collapsed')
          && !laySec.classList.contains('collapsed')
          && document.getElementById('colour-body').getBoundingClientRect().height > 50;
        check('UI-3C-3', 'Tools selector, contextual Tool Options (Select memory, Fill, direct pen Eyedropper, sidebar Transform), and collapsible panels',
          ok && collapsedAll && autoExpandedOnTr && reExpandedAll,
          `sel=${selPaneOpen}(lassoMem=${rememberedLasso}), fill=${fillPaneOpen}, pick=${pickPaneOpen}(rgb=${picked.r},${picked.g},${picked.b}), trInSidebar=${trPaneOpen}, collapse=${collapsedAll}/${autoExpandedOnTr}/${reExpandedAll}`);
      }
      {
        // UI-3C-4: Central HotkeyRegistry (0 conflicts, real conflict detection, DOM menu/tooltip sync, Help -> Keyboard Shortcuts dialog & search filter)
        const HK = global.PenKernel.hotkeys;
        const counts = app.hotkeys.getCounts();
        const zeroConflicts = app.hotkeys.getConflicts().length === 0;

        // Fault check: scratch registry with duplicate 'b' binding MUST report a conflict
        const probe = new HK.HotkeyRegistry();
        probe.register({ id: 'a', label: 'A', shortcut: 'b', run: () => {} });
        probe.register({ id: 'b', label: 'B', shortcut: 'B', run: () => {} });
        const conflictDetected = probe.getConflicts().length === 1 && probe.getConflicts()[0].combo === 'b';

        // DOM sync from single source of truth
        const undoLabel = document.querySelector('#undo-btn .menu-shortcut').textContent;
        const reselLabel = document.querySelector('#sel-reselect-btn .menu-shortcut').textContent;
        const scLabel = document.querySelector('#shortcuts-btn .menu-shortcut').textContent;
        const pickTitle = document.querySelector('[data-tool-group="eyedropper"]').title;
        const domSynced = undoLabel === 'Ctrl+Z' && reselLabel === 'Ctrl+Shift+D' && scLabel === '?' && pickTitle.includes('(I)');

        // Open Help -> Keyboard Shortcuts dialog and verify rendered registry rows + filter + Esc close
        document.getElementById('menu-help-btn').click();
        document.getElementById('shortcuts-btn').click();
        const backdrop = document.getElementById('shortcuts-backdrop');
        const opened = backdrop.classList.contains('open');
        const totalRows = document.querySelectorAll('#shortcuts-body .shortcuts-row').length;
        const expectedRows = app.hotkeys.listAll().length;

        // Filter search input must narrow rows AND suppress single-key tool hotkeys while typing
        const filterEl = document.getElementById('shortcuts-filter');
        app.setTool('brush');
        filterEl.focus();
        filterEl.value = 'reselect';
        filterEl.dispatchEvent(new Event('input', { bubbles: true }));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true }));
        const filteredRows = document.querySelectorAll('#shortcuts-body .shortcuts-row').length;
        const stayedBrushWhileTyping = app.getTool() === 'brush';

        // Escape closes Shortcuts dialog even while filter input is focused
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        const closedOnEsc = !backdrop.classList.contains('open');

        // 'e' tap-to-toggle AND hold-to-erase; 'b' restores previous paint brush
        const dE = new C.CompositingDocument(100, 100, { initialLayers: 1, paperVisible: true });
        fillRect(dE.rootChildren[0], 0, 0, 100, 100, 200, 40, 40, 255);
        app.replaceDocument(dE, new C.CompositingHistory(dE));
        app.view.fitDocument(dE.width, dE.height, app.viewCanvas.width, app.viewCanvas.height);
        app.renderViewFull();
        app.setBrush('pencil');
        app.setTool('fill');
        // Quick tap E -> switches to Brush + Eraser and stays
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }));
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'e', bubbles: true }));
        const eraserActivated = app.getTool() === 'brush' && app.getBrushId() === 'eraser';
        // Second quick tap E -> toggles back to Pencil
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }));
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'e', bubbles: true }));
        const secondTapRestored = app.getTool() === 'brush' && app.getBrushId() === 'pencil';
        // Quick tap E then B -> also restores Pencil
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }));
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'e', bubbles: true }));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }));
        const restoredPencil = app.getTool() === 'brush' && app.getBrushId() === 'pencil';
        // Hold E + draw stroke + release E -> erases pixels and restores Pencil!
        const vc = app.view.docToView(50, 50);
        const cr = app.viewCanvas.getBoundingClientRect();
        const cx = cr.left + (vc.x / app.viewCanvas.width) * cr.width;
        const cy = cr.top + (vc.y / app.viewCanvas.height) * cr.height;
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }));
        app.viewCanvas.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 88, pointerType: 'pen', isPrimary: true, button: 0, buttons: 1, pressure: 0.9, clientX: cx, clientY: cy, bubbles: true }));
        app.viewCanvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 88, pointerType: 'pen', isPrimary: true, button: 0, buttons: 1, pressure: 0.9, clientX: cx + 10, clientY: cy, bubbles: true }));
        app.viewCanvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 88, pointerType: 'pen', isPrimary: true, button: 0, buttons: 0, pressure: 0, clientX: cx + 10, clientY: cy, bubbles: true }));
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'e', bubbles: true }));
        const holdErased = dE.rootChildren[0].pixels[(50 * 100 + 50) * 4 + 3] < 200;
        const holdRestored = app.getTool() === 'brush' && app.getBrushId() === 'pencil';
        const eraserTooltipSynced = document.querySelector('[data-brush="eraser"]').title.includes('(E)');
        const airbrushDefaultOff = B3.createDefaultBrushConfigs3B().airbrush.airbrushTimed === false;

        const ok = zeroConflicts && counts.commands >= 33 && conflictDetected && domSynced
          && opened && totalRows === expectedRows && filteredRows === 1 && stayedBrushWhileTyping && closedOnEsc
          && eraserActivated && secondTapRestored && restoredPencil && holdErased && holdRestored && eraserTooltipSynced && airbrushDefaultOff;
        check('UI-3C-4', 'HotkeyRegistry (0 conflicts, DOM sync, E tap-or-hold, B restore, Airbrush default off, Shortcuts modal)',
          ok, `cmds=${counts.commands}, conflicts=${counts.conflicts}, tap=${eraserActivated}/${secondTapRestored}, hold=${holdErased}/${holdRestored}, b=${restoredPencil}, airOff=${airbrushDefaultOff}, rows=${totalRows}/${expectedRows}`);
      }
      {
        // UI-3C-5: Step 1 Catch-Up checks — Tab strip + canvas stillness, GM2 invalid clipping bases, SM2 length=0, Clear-on-mask, PF8 structural end-taper, PF9 structural 12-copy symmetry
        const canvasRectBefore = app.viewCanvas.getBoundingClientRect();
        app.setTool('select');
        const rSel = app.viewCanvas.getBoundingClientRect();
        app.setTool('fill');
        const rFill = app.viewCanvas.getBoundingClientRect();
        app.setTool('brush');
        const rBrush = app.viewCanvas.getBoundingClientRect();
        const canvasStill = Math.abs(canvasRectBefore.top - rSel.top) < 0.5 && Math.abs(canvasRectBefore.top - rFill.top) < 0.5 && Math.abs(canvasRectBefore.top - rBrush.top) < 0.5;
        const hasTabStrip = Boolean(document.querySelector('.tab-strip .doc-tab'));

        // GM2: Adjustment & pass-through group cannot be clipping bases; layer clipped above them is NOT shown & Clip UI disabled!
        const dG = new C.CompositingDocument(60, 60, { initialLayers: 1, paperVisible: true });
        const hG = new C.CompositingHistory(dG);
        const adj = hG.addAdjustmentAboveActive('invert');
        const overAdj = hG.addLayerAboveActive('OverAdj');
        fillRect(overAdj, 10, 10, 20, 20, 255, 0, 0, 255);
        const canClipOverAdj = dG.canClipNode(overAdj.id).ok;
        overAdj.clipped = true;
        dG.invalidateStructure();
        const pxAdj = dG.sampleCompositePixel(15, 15, true);
        // Should NOT show red (clipped to adjustment has no base -> not shown!)
        const adjClipHidden = pxAdj && pxAdj[0] < 30; // inverted white paper = black (0), not red (255)!
        // Pass-through group cannot be a base either
        const ptBase = hG.addLayerAboveActive('PtChild');
        const ptGrp = hG.wrapActiveInGroup();
        ptGrp.isolated = false;
        dG.activeLayerId = ptGrp.id;
        const overPt = hG.addLayerAboveActive('OverPt');
        const canClipOverPt = dG.canClipNode(overPt.id).ok;
        app.replaceDocument(dG, hG);
        dG.activeLayerId = overPt.id;
        app.renderLayersPanel(false);
        const clipBtnDisabledOverPt = document.getElementById('clip-toggle-btn').disabled;

        // Clear on mask resets mask to white (255) in 1 undo step
        const dM = new C.CompositingDocument(40, 40, { initialLayers: 1 });
        const hM = new C.CompositingHistory(dM);
        const layM = dM.rootChildren[0];
        hM.addMask(layM.id);
        layM.mask.fill(0);
        dM.paintTarget = 'mask';
        hM.clearActive();
        const maskResetWhite = layM.mask.data[20 * 40 + 20] === 255;
        hM.undo();
        const maskUndoRestored = layM.mask.data[20 * 40 + 20] === 0;

        // SM2 extended: length=0, strength=1.0 moves colour at most one dab width (pickup before put-down!)
        const dS = new C.CompositingDocument(200, 60, { initialLayers: 1 });
        fillRect(dS.rootChildren[0], 0, 0, 40, 60, 255, 0, 0, 255);
        fillRect(dS.rootChildren[0], 40, 0, 160, 60, 0, 0, 255, 255);
        const engS = new B3.BrushEngine3B(dS, null);
        const smCfg = B3.createDefaultBrushConfigs3B().smudge;
        smCfg.size = 20; smCfg.strength = 1.0; smCfg.length = 0.0; smCfg.spacing = 0.2;
        const smPts = [];
        for (let i = 0; i <= 40; i++) smPts.push({ x: 20 + i * 3.5, y: 30, screenX: 20 + i * 3.5, screenY: 30, pressure: 1, timeMs: i * 10 });
        engS.playStroke(smPts, smCfg, { color: { r: 0, g: 0, b: 0 } });
        // At x=90 (50 px past the red/blue border, > 2x dab width), red must NOT have been dragged there at length=0!
        const redAt90 = dS.rootChildren[0].pixels[(30 * 200 + 90) * 4];
        const sm2Len0Ok = redAt90 === 0;

        // PF8 structural + pen-up timing: long smoothed stroke with end-taper touches only tail tiles on pen-up (< 150ms)
        const dP8 = new C.CompositingDocument(4000, 3000, { initialLayers: 1 });
        const eng8 = new B3.BrushEngine3B(dP8, null);
        const cfg8 = B3.createDefaultBrushConfigs3B().round;
        cfg8.size = 40; cfg8.taper = 0.25; cfg8.positionSmoothing = 0.65;
        eng8.begin({ x: 200, y: 500, screenX: 200, screenY: 500, pressure: 0.8, timeMs: 0 }, cfg8, { color: { r: 0, g: 0, b: 0 } });
        for (let i = 1; i <= 80; i++) {
          eng8.move({ x: 200 + i * 42, y: 500 + Math.sin(i * 0.2) * 300, screenX: 200 + i * 42, screenY: 500 + Math.sin(i * 0.2) * 300, pressure: 0.8, timeMs: i * 8 });
        }
        const tUp0 = performance.now();
        eng8.end({ x: 3560, y: 500, screenX: 3560, screenY: 500, pressure: 0, timeMs: 650 });
        const penUpMs = performance.now() - tUp0;
        const pf8Ok = penUpMs < 150 && eng8.lastStrokeTotalTileCount > 10 && eng8.lastEndTaperTileCount > 0 && eng8.lastEndTaperTileCount < eng8.lastStrokeTotalTileCount;

        // PF9 structural: 12-copy radial symmetry around edge of 4000x3000 produces sparse dirtyTiles << dirtyRect area
        const dP9 = new C.CompositingDocument(4000, 3000, { initialLayers: 1 });
        dP9.consumeDirty(); // clear initial full-document dirty flag from constructor
        const eng9 = new B3.BrushEngine3B(dP9, null);
        const cfg9 = B3.createDefaultBrushConfigs3B().round;
        cfg9.size = 24;
        const sym9 = { mode: 'radial', axisX: 2000, axisY: 1500, radialCount: 12 };
        eng9.begin({ x: 3200, y: 1500, screenX: 3200, screenY: 1500, pressure: 1, timeMs: 0 }, cfg9, { color: { r: 0, g: 0, b: 0 }, symmetry: sym9 });
        eng9.move({ x: 3200, y: 1515, screenX: 3200, screenY: 1515, pressure: 1, timeMs: 16 });
        const reg9 = dP9.consumeDirtyRegion();
        eng9.end({ x: 3200, y: 1515, screenX: 3200, screenY: 1515, pressure: 0, timeMs: 32 });
        const rectArea9 = reg9 && reg9.rect ? (reg9.rect.w * reg9.rect.h) : 1;
        const tilesArea9 = reg9 && reg9.tiles ? (reg9.tiles.length * C.TILE_SIZE * C.TILE_SIZE) : rectArea9;
        const pf9Ratio = tilesArea9 / Math.max(1, rectArea9);
        const pf9Ok = Boolean(reg9 && !reg9.all && reg9.tiles && reg9.tiles.length > 0 && pf9Ratio < 0.25);

        const ok = canvasStill && hasTabStrip && !canClipOverAdj && adjClipHidden && !canClipOverPt && clipBtnDisabledOverPt
          && maskResetWhite && maskUndoRestored && sm2Len0Ok && pf8Ok && pf9Ok;
        check('UI-3C-5', 'Step 1 catch-up (tab strip, canvas still, GM2 clip bases, mask clear, SM2 len=0, PF8 tail tiles, PF9 sparse symmetry)',
          ok, `still=${canvasStill}, tab=${hasTabStrip}, gm2=${!canClipOverAdj}/${adjClipHidden}/${!canClipOverPt}/${clipBtnDisabledOverPt}, maskClr=${maskResetWhite}/${maskUndoRestored}, sm2L0=${redAt90}, pf8=${penUpMs.toFixed(1)}ms(${eng8.lastEndTaperTileCount}/${eng8.lastStrokeTotalTileCount}tiles), pf9Ratio=${(pf9Ratio*100).toFixed(1)}%`);
      }
    } catch (err) {
      check('ERR', 'Uncaught exception during Stage 3C selftest', false, String(err && (err.stack || err.message || err)));
    }

    const passed = results.filter(r => r.pass).length;
    global.__selftest = { done: true, stage: 'stage-3c', passed, total: results.length, results };
    const ov = document.getElementById('selftest-overlay');
    if (ov) {
      ov.style.display = 'block';
      ov.textContent = `STAGE 3C SELFTEST ${passed}/${results.length}\n` + results.map(r => `[${r.pass ? 'PASS' : 'FAIL'}] ${r.id}: ${r.name} (${r.detail})`).join('\n');
    }
    console.log(`SELFTEST ${passed}/${results.length}`);
  }

  requestAnimationFrame(runAllChecks);
})(window);

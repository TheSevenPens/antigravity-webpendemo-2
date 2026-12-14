(function (global) {
  'use strict';

  const B = global.PenKernel.blend;
  const M = global.PenKernel.mask;
  const C = global.PenKernel.compositing;

  function fillLayerRect(layer, x0, y0, w, h, r, g, b, a) {
    // Premultiplied 8-bit fill
    const af = a / 255;
    const pr = Math.round(r * af), pg = Math.round(g * af), pb = Math.round(b * af);
    const px = layer.pixels, dw = layer.width;
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const o = (y * dw + x) * 4;
        px[o] = pr; px[o + 1] = pg; px[o + 2] = pb; px[o + 3] = a;
      }
    }
  }

  function composeFull(doc, includePaper) {
    const img = { width: doc.width, height: doc.height, data: new Uint8ClampedArray(doc.width * doc.height * 4) };
    doc.composeToImageData(img, 0, 0, doc.width, doc.height, includePaper);
    return img.data;
  }

  function maxByteDiff(a, b) {
    let mx = 0;
    for (let i = 0; i < a.length; i++) {
      const d = Math.abs(a[i] - b[i]);
      if (d > mx) mx = d;
    }
    return mx;
  }

  function runEngineChecks() {
    const results = [];
    function check(id, name, pass, detail) {
      results.push({ id, name, pass: Boolean(pass), detail });
    }

    // ==================== BM1: All 13 separable modes vs worked table ====================
    {
      const table = [
        ['normal', 0.3, 0.8],
        ['multiply', 0.18, 0.48],
        ['darken', 0.3, 0.6],
        ['color-burn', 0.0, 0.5],
        ['screen', 0.72, 0.92],
        ['lighten', 0.6, 0.8],
        ['color-dodge', 0.857142857, 1.0],
        ['add', 0.9, 1.0],
        ['overlay', 0.44, 0.84],
        ['soft-light', 0.504, 0.704758],
        ['hard-light', 0.36, 0.84],
        ['difference', 0.3, 0.2],
        ['exclusion', 0.54, 0.44]
      ];
      let maxErr = 0, worst = '';
      for (const [mode, e03, e08] of table) {
        const g03 = B.blendChannel(mode, 0.6, 0.3);
        const g08 = B.blendChannel(mode, 0.6, 0.8);
        const err = Math.max(Math.abs(g03 - e03), Math.abs(g08 - e08));
        if (err > maxErr) { maxErr = err; worst = `${mode}(${g03.toFixed(3)}/${g08.toFixed(3)})`; }
      }
      check('BM1', 'All 13 separable blend modes match worked table values',
        maxErr < 0.002, `checked=13 modes, maxErr=${maxErr.toFixed(5)} (${worst})`);
    }

    // ==================== BM2: Empty backdrop shows layer colour; half-transparent gives 0.24; opacity 0 no-op ====================
    {
      let emptyOk = true, badMode = '';
      for (const mode of B.ALL_BLEND_MODES) {
        const d = new C.CompositingDocument(4, 4, { initialLayers: 1, paperVisible: false });
        fillLayerRect(d.rootChildren[0], 0, 0, 4, 4, 180, 90, 45, 255);
        d.rootChildren[0].blendMode = mode;
        const px = d.sampleCompositePixel(2, 2, false);
        if (Math.abs(px[0] - 180) > 1 || Math.abs(px[1] - 90) > 1 || Math.abs(px[2] - 45) > 1 || px[3] !== 255) {
          emptyOk = false; badMode = `${mode}:[${px.join(',')}]`; break;
        }
      }
      // Half-transparent black backdrop (alpha 0.5), Multiply source 0.8 at opacity 0.6 -> premul 0.24, alpha 0.8 -> straight 0.30 (~77)
      const dHalf = new C.CompositingDocument(4, 4, { initialLayers: 2, paperVisible: false });
      fillLayerRect(dHalf.rootChildren[0], 0, 0, 4, 4, 0, 0, 0, 128);
      fillLayerRect(dHalf.rootChildren[1], 0, 0, 4, 4, 204, 204, 204, 255); // 204/255 = 0.8
      dHalf.rootChildren[1].blendMode = 'multiply';
      dHalf.rootChildren[1].opacity = 0.6;
      const pHalf = dHalf.sampleCompositePixel(2, 2, false);
      const premulR = (pHalf[0] / 255) * (pHalf[3] / 255);
      const halfOk = Math.abs(premulR - 0.24) < 0.01;

      // Opacity 0 changes nothing
      const dOp0 = new C.CompositingDocument(4, 4, { initialLayers: 2, paperVisible: true });
      fillLayerRect(dOp0.rootChildren[0], 0, 0, 4, 4, 100, 150, 200, 255);
      fillLayerRect(dOp0.rootChildren[1], 0, 0, 4, 4, 255, 0, 0, 255);
      dOp0.rootChildren[1].blendMode = 'multiply';
      dOp0.rootChildren[1].opacity = 0;
      const pOp0 = dOp0.sampleCompositePixel(2, 2, true);
      const op0Ok = pOp0[0] === 100 && pOp0[1] === 150 && pOp0[2] === 200;

      check('BM2', 'Empty backdrop keeps layer colour across all 17 modes; half-alpha (1-ab) gives 0.24; opacity 0 unchanged',
        emptyOk && halfOk && op0Ok, `emptyOk=${emptyOk} ${badMode}, premulR=${premulR.toFixed(3)}, op0Ok=${op0Ok}`);
    }

    // ==================== BM3: Non-separable modes worked values ====================
    {
      const out = [0, 0, 0];
      const checks = [
        ['color', [0.922, 0.122, 0.122]],
        ['luminosity', [0.178, 0.378, 0.578]],
        ['hue', [0.642, 0.242, 0.242]],
        ['saturation', [0.038, 0.438, 0.838]]
      ];
      let maxErr = 0;
      for (const [m, exp] of checks) {
        B.blendRgb(m, 0.2, 0.4, 0.6, 0.9, 0.1, 0.1, out);
        for (let i = 0; i < 3; i++) maxErr = Math.max(maxErr, Math.abs(out[i] - exp[i]));
      }
      check('BM3', 'Non-separable Hue, Saturation, Colour, Luminosity match W3C worked values',
        maxErr < 0.002, `maxErr=${maxErr.toFixed(5)}`);
    }

    // ==================== BM4: sRGB mixing (50% red over green = 128, not linear 188) ====================
    {
      const d = new C.CompositingDocument(4, 4, { initialLayers: 2, paperVisible: false });
      fillLayerRect(d.rootChildren[0], 0, 0, 4, 4, 0, 255, 0, 255);
      fillLayerRect(d.rootChildren[1], 0, 0, 4, 4, 255, 0, 0, 255);
      d.rootChildren[1].opacity = 0.5;
      const px = d.sampleCompositePixel(2, 2, false);
      const linExpected = Math.round(B.toSrgb(0.5 * B.toLinear(1)) * 255); // 188
      check('BM4', '50% red over green blends in sRGB (~128), not linear light (188)',
        Math.abs(px[0] - 128) <= 1 && Math.abs(px[1] - 128) <= 1 && linExpected === 188,
        `srgb=[${px[0]},${px[1]},${px[2]}], linearWouldBe=${linExpected}`);
    }

    // ==================== GM1: Isolated (0.5) vs Pass-through (0.25) group at 50% opacity ====================
    {
      function testGroup(isolated) {
        const d = new C.CompositingDocument(20, 20, { initialLayers: 0, paperVisible: true });
        const g = C.createGroupNode('G', isolated);
        g.opacity = 0.5;
        const l1 = C.createLayerNode(20, 20, 'A'); l1.parentId = g.id;
        const l2 = C.createLayerNode(20, 20, 'B'); l2.parentId = g.id;
        fillLayerRect(l1, 0, 0, 12, 12, 0, 0, 0, 255);
        fillLayerRect(l2, 6, 6, 12, 12, 0, 0, 0, 255);
        g.children.push(l1, l2);
        d.rootChildren.push(g);
        return { single: d.sampleCompositePixel(2, 2, true)[0], overlap: d.sampleCompositePixel(8, 8, true)[0] };
      }
      const iso = testGroup(true);
      const pt = testGroup(false);
      check('GM1', 'Group at 50%: isolated gives ~128 (0.5) at overlap; pass-through gives ~64 (0.25)',
        Math.abs(iso.single - 128) <= 1 && Math.abs(iso.overlap - 128) <= 1 && Math.abs(pt.overlap - 64) <= 1,
        `iso=[single:${iso.single}, overlap:${iso.overlap}], passThrough=[single:${pt.single}, overlap:${pt.overlap}]`);
    }

    // ==================== GM2: Clipping (proportional alpha, hidden base hides clipped, isolated group as base) ====================
    {
      const d = new C.CompositingDocument(16, 16, { initialLayers: 2, paperVisible: true });
      // Base: x=0..5 opaque white (255,255,255,255), x=5..10 half-alpha white (255,255,255,128), x=10..16 empty
      fillLayerRect(d.rootChildren[0], 0, 0, 5, 16, 200, 200, 200, 255);
      fillLayerRect(d.rootChildren[0], 5, 0, 5, 16, 200, 200, 200, 128);
      // Clipped multiply black layer covering entire 16x16
      fillLayerRect(d.rootChildren[1], 0, 0, 16, 16, 0, 0, 0, 255);
      d.rootChildren[1].blendMode = 'multiply';
      d.rootChildren[1].clipped = true;

      const pFull = d.sampleCompositePixel(2, 8, true)[0];   // black over opaque base -> 0
      const pHalf = d.sampleCompositePixel(7, 8, true)[0];   // half base alpha -> clipped black at 50% -> ~114
      const pOut = d.sampleCompositePixel(13, 8, true)[0];   // outside base -> pure white 255!
      // Hidden base hides clipped layer
      d.rootChildren[0].visible = false;
      d.invalidateStructure();
      const pHidden = d.sampleCompositePixel(2, 8, true)[0]; // must be white 255!

      // Isolated group as clipping base
      const dg = new C.CompositingDocument(16, 16, { initialLayers: 0, paperVisible: true });
      const grp = C.createGroupNode('BaseGrp', true);
      const gl = C.createLayerNode(16, 16, 'Child'); gl.parentId = grp.id;
      fillLayerRect(gl, 0, 0, 8, 16, 200, 200, 200, 255);
      grp.children.push(gl);
      const cl = C.createLayerNode(16, 16, 'Clipped');
      fillLayerRect(cl, 0, 0, 16, 16, 255, 0, 0, 255);
      cl.clipped = true;
      dg.rootChildren.push(grp, cl);
      const grpIn = dg.sampleCompositePixel(4, 8, true);
      const grpOut = dg.sampleCompositePixel(12, 8, true);

      check('GM2', 'Clipping respects base alpha, hidden base hides clipped, isolated group can be base',
        pFull === 0 && pHalf > 60 && pHalf < 200 && pOut === 255 && pHidden === 255 &&
        grpIn[0] === 255 && grpIn[1] === 0 && grpOut[0] === 255 && grpOut[1] === 255,
        `full=${pFull}, half=${pHalf}, out=${pOut}, hidden=${pHidden}, grpIn=[${grpIn.slice(0,3)}], grpOut=[${grpOut.slice(0,3)}]`);
    }

    // ==================== GM3: Mask 0/128/255, deleting restores pixels, eraser hides ====================
    {
      const d = new C.CompositingDocument(16, 16, { initialLayers: 1, paperVisible: true });
      const h = new C.CompositingHistory(d);
      const lay = d.rootChildren[0];
      fillLayerRect(lay, 0, 0, 16, 16, 255, 0, 0, 255);
      const origPixels = new Uint8ClampedArray(lay.pixels);
      const mask = h.addMask(lay.id);
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 5; x++) mask.data[y * 16 + x] = 0;
        for (let x = 5; x < 10; x++) mask.data[y * 16 + x] = 128;
        for (let x = 10; x < 16; x++) mask.data[y * 16 + x] = 255;
      }
      const p0 = d.sampleCompositePixel(2, 8, true);   // white paper (255,255,255)
      const p128 = d.sampleCompositePixel(7, 8, true); // half red over white (255, ~128, ~128)
      const p255 = d.sampleCompositePixel(13, 8, true); // full red (255, 0, 0)
      // Erase on mask at (13, 8) -> hides (mask -> 0 -> white paper!)
      d.activeLayerId = lay.id; d.paintTarget = 'mask';
      d.beginStroke({ target: 'mask', erase: true, opacity: 1.0 });
      d.stampMaskRound(13, 8, 2.5, 1.0, 1.0);
      d.commitStroke();
      const pAfterErase = d.sampleCompositePixel(13, 8, true);
      // Delete mask -> every pixel restored identically!
      h.deleteMask(lay.id);
      const restored = maxByteDiff(lay.pixels, origPixels) === 0 && d.sampleCompositePixel(2, 8, true)[1] === 0;
      check('GM3', 'Mask 0/128/255 shows none/half/all; eraser on mask hides; deleting mask restores exact pixels',
        p0[1] === 255 && Math.abs(p128[1] - 128) <= 2 && p255[1] === 0 && pAfterErase[1] === 255 && restored,
        `p0G=${p0[1]}, p128G=${p128[1]}, p255G=${p255[1]}, erasedG=${pAfterErase[1]}, restored=${restored}`);
    }

    // ==================== GM4, GM5, GM6: 9-place tree live-vs-committed, cache equivalence & op count, 8-bit <=1/255 ====================
    {
      // Build a rich 9-operation tree covering all 9 placements from 6-groups-clipping-and-masks.md!
      function buildTreeDoc() {
        const d = new C.CompositingDocument(64, 64, { initialLayers: 0, paperVisible: true });
        // 1. Bottom layer (under adjustment)
        const lBot = C.createLayerNode(64, 64, 'Bottom');
        fillLayerRect(lBot, 4, 4, 56, 56, 180, 110, 70, 255);
        // Adjustment: HSL shift above bottom
        const adj = C.createAdjustmentNode('hsl', { hue: 40, saturation: 0.2, lightness: 0.05 }, 'HSL');
        // 2. Clipping base
        const lBase = C.createLayerNode(64, 64, 'Base');
        fillLayerRect(lBase, 10, 10, 44, 44, 60, 160, 220, 220);
        // 3. Clipped Multiply layer
        const lClipMul = C.createLayerNode(64, 64, 'ClipMul');
        lClipMul.blendMode = 'multiply'; lClipMul.clipped = true; lClipMul.opacity = 0.8;
        fillLayerRect(lClipMul, 12, 12, 40, 40, 200, 140, 100, 200);
        // 4. Clipped layer (for erasing)
        const lClipEr = C.createLayerNode(64, 64, 'ClipErase');
        lClipEr.clipped = true;
        fillLayerRect(lClipEr, 14, 14, 36, 36, 220, 60, 90, 230);
        // 5. Pass-through group with mask & child
        const gPt = C.createGroupNode('PTGroup', false);
        gPt.opacity = 0.75;
        gPt.mask = new M.GrayMask(64, 64, 200);
        const lPtChild = C.createLayerNode(64, 64, 'PTChild');
        lPtChild.parentId = gPt.id; lPtChild.blendMode = 'screen';
        fillLayerRect(lPtChild, 16, 16, 32, 32, 90, 180, 90, 200);
        gPt.children.push(lPtChild);
        // 6. Isolated group with mask & masked child + alpha-locked child
        const gIso = C.createGroupNode('IsoGroup', true);
        gIso.opacity = 0.85;
        gIso.mask = new M.GrayMask(64, 64, 220);
        const lMasked = C.createLayerNode(64, 64, 'MaskedLay');
        lMasked.parentId = gIso.id; lMasked.mask = new M.GrayMask(64, 64, 180);
        fillLayerRect(lMasked, 18, 18, 28, 28, 160, 80, 200, 220);
        const lAlphaLock = C.createLayerNode(64, 64, 'AlphaLock');
        lAlphaLock.parentId = gIso.id; lAlphaLock.alphaLock = true;
        fillLayerRect(lAlphaLock, 20, 20, 24, 24, 50, 120, 190, 160);
        gIso.children.push(lMasked, lAlphaLock);
        // 7. Top layer
        const lTop = C.createLayerNode(64, 64, 'Top');
        lTop.blendMode = 'overlay'; lTop.opacity = 0.7;
        fillLayerRect(lTop, 22, 22, 20, 20, 230, 190, 60, 200);

        d.rootChildren.push(lBot, adj, lBase, lClipMul, lClipEr, gPt, gIso, lTop);
        return { d, nodes: { lBot, adj, lBase, lClipMul, lClipEr, gPt, lPtChild, gIso, lMasked, lAlphaLock, lTop } };
      }

      const cases = [
        { name: 'clipBase', pick: n => n.lBase, target: 'layer', erase: false },
        { name: 'clipMul', pick: n => n.lClipMul, target: 'layer', erase: false },
        { name: 'clipErase', pick: n => n.lClipEr, target: 'layer', erase: true },
        { name: 'ptChild', pick: n => n.lPtChild, target: 'layer', erase: false },
        { name: 'grpMask', pick: n => n.gIso, target: 'mask', erase: false },
        { name: 'layMask', pick: n => n.lMasked, target: 'mask', erase: false },
        { name: 'alphaLock', pick: n => n.lAlphaLock, target: 'layer', erase: false },
        { name: 'underAdj', pick: n => n.lBot, target: 'layer', erase: false },
        { name: 'topLayer', pick: n => n.lTop, target: 'layer', erase: false }
      ];

      let maxLiveCommitDiff = 0, worstGM4 = '';
      let maxCacheDiff = 0, worstGM6 = '';
      let cacheOpsOk = true, topOpsRun = -1, botOpsRun = -1;

      for (const tc of cases) {
        const { d, nodes } = buildTreeDoc();
        const node = tc.pick(nodes);
        d.activeLayerId = node.id;
        d.paintTarget = tc.target;

        // First stroke pass with cache enabled: build cache + measure live vs uncached vs committed!
        d.setCacheEnabled(true);
        d.beginStroke({ target: tc.target, color: { r: 0.9, g: 0.2, b: 0.3 }, opacity: 0.65, erase: tc.erase, blend: 'max' });
        d.stampMaskRound(32, 32, 12, 1.0, 0.5);

        // Live composite WITH cache (two calls: 2nd hits warm cache so we inspect warm op count!)
        composeFull(d, true);
        const liveCached = composeFull(d, true);
        const stats = Object.assign({}, d.lastComposeStats);
        if (tc.name === 'topLayer') topOpsRun = stats.opsRun;
        if (tc.name === 'underAdj') botOpsRun = stats.opsRun;
        const expectedSplit = d.findCacheSplitOp(node.id, tc.target);
        if (stats.opsRun !== stats.totalOps - expectedSplit) cacheOpsOk = false;

        // Live composite WITHOUT cache (full float ground truth)
        d.setCacheEnabled(false);
        const liveUncached = composeFull(d, true);
        const cacheDiff = maxByteDiff(liveCached, liveUncached);
        if (cacheDiff > maxCacheDiff) { maxCacheDiff = cacheDiff; worstGM6 = tc.name; }

        // Commit stroke and composite again
        d.commitStroke();
        const committed = composeFull(d, true);
        const lcDiff = maxByteDiff(liveUncached, committed);
        if (lcDiff > maxLiveCommitDiff) { maxLiveCommitDiff = lcDiff; worstGM4 = tc.name; }
      }

      check('GM4', 'Live stroke matches committed stroke within 2/255 across all 9 tree placements',
        maxLiveCommitDiff <= 2, `maxDiff=${maxLiveCommitDiff}/255 (worst=${worstGM4})`);
      check('GM5', 'Below-layer cache runs only ops from painted node onward and matches full composite',
        cacheOpsOk && topOpsRun === 1 && botOpsRun >= 9 && maxCacheDiff <= 1,
        `topOpsRun=${topOpsRun}, botOpsRun=${botOpsRun}, opsExact=${cacheOpsOk}, maxDiff=${maxCacheDiff}`);
      check('GM6', '8-bit below-layer cache stays within 1/255 of uncached float compositing across all 9 places',
        maxCacheDiff <= 1, `maxDiff=${maxCacheDiff}/255 (worst=${worstGM6})`);
    }

    // ==================== AJ1: Invert, Levels, HSL worked values ====================
    {
      const out = [0, 0, 0];
      B.applyAdjustmentRgb('invert', {}, 0.2, 0.4, 0.6, out);
      const invErr = Math.max(Math.abs(out[0] - 0.8), Math.abs(out[1] - 0.6), Math.abs(out[2] - 0.4));

      const lvP = { inBlack: 0.2, inWhite: 0.8, gamma: 2, outBlack: 0, outWhite: 1 };
      const lv02 = B.applyLevelsChannel(0.2, lvP);
      const lv05 = B.applyLevelsChannel(0.5, lvP);
      const lv08 = B.applyLevelsChannel(0.8, lvP);
      const lvErr = Math.max(Math.abs(lv02 - 0), Math.abs(lv05 - Math.SQRT1_2), Math.abs(lv08 - 1));

      B.applyAdjustmentRgb('hsl', { hue: 120, saturation: 0, lightness: 0 }, 1, 0, 0, out);
      const hErr = Math.max(Math.abs(out[0] - 0), Math.abs(out[1] - 1), Math.abs(out[2] - 0));
      B.applyAdjustmentRgb('hsl', { hue: 0, saturation: -1, lightness: 0 }, 1, 0, 0, out);
      const sErr = Math.max(Math.abs(out[0] - 0.5), Math.abs(out[1] - 0.5), Math.abs(out[2] - 0.5));
      B.applyAdjustmentRgb('hsl', { hue: 0, saturation: 0, lightness: 0.5 }, 0.5, 0, 0, out);
      const lErr = Math.max(Math.abs(out[0] - 1), Math.abs(out[1] - 0.25), Math.abs(out[2] - 0.25));

      const maxE = Math.max(invErr, lvErr, hErr, sErr, lErr);
      check('AJ1', 'Invert, Levels, and HSL match all worked values',
        maxE < 0.002, `invErr=${invErr.toFixed(4)}, lvErr=${lvErr.toFixed(4)}, hslErr=${Math.max(hErr, sErr, lErr).toFixed(4)}`);
    }

    // ==================== AJ2: Adjustment affects only below; hidden/0 exact; inside isolated group spares paper ====================
    {
      const d = new C.CompositingDocument(16, 16, { initialLayers: 0, paperVisible: true });
      const lRed = C.createLayerNode(16, 16, 'Red');
      fillLayerRect(lRed, 0, 0, 8, 16, 255, 0, 0, 255);
      const adj = C.createAdjustmentNode('invert', {}, 'Inv');
      const lBlue = C.createLayerNode(16, 16, 'BlueAbove');
      fillLayerRect(lBlue, 8, 0, 8, 16, 0, 0, 255, 255);
      d.rootChildren.push(lRed, adj, lBlue);

      const pRedInverted = d.sampleCompositePixel(4, 8, true); // cyan (0,255,255)
      const pBlueUntouched = d.sampleCompositePixel(12, 8, true); // blue (0,0,255)
      // Opacity 0 -> exact original
      adj.opacity = 0; d.invalidateStructure();
      const snapOp0 = composeFull(d, true);
      adj.visible = false; adj.opacity = 1; d.invalidateStructure();
      const snapHidden = composeFull(d, true);
      d.rootChildren.splice(1, 1); d.invalidateStructure();
      const snapNoAdj = composeFull(d, true);
      const exactRestored = maxByteDiff(snapOp0, snapNoAdj) === 0 && maxByteDiff(snapHidden, snapNoAdj) === 0;

      // Inside isolated group: invert turns red layer cyan and leaves white paper WHITE!
      const dg = new C.CompositingDocument(16, 16, { initialLayers: 0, paperVisible: true });
      const grp = C.createGroupNode('Iso', true);
      const gRed = C.createLayerNode(16, 16, 'Red'); gRed.parentId = grp.id;
      fillLayerRect(gRed, 0, 0, 8, 16, 255, 0, 0, 255);
      const gInv = C.createAdjustmentNode('invert', {}, 'Inv'); gInv.parentId = grp.id;
      grp.children.push(gRed, gInv);
      dg.rootChildren.push(grp);
      const gCyan = dg.sampleCompositePixel(4, 8, true);
      const gPaper = dg.sampleCompositePixel(12, 8, true);

      check('AJ2', 'Adjustment affects only below; hidden/opacity 0 exact; isolated group leaves paper white',
        pRedInverted[0] === 0 && pRedInverted[1] === 255 && pRedInverted[2] === 255 &&
        pBlueUntouched[0] === 0 && pBlueUntouched[2] === 255 && exactRestored &&
        gCyan[0] === 0 && gCyan[1] === 255 && gCyan[2] === 255 && gPaper[0] === 255 && gPaper[1] === 255 && gPaper[2] === 255,
        `red->[${pRedInverted.slice(0,3)}], blue->[${pBlueUntouched.slice(0,3)}], isoPaper=[${gPaper.slice(0,3)}], exact=${exactRestored}`);
    }

    // ==================== AJ3: Adjustment mask 255 full, 128 half, 0 none ====================
    {
      const d = new C.CompositingDocument(16, 16, { initialLayers: 1, paperVisible: true });
      fillLayerRect(d.rootChildren[0], 0, 0, 16, 16, 255, 0, 0, 255);
      const adj = C.createAdjustmentNode('invert', {}, 'Inv');
      adj.mask = new M.GrayMask(16, 16, 0);
      for (let y = 0; y < 16; y++) {
        for (let x = 5; x < 10; x++) adj.mask.data[y * 16 + x] = 128;
        for (let x = 10; x < 16; x++) adj.mask.data[y * 16 + x] = 255;
      }
      d.rootChildren.push(adj);
      const pNone = d.sampleCompositePixel(2, 8, true);  // red (255, 0, 0)
      const pHalf = d.sampleCompositePixel(7, 8, true);  // half inverted (~127, ~128, ~128)
      const pFull = d.sampleCompositePixel(13, 8, true); // cyan (0, 255, 255)
      check('AJ3', 'Adjustment mask 0=none, 128=half, 255=full',
        pNone[0] === 255 && pNone[1] === 0 && Math.abs(pHalf[0] - 127) <= 2 && Math.abs(pHalf[1] - 128) <= 2 && pFull[0] === 0 && pFull[1] === 255,
        `none=[${pNone.slice(0,3)}], half=[${pHalf.slice(0,3)}], full=[${pFull.slice(0,3)}]`);
    }

    // ==================== LM11-Tree: Cycle guard & tree history undo/redo ====================
    {
      const d = new C.CompositingDocument(16, 16, { initialLayers: 1 });
      const h = new C.CompositingHistory(d);
      const g1 = h.wrapActiveInGroup('Outer');
      const g2 = C.createGroupNode('Inner', true);
      h.addNodeAboveActive(g2);
      h.moveNode(g2.id, g1.id, 1);
      const selfMove = h.moveNode(g1.id, g1.id, 0);
      const descMove = h.moveNode(g1.id, g2.id, 0);
      check('LM11-Tree', 'Group cannot be moved inside itself or its own descendant',
        !selfMove.ok && !descMove.ok, `selfMove=${selfMove.ok}, descMove=${descMove.ok}`);
    }

    const passed = results.filter(r => r.pass).length;
    global.__selftest = { done: true, stage: 'stage-3a-step-2-engine', passed, total: results.length, results };
    const ov = document.getElementById('selftest-overlay');
    if (ov) {
      ov.textContent = `STAGE 3A ENGINE SELFTEST ${passed}/${results.length}\n` +
        results.map(r => `[${r.pass ? 'PASS' : 'FAIL'}] ${r.id}: ${r.name} (${r.detail})`).join('\n');
    }
    console.log(`SELFTEST ${passed}/${results.length}`);
  }

  requestAnimationFrame(runEngineChecks);
})(window);

(function (global) {
  'use strict';

  function shouldRun() { return new URLSearchParams(window.location.search).has('selftest'); }
  async function waitFrames(n) { for (let i = 0; i < (n || 2); i++) await new Promise(r => requestAnimationFrame(r)); }
  function arraysEqual(a, b) { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }
  function maxByteDiff(a, b) { let mx = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d > mx) mx = d; } return mx; }

  function fillLayerRect(layer, x0, y0, w, h, r, g, b, a) {
    const af = a / 255, pr = Math.round(r * af), pg = Math.round(g * af), pb = Math.round(b * af);
    const px = layer.pixels, dw = layer.width;
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const o = (y * dw + x) * 4; px[o] = pr; px[o + 1] = pg; px[o + 2] = pb; px[o + 3] = a;
    }
  }

  function composeFull(doc, includePaper) {
    const img = { width: doc.width, height: doc.height, data: new Uint8ClampedArray(doc.width * doc.height * 4) };
    doc.composeToImageData(img, 0, 0, doc.width, doc.height, includePaper);
    return img.data;
  }

  async function runChecks() {
    const app = global.__stage3App;
    const B = global.PenKernel.blend;
    const M = global.PenKernel.mask;
    const C = global.PenKernel.compositing;
    const display = app.display;
    const viewCanvas = app.viewCanvas;

    await display.readyPromise;
    await waitFrames(2);

    const results = [];
    function check(id, name, pass, detail) { results.push({ id, name, pass: Boolean(pass), detail }); }

    const origDoc = app.getDoc();
    const origHist = app.getHistory();

    // ==================== BM1-BM4, GM1-GM6, AJ1-AJ3 ====================
    {
      const table = [
        ['normal', 0.3, 0.8], ['multiply', 0.18, 0.48], ['darken', 0.3, 0.6], ['color-burn', 0.0, 0.5],
        ['screen', 0.72, 0.92], ['lighten', 0.6, 0.8], ['color-dodge', 0.857142857, 1.0], ['add', 0.9, 1.0],
        ['overlay', 0.44, 0.84], ['soft-light', 0.504, 0.704758], ['hard-light', 0.36, 0.84],
        ['difference', 0.3, 0.2], ['exclusion', 0.54, 0.44]
      ];
      let maxErr = 0;
      for (const [m, e3, e8] of table) maxErr = Math.max(maxErr, Math.abs(B.blendChannel(m, 0.6, 0.3) - e3), Math.abs(B.blendChannel(m, 0.6, 0.8) - e8));
      check('BM1', 'All 13 separable blend modes match worked table values', maxErr < 0.001, `maxErr=${maxErr.toFixed(5)}`);

      let emptyOk = true;
      for (const mode of B.ALL_BLEND_MODES) {
        const d = new C.CompositingDocument(4, 4, { initialLayers: 1, paperVisible: false });
        fillLayerRect(d.rootChildren[0], 0, 0, 4, 4, 180, 90, 45, 255);
        d.rootChildren[0].blendMode = mode;
        const px = d.sampleCompositePixel(2, 2, false);
        if (Math.abs(px[0] - 180) > 1 || Math.abs(px[1] - 90) > 1 || Math.abs(px[2] - 45) > 1) { emptyOk = false; break; }
      }
      const dHalf = new C.CompositingDocument(4, 4, { initialLayers: 2, paperVisible: false });
      fillLayerRect(dHalf.rootChildren[0], 0, 0, 4, 4, 0, 0, 0, 128);
      fillLayerRect(dHalf.rootChildren[1], 0, 0, 4, 4, 204, 204, 204, 255);
      dHalf.rootChildren[1].blendMode = 'multiply'; dHalf.rootChildren[1].opacity = 0.6;
      const pHalf = dHalf.sampleCompositePixel(2, 2, false);
      const premulR = (pHalf[0] / 255) * (pHalf[3] / 255);
      dHalf.rootChildren[1].opacity = 0; dHalf.invalidateStructure();
      const op0Ok = dHalf.sampleCompositePixel(2, 2, false)[0] === 0;
      check('BM2', 'Empty backdrop keeps layer colour; half-alpha gives 0.24; opacity 0 unchanged',
        emptyOk && Math.abs(premulR - 0.24) < 0.01 && op0Ok, `emptyOk=${emptyOk}, premulR=${premulR.toFixed(3)}, op0Ok=${op0Ok}`);

      const out3 = [0, 0, 0];
      let e3 = 0;
      for (const [m, exp] of [['color', [0.922, 0.122, 0.122]], ['luminosity', [0.178, 0.378, 0.578]], ['hue', [0.642, 0.242, 0.242]], ['saturation', [0.038, 0.438, 0.838]]]) {
        B.blendRgb(m, 0.2, 0.4, 0.6, 0.9, 0.1, 0.1, out3);
        for (let i = 0; i < 3; i++) e3 = Math.max(e3, Math.abs(out3[i] - exp[i]));
      }
      check('BM3', 'Non-separable Hue/Saturation/Colour/Luminosity match W3C worked values', e3 < 0.002, `maxErr=${e3.toFixed(5)}`);

      const d4 = new C.CompositingDocument(4, 4, { initialLayers: 2, paperVisible: false });
      fillLayerRect(d4.rootChildren[0], 0, 0, 4, 4, 0, 255, 0, 255);
      fillLayerRect(d4.rootChildren[1], 0, 0, 4, 4, 255, 0, 0, 255);
      d4.rootChildren[1].opacity = 0.5;
      const p4 = d4.sampleCompositePixel(2, 2, false);
      check('BM4', '50% red over green blends in sRGB (~128), not linear (188)',
        Math.abs(p4[0] - 128) <= 1 && Math.abs(p4[1] - 128) <= 1 && Math.round(B.toSrgb(0.5 * B.toLinear(1)) * 255) === 188,
        `srgb=[${p4.slice(0,3)}]`);

      function runGM1(isolated) {
        const d = new C.CompositingDocument(20, 20, { initialLayers: 0, paperVisible: true });
        const g = C.createGroupNode('G', isolated); g.opacity = 0.5;
        const a = C.createLayerNode(20, 20, 'A'); a.parentId = g.id; fillLayerRect(a, 0, 0, 12, 12, 0, 0, 0, 255);
        const b = C.createLayerNode(20, 20, 'B'); b.parentId = g.id; fillLayerRect(b, 6, 6, 12, 12, 0, 0, 0, 255);
        g.children.push(a, b); d.rootChildren.push(g);
        return d.sampleCompositePixel(8, 8, true)[0];
      }
      const isoV = runGM1(true), ptV = runGM1(false);
      check('GM1', '50% group overlap: isolated=~128 (0.5), pass-through=~64 (0.25)',
        Math.abs(isoV - 128) <= 1 && Math.abs(ptV - 64) <= 1, `iso=${isoV}, pt=${ptV}`);

      const dg2 = new C.CompositingDocument(16, 16, { initialLayers: 2, paperVisible: true });
      fillLayerRect(dg2.rootChildren[0], 0, 0, 5, 16, 200, 200, 200, 255);
      fillLayerRect(dg2.rootChildren[0], 5, 0, 5, 16, 200, 200, 200, 128);
      fillLayerRect(dg2.rootChildren[1], 0, 0, 16, 16, 0, 0, 0, 255);
      dg2.rootChildren[1].blendMode = 'multiply'; dg2.rootChildren[1].clipped = true;
      const g2Full = dg2.sampleCompositePixel(2, 8, true)[0], g2Half = dg2.sampleCompositePixel(7, 8, true)[0], g2Out = dg2.sampleCompositePixel(13, 8, true)[0];
      dg2.rootChildren[0].visible = false; dg2.invalidateStructure();
      const g2Hid = dg2.sampleCompositePixel(2, 8, true)[0];
      check('GM2', 'Clipping proportional to base alpha; hidden base hides clipped layer',
        g2Full === 0 && g2Half > 60 && g2Half < 200 && g2Out === 255 && g2Hid === 255,
        `full=${g2Full}, half=${g2Half}, out=${g2Out}, hidden=${g2Hid}`);

      const dg3 = new C.CompositingDocument(16, 16, { initialLayers: 1, paperVisible: true });
      const hg3 = new C.CompositingHistory(dg3);
      fillLayerRect(dg3.rootChildren[0], 0, 0, 16, 16, 255, 0, 0, 255);
      const origG3 = new Uint8ClampedArray(dg3.rootChildren[0].pixels);
      const mk3 = hg3.addMask(dg3.rootChildren[0].id);
      for (let y = 0; y < 16; y++) { for (let x = 0; x < 5; x++) mk3.data[y * 16 + x] = 0; for (let x = 5; x < 10; x++) mk3.data[y * 16 + x] = 128; }
      const m0 = dg3.sampleCompositePixel(2, 8, true)[1], m128 = dg3.sampleCompositePixel(7, 8, true)[1], m255 = dg3.sampleCompositePixel(13, 8, true)[1];
      dg3.beginStroke({ target: 'mask', erase: true, opacity: 1 }); dg3.stampMaskRound(13, 8, 2.5, 1, 1); dg3.commitStroke();
      const mEr = dg3.sampleCompositePixel(13, 8, true)[1];
      hg3.deleteMask(dg3.rootChildren[0].id);
      check('GM3', 'Mask 0/128/255, eraser hides, deleting restores exact pixels',
        m0 === 255 && Math.abs(m128 - 128) <= 2 && m255 === 0 && mEr === 255 && arraysEqual(dg3.rootChildren[0].pixels, origG3),
        `m0=${m0}, m128=${m128}, m255=${m255}, erased=${mEr}`);

      // GM4, GM5, GM6 across 9 tree placements
      function make9Tree() {
        const d = new C.CompositingDocument(64, 64, { initialLayers: 0, paperVisible: true });
        const lBot = C.createLayerNode(64, 64, 'Bot'); fillLayerRect(lBot, 4, 4, 56, 56, 180, 110, 70, 255);
        const adj = C.createAdjustmentNode('hsl', { hue: 40, saturation: 0.2, lightness: 0.05 }, 'HSL');
        const lBase = C.createLayerNode(64, 64, 'Base'); fillLayerRect(lBase, 10, 10, 44, 44, 60, 160, 220, 220);
        const lClipMul = C.createLayerNode(64, 64, 'ClipMul'); lClipMul.blendMode = 'multiply'; lClipMul.clipped = true; lClipMul.opacity = 0.8; fillLayerRect(lClipMul, 12, 12, 40, 40, 200, 140, 100, 200);
        const lClipEr = C.createLayerNode(64, 64, 'ClipEr'); lClipEr.clipped = true; fillLayerRect(lClipEr, 14, 14, 36, 36, 220, 60, 90, 230);
        const gPt = C.createGroupNode('PT', false); gPt.opacity = 0.75; gPt.mask = new M.GrayMask(64, 64, 200);
        const lPt = C.createLayerNode(64, 64, 'PTChild'); lPt.parentId = gPt.id; lPt.blendMode = 'screen'; fillLayerRect(lPt, 16, 16, 32, 32, 90, 180, 90, 200); gPt.children.push(lPt);
        const gIso = C.createGroupNode('Iso', true); gIso.opacity = 0.85; gIso.mask = new M.GrayMask(64, 64, 220);
        const lMk = C.createLayerNode(64, 64, 'MkLay'); lMk.parentId = gIso.id; lMk.mask = new M.GrayMask(64, 64, 180); fillLayerRect(lMk, 18, 18, 28, 28, 160, 80, 200, 220);
        const lAL = C.createLayerNode(64, 64, 'AL'); lAL.parentId = gIso.id; lAL.alphaLock = true; fillLayerRect(lAL, 20, 20, 24, 24, 50, 120, 190, 160);
        gIso.children.push(lMk, lAL);
        const lTop = C.createLayerNode(64, 64, 'Top'); lTop.blendMode = 'overlay'; lTop.opacity = 0.7; fillLayerRect(lTop, 22, 22, 20, 20, 230, 190, 60, 200);
        d.rootChildren.push(lBot, adj, lBase, lClipMul, lClipEr, gPt, gIso, lTop);
        return { d, n: { lBot, adj, lBase, lClipMul, lClipEr, gPt, lPt, gIso, lMk, lAL, lTop } };
      }
      let maxLC = 0, maxCD = 0, opsExact = true, topOps = -1;
      for (const tc of [
        ['clipBase', n => n.lBase, 'layer', false], ['clipMul', n => n.lClipMul, 'layer', false],
        ['clipErase', n => n.lClipEr, 'layer', true], ['ptChild', n => n.lPt, 'layer', false],
        ['grpMask', n => n.gIso, 'mask', false], ['layMask', n => n.lMk, 'mask', false],
        ['alphaLock', n => n.lAL, 'layer', false], ['underAdj', n => n.lBot, 'layer', false], ['top', n => n.lTop, 'layer', false]
      ]) {
        const { d, n } = make9Tree(), node = tc[1](n);
        d.activeLayerId = node.id; d.paintTarget = tc[2];
        d.setCacheEnabled(true);
        d.beginStroke({ target: tc[2], color: { r: 0.9, g: 0.2, b: 0.3 }, opacity: 0.65, erase: tc[3] });
        d.stampMaskRound(32, 32, 12, 1.0, 0.5);
        composeFull(d, true);
        const lc = composeFull(d, true);
        if (tc[0] === 'top') topOps = d.lastComposeStats.opsRun;
        if (d.lastComposeStats.opsRun !== d.lastComposeStats.totalOps - d.findCacheSplitOp(node.id, tc[2])) opsExact = false;
        d.setCacheEnabled(false);
        const lu = composeFull(d, true);
        maxCD = Math.max(maxCD, maxByteDiff(lc, lu));
        d.commitStroke();
        maxLC = Math.max(maxLC, maxByteDiff(lu, composeFull(d, true)));
      }
      check('GM4', 'Live stroke matches committed within 2/255 across all 9 tree placements', maxLC <= 2, `maxDiff=${maxLC}/255`);
      check('GM5', 'Below-layer cache runs only ops from painted node onward', opsExact && topOps === 1 && maxCD <= 1, `topOps=${topOps}, opsExact=${opsExact}`);
      check('GM6', '8-bit below-layer cache stays within 1/255 of float compositing', maxCD <= 1, `maxDiff=${maxCD}/255`);

      // AJ1-AJ3
      const oA = [0, 0, 0];
      B.applyAdjustmentRgb('invert', {}, 0.2, 0.4, 0.6, oA);
      const aj1Inv = Math.max(Math.abs(oA[0] - 0.8), Math.abs(oA[1] - 0.6), Math.abs(oA[2] - 0.4));
      const aj1Lv = Math.abs(B.applyLevelsChannel(0.5, { inBlack: 0.2, inWhite: 0.8, gamma: 2, outBlack: 0, outWhite: 1 }) - Math.SQRT1_2);
      B.applyAdjustmentRgb('hsl', { hue: 0, saturation: 0, lightness: 0.5 }, 0.5, 0, 0, oA);
      const aj1Hsl = Math.max(Math.abs(oA[0] - 1), Math.abs(oA[1] - 0.25), Math.abs(oA[2] - 0.25));
      check('AJ1', 'Invert, Levels, HSL match worked values', Math.max(aj1Inv, aj1Lv, aj1Hsl) < 0.002, `maxErr=${Math.max(aj1Inv, aj1Lv, aj1Hsl).toFixed(4)}`);

      const dAj2 = new C.CompositingDocument(16, 16, { initialLayers: 0, paperVisible: true });
      const gAj = C.createGroupNode('Iso', true);
      const rLay = C.createLayerNode(16, 16, 'R'); rLay.parentId = gAj.id; fillLayerRect(rLay, 0, 0, 8, 16, 255, 0, 0, 255);
      const iAdj = C.createAdjustmentNode('invert', {}, 'Inv'); iAdj.parentId = gAj.id;
      gAj.children.push(rLay, iAdj); dAj2.rootChildren.push(gAj);
      const cyanPx = dAj2.sampleCompositePixel(4, 8, true), papPx = dAj2.sampleCompositePixel(12, 8, true);
      iAdj.visible = false; dAj2.invalidateStructure();
      const restoredRed = dAj2.sampleCompositePixel(4, 8, true);
      check('AJ2', 'Adjustment affects only below; isolated group spares paper; hidden restores exact',
        cyanPx[0] === 0 && cyanPx[1] === 255 && papPx[0] === 255 && papPx[1] === 255 && restoredRed[0] === 255 && restoredRed[1] === 0,
        `cyan=[${cyanPx.slice(0,3)}], paper=[${papPx.slice(0,3)}]`);

      const dAj3 = new C.CompositingDocument(16, 16, { initialLayers: 1, paperVisible: true });
      fillLayerRect(dAj3.rootChildren[0], 0, 0, 16, 16, 255, 0, 0, 255);
      const a3 = C.createAdjustmentNode('invert', {}, 'Inv'); a3.mask = new M.GrayMask(16, 16, 0);
      for (let y = 0; y < 16; y++) { for (let x = 5; x < 10; x++) a3.mask.data[y * 16 + x] = 128; for (let x = 10; x < 16; x++) a3.mask.data[y * 16 + x] = 255; }
      dAj3.rootChildren.push(a3);
      check('AJ3', 'Adjustment mask 0/128/255 applies none/half/full',
        dAj3.sampleCompositePixel(2, 8, true)[0] === 255 && Math.abs(dAj3.sampleCompositePixel(7, 8, true)[0] - 127) <= 2 && dAj3.sampleCompositePixel(13, 8, true)[0] === 0,
        `r=[${dAj3.sampleCompositePixel(2,8,true)[0]}, ${dAj3.sampleCompositePixel(7,8,true)[0]}, ${dAj3.sampleCompositePixel(13,8,true)[0]}]`);
    }

    // ==================== STAGE 3A COMBINED-FEATURE TESTS (CF3A-1 .. CF3A-5) ====================
    {
      // CF3A-1: Every mode, every way (known backdrop, transparency, isolated group, pass-through group over colour)
      const bgR = 51, bgG = 102, bgB = 153; // (0.2, 0.4, 0.6)
      const fgR = 230, fgG = 26, fgB = 26;  // (~0.9, ~0.1, ~0.1)
      let cf1Ok = true, cf1Bad = '';
      const expTmp = [0, 0, 0];
      for (const mode of B.ALL_BLEND_MODES) {
        B.blendRgb(mode, bgR / 255, bgG / 255, bgB / 255, fgR / 255, fgG / 255, fgB / 255, expTmp);
        const er = Math.round(expTmp[0] * 255), eg = Math.round(expTmp[1] * 255), eb = Math.round(expTmp[2] * 255);

        // 1. Direct over coloured backdrop
        const d1 = new C.CompositingDocument(4, 4, { initialLayers: 2, paperVisible: false });
        fillLayerRect(d1.rootChildren[0], 0, 0, 4, 4, bgR, bgG, bgB, 255);
        fillLayerRect(d1.rootChildren[1], 0, 0, 4, 4, fgR, fgG, fgB, 255);
        d1.rootChildren[1].blendMode = mode;
        const p1 = d1.sampleCompositePixel(2, 2, false);

        // 2. Over transparency -> layer's own colour
        const d2 = new C.CompositingDocument(4, 4, { initialLayers: 1, paperVisible: false });
        fillLayerRect(d2.rootChildren[0], 0, 0, 4, 4, fgR, fgG, fgB, 255);
        d2.rootChildren[0].blendMode = mode;
        const p2 = d2.sampleCompositePixel(2, 2, false);

        // 3. Inside isolated group over coloured backdrop -> blends with group's transparent backdrop => own colour!
        const d3 = new C.CompositingDocument(4, 4, { initialLayers: 1, paperVisible: false });
        fillLayerRect(d3.rootChildren[0], 0, 0, 4, 4, bgR, bgG, bgB, 255);
        const gIso = C.createGroupNode('Iso', true);
        const lIso = C.createLayerNode(4, 4, 'L'); lIso.parentId = gIso.id; lIso.blendMode = mode;
        fillLayerRect(lIso, 0, 0, 4, 4, fgR, fgG, fgB, 255);
        gIso.children.push(lIso); d3.rootChildren.push(gIso);
        const p3 = d3.sampleCompositePixel(2, 2, false);

        // 4. Inside pass-through group over coloured backdrop -> blends with backdrop below => expected blended colour!
        const d4 = new C.CompositingDocument(4, 4, { initialLayers: 1, paperVisible: false });
        fillLayerRect(d4.rootChildren[0], 0, 0, 4, 4, bgR, bgG, bgB, 255);
        const gPt = C.createGroupNode('PT', false);
        const lPt = C.createLayerNode(4, 4, 'L'); lPt.parentId = gPt.id; lPt.blendMode = mode;
        fillLayerRect(lPt, 0, 0, 4, 4, fgR, fgG, fgB, 255);
        gPt.children.push(lPt); d4.rootChildren.push(gPt);
        const p4 = d4.sampleCompositePixel(2, 2, false);

        const okDirect = Math.abs(p1[0] - er) <= 2 && Math.abs(p1[1] - eg) <= 2 && Math.abs(p1[2] - eb) <= 2;
        const okTrans = Math.abs(p2[0] - fgR) <= 1 && Math.abs(p2[1] - fgG) <= 1 && Math.abs(p2[2] - fgB) <= 1;
        const okIso = Math.abs(p3[0] - fgR) <= 1 && Math.abs(p3[1] - fgG) <= 1 && Math.abs(p3[2] - fgB) <= 1;
        const okPt = Math.abs(p4[0] - er) <= 2 && Math.abs(p4[1] - eg) <= 2 && Math.abs(p4[2] - eb) <= 2;
        if (!okDirect || !okTrans || !okIso || !okPt) { cf1Ok = false; cf1Bad = `${mode}(d:${okDirect},t:${okTrans},i:${okIso},p:${okPt})`; break; }
      }
      check('CF3A-1', 'Every mode (17), every way: backdrop, transparency, isolated group, pass-through group',
        cf1Ok, cf1Ok ? '17/17 modes x 4 contexts PASS' : `failed=${cf1Bad}`);

      // CF3A-2: Live pen stroke through app vs committed screen canvas (<=2/255) on multiply, clipped, mask, groups, under adjustment
      const d2 = new C.CompositingDocument(128, 128, { initialLayers: 0, paperVisible: true });
      const lUnder = C.createLayerNode(128, 128, 'Under'); fillLayerRect(lUnder, 10, 10, 108, 108, 180, 140, 100, 255);
      const lMul = C.createLayerNode(128, 128, 'Mul'); lMul.blendMode = 'multiply'; lMul.clipped = true; lMul.opacity = 0.75;
      const gIso2 = C.createGroupNode('IsoG', true); gIso2.opacity = 0.8; gIso2.mask = new M.GrayMask(128, 128, 255);
      const lInIso = C.createLayerNode(128, 128, 'InIso'); lInIso.parentId = gIso2.id; fillLayerRect(lInIso, 20, 20, 88, 88, 60, 120, 210, 255);
      gIso2.children.push(lInIso);
      const adjTop = C.createAdjustmentNode('hsl', { hue: 30, saturation: 0.15, lightness: 0 }, 'HSL');
      d2.rootChildren.push(lUnder, lMul, gIso2, adjTop);
      const h2 = new C.CompositingHistory(d2);
      app.replaceDocument(d2, h2);
      app.view.zoom = 1.0; app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = false;
      app.view.panX = 80; app.view.panY = 60; app.renderViewFull();
      app.setBrush('round'); app.setEraseMode(false); app.setBrushSize(20);
      app.colourState.setFgRgb(220, 60, 80); app.syncColourUI();

      let cf2MaxDiff = 0;
      for (const [nodeId, target] of [[lMul.id, 'layer'], [gIso2.id, 'mask'], [lUnder.id, 'layer']]) {
        d2.activeLayerId = nodeId; d2.paintTarget = target;
        const cA = display.docToClient(app.view.docToView(40, 64).x, app.view.docToView(40, 64).y);
        const cB = display.docToClient(app.view.docToView(90, 64).x, app.view.docToView(90, 64).y);
        viewCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 601, pointerType: 'pen', isPrimary: true, clientX: cA.x, clientY: cA.y, buttons: 1, pressure: 0.8 }));
        viewCanvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 601, pointerType: 'pen', isPrimary: true, clientX: cB.x, clientY: cB.y, buttons: 1, pressure: 0.8 }));
        app.flushDirtyDocument();
        const liveScreen = new Uint8ClampedArray(display.ctx.getImageData(80, 60, 128, 128).data);
        viewCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 601, pointerType: 'pen', isPrimary: true, clientX: cB.x, clientY: cB.y, buttons: 0, pressure: 0 }));
        app.flushDirtyDocument();
        const postScreen = display.ctx.getImageData(80, 60, 128, 128).data;
        cf2MaxDiff = Math.max(cf2MaxDiff, maxByteDiff(liveScreen, postScreen));
      }
      check('CF3A-2', 'Live screen canvas matches post-commit screen canvas within 2/255 on clipped multiply, group mask & under adjustment',
        cf2MaxDiff <= 2, `maxScreenDiff=${cf2MaxDiff}/255`);

      // CF3A-3: Full Shading Workflow start-to-finish + export + undo back to initial inked drawing
      const d3 = new C.CompositingDocument(120, 120, { initialLayers: 1, paperVisible: true });
      const h3 = new C.CompositingHistory(d3);
      const inkLay = d3.rootChildren[0]; inkLay.name = 'Ink';
      fillLayerRect(inkLay, 58, 10, 4, 100, 0, 0, 0, 255); // vertical black ink line
      const initialSnap = composeFull(d3, true);
      app.replaceDocument(d3, h3);

      // 1. Add Flats under Ink
      const flats = h3.addLayerAboveActive('Flats');
      h3.moveNode(flats.id, null, 0); // move below Ink
      fillLayerRect(flats, 20, 20, 80, 80, 200, 160, 120, 255);
      // 2. Add Multiply Shadow clipped to Flats; paint across entire 120x120 -> must stay strictly inside [20..100)!
      d3.activeLayerId = flats.id;
      const shadow = h3.addLayerAboveActive('Shadow');
      h3.setNodeProp(shadow.id, 'blendMode', 'multiply');
      h3.setNodeProp(shadow.id, 'clipped', true);
      h3.setNodeProp(shadow.id, 'opacity', 0.7);
      d3.beginStroke({ color: { r: 0.4, g: 0.3, b: 0.6 }, opacity: 1.0 });
      d3.stampMaskRound(15, 60, 16, 1, 1); // overlaps outside [0..20) AND inside [20..31)!
      h3.commitActiveStroke();
      const shadowOutsideWhite = d3.sampleCompositePixel(10, 60, true); // outside Flats -> pure white (255,255,255)
      const shadowInsideDark = d3.sampleCompositePixel(25, 60, true);   // inside Flats -> darkened by Multiply!
      // 3. Add Screen Light clipped to Flats
      const light = h3.addLayerAboveActive('Light');
      h3.setNodeProp(light.id, 'blendMode', 'screen');
      h3.setNodeProp(light.id, 'clipped', true);
      d3.beginStroke({ color: { r: 0.8, g: 0.8, b: 0.5 }, opacity: 1.0 });
      d3.stampMaskRound(85, 60, 10, 1, 1);
      h3.commitActiveStroke();
      const lightInsideBright = d3.sampleCompositePixel(85, 60, true);
      // 4. Put colour layers in an isolated group & lower group opacity to 80%
      d3.activeLayerId = flats.id;
      const grp = h3.wrapActiveInGroup('Colours');
      h3.moveNode(shadow.id, grp.id, 1);
      h3.moveNode(light.id, grp.id, 2);
      h3.setNodeProp(grp.id, 'opacity', 0.8);
      // 5. Add mask to group and paint out left half (x=25, y=60)
      h3.addMask(grp.id);
      d3.beginStroke({ target: 'mask', color: { r: 0, g: 0, b: 0 }, opacity: 1.0 });
      d3.stampMaskRound(25, 60, 12, 1, 1);
      h3.commitActiveStroke();
      const maskedOutWhite = d3.sampleCompositePixel(25, 60, true); // masked out -> white paper!
      // 6. Add Hue/Sat adjustment above group
      d3.activeLayerId = grp.id;
      const hslAdj = h3.addAdjustmentAboveActive('hsl', { hue: 90, saturation: 0.2, lightness: 0 }, 'Hue/Sat');
      const afterAdjPx = d3.sampleCompositePixel(85, 60, true);
      // 7. Export PNG & decode
      const expBlob = await app.exportPngBlob(true);
      const expBmp = await createImageBitmap(expBlob);
      const ec = document.createElement('canvas'); ec.width = 120; ec.height = 120;
      ec.getContext('2d').drawImage(expBmp, 0, 0);
      const expPx = ec.getContext('2d').getImageData(85, 60, 1, 1).data;
      const exportMatch = expBmp.width === 120 && expBmp.height === 120 && Math.abs(expPx[0] - afterAdjPx[0]) <= 1 && Math.abs(expPx[1] - afterAdjPx[1]) <= 1;
      // 8. Undo every single step back to initial inked drawing!
      while (h3.canUndo()) app.doUndo();
      // Note: Flats fillLayerRect was direct setup before shadow stroke; after undoing addLayer(Flats) Flats is gone -> exact match to initialSnap!
      const undoAllExact = arraysEqual(composeFull(d3, true), initialSnap);
      check('CF3A-3', 'Shading workflow: clipped multiply shadow, screen light, group 80%, group mask, HSL adj, export, full undo',
        shadowOutsideWhite[0] === 255 && shadowOutsideWhite[1] === 255 && shadowInsideDark[0] < 160 &&
        lightInsideBright[0] > 210 && maskedOutWhite[0] === 255 && maskedOutWhite[1] === 255 &&
        exportMatch && undoAllExact && hslAdj !== null,
        `clipOut=${shadowOutsideWhite[0]}, shIn=${shadowInsideDark[0]}, ltIn=${lightInsideBright[0]}, maskOut=${maskedOutWhite[0]}, exp=${exportMatch}, undoAll=${undoAllExact}`);

      // CF3A-4: Masks are not erasing — paint out half with mask, delete mask -> every pixel back bit-for-bit
      const d4 = new C.CompositingDocument(32, 32, { initialLayers: 1, paperVisible: true });
      const h4 = new C.CompositingHistory(d4);
      fillLayerRect(d4.rootChildren[0], 0, 0, 32, 32, 40, 180, 90, 255);
      const snapBeforeMask = new Uint8ClampedArray(d4.rootChildren[0].pixels);
      h4.addMask(d4.rootChildren[0].id);
      d4.beginStroke({ target: 'mask', color: { r: 0, g: 0, b: 0 }, opacity: 1.0 });
      for (let y = 0; y < 32; y += 4) d4.stampMaskRound(8, y, 10, 1, 1);
      h4.commitActiveStroke();
      const hiddenWhileMasked = d4.sampleCompositePixel(8, 16, true)[0] === 255;
      h4.deleteMask(d4.rootChildren[0].id);
      const exactBack = arraysEqual(d4.rootChildren[0].pixels, snapBeforeMask) && d4.sampleCompositePixel(8, 16, true)[0] === 40;
      check('CF3A-4', 'Masks are not erasing: painting out half then deleting mask restores every pixel bit-for-bit',
        hiddenWhileMasked && exactBack, `hiddenWhileMasked=${hiddenWhileMasked}, exactBack=${exactBack}`);

      // CF3A-5: Blend menu hover preview & restore + Eyedropper Composite vs Current Layer
      const d5 = new C.CompositingDocument(64, 64, { initialLayers: 2, paperVisible: true });
      const h5 = new C.CompositingHistory(d5);
      fillLayerRect(d5.rootChildren[0], 0, 0, 64, 64, 200, 100, 50, 255);
      fillLayerRect(d5.rootChildren[1], 0, 0, 64, 64, 100, 200, 100, 255);
      d5.activeLayerId = d5.rootChildren[1].id;
      app.replaceDocument(d5, h5);
      app.view.zoom = 1.0; app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = false;
      app.view.panX = 80; app.view.panY = 60; app.renderViewFull();

      app.openBlendMenu();
      app.previewBlendMode('multiply');
      const previewPx = d5.sampleCompositePixel(32, 32, true); // ~200*100/255 = 78
      const undoDuringPreview = h5.undoStack.length;
      app.cancelBlendMenuPreview();
      const restoredMode = d5.rootChildren[1].blendMode;
      const undoAfterCancel = h5.undoStack.length;
      app.openBlendMenu();
      app.commitBlendMode('multiply');
      const committedMode = d5.rootChildren[1].blendMode;
      const undoAfterCommit = h5.undoStack.length;

      // Eyedropper: Alt-click Composite gives multiplied (~78, 78, 20); Current Layer gives raw top layer (100, 200, 100)!
      const cp5 = display.docToClient(app.view.docToView(32.5, 32.5).x, app.view.docToView(32.5, 32.5).y);
      app.setEyedropperMode('composite');
      viewCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 610, pointerType: 'pen', isPrimary: true, altKey: true, clientX: cp5.x, clientY: cp5.y, buttons: 1, pressure: 0.7 }));
      viewCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 610, pointerType: 'pen', isPrimary: true, altKey: false, clientX: cp5.x, clientY: cp5.y, buttons: 0, pressure: 0 }));
      const pickComp = app.colourState.getFgRgb();
      app.setEyedropperMode('layer');
      viewCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 611, pointerType: 'pen', isPrimary: true, altKey: true, clientX: cp5.x, clientY: cp5.y, buttons: 1, pressure: 0.7 }));
      viewCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 611, pointerType: 'pen', isPrimary: true, altKey: false, clientX: cp5.x, clientY: cp5.y, buttons: 0, pressure: 0 }));
      const pickLayer = app.colourState.getFgRgb();
      app.setEyedropperMode('composite');

      check('CF3A-5', 'Blend menu hover previews without undo, cancel restores, click commits 1 undo; Eyedropper composite vs layer',
        Math.abs(previewPx[0] - 78) <= 2 && undoDuringPreview === 0 && restoredMode === 'normal' && undoAfterCancel === 0 &&
        committedMode === 'multiply' && undoAfterCommit === 1 &&
        Math.abs(pickComp.r - 78) <= 2 && pickLayer.r === 100 && pickLayer.g === 200 && pickLayer.b === 100,
        `prevR=${previewPx[0]}, restored=${restoredMode}, pickComp=[${pickComp.r},${pickComp.g},${pickComp.b}], pickLay=[${pickLayer.r},${pickLayer.g},${pickLayer.b}]`);

      // LM3-GroupLock: inherited hidden/locked through a group refuses paint and adds 0 undo
      const dLk = new C.CompositingDocument(32, 32, { initialLayers: 1 });
      const hLk = new C.CompositingHistory(dLk);
      const childId = dLk.rootChildren[0].id;
      const gLk = hLk.wrapActiveInGroup('LockedGrp');
      hLk.setNodeProp(gLk.id, 'locked', true);
      dLk.activeLayerId = childId; dLk.paintTarget = 'layer';
      const permLk = hLk.checkEditPermission('paint');
      hLk.setNodeProp(gLk.id, 'locked', false);
      hLk.setNodeProp(gLk.id, 'visible', false);
      const permHid = hLk.checkEditPermission('paint');
      check('LM3-Group', 'Group lock and visibility inherit to children and refuse paint',
        !permLk.ok && !permHid.ok, `lock="${permLk.reason}", hid="${permHid.reason}"`);

      // Structural 12-layer cache check: 12 layers + 2 groups + mask + adjustment -> top layer runs 1 op, layer under adj runs 2 ops
      const d12 = new C.CompositingDocument(128, 128, { initialLayers: 0, paperVisible: true });
      for (let i = 0; i < 6; i++) {
        const l = C.createLayerNode(128, 128, 'L' + i);
        fillLayerRect(l, 0, 0, 128, 128, 40 + i * 20, 80, 120, 180);
        d12.rootChildren.push(l);
      }
      const gA = C.createGroupNode('GroupA', true); gA.mask = new M.GrayMask(128, 128, 220);
      for (let i = 0; i < 3; i++) { const l = C.createLayerNode(128, 128, 'GA' + i); l.parentId = gA.id; gA.children.push(l); }
      const gB = C.createGroupNode('GroupB', false);
      for (let i = 0; i < 2; i++) { const l = C.createLayerNode(128, 128, 'GB' + i); l.parentId = gB.id; gB.children.push(l); }
      const paintLay = C.createLayerNode(128, 128, 'ActivePaint');
      const adjAbove = C.createAdjustmentNode('hsl', { hue: 15, saturation: 0.1, lightness: 0 }, 'TopAdj');
      d12.rootChildren.push(gA, gB, paintLay, adjAbove);
      d12.activeLayerId = paintLay.id; d12.paintTarget = 'layer';
      d12.beginStroke({ color: { r: 0.1, g: 0.2, b: 0.8 }, opacity: 1 });
      d12.stampMaskRound(64, 64, 10, 1, 1);
      composeFull(d12, true); // warm cache
      composeFull(d12, true); // hit cache
      const st12 = d12.lastComposeStats;
      d12.commitStroke();
      check('Cache-12Layer', '12-layer doc with 2 groups, mask & adj above runs only active+adj (2 ops of 15) per frame',
        st12.usedCache && st12.totalOps === 15 && st12.opsRun === 2 && st12.cacheHits > 0 && st12.cacheMisses === 0,
        `totalOps=${st12.totalOps}, opsRun=${st12.opsRun}, cacheHits=${st12.cacheHits}`);

      // Restore original doc cleanly
      app.colourState.recent.length = 0;
      app.colourState.setFgRgb(20, 26, 36); app.syncColourUI();
      app.replaceDocument(origDoc, origHist);
      app.view.fitDocument(origDoc.width, origDoc.height, viewCanvas.width, viewCanvas.height);
      app.renderViewFull();
    }

    const passed = results.filter(r => r.pass).length;
    global.__selftest = { done: true, stage: 'stage-3a', passed, total: results.length, results };
    const overlay = document.getElementById('selftest-overlay');
    if (overlay) {
      overlay.style.display = 'block';
      overlay.textContent = `STAGE 3A SELFTEST ${passed}/${results.length}\n` +
        results.map(r => `[${r.pass ? 'PASS' : 'FAIL'}] ${r.id}: ${r.name} (${r.detail})`).join('\n');
    }
    console.log(`SELFTEST ${passed}/${results.length}`);
  }

  if (shouldRun()) {
    requestAnimationFrame(() => runChecks().catch(err => {
      console.error('SELFTEST ERROR:', err);
      global.__selftest = { done: true, passed: 0, total: 1, results: [{ id: 'ERR', name: 'Uncaught error', pass: false, detail: String(err) }] };
    }));
  }
})(window);

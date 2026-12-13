(function (global) {
  'use strict';

  function shouldRun() {
    return new URLSearchParams(window.location.search).has('selftest');
  }

  async function waitFrames(n) {
    for (let i = 0; i < (n || 2); i++) {
      await new Promise(r => requestAnimationFrame(r));
    }
  }

  function arraysEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  async function runChecks() {
    const app = global.__stage2App;
    const V = global.PenKernel.view;
    const Doc = global.PenKernel.document;
    const H = global.PenKernel.history;
    const P = global.PenKernel.pressure;
    const Col = global.PenKernel.colour;
    const PB = global.PenKernel.painterBrush;
    const viewCanvas = app.viewCanvas;
    const display = app.display;

    await display.readyPromise;
    await waitFrames(2);

    const results = [];
    function check(id, name, pass, detail) {
      results.push({ id, name, pass: Boolean(pass), detail });
    }

    const origDoc = app.getDoc();
    const origHist = app.getHistory();

    // ==================== STEP 5: VIEW CHECKS (V1-V8, V10-V13, PF7) ====================
    {
      const views = [
        new V.ViewTransform({ zoom: 2.5, angleDeg: 37, flipH: false, flipV: false, panX: 412.75, panY: -183.25 }),
        new V.ViewTransform({ zoom: 0.33, angleDeg: -125, flipH: true, flipV: false, panX: 1200.5, panY: 850.125 }),
        new V.ViewTransform({ zoom: 4.0, angleDeg: 90, flipH: false, flipV: true, panX: -500, panY: 2000 }),
        new V.ViewTransform({ zoom: 1.75, angleDeg: 180, flipH: true, flipV: true, panX: 15000.3, panY: -9400.7 })
      ];
      let maxErr = 0;
      for (const vw of views) {
        for (const [dx, dy] of [[0, 0], [123.456, 789.123], [3999.875, 2999.625]]) {
          const vp = vw.docToView(dx, dy);
          const back = vw.viewToDoc(vp.x, vp.y);
          maxErr = Math.max(maxErr, Math.hypot(back.x - dx, back.y - dy));
        }
      }
      check('V1', 'Screen->doc is exact inverse of doc->screen across 4 views (<=1e-6 px)',
        maxErr <= 1e-6, `maxErr=${maxErr.toExponential(2)}`);

      const vw2 = new V.ViewTransform({ zoom: 0.73, angleDeg: 12, flipH: false, flipV: false, panX: 180.4, panY: 95.6 });
      const ax = 345.25, ay = 211.75;
      const docB = vw2.viewToDoc(ax, ay);
      vw2.setZoomAbout(1.63, ax, ay);
      const e1 = Math.hypot(vw2.docToView(docB.x, docB.y).x - ax, vw2.docToView(docB.x, docB.y).y - ay);
      vw2.setAngleAbout(47.5, ax, ay);
      const e2 = Math.hypot(vw2.docToView(docB.x, docB.y).x - ax, vw2.docToView(docB.x, docB.y).y - ay);
      vw2.toggleFlipHAbout(ax, ay);
      const e3 = Math.hypot(vw2.docToView(docB.x, docB.y).x - ax, vw2.docToView(docB.x, docB.y).y - ay);
      vw2.toggleFlipVAbout(ax, ay);
      const e4 = Math.hypot(vw2.docToView(docB.x, docB.y).x - ax, vw2.docToView(docB.x, docB.y).y - ay);
      check('V2', 'Zooming, rotating, and flipping about a point keep anchor in place',
        Math.max(e1, e2, e3, e4) <= 1e-6, `maxErr=${Math.max(e1, e2, e3, e4).toExponential(2)}`);

      const d3 = new Doc.PainterDocument(200, 200, { initialLayers: 1 });
      const lp3 = d3.layers[0].pixels;
      for (const [cx, cy, r, g, b] of [[40, 50, 255, 0, 0], [150, 40, 0, 200, 0], [120, 160, 0, 80, 255]]) {
        for (let y = cy - 4; y <= cy + 4; y++) for (let x = cx - 4; x <= cx + 4; x++) {
          const o = (y * 200 + x) * 4; lp3[o] = r; lp3[o + 1] = g; lp3[o + 2] = b; lp3[o + 3] = 255;
        }
      }
      app.replaceDocument(d3);
      app.view.zoom = 1.8; app.view.angleDeg = 35; app.view.flipH = true; app.view.flipV = false;
      app.view.panX = viewCanvas.width * 0.55; app.view.panY = viewCanvas.height * 0.25;
      app.renderViewFull();
      let maxDiff3 = 0;
      for (const [dx, dy, er, eg, eb] of [[40, 50, 255, 0, 0], [150, 40, 0, 200, 0], [120, 160, 0, 80, 255]]) {
        const vp = app.view.docToView(dx + 0.5, dy + 0.5);
        const px = display.ctx.getImageData(Math.floor(vp.x), Math.floor(vp.y), 1, 1).data;
        maxDiff3 = Math.max(maxDiff3, Math.abs(px[0] - er), Math.abs(px[1] - eg), Math.abs(px[2] - eb));
      }
      check('V3', 'Coloured doc marks appear on screen where mapping predicts', maxDiff3 <= 3, `maxColorDiff=${maxDiff3}`);

      const d4 = new Doc.PainterDocument(64, 64, { initialLayers: 1 });
      const lp4 = d4.layers[0].pixels;
      let seed = 12345;
      for (let i = 0; i < 64 * 64; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; lp4[i * 4] = (seed >>> 24) & 255;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; lp4[i * 4 + 1] = (seed >>> 24) & 255;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; lp4[i * 4 + 2] = (seed >>> 24) & 255;
        lp4[i * 4 + 3] = 255;
      }
      app.replaceDocument(d4);
      let bad0 = 0, bad90 = 0;
      app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = false;
      app.view.zoom = 1.0; app.view.panX = 120.4; app.view.panY = 80.7; app.view.snapPanIfExact();
      app.renderViewFull();
      const r0 = display.ctx.getImageData(app.view.panX, app.view.panY, 64, 64).data;
      for (let i = 0; i < lp4.length; i++) if (r0[i] !== lp4[i]) bad0++;
      app.view.angleDeg = 90; app.view.zoom = 1.0; app.view.panX = 250.3; app.view.panY = 80.6; app.view.snapPanIfExact();
      app.renderViewFull();
      const r90 = display.ctx.getImageData(app.view.panX - 64, app.view.panY, 64, 64).data;
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
        const sO = (y * 64 + x) * 4, dO = (x * 64 + (63 - y)) * 4;
        if (r90[dO] !== lp4[sO] || r90[dO + 1] !== lp4[sO + 1] || r90[dO + 2] !== lp4[sO + 2]) bad90++;
      }
      check('V4', 'At 100% and 100% turned 90 deg, all 4096 random pixels copy unchanged',
        bad0 === 0 && bad90 === 0, `bad0=${bad0}, bad90=${bad90}`);

      const d5 = new Doc.PainterDocument(64, 64, { initialLayers: 1 });
      const lp5 = d5.layers[0].pixels;
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
        const v = ((x + y) & 1) === 0 ? 0 : 255;
        const o = (y * 64 + x) * 4; lp5[o] = v; lp5[o + 1] = v; lp5[o + 2] = v; lp5[o + 3] = 255;
      }
      app.replaceDocument(d5);
      app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = false;
      app.view.zoom = 4.0; app.view.panX = 40; app.view.panY = 40; app.renderViewFull();
      const b400 = display.ctx.getImageData(40, 40, 16, 16).data;
      let bad400 = 0;
      for (let vy = 0; vy < 16; vy++) for (let vx = 0; vx < 16; vx++) {
        if (b400[(vy * 16 + vx) * 4] !== ((((vx >> 2) + (vy >> 2)) & 1) === 0 ? 0 : 255)) bad400++;
      }
      app.view.zoom = 0.25; app.renderViewFull();
      const mid25 = display.ctx.getImageData(48, 48, 1, 1).data[0];
      check('V5', 'At 400% solid 4x4 blocks; at 25% checkerboard averages to grey',
        bad400 === 0 && mid25 > 80 && mid25 < 175, `bad400=${bad400}, mid25=${mid25}`);

      const v90 = new V.ViewTransform({ zoom: 1, angleDeg: 90 });
      const vFlip = new V.ViewTransform({ zoom: 1, flipH: true });
      check('V6', 'Tilt azimuth converted by view rotation and flip',
        Math.abs(v90.viewAzimuthToDoc(0) - (-Math.PI / 2)) < 1e-6 && Math.abs(Math.abs(vFlip.viewAzimuthToDoc(0)) - Math.PI) < 1e-6,
        'rot90=-90deg, flipH=180deg');

      const d7 = new Doc.PainterDocument(300, 300, { initialLayers: 1 });
      app.replaceDocument(d7);
      app.setBrush('round'); app.setBrushSize(10);
      app.view.zoom = 2.5; app.view.angleDeg = 33; app.view.flipH = true; app.view.flipV = false;
      app.view.panX = viewCanvas.width * 0.6; app.view.panY = viewCanvas.height * 0.2;
      app.renderViewFull();
      const cA = display.docToClient(app.view.docToView(100, 120).x, app.view.docToView(100, 120).y);
      const cB = display.docToClient(app.view.docToView(160, 150).x, app.view.docToView(160, 150).y);
      viewCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 201, pointerType: 'pen', isPrimary: true, clientX: cA.x, clientY: cA.y, buttons: 1, pressure: 0.8 }));
      viewCanvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 201, pointerType: 'pen', isPrimary: true, clientX: cB.x, clientY: cB.y, buttons: 1, pressure: 0.8 }));
      viewCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 201, pointerType: 'pen', isPrimary: true, clientX: cB.x, clientY: cB.y, buttons: 0, pressure: 0 }));
      check('V7', 'Pen stroke through 250% rotated flipped view lands on target doc pixels',
        d7.layers[0].pixels[(135 * 300 + 130) * 4 + 3] > 200 && d7.layers[0].pixels[(40 * 300 + 40) * 4 + 3] === 0,
        `midA=${d7.layers[0].pixels[(135 * 300 + 130) * 4 + 3]}`);

      const d8 = new Doc.PainterDocument(200, 200, { initialLayers: 1 });
      app.replaceDocument(d8);
      app.setBrush('pencil'); app.setBrushSize(28);
      app.view.zoom = 1.0; app.view.angleDeg = 90; app.view.flipH = false; app.view.flipV = false;
      app.view.panX = 300; app.view.panY = 80; app.renderViewFull();
      const vp8 = app.view.docToView(100, 100), cp8 = display.docToClient(vp8.x, vp8.y);
      viewCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 202, pointerType: 'pen', isPrimary: true, clientX: cp8.x, clientY: cp8.y, buttons: 1, pressure: 0.9, tiltX: 55, tiltY: 0 }));
      viewCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 202, pointerType: 'pen', isPrimary: true, clientX: cp8.x, clientY: cp8.y, buttons: 0, pressure: 0, tiltX: 55, tiltY: 0 }));
      let minX = 200, maxX = 0, minY = 200, maxY = 0;
      for (let y = 40; y < 160; y++) for (let x = 40; x < 160; x++) {
        if (d8.layers[0].pixels[(y * 200 + x) * 4 + 3] > 60) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
      check('V8', 'Tilted pen stroke through 90 deg view stretches along doc Y axis',
        (maxY - minY + 1) > (maxX - minX + 1) * 1.6, `docSpan=${maxX - minX + 1}x${maxY - minY + 1}`);
      app.setBrush('round'); app.setBrushSize(16);

      const vw10 = new V.ViewTransform();
      vw10.fitDocument(4000, 3000, 1000, 700);
      let saw100 = false, onLadder = true;
      for (let i = 0; i < 15; i++) {
        const z = vw10.stepZoomIn(500, 350);
        if (Math.abs(z - 1.0) < 1e-9) saw100 = true;
        if (!V.ZOOM_LADDER.some(r => Math.abs(r - z) < 1e-9)) onLadder = false;
        if (z >= 4.0) break;
      }
      check('V10', 'Zoom steps from Fit pass through exact 100% and land only on rungs', saw100 && onLadder, `saw100=${saw100}`);

      const vw11 = new V.ViewTransform({ zoom: 1, angleDeg: 0 });
      let inR = true, whole = true;
      for (let i = 0; i < 24; i++) {
        const a = vw11.stepRotateAbout(15, 300, 200);
        if (a < -180 || a > 180) inR = false;
        if (Math.abs(a - Math.round(a)) > 1e-9) whole = false;
      }
      const back0 = vw11.angleDeg === 0;
      vw11.stepRotateAbout(45, 300, 200); vw11.resetRotationAbout(300, 200);
      check('V11', 'Rotation steps whole deg in [-180,180], 24x15->0, reset->0',
        inR && whole && back0 && vw11.angleDeg === 0, `back0=${back0}`);

      const d12 = new Doc.PainterDocument(120, 120, { initialLayers: 1 });
      for (let y = 96; y <= 104; y++) for (let x = 56; x <= 64; x++) {
        const o = (y * 120 + x) * 4; d12.layers[0].pixels[o + 2] = 255; d12.layers[0].pixels[o + 3] = 255;
      }
      app.replaceDocument(d12);
      app.view.zoom = 1.0; app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = true;
      app.view.panX = 100; app.view.panY = 200; app.renderViewFull();
      const vTop = app.view.docToView(60, 20), vBot = app.view.docToView(60, 100);
      const pxBot = display.ctx.getImageData(Math.floor(vBot.x), Math.floor(vBot.y), 1, 1).data;
      check('V12', 'Mirroring top-to-bottom: upside down, exact inverse, tilt mirrored',
        vBot.y < vTop.y && pxBot[2] > 240 && Math.abs(app.view.viewAzimuthToDoc(Math.PI / 4) - (-Math.PI / 4)) < 1e-6,
        `vTopY=${vTop.y}, vBotY=${vBot.y}`);

      app.replaceDocument(origDoc, origHist);
      app.view.fitDocument(origDoc.width, origDoc.height, viewCanvas.width, viewCanvas.height);
      app.view.setZoomAbout(1.35, viewCanvas.width * 0.5, viewCanvas.height * 0.5);
      app.renderViewFull();
      const dcBefore = app.view.viewToDoc(viewCanvas.width * 0.5, viewCanvas.height * 0.5);
      const wBefore = viewCanvas.width;
      app.toggleCanvasOnly();
      await waitFrames(3);
      const wHidden = viewCanvas.width;
      const shiftPx = Math.hypot(
        app.view.docToView(dcBefore.x, dcBefore.y).x - viewCanvas.width * 0.5,
        app.view.docToView(dcBefore.x, dcBefore.y).y - viewCanvas.height * 0.5
      );
      app.toggleCanvasOnly();
      await waitFrames(3);
      check('V13', 'Tab canvas-only hides panels keeping doc centre within 1 devPx',
        wHidden > wBefore && shiftPx <= 1.0, `width=${wBefore}->${wHidden}, shift=${shiftPx.toFixed(3)}`);
    }

    // ==================== STEP 6: LAYERS, ERASER, UNDO, IMPORT/EXPORT (L1-L7, LM, PF6) ====================
    {
      // L1: 100% red on 50% opacity layer over white paper -> (255, 128, 128)
      const dl1 = new Doc.PainterDocument(32, 32, { initialLayers: 1 });
      dl1.layers[0].opacity = 0.5;
      const px1 = dl1.layers[0].pixels;
      for (let i = 0; i < 32 * 32; i++) { px1[i * 4] = 255; px1[i * 4 + 3] = 255; }
      const c1 = dl1.sampleCompositePixel(16, 16, true);
      check('L1', 'Red 100% on 50% layer over white paper composites to (255, 128, 128)',
        c1[0] === 255 && Math.abs(c1[1] - 128) <= 1 && Math.abs(c1[2] - 128) <= 1,
        `rgba=[${c1.join(',')}]`);

      // L2: Erasing top layer shows blue layer below while erasing AND after; top alpha becomes 0
      const dl2 = new Doc.PainterDocument(64, 64, { initialLayers: 2 });
      const bot = dl2.layers[0].pixels, top = dl2.layers[1].pixels;
      for (let i = 0; i < 64 * 64; i++) {
        bot[i * 4 + 2] = 255; bot[i * 4 + 3] = 255; // solid blue bottom
        top[i * 4] = 255; top[i * 4 + 3] = 255;     // solid red top
      }
      dl2.activeLayerId = dl2.layers[1].id;
      dl2.beginStroke({ erase: true, opacity: 1.0, blend: 'max' });
      dl2.stampMaskRound(32, 32, 12, 1.0, 1.0);
      const midDuring = dl2.sampleCompositePixel(32, 32, true);
      dl2.commitStroke();
      const midAfter = dl2.sampleCompositePixel(32, 32, true);
      const topAlphaAfter = top[(32 * 64 + 32) * 4 + 3];
      check('L2', 'Erasing top layer reveals blue layer below (live and committed); top alpha=0',
        midDuring[0] === 0 && midDuring[2] === 255 && midAfter[0] === 0 && midAfter[2] === 255 && topAlphaAfter === 0,
        `during=[${midDuring.join(',')}], after=[${midAfter.join(',')}], topA=${topAlphaAfter}`);

      // L3: Committing an airbrush stroke (stroke opacity 0.6, layer opacity 0.7) changes no pixel > 2/255
      const dl3 = new Doc.PainterDocument(64, 64, { initialLayers: 2 });
      const b3 = dl3.layers[0].pixels;
      for (let i = 0; i < 64 * 64; i++) { b3[i * 4 + 1] = 180; b3[i * 4 + 2] = 220; b3[i * 4 + 3] = 255; }
      dl3.layers[1].opacity = 0.7;
      dl3.activeLayerId = dl3.layers[1].id;
      dl3.beginStroke({ color: { r: 0.9, g: 0.2, b: 0.1 }, opacity: 0.6, erase: false, blend: 'flow' });
      for (let k = 0; k < 6; k++) dl3.stampMaskRound(32, 32, 18, 0.2, 0.3);
      const beforeImg = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) };
      const afterImg = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) };
      dl3.composeToImageData(beforeImg, 0, 0, 64, 64, true);
      dl3.commitStroke();
      dl3.composeToImageData(afterImg, 0, 0, 64, 64, true);
      let l3MaxDiff = 0;
      for (let i = 0; i < beforeImg.data.length; i++) {
        l3MaxDiff = Math.max(l3MaxDiff, Math.abs(beforeImg.data[i] - afterImg.data[i]));
      }
      check('L3', 'Committing airbrush stroke (0.6 on 0.7 layer) changes no pixel > 2/255',
        l3MaxDiff <= 2, `maxDiff=${l3MaxDiff}/255`);

      // L4: Undo gives exact original pixels; redo gives exact painted pixels
      const dl4 = new Doc.PainterDocument(128, 128, { initialLayers: 1 });
      const hl4 = new H.HistoryManager(dl4);
      const snapEmpty = new Uint8ClampedArray(dl4.layers[0].pixels);
      dl4.beginStroke({ color: { r: 0.2, g: 0.5, b: 0.8 }, opacity: 0.85, blend: 'max' });
      dl4.stampMaskRound(64, 64, 15, 1.0, 0.7);
      hl4.commitActiveStroke();
      const snapPainted = new Uint8ClampedArray(dl4.layers[0].pixels);
      hl4.undo();
      const afterUndoMatch = arraysEqual(dl4.layers[0].pixels, snapEmpty);
      hl4.redo();
      const afterRedoMatch = arraysEqual(dl4.layers[0].pixels, snapPainted);
      check('L4', 'Undo restores exact before-pixels; redo restores exact after-pixels',
        afterUndoMatch && afterRedoMatch, `undoMatch=${afterUndoMatch}, redoMatch=${afterRedoMatch}`);

      // L5: 60-pixel stroke on 2048x2048 document stores at most a few tiles (not 16 MB)
      const dl5 = new Doc.PainterDocument(2048, 2048, { initialLayers: 1 });
      const hl5 = new H.HistoryManager(dl5);
      dl5.beginStroke({ color: { r: 0, g: 0, b: 0 }, opacity: 1.0, blend: 'max' });
      for (let x = 200; x <= 260; x += 2) dl5.stampMaskRound(x, 220, 6, 1.0, 1.0);
      const c5 = hl5.commitActiveStroke();
      check('L5', '60px stroke on 2048x2048 stores only a few touched tiles (<100 KB)',
        c5.tilesCommitted >= 1 && c5.tilesCommitted <= 6 && c5.undoBytes < 100 * 1024,
        `tiles=${c5.tilesCommitted}, bytes=${(c5.undoBytes / 1024).toFixed(1)} KB`);

      // L6: Opacity, visibility, add, rename, duplicate, reorder (with stable identity!), delete all undo & redo
      const dl6 = new Doc.PainterDocument(64, 64, { initialLayers: 2 });
      const hl6 = new H.HistoryManager(dl6);
      const idA = dl6.layers[0].id;
      const idB = dl6.layers[1].id;
      dl6.activeLayerId = idA;
      dl6.beginStroke({ color: { r: 1, g: 0, b: 0 }, opacity: 1 });
      dl6.stampMaskRound(20, 20, 6, 1, 1);
      hl6.commitActiveStroke();
      const aPixels = new Uint8ClampedArray(dl6.layers[0].pixels);
      hl6.setLayerProp(idA, 'name', 'InkA');
      hl6.setLayerProp(idA, 'opacity', 0.4, 1.0);
      hl6.reorderLayer(idA, 1); // move A above B
      const added = hl6.addLayerAboveActive('Temp');
      const dup = hl6.duplicateActiveLayer();
      hl6.deleteActiveLayer(); // delete dup
      const orderBeforeUndo = dl6.layers.map(l => l.id).join(',');
      // Undo all 7 steps back to initial blank
      for (let s = 0; s < 7; s++) hl6.undo();
      const backToInitial = dl6.layers.length === 2 && dl6.layers[0].id === idA && dl6.layers[0].name === 'Layer 1' &&
        dl6.layers[0].opacity === 1.0 && dl6.layers[0].pixels[(20 * 64 + 20) * 4 + 3] === 0;
      // Redo all 7 steps
      for (let s = 0; s < 7; s++) hl6.redo();
      const layAAfter = dl6.getLayerById(idA);
      const forwardRestored = dl6.layers.map(l => l.id).join(',') === orderBeforeUndo &&
        layAAfter.name === 'InkA' && Math.abs(layAAfter.opacity - 0.4) < 1e-6 &&
        arraysEqual(layAAfter.pixels, aPixels) && dl6.getLayerById(added.id) !== null && dl6.getLayerById(dup.id) === null;
      check('L6', 'Add, rename, opacity, reorder (stable identity), duplicate, delete all undo & redo',
        backToInitial && forwardRestored, `backToInitial=${backToInitial}, forwardRestored=${forwardRestored}`);

      // L7: 40 strokes under 300 KB budget: oldest dropped, <= budget, undo all kept = exact checkpoint, redo = exact final; deleted layer charged
      const dl7 = new Doc.PainterDocument(512, 512, { initialLayers: 2 });
      const hl7 = new H.HistoryManager(dl7, { budgetBytes: 300 * 1024 });
      const checkpoints = [];
      for (let i = 0; i < 40; i++) {
        checkpoints.push(new Uint8ClampedArray(dl7.getActiveLayer().pixels));
        dl7.beginStroke({ color: { r: (i % 5) / 4, g: 0.3, b: 0.6 }, opacity: 1 });
        const cx = 32 + (i % 7) * 64, cy = 32 + Math.floor(i / 7) * 64;
        dl7.stampMaskRound(cx, cy, 8, 1, 1);
        hl7.commitActiveStroke();
      }
      const finalSnap = new Uint8ClampedArray(dl7.getActiveLayer().pixels);
      const kept = hl7.undoStack.length;
      const dropped = hl7.droppedCount;
      const underBudget = hl7.totalBytes <= 300 * 1024;
      const expectedOldestIdx = 40 - kept;
      for (let i = 0; i < kept; i++) hl7.undo();
      const oldestExact = arraysEqual(dl7.getActiveLayer().pixels, checkpoints[expectedOldestIdx]);
      for (let i = 0; i < kept; i++) hl7.redo();
      const finalExact = arraysEqual(dl7.getActiveLayer().pixels, finalSnap);
      // Deleted layer charged to budget: 512x512x4 = 1 MB > 300 KB -> must charge & stay under budget or drop!
      const dl7b = new Doc.PainterDocument(256, 256, { initialLayers: 2 }); // 256 KB per layer
      const hl7b = new H.HistoryManager(dl7b, { budgetBytes: 512 * 1024 });
      hl7b.deleteActiveLayer();
      const delCharged = hl7b.totalBytes >= 256 * 1024;
      check('L7', '40 strokes under 300KB budget drop oldest, keep exact undo/redo, charge deleted layer',
        dropped > 0 && kept > 0 && underBudget && oldestExact && finalExact && delCharged,
        `kept=${kept}, dropped=${dropped}, bytes=${(hl7.totalBytes / 1024).toFixed(0)}KB, oldestExact=${oldestExact}, finalExact=${finalExact}, delCharged=${delCharged}`);

      // LM-Refuse: hidden and locked layers refuse paint/erase/clear and add 0 history
      const dlR = new Doc.PainterDocument(64, 64, { initialLayers: 1 });
      const hlR = new H.HistoryManager(dlR);
      dlR.layers[0].locked = true;
      const rLockP = hlR.checkEditPermission('paint');
      const rLockC = hlR.clearActiveLayer();
      dlR.layers[0].locked = false;
      dlR.layers[0].visible = false;
      const rHidP = hlR.checkEditPermission('paint');
      const rHidC = hlR.clearActiveLayer();
      check('LM-Refuse', 'Hidden and locked layers refuse paint/clear with reason and 0 history added',
        !rLockP.ok && !rLockC.ok && !rHidP.ok && !rHidC.ok && hlR.undoStack.length === 0,
        `lock="${rLockP.reason}", hidden="${rHidP.reason}"`);

      // LM-AlphaLock: recolour alpha 0, 128, 255 preserving alpha; erasing does nothing
      const dlA = new Doc.PainterDocument(16, 16, { initialLayers: 1 });
      const pA = dlA.layers[0].pixels;
      // Pixel (4,4): alpha 0; (5,4): alpha 128 red (64,0,0,128); (6,4): alpha 255 red (255,0,0,255)
      pA[(4 * 16 + 5) * 4] = 64; pA[(4 * 16 + 5) * 4 + 3] = 128;
      pA[(4 * 16 + 6) * 4] = 255; pA[(4 * 16 + 6) * 4 + 3] = 255;
      dlA.layers[0].alphaLock = true;
      dlA.beginStroke({ color: { r: 0, g: 1, b: 0 }, opacity: 1.0, erase: false, blend: 'max' });
      dlA.stampMaskRound(5.5, 4.5, 4, 1.0, 1.0);
      dlA.commitStroke();
      const a0 = pA[(4 * 16 + 4) * 4 + 3];
      const pHalf = [pA[(4 * 16 + 5) * 4], pA[(4 * 16 + 5) * 4 + 1], pA[(4 * 16 + 5) * 4 + 3]];
      const pFull = [pA[(4 * 16 + 6) * 4], pA[(4 * 16 + 6) * 4 + 1], pA[(4 * 16 + 6) * 4 + 3]];
      // Attempt erase under alpha lock -> pixels unchanged
      const beforeErase = new Uint8ClampedArray(pA);
      dlA.beginStroke({ erase: true, opacity: 1.0, blend: 'max' });
      dlA.stampMaskRound(5.5, 4.5, 4, 1.0, 1.0);
      dlA.commitStroke();
      const eraseNoop = arraysEqual(pA, beforeErase);
      check('LM-AlphaLock', 'Alpha lock recolours without changing alpha 0/128/255; erasing does nothing',
        a0 === 0 && pHalf[2] === 128 && pHalf[1] >= 126 && pFull[2] === 255 && pFull[1] === 255 && eraseNoop,
        `a0=${a0}, half=[${pHalf.join(',')}], full=[${pFull.join(',')}], eraseNoop=${eraseNoop}`);

      // LM-ImportExport: import transparent image & oversized image; export PNG on paper & transparent (white stays opaque white!)
      const dlIE = new Doc.PainterDocument(120, 80, { initialLayers: 1 });
      const hlIE = new H.HistoryManager(dlIE);
      // Create a 40x20 source canvas with left half transparent, middle 40% black, right half opaque white
      const srcC = document.createElement('canvas');
      srcC.width = 40; srcC.height = 20;
      const sc = srcC.getContext('2d');
      sc.fillStyle = 'rgba(0,0,0,0.4)'; sc.fillRect(10, 0, 10, 20);
      sc.fillStyle = 'rgba(255,255,255,1)'; sc.fillRect(20, 0, 20, 20);
      const impLay = hlIE.importImageAsLayer(srcC, 'Sketch');
      // Also test oversized image (400x200 into 120x80 -> scaled proportionally to 120x60!)
      const bigC = document.createElement('canvas');
      bigC.width = 400; bigC.height = 200;
      bigC.getContext('2d').fillStyle = '#00ff00'; bigC.getContext('2d').fillRect(0, 0, 400, 200);
      const bigLay = hlIE.importImageAsLayer(bigC, 'Oversized');
      const scaledTopBlank = bigLay.pixels[(2 * 120 + 60) * 4 + 3] === 0; // letterboxed top bar
      const scaledMidGreen = bigLay.pixels[(40 * 120 + 60) * 4 + 1] === 255;
      hlIE.undo(); // remove Oversized in 1 undo step, leaving Sketch

      app.replaceDocument(dlIE, hlIE);
      const transBlob = await app.exportPngBlob(false);
      const paperBlob = await app.exportPngBlob(true);
      const transBmp = await createImageBitmap(transBlob);
      const tc = document.createElement('canvas'); tc.width = 120; tc.height = 80;
      tc.getContext('2d').drawImage(transBmp, 0, 0);
      const tData = tc.getContext('2d').getImageData(0, 0, 120, 80).data;
      // Centered 40x20 sits at x=[40..80), y=[30..50)
      const emptyPx = tData[(5 * 120 + 5) * 4 + 3];             // empty -> 0
      const partialPx = tData[(40 * 120 + 55) * 4 + 3];         // 40% black -> ~102
      const whiteOff = (40 * 120 + 70) * 4;                     // painted white -> (255,255,255,255)
      const whiteOk = tData[whiteOff] === 255 && tData[whiteOff + 1] === 255 && tData[whiteOff + 2] === 255 && tData[whiteOff + 3] === 255;
      const paperBmp = await createImageBitmap(paperBlob);
      const pc = document.createElement('canvas'); pc.width = 120; pc.height = 80;
      pc.getContext('2d').drawImage(paperBmp, 0, 0);
      const paperCornerA = pc.getContext('2d').getImageData(5, 5, 1, 1).data[3];
      check('LM-ImportExport', 'Import preserves transparency & scales oversized; PNG transparent keeps opaque white',
        scaledTopBlank && scaledMidGreen && emptyPx === 0 && Math.abs(partialPx - 102) <= 2 && whiteOk && paperCornerA === 255 && impLay !== null,
        `emptyA=${emptyPx}, partialA=${partialPx}, whiteOk=${whiteOk}, paperA=${paperCornerA}, scaledOk=${scaledTopBlank && scaledMidGreen}`);

      // PF6: Compose 256x256 of 3 layers + long diagonal stroke commit on 2048x2048
      const dPf6 = new Doc.PainterDocument(2048, 2048, { initialLayers: 3 });
      const hPf6 = new H.HistoryManager(dPf6);
      // Put some paint on bottom 2 layers so compositing loop does real work
      dPf6.layers[0].pixels.fill(128, 0, 2048 * 256 * 4);
      dPf6.layers[1].opacity = 0.6;
      dPf6.layers[1].pixels.fill(100, 0, 2048 * 256 * 4);
      const tmp256 = app.docCtx.createImageData(256, 256);
      dPf6.composeToImageData(tmp256, 0, 0, 256, 256, true); // warmup
      const tComp0 = performance.now();
      for (let i = 0; i < 10; i++) dPf6.composeToImageData(tmp256, 0, 0, 256, 256, true);
      const comp256Ms = (performance.now() - tComp0) / 10;

      // Warmup + timed long diagonal stroke commit (including tile undo capture!)
      for (let pass = 0; pass < 2; pass++) {
        dPf6.beginStroke({ color: { r: 0.1, g: 0.1, b: 0.1 }, opacity: 0.9, blend: 'max' });
        for (let i = 0; i <= 300; i++) {
          const t = i / 300;
          dPf6.stampMaskRound(100 + t * 1800, 100 + t * 1800, 8, 1.0, 1.0);
        }
        if (pass === 0) {
          hPf6.commitActiveStroke();
        } else {
          const tCom0 = performance.now();
          const ci = hPf6.commitActiveStroke();
          const comMs = performance.now() - tCom0;
          check('PF6', '3-layer 256x256 compose & 2048x2048 diagonal commit+undo within budget',
            comp256Ms < 10 && comMs < 20,
            `compose256=${comp256Ms.toFixed(2)}ms, diagCommit+Undo=${comMs.toFixed(2)}ms (${ci.tilesCommitted} tiles, ${(ci.undoBytes / 1024).toFixed(0)}KB)`);
        }
      }

      // Restore original doc cleanly
      app.replaceDocument(origDoc, origHist);
      app.view.fitDocument(origDoc.width, origDoc.height, viewCanvas.width, viewCanvas.height);
      app.renderViewFull();
    }

    // ==================== STEP 7: PRESSURE, SMOOTHING, CURVE EDITOR, PREVIEW (Q1-Q6, T6, S2-Preview) ====================
    {
      // Q1: Pressure curve properties
      const cLin = { low: 0.2, high: 0.8, bend: 0 };
      const cSoft = { low: 0.2, high: 0.8, bend: 0.6 };
      const cFirm = { low: 0.2, high: 0.8, bend: -0.6 };
      const belowZero = P.applyCurve(0, cLin) === 0 && P.applyCurve(0.19, cLin) === 0 && P.applyCurve(0.2, cLin) === 0;
      const aboveOne = P.applyCurve(0.8, cLin) === 1 && P.applyCurve(0.95, cLin) === 1 && P.applyCurve(1.0, cLin) === 1;
      const midLin = Math.abs(P.applyCurve(0.5, cLin) - 0.5) < 1e-6;
      const midSoft = P.applyCurve(0.5, cSoft) > 0.65;
      const midFirm = P.applyCurve(0.5, cFirm) < 0.35;
      let mono = true;
      for (const cv of [cLin, cSoft, cFirm]) {
        let prev = -1;
        for (let i = 0; i <= 200; i++) {
          const val = P.applyCurve(i / 200, cv);
          if (val < prev - 1e-12) mono = false;
          prev = val;
        }
      }
      check('Q1', 'Curve: 0<=low, 1>=high, linear at bend 0, soft/firm bend, non-decreasing',
        belowZero && aboveOne && midLin && midSoft && midFirm && mono,
        `midLin=${P.applyCurve(0.5, cLin).toFixed(3)}, soft=${P.applyCurve(0.5, cSoft).toFixed(3)}, firm=${P.applyCurve(0.5, cFirm).toFixed(3)}, mono=${mono}`);

      // Q2: Pressure smoothing cuts sample-to-sample wobble >50%; strength 0 changes nothing
      const noisyP = [];
      for (let i = 0; i < 60; i++) noisyP.push(0.12 + (i % 2 === 0 ? 0.04 : -0.04));
      function meanAbsDiff(arr) {
        let s = 0;
        for (let i = 1; i < arr.length; i++) s += Math.abs(arr[i] - arr[i - 1]);
        return s / (arr.length - 1);
      }
      const pRaw = new P.StrokePipeline({ pressureSmoothing: 0, positionSmoothing: 0, curve: { low: 0, high: 1, bend: 0 } });
      const pSm = new P.StrokePipeline({ pressureSmoothing: 0.75, positionSmoothing: 0, curve: { low: 0, high: 1, bend: 0 } });
      const outRaw = [], outSm = [];
      for (let i = 0; i < noisyP.length; i++) {
        const s = { x: i * 4, y: 50, pressure: noisyP[i], timeMs: i * 8 };
        outRaw.push(pRaw.pushContact(s).smoothedPressure);
        outSm.push(pSm.pushContact(s).smoothedPressure);
      }
      let zeroDiff = 0;
      for (let i = 0; i < noisyP.length; i++) zeroDiff = Math.max(zeroDiff, Math.abs(outRaw[i] - noisyP[i]));
      const rawWobble = meanAbsDiff(noisyP);
      const smWobble = meanAbsDiff(outSm);
      check('Q2', 'Pressure smoothing cuts noisy low-pressure wobble >50%; strength 0 unchanged',
        zeroDiff < 1e-9 && smWobble < rawWobble * 0.5,
        `rawWobble=${rawWobble.toFixed(4)}, smoothed=${smWobble.toFixed(4)} (${(smWobble / rawWobble * 100).toFixed(1)}%)`);

      // Q3: Position smoothing steadies a jittery line; strength 0 changes nothing
      const jitterPts = [];
      for (let i = 0; i < 60; i++) jitterPts.push({ x: 20 + i * 4, y: 100 + (i % 2 === 0 ? 6 : -6), pressure: 0.5, timeMs: i * 8 });
      const pos0 = new P.StrokePipeline({ positionSmoothing: 0, pressureSmoothing: 0, curve: { low: 0, high: 1, bend: 0 } });
      const posSm = new P.StrokePipeline({ positionSmoothing: 0.75, pressureSmoothing: 0, curve: { low: 0, high: 1, bend: 0 } });
      const y0 = [], ySm = [];
      let pos0Err = 0;
      for (let i = 0; i < jitterPts.length; i++) {
        const r0 = pos0.pushContact(jitterPts[i]);
        const rS = posSm.pushContact(jitterPts[i]);
        pos0Err = Math.max(pos0Err, Math.hypot(r0.x - jitterPts[i].x, r0.y - jitterPts[i].y));
        y0.push(r0.y); ySm.push(rS.y);
      }
      const rawJit = meanAbsDiff(y0), smJit = meanAbsDiff(ySm);
      check('Q3', 'Position smoothing cuts line jitter >50%; strength 0 unchanged',
        pos0Err < 1e-9 && smJit < rawJit * 0.5,
        `rawJit=${rawJit.toFixed(2)}px, smoothed=${smJit.toFixed(2)}px (${(smJit / rawJit * 100).toFixed(1)}%)`);

      // Q4: Strong smoothing (0.85) still puts ink at the last contact point (catch-up)
      const dq4 = new Doc.PainterDocument(320, 120, { initialLayers: 1 });
      const eq4 = new PB.PainterBrushEngine(dq4);
      const cfg4 = PB.createDefaultBrushConfigs().round;
      cfg4.size = 12; cfg4.positionSmoothing = 0.85; cfg4.pressureSmoothing = 0; cfg4.taper = 0; cfg4.hardness = 1;
      const samples4 = [];
      for (let i = 0; i <= 25; i++) samples4.push({ x: 20 + i * 10, y: 60, pressure: 0.8, timeMs: i * 8 }); // last contact at (270, 60)
      eq4.playStroke(samples4, cfg4, { color: { r: 0, g: 0, b: 0 }, erase: false });
      const endAlpha4 = dq4.layers[0].pixels[(60 * 320 + 270) * 4 + 3];
      const pastEndAlpha4 = dq4.layers[0].pixels[(60 * 320 + 295) * 4 + 3];
      check('Q4', 'With 0.85 position smoothing, catch-up leaves ink at last contact point',
        endAlpha4 > 150 && pastEndAlpha4 === 0, `alphaAt270=${endAlpha4}, alphaAt295=${pastEndAlpha4}`);

      // Q5: Taper thins both start & end vs middle; p=0.01 still respects minWidth
      const dq5 = new Doc.PainterDocument(360, 120, { initialLayers: 1 });
      const eq5 = new PB.PainterBrushEngine(dq5);
      const cfg5 = PB.createDefaultBrushConfigs().round;
      cfg5.size = 32; cfg5.taper = 80; cfg5.minWidth = 0; cfg5.positionSmoothing = 0; cfg5.pressureSmoothing = 0; cfg5.hardness = 1;
      const samples5 = [];
      for (let i = 0; i <= 60; i++) samples5.push({ x: 30 + i * 5, y: 60, pressure: 1.0, timeMs: i * 6 }); // x=30..330
      eq5.playStroke(samples5, cfg5, { color: { r: 0, g: 0, b: 0 }, erase: false });
      function colWidth(docObj, x) {
        let count = 0;
        const px = docObj.layers[0].pixels;
        for (let y = 0; y < docObj.height; y++) if (px[(y * docObj.width + x) * 4 + 3] > 100) count++;
        return count;
      }
      const wStart = colWidth(dq5, 42);
      const wMid = colWidth(dq5, 180);
      const wEnd = colWidth(dq5, 318);
      // Light pressure p=0.01 with minWidth=6
      const dq5m = new Doc.PainterDocument(120, 60, { initialLayers: 1 });
      const eq5m = new PB.PainterBrushEngine(dq5m);
      const cfg5m = PB.createDefaultBrushConfigs().round;
      cfg5m.size = 30; cfg5m.minWidth = 6; cfg5m.taper = 0; cfg5m.hardness = 1;
      eq5m.playStroke([
        { x: 20, y: 30, pressure: 0.01, timeMs: 0 },
        { x: 100, y: 30, pressure: 0.01, timeMs: 20 }
      ], cfg5m, { color: { r: 0, g: 0, b: 0 }, erase: false });
      const wMin = colWidth(dq5m, 60);
      check('Q5', 'Taper thins start & end vs middle; p=0.01 stays >= minWidth',
        wStart > 0 && wEnd > 0 && wStart < wMid * 0.65 && wEnd < wMid * 0.65 && wMid >= 26 && wMin >= 5,
        `taperW=[start:${wStart}, mid:${wMid}, end:${wEnd}], minW@p0.01=${wMin}px`);

      // Q6: Pressure inside dead zone puts down NO ink (not even minWidth)
      const dq6 = new Doc.PainterDocument(160, 80, { initialLayers: 1 });
      const eq6 = new PB.PainterBrushEngine(dq6);
      const cfg6 = PB.createDefaultBrushConfigs().round;
      cfg6.size = 24; cfg6.minWidth = 8; cfg6.taper = 0; cfg6.curve = { low: 0.25, high: 1.0, bend: 0 };
      eq6.playStroke([
        { x: 20, y: 40, pressure: 0.10, timeMs: 0 },
        { x: 80, y: 40, pressure: 0.20, timeMs: 10 },
        { x: 140, y: 40, pressure: 0.25, timeMs: 20 }
      ], cfg6, { color: { r: 0, g: 0, b: 0 }, erase: false });
      let maxA6 = 0;
      const p6 = dq6.layers[0].pixels;
      for (let i = 3; i < p6.length; i += 4) if (p6[i] > maxA6) maxA6 = p6[i];
      check('Q6', 'Pressure inside dead zone (<=low) puts down zero ink even with minWidth=8',
        maxA6 === 0, `maxAlpha=${maxA6}`);

      // T6 & S2-Preview: Curve editor square plot, node dragging & ordering, Stroke Corpus preview, zero ink & zero undo
      const dT6 = new Doc.PainterDocument(256, 256, { initialLayers: 1 });
      const hT6 = new H.HistoryManager(dT6);
      app.replaceDocument(dT6, hT6);
      const startsClosed = !app.bsBackdrop.classList.contains('open');
      app.setBrush('round');
      const savedCurve = Object.assign({}, app.activeBrushConfig().curve);
      app.openBrushSettings();
      await waitFrames(3);

      const cc = app.curveCanvas;
      const cr = cc.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const storeDiff = Math.abs(cc.width - cc.height);
      const cssDevDiff = Math.abs(cr.width * dpr - cr.height * dpr);
      const isSquare = cc.width >= 100 && storeDiff <= 1 && cssDevDiff <= 1.05;

      // Capture preview snapshot before curve drag
      const prevCtx = app.previewCanvas.getContext('2d');
      const prevBefore = new Uint8ClampedArray(prevCtx.getImageData(0, 0, app.previewCanvas.width, app.previewCanvas.height).data);
      let prevHasInk = false;
      for (let i = 0; i < prevBefore.length; i += 4) {
        if (prevBefore[i] < 245 || prevBefore[i + 1] < 245 || prevBefore[i + 2] < 245) { prevHasInk = true; break; }
      }

      // Drag high node from right edge (x=1.0) to ~70%
      const pad = 14;
      const innerCss = Math.min(cr.width, cr.height) - pad * 2;
      const highStartX = cr.left + pad + innerCss;
      const highY = cr.top + pad;
      const highTargetX = cr.left + pad + 0.70 * innerCss;
      cc.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 301, pointerType: 'pen', clientX: highStartX, clientY: highY, buttons: 1, pressure: 0.5 }));
      cc.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 301, pointerType: 'pen', clientX: highTargetX, clientY: highY, buttons: 1, pressure: 0.5 }));
      cc.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 301, pointerType: 'pen', clientX: highTargetX, clientY: highY, buttons: 0, pressure: 0 }));
      const highAfter = app.activeBrushConfig().curve.high;

      // Drag low node from left edge past high (to 95%!) -> must stop 1% short of high
      const lowStartX = cr.left + pad;
      const lowY = cr.top + pad + innerCss;
      const lowPastX = cr.left + pad + 0.95 * innerCss;
      cc.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 302, pointerType: 'pen', clientX: lowStartX, clientY: lowY, buttons: 1, pressure: 0.5 }));
      cc.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 302, pointerType: 'pen', clientX: lowPastX, clientY: lowY, buttons: 1, pressure: 0.5 }));
      cc.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 302, pointerType: 'pen', clientX: lowPastX, clientY: lowY, buttons: 0, pressure: 0 }));
      const lowAfter = app.activeBrushConfig().curve.low;
      const orderedGapOk = Math.abs(highAfter - 0.70) < 0.03 && lowAfter <= highAfter - 0.009 && lowAfter >= highAfter - 0.03;

      // Preview must have changed after shifting low up to 0.69!
      const prevAfter = prevCtx.getImageData(0, 0, app.previewCanvas.width, app.previewCanvas.height).data;
      let prevChanged = false;
      for (let i = 0; i < prevAfter.length; i++) if (prevAfter[i] !== prevBefore[i]) { prevChanged = true; break; }

      // Keyboard ArrowLeft nudges low down by 0.01
      cc.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      const keyNudged = app.activeBrushConfig().curve.low < lowAfter - 0.005;

      // Close via backdrop click + micro-drag (must NOT paint on underlying canvas!)
      const bRect = app.bsBackdrop.getBoundingClientRect();
      app.bsBackdrop.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 303, pointerType: 'pen', clientX: bRect.left + 10, clientY: bRect.top + 10, buttons: 1, pressure: 0.7 }));
      viewCanvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 303, pointerType: 'pen', clientX: bRect.left + 30, clientY: bRect.top + 30, buttons: 1, pressure: 0.7 }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 303, pointerType: 'pen', clientX: bRect.left + 30, clientY: bRect.top + 30, buttons: 0, pressure: 0 }));
      const closedByBackdrop = !app.bsBackdrop.classList.contains('open');

      // Also verify Escape closes
      app.openBrushSettings();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const closedByEsc = !app.bsBackdrop.classList.contains('open');

      const noInkT6 = !global.__penAppHasInk();
      const noUndoT6 = hT6.undoStack.length === 0;

      // Restore round curve & original doc
      Object.assign(app.activeBrushConfig().curve, savedCurve);
      app.replaceDocument(origDoc, origHist);
      app.view.fitDocument(origDoc.width, origDoc.height, viewCanvas.width, viewCanvas.height);
      app.renderViewFull();

      check('T6', 'Curve plot square <=1 devPx, nodes move & stay ordered, keyboard works, 0 ink, 0 undo',
        isSquare && orderedGapOk && keyNudged && noInkT6 && noUndoT6,
        `canvas=${cc.width}x${cc.height} (cssDevDiff=${cssDevDiff.toFixed(2)}), high=${highAfter.toFixed(2)}, low=${lowAfter.toFixed(2)}, key=${keyNudged}, ink=${!noInkT6}, undo=${hT6.undoStack.length}`);

      check('S2-Preview', 'Settings starts closed, Stroke Corpus preview updates on edit, backdrop/Esc close leaves 0 ink',
        startsClosed && prevHasInk && prevChanged && closedByBackdrop && closedByEsc && noInkT6 && noUndoT6,
        `startsClosed=${startsClosed}, prevInk=${prevHasInk}, prevChanged=${prevChanged}, backdrop=${closedByBackdrop}, esc=${closedByEsc}`);
    }

    // ==================== STEP 8: BRUSHES, TOOLS & COLOUR PICKER (T1-T5, S2-Hardness, K1-K9) ====================
    {
      function colWidth(docObj, layerIdx, x) {
        let count = 0;
        const px = docObj.layers[layerIdx].pixels;
        for (let y = 0; y < docObj.height; y++) if (px[(y * docObj.width + x) * 4 + 3] > 100) count++;
        return count;
      }

      // T1: Airbrush simulated clock (0.1s vs 0.6s in 16ms steps with 0 samples after down) + stall cap (<=10 dabs)
      function runAirbrushDuration(ms) {
        const da = new Doc.PainterDocument(120, 120, { initialLayers: 1 });
        const ea = new PB.PainterBrushEngine(da);
        const cfgA = PB.createDefaultBrushConfigs().airbrush;
        cfgA.size = 48; cfgA.flow = 0.04; cfgA.rateHz = 60;
        ea.begin({ x: 60, y: 60, pressure: 0.7, timeMs: 0 }, cfgA, { color: { r: 0, g: 0, b: 0 }, erase: false });
        for (let t = 16; t <= ms; t += 16) ea.advanceAirbrushClock(t);
        ea.end(null);
        return da.layers[0].pixels[(60 * 120 + 60) * 4 + 3];
      }
      const air01 = runAirbrushDuration(100);
      const air06 = runAirbrushDuration(600);
      // Stall clamp: single jump straight to 600ms must add at most 10 dabs
      const dStall = new Doc.PainterDocument(120, 120, { initialLayers: 1 });
      const eStall = new PB.PainterBrushEngine(dStall);
      const cfgSt = PB.createDefaultBrushConfigs().airbrush;
      eStall.begin({ x: 60, y: 60, pressure: 0.7, timeMs: 0 }, cfgSt, { color: { r: 0, g: 0, b: 0 }, erase: false });
      const stallDabs = eStall.advanceAirbrushClock(600);
      eStall.end(null);
      check('T1', 'Airbrush builds up over 0.6s vs 0.1s with 0 samples; stall jump caps at 10 dabs',
        air01 > 0 && air06 > air01 * 2.0 && stallDabs === 10,
        `alpha@0.1s=${air01}, alpha@0.6s=${air06}, stallDabs=${stallDabs}`);

      // T2: Pencil stretched along tilt (>1.6x) and round when upright (<1.15x), grain fixed to doc coords
      const dp2 = new Doc.PainterDocument(200, 120, { initialLayers: 1 });
      const ep2 = new PB.PainterBrushEngine(dp2);
      const cfgP2 = PB.createDefaultBrushConfigs().pencil;
      cfgP2.size = 24; cfgP2.grain = 0.45;
      // Tilted dab at (50,60), azimuth 0 (along +X), altitude 25 deg
      ep2.begin({ x: 50, y: 60, pressure: 0.9, azimuth: 0, altitude: 25 * Math.PI / 180, timeMs: 0 }, cfgP2, { color: { r: 0, g: 0, b: 0 } });
      ep2.end(null);
      // Upright dab at (150,60), altitude 90 deg
      ep2.begin({ x: 150, y: 60, pressure: 0.9, azimuth: 0, altitude: Math.PI / 2, timeMs: 10 }, cfgP2, { color: { r: 0, g: 0, b: 0 } });
      ep2.end(null);
      function bbox(docObj, x0, x1, y0, y1) {
        let minX = 9999, maxX = -1, minY = 9999, maxY = -1;
        const p = docObj.layers[0].pixels;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          if (p[(y * docObj.width + x) * 4 + 3] > 60) {
            if (x < minX) minX = x; if (x > maxX) maxX = x;
            if (y < minY) minY = y; if (y > maxY) maxY = y;
          }
        }
        return { w: maxX - minX + 1, h: maxY - minY + 1 };
      }
      const bTilt = bbox(dp2, 5, 95, 10, 110);
      const bUp = bbox(dp2, 105, 195, 10, 110);
      const tiltAspect = bTilt.w / Math.max(1, bTilt.h);
      const upAspect = Math.max(bUp.w, bUp.h) / Math.max(1, Math.min(bUp.w, bUp.h));
      check('T2', 'Pencil dab stretches >1.6x along tilt and stays round (<1.15x) when upright',
        tiltAspect > 1.6 && upAspect < 1.15,
        `tilted=${bTilt.w}x${bTilt.h} (${tiltAspect.toFixed(2)}x), upright=${bUp.w}x${bUp.h} (${upAspect.toFixed(2)}x)`);

      // S2-Hardness: Soft Round (hardness 0) keeps full centre coverage and nominal size while softening edge
      const dh = new Doc.PainterDocument(160, 80, { initialLayers: 1 });
      const eh = new PB.PainterBrushEngine(dh);
      const cfgHard = PB.createDefaultBrushConfigs().round;
      cfgHard.size = 32; cfgHard.hardness = 1.0;
      eh.begin({ x: 40, y: 40, pressure: 1.0, timeMs: 0 }, cfgHard, { color: { r: 0, g: 0, b: 0 } });
      eh.end(null);
      const cfgSoft = PB.createDefaultBrushConfigs().round;
      cfgSoft.size = 32; cfgSoft.hardness = 0.0;
      eh.begin({ x: 120, y: 40, pressure: 1.0, timeMs: 10 }, cfgSoft, { color: { r: 0, g: 0, b: 0 } });
      eh.end(null);
      const softCenterA = dh.layers[0].pixels[(40 * 160 + 120) * 4 + 3];
      const softMidEdgeA = dh.layers[0].pixels[(40 * 160 + 130) * 4 + 3]; // 10px from center (radius 16)
      const hardMidEdgeA = dh.layers[0].pixels[(40 * 160 + 50) * 4 + 3];
      check('S2-Hardness', 'Soft Round (hardness 0) keeps full centre coverage & smooth falloff vs Hard Round',
        softCenterA >= 245 && softMidEdgeA > 20 && softMidEdgeA < 200 && hardMidEdgeA === 255,
        `softCenter=${softCenterA}, soft@+10px=${softMidEdgeA}, hard@+10px=${hardMidEdgeA}`);

      // T3 & K8: Alt + pen contact picks exact colour from document composite (zoomed out & rotated!) and paints NOTHING
      const dt3 = new Doc.PainterDocument(200, 200, { initialLayers: 2 });
      const ht3 = new H.HistoryManager(dt3);
      // Paint solid (42, 165, 211) on layer 0 at (100,100) and solid grey (120, 120, 120) at (150, 100)
      for (let y = 80; y < 120; y++) {
        for (let x = 80; x < 120; x++) {
          const o = (y * 200 + x) * 4;
          dt3.layers[0].pixels[o] = 42; dt3.layers[0].pixels[o + 1] = 165; dt3.layers[0].pixels[o + 2] = 211; dt3.layers[0].pixels[o + 3] = 255;
        }
        for (let x = 135; x < 165; x++) {
          const o = (y * 200 + x) * 4;
          dt3.layers[0].pixels[o] = 120; dt3.layers[0].pixels[o + 1] = 120; dt3.layers[0].pixels[o + 2] = 120; dt3.layers[0].pixels[o + 3] = 255;
        }
      }
      dt3.activeLayerId = dt3.layers[1].id; // active layer 1 is blank!
      app.replaceDocument(dt3, ht3);
      app.view.zoom = 0.5; app.view.angleDeg = 27; app.view.flipH = false; app.view.flipV = false;
      app.view.panX = viewCanvas.width * 0.4; app.view.panY = viewCanvas.height * 0.3;
      app.renderViewFull();
      app.colourState.setFgHsv(215, 0.8, 0.8);
      app.syncColourUI();

      const vpT3 = app.view.docToView(100.5, 100.5);
      const cpT3 = display.docToClient(vpT3.x, vpT3.y);
      viewCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 401, pointerType: 'pen', isPrimary: true, altKey: true, clientX: cpT3.x, clientY: cpT3.y, buttons: 1, pressure: 0.7 }));
      viewCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 401, pointerType: 'pen', isPrimary: true, altKey: false, clientX: cpT3.x, clientY: cpT3.y, buttons: 0, pressure: 0 }));
      const picked1 = app.colourState.getFgRgb();
      const hueBeforeGreyPick = app.colourState.fg.h;
      // Now Alt-pick grey at (150, 100): must keep hueBeforeGreyPick!
      const vpGrey = app.view.docToView(150.5, 100.5);
      const cpGrey = display.docToClient(vpGrey.x, vpGrey.y);
      viewCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 402, pointerType: 'pen', isPrimary: true, altKey: true, clientX: cpGrey.x, clientY: cpGrey.y, buttons: 1, pressure: 0.7 }));
      viewCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 402, pointerType: 'pen', isPrimary: true, altKey: false, clientX: cpGrey.x, clientY: cpGrey.y, buttons: 0, pressure: 0 }));
      const pickedGrey = app.colourState.getFgRgb();
      const hueKeptOnGreyPick = Math.abs(app.colourState.fg.h - hueBeforeGreyPick) < 1e-6;
      // Verify active layer 1 has 0 ink and 0 undo steps
      let layer1Alpha = 0;
      for (let i = 3; i < dt3.layers[1].pixels.length; i += 4) if (dt3.layers[1].pixels[i] > layer1Alpha) layer1Alpha = dt3.layers[1].pixels[i];
      check('T3', 'Alt + pen contact picks exact composite colour from document data & paints nothing',
        picked1.r === 42 && picked1.g === 165 && picked1.b === 211 && layer1Alpha === 0 && ht3.undoStack.length === 0,
        `picked=[${picked1.r},${picked1.g},${picked1.b}], layer1MaxA=${layer1Alpha}, undo=${ht3.undoStack.length}`);
      check('K8', 'Alt + pen eyedropper updates colour picker, preserves hue on grey, paints nothing',
        picked1.r === 42 && picked1.g === 165 && picked1.b === 211 && pickedGrey.r === 120 && hueKeptOnGreyPick && layer1Alpha === 0,
        `grey=[${pickedGrey.r},${pickedGrey.g},${pickedGrey.b}], hueKept=${hueKeptOnGreyPick}`);

      // T4: Exported PNG is document size and holds document pixels (while view is zoomed out & rotated)
      const blobT4 = await app.exportPngBlob(true);
      const bmpT4 = await createImageBitmap(blobT4);
      const cT4 = document.createElement('canvas'); cT4.width = bmpT4.width; cT4.height = bmpT4.height;
      cT4.getContext('2d').drawImage(bmpT4, 0, 0);
      const pxT4 = cT4.getContext('2d').getImageData(100, 100, 1, 1).data;
      check('T4', 'Exported PNG matches document size (200x200) and exact document pixels',
        bmpT4.width === 200 && bmpT4.height === 200 && pxT4[0] === 42 && pxT4[1] === 165 && pxT4[2] === 211 && pxT4[3] === 255,
        `png=${bmpT4.width}x${bmpT4.height}, px@100,100=[${pxT4[0]},${pxT4[1]},${pxT4[2]},${pxT4[3]}]`);

      // T5: Per-brush independent curves (Round 10%..80% vs Pencil straight) + pen eraser end (buttons=32) leaves chosen brush intact
      const dt5 = new Doc.PainterDocument(240, 240, { initialLayers: 1 });
      const ht5 = new H.HistoryManager(dt5);
      app.replaceDocument(dt5, ht5);
      app.view.zoom = 1.0; app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = false;
      app.view.panX = 100; app.view.panY = 80; app.renderViewFull();

      const saveRound = JSON.parse(JSON.stringify(app.brushConfigs.round));
      const savePencil = JSON.parse(JSON.stringify(app.brushConfigs.pencil));
      app.setBrush('round');
      app.setEraseMode(false);
      app.brushConfigs.round.size = 32;
      app.brushConfigs.round.minWidth = 0;
      app.brushConfigs.round.taper = 0;
      app.brushConfigs.round.hardness = 1;
      app.brushConfigs.round.curve = { low: 0.10, high: 0.80, bend: 0 };
      app.brushConfigs.pencil.curve = { low: 0, high: 1, bend: 0 };
      app.brushConfigs.pencil.minWidth = 1.2;

      function dispatchDocStroke(x0, y0, x1, y1, p, buttons) {
        const c0 = display.docToClient(app.view.docToView(x0, y0).x, app.view.docToView(x0, y0).y);
        const c1 = display.docToClient(app.view.docToView(x1, y1).x, app.view.docToView(x1, y1).y);
        viewCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 405, pointerType: 'pen', isPrimary: true, clientX: c0.x, clientY: c0.y, buttons, pressure: p }));
        viewCanvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 405, pointerType: 'pen', isPrimary: true, clientX: c1.x, clientY: c1.y, buttons, pressure: p }));
        viewCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 405, pointerType: 'pen', isPrimary: true, clientX: c1.x, clientY: c1.y, buttons: 0, pressure: 0 }));
      }
      // Three Round strokes at 5%, 45%, 80% pressure
      dispatchDocStroke(20, 40, 100, 40, 0.05, 1);  // dead zone -> 0 px
      dispatchDocStroke(20, 100, 100, 100, 0.45, 1); // mid -> 16 px
      dispatchDocStroke(20, 170, 100, 170, 0.80, 1); // cap -> 32 px
      function bandHeight(docObj, x, yMin, yMax) {
        let count = 0;
        const px = docObj.layers[0].pixels;
        for (let y = yMin; y < yMax; y++) if (px[(y * docObj.width + x) * 4 + 3] > 100) count++;
        return count;
      }
      const w05 = bandHeight(dt5, 60, 10, 70);
      const w45 = bandHeight(dt5, 60, 75, 130);
      const w80 = bandHeight(dt5, 60, 140, 210);

      // Erase across the 80% stroke at x=60 using PEN ERASER END (buttons=32) while Round is selected!
      dispatchDocStroke(60, 150, 60, 190, 0.8, 32);
      const erasedMidA = dt5.layers[0].pixels[(170 * 240 + 60) * 4 + 3];
      const stillRound = app.getBrushId() === 'round' && app.getEraseMode() === false;

      // Switch to Pencil -> its curve must still be (0, 1, 0) and it must still paint at 5% pressure!
      app.setBrush('pencil');
      const pencilStraight = app.brushConfigs.pencil.curve.low === 0 && app.brushConfigs.pencil.curve.high === 1;
      dispatchDocStroke(140, 40, 210, 40, 0.05, 1);
      const pencilAt05 = bandHeight(dt5, 175, 25, 55);

      Object.assign(app.brushConfigs.round, saveRound);
      Object.assign(app.brushConfigs.pencil, savePencil);
      app.setBrush('round');

      check('T5', 'Round 10-80% gives 0/16/32px; Pencil curve independent & paints at 5%; pen eraser end leaves Round selected',
        w05 === 0 && Math.abs(w45 - 16) <= 2 && Math.abs(w80 - 32) <= 2 && pencilStraight && pencilAt05 > 0 && erasedMidA === 0 && stillRound,
        `roundW=[${w05},${w45},${w80}], pencil@5%=${pencilAt05}px, erasedA=${erasedMidA}, stillRound=${stillRound}`);

      // K1: 5,832 (18x18x18) RGB colours survive RGB -> HSV -> RGB exactly
      let k1Err = 0;
      for (let r = 0; r <= 255; r += 15) {
        for (let g = 0; g <= 255; g += 15) {
          for (let b = 0; b <= 255; b += 15) {
            const hsv = Col.rgbToHsv(r, g, b, 0);
            const back = Col.hsvToRgb(hsv.h, hsv.s, hsv.v);
            if (back.r !== r || back.g !== g || back.b !== b) k1Err++;
          }
        }
      }
      check('K1', '5,832 RGB colours survive RGB -> HSV -> RGB round-trip exactly',
        k1Err === 0, `checked=5832, mismatches=${k1Err}`);

      // K2: Hue kept through grey (saturation -> 0 -> back, AND picking a grey)
      const cs2 = new Col.ColourState();
      cs2.setFgHsv(210, 0.8, 0.7);
      cs2.setFgHsv(null, 0, 0.7);
      const hAfterS0 = cs2.fg.h;
      cs2.setFgHsv(null, 0.8, 0.7);
      const hAfterBack = cs2.fg.h;
      cs2.setFgRgb(128, 128, 128);
      const hAfterPickGrey = cs2.fg.h;
      check('K2', 'Hue is kept through grey (saturation 0 and back, and picking grey)',
        Math.abs(hAfterS0 - 210) < 1e-6 && Math.abs(hAfterBack - 210) < 1e-6 && Math.abs(hAfterPickGrey - 210) < 1e-6,
        `hues=[${hAfterS0}, ${hAfterBack}, ${hAfterPickGrey}]`);

      // K3: Hex #rgb and #rrggbb accepted; half-typed/invalid rejected without changing colour
      const cs3 = new Col.ColourState();
      const ok3a = cs3.setFgHex('#f0a');
      const rgb3a = cs3.getFgRgb();
      const ok3b = cs3.setFgHex('1a2b3c');
      const rgb3b = cs3.getFgRgb();
      const bad1 = cs3.setFgHex('#12');
      const bad2 = cs3.setFgHex('#gggggg');
      const bad3 = cs3.setFgHex('');
      const rgbAfterBad = cs3.getFgRgb();
      check('K3', 'Hex accepts #rgb and #rrggbb; rejects invalid/half-typed without changing colour',
        ok3a && rgb3a.r === 255 && rgb3a.g === 0 && rgb3a.b === 170 &&
        ok3b && rgb3b.r === 0x1a && rgb3b.g === 0x2b && rgb3b.b === 0x3c &&
        !bad1 && !bad2 && !bad3 &&
        rgbAfterBad.r === 0x1a && rgbAfterBad.g === 0x2b && rgbAfterBad.b === 0x3c,
        `short=${ok3a}, full=${ok3b}, badRejected=${!bad1 && !bad2 && !bad3}`);

      // K4: Dragging in HSV square: square within 1 devPx, S across, V up, clamps past edges, 0 ink, 0 undo
      const dk4 = new Doc.PainterDocument(128, 128, { initialLayers: 1 });
      const hk4 = new H.HistoryManager(dk4);
      app.replaceDocument(dk4, hk4);
      await waitFrames(2);
      const sv = app.svCanvas;
      const sr = sv.getBoundingClientRect();
      const dpr4 = window.devicePixelRatio || 1;
      const svSquareOk = sv.width >= 180 && Math.abs(sv.width - sv.height) <= 1 && Math.abs(sr.width * dpr4 - sr.height * dpr4) <= 1.05;
      app.colourState.setFgHsv(120, 0.5, 0.5);
      // Drag past top-right (+40px right, -40px up -> s=1, v=1) then past bottom-left (-40px left, +40px down -> s=0, v=0)
      sv.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 410, pointerType: 'pen', clientX: sr.left + sr.width * 0.5, clientY: sr.top + sr.height * 0.5, buttons: 1 }));
      sv.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 410, pointerType: 'pen', clientX: sr.right + 40, clientY: sr.top - 40, buttons: 1 }));
      const clampTR = { s: app.colourState.fg.s, v: app.colourState.fg.v };
      sv.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 410, pointerType: 'pen', clientX: sr.left - 40, clientY: sr.bottom + 40, buttons: 1 }));
      const clampBL = { s: app.colourState.fg.s, v: app.colourState.fg.v };
      sv.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 410, pointerType: 'pen', clientX: sr.left - 40, clientY: sr.bottom + 40, buttons: 0 }));
      check('K4', 'HSV square is square <=1 devPx; drag sets S/V, clamps past edges, 0 ink & 0 undo',
        svSquareOk && clampTR.s === 1 && clampTR.v === 1 && clampBL.s === 0 && clampBL.v === 0 && !global.__penAppHasInk() && hk4.undoStack.length === 0,
        `sv=${sv.width}x${sv.height}, TR=(${clampTR.s},${clampTR.v}), BL=(${clampBL.s},${clampBL.v})`);

      // K5: Recent colours: newest first, no duplicates, max 8
      const cs5 = new Col.ColourState();
      for (let i = 0; i < 10; i++) cs5.recordStrokeColor({ r: i * 25, g: 10, b: 20 });
      // Re-use colour #5 (r=125) -> moves to index 0 with no duplicate!
      cs5.recordStrokeColor({ r: 125, g: 10, b: 20 });
      const uniqueHex = new Set(cs5.recent.map(x => x.hex)).size;
      check('K5', 'Recent colours: newest first, no duplicates, capped at 8',
        cs5.recent.length === 8 && cs5.recent[0].r === 125 && cs5.recent[1].r === 225 && uniqueHex === 8,
        `len=${cs5.recent.length}, top2=[${cs5.recent[0].r},${cs5.recent[1].r}], unique=${uniqueHex}`);

      // K6: Colour joins recent ONLY on stroke use (not picker drag); single dab centre is exact picked RGB
      app.colourState.recent.length = 0;
      app.colourState.setFgRgb(213, 67, 149);
      app.syncColourUI();
      // Drag SV square to pick another colour -> recent must STILL be empty!
      sv.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 411, pointerType: 'pen', clientX: sr.left + sr.width * 0.75, clientY: sr.top + sr.height * 0.25, buttons: 1 }));
      sv.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 411, pointerType: 'pen', clientX: sr.left + sr.width * 0.75, clientY: sr.top + sr.height * 0.25, buttons: 0 }));
      const recentAfterDrag = app.colourState.recent.length;
      // Set exact colour (213, 67, 149) and paint 1 opaque hard Round dab at (64, 64)
      app.colourState.setFgRgb(213, 67, 149);
      app.syncColourUI();
      app.setBrush('round'); app.setEraseMode(false);
      const saveOp6 = app.brushConfigs.round.opacity;
      const saveH6 = app.brushConfigs.round.hardness;
      const saveSz6 = app.brushConfigs.round.size;
      app.brushConfigs.round.opacity = 1.0; app.brushConfigs.round.hardness = 1.0; app.brushConfigs.round.size = 20;
      app.view.zoom = 1.0; app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = false;
      app.view.panX = 120; app.view.panY = 80; app.renderViewFull();
      const cp6 = display.docToClient(app.view.docToView(64, 64).x, app.view.docToView(64, 64).y);
      viewCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 412, pointerType: 'pen', isPrimary: true, clientX: cp6.x, clientY: cp6.y, buttons: 1, pressure: 1.0 }));
      viewCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 412, pointerType: 'pen', isPrimary: true, clientX: cp6.x, clientY: cp6.y, buttons: 0, pressure: 0 }));
      const dabPx = dk4.sampleCompositePixel(64, 64, true);
      const recentAfterStroke = app.colourState.recent.length;
      const recentTopHex = recentAfterStroke > 0 ? app.colourState.recent[0].hex : '';
      app.brushConfigs.round.opacity = saveOp6; app.brushConfigs.round.hardness = saveH6; app.brushConfigs.round.size = saveSz6;
      check('K6', 'Colour joins recent only on stroke use (not picker drag); dab centre is exact picked RGB',
        recentAfterDrag === 0 && recentAfterStroke === 1 && recentTopHex === '#d54395' &&
        dabPx[0] === 213 && dabPx[1] === 67 && dabPx[2] === 149,
        `afterDrag=${recentAfterDrag}, afterStroke=${recentAfterStroke} (${recentTopHex}), dab=[${dabPx[0]},${dabPx[1]},${dabPx[2]}]`);

      // K7: Swap exchanges foreground and background exactly, and back
      app.colourState.fg = Col.rgbToHsv(200, 40, 80, 0);
      app.colourState.bg = Col.rgbToHsv(30, 190, 120, 0);
      app.syncColourUI();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true }));
      const swappedFg = app.colourState.getFgRgb();
      const swappedBg = app.colourState.getBgRgb();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'X', bubbles: true }));
      const backFg = app.colourState.getFgRgb();
      const backBg = app.colourState.getBgRgb();
      check('K7', 'Swap (X) exchanges foreground and background exactly, and back',
        swappedFg.r === 30 && swappedFg.g === 190 && swappedFg.b === 120 &&
        swappedBg.r === 200 && swappedBg.g === 40 && swappedBg.b === 80 &&
        backFg.r === 200 && backFg.g === 40 && backFg.b === 80 &&
        backBg.r === 30 && backBg.g === 190 && backBg.b === 120,
        `swappedFg=[${swappedFg.r},${swappedFg.g},${swappedFg.b}]`);

      // K9: OKLCH perceptual lightness puts yellow (~96.8%) far above blue (~45.2%) while both have HSV V=100%
      const lYellow = Col.rgbToOklchLightness(255, 255, 0) * 100;
      const lBlue = Col.rgbToOklchLightness(0, 0, 255) * 100;
      const vYellow = Col.rgbToHsv(255, 255, 0, 0).v;
      const vBlue = Col.rgbToHsv(0, 0, 255, 0).v;
      check('K9', 'OKLCH lightness puts yellow (~96.8%) far above blue (~45.2%) despite equal HSV V=100%',
        vYellow === 1 && vBlue === 1 && Math.abs(lYellow - 96.8) < 0.5 && Math.abs(lBlue - 45.2) < 0.5,
        `yellow L=${lYellow.toFixed(1)}% (V=100%), blue L=${lBlue.toFixed(1)}% (V=100%)`);

      // Reset colour state & original doc cleanly
      app.colourState.recent.length = 0;
      app.colourState.setFgRgb(20, 26, 36);
      app.colourState.bg = { h: 218, s: 0, v: 1 };
      app.syncColourUI();
      app.replaceDocument(origDoc, origHist);
      app.view.fitDocument(origDoc.width, origDoc.height, viewCanvas.width, viewCanvas.height);
      app.renderViewFull();
    }

    // ==================== STEP 9: FIVE COMBINED-FEATURE TESTS (CF1-CF5) ====================
    {
      function dispatchPenLine(x0, y0, x1, y1, p, buttons, pid) {
        const c0 = display.docToClient(app.view.docToView(x0, y0).x, app.view.docToView(x0, y0).y);
        const c1 = display.docToClient(app.view.docToView(x1, y1).x, app.view.docToView(x1, y1).y);
        const b = buttons === undefined ? 1 : buttons;
        const id = pid || 501;
        viewCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: id, pointerType: 'pen', isPrimary: true, clientX: c0.x, clientY: c0.y, buttons: b, pressure: p }));
        viewCanvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: id, pointerType: 'pen', isPrimary: true, clientX: c1.x, clientY: c1.y, buttons: b, pressure: p }));
        viewCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: id, pointerType: 'pen', isPrimary: true, clientX: c1.x, clientY: c1.y, buttons: 0, pressure: 0 }));
      }

      // CF1: Sketch to ink (import sketch -> lower opacity -> lock -> ink above incl. partial & opaque white -> hide -> export transparent PNG -> decode & verify)
      const d1 = new Doc.PainterDocument(160, 120, { initialLayers: 1 });
      const h1 = new H.HistoryManager(d1);
      app.replaceDocument(d1, h1);
      app.view.zoom = 1.0; app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = false;
      app.view.panX = 120; app.view.panY = 80; app.renderViewFull();

      const skCanvas = document.createElement('canvas'); skCanvas.width = 160; skCanvas.height = 120;
      const skCtx = skCanvas.getContext('2d');
      skCtx.fillStyle = 'rgba(80, 90, 110, 0.8)'; skCtx.fillRect(10, 10, 140, 100);
      const sketchLay = h1.importImageAsLayer(skCanvas, 'Sketch');
      h1.setLayerProp(sketchLay.id, 'opacity', 0.4, 1.0);
      h1.setLayerProp(sketchLay.id, 'locked', true, false);
      const undoBeforeRefuse = h1.undoStack.length;
      // Attempt to paint on locked sketch -> must be refused with 0 undo added!
      dispatchPenLine(30, 30, 80, 30, 0.8, 1, 501);
      const lockRefusedOk = h1.undoStack.length === undoBeforeRefuse;

      // Add ink layer above sketch; paint opaque black, 40% black, and deliberate opaque WHITE
      const inkLay = h1.addLayerAboveActive('Ink');
      app.setBrush('round'); app.setEraseMode(false);
      const svR1 = JSON.parse(JSON.stringify(app.brushConfigs.round));
      app.brushConfigs.round.size = 14; app.brushConfigs.round.hardness = 1.0; app.brushConfigs.round.taper = 0; app.brushConfigs.round.curve = { low: 0, high: 1, bend: 0 };

      app.brushConfigs.round.opacity = 1.0;
      app.colourState.setFgRgb(0, 0, 0); app.syncColourUI();
      dispatchPenLine(20, 30, 100, 30, 1.0, 1, 502); // opaque black

      app.brushConfigs.round.opacity = 0.4;
      app.colourState.setFgRgb(0, 0, 0); app.syncColourUI();
      dispatchPenLine(20, 60, 100, 60, 1.0, 1, 503); // 40% transparent black

      app.brushConfigs.round.opacity = 1.0;
      app.colourState.setFgRgb(255, 255, 255); app.syncColourUI();
      dispatchPenLine(20, 90, 100, 90, 1.0, 1, 504); // deliberate opaque WHITE

      // Hide sketch & export transparent PNG
      h1.setLayerProp(sketchLay.id, 'visible', false, true);
      const cf1Blob = await app.exportPngBlob(false);
      const cf1Bmp = await createImageBitmap(cf1Blob);
      const cf1C = document.createElement('canvas'); cf1C.width = 160; cf1C.height = 120;
      cf1C.getContext('2d').drawImage(cf1Bmp, 0, 0);
      const cf1D = cf1C.getContext('2d').getImageData(0, 0, 160, 120).data;
      const cf1EmptyA = cf1D[(10 * 160 + 145) * 4 + 3];
      const cf1PartialA = cf1D[(60 * 160 + 60) * 4 + 3];
      const wOff = (90 * 160 + 60) * 4;
      const cf1WhiteOk = cf1D[wOff] === 255 && cf1D[wOff + 1] === 255 && cf1D[wOff + 2] === 255 && cf1D[wOff + 3] === 255;
      Object.assign(app.brushConfigs.round, svR1);
      check('CF1', 'Combined Sketch-to-Ink: import, opacity, lock refuses paint, ink above, hide, transparent PNG keeps opaque white',
        lockRefusedOk && cf1Bmp.width === 160 && cf1Bmp.height === 120 && cf1EmptyA === 0 && Math.abs(cf1PartialA - 102) <= 3 && cf1WhiteOk && inkLay !== null,
        `lockRefused=${lockRefusedOk}, emptyA=${cf1EmptyA}, partialA=${cf1PartialA}, whiteOk=${cf1WhiteOk}`);

      // CF2: History across edits (paint A -> duplicate -> move copy below A -> erase copy; undo & redo each comparing pixels, order, selection & thumbnails; A intact)
      const d2 = new Doc.PainterDocument(120, 90, { initialLayers: 1 });
      const h2 = new H.HistoryManager(d2);
      app.replaceDocument(d2, h2);
      app.view.zoom = 1.0; app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = false;
      app.view.panX = 120; app.view.panY = 80; app.renderViewFull();
      app.setBrush('round'); app.setEraseMode(false);
      app.colourState.setFgRgb(200, 30, 50); app.syncColourUI();

      function captureState(docObj) {
        return {
          order: docObj.layers.map(l => l.id).join(','),
          activeId: docObj.activeLayerId,
          layers: docObj.layers.map(l => {
            const tc = app.getThumbCanvas(l.id);
            const tData = tc ? new Uint8ClampedArray(tc.getContext('2d').getImageData(0, 0, tc.width, tc.height).data) : null;
            return { id: l.id, pixels: new Uint8ClampedArray(l.pixels), thumb: tData };
          })
        };
      }
      function statesEqual(a, b) {
        if (a.order !== b.order || a.activeId !== b.activeId || a.layers.length !== b.layers.length) return false;
        for (let i = 0; i < a.layers.length; i++) {
          if (a.layers[i].id !== b.layers[i].id) return false;
          if (!arraysEqual(a.layers[i].pixels, b.layers[i].pixels)) return false;
          if (a.layers[i].thumb && b.layers[i].thumb && !arraysEqual(a.layers[i].thumb, b.layers[i].thumb)) return false;
        }
        return true;
      }

      const layAId = d2.layers[0].id;
      const snaps = [captureState(d2)]; // S0: blank A
      // Step 1: paint on A
      dispatchPenLine(20, 45, 100, 45, 1.0, 1, 510);
      const aPaintedSnap = new Uint8ClampedArray(d2.getLayerById(layAId).pixels);
      snaps.push(captureState(d2)); // S1: painted A
      // Step 2: duplicate A -> copy above A
      const copyLay = h2.duplicateActiveLayer();
      app.flushDirtyDocument(); app.updateThumbnail(copyLay.id); app.renderLayersPanel(false);
      snaps.push(captureState(d2)); // S2: duplicated
      // Step 3: move copy below A (index 0)
      h2.reorderLayer(copyLay.id, 0);
      app.flushDirtyDocument(); app.renderLayersPanel(false);
      snaps.push(captureState(d2)); // S3: copy below A
      // Step 4: erase middle of copy
      app.setBrush('eraser');
      dispatchPenLine(60, 20, 60, 70, 1.0, 1, 511);
      snaps.push(captureState(d2)); // S4: copy erased

      const aIntact = arraysEqual(d2.getLayerById(layAId).pixels, aPaintedSnap);
      let undoStepsOk = true;
      for (let step = 3; step >= 0; step--) {
        app.doUndo();
        if (!statesEqual(captureState(d2), snaps[step])) undoStepsOk = false;
      }
      let redoStepsOk = true;
      for (let step = 1; step <= 4; step++) {
        app.doRedo();
        if (!statesEqual(captureState(d2), snaps[step])) redoStepsOk = false;
      }
      app.setBrush('round');
      check('CF2', 'Combined History: paint->duplicate->reorder->erase; every undo & redo matches pixels, order, selection & thumbs; A intact',
        aIntact && undoStepsOk && redoStepsOk, `aIntact=${aIntact}, undoOk=${undoStepsOk}, redoOk=${redoStepsOk}`);

      // CF3: Opacity (20% round stroke self-crossing stays 20%; second 20% stroke over it gives 36%)
      const d3 = new Doc.PainterDocument(120, 120, { initialLayers: 1 });
      const e3 = new PB.PainterBrushEngine(d3);
      const cfg3 = PB.createDefaultBrushConfigs().round;
      cfg3.size = 16; cfg3.opacity = 0.20; cfg3.hardness = 1.0; cfg3.taper = 0; cfg3.curve = { low: 0, high: 1, bend: 0 };
      // Self-crossing figure-8 / loop stroke crossing (60, 60) twice within ONE stroke!
      e3.playStroke([
        { x: 20, y: 60, pressure: 1.0, timeMs: 0 },
        { x: 100, y: 60, pressure: 1.0, timeMs: 10 },
        { x: 60, y: 20, pressure: 1.0, timeMs: 20 },
        { x: 60, y: 100, pressure: 1.0, timeMs: 30 }
      ], cfg3, { color: { r: 0, g: 0, b: 0 }, erase: false });
      const aCross1 = d3.layers[0].pixels[(60 * 120 + 60) * 4 + 3]; // expect ~51 (20% of 255)
      // Second 20% stroke over (60, 60) -> 0.2 + 0.8*0.2 = 0.36 (~92)
      e3.playStroke([
        { x: 20, y: 60, pressure: 1.0, timeMs: 40 },
        { x: 100, y: 60, pressure: 1.0, timeMs: 50 }
      ], cfg3, { color: { r: 0, g: 0, b: 0 }, erase: false });
      const aCross2 = d3.layers[0].pixels[(60 * 120 + 60) * 4 + 3]; // expect ~92 (36% of 255)
      check('CF3', 'Combined Opacity: 20% self-crossing stroke stays 20% (~51); second 20% stroke gives 36% (~92)',
        Math.abs(aCross1 - 51) <= 2 && Math.abs(aCross2 - 92) <= 2,
        `stroke1CrossA=${aCross1} (${(aCross1 / 255 * 100).toFixed(1)}%), stroke2OverA=${aCross2} (${(aCross2 / 255 * 100).toFixed(1)}%)`);

      // CF4: Brush independence (Round curve 10%-80% bend 0 -> edit Pencil curve -> return to Round -> 5%/45%/80% paint 0/16/32 px wide)
      const d4 = new Doc.PainterDocument(220, 220, { initialLayers: 1 });
      const h4 = new H.HistoryManager(d4);
      app.replaceDocument(d4, h4);
      app.view.zoom = 1.0; app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = false;
      app.view.panX = 120; app.view.panY = 80; app.renderViewFull();
      const svR4 = JSON.parse(JSON.stringify(app.brushConfigs.round));
      const svP4 = JSON.parse(JSON.stringify(app.brushConfigs.pencil));

      app.setBrush('round'); app.setEraseMode(false);
      app.brushConfigs.round.size = 32; app.brushConfigs.round.minWidth = 0; app.brushConfigs.round.taper = 0; app.brushConfigs.round.hardness = 1;
      app.brushConfigs.round.curve = { low: 0.10, high: 0.80, bend: 0 };
      // Switch to Pencil and mutate its curve & size
      app.setBrush('pencil');
      app.brushConfigs.pencil.size = 60;
      app.brushConfigs.pencil.curve = { low: 0.30, high: 0.90, bend: 0.6 };
      // Return to Round and draw at 5%, 45%, 80%
      app.setBrush('round');
      dispatchPenLine(20, 40, 180, 40, 0.05, 1, 520);
      dispatchPenLine(20, 100, 180, 100, 0.45, 1, 521);
      dispatchPenLine(20, 170, 180, 170, 0.80, 1, 522);
      function bandW(docObj, x, y0, y1) {
        let c = 0; const p = docObj.layers[0].pixels;
        for (let y = y0; y < y1; y++) if (p[(y * docObj.width + x) * 4 + 3] > 100) c++;
        return c;
      }
      const cf4W5 = bandW(d4, 100, 10, 70);
      const cf4W45 = bandW(d4, 100, 75, 130);
      const cf4W80 = bandW(d4, 100, 140, 210);
      Object.assign(app.brushConfigs.round, svR4);
      Object.assign(app.brushConfigs.pencil, svP4);
      check('CF4', 'Combined Brush Independence: Round 10-80% survives Pencil edits; 5/45/80% paint 0/16/32 px wide',
        cf4W5 === 0 && Math.abs(cf4W45 - 16) <= 2 && Math.abs(cf4W80 - 32) <= 2,
        `widths=[${cf4W5}, ${cf4W45}, ${cf4W80}]`);

      // CF5: Workflow without a pen tester (sketch Pencil -> tune curve -> switch Round ink -> erase with Pencil erase mode -> Eraser -> return Pencil: size/curve/paint unchanged, lower layer intact)
      const d5 = new Doc.PainterDocument(200, 160, { initialLayers: 2 });
      const h5 = new H.HistoryManager(d5);
      // Paint reference pattern on lower layer 0
      for (let y = 20; y < 140; y++) for (let x = 20; x < 180; x++) {
        const o = (y * 200 + x) * 4;
        d5.layers[0].pixels[o] = 60; d5.layers[0].pixels[o + 1] = 120; d5.layers[0].pixels[o + 2] = 200; d5.layers[0].pixels[o + 3] = 255;
      }
      const lowerSnap = new Uint8ClampedArray(d5.layers[0].pixels);
      d5.activeLayerId = d5.layers[1].id;
      app.replaceDocument(d5, h5);
      app.view.zoom = 1.0; app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = false;
      app.view.panX = 120; app.view.panY = 80; app.renderViewFull();

      const svP5 = JSON.parse(JSON.stringify(app.brushConfigs.pencil));
      const svR5 = JSON.parse(JSON.stringify(app.brushConfigs.round));
      const svE5 = JSON.parse(JSON.stringify(app.brushConfigs.eraser));

      // 1. Sketch with Pencil & tune its size + curve
      app.setBrush('pencil'); app.setEraseMode(false);
      app.brushConfigs.pencil.size = 18;
      app.brushConfigs.pencil.curve = { low: 0.12, high: 0.85, bend: 0.25 };
      app.colourState.setFgRgb(20, 20, 20); app.syncColourUI();
      dispatchPenLine(30, 40, 170, 40, 0.7, 1, 530);
      const lowOk1 = arraysEqual(d5.layers[0].pixels, lowerSnap);

      // 2. Switch to Round to ink
      app.setBrush('round'); app.setEraseMode(false);
      app.brushConfigs.round.size = 12;
      dispatchPenLine(30, 80, 170, 80, 0.9, 1, 531);
      const lowOk2 = arraysEqual(d5.layers[0].pixels, lowerSnap);

      // 3. Erase with Pencil in erase mode across the Round ink line at x=80
      app.setBrush('pencil'); app.setEraseMode(true);
      dispatchPenLine(80, 60, 80, 100, 0.9, 1, 532);
      const pencilErasedOk = d5.layers[1].pixels[(80 * 200 + 80) * 4 + 3] < 100;
      const lowOk3 = arraysEqual(d5.layers[0].pixels, lowerSnap);

      // 4. Switch to Eraser brush and erase across x=120
      app.setBrush('eraser');
      dispatchPenLine(120, 60, 120, 100, 0.9, 1, 533);
      const eraserErasedOk = d5.layers[1].pixels[(80 * 200 + 120) * 4 + 3] === 0;
      const lowOk4 = arraysEqual(d5.layers[0].pixels, lowerSnap);

      // 5. Return to Pencil (paint mode): verify size, curve, and painting unchanged
      app.setBrush('pencil'); app.setEraseMode(false);
      const pCfg = app.brushConfigs.pencil;
      const pencilKept = pCfg.size === 18 && pCfg.curve.low === 0.12 && pCfg.curve.high === 0.85 && pCfg.curve.bend === 0.25;
      dispatchPenLine(30, 120, 170, 120, 0.7, 1, 534);
      const pencilRepainted = d5.layers[1].pixels[(120 * 200 + 100) * 4 + 3] > 60;
      const lowOk5 = arraysEqual(d5.layers[0].pixels, lowerSnap);

      Object.assign(app.brushConfigs.pencil, svP5);
      Object.assign(app.brushConfigs.round, svR5);
      Object.assign(app.brushConfigs.eraser, svE5);
      app.setBrush('round'); app.setEraseMode(false);
      app.replaceDocument(origDoc, origHist);
      app.view.fitDocument(origDoc.width, origDoc.height, viewCanvas.width, viewCanvas.height);
      app.renderViewFull();

      check('CF5', 'Combined Workflow: Pencil sketch->tune->Round ink->Pencil erase->Eraser->Pencil intact; lower layer untouched throughout',
        lowOk1 && lowOk2 && lowOk3 && lowOk4 && lowOk5 && pencilErasedOk && eraserErasedOk && pencilKept && pencilRepainted,
        `pencilKept=${pencilKept}, pencilErased=${pencilErasedOk}, eraserErased=${eraserErasedOk}, repainted=${pencilRepainted}, lowerIntact=${lowOk1 && lowOk2 && lowOk3 && lowOk4 && lowOk5}`);
    }

    // PF7 at end on restored 4000x3000 doc
    {
      const smallDocRect = { x: 1800, y: 1300, w: 128, h: 128 };
      app.renderViewDirtyDocRect(smallDocRect);
      display.ctx.getImageData(0, 0, 1, 1);
      const n = 10;
      const tSmall0 = performance.now();
      for (let i = 0; i < n; i++) { app.renderViewDirtyDocRect(smallDocRect); display.ctx.getImageData(0, 0, 1, 1); }
      const smallMs = (performance.now() - tSmall0) / n;
      const tFull0 = performance.now();
      for (let i = 0; i < n; i++) { app.renderViewFull(); display.ctx.getImageData(0, 0, 1, 1); }
      const fullMs = (performance.now() - tFull0) / n;
      check('PF7', 'Clipped dirty view redraw vs full view redraw (with 1px sync readback)',
        smallMs < 15 && fullMs < 40, `smallDirty=${smallMs.toFixed(2)}ms vs fullView=${fullMs.toFixed(2)}ms`);
    }

    const passed = results.filter(r => r.pass).length;
    const report = { done: true, stage: 'stage-2-step-9', passed, total: results.length, results };
    global.__selftest = report;

    const overlay = document.getElementById('selftest-overlay');
    if (overlay) {
      overlay.style.display = 'block';
      overlay.textContent = `SELFTEST ${passed}/${results.length}\n` +
        results.map(r => `[${r.pass ? 'PASS' : 'FAIL'}] ${r.id}: ${r.name} (${r.detail})`).join('\n');
    }
    console.log(`SELFTEST ${passed}/${results.length} ` + results.map(r => `${r.id}:${r.pass ? 'OK' : 'FAIL'}`).join(' '));
  }

  if (shouldRun()) {
    requestAnimationFrame(function () {
      runChecks().catch(function (err) {
        console.error('SELFTEST ERROR:', err);
        global.__selftest = { done: true, passed: 0, total: 1, results: [{ id: 'ERR', name: 'Uncaught error', pass: false, detail: String(err) }] };
      });
    });
  }
})(window);

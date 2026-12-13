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

  async function runChecks() {
    const app = global.__stage2App;
    const V = global.PenKernel.view;
    const Doc = global.PenKernel.document;
    const viewCanvas = app.viewCanvas;
    const display = app.display;

    await display.readyPromise;
    await waitFrames(2);

    const results = [];
    function check(id, name, pass, detail) {
      results.push({ id, name, pass: Boolean(pass), detail });
    }

    // ==================== V1: Exact inverse across 4 views ====================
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
    }

    // ==================== V2: Zoom, rotate, flip about point preserve anchor ====================
    {
      const vw = new V.ViewTransform({ zoom: 0.73, angleDeg: 12, flipH: false, flipV: false, panX: 180.4, panY: 95.6 });
      const ax = 345.25, ay = 211.75;
      const docBefore = vw.viewToDoc(ax, ay);
      vw.setZoomAbout(1.63, ax, ay);
      const e1 = Math.hypot(vw.docToView(docBefore.x, docBefore.y).x - ax, vw.docToView(docBefore.x, docBefore.y).y - ay);
      vw.setAngleAbout(47.5, ax, ay);
      const e2 = Math.hypot(vw.docToView(docBefore.x, docBefore.y).x - ax, vw.docToView(docBefore.x, docBefore.y).y - ay);
      vw.toggleFlipHAbout(ax, ay);
      const e3 = Math.hypot(vw.docToView(docBefore.x, docBefore.y).x - ax, vw.docToView(docBefore.x, docBefore.y).y - ay);
      vw.toggleFlipVAbout(ax, ay);
      const e4 = Math.hypot(vw.docToView(docBefore.x, docBefore.y).x - ax, vw.docToView(docBefore.x, docBefore.y).y - ay);
      const maxE = Math.max(e1, e2, e3, e4);
      check('V2', 'Zooming, rotating, and flipping about a point keep anchor doc point in place',
        maxE <= 1e-6, `maxAnchorErr=${maxE.toExponential(2)} px`);
    }

    // Save original doc to restore after tests
    const origDoc = app.getDoc();

    // ==================== V3: Coloured marks appear on screen where mapping says ====================
    {
      const d3 = new Doc.PainterDocument(200, 200, { initialLayers: 1 });
      const lay = d3.layers[0].pixels;
      function paintBlock(cx, cy, r, g, b) {
        for (let y = cy - 4; y <= cy + 4; y++) {
          for (let x = cx - 4; x <= cx + 4; x++) {
            const off = (y * 200 + x) * 4;
            lay[off] = r; lay[off + 1] = g; lay[off + 2] = b; lay[off + 3] = 255;
          }
        }
      }
      paintBlock(40, 50, 255, 0, 0);
      paintBlock(150, 40, 0, 200, 0);
      paintBlock(120, 160, 0, 80, 255);
      app.replaceDocument(d3);

      app.view.zoom = 1.8;
      app.view.angleDeg = 35;
      app.view.flipH = true;
      app.view.flipV = false;
      app.view.panX = viewCanvas.width * 0.55;
      app.view.panY = viewCanvas.height * 0.25;
      app.renderViewFull();

      const pts = [[40, 50, 255, 0, 0], [150, 40, 0, 200, 0], [120, 160, 0, 80, 255]];
      let maxDiff = 0;
      for (const [dx, dy, er, eg, eb] of pts) {
        const vp = app.view.docToView(dx + 0.5, dy + 0.5);
        const px = display.ctx.getImageData(Math.floor(vp.x), Math.floor(vp.y), 1, 1).data;
        maxDiff = Math.max(maxDiff, Math.abs(px[0] - er), Math.abs(px[1] - eg), Math.abs(px[2] - eb));
      }
      check('V3', 'Coloured doc marks appear on screen where view mapping predicts (zoomed, rotated, flipped)',
        maxDiff <= 3, `maxColorDiff=${maxDiff}`);
    }

    // ==================== V4: Exact 100% and 100% turned 90 deg copy all 4096 pixels unchanged ====================
    {
      const d4 = new Doc.PainterDocument(64, 64, { initialLayers: 1 });
      const lp = d4.layers[0].pixels;
      let seed = 12345;
      for (let i = 0; i < 64 * 64; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        lp[i * 4] = (seed >>> 24) & 255;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        lp[i * 4 + 1] = (seed >>> 24) & 255;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        lp[i * 4 + 2] = (seed >>> 24) & 255;
        lp[i * 4 + 3] = 255;
      }
      app.replaceDocument(d4);

      let bad0 = 0, bad90 = 0;
      // 0 deg, intentionally start with fractional pan -> snapPanIfExact must make it exact!
      app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = false;
      app.view.zoom = 1.0; app.view.panX = 120.4; app.view.panY = 80.7;
      app.view.snapPanIfExact();
      app.renderViewFull();
      const read0 = display.ctx.getImageData(app.view.panX, app.view.panY, 64, 64).data;
      for (let i = 0; i < lp.length; i++) if (read0[i] !== lp[i]) bad0++;

      // 90 deg CW: doc (x,y) -> view (panX - y - 1, panY + x)
      app.view.angleDeg = 90; app.view.zoom = 1.0; app.view.panX = 250.3; app.view.panY = 80.6;
      app.view.snapPanIfExact();
      app.renderViewFull();
      const read90 = display.ctx.getImageData(app.view.panX - 64, app.view.panY, 64, 64).data;
      for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
          const srcOff = (y * 64 + x) * 4;
          const vx = 63 - y;
          const vy = x;
          const dstOff = (vy * 64 + vx) * 4;
          if (read90[dstOff] !== lp[srcOff] || read90[dstOff + 1] !== lp[srcOff + 1] || read90[dstOff + 2] !== lp[srcOff + 2]) bad90++;
        }
      }
      check('V4', 'At 100% and 100% turned 90 deg, all 4096 random pixels copy unchanged',
        bad0 === 0 && bad90 === 0, `bad0=${bad0}, bad90=${bad90}`);
    }

    // ==================== V5: Resampling: 400% crisp blocks, 25% smoothed grey ====================
    {
      const d5 = new Doc.PainterDocument(64, 64, { initialLayers: 1 });
      const lp = d5.layers[0].pixels;
      for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
          const v = ((x + y) & 1) === 0 ? 0 : 255;
          const off = (y * 64 + x) * 4;
          lp[off] = v; lp[off + 1] = v; lp[off + 2] = v; lp[off + 3] = 255;
        }
      }
      app.replaceDocument(d5);

      // At 400%: each doc pixel is a solid 4x4 block (pure 0 or 255, no grey)
      app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = false;
      app.view.zoom = 4.0; app.view.panX = 40; app.view.panY = 40;
      app.renderViewFull();
      const b400 = display.ctx.getImageData(40, 40, 16, 16).data;
      let bad400 = 0;
      for (let vy = 0; vy < 16; vy++) {
        for (let vx = 0; vx < 16; vx++) {
          const dx = vx >> 2, dy = vy >> 2;
          const exp = ((dx + dy) & 1) === 0 ? 0 : 255;
          if (b400[(vy * 16 + vx) * 4] !== exp) bad400++;
        }
      }

      // At 25%: 1-pixel checkerboard averages to mid-grey (not pure 0 or 255)
      app.view.zoom = 0.25; app.view.panX = 40; app.view.panY = 40;
      app.renderViewFull();
      const mid25 = display.ctx.getImageData(48, 48, 1, 1).data[0];
      check('V5', 'At 400% each doc pixel is a solid 4x4 block; at 25% checkerboard averages to grey',
        bad400 === 0 && mid25 > 80 && mid25 < 175, `bad400=${bad400}, mid25=${mid25}`);
    }

    // ==================== V6: Tilt azimuth turned by view rotation & flip ====================
    {
      const v90 = new V.ViewTransform({ zoom: 1, angleDeg: 90, flipH: false, flipV: false });
      const a90 = v90.viewAzimuthToDoc(0); // leaning right on screen -> up (-pi/2) in doc
      const vFlip = new V.ViewTransform({ zoom: 1, angleDeg: 0, flipH: true, flipV: false });
      const aFlip = vFlip.viewAzimuthToDoc(0); // leaning right on screen -> left (pi) in doc
      const v6Ok = Math.abs(a90 - (-Math.PI / 2)) < 1e-6 && Math.abs(Math.abs(aFlip) - Math.PI) < 1e-6;
      check('V6', 'Tilt azimuth converted accurately by view rotation and flip',
        v6Ok, `rot90(0)=${(a90 * 180 / Math.PI).toFixed(1)}deg, flipH(0)=${(aFlip * 180 / Math.PI).toFixed(1)}deg`);
    }

    // ==================== V7: Script pen stroke through 250%, rotated, flipped view ====================
    {
      const d7 = new Doc.PainterDocument(300, 300, { initialLayers: 1 });
      app.replaceDocument(d7);
      app.setBrush('round');
      app.setBrushSize(10);
      app.view.zoom = 2.5;
      app.view.angleDeg = 33;
      app.view.flipH = true;
      app.view.flipV = false;
      app.view.panX = viewCanvas.width * 0.6;
      app.view.panY = viewCanvas.height * 0.2;
      app.renderViewFull();

      const targetDocA = { x: 100, y: 120 };
      const targetDocB = { x: 160, y: 150 };
      const vA = app.view.docToView(targetDocA.x, targetDocA.y);
      const vB = app.view.docToView(targetDocB.x, targetDocB.y);
      const cA = display.docToClient(vA.x, vA.y);
      const cB = display.docToClient(vB.x, vB.y);

      viewCanvas.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true, pointerId: 201, pointerType: 'pen', isPrimary: true,
        clientX: cA.x, clientY: cA.y, buttons: 1, pressure: 0.8
      }));
      viewCanvas.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true, pointerId: 201, pointerType: 'pen', isPrimary: true,
        clientX: cB.x, clientY: cB.y, buttons: 1, pressure: 0.8
      }));
      viewCanvas.dispatchEvent(new PointerEvent('pointerup', {
        bubbles: true, pointerId: 201, pointerType: 'pen', isPrimary: true,
        clientX: cB.x, clientY: cB.y, buttons: 0, pressure: 0
      }));

      const midA = d7.layers[0].pixels[(135 * 300 + 130) * 4 + 3];
      const farA = d7.layers[0].pixels[(40 * 300 + 40) * 4 + 3];
      check('V7', 'Pen stroke through 250% rotated flipped view lands on exact target doc pixels',
        midA > 200 && farA === 0, `midAlpha=${midA}, farAlpha=${farA}`);
    }

    // ==================== V8: Tilted pen stroke through 90 deg view stretches along doc Y axis ====================
    {
      const d8 = new Doc.PainterDocument(200, 200, { initialLayers: 1 });
      app.replaceDocument(d8);
      app.setBrush('pencil');
      app.setBrushSize(28);
      app.view.zoom = 1.0; app.view.angleDeg = 90; app.view.flipH = false; app.view.flipV = false;
      app.view.panX = 300; app.view.panY = 80;
      app.renderViewFull();

      const vp = app.view.docToView(100, 100);
      const cp = display.docToClient(vp.x, vp.y);
      // Pen leans right on screen (tiltX=55, tiltY=0) -> in 90 deg rotated view must stretch along doc Y axis!
      viewCanvas.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true, pointerId: 202, pointerType: 'pen', isPrimary: true,
        clientX: cp.x, clientY: cp.y, buttons: 1, pressure: 0.9, tiltX: 55, tiltY: 0
      }));
      viewCanvas.dispatchEvent(new PointerEvent('pointerup', {
        bubbles: true, pointerId: 202, pointerType: 'pen', isPrimary: true,
        clientX: cp.x, clientY: cp.y, buttons: 0, pressure: 0, tiltX: 55, tiltY: 0
      }));
      let minX = 200, maxX = 0, minY = 200, maxY = 0;
      const lp = d8.layers[0].pixels;
      for (let y = 40; y < 160; y++) {
        for (let x = 40; x < 160; x++) {
          if (lp[(y * 200 + x) * 4 + 3] > 60) {
            if (x < minX) minX = x; if (x > maxX) maxX = x;
            if (y < minY) minY = y; if (y > maxY) maxY = y;
          }
        }
      }
      const spanX = maxX - minX + 1, spanY = maxY - minY + 1;
      check('V8', 'Tilted pen stroke through 90 deg view stretches along doc Y axis',
        spanY > spanX * 1.6, `docSpan=${spanX}x${spanY}`);
      app.setBrush('round');
      app.setBrushSize(16);
    }

    // ==================== V10: Zoom steps from Fit pass through exact 100% & land only on rungs ====================
    {
      const vw = new V.ViewTransform();
      vw.fitDocument(4000, 3000, 1000, 700);
      let saw100 = false;
      let allOnLadder = true;
      const visited = [];
      for (let i = 0; i < 15; i++) {
        const z = vw.stepZoomIn(500, 350);
        visited.push(z);
        if (Math.abs(z - 1.0) < 1e-9) saw100 = true;
        if (!V.ZOOM_LADDER.some(r => Math.abs(r - z) < 1e-9)) allOnLadder = false;
        if (z >= 4.0) break;
      }
      check('V10', 'Zoom steps from Fit pass through exact 100% and land only on rungs',
        saw100 && allOnLadder, `visited=[${visited.slice(0, 8).join(',')}]`);
    }

    // ==================== V11: Rotation steps whole deg, [-180, 180], 24x15 deg -> 0, reset -> 0 ====================
    {
      const vw = new V.ViewTransform({ zoom: 1, angleDeg: 0 });
      let inRange = true, allWhole = true;
      for (let i = 0; i < 24; i++) {
        const a = vw.stepRotateAbout(15, 300, 200);
        if (a < -180 || a > 180) inRange = false;
        if (Math.abs(a - Math.round(a)) > 1e-9) allWhole = false;
      }
      const backToZero = vw.angleDeg === 0;
      vw.stepRotateAbout(45, 300, 200);
      vw.resetRotationAbout(300, 200);
      check('V11', 'Rotation steps stay in [-180,180] whole degrees, 24x15 returns 0, reset gives 0',
        inRange && allWhole && backToZero && vw.angleDeg === 0,
        `inRange=${inRange}, whole=${allWhole}, backToZero=${backToZero}, afterReset=${vw.angleDeg}`);
    }

    // ==================== V12: Mirroring top to bottom ====================
    {
      const d12 = new Doc.PainterDocument(120, 120, { initialLayers: 1 });
      const lp = d12.layers[0].pixels;
      // Red block near top (y=20), blue block near bottom (y=100)
      for (let y = 16; y <= 24; y++) for (let x = 56; x <= 64; x++) {
        const o = (y * 120 + x) * 4; lp[o] = 255; lp[o + 1] = 0; lp[o + 2] = 0; lp[o + 3] = 255;
      }
      for (let y = 96; y <= 104; y++) for (let x = 56; x <= 64; x++) {
        const o = (y * 120 + x) * 4; lp[o] = 0; lp[o + 1] = 0; lp[o + 2] = 255; lp[o + 3] = 255;
      }
      app.replaceDocument(d12);
      app.view.zoom = 1.0; app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = true;
      app.view.panX = 100; app.view.panY = 200;
      app.renderViewFull();

      const vTop = app.view.docToView(60, 20);
      const vBot = app.view.docToView(60, 100);
      const upsideDown = vBot.y < vTop.y; // bottom doc point appears HIGHER on screen
      const back = app.view.viewToDoc(vBot.x, vBot.y);
      const invOk = Math.hypot(back.x - 60, back.y - 100) < 1e-6;
      const pxBotOnScreen = display.ctx.getImageData(Math.floor(vBot.x), Math.floor(vBot.y), 1, 1).data;
      const tiltMirrored = Math.abs(app.view.viewAzimuthToDoc(Math.PI / 4) - (-Math.PI / 4)) < 1e-6;
      check('V12', 'Mirroring top-to-bottom: exact inverse, upside down on screen, tilt mirrored',
        upsideDown && invOk && pxBotOnScreen[2] > 240 && tiltMirrored,
        `vTopY=${vTop.y.toFixed(1)}, vBotY=${vBot.y.toFixed(1)}, blueR=${pxBotOnScreen[2]}, tiltOk=${tiltMirrored}`);
    }

    // ==================== V13: Tab hides panels keeping document centre within 1 device pixel ====================
    {
      app.replaceDocument(origDoc);
      app.view.fitDocument(origDoc.width, origDoc.height, viewCanvas.width, viewCanvas.height);
      app.view.setZoomAbout(1.35, viewCanvas.width * 0.5, viewCanvas.height * 0.5);
      app.renderViewFull();
      const docCenterBefore = app.view.viewToDoc(viewCanvas.width * 0.5, viewCanvas.height * 0.5);
      const wBefore = viewCanvas.width;
      app.toggleCanvasOnly();
      await waitFrames(3);
      const wHidden = viewCanvas.width;
      const docCenterHidden = app.view.viewToDoc(viewCanvas.width * 0.5, viewCanvas.height * 0.5);
      const shiftViewPx = Math.hypot(
        app.view.docToView(docCenterBefore.x, docCenterBefore.y).x - viewCanvas.width * 0.5,
        app.view.docToView(docCenterBefore.x, docCenterBefore.y).y - viewCanvas.height * 0.5
      );
      app.toggleCanvasOnly();
      await waitFrames(3);
      check('V13', 'Tab canvas-only hides panels and keeps document centre within 1 device px',
        wHidden > wBefore && shiftViewPx <= 1.0,
        `width=${wBefore}->${wHidden}, centerShift=${shiftViewPx.toFixed(3)} devPx, docBefore=(${docCenterBefore.x.toFixed(1)},${docCenterBefore.y.toFixed(1)}), docHidden=(${docCenterHidden.x.toFixed(1)},${docCenterHidden.y.toFixed(1)})`);
    }

    // ==================== PF7: Clipped dirty view redraw vs full view redraw (with readback sync) ====================
    {
      app.view.fitDocument(origDoc.width, origDoc.height, viewCanvas.width, viewCanvas.height);
      app.renderViewFull();
      const smallDocRect = { x: 1800, y: 1300, w: 128, h: 128 };
      // Warmup
      app.renderViewDirtyDocRect(smallDocRect);
      display.ctx.getImageData(0, 0, 1, 1);

      const n = 15;
      const tSmall0 = performance.now();
      for (let i = 0; i < n; i++) {
        app.renderViewDirtyDocRect(smallDocRect);
        display.ctx.getImageData(0, 0, 1, 1);
      }
      const smallMs = (performance.now() - tSmall0) / n;

      const tFull0 = performance.now();
      for (let i = 0; i < n; i++) {
        app.renderViewFull();
        display.ctx.getImageData(0, 0, 1, 1);
      }
      const fullMs = (performance.now() - tFull0) / n;
      check('PF7', 'Clipped dirty view redraw measured against full view redraw (with 1px sync readback)',
        smallMs < 15 && fullMs < 40,
        `smallDirty=${smallMs.toFixed(2)}ms vs fullView=${fullMs.toFixed(2)}ms (canvas=${viewCanvas.width}x${viewCanvas.height})`);
    }

    const passed = results.filter(r => r.pass).length;
    const report = { done: true, stage: 'stage-2-step-5', passed, total: results.length, results };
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

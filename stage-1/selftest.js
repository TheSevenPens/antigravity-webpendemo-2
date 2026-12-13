(function (global) {
  'use strict';

  function shouldRun() {
    return new URLSearchParams(window.location.search).has('selftest');
  }

  function approx(a, b, tol) {
    return Math.abs(a - b) <= tol;
  }

  async function runChecks() {
    const app = global.__stage1App;
    const S = global.PenKernel.surface;
    const L = global.PenKernel.layers;
    const canvas = app.canvas;
    const marker = app.marker;
    const display = app.display;

    await display.readyPromise;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

    const results = [];
    function check(id, name, pass, detail) {
      results.push({ id, name, pass: Boolean(pass), detail });
    }

    // ==================== LAYER 0 (Z1-Z6) ====================
    {
      const rect = canvas.getBoundingClientRect();
      const cx = rect.left + 80.375;
      const cy = rect.top + 60.625;

      function send(type, init) {
        canvas.dispatchEvent(new PointerEvent(type, Object.assign({
          bubbles: true, cancelable: true, pointerId: 1, isPrimary: true
        }, init)));
      }

      app.clear();
      send('pointermove', { pointerType: 'mouse', clientX: cx, clientY: cy, buttons: 0, pressure: 0 });
      send('pointerdown', { pointerType: 'mouse', clientX: cx, clientY: cy, buttons: 1, pressure: 0.5 });
      send('pointerup', { pointerType: 'mouse', clientX: cx, clientY: cy, buttons: 0, pressure: 0 });
      app.renderNow();
      const z5Summary = document.getElementById('diag-summary').textContent;
      const z5Status = document.getElementById('status-line').textContent;
      check('Z5', 'Mouse-only input is reported as no pen events',
        /no pen events/i.test(z5Summary) && /mouse/i.test(z5Status),
        `summary="${z5Summary}", status="${z5Status}"`);

      app.clear();
      send('pointermove', { pointerType: 'pen', pointerId: 11, clientX: cx, clientY: cy, buttons: 0, pressure: 0 });
      const hoverDisplay = marker.style.display;
      const hoverContactClass = marker.classList.contains('contact');

      send('pointerdown', { pointerType: 'pen', pointerId: 11, clientX: cx + 10.25, clientY: cy + 5.75, buttons: 1, pressure: 0.25, tiltX: 15, tiltY: -22, twist: 135 });
      const touchDisplay = marker.style.display;
      const touchContactClass = marker.classList.contains('contact');
      const touchEraserClass = marker.classList.contains('eraser');

      send('pointermove', { pointerType: 'pen', pointerId: 11, clientX: cx + 20.5, clientY: cy + 12.125, buttons: 3, pressure: 0.72, tiltX: 18, tiltY: -25, twist: 225 });
      send('pointerup', { pointerType: 'pen', pointerId: 11, clientX: cx + 20.5, clientY: cy + 12.125, buttons: 0, pressure: 0 });
      app.renderNow();

      const roType = document.getElementById('ro-pointer-type').textContent;
      const logText = document.getElementById('event-log').textContent;
      const summary = app.tracker.getSummary();
      check('Z1', 'Pointer events reach the readout and the log',
        roType === 'pen' && app.tracker.state.log.length >= 4 && logText.includes('pointerdown'),
        `roType="${roType}", logCount=${app.tracker.state.log.length}`);

      check('Z2', 'Pen recognized with varying pressure, hover and contact counted',
        summary.seenPen && summary.pressureVaries && summary.hoverCount >= 1 && summary.contactCount >= 2,
        `distinctPressures=${summary.distinctPressures}, hover=${summary.hoverCount}, contact=${summary.contactCount}`);

      check('Z3', 'Tilt, twist and barrel button are reported',
        summary.tiltSeen && summary.twistNonZeroSeen && summary.barrelSeen &&
        document.getElementById('ro-twist').textContent.includes('seen'),
        `tilt=${summary.tiltSeen}, twist=${summary.twistNonZeroSeen}, barrel=${summary.barrelSeen}`);

      const xyNote = document.getElementById('ro-xy-note').textContent;
      const xyVal = document.getElementById('ro-xy').textContent;
      check('Z4', 'Fractional positions are labelled as display scaling',
        /display scaling/i.test(xyNote) && /\d+\.\d/.test(xyVal),
        `xy="${xyVal}"`);

      send('pointerdown', { pointerType: 'pen', pointerId: 12, clientX: cx + 30, clientY: cy + 20, buttons: 32, button: 5, pressure: 0.6 });
      const eraserDisplay = marker.style.display;
      const eraserClass = marker.classList.contains('eraser');
      send('pointerup', { pointerType: 'pen', pointerId: 12, clientX: cx + 30, clientY: cy + 20, buttons: 0, button: 5, pressure: 0 });
      send('pointerleave', { pointerType: 'pen', pointerId: 12, clientX: cx + 30, clientY: cy + 20, buttons: 0, pressure: 0 });
      const leaveDisplay = marker.style.display;

      check('Z6', 'Pen marker: ring on hover, dot on touch, red for eraser, gone on leave',
        hoverDisplay === 'block' && !hoverContactClass &&
        touchDisplay === 'block' && touchContactClass && !touchEraserClass &&
        eraserDisplay === 'block' && eraserClass &&
        leaveDisplay === 'none',
        `hover=${hoverDisplay}, touch=${touchDisplay}, eraser=${eraserDisplay}/${eraserClass}, leave=${leaveDisplay}`);
      app.clear();
    }

    // ==================== LAYER 1: SURFACE (S1-S4, PF1) ====================
    {
      const black = S.premulColor(0, 0, 0, 1);

      // S1: whole-pixel rectangle
      const s1 = new S.Surface(32, 32);
      s1.fillRect(10, 12, 5, 4, black, 'copy');
      let s1Ok = true;
      for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 32; x++) {
          const inside = x >= 10 && x < 15 && y >= 12 && y < 16;
          const a = s1.getPixel(x, y)[3];
          if (inside ? !approx(a, 1, 1e-6) : !approx(a, 0, 1e-6)) { s1Ok = false; break; }
        }
        if (!s1Ok) break;
      }
      check('S1', 'Whole-pixel rectangle covers exact pixels and none outside', s1Ok, 'rect=[10,12,5,4]');

      // S2: half-pixel offset rectangle splits coverage 50/50
      const s2 = new S.Surface(32, 32);
      s2.fillRect(10.5, 12, 1, 1, black, 'copy');
      const leftA = s2.getPixel(10, 12)[3];
      const rightA = s2.getPixel(11, 12)[3];
      const beforeA = s2.getPixel(9, 12)[3];
      const afterA = s2.getPixel(12, 12)[3];
      check('S2', 'Half-pixel rectangle splits coverage 50/50',
        approx(leftA, 0.5, 1e-6) && approx(rightA, 0.5, 1e-6) && approx(beforeA, 0, 1e-6) && approx(afterA, 0, 1e-6),
        `a[9]=${beforeA}, a[10]=${leftA}, a[11]=${rightA}, a[12]=${afterA}`);

      // S3: lines at 12 angles stay on ideal path (< 0.1 px error)
      const angles = [0, 15, 30, 44, 45, 46, 60, 90, 135, 180, 225, 315];
      let maxErr = 0;
      let worstAngle = 0;
      const s3 = new S.Surface(160, 160);
      for (const deg of angles) {
        s3.clear();
        const rad = deg * Math.PI / 180;
        const len = 60;
        const x0 = 80 - Math.cos(rad) * (len / 2);
        const y0 = 80 - Math.sin(rad) * (len / 2);
        const x1 = 80 + Math.cos(rad) * (len / 2);
        const y1 = 80 + Math.sin(rad) * (len / 2);
        s3.drawLine(x0, y0, x1, y1, 3.0, black, 'copy');

        const dx = x1 - x0;
        const dy = y1 - y0;
        const shallow = Math.abs(dx) >= Math.abs(dy);
        if (shallow) {
          const cStart = Math.ceil(Math.min(x0, x1) + 4);
          const cEnd = Math.floor(Math.max(x0, x1) - 4);
          for (let px = cStart; px <= cEnd; px++) {
            const cx = px + 0.5;
            const idealY = y0 + ((cx - x0) / dx) * dy;
            let sumW = 0, sumYW = 0;
            for (let py = 0; py < 160; py++) {
              const a = s3.getPixel(px, py)[3];
              if (a > 0) { sumW += a; sumYW += (py + 0.5) * a; }
            }
            const err = sumW > 0 ? Math.abs((sumYW / sumW) - idealY) : 99;
            if (err > maxErr) { maxErr = err; worstAngle = deg; }
          }
        } else {
          const rStart = Math.ceil(Math.min(y0, y1) + 4);
          const rEnd = Math.floor(Math.max(y0, y1) - 4);
          for (let py = rStart; py <= rEnd; py++) {
            const cy = py + 0.5;
            const idealX = x0 + ((cy - y0) / dy) * dx;
            let sumW = 0, sumXW = 0;
            for (let px = 0; px < 160; px++) {
              const a = s3.getPixel(px, py)[3];
              if (a > 0) { sumW += a; sumXW += (px + 0.5) * a; }
            }
            const err = sumW > 0 ? Math.abs((sumXW / sumW) - idealX) : 99;
            if (err > maxErr) { maxErr = err; worstAngle = deg; }
          }
        }
      }
      check('S3', 'Lines at 12 angles stay on ideal path (<0.1 px)',
        maxErr < 0.1, `maxErr=${maxErr.toFixed(4)} px at ${worstAngle} deg`);

      // S4: dab total coverage within 1% of pi*r^2
      const s4 = new S.Surface(64, 64);
      const r = 12.3;
      s4.stampRoundDab(32.25, 31.75, r, black, 'copy');
      let sumCov = 0;
      for (let i = 3; i < s4.data.length; i += 4) sumCov += s4.data[i];
      const expectedArea = Math.PI * r * r;
      const relErr = Math.abs(sumCov - expectedArea) / expectedArea;
      check('S4', 'Round dab total coverage within 1% of pi*r^2',
        relErr < 0.01, `measured=${sumCov.toFixed(2)}, expected=${expectedArea.toFixed(2)}, relErr=${(relErr * 100).toFixed(3)}%`);

      // PF1: 100 round dabs (50 px) < 0.1 ms/dab, 100 elliptical dabs (70x20 px) < 0.25 ms/dab
      const pf1Surf = new S.Surface(256, 256);
      for (let i = 0; i < 10; i++) pf1Surf.stampRoundDab(128, 128, 25, black, 'max');
      const tR0 = performance.now();
      for (let i = 0; i < 100; i++) pf1Surf.stampRoundDab(100 + (i % 50) * 0.5, 100 + (i % 40) * 0.5, 25, black, 'max');
      const roundAvg = (performance.now() - tR0) / 100;

      for (let i = 0; i < 10; i++) pf1Surf.stampEllipticalDab(128, 128, 35, 10, 0.7, black, 'max');
      const tE0 = performance.now();
      for (let i = 0; i < 100; i++) pf1Surf.stampEllipticalDab(100 + (i % 50) * 0.5, 100 + (i % 40) * 0.5, 35, 10, i * 0.06, black, 'max');
      const ellAvg = (performance.now() - tE0) / 100;

      check('PF1', 'Dab speed: round 50px <0.1ms, ellipse 70x20px <0.25ms',
        roundAvg < 0.1 && ellAvg < 0.25,
        `round=${roundAvg.toFixed(4)}ms/dab, ellipse=${ellAvg.toFixed(4)}ms/dab`);
    }

    // ==================== LAYER 2: LAYERS & COMPOSITING (C1-C4, PF2) ====================
    {
      // C1: 50% black paint over white paper -> 0.5 grey, alpha 1
      const ls = new L.LayerStack(32, 32, { background: { r: 1, g: 1, b: 1, a: 1 }, useSoftwareOverlay: true });
      ls.paint.fillRect(0, 0, 32, 32, S.premulColor(0, 0, 0, 0.5), 'copy');
      const comp = new S.Surface(32, 32);
      ls.composeToSurface(comp);
      const px = comp.getPixel(16, 16);
      check('C1', '50% black over white composites to 50% grey opaque',
        approx(px[0], 0.5, 1e-5) && approx(px[1], 0.5, 1e-5) && approx(px[2], 0.5, 1e-5) && approx(px[3], 1.0, 1e-5),
        `rgba=[${px.map(v => v.toFixed(4)).join(', ')}]`);

      // C2: overlay changes composite; clearing restores composite exactly and leaves paint untouched
      const before = new Float32Array(comp.data);
      const paintBefore = new Float32Array(ls.paint.data);
      const ovRect = ls.overlay.fillRect(8, 8, 10, 10, S.premulColor(1, 0, 0, 1), 'copy');
      ls.drawOverlayRect(ovRect);
      ls.composeToSurface(comp);
      const changed = !approx(comp.getPixel(10, 10)[0], before[(10 * 32 + 10) * 4], 1e-3);
      ls.clearOverlay();
      ls.composeToSurface(comp);
      let restored = true;
      for (let i = 0; i < before.length; i++) {
        if (!approx(comp.data[i], before[i], 1e-6) || !approx(ls.paint.data[i], paintBefore[i], 1e-6)) {
          restored = false; break;
        }
      }
      check('C2', 'Overlay changes composite, clearing restores exactly without touching paint',
        changed && restored, `changed=${changed}, restored=${restored}`);

      // C3: stroke at 50% opacity with overlapping dabs stays 50% everywhere
      const ls3 = new L.LayerStack(64, 64, { background: { r: 1, g: 1, b: 1, a: 1 } });
      ls3.strokeOpacity = 0.5;
      const black = S.premulColor(0, 0, 0, 1);
      for (let i = 0; i < 20; i++) {
        const r = ls3.stroke.stampRoundDab(16 + i * 1.5, 32, 8, black, 'max');
        ls3.markStrokeTouched(r);
      }
      const comp3 = new S.Surface(64, 64);
      ls3.composeToSurface(comp3);
      const midPx = comp3.getPixel(30, 32);
      check('C3', '50% opacity overlapping stroke stays 50% everywhere',
        approx(midPx[0], 0.5, 1e-5) && approx(midPx[3], 1.0, 1e-5),
        `centre grey=${midPx[0].toFixed(5)}`);

      // C4: dirty-rect recomposite matches full recomposite exactly
      const ls4 = new L.LayerStack(64, 64, { background: { r: 1, g: 1, b: 1, a: 1 } });
      const incComp = new S.Surface(64, 64);
      const fullComp = new S.Surface(64, 64);
      ls4.composeToSurface(incComp); // initial white
      ls4.consumeDirty();
      const dabRect = ls4.stroke.stampRoundDab(28.3, 34.7, 9.5, S.premulColor(0.2, 0.4, 0.8, 0.8), 'max');
      ls4.markStrokeTouched(dabRect);
      const dirty = ls4.consumeDirty();
      ls4.composeToSurface(incComp, dirty);
      ls4.composeToSurface(fullComp);
      let maxDiff = 0;
      for (let i = 0; i < incComp.data.length; i++) {
        const d = Math.abs(incComp.data[i] - fullComp.data[i]);
        if (d > maxDiff) maxDiff = d;
      }
      check('C4', 'Dirty-rect recomposite matches full recomposite exactly',
        maxDiff <= 1e-6, `maxDiff=${maxDiff.toExponential(2)}, dirty=${dirty.w}x${dirty.h}`);

      // PF2: long diagonal stroke across 2048x1536, commit < 4ms, nothing marked dirty
      const big = new L.LayerStack(2048, 1536, { background: { r: 1, g: 1, b: 1, a: 1 } });
      const diagColor = S.premulColor(0, 0, 0, 1);
      // Warm up JIT & OS pages once (matches live app where canvas pages are already faulted in)
      for (let i = 0; i <= 400; i++) {
        const t = i / 400;
        const dr = big.stroke.stampRoundDab(100 + t * 1800, 100 + t * 1300, 6, diagColor, 'max');
        big.markStrokeTouched(dr);
      }
      big.commitStroke();
      big.consumeDirty();
      // Timed diagonal stroke commit
      for (let i = 0; i <= 400; i++) {
        const t = i / 400;
        const dr = big.stroke.stampRoundDab(100 + t * 1800, 100 + t * 1300, 6, diagColor, 'max');
        big.markStrokeTouched(dr);
      }
      big.consumeDirty(); // screen is already up to date before pen-up commit
      const tc0 = performance.now();
      const commitInfo = big.commitStroke();
      const commitMs = performance.now() - tc0;
      const dirtyAfterCommit = big.dirtyRect;
      check('PF2', 'Diagonal stroke commit on 2048x1536 < 4ms and marks nothing dirty',
        commitMs < 4.0 && dirtyAfterCommit === null && commitInfo.tilesCommitted > 0,
        `commitMs=${commitMs.toFixed(2)}ms, tiles=${commitInfo.tilesCommitted}, dirtyAfter=${dirtyAfterCommit === null ? 'null' : 'NON-NULL'}`);
    }

    // ==================== LAYER 3: DISPLAY & COORDINATES (D1-D3, D5) ====================
    {
      const layers = app.getLayers();
      const r = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio;
      const expectW = r.width * dpr;
      const expectH = r.height * dpr;
      const d1Ok = Math.abs(canvas.width - expectW) <= 1.01 && Math.abs(canvas.height - expectH) <= 1.01;
      check('D1', 'Backing store within 1 device px of CSS size * devicePixelRatio',
        d1Ok, `canvas=${canvas.width}x${canvas.height}, css*dpr=${expectW.toFixed(2)}x${expectH.toFixed(2)}, dpBox=${display.isUsingDevicePixelBox()}`);

      // D2: 1-pixel checkerboard reads back unchanged from canvas
      const w2 = Math.min(64, canvas.width);
      const h2 = Math.min(64, canvas.height);
      const pData = layers.paint.data;
      const lw = layers.width;
      for (let y = 0; y < h2; y++) {
        for (let x = 0; x < w2; x++) {
          const off = (y * lw + x) * 4;
          const v = ((x + y) & 1) === 0 ? 0 : 1;
          pData[off] = v; pData[off + 1] = v; pData[off + 2] = v; pData[off + 3] = 1;
        }
      }
      display.presentRect(layers, { x: 0, y: 0, w: w2, h: h2 });
      const readBack = display.ctx.getImageData(0, 0, w2, h2).data;
      let d2Bad = 0;
      for (let y = 0; y < h2; y++) {
        for (let x = 0; x < w2; x++) {
          const expected = ((x + y) & 1) === 0 ? 0 : 255;
          const idx = (y * w2 + x) * 4;
          if (readBack[idx] !== expected || readBack[idx + 1] !== expected || readBack[idx + 2] !== expected) d2Bad++;
        }
      }
      check('D2', '1-pixel checkerboard reads back unchanged from canvas',
        d2Bad === 0, `checked=${w2 * h2} px, mismatches=${d2Bad}`);
      layers.clearAll();
      display.presentFull(layers);

      // D3: corners map to (0,0) and (w,h), and doc -> client -> doc round trip exact to 1e-6 px
      const tl = display.clientToDoc(r.left, r.top);
      const br = display.clientToDoc(r.right, r.bottom);
      const testPts = [
        [0, 0], [17.375, 42.625], [canvas.width * 0.5, canvas.height * 0.5],
        [canvas.width - 0.125, canvas.height - 0.875]
      ];
      let maxRtErr = 0;
      for (const [dx, dy] of testPts) {
        const c = display.docToClient(dx, dy);
        const back = display.clientToDoc(c.x, c.y);
        maxRtErr = Math.max(maxRtErr, Math.hypot(back.x - dx, back.y - dy));
      }
      const d3Ok = Math.hypot(tl.x, tl.y) < 1e-6 &&
        Math.hypot(br.x - canvas.width, br.y - canvas.height) < 1e-6 &&
        maxRtErr < 1e-6;
      check('D3', 'Canvas corners map to (0,0)/(w,h) and round-trip exact to 1e-6 px',
        d3Ok, `tl=(${tl.x.toFixed(6)},${tl.y.toFixed(6)}), br=(${br.x.toFixed(3)},${br.y.toFixed(3)}), maxRtErr=${maxRtErr.toExponential(2)}`);

      // D5: after canvas grows, document is at least as large and ink in newly exposed area reaches document and screen
      const origCanvasW = canvas.width;
      const origCanvasH = canvas.height;
      const origDocW = layers.width;
      const origDocH = layers.height;
      const newW = origDocW + 120;
      const newH = origDocH + 80;
      layers.growTo(newW, newH);
      canvas.width = newW;
      canvas.height = newH;
      const nx = origDocW + 40;
      const ny = origDocH + 30;
      layers.paint.stampRoundDab(nx, ny, 8, S.premulColor(0, 0, 0, 1), 'copy');
      display.presentRect(layers, { x: nx - 12, y: ny - 12, w: 24, h: 24 });
      const docAlpha = layers.paint.getPixel(nx, ny)[3];
      const screenPx = display.ctx.getImageData(nx, ny, 1, 1).data;
      const d5Ok = layers.width >= newW && layers.height >= newH && docAlpha > 0.99 && screenPx[0] === 0;
      check('D5', 'Enlarging canvas grows document and ink in new area reaches document & screen',
        d5Ok, `orig=${origDocW}x${origDocH}, new=${layers.width}x${layers.height}, docA=${docAlpha.toFixed(2)}, screenR=${screenPx[0]}`);
      // Restore exact device-pixel backing size
      canvas.width = origCanvasW;
      canvas.height = origCanvasH;
      layers.clearAll();
      display.presentFull(layers);
    }

    app.clear();
    const passed = results.filter(r => r.pass).length;
    const report = { done: true, stage: 'stage-1-step-2', passed, total: results.length, results };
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

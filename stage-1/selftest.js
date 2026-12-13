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
    const R = global.PenKernel.replay;
    const B = global.PenKernel.brush;
    const canvas = app.canvas;
    const overlayCanvas = app.overlayCanvas;
    const overlayCtx = app.overlayCtx;
    const display = app.display;

    function overlayHasNonZeroAlpha() {
      const d = overlayCtx.getImageData(0, 0, overlayCanvas.width, overlayCanvas.height).data;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return true;
      return false;
    }

    await display.readyPromise;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

    const results = [];
    function check(id, name, pass, detail) {
      results.push({ id, name, pass: Boolean(pass), detail });
    }

    function send(type, init) {
      canvas.dispatchEvent(new PointerEvent(type, Object.assign({
        bubbles: true, cancelable: true, pointerId: 1, isPrimary: true
      }, init)));
    }

    // ==================== LAYER 0 (Z1-Z6) ====================
    {
      const rect = canvas.getBoundingClientRect();
      const cx = rect.left + 80.375;
      const cy = rect.top + 60.625;

      app.clear();
      send('pointermove', { pointerType: 'mouse', clientX: cx, clientY: cy, buttons: 0, pressure: 0 });
      send('pointerdown', { pointerType: 'mouse', clientX: cx, clientY: cy, buttons: 1, pressure: 0.5 });
      send('pointerup', { pointerType: 'mouse', clientX: cx, clientY: cy, buttons: 0, pressure: 0 });
      app.input.flushNow();
      app.renderNow();
      const z5Summary = document.getElementById('diag-summary').textContent;
      const z5Status = document.getElementById('status-line').textContent;
      check('Z5', 'Mouse-only input is reported as no pen events',
        /no pen events/i.test(z5Summary) && /mouse/i.test(z5Status),
        `summary="${z5Summary}", status="${z5Status}"`);

      app.clear();
      send('pointermove', { pointerType: 'pen', pointerId: 11, clientX: cx, clientY: cy, buttons: 0, pressure: 0 });
      app.input.flushNow();
      const hoverVisible = app.overlayState.visible;
      const hoverContact = app.overlayState.contact;
      const hoverHasPx = overlayHasNonZeroAlpha();

      send('pointerdown', { pointerType: 'pen', pointerId: 11, clientX: cx + 10.25, clientY: cy + 5.75, buttons: 1, pressure: 0.25, tiltX: 15, tiltY: -22, twist: 135 });
      app.input.flushNow();
      const touchVisible = app.overlayState.visible;
      const touchContact = app.overlayState.contact;
      const touchEraser = app.overlayState.eraser;

      send('pointermove', { pointerType: 'pen', pointerId: 11, clientX: cx + 20.5, clientY: cy + 12.125, buttons: 3, pressure: 0.72, tiltX: 18, tiltY: -25, twist: 225 });
      send('pointerup', { pointerType: 'pen', pointerId: 11, clientX: cx + 20.5, clientY: cy + 12.125, buttons: 0, pressure: 0 });
      app.input.flushNow();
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
      app.input.flushNow();
      const eraserVisible = app.overlayState.visible;
      const eraserFlag = app.overlayState.eraser;
      send('pointerup', { pointerType: 'pen', pointerId: 12, clientX: cx + 30, clientY: cy + 20, buttons: 0, button: 5, pressure: 0 });
      app.input.flushNow();
      send('pointerleave', { pointerType: 'pen', pointerId: 12, clientX: cx + 30, clientY: cy + 20, buttons: 0, pressure: 0 });
      const leaveVisible = app.overlayState.visible;
      const leaveHasPx = overlayHasNonZeroAlpha();

      check('Z6', 'Pen marker overlay: ring on hover, filled on touch, red for eraser, cleared on leave',
        hoverVisible && !hoverContact && hoverHasPx &&
        touchVisible && touchContact && !touchEraser &&
        eraserVisible && eraserFlag &&
        !leaveVisible && !leaveHasPx,
        `hover=${hoverVisible}/${hoverHasPx}, touch=${touchVisible}/${touchContact}, eraser=${eraserVisible}/${eraserFlag}, leave=${leaveVisible}/${leaveHasPx}`);
      app.clear();
    }

    // ==================== LAYER 1: SURFACE (S1-S4, PF1) ====================
    {
      const black = S.premulColor(0, 0, 0, 1);

      const s1 = new S.Surface(32, 32);
      s1.fillRect(10, 12, 5, 4, black, 'copy');
      let s1Ok = true;
      for (let y = 0; y < 32 && s1Ok; y++) {
        for (let x = 0; x < 32; x++) {
          const inside = x >= 10 && x < 15 && y >= 12 && y < 16;
          const a = s1.getPixel(x, y)[3];
          if (inside ? !approx(a, 1, 1e-6) : !approx(a, 0, 1e-6)) { s1Ok = false; break; }
        }
      }
      check('S1', 'Whole-pixel rectangle covers exact pixels and none outside', s1Ok, 'rect=[10,12,5,4]');

      const s2 = new S.Surface(32, 32);
      s2.fillRect(10.5, 12, 1, 1, black, 'copy');
      const leftA = s2.getPixel(10, 12)[3];
      const rightA = s2.getPixel(11, 12)[3];
      check('S2', 'Half-pixel rectangle splits coverage 50/50',
        approx(leftA, 0.5, 1e-6) && approx(rightA, 0.5, 1e-6) &&
        approx(s2.getPixel(9, 12)[3], 0, 1e-6) && approx(s2.getPixel(12, 12)[3], 0, 1e-6),
        `a[10]=${leftA}, a[11]=${rightA}`);

      const angles = [0, 15, 30, 44, 45, 46, 60, 90, 135, 180, 225, 315];
      let maxErr = 0, worstAngle = 0;
      const s3 = new S.Surface(160, 160);
      for (const deg of angles) {
        s3.clear();
        const rad = deg * Math.PI / 180;
        const x0 = 80 - Math.cos(rad) * 30, y0 = 80 - Math.sin(rad) * 30;
        const x1 = 80 + Math.cos(rad) * 30, y1 = 80 + Math.sin(rad) * 30;
        s3.drawLine(x0, y0, x1, y1, 3.0, black, 'copy');
        const dx = x1 - x0, dy = y1 - y0;
        if (Math.abs(dx) >= Math.abs(dy)) {
          for (let px = Math.ceil(Math.min(x0, x1) + 4); px <= Math.floor(Math.max(x0, x1) - 4); px++) {
            const idealY = y0 + ((px + 0.5 - x0) / dx) * dy;
            let sw = 0, syw = 0;
            for (let py = 0; py < 160; py++) {
              const a = s3.getPixel(px, py)[3];
              if (a > 0) { sw += a; syw += (py + 0.5) * a; }
            }
            const err = sw > 0 ? Math.abs((syw / sw) - idealY) : 99;
            if (err > maxErr) { maxErr = err; worstAngle = deg; }
          }
        } else {
          for (let py = Math.ceil(Math.min(y0, y1) + 4); py <= Math.floor(Math.max(y0, y1) - 4); py++) {
            const idealX = x0 + ((py + 0.5 - y0) / dy) * dx;
            let sw = 0, sxw = 0;
            for (let px = 0; px < 160; px++) {
              const a = s3.getPixel(px, py)[3];
              if (a > 0) { sw += a; sxw += (px + 0.5) * a; }
            }
            const err = sw > 0 ? Math.abs((sxw / sw) - idealX) : 99;
            if (err > maxErr) { maxErr = err; worstAngle = deg; }
          }
        }
      }
      check('S3', 'Lines at 12 angles stay on ideal path (<0.1 px)',
        maxErr < 0.1, `maxErr=${maxErr.toFixed(4)} px at ${worstAngle} deg`);

      const s4 = new S.Surface(64, 64);
      const r = 12.3;
      s4.stampRoundDab(32.25, 31.75, r, black, 'copy');
      let sumCov = 0;
      for (let i = 3; i < s4.data.length; i += 4) sumCov += s4.data[i];
      const expectedArea = Math.PI * r * r;
      const relErr = Math.abs(sumCov - expectedArea) / expectedArea;
      check('S4', 'Round dab total coverage within 1% of pi*r^2',
        relErr < 0.01, `relErr=${(relErr * 100).toFixed(3)}%`);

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
      const ls = new L.LayerStack(32, 32, { background: { r: 1, g: 1, b: 1, a: 1 }, useSoftwareOverlay: true });
      ls.paint.fillRect(0, 0, 32, 32, S.premulColor(0, 0, 0, 0.5), 'copy');
      const comp = new S.Surface(32, 32);
      ls.composeToSurface(comp);
      const px = comp.getPixel(16, 16);
      check('C1', '50% black over white composites to 50% grey opaque',
        approx(px[0], 0.5, 1e-5) && approx(px[3], 1.0, 1e-5),
        `rgba=[${px.map(v => v.toFixed(4)).join(', ')}]`);

      const before = new Float32Array(comp.data);
      const paintBefore = new Float32Array(ls.paint.data);
      ls.drawOverlayRect(ls.overlay.fillRect(8, 8, 10, 10, S.premulColor(1, 0, 0, 1), 'copy'));
      ls.composeToSurface(comp);
      const changed = !approx(comp.getPixel(10, 10)[0], before[(10 * 32 + 10) * 4], 1e-3);
      ls.clearOverlay();
      ls.composeToSurface(comp);
      let restored = true;
      for (let i = 0; i < before.length; i++) {
        if (!approx(comp.data[i], before[i], 1e-6) || !approx(ls.paint.data[i], paintBefore[i], 1e-6)) { restored = false; break; }
      }
      check('C2', 'Overlay changes composite, clearing restores without touching paint',
        changed && restored, `changed=${changed}, restored=${restored}`);

      const ls3 = new L.LayerStack(64, 64, { background: { r: 1, g: 1, b: 1, a: 1 } });
      ls3.strokeOpacity = 0.5;
      for (let i = 0; i < 20; i++) {
        ls3.markStrokeTouched(ls3.stroke.stampRoundDab(16 + i * 1.5, 32, 8, S.premulColor(0, 0, 0, 1), 'max'));
      }
      const comp3 = new S.Surface(64, 64);
      ls3.composeToSurface(comp3);
      check('C3', '50% opacity overlapping stroke stays 50% everywhere',
        approx(comp3.getPixel(30, 32)[0], 0.5, 1e-5), `centre=${comp3.getPixel(30, 32)[0].toFixed(5)}`);

      const ls4 = new L.LayerStack(64, 64, { background: { r: 1, g: 1, b: 1, a: 1 } });
      const incComp = new S.Surface(64, 64), fullComp = new S.Surface(64, 64);
      ls4.composeToSurface(incComp);
      ls4.consumeDirty();
      ls4.markStrokeTouched(ls4.stroke.stampRoundDab(28.3, 34.7, 9.5, S.premulColor(0.2, 0.4, 0.8, 0.8), 'max'));
      const dirty = ls4.consumeDirty();
      ls4.composeToSurface(incComp, dirty);
      ls4.composeToSurface(fullComp);
      let maxDiff = 0;
      for (let i = 0; i < incComp.data.length; i++) maxDiff = Math.max(maxDiff, Math.abs(incComp.data[i] - fullComp.data[i]));
      check('C4', 'Dirty-rect recomposite matches full recomposite exactly',
        maxDiff <= 1e-6, `maxDiff=${maxDiff.toExponential(2)}`);

      const big = new L.LayerStack(2048, 1536, { background: { r: 1, g: 1, b: 1, a: 1 } });
      const diagColor = S.premulColor(0, 0, 0, 1);
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i <= 400; i++) {
          const t = i / 400;
          big.markStrokeTouched(big.stroke.stampRoundDab(100 + t * 1800, 100 + t * 1300, 6, diagColor, 'max'));
        }
        big.consumeDirty();
        if (pass === 0) {
          big.commitStroke();
        } else {
          const tc0 = performance.now();
          const ci = big.commitStroke();
          const commitMs = performance.now() - tc0;
          check('PF2', 'Diagonal stroke commit on 2048x1536 < 4ms and marks nothing dirty',
            commitMs < 4.0 && big.dirtyRect === null && ci.tilesCommitted > 0,
            `commitMs=${commitMs.toFixed(2)}ms, tiles=${ci.tilesCommitted}, dirtyAfter=${big.dirtyRect === null ? 'null' : 'NON-NULL'}`);
        }
      }
    }

    // ==================== LAYER 3: DISPLAY & COORDINATES (D1-D3, D5) ====================
    {
      const layers = app.getLayers();
      const r = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio;
      check('D1', 'Backing store within 1 device px of CSS size * devicePixelRatio',
        Math.abs(canvas.width - r.width * dpr) <= 1.01 && Math.abs(canvas.height - r.height * dpr) <= 1.01,
        `canvas=${canvas.width}x${canvas.height}, dpBox=${display.isUsingDevicePixelBox()}`);

      const w2 = Math.min(64, canvas.width), h2 = Math.min(64, canvas.height);
      for (let y = 0; y < h2; y++) {
        for (let x = 0; x < w2; x++) {
          const off = (y * layers.width + x) * 4;
          const v = ((x + y) & 1) === 0 ? 0 : 1;
          layers.paint.data[off] = v; layers.paint.data[off + 1] = v; layers.paint.data[off + 2] = v; layers.paint.data[off + 3] = 1;
        }
      }
      display.presentRect(layers, { x: 0, y: 0, w: w2, h: h2 });
      const rb = display.ctx.getImageData(0, 0, w2, h2).data;
      let d2Bad = 0;
      for (let y = 0; y < h2; y++) {
        for (let x = 0; x < w2; x++) {
          const exp = ((x + y) & 1) === 0 ? 0 : 255;
          const idx = (y * w2 + x) * 4;
          if (rb[idx] !== exp || rb[idx + 1] !== exp || rb[idx + 2] !== exp) d2Bad++;
        }
      }
      check('D2', '1-pixel checkerboard reads back unchanged from canvas', d2Bad === 0, `mismatches=${d2Bad}`);
      layers.clearAll();
      display.presentFull(layers);

      const tl = display.clientToDoc(r.left, r.top);
      const br = display.clientToDoc(r.right, r.bottom);
      let maxRtErr = 0;
      for (const [dx, dy] of [[0, 0], [17.375, 42.625], [canvas.width * 0.5, canvas.height * 0.5]]) {
        const c = display.docToClient(dx, dy);
        const back = display.clientToDoc(c.x, c.y);
        maxRtErr = Math.max(maxRtErr, Math.hypot(back.x - dx, back.y - dy));
      }
      check('D3', 'Canvas corners map to (0,0)/(w,h) and round-trip exact to 1e-6 px',
        Math.hypot(tl.x, tl.y) < 1e-6 && Math.hypot(br.x - canvas.width, br.y - canvas.height) < 1e-6 && maxRtErr < 1e-6,
        `maxRtErr=${maxRtErr.toExponential(2)}`);

      const origCW = canvas.width, origCH = canvas.height;
      const origDW = layers.width, origDH = layers.height;
      layers.growTo(origDW + 120, origDH + 80);
      canvas.width = origDW + 120; canvas.height = origDH + 80;
      const nx = origDW + 40, ny = origDH + 30;
      layers.paint.stampRoundDab(nx, ny, 8, S.premulColor(0, 0, 0, 1), 'copy');
      display.presentRect(layers, { x: nx - 12, y: ny - 12, w: 24, h: 24 });
      const d5Ok = layers.width >= origDW + 120 && layers.paint.getPixel(nx, ny)[3] > 0.99 &&
        display.ctx.getImageData(nx, ny, 1, 1).data[0] === 0;
      check('D5', 'Enlarging canvas grows document and ink in new area reaches document & screen',
        d5Ok, `orig=${origDW}x${origDH}, new=${layers.width}x${layers.height}`);
      canvas.width = origCW; canvas.height = origCH;
      layers.clearAll();
      display.presentFull(layers);
    }

    // ==================== LAYER 4: RECORDINGS (R1-R2 + Stroke Corpus) ====================
    {
      // R1: exact round-trip of all fields without rounding
      const orig = [
        { x: 123.456789123, y: 456.789123456, pressure: 0.0234375, timeUs: 0, tiltX: -12.5, tiltY: 33.25, twist: 225, buttons: 33, phase: 'd', pointerType: 'pen' },
        { x: 125.987654321, y: 458.111111111, pressure: 0.765625, timeUs: 8000.000000953674, tiltX: 14.75, tiltY: -18.5, twist: 359, buttons: 3, phase: 'm', pointerType: 'pen' },
        { x: 130.125, y: 460.875, pressure: 0, timeUs: 16250.333333333334, tiltX: 0, tiltY: 0, twist: 0, buttons: 0, phase: 'u', pointerType: 'pen' }
      ];
      const csv = R.toCsv(orig, { devicePixelRatio: 1.5, MaxPressure: 1 });
      const loaded = R.fromCsv(csv);
      let r1Ok = loaded.samples.length === orig.length;
      for (let i = 0; i < orig.length && r1Ok; i++) {
        const a = orig[i], b = loaded.samples[i];
        if (a.x !== b.x || a.y !== b.y || a.pressure !== b.pressure || a.timeUs !== b.timeUs ||
            a.tiltX !== b.tiltX || a.tiltY !== b.tiltY || a.twist !== b.twist ||
            a.buttons !== b.buttons || a.phase !== b.phase || a.pointerType !== b.pointerType) {
          r1Ok = false;
        }
      }
      check('R1', 'CSV save/load round-trips every field with full precision',
        r1Ok, `rows=${loaded.samples.length}, timeUs[1]=${loaded.samples[1] && loaded.samples[1].timeUs}`);

      // R2: WinPenKit hardware-format CSV loads with MaxPressure normalized to 0..1
      const wpk = R.fromCsv(R.synthetic.winPenKitSampleCsv());
      const r2Ok = wpk.samples.length === 3 &&
        approx(wpk.samples[0].pressure, 1024 / 8191, 1e-9) &&
        approx(wpk.samples[2].pressure, 1.0, 1e-9) &&
        wpk.samples[0].x >= 0 && wpk.samples[0].x < 100;
      check('R2', 'WinPenKit hardware CSV loads with MaxPressure normalized to 0..1',
        r2Ok, `p0=${wpk.samples[0].pressure.toFixed(4)}, p2=${wpk.samples[2].pressure.toFixed(4)}, x0=${wpk.samples[0].x}`);

      // Stroke Corpus loader check
      const scTake = global.PenKernel.strokeCorpusData && global.PenKernel.strokeCorpusData.smoothPressureChange;
      const scLoaded = scTake ? R.fromStrokeCorpus(scTake, { fitRect: { x: 20, y: 20, w: 320, h: 180 } }) : null;
      check('R2-SC', 'Stroke Corpus v8 recording loads with arrived timing and 0..1 pressure',
        Boolean(scLoaded && scLoaded.samples.length === 971 && scLoaded.samples[970].timeUs > 3000000),
        scLoaded ? `samples=${scLoaded.samples.length}, durMs=${(scLoaded.samples[scLoaded.samples.length - 1].timeUs / 1000).toFixed(0)}` : 'missing');
    }

    // ==================== LAYER 5: BRUSH ENGINE (B1-B10) ====================
    {
      // B1: 1 x 100 px segment vs 100 x 1 px segments produce identical dabs
      const l1a = new L.LayerStack(200, 80), l1b = new L.LayerStack(200, 80);
      const b1a = new B.BrushEngine(l1a, { size: 12, spacing: 0.15, recordDabs: true });
      const b1b = new B.BrushEngine(l1b, { size: 12, spacing: 0.15, recordDabs: true });
      b1a.playStroke(R.synthetic.straightLine(20, 40, 120, 40, 1, 0.6));
      b1b.playStroke(R.synthetic.straightLine(20, 40, 120, 40, 100, 0.6));
      let b1MaxErr = 0;
      let b1Ok = b1a.dabLog.length === b1b.dabLog.length && b1a.dabLog.length > 10;
      for (let i = 0; i < b1a.dabLog.length && b1Ok; i++) {
        b1MaxErr = Math.max(b1MaxErr, Math.hypot(b1a.dabLog[i].x - b1b.dabLog[i].x, b1a.dabLog[i].y - b1b.dabLog[i].y));
      }
      check('B1', '1x100px segment and 100x1px segments give identical dabs (<=1e-9 px)',
        b1Ok && b1MaxErr <= 1e-9, `dabs=${b1a.dabLog.length}/${b1b.dabLog.length}, maxErr=${b1MaxErr.toExponential(2)}`);

      // B2: constant pressure straight line gives exact even dab gaps
      const expectedStep = 0.15 * (12 * (0.1 + 0.9 * 0.6));
      let b2MaxErr = 0;
      for (let i = 1; i < b1a.dabLog.length; i++) {
        const gap = Math.hypot(b1a.dabLog[i].x - b1a.dabLog[i - 1].x, b1a.dabLog[i].y - b1a.dabLog[i - 1].y);
        b2MaxErr = Math.max(b2MaxErr, Math.abs(gap - expectedStep));
      }
      check('B2', 'Constant pressure on straight line gives exact even dab gaps (<=1e-9 px)',
        b2MaxErr <= 1e-9, `step=${expectedStep.toFixed(4)}, maxErr=${b2MaxErr.toExponential(2)}`);

      // B3: pressure ramp dab diameters match independent formula at each dab's position
      const l3 = new L.LayerStack(260, 80);
      const b3 = new B.BrushEngine(l3, { size: 20, minSizeFraction: 0.1, spacing: 0.15, recordDabs: true });
      b3.playStroke(R.synthetic.pressureRamp(20, 40, 220, 40, 20));
      let b3MaxErr = 0;
      for (const d of b3.dabLog) {
        const t = (d.x - 20) / 200;
        const pIdeal = t <= 0.5 ? t * 2 : (1 - t) * 2;
        const dIdeal = 20 * (0.1 + 0.9 * pIdeal);
        b3MaxErr = Math.max(b3MaxErr, Math.abs(d.diameter - dIdeal));
      }
      check('B3', 'Pressure ramp dab diameters match independent formula (<=1e-9 px)',
        b3.dabLog.length > 20 && b3MaxErr <= 1e-9, `dabs=${b3.dabLog.length}, maxErr=${b3MaxErr.toExponential(2)}`);

      // B4: slow second point (30ms gap) renders pixel-identical to even 5ms timing
      const l4a = new L.LayerStack(220, 80), l4b = new L.LayerStack(220, 80);
      new B.BrushEngine(l4a, { size: 16, spacing: 0.15 }).playStroke(R.synthetic.slowSecondPoint(20, 40, 200, 40, 30, 30000, 5000));
      new B.BrushEngine(l4b, { size: 16, spacing: 0.15 }).playStroke(R.synthetic.slowSecondPoint(20, 40, 200, 40, 30, 5000, 5000));
      let b4MaxDiff = 0;
      for (let i = 0; i < l4a.paint.data.length; i++) {
        b4MaxDiff = Math.max(b4MaxDiff, Math.abs(l4a.paint.data[i] - l4b.paint.data[i]));
      }
      check('B4', 'Slow second point (30ms) renders pixel-identical to even 5ms timing',
        b4MaxDiff === 0, `maxDiff=${b4MaxDiff}`);

      // B5: noisy low pressure never shrinks dab below min size
      const l5 = new L.LayerStack(220, 80);
      const b5 = new B.BrushEngine(l5, { size: 20, minSizeFraction: 0.1, spacing: 0.15, recordDabs: true });
      b5.playStroke(R.synthetic.lowPressureNoise(20, 40, 200, 40, 60, 42));
      const minFloor = 20 * 0.1;
      const minSeen = Math.min.apply(null, b5.dabLog.map(d => d.diameter));
      check('B5', 'Low-pressure noise never shrinks dab below minimum width',
        minSeen >= minFloor - 1e-9, `minSeen=${minSeen.toFixed(4)}, floor=${minFloor.toFixed(4)}`);

      // B6: real hardware recording (Stroke Corpus) renders as one connected region (>=0.5 alpha) containing every dab centre
      const scTake = global.PenKernel.strokeCorpusData.smoothPressureChange;
      const sc = R.fromStrokeCorpus(scTake, { fitRect: { x: 24, y: 24, w: 300, h: 170 } });
      const l6 = new L.LayerStack(360, 220);
      const b6 = new B.BrushEngine(l6, { size: 16, minSizeFraction: 0.15, spacing: 0.15, recordDabs: true });
      b6.playStroke(sc.samples);
      // BFS connected component on alpha >= 0.5 starting from first dab centre
      const w6 = l6.width, h6 = l6.height, pd6 = l6.paint.data;
      const vis = new Uint8Array(w6 * h6);
      const sx0 = Math.floor(b6.dabLog[0].x), sy0 = Math.floor(b6.dabLog[0].y);
      const q = [];
      if (pd6[(sy0 * w6 + sx0) * 4 + 3] >= 0.5) { vis[sy0 * w6 + sx0] = 1; q.push(sy0 * w6 + sx0); }
      let head = 0;
      while (head < q.length) {
        const cur = q[head++];
        const cx6 = cur % w6, cy6 = (cur / w6) | 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny6 = cy6 + dy;
          if (ny6 < 0 || ny6 >= h6) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx6 = cx6 + dx;
            if (nx6 < 0 || nx6 >= w6) continue;
            const nIdx = ny6 * w6 + nx6;
            if (!vis[nIdx] && pd6[nIdx * 4 + 3] >= 0.5) {
              vis[nIdx] = 1;
              q.push(nIdx);
            }
          }
        }
      }
      let unreached = 0;
      for (const d of b6.dabLog) {
        const px6 = Math.floor(d.x), py6 = Math.floor(d.y);
        if (!vis[py6 * w6 + px6]) unreached++;
      }
      check('B6', 'Real hardware recording renders as one connected region containing every dab centre',
        b6.dabLog.length > 50 && unreached === 0,
        `dabs=${b6.dabLog.length}, connectedPx=${q.length}, unreached=${unreached}`);

      // B7: placement ladder (100 still samples, then 5 steps of 20 px)
      const ladderSamples = [];
      for (let i = 0; i < 100; i++) ladderSamples.push({ x: 20, y: 40, pressure: 0.5, timeUs: i * 5000, phase: i === 0 ? 'd' : 'm' });
      for (let j = 1; j <= 5; j++) ladderSamples.push({ x: 20 + j * 20, y: 40, pressure: 0.5, timeUs: (100 + j) * 5000, phase: 'm' });
      const b7Every = new B.BrushEngine(new L.LayerStack(160, 80), { size: 12, spacing: 0.15, placement: 'every-sample', recordDabs: true });
      const b7NewPos = new B.BrushEngine(new L.LayerStack(160, 80), { size: 12, spacing: 0.15, placement: 'new-position', recordDabs: true });
      const b7Dist = new B.BrushEngine(new L.LayerStack(160, 80), { size: 12, spacing: 0.15, placement: 'distance', recordDabs: true });
      b7Every.playStroke(ladderSamples);
      b7NewPos.playStroke(ladderSamples);
      b7Dist.playStroke(ladderSamples);
      const stillCount = (log) => log.filter(d => d.x === 20 && d.y === 40).length;
      const maxGap = (log) => {
        let m = 0;
        for (let i = 1; i < log.length; i++) m = Math.max(m, Math.hypot(log[i].x - log[i - 1].x, log[i].y - log[i - 1].y));
        return m;
      };
      const distLimit = 0.15 * (12 * (0.1 + 0.9 * 0.5)) + 1e-6;
      const b7Ok = stillCount(b7Every.dabLog) === 100 &&
        stillCount(b7NewPos.dabLog) === 1 && maxGap(b7NewPos.dabLog) >= 19.9 &&
        stillCount(b7Dist.dabLog) === 1 && maxGap(b7Dist.dabLog) <= distLimit;
      check('B7', 'Placement ladder: every-sample vs new-position vs distance',
        b7Ok, `still=${stillCount(b7Every.dabLog)}/${stillCount(b7NewPos.dabLog)}/${stillCount(b7Dist.dabLog)}, distMaxGap=${maxGap(b7Dist.dabLog).toFixed(3)}`);

      // B8: dense stroke at 30%, spacing 0.1: flow > 0.95, stroke opacity === 0.3
      const l8Flow = new L.LayerStack(140, 80), l8Stroke = new L.LayerStack(140, 80);
      new B.BrushEngine(l8Flow, { size: 16, minSizeFraction: 1, spacing: 0.1, blend: 'flow', flow: 0.3, opacity: 1.0 })
        .playStroke(R.synthetic.straightLine(20, 40, 120, 40, 10, 1.0));
      new B.BrushEngine(l8Stroke, { size: 16, minSizeFraction: 1, spacing: 0.1, blend: 'stroke', opacity: 0.3 })
        .playStroke(R.synthetic.straightLine(20, 40, 120, 40, 10, 1.0));
      const aFlow = l8Flow.paint.getPixel(70, 40)[3];
      const aStroke = l8Stroke.paint.getPixel(70, 40)[3];
      check('B8', 'Dense 30% stroke (spacing 0.1): flow > 0.95, stroke opacity === 0.3',
        aFlow > 0.95 && approx(aStroke, 0.3, 1e-5), `flowA=${aFlow.toFixed(4)}, strokeA=${aStroke.toFixed(5)}`);

      // B9: pressure-to-opacity at 0.2, self-crossing stays 0.2, second stroke gives 0.36
      const l9 = new L.LayerStack(160, 160);
      const b9 = new B.BrushEngine(l9, { mode: 'opacity', size: 14, spacing: 0.15, blend: 'stroke', opacity: 1.0 });
      // Self-crossing loop passing through (80, 80) twice in one stroke
      b9.playStroke([
        { x: 30, y: 80, pressure: 0.2, timeUs: 0, phase: 'd' },
        { x: 130, y: 80, pressure: 0.2, timeUs: 5000, phase: 'm' },
        { x: 130, y: 30, pressure: 0.2, timeUs: 10000, phase: 'm' },
        { x: 80, y: 30, pressure: 0.2, timeUs: 15000, phase: 'm' },
        { x: 80, y: 130, pressure: 0.2, timeUs: 20000, phase: 'm' }
      ]);
      const aAfter1 = l9.paint.getPixel(80, 80)[3];
      b9.playStroke(R.synthetic.straightLine(30, 80, 130, 80, 5, 0.2));
      const aAfter2 = l9.paint.getPixel(80, 80)[3];
      check('B9', 'Opacity brush at p=0.2: self-crossing stays 0.2; second stroke gives 0.36',
        approx(aAfter1, 0.2, 1e-5) && approx(aAfter2, 0.36, 1e-5),
        `stroke1=${aAfter1.toFixed(5)}, stroke2=${aAfter2.toFixed(5)}`);

      // B10: airbrush at 100 Hz, still 500ms, flow 0.2 -> 51 dabs, alpha > 0.99; rate 0 -> 1 dab at 0.2
      const still500 = [
        { x: 40, y: 40, pressure: 1.0, timeUs: 0, phase: 'd' },
        { x: 40, y: 40, pressure: 1.0, timeUs: 500000, phase: 'm' }
      ];
      const l10On = new L.LayerStack(80, 80), l10Off = new L.LayerStack(80, 80);
      const b10On = new B.BrushEngine(l10On, { size: 16, minSizeFraction: 1, blend: 'flow', flow: 0.2, airbrushRateHz: 100, recordDabs: true });
      const b10Off = new B.BrushEngine(l10Off, { size: 16, minSizeFraction: 1, blend: 'flow', flow: 0.2, airbrushRateHz: 0, recordDabs: true });
      b10On.playStroke(still500);
      b10Off.playStroke(still500);
      const aOn = l10On.paint.getPixel(40, 40)[3];
      const aOff = l10Off.paint.getPixel(40, 40)[3];
      check('B10', 'Airbrush 100Hz still 500ms: 51 dabs & alpha>0.99; off: 1 dab at 0.2',
        b10On.dabLog.length === 51 && aOn > 0.99 && b10Off.dabLog.length === 1 && approx(aOff, 0.2, 1e-5),
        `on=${b10On.dabLog.length} dabs/a=${aOn.toFixed(5)}, off=${b10Off.dabLog.length} dabs/a=${aOff.toFixed(5)}`);
    }

    // ==================== LAYER 6: LIVE PEN INPUT (I1-I13 + coalesced L-corner) ====================
    {
      const layers = app.getLayers();
      app.setBrushMode('width');
      app.setBrushSizePx(12);
      app.clear();

      // I3: touch-action: none
      const ta = getComputedStyle(canvas).touchAction;
      check('I3', 'Canvas has touch-action: none', ta === 'none', `touchAction="${ta}"`);

      // I1 & I2: 110 script-made pointer events arrive at exact doc positions & live === replay
      const pts = [];
      for (let i = 0; i < 110; i++) {
        pts.push({ x: 40 + i * 2.25, y: 60 + Math.sin(i * 0.1) * 18.5, pressure: 0.2 + 0.6 * (i / 109) });
      }
      for (let i = 0; i < pts.length; i++) {
        const c = display.docToClient(pts[i].x, pts[i].y);
        const type = i === 0 ? 'pointerdown' : 'pointermove';
        send(type, { pointerType: 'pen', pointerId: 21, clientX: c.x, clientY: c.y, buttons: 1, pressure: pts[i].pressure });
      }
      const cEnd = display.docToClient(pts[109].x, pts[109].y);
      send('pointerup', { pointerType: 'pen', pointerId: 21, clientX: cEnd.x, clientY: cEnd.y, buttons: 0, pressure: 0 });
      app.input.flushNow();

      const recorded = app.input.getLastStrokeSamples();
      // 110 contact samples + 1 zero-pressure release sample
      const contactRec = recorded.filter(s => s.phase !== 'u');
      let maxPosErr = 0;
      if (contactRec.length === 110) {
        for (let i = 0; i < 110; i++) {
          maxPosErr = Math.max(maxPosErr, Math.hypot(contactRec[i].x - pts[i].x, contactRec[i].y - pts[i].y));
        }
      }
      check('I1', '110 script-made pointer events arrive as 110 samples at target doc positions',
        contactRec.length === 110 && maxPosErr < 1e-6,
        `received=${contactRec.length}, maxPosErr=${maxPosErr.toExponential(2)}`);

      const liveCopy = new Float32Array(layers.paint.data);
      layers.clearAll();
      app.getBrush().playStroke(recorded);
      let i2MaxDiff = 0;
      for (let i = 0; i < liveCopy.length; i++) {
        i2MaxDiff = Math.max(i2MaxDiff, Math.abs(liveCopy[i] - layers.paint.data[i]));
      }
      check('I2', 'Live stroke and replayed stroke give identical pixels',
        i2MaxDiff === 0, `maxDiff=${i2MaxDiff}`);

      // I4: touch ignored, right-button mouse ignored
      app.clear();
      const c4a = display.docToClient(80, 80), c4b = display.docToClient(140, 80);
      send('pointerdown', { pointerType: 'touch', pointerId: 30, clientX: c4a.x, clientY: c4a.y, buttons: 1, pressure: 0.5 });
      send('pointermove', { pointerType: 'touch', pointerId: 30, clientX: c4b.x, clientY: c4b.y, buttons: 1, pressure: 0.5 });
      send('pointerup', { pointerType: 'touch', pointerId: 30, clientX: c4b.x, clientY: c4b.y, buttons: 0, pressure: 0 });
      send('pointerdown', { pointerType: 'mouse', pointerId: 31, clientX: c4a.x, clientY: c4a.y, button: 2, buttons: 2, pressure: 0.5 });
      send('pointermove', { pointerType: 'mouse', pointerId: 31, clientX: c4b.x, clientY: c4b.y, button: 2, buttons: 2, pressure: 0.5 });
      send('pointerup', { pointerType: 'mouse', pointerId: 31, clientX: c4b.x, clientY: c4b.y, button: 2, buttons: 0, pressure: 0 });
      app.input.flushNow();
      check('I4', 'Touch stroke and right-button mouse press produce no ink',
        !global.__penAppHasInk(), `hasInk=${global.__penAppHasInk()}`);

      // I5: during a pen stroke (52 samples), touch and second pen ignored
      app.clear();
      for (let i = 0; i < 52; i++) {
        const c = display.docToClient(40 + i * 2, 100);
        send(i === 0 ? 'pointerdown' : 'pointermove', { pointerType: 'pen', pointerId: 40, clientX: c.x, clientY: c.y, buttons: 1, pressure: 0.5 });
        if (i === 10) {
          const ct = display.docToClient(200, 200);
          send('pointerdown', { pointerType: 'touch', pointerId: 41, clientX: ct.x, clientY: ct.y, buttons: 1, pressure: 0.8 });
          send('pointerup', { pointerType: 'touch', pointerId: 41, clientX: ct.x, clientY: ct.y, buttons: 0, pressure: 0 });
        }
        if (i === 25) {
          const cp2 = display.docToClient(220, 220);
          send('pointerdown', { pointerType: 'pen', pointerId: 42, clientX: cp2.x, clientY: cp2.y, buttons: 1, pressure: 0.9 });
          send('pointerup', { pointerType: 'pen', pointerId: 42, clientX: cp2.x, clientY: cp2.y, buttons: 0, pressure: 0 });
        }
      }
      const c5e = display.docToClient(40 + 51 * 2, 100);
      send('pointerup', { pointerType: 'pen', pointerId: 40, clientX: c5e.x, clientY: c5e.y, buttons: 0, pressure: 0 });
      app.input.flushNow();
      const rec5 = app.input.getLastStrokeSamples();
      const rec5Contact = rec5.filter(s => s.phase !== 'u');
      const allOwner = rec5.every(s => s.pointerId === 40);
      check('I5', 'Touch and second pen ignored during active pen stroke (exact 52 samples)',
        rec5Contact.length === 52 && allOwner && layers.paint.getPixel(220, 220)[3] === 0,
        `contactSamples=${rec5Contact.length}, allOwner=${allOwner}`);

      // I6: pointercancel clears ink, adds no position, next stroke works
      app.clear();
      const c6a = display.docToClient(60, 120), c6b = display.docToClient(120, 120), c6c = display.docToClient(200, 200);
      send('pointerdown', { pointerType: 'pen', pointerId: 50, clientX: c6a.x, clientY: c6a.y, buttons: 1, pressure: 0.6 });
      send('pointermove', { pointerType: 'pen', pointerId: 50, clientX: c6b.x, clientY: c6b.y, buttons: 1, pressure: 0.6 });
      app.input.flushNow();
      send('pointercancel', { pointerType: 'pen', pointerId: 50, clientX: c6c.x, clientY: c6c.y, buttons: 0, pressure: 0 });
      app.input.flushNow();
      const clearedOnCancel = !global.__penAppHasInk();
      send('pointerdown', { pointerType: 'pen', pointerId: 51, clientX: c6a.x, clientY: c6a.y, buttons: 1, pressure: 0.6 });
      send('pointerup', { pointerType: 'pen', pointerId: 51, clientX: c6a.x, clientY: c6a.y, buttons: 0, pressure: 0 });
      app.input.flushNow();
      check('I6', 'pointercancel clears in-progress ink, adds no position, next stroke draws',
        clearedOnCancel && layers.paint.getPixel(60, 120)[3] > 0.5 && layers.paint.getPixel(200, 200)[3] === 0,
        `clearedOnCancel=${clearedOnCancel}, nextStrokeA=${layers.paint.getPixel(60, 120)[3].toFixed(2)}`);

      // I7: lostpointercapture mid-stroke cancels; after normal pointerup does nothing
      app.clear();
      send('pointerdown', { pointerType: 'pen', pointerId: 60, clientX: c6a.x, clientY: c6a.y, buttons: 1, pressure: 0.6 });
      send('pointermove', { pointerType: 'pen', pointerId: 60, clientX: c6b.x, clientY: c6b.y, buttons: 1, pressure: 0.6 });
      app.input.flushNow();
      send('lostpointercapture', { pointerType: 'pen', pointerId: 60, clientX: c6c.x, clientY: c6c.y, buttons: 0, pressure: 0 });
      app.input.flushNow();
      const clearedOnLost = !global.__penAppHasInk();
      // Now normal stroke followed by lostpointercapture -> ink must stay
      send('pointerdown', { pointerType: 'pen', pointerId: 61, clientX: c6a.x, clientY: c6a.y, buttons: 1, pressure: 0.6 });
      send('pointerup', { pointerType: 'pen', pointerId: 61, clientX: c6a.x, clientY: c6a.y, buttons: 0, pressure: 0 });
      app.input.flushNow();
      send('lostpointercapture', { pointerType: 'pen', pointerId: 61, clientX: c6a.x, clientY: c6a.y, buttons: 0, pressure: 0 });
      app.input.flushNow();
      check('I7', 'lostpointercapture mid-stroke cancels; after normal pointerup does nothing',
        clearedOnLost && layers.paint.getPixel(60, 120)[3] > 0.5,
        `clearedOnLost=${clearedOnLost}, keptAfterUp=${layers.paint.getPixel(60, 120)[3].toFixed(2)}`);

      // I8: exact barrel-held across two contacts test case from Layer 6
      app.clear();
      const dprScale = window.devicePixelRatio || 1;
      app.setBrushSizePx(Math.max(4, Math.round(4 * dprScale)));
      const seqI8 = [
        ['pointerdown', 10, 2, 0],
        ['pointermove', 30, 2, 0.5],
        ['pointermove', 50, 2, 0.5],
        ['pointermove', 70, 2, 0],
        ['pointermove', 90, 2, 0.5],
        ['pointermove', 110, 2, 0.5],
        ['pointermove', 120, 2, 0],
        ['pointerup', 120, 0, 0]
      ];
      const rectI = canvas.getBoundingClientRect();
      for (const [t, xCss, b, p] of seqI8) {
        send(t, { pointerType: 'pen', pointerId: 70, clientX: rectI.left + xCss, clientY: rectI.top + 50, buttons: b, pressure: p });
      }
      app.input.flushNow();
      const alphaAtCss = (xCss, yCss) => {
        const d = display.clientToDoc(rectI.left + xCss, rectI.top + yCss);
        return Math.max(
          layers.paint.getPixel(Math.floor(d.x), Math.floor(d.y))[3],
          layers.paint.getPixel(Math.max(0, Math.floor(d.x - 0.5)), Math.max(0, Math.floor(d.y - 0.5)))[3]
        );
      };
      const i8Ok = alphaAtCss(40, 50) > 0.5 && alphaAtCss(100, 50) > 0.5 &&
        alphaAtCss(10, 50) === 0 && alphaAtCss(70, 50) === 0 && alphaAtCss(120, 50) === 0;
      check('I8', 'Barrel held across two contacts: ink at 40 & 100, none at 10, 70, 120',
        i8Ok, `a10=${alphaAtCss(10, 50).toFixed(2)}, a40=${alphaAtCss(40, 50).toFixed(2)}, a70=${alphaAtCss(70, 50).toFixed(2)}, a100=${alphaAtCss(100, 50).toFixed(2)}, a120=${alphaAtCss(120, 50).toFixed(2)}`);

      // I9: flick with distant release (both pressure=0 and pressure=0.25)
      app.clear();
      send('pointerdown', { pointerType: 'pen', pointerId: 71, clientX: rectI.left + 20, clientY: rectI.top + 50, buttons: 1, pressure: 0.5 });
      send('pointermove', { pointerType: 'pen', pointerId: 71, clientX: rectI.left + 40, clientY: rectI.top + 50, buttons: 1, pressure: 0.5 });
      send('pointerup', { pointerType: 'pen', pointerId: 71, clientX: rectI.left + 100, clientY: rectI.top + 50, buttons: 0, pressure: 0 });
      app.input.flushNow();
      const i9aOk = alphaAtCss(40, 50) > 0.5 && alphaAtCss(70, 50) === 0 && alphaAtCss(100, 50) === 0;

      app.clear();
      send('pointerdown', { pointerType: 'pen', pointerId: 72, clientX: rectI.left + 20, clientY: rectI.top + 50, buttons: 1, pressure: 0.5 });
      send('pointermove', { pointerType: 'pen', pointerId: 72, clientX: rectI.left + 40, clientY: rectI.top + 50, buttons: 1, pressure: 0.5 });
      send('pointerup', { pointerType: 'pen', pointerId: 72, clientX: rectI.left + 100, clientY: rectI.top + 50, buttons: 0, pressure: 0.25 });
      app.input.flushNow();
      const i9bOk = alphaAtCss(40, 50) > 0.5 && alphaAtCss(70, 50) > 0.5 && alphaAtCss(100, 50) > 0.5;
      check('I9', 'Distant release: p=0 leaves no tail; p=0.25 draws to release',
        i9aOk && i9bOk, `p0Ok=${i9aOk}, p25Ok=${i9bOk}`);

      // Case 3 (coalesced L-corner): down (20,20), one move with coalesced [(20,80), (80,80)] -> ink at (20,50) & (50,80), none at (50,50)
      app.clear();
      send('pointerdown', { pointerType: 'pen', pointerId: 73, clientX: rectI.left + 20, clientY: rectI.top + 20, buttons: 1, pressure: 0.5 });
      const coalEv = new PointerEvent('pointermove', {
        bubbles: true, cancelable: true, pointerId: 73, pointerType: 'pen', isPrimary: true,
        clientX: rectI.left + 80, clientY: rectI.top + 80, buttons: 1, pressure: 0.5
      });
      const sub1 = new PointerEvent('pointermove', {
        pointerId: 73, pointerType: 'pen', isPrimary: true,
        clientX: rectI.left + 20, clientY: rectI.top + 80, buttons: 1, pressure: 0.5
      });
      const sub2 = new PointerEvent('pointermove', {
        pointerId: 73, pointerType: 'pen', isPrimary: true,
        clientX: rectI.left + 80, clientY: rectI.top + 80, buttons: 1, pressure: 0.5
      });
      coalEv.getCoalescedEvents = function () { return [sub1, sub2]; };
      canvas.dispatchEvent(coalEv);
      send('pointerup', { pointerType: 'pen', pointerId: 73, clientX: rectI.left + 80, clientY: rectI.top + 80, buttons: 0, pressure: 0 });
      app.input.flushNow();
      const i9cOk = alphaAtCss(20, 50) > 0.5 && alphaAtCss(50, 80) > 0.5 && alphaAtCss(50, 50) === 0;
      check('I9-Coalesced', 'Coalesced L-corner draws along (20,50) and (50,80), not diagonal (50,50)',
        i9cOk, `a(20,50)=${alphaAtCss(20, 50).toFixed(2)}, a(50,80)=${alphaAtCss(50, 80).toFixed(2)}, a(50,50)=${alphaAtCss(50, 50).toFixed(2)}`);

      // I10: Clear mid-stroke, then more moves and release -> no ink
      app.clear();
      app.setBrushSizePx(12);
      send('pointerdown', { pointerType: 'pen', pointerId: 74, clientX: c6a.x, clientY: c6a.y, buttons: 1, pressure: 0.6 });
      send('pointermove', { pointerType: 'pen', pointerId: 74, clientX: c6b.x, clientY: c6b.y, buttons: 1, pressure: 0.6 });
      app.input.flushNow();
      app.clearCanvasOnly();
      send('pointermove', { pointerType: 'pen', pointerId: 74, clientX: c6b.x + 20, clientY: c6b.y, buttons: 1, pressure: 0.6 });
      send('pointerup', { pointerType: 'pen', pointerId: 74, clientX: c6b.x + 30, clientY: c6b.y, buttons: 0, pressure: 0 });
      app.input.flushNow();
      check('I10', 'Clear mid-stroke abandons stroke; subsequent moves & release leave no ink',
        !global.__penAppHasInk(), `hasInk=${global.__penAppHasInk()}`);

      // I11: preview appears on hover and disappears on pointerleave
      send('pointermove', { pointerType: 'pen', pointerId: 75, clientX: c6a.x, clientY: c6a.y, buttons: 0, pressure: 0 });
      app.input.flushNow();
      const shownHover = app.overlayState.visible && overlayHasNonZeroAlpha();
      send('pointerleave', { pointerType: 'pen', pointerId: 75, clientX: c6a.x, clientY: c6a.y, buttons: 0, pressure: 0 });
      const goneLeave = !app.overlayState.visible && !overlayHasNonZeroAlpha();
      check('I11', 'Hover preview appears on hover and disappears on pointerleave',
        shownHover && goneLeave, `shownHover=${shownHover}, goneLeave=${goneLeave}`);

      // I12: mouse hovers over canvas (no pointerleave), then pen draws
      app.clear();
      send('pointermove', { pointerType: 'mouse', pointerId: 80, clientX: c6a.x, clientY: c6a.y, buttons: 0, pressure: 0 });
      app.input.flushNow();
      send('pointerdown', { pointerType: 'pen', pointerId: 81, clientX: c6b.x, clientY: c6b.y, buttons: 1, pressure: 0.7 });
      send('pointermove', { pointerType: 'pen', pointerId: 81, clientX: c6b.x + 25, clientY: c6b.y, buttons: 1, pressure: 0.7 });
      send('pointerup', { pointerType: 'pen', pointerId: 81, clientX: c6b.x + 25, clientY: c6b.y, buttons: 0, pressure: 0 });
      app.input.flushNow();
      check('I12', 'Hovering mouse does not block pen from drawing (no mouse pointerleave)',
        layers.paint.getPixel(120, 120)[3] > 0.5, `penInkA=${layers.paint.getPixel(120, 120)[3].toFixed(2)}`);

      // I13: eraser bit (buttons 32, button 5) draws red; tip draws dark ink
      app.clear();
      const cTip = display.docToClient(80, 140), cEra = display.docToClient(160, 140);
      send('pointerdown', { pointerType: 'pen', pointerId: 82, clientX: cTip.x, clientY: cTip.y, button: 0, buttons: 1, pressure: 0.8 });
      send('pointerup', { pointerType: 'pen', pointerId: 82, clientX: cTip.x, clientY: cTip.y, button: 0, buttons: 0, pressure: 0 });
      send('pointerdown', { pointerType: 'pen', pointerId: 83, clientX: cEra.x, clientY: cEra.y, button: 5, buttons: 32, pressure: 0.8 });
      send('pointerup', { pointerType: 'pen', pointerId: 83, clientX: cEra.x, clientY: cEra.y, button: 5, buttons: 0, pressure: 0 });
      app.input.flushNow();
      const tipPx = layers.paint.getPixel(80, 140);
      const eraPx = layers.paint.getPixel(160, 140);
      const i13Ok = tipPx[3] > 0.9 && tipPx[0] < 0.25 &&
        eraPx[3] > 0.9 && eraPx[0] > 0.7 && eraPx[1] < 0.25 && eraPx[2] < 0.25;
      check('I13', 'Eraser end (buttons 32) draws red; tip draws ink colour',
        i13Ok, `tip=[${tipPx.slice(0, 3).map(v => v.toFixed(2)).join(',')}], era=[${eraPx.slice(0, 3).map(v => v.toFixed(2)).join(',')}]`);

      app.setBrushSizePx(null);
      app.clear();
    }

    // ==================== STEP 4: OVERLAY, TILT/ROTATION BRUSHES, GRAPH, PF4 ====================
    {
      function measureInkAspect(surf, cx, cy, halfBox) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (let y = Math.max(0, cy - halfBox); y <= Math.min(surf.height - 1, cy + halfBox); y++) {
          for (let x = Math.max(0, cx - halfBox); x <= Math.min(surf.width - 1, cx + halfBox); x++) {
            if (surf.getPixel(x, y)[3] > 0.4) {
              if (x < minX) minX = x; if (x > maxX) maxX = x;
              if (y < minY) minY = y; if (y > maxY) maxY = y;
            }
          }
        }
        return { w: maxX - minX + 1, h: maxY - minY + 1 };
      }

      // S1-OverlaySync: overlay canvas matches draw canvas in device pixels
      check('S1-OverlaySync', 'Stacked overlay canvas matches drawing canvas device pixels',
        overlayCanvas.width === canvas.width && overlayCanvas.height === canvas.height,
        `draw=${canvas.width}x${canvas.height}, overlay=${overlayCanvas.width}x${overlayCanvas.height}`);

      // S1-TiltDir: ellipse long axis follows azimuth
      const lTd = new L.LayerStack(180, 120);
      const bTd = new B.BrushEngine(lTd, { mode: 'tilt-direction', size: 28, spacing: 0.15 });
      bTd.playStroke([{ x: 50, y: 60, pressure: 0.8, tiltX: 35, tiltY: 0, timeUs: 0, phase: 'd' }]);
      bTd.playStroke([{ x: 130, y: 60, pressure: 0.8, tiltX: 0, tiltY: 35, timeUs: 0, phase: 'd' }]);
      const tdH = measureInkAspect(lTd.paint, 50, 60, 40);
      const tdV = measureInkAspect(lTd.paint, 130, 60, 40);
      check('S1-TiltDir', 'Tilt direction brush aligns long axis with lean azimuth',
        tdH.w > tdH.h * 2.0 && tdV.h > tdV.w * 2.0,
        `horiz=${tdH.w}x${tdH.h}, vert=${tdV.w}x${tdV.h}`);

      // S1-TiltAmt: longer when tipped further
      const lTa = new L.LayerStack(180, 120);
      const bTa = new B.BrushEngine(lTa, { mode: 'tilt-amount', size: 24, spacing: 0.15 });
      bTa.playStroke([{ x: 50, y: 60, pressure: 0.8, tiltX: 0, tiltY: 0, timeUs: 0, phase: 'd' }]);
      bTa.playStroke([{ x: 130, y: 60, pressure: 0.8, tiltX: 55, tiltY: 0, timeUs: 0, phase: 'd' }]);
      const taUp = measureInkAspect(lTa.paint, 50, 60, 45);
      const taFlat = measureInkAspect(lTa.paint, 130, 60, 45);
      const upRatio = taUp.w / Math.max(1, taUp.h);
      const flatRatio = taFlat.w / Math.max(1, taFlat.h);
      check('S1-TiltAmt', 'Tilt amount brush elongates further as pen tips from vertical',
        Math.abs(upRatio - 1) < 0.2 && flatRatio > 2.0,
        `upright=${taUp.w}x${taUp.h} (${upRatio.toFixed(2)}), tilted=${taFlat.w}x${taFlat.h} (${flatRatio.toFixed(2)})`);

      // S1-Rot: turned ONLY by twist (tilt has zero effect); no-rotation notice shown until twist arrives
      const lRotA = new L.LayerStack(180, 120), lRotB = new L.LayerStack(180, 120);
      const bRotA = new B.BrushEngine(lRotA, { mode: 'rotation', size: 28, spacing: 0.15 });
      const bRotB = new B.BrushEngine(lRotB, { mode: 'rotation', size: 28, spacing: 0.15 });
      bRotA.playStroke([{ x: 50, y: 60, pressure: 0.8, tiltX: 0, tiltY: 0, twist: 0, timeUs: 0, phase: 'd' }]);
      bRotA.playStroke([{ x: 130, y: 60, pressure: 0.8, tiltX: 0, tiltY: 0, twist: 90, timeUs: 0, phase: 'd' }]);
      // Same twist, extreme tilt -> must be pixel-identical!
      bRotB.playStroke([{ x: 50, y: 60, pressure: 0.8, tiltX: 45, tiltY: -35, twist: 0, timeUs: 0, phase: 'd' }]);
      bRotB.playStroke([{ x: 130, y: 60, pressure: 0.8, tiltX: -40, tiltY: 50, twist: 90, timeUs: 0, phase: 'd' }]);
      let rotTiltDiff = 0;
      for (let i = 0; i < lRotA.paint.data.length; i++) rotTiltDiff = Math.max(rotTiltDiff, Math.abs(lRotA.paint.data[i] - lRotB.paint.data[i]));
      const r0 = measureInkAspect(lRotA.paint, 50, 60, 40);
      const r90 = measureInkAspect(lRotA.paint, 130, 60, 40);
      // Notice visibility check
      app.clear();
      app.setBrushMode('rotation');
      app.renderNow();
      const noticeBefore = getComputedStyle(app.rotationNotice).display !== 'none';
      const cRot = display.docToClient(100, 100);
      send('pointermove', { pointerType: 'pen', pointerId: 90, clientX: cRot.x, clientY: cRot.y, buttons: 0, pressure: 0, twist: 45 });
      app.input.flushNow();
      app.renderNow();
      const noticeAfter = getComputedStyle(app.rotationNotice).display === 'none';
      check('S1-Rot', 'Rotation brush follows twist only (tilt ignored) and reports when no twist arrived',
        r0.w > r0.h * 2.0 && r90.h > r90.w * 2.0 && rotTiltDiff === 0 && noticeBefore && noticeAfter,
        `tw0=${r0.w}x${r0.h}, tw90=${r90.w}x${r90.h}, tiltDiff=${rotTiltDiff}, notice=${noticeBefore}->${noticeAfter}`);

      // S1-Graph: plotted by sample, holds still when idle
      app.clear();
      app.setBrushMode('width');
      const rectG = canvas.getBoundingClientRect();
      for (let i = 0; i < 30; i++) {
        send(i === 0 ? 'pointerdown' : 'pointermove', {
          pointerType: 'pen', pointerId: 91,
          clientX: rectG.left + 40 + i * 3, clientY: rectG.top + 80,
          buttons: 1, pressure: 0.1 + 0.8 * (i / 29)
        });
      }
      send('pointerup', { pointerType: 'pen', pointerId: 91, clientX: rectG.left + 130, clientY: rectG.top + 80, buttons: 0, pressure: 0 });
      app.input.flushNow();
      app.renderNow();
      const lenBefore = app.pressureHistory.length;
      const rendersBefore = app.getGraphRenderCount();
      const gSnap1 = app.graphCanvas.getContext('2d').getImageData(0, 0, app.graphCanvas.width, app.graphCanvas.height).data;
      await new Promise(r => setTimeout(r, 150));
      const lenAfter = app.pressureHistory.length;
      const rendersAfter = app.getGraphRenderCount();
      const gSnap2 = app.graphCanvas.getContext('2d').getImageData(0, 0, app.graphCanvas.width, app.graphCanvas.height).data;
      let gSame = lenBefore === lenAfter && lenBefore >= 30 && rendersBefore === rendersAfter && gSnap1.length === gSnap2.length;
      let gHasInk = false;
      let maxByteDiff = 0;
      for (let i = 0; i < gSnap1.length; i++) {
        if ((i & 3) === 3 && gSnap1[i] > 100) gHasInk = true;
        const d = Math.abs(gSnap1[i] - gSnap2[i]);
        if (d > maxByteDiff) maxByteDiff = d;
      }
      gSame = gSame && maxByteDiff <= 1;
      check('S1-Graph', 'Pressure graph plots by sample and holds completely still when idle',
        gSame && gHasInk, `pts=${lenBefore}->${lenAfter}, renders=${rendersBefore}->${rendersAfter}, maxByteDiff=${maxByteDiff}, hasInk=${gHasInk}`);

      // PF4: 200 large rotated ellipse outline updates < 0.5 ms/update and drawing canvas untouched
      const pf4 = global.__measurePF4();
      check('PF4', '200 large rotated outline updates <0.5ms/update with drawing canvas untouched',
        pf4 && pf4.avgMs < 0.5 && pf4.drawDirtyNull,
        pf4 ? `avg=${pf4.avgMs.toFixed(4)}ms (${pf4.totalMs.toFixed(2)}ms/200), drawDirtyNull=${pf4.drawDirtyNull}` : 'null');

      app.setBrushMode('width');
      app.clear();
    }

    const passed = results.filter(r => r.pass).length;
    const report = { done: true, stage: 'stage-1-step-4', passed, total: results.length, results };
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

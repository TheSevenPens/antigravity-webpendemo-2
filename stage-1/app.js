(function (global) {
  'use strict';

  const U = global.PenKernel.pointerUtils;
  const S = global.PenKernel.surface;
  const L = global.PenKernel.layers;
  const D = global.PenKernel.display;
  const B = global.PenKernel.brush;
  const I = global.PenKernel.input;

  const params = new URLSearchParams(window.location.search);
  const offsetParam = parseFloat(params.get('offset') || '0');
  const forceFallbackSizing = params.has('estimate');

  const area = document.getElementById('pen-area');
  const canvas = document.getElementById('draw-canvas');
  const overlayCanvas = document.getElementById('overlay-canvas');
  const overlayCtx = overlayCanvas.getContext('2d');
  const graphCanvas = document.getElementById('pressure-graph');
  const graphCtx = graphCanvas.getContext('2d');
  const brushSelect = document.getElementById('brush-select');
  const clearBtn = document.getElementById('clear-btn');
  const statusLine = document.getElementById('status-line');
  const rotationNotice = document.getElementById('rotation-notice');
  const graphSamplesLabel = document.getElementById('graph-samples');

  if (Number.isFinite(offsetParam) && offsetParam !== 0) {
    area.style.paddingLeft = offsetParam + 'px';
    area.style.paddingTop = offsetParam + 'px';
    overlayCanvas.style.left = offsetParam + 'px';
    overlayCanvas.style.top = offsetParam + 'px';
    overlayCanvas.style.width = `calc(100% - ${offsetParam}px)`;
    overlayCanvas.style.height = `calc(100% - ${offsetParam}px)`;
  }

  const elType = document.getElementById('ro-pointer-type');
  const elXY = document.getElementById('ro-xy');
  const elPressure = document.getElementById('ro-pressure');
  const elTilt = document.getElementById('ro-tilt');
  const elAzAlt = document.getElementById('ro-az-alt');
  const elTwist = document.getElementById('ro-twist');
  const elButtons = document.getElementById('ro-buttons');
  const elEraser = document.getElementById('ro-eraser');
  const elRate = document.getElementById('ro-rate');
  const elTwistWarn = document.getElementById('twist-warning');

  const elDiagSummary = document.getElementById('diag-summary');
  const elDiagCounts = document.getElementById('diag-counts');
  const elDiagCaps = document.getElementById('diag-caps');
  const elDiagEnv = document.getElementById('diag-env');
  const elLog = document.getElementById('event-log');

  const tracker = U.createReadoutTracker(300);
  let dirtyUI = true;
  let dirtyGraph = true;

  // Pressure history plotted strictly by sample index (max 300 points; holds still when idle)
  const MAX_GRAPH_PTS = 300;
  const pressureHistory = [];
  let graphDirtyRectInitialized = false;
  let graphRenderCount = 0;

  // Stacked overlay state (zero recomposites of drawing canvas during hover/preview — PF4)
  const overlayState = {
    visible: false,
    x: 0,
    y: 0,
    contact: false,
    eraser: false,
    pressure: 0,
    azimuth: 0,
    altitude: Math.PI * 0.5,
    twist: 0,
    isEllipse: false,
    rx: 10,
    ry: 10,
    angleRad: 0
  };
  let lastOverlayBounds = null;

  let layers = null;
  let brush = null;
  let customBrushSizePx = null;

  function defaultBrushSizePx() {
    return Math.round(18 * (window.devicePixelRatio || 1));
  }

  function applyBrushMode(mode) {
    if (!brush) return;
    const size = customBrushSizePx !== null ? customBrushSizePx : defaultBrushSizePx();
    brush.setOptions({
      mode: mode,
      size: size,
      minSizeFraction: 0.1,
      spacing: 0.15,
      opacity: 1.0,
      blend: 'stroke',
      placement: 'distance',
      opacityFromPressure: mode === 'opacity',
      color: { r: 0.08, g: 0.1, b: 0.14 },
      eraserColor: { r: 0.85, g: 0.15, b: 0.15 },
      useEraserColor: true
    });
    updateRotationNotice();
  }

  function updateRotationNotice() {
    const show = brushSelect.value === 'rotation' && !tracker.state.twistNonZeroSeen;
    rotationNotice.style.display = show ? 'inline-block' : 'none';
  }

  const display = D.createDisplay(canvas, {
    alpha: false,
    desynchronized: true,
    forceFallbackSizing,
    onResize: function (w, h) {
      // Keep stacked overlay canvas identical in device pixels to draw-canvas (Layer 2)
      if (overlayCanvas.width !== w || overlayCanvas.height !== h) {
        overlayCanvas.width = w;
        overlayCanvas.height = h;
        lastOverlayBounds = null;
      }
      if (!layers) {
        layers = new L.LayerStack(w, h, { background: { r: 1, g: 1, b: 1, a: 1 } });
        brush = new B.BrushEngine(layers, { size: defaultBrushSizePx() });
        applyBrushMode(brushSelect.value);
      } else {
        layers.growTo(w, h);
        if (customBrushSizePx === null) brush.setOptions({ size: defaultBrushSizePx() });
      }
      display.presentFull(layers);
      updateEnvReadout();
    }
  });

  // Size pressure graph via ResizeObserver (never per-frame layout read — M28)
  const graphObserver = new ResizeObserver(function (entries) {
    const entry = entries[0];
    if (!entry) return;
    const box = entry.devicePixelContentBoxSize && entry.devicePixelContentBoxSize[0];
    const w = box ? box.inlineSize : Math.round(entry.contentRect.width * (window.devicePixelRatio || 1));
    const h = box ? box.blockSize : Math.round(entry.contentRect.height * (window.devicePixelRatio || 1));
    if (w > 0 && h > 0 && (graphCanvas.width !== w || graphCanvas.height !== h)) {
      graphCanvas.width = w;
      graphCanvas.height = h;
      graphDirtyRectInitialized = true;
      dirtyGraph = true;
    }
  });
  try { graphObserver.observe(graphCanvas, { box: 'device-pixel-content-box' }); }
  catch (_) { graphObserver.observe(graphCanvas); }

  const twistBug = U.detectWindowsChromiumTwistBug(navigator.userAgent, navigator.userAgentData);
  if (twistBug.affected) {
    elTwistWarn.style.display = 'block';
    elTwistWarn.textContent = `Windows Chromium ${twistBug.majorVersion} (<157): twist wraps 0–179 twice per full turn.`;
  }

  function updateEnvReadout() {
    const hasCoalesced = typeof PointerEvent !== 'undefined' &&
      typeof PointerEvent.prototype.getCoalescedEvents === 'function';
    const attrs = display.getContextAttributes();
    elDiagEnv.textContent = `dpr=${window.devicePixelRatio} · canvas=${canvas.width}x${canvas.height} · desync=${Boolean(attrs.desynchronized)} · coalesced=${hasCoalesced ? 'yes' : 'no'}`;
  }
  updateEnvReadout();

  function clearOverlayRect() {
    if (lastOverlayBounds) {
      overlayCtx.clearRect(lastOverlayBounds.x, lastOverlayBounds.y, lastOverlayBounds.w, lastOverlayBounds.h);
      lastOverlayBounds = null;
    }
  }

  function drawOverlayFromSample(s, contact) {
    clearOverlayRect();
    const dpr = window.devicePixelRatio || 1;
    const mode = brushSelect.value;
    const isEllipticalMode = mode === 'tilt-direction' || mode === 'tilt-amount' || mode === 'rotation';

    // Compute dab geometry at current sample (when hovering, use p=0.5 so elliptical guide is clearly visible)
    const previewSample = contact ? s : Object.assign({}, s, { pressure: 0.5 });
    const geom = brush ? brush.computeDabGeometry(previewSample) : { rx: 10 * dpr, ry: 10 * dpr, angleRad: 0, isEllipse: false };

    // Stage 1 spec: larger outline for the three elliptical brushes so tilt/rotation response is clearly visible
    const scaleMult = isEllipticalMode ? 2.4 : 1.0;
    const rx = Math.max(5 * dpr, geom.rx * scaleMult);
    const ry = Math.max(5 * dpr, geom.ry * scaleMult);
    const angle = geom.angleRad || 0;

    overlayState.visible = true;
    overlayState.x = s.x;
    overlayState.y = s.y;
    overlayState.contact = contact;
    overlayState.eraser = Boolean(s.eraser);
    overlayState.pressure = s.pressure || 0;
    overlayState.azimuth = s.azimuth || 0;
    overlayState.altitude = s.altitude !== undefined ? s.altitude : Math.PI * 0.5;
    overlayState.twist = s.twist || 0;
    overlayState.isEllipse = isEllipticalMode;
    overlayState.rx = rx;
    overlayState.ry = ry;
    overlayState.angleRad = angle;

    const strokeColor = overlayState.eraser ? '#d92d20' : '#1d5fd6';
    const fillColor = overlayState.eraser ? 'rgba(217, 45, 32, 0.14)' : 'rgba(29, 95, 214, 0.10)';
    const lineW = Math.max(1.5, 1.5 * dpr);

    overlayCtx.save();
    overlayCtx.translate(s.x, s.y);
    overlayCtx.rotate(angle);
    overlayCtx.beginPath();
    overlayCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    if (contact) {
      overlayCtx.fillStyle = fillColor;
      overlayCtx.fill();
    }
    overlayCtx.lineWidth = lineW;
    overlayCtx.strokeStyle = strokeColor;
    overlayCtx.stroke();

    // Orientation tick for elliptical brushes + center tip dot (cursor hidden on Windows while touching)
    if (isEllipticalMode) {
      overlayCtx.beginPath();
      overlayCtx.moveTo(0, 0);
      overlayCtx.lineTo(rx, 0);
      overlayCtx.stroke();
    }
    overlayCtx.beginPath();
    overlayCtx.arc(0, 0, Math.max(2, 2 * dpr), 0, Math.PI * 2);
    overlayCtx.fillStyle = strokeColor;
    overlayCtx.fill();
    overlayCtx.restore();

    const maxR = Math.ceil(Math.max(rx, ry) + lineW + 6);
    const bx = Math.max(0, Math.floor(s.x - maxR));
    const by = Math.max(0, Math.floor(s.y - maxR));
    const bw = Math.min(overlayCanvas.width - bx, maxR * 2 + 2);
    const bh = Math.min(overlayCanvas.height - by, maxR * 2 + 2);
    lastOverlayBounds = { x: bx, y: by, w: Math.max(0, bw), h: Math.max(0, bh) };
  }

  function hideOverlay() {
    clearOverlayRect();
    overlayState.visible = false;
  }

  function pushPressurePoint(sample) {
    // Only plot accepted non-touch pointers (pen & mouse); holds completely still when idle
    if (sample.pointerType === 'touch') return;
    pressureHistory.push({
      p: Math.max(0, Math.min(1, sample.pressure || 0)),
      eraser: Boolean(sample.eraser),
      contact: Boolean(sample.contact || sample.pressure > 0 || (sample.buttons & 1) || (sample.buttons & 32))
    });
    if (pressureHistory.length > MAX_GRAPH_PTS) {
      pressureHistory.shift();
    }
    dirtyGraph = true;
  }

  function renderPressureGraph() {
    const w = graphCanvas.width;
    const h = graphCanvas.height;
    if (w <= 0 || h <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    const padX = Math.round(4 * dpr);
    const padY = Math.round(6 * dpr);
    const plotW = Math.max(1, w - padX * 2);
    const plotH = Math.max(1, h - padY * 2);

    graphCtx.clearRect(0, 0, w, h);

    // Subtle reference lines at 0.0, 0.5 (mouse trap line), and 1.0
    graphCtx.strokeStyle = '#e2e8f0';
    graphCtx.lineWidth = Math.max(1, dpr);
    graphCtx.beginPath();
    for (const frac of [0, 0.5, 1]) {
      const y = Math.round(padY + (1 - frac) * plotH) + 0.5;
      graphCtx.moveTo(padX, y);
      graphCtx.lineTo(w - padX, y);
    }
    graphCtx.stroke();

    const n = pressureHistory.length;
    graphSamplesLabel.textContent = `${n} pts`;
    if (n === 0) {
      dirtyGraph = false;
      return;
    }

    const stepX = plotW / Math.max(1, MAX_GRAPH_PTS - 1);
    const startIdx = Math.max(0, n - MAX_GRAPH_PTS);
    graphCtx.lineWidth = Math.max(1.5, 1.5 * dpr);

    // Draw curve by sample index (fixed horizontal spacing per sample — independent of wall clock)
    for (let i = startIdx + 1; i < n; i++) {
      const prev = pressureHistory[i - 1];
      const cur = pressureHistory[i];
      const x0 = padX + (i - 1 - startIdx) * stepX;
      const y0 = padY + (1 - prev.p) * plotH;
      const x1 = padX + (i - startIdx) * stepX;
      const y1 = padY + (1 - cur.p) * plotH;
      graphCtx.strokeStyle = cur.eraser ? '#d92d20' : '#1d5fd6';
      graphCtx.beginPath();
      graphCtx.moveTo(x0, y0);
      graphCtx.lineTo(x1, y1);
      graphCtx.stroke();
    }
    if (n === 1) {
      const only = pressureHistory[0];
      graphCtx.fillStyle = only.eraser ? '#d92d20' : '#1d5fd6';
      graphCtx.beginPath();
      graphCtx.arc(padX, padY + (1 - only.p) * plotH, 2 * dpr, 0, Math.PI * 2);
      graphCtx.fill();
    }
    dirtyGraph = false;
    graphRenderCount += 1;
  }

  const input = I.createInputController(canvas, display, {
    onRawEvent: function (ev, count, list) {
      const now = performance.now();
      if (list && list.length > 1) {
        for (let i = 0; i < list.length; i++) {
          const entry = tracker.recordEvent(list[i], now, i === 0 ? list.length : 0);
          if (ev.type === 'pointermove' || ev.type === 'pointerdown' || ev.type === 'pointerup') {
            pushPressurePoint(entry);
          }
        }
      } else {
        const entry = tracker.recordEvent(ev, now, count);
        if (ev.type === 'pointermove' || ev.type === 'pointerdown' || ev.type === 'pointerup') {
          pushPressurePoint(entry);
        }
      }
      dirtyUI = true;
    },
    onStrokeStart: function (s) {
      if (brush) brush.begin(s);
      drawOverlayFromSample(s, true);
    },
    onStrokeMove: function (s) {
      if (brush) brush.move(s);
      drawOverlayFromSample(s, true);
    },
    onStrokeEnd: function (s) {
      if (brush) brush.end(s);
      drawOverlayFromSample(s, false);
    },
    onCancel: function () {
      if (brush) brush.cancel();
      hideOverlay();
    },
    onHover: function (s) {
      drawOverlayFromSample(s, false);
    },
    onHoverEnd: function () {
      hideOverlay();
    },
    onBatchDone: function () {
      if (layers) display.presentDirty(layers);
    }
  });

  brushSelect.addEventListener('change', function () {
    applyBrushMode(brushSelect.value);
  });

  function clearCanvasOnly() {
    input.clearStroke();
    if (brush) brush.cancel();
    if (layers) {
      layers.clearAll();
      display.presentFull(layers);
    }
  }

  function clearAll() {
    clearCanvasOnly();
    tracker.reset();
    pressureHistory.length = 0;
    hideOverlay();
    dirtyUI = true;
    dirtyGraph = true;
    renderUI(performance.now());
    renderPressureGraph();
  }

  clearBtn.addEventListener('click', clearCanvasOnly);

  function renderUI(now) {
    const rateInfo = tracker.getSamplesPerSec(now);
    const latest = tracker.state.latest;
    const summary = tracker.getSummary();
    updateRotationNotice();

    if (!latest) {
      statusLine.textContent = 'No input yet';
      elType.textContent = '—';
      elXY.textContent = '—';
      elPressure.textContent = '—';
      elTilt.textContent = '—';
      elAzAlt.textContent = '—';
      elTwist.textContent = '—';
      elButtons.textContent = '—';
      elEraser.textContent = 'no';
      elEraser.classList.remove('eraser-active');
      elRate.textContent = 'no new samples';
      elDiagSummary.textContent = 'Status: No input yet';
      elDiagCounts.textContent = 'Hover: 0 · Contact: 0 · Pressure levels: 0';
      elDiagCaps.textContent = 'Tilt: no · Twist: none · Barrel: no · Eraser: no';
      elLog.textContent = '';
      dirtyUI = false;
      return;
    }

    if (latest.pointerType === 'touch') {
      statusLine.textContent = 'Touch ignored';
    } else if (latest.pointerType === 'mouse') {
      statusLine.textContent = 'Mouse: no pressure';
    } else if (rateInfo.stale) {
      statusLine.textContent = 'No new samples';
    } else {
      statusLine.textContent = 'Pen detected';
    }

    elType.textContent = latest.pointerType;
    elXY.textContent = `${latest.clientX.toFixed(1)}  ${latest.clientY.toFixed(1)}`;
    elPressure.textContent = latest.pressure.toFixed(4);
    elTilt.textContent = `${Math.round(latest.tiltX)}°  ${Math.round(latest.tiltY)}°`;
    const azDeg = Math.round(latest.azimuth * 180 / Math.PI);
    const altDeg = Math.round(latest.altitude * 180 / Math.PI);
    elAzAlt.textContent = `${azDeg}° (${latest.azimuth.toFixed(2)}r) / ${altDeg}° (${latest.altitude.toFixed(2)}r)`;
    elTwist.textContent = summary.twistNonZeroSeen
      ? `${Math.round(latest.twist)}° (seen)`
      : `${Math.round(latest.twist)}° (none seen)`;
    elButtons.textContent = U.decodeButtons(latest.buttons, latest.pointerType);
    elEraser.textContent = latest.eraser ? 'yes' : 'no';
    elEraser.classList.toggle('eraser-active', latest.eraser);
    elRate.textContent = rateInfo.stale ? 'no new samples' : `${rateInfo.rate}/s`;

    elDiagSummary.textContent = `Status: ${summary.penStatus}`;
    elDiagCounts.textContent = `Hover: ${summary.hoverCount} · Contact: ${summary.contactCount} · Pressure levels: ${summary.distinctPressures}`;
    elDiagCaps.textContent = `Tilt: ${summary.tiltSeen ? 'yes' : 'no'} · Twist: ${summary.twistNonZeroSeen ? 'yes' : 'none'} · Barrel: ${summary.barrelSeen ? 'yes' : 'no'} · Eraser: ${summary.eraserSeen ? 'yes' : 'no'}`;

    const lines = [];
    const maxShow = Math.min(tracker.state.log.length, 28);
    for (let i = 0; i < maxShow; i++) {
      const e = tracker.state.log[i];
      lines.push(`${e.type.padEnd(11)} ${e.pointerType.padEnd(5)} (${e.clientX.toFixed(1)},${e.clientY.toFixed(1)}) p=${e.pressure.toFixed(3)} b=${e.buttons} t=${Math.round(e.tiltX)},${Math.round(e.tiltY)} tw=${Math.round(e.twist)}`);
    }
    elLog.textContent = lines.join('\n');
    dirtyUI = false;
  }

  let lastRaf = 0;
  let lastRateTick = 0;
  function frameLoop(now) {
    if (input.perf.recording && lastRaf > 0) {
      input.perf.frames.push(now - lastRaf);
    }
    lastRaf = now;
    if (dirtyUI || (now - lastRateTick >= 250)) {
      renderUI(now);
      lastRateTick = now;
    }
    if (dirtyGraph && graphDirtyRectInitialized) {
      renderPressureGraph();
    }
    requestAnimationFrame(frameLoop);
  }
  requestAnimationFrame(frameLoop);

  global.__penAppHasInk = function () {
    if (!layers) return false;
    const p = layers.paint.data;
    const s = layers.stroke.data;
    for (let i = 3; i < p.length; i += 4) {
      if (p[i] > 0.01 || s[i] > 0.01) return true;
    }
    return false;
  };

  global.__prepareD4Checkerboard = function () {
    if (!layers) return null;
    hideOverlay();
    const pData = layers.paint.data;
    const w = layers.width;
    const h = layers.height;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const off = (row + x) * 4;
        const v = ((x + y) & 1) === 0 ? 0 : 1;
        pData[off] = v; pData[off + 1] = v; pData[off + 2] = v; pData[off + 3] = 1;
      }
    }
    display.presentFull(layers);
    const ov = document.getElementById('selftest-overlay');
    if (ov) ov.style.display = 'none';
    const r = canvas.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height, canvasWidth: canvas.width, canvasHeight: canvas.height };
  };

  global.__measurePF3 = async function (frames) {
    const n = frames || 35;
    if (!layers) return null;
    const black = S.premulColor(0, 0, 0, 1);
    const white = S.premulColor(1, 1, 1, 1);
    const presentTimes = [];
    const rafDeltas = [];
    let prev = 0;

    for (let i = 0; i < 5; i++) {
      await new Promise(r => requestAnimationFrame(r));
      layers.paint.stampRoundDab(100, 100, 20, i % 2 === 0 ? black : white, 'copy');
      display.presentRect(layers, { x: 68, y: 68, w: 64, h: 64 });
    }
    for (let i = 0; i < n; i++) {
      const now = await new Promise(r => requestAnimationFrame(r));
      if (prev > 0) rafDeltas.push(now - prev);
      prev = now;
      layers.paint.stampRoundDab(100, 100, 20, i % 2 === 0 ? black : white, 'copy');
      const t0 = performance.now();
      display.presentRect(layers, { x: 68, y: 68, w: 64, h: 64 });
      presentTimes.push(performance.now() - t0);
    }
    presentTimes.sort((a, b) => a - b);
    const attrs = display.getContextAttributes();
    return {
      dpr: window.devicePixelRatio,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      medianMs: presentTimes[Math.floor(presentTimes.length / 2)],
      p95Ms: presentTimes[Math.min(presentTimes.length - 1, Math.floor(presentTimes.length * 0.95))],
      droppedFrames: rafDeltas.filter(ms => ms > 22).length,
      totalFrames: rafDeltas.length,
      desynchronized: Boolean(attrs.desynchronized),
      willReadFrequently: Boolean(attrs.willReadFrequently)
    };
  };

  // PF4 helper: 200 updates of a large rotated ellipse outline on overlayCanvas + verify drawing canvas untouched
  global.__measurePF4 = function () {
    if (!layers) return null;
    brushSelect.value = 'tilt-amount';
    applyBrushMode('tilt-amount');
    layers.consumeDirty();
    const cx = canvas.width * 0.5;
    const cy = canvas.height * 0.5;
    // Warm up
    for (let i = 0; i < 10; i++) {
      drawOverlayFromSample({ x: cx + i, y: cy, pressure: 0.6, azimuth: i * 0.1, altitude: 0.2, twist: 0, eraser: false }, false);
    }
    const t0 = performance.now();
    for (let i = 0; i < 200; i++) {
      drawOverlayFromSample({
        x: cx + Math.cos(i * 0.1) * 120,
        y: cy + Math.sin(i * 0.1) * 80,
        pressure: 0.7,
        azimuth: i * 0.08,
        altitude: 0.25,
        twist: 0,
        eraser: false
      }, false);
    }
    const totalMs = performance.now() - t0;
    const drawDirty = layers.dirtyRect;
    hideOverlay();
    return {
      dpr: window.devicePixelRatio,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      totalMs: totalMs,
      avgMs: totalMs / 200,
      drawDirtyNull: drawDirty === null
    };
  };

  global.__perfControl = {
    start: function (mode) {
      if (mode) {
        brushSelect.value = mode;
        applyBrushMode(mode);
      }
      clearCanvasOnly();
      input.perf.frames.length = 0;
      input.perf.flushes.length = 0;
      input.perf.recording = true;
      lastRaf = 0;
    },
    stop: function () {
      input.perf.recording = false;
      input.flushNow();
      const frames = input.perf.frames.slice();
      const flushes = input.perf.flushes.slice();
      const work = flushes.map(f => f.workMs).sort((a, b) => a - b);
      const p2d = flushes.map(f => f.penToDrawnMs).sort((a, b) => a - b);
      const penUpFlushes = flushes.filter(f => f.penUp);
      const pct = function (arr, q) {
        if (arr.length === 0) return 0;
        return arr[Math.min(arr.length - 1, Math.floor(arr.length * q))];
      };
      return {
        dpr: window.devicePixelRatio,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        frameCount: frames.length,
        droppedFrames: frames.filter(ms => ms > 22).length,
        maxFrameMs: frames.length ? Math.max.apply(null, frames) : 0,
        flushCount: flushes.length,
        workMedianMs: pct(work, 0.5),
        workP95Ms: pct(work, 0.95),
        workP99Ms: pct(work, 0.99),
        workMaxMs: work.length ? work[work.length - 1] : 0,
        penToDrawnMedianMs: pct(p2d, 0.5),
        penToDrawnP95Ms: pct(p2d, 0.95),
        penToDrawnP99Ms: pct(p2d, 0.99),
        penUpWorkMs: penUpFlushes.length ? penUpFlushes[penUpFlushes.length - 1].workMs : 0
      };
    }
  };

  global.__stage1App = {
    tracker,
    area,
    canvas,
    overlayCanvas,
    overlayCtx,
    overlayState,
    graphCanvas,
    pressureHistory,
    getGraphRenderCount: function () { return graphRenderCount; },
    rotationNotice,
    display,
    input,
    getLayers: function () { return layers; },
    getBrush: function () { return brush; },
    setBrushMode: function (m) { brushSelect.value = m; applyBrushMode(m); },
    setBrushSizePx: function (px) { customBrushSizePx = px; applyBrushMode(brushSelect.value); },
    clearCanvasOnly,
    clear: clearAll,
    renderNow: function () { renderUI(performance.now()); renderPressureGraph(); }
  };
  global.__penAppReady = true;
})(window);

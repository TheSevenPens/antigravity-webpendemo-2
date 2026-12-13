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
  const marker = document.getElementById('pen-marker');
  const brushSelect = document.getElementById('brush-select');
  const clearBtn = document.getElementById('clear-btn');
  const statusLine = document.getElementById('status-line');

  if (Number.isFinite(offsetParam) && offsetParam !== 0) {
    area.style.paddingLeft = offsetParam + 'px';
    area.style.paddingTop = offsetParam + 'px';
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
  let markerVisible = false;
  let markerState = { x: 0, y: 0, contact: false, eraser: false, pressure: 0 };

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
  }

  const display = D.createDisplay(canvas, {
    alpha: false,
    desynchronized: true,
    forceFallbackSizing,
    onResize: function (w, h) {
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

  function updateMarkerVisual() {
    if (!markerVisible) {
      marker.style.display = 'none';
      return;
    }
    marker.style.display = 'block';
    marker.style.left = markerState.x + 'px';
    marker.style.top = markerState.y + 'px';
    marker.classList.toggle('contact', markerState.contact);
    marker.classList.toggle('eraser', markerState.eraser);
    if (markerState.contact) {
      const size = Math.max(8, Math.min(48, 8 + markerState.pressure * 36));
      marker.style.width = size + 'px';
      marker.style.height = size + 'px';
    } else {
      marker.style.width = '22px';
      marker.style.height = '22px';
    }
  }

  function setMarkerFromSample(s, contact) {
    markerVisible = true;
    markerState.x = s.localX;
    markerState.y = s.localY;
    markerState.contact = contact;
    markerState.eraser = Boolean(s.eraser);
    markerState.pressure = s.pressure || 0;
    updateMarkerVisual();
  }

  const input = I.createInputController(canvas, display, {
    onRawEvent: function (ev, count, list) {
      const now = performance.now();
      if (list && list.length > 1) {
        for (let i = 0; i < list.length; i++) {
          tracker.recordEvent(list[i], now, i === 0 ? list.length : 0);
        }
      } else {
        tracker.recordEvent(ev, now, count);
      }
      dirtyUI = true;
    },
    onStrokeStart: function (s) {
      if (brush) brush.begin(s);
      setMarkerFromSample(s, true);
    },
    onStrokeMove: function (s) {
      if (brush) brush.move(s);
      setMarkerFromSample(s, true);
    },
    onStrokeEnd: function (s) {
      if (brush) brush.end(s);
      setMarkerFromSample(s, false);
    },
    onCancel: function () {
      if (brush) brush.cancel();
      markerVisible = false;
      updateMarkerVisual();
    },
    onHover: function (s) {
      setMarkerFromSample(s, false);
    },
    onHoverEnd: function () {
      markerVisible = false;
      updateMarkerVisual();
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
    markerVisible = false;
    updateMarkerVisual();
    dirtyUI = true;
    renderUI(performance.now());
  }

  clearBtn.addEventListener('click', clearCanvasOnly);

  function renderUI(now) {
    const rateInfo = tracker.getSamplesPerSec(now);
    const latest = tracker.state.latest;
    const summary = tracker.getSummary();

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
    elRate.textContent = rateInfo.stale ? 'no new samples' : `${rateInfo.rate}/s`;

    elDiagSummary.textContent = `Status: ${summary.penStatus}`;
    elDiagCounts.textContent = `Hover: ${summary.hoverCount} · Contact: ${summary.contactCount} · Pressure levels: ${summary.distinctPressures}`;
    elDiagCaps.textContent = `Tilt: ${summary.tiltSeen ? 'yes' : 'no'} · Twist: ${summary.twistNonZeroSeen ? 'yes' : 'none'} · Barrel: ${summary.barrelSeen ? 'yes' : 'no'} · Eraser: ${summary.eraserSeen ? 'yes' : 'no'}`;

    const lines = [];
    const maxShow = Math.min(tracker.state.log.length, 30);
    for (let i = 0; i < maxShow; i++) {
      const e = tracker.state.log[i];
      lines.push(`${e.type.padEnd(11)} ${e.pointerType.padEnd(5)} (${e.clientX.toFixed(1)},${e.clientY.toFixed(1)}) p=${e.pressure.toFixed(3)} b=${e.buttons} t=${Math.round(e.tiltX)},${Math.round(e.tiltY)} tw=${Math.round(e.twist)}`);
    }
    elLog.textContent = lines.join('\n');
    dirtyUI = false;
  }

  // Frame loop: measures frame pacing (always from rAF, per Performance guide) + updates DOM readouts <= 1/frame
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
    requestAnimationFrame(frameLoop);
  }
  requestAnimationFrame(frameLoop);

  // Startup E3 helper: checks whether any ink pixel exists in paint or stroke layer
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
    const median = presentTimes[Math.floor(presentTimes.length / 2)];
    const p95 = presentTimes[Math.min(presentTimes.length - 1, Math.floor(presentTimes.length * 0.95))];
    const dropped = rafDeltas.filter(ms => ms > 22).length;
    const attrs = display.getContextAttributes();
    return {
      dpr: window.devicePixelRatio,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      medianMs: median,
      p95Ms: p95,
      droppedFrames: dropped,
      totalFrames: rafDeltas.length,
      desynchronized: Boolean(attrs.desynchronized),
      willReadFrequently: Boolean(attrs.willReadFrequently)
    };
  };

  // Perf recording controls for CDP fast-stroke & 10-second run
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
    marker,
    display,
    input,
    getLayers: function () { return layers; },
    getBrush: function () { return brush; },
    setBrushMode: function (m) { brushSelect.value = m; applyBrushMode(m); },
    setBrushSizePx: function (px) { customBrushSizePx = px; applyBrushMode(brushSelect.value); },
    clearCanvasOnly,
    clear: clearAll,
    renderNow: function () { renderUI(performance.now()); }
  };
  global.__penAppReady = true;
})(window);

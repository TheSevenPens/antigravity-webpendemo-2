(function (global) {
  'use strict';

  const U = global.PenKernel.pointerUtils;
  const S = global.PenKernel.surface;
  const L = global.PenKernel.layers;
  const D = global.PenKernel.display;

  const params = new URLSearchParams(window.location.search);
  const offsetParam = parseFloat(params.get('offset') || '0');
  const forceFallbackSizing = params.has('estimate');

  const area = document.getElementById('pen-area');
  const canvas = document.getElementById('draw-canvas');
  const marker = document.getElementById('pen-marker');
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
  let activePointerId = null;
  let dirtyUI = true;
  let markerVisible = false;
  let markerState = { x: 0, y: 0, contact: false, eraser: false, pressure: 0 };

  let layers = null;

  const display = D.createDisplay(canvas, {
    alpha: false,
    desynchronized: true,
    forceFallbackSizing,
    onResize: function (w, h) {
      if (!layers) {
        layers = new L.LayerStack(w, h, { background: { r: 1, g: 1, b: 1, a: 1 } });
      } else {
        layers.growTo(w, h);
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

  function handlePointerEvent(ev) {
    const rect = area.getBoundingClientRect();
    const now = performance.now();

    if (ev.pointerType === 'touch') {
      tracker.recordEvent(ev, now, 1);
      dirtyUI = true;
      return;
    }

    if (ev.type === 'pointerdown') {
      try {
        canvas.setPointerCapture(ev.pointerId);
      } catch (_) {
        // Script-made PointerEvents throw here; expected per Layer 0 & Layer 6.
      }
    }

    const list = ev.type === 'pointermove' ? U.getCoalescedOrSelf(ev) : [ev];
    let latestEntry = null;
    for (let i = 0; i < list.length; i++) {
      const sample = list[i];
      latestEntry = tracker.recordEvent(sample, now, i === 0 ? list.length : 0);
    }
    if (!latestEntry) return;

    if (ev.type === 'pointerleave' || ev.type === 'pointercancel') {
      if (activePointerId === null || activePointerId === ev.pointerId) {
        activePointerId = null;
        markerVisible = false;
      }
    } else {
      if (latestEntry.contact) {
        if (activePointerId === null) activePointerId = ev.pointerId;
      } else if (activePointerId === ev.pointerId) {
        activePointerId = null;
      }
      if (activePointerId === null || activePointerId === ev.pointerId) {
        markerVisible = true;
        markerState.x = latestEntry.clientX - rect.left;
        markerState.y = latestEntry.clientY - rect.top;
        markerState.contact = latestEntry.contact;
        markerState.eraser = latestEntry.eraser;
        markerState.pressure = latestEntry.pressure;
      }
    }

    updateMarkerVisual();
    dirtyUI = true;
  }

  function onLostCapture(ev) {
    if (activePointerId === ev.pointerId) {
      activePointerId = null;
      markerVisible = false;
      updateMarkerVisual();
      dirtyUI = true;
    }
  }

  canvas.addEventListener('pointerdown', handlePointerEvent);
  canvas.addEventListener('pointermove', handlePointerEvent);
  canvas.addEventListener('pointerup', handlePointerEvent);
  canvas.addEventListener('pointercancel', handlePointerEvent);
  canvas.addEventListener('pointerleave', handlePointerEvent);
  canvas.addEventListener('lostpointercapture', onLostCapture);
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  function clearAll() {
    tracker.reset();
    activePointerId = null;
    markerVisible = false;
    updateMarkerVisual();
    if (layers) {
      layers.clearAll();
      display.presentFull(layers);
    }
    dirtyUI = true;
    renderUI(performance.now());
  }

  clearBtn.addEventListener('click', clearAll);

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

  let lastRateTick = 0;
  function frameLoop(now) {
    if (dirtyUI || (now - lastRateTick >= 250)) {
      renderUI(now);
      lastRateTick = now;
    }
    requestAnimationFrame(frameLoop);
  }
  requestAnimationFrame(frameLoop);

  // D4 helper: fills entire paint surface with exact 1-device-pixel checkerboard and presents it
  global.__prepareD4Checkerboard = function () {
    if (!layers) return null;
    const pData = layers.paint.data;
    const w = layers.width;
    const h = layers.height;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const off = (row + x) * 4;
        if (((x + y) & 1) === 0) {
          pData[off] = 0; pData[off + 1] = 0; pData[off + 2] = 0; pData[off + 3] = 1;
        } else {
          pData[off] = 1; pData[off + 1] = 1; pData[off + 2] = 1; pData[off + 3] = 1;
        }
      }
    }
    display.presentFull(layers);
    // Hide selftest overlay so it doesn't cover the checkerboard
    const ov = document.getElementById('selftest-overlay');
    if (ov) ov.style.display = 'none';
    const r = canvas.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height, canvasWidth: canvas.width, canvasHeight: canvas.height };
  };

  // PF3 helper: times presenting a 64x64 changed region ONCE PER ANIMATION FRAME
  // so Chrome actually commits & uploads the canvas to the GPU each frame.
  global.__measurePF3 = async function (frames) {
    const n = frames || 35;
    if (!layers) return null;
    const black = S.premulColor(0, 0, 0, 1);
    const white = S.premulColor(1, 1, 1, 1);
    const presentTimes = [];
    const rafDeltas = [];
    let lastRaf = 0;

    // Warm up 5 frames
    for (let i = 0; i < 5; i++) {
      await new Promise(r => requestAnimationFrame(r));
      layers.paint.stampRoundDab(100, 100, 20, i % 2 === 0 ? black : white, 'copy');
      display.presentRect(layers, { x: 68, y: 68, w: 64, h: 64 });
    }

    for (let i = 0; i < n; i++) {
      const now = await new Promise(r => requestAnimationFrame(r));
      if (lastRaf > 0) rafDeltas.push(now - lastRaf);
      lastRaf = now;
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

  global.__stage1App = {
    tracker,
    area,
    canvas,
    marker,
    display,
    getLayers: function () { return layers; },
    clear: clearAll,
    renderNow: function () { renderUI(performance.now()); }
  };
  global.__penAppReady = true;
})(window);

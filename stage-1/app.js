(function (global) {
  'use strict';

  const U = global.PenKernel.pointerUtils;

  const area = document.getElementById('pen-area');
  const marker = document.getElementById('pen-marker');
  const clearBtn = document.getElementById('clear-btn');
  const statusLine = document.getElementById('status-line');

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

  const twistBug = U.detectWindowsChromiumTwistBug(navigator.userAgent, navigator.userAgentData);
  if (twistBug.affected) {
    elTwistWarn.style.display = 'block';
    elTwistWarn.textContent = `Windows Chromium ${twistBug.majorVersion} (<157): twist wraps 0–179 twice per full turn.`;
  }

  function updateEnvReadout() {
    const hasCoalesced = typeof PointerEvent !== 'undefined' &&
      typeof PointerEvent.prototype.getCoalescedEvents === 'function';
    elDiagEnv.textContent = `dpr=${window.devicePixelRatio} · secure=${window.isSecureContext} · coalesced=${hasCoalesced ? 'yes' : 'no'}`;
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
        area.setPointerCapture(ev.pointerId);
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

  area.addEventListener('pointerdown', handlePointerEvent);
  area.addEventListener('pointermove', handlePointerEvent);
  area.addEventListener('pointerup', handlePointerEvent);
  area.addEventListener('pointercancel', handlePointerEvent);
  area.addEventListener('pointerleave', handlePointerEvent);
  area.addEventListener('lostpointercapture', onLostCapture);
  area.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  clearBtn.addEventListener('click', function () {
    tracker.reset();
    activePointerId = null;
    markerVisible = false;
    updateMarkerVisual();
    dirtyUI = true;
    renderUI(performance.now());
  });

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
    const maxShow = Math.min(tracker.state.log.length, 40);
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

  global.__stage1App = {
    tracker,
    area,
    marker,
    clear: function () { clearBtn.click(); },
    renderNow: function () { renderUI(performance.now()); }
  };
  global.__penAppReady = true;
})(window);

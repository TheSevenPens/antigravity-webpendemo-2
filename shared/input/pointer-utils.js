(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});

  function isInContact(ev) {
    if (!ev) return false;
    const buttons = ev.buttons || 0;
    if (ev.pointerType === 'pen') {
      return (buttons & 1) !== 0 || (buttons & 32) !== 0 || (ev.pressure || 0) > 0;
    }
    if (ev.pointerType === 'mouse' || ev.pointerType === 'touch') {
      return (buttons & 1) !== 0;
    }
    return false;
  }

  function isEraser(ev) {
    if (!ev || ev.pointerType !== 'pen') return false;
    return ((ev.buttons || 0) & 32) !== 0;
  }

  function decodeButtons(buttons, pointerType) {
    const b = buttons || 0;
    if (b === 0) return '0 (none)';
    const isPen = pointerType === 'pen';
    const names = [];
    if (b & 1) names.push(isPen ? 'tip' : 'left');
    if (b & 2) names.push(isPen ? 'barrel' : 'right');
    if (b & 4) names.push('middle');
    if (b & 8) names.push('back');
    if (b & 16) names.push('forward');
    if (b & 32) names.push('eraser');
    return `${b} (${names.join(', ')})`;
  }

  function getCoalescedOrSelf(ev) {
    if (ev && typeof ev.getCoalescedEvents === 'function') {
      const list = ev.getCoalescedEvents();
      if (list && list.length > 0) return list;
    }
    return [ev];
  }

  function tiltToSpherical(tiltXDeg, tiltYDeg) {
    const tx = (tiltXDeg || 0) * (Math.PI / 180);
    const ty = (tiltYDeg || 0) * (Math.PI / 180);
    if (tx === 0 && ty === 0) {
      return { azimuth: 0, altitude: Math.PI / 2 };
    }
    const sinTx = Math.sin(tx);
    const cosTx = Math.cos(tx);
    const sinTy = Math.sin(ty);
    const cosTy = Math.cos(ty);
    // Standard Pointer Events tiltX/tiltY -> spherical conversion
    const x = sinTx * cosTy;
    const y = sinTy * cosTx;
    const z = cosTx * cosTy;
    let azimuth = Math.atan2(y, x);
    if (azimuth < 0) azimuth += Math.PI * 2;
    const r = Math.hypot(x, y);
    const altitude = Math.atan2(z, r);
    return { azimuth, altitude };
  }

  function extractAngles(ev) {
    const tiltX = Number.isFinite(ev.tiltX) ? ev.tiltX : 0;
    const tiltY = Number.isFinite(ev.tiltY) ? ev.tiltY : 0;
    let azimuth = typeof ev.azimuthAngle === 'number' && Number.isFinite(ev.azimuthAngle)
      ? ev.azimuthAngle : NaN;
    let altitude = typeof ev.altitudeAngle === 'number' && Number.isFinite(ev.altitudeAngle)
      ? ev.altitudeAngle : NaN;
    if (!Number.isFinite(azimuth) || !Number.isFinite(altitude)) {
      const sph = tiltToSpherical(tiltX, tiltY);
      if (!Number.isFinite(azimuth)) azimuth = sph.azimuth;
      if (!Number.isFinite(altitude)) altitude = sph.altitude;
    }
    return { tiltX, tiltY, azimuth, altitude };
  }

  function detectWindowsChromiumTwistBug(userAgent, userAgentData) {
    const ua = userAgent || '';
    const isWindows = /Windows/i.test(ua) ||
      (userAgentData && /Windows/i.test(userAgentData.platform || ''));
    if (!isWindows) return { affected: false, majorVersion: null, isWindows: false };

    let major = null;
    if (userAgentData && Array.isArray(userAgentData.brands)) {
      for (const b of userAgentData.brands) {
        if (/Chrom(e|ium)|Edge/i.test(b.brand || '')) {
          const v = parseInt(b.version, 10);
          if (Number.isFinite(v)) { major = v; break; }
        }
      }
    }
    if (major === null) {
      const m = ua.match(/(?:Chrome|Chromium|Edg)\/(\d+)/);
      if (m) major = parseInt(m[1], 10);
    }
    return {
      affected: major !== null && major < 157,
      majorVersion: major,
      isWindows: true
    };
  }

  function createReadoutTracker(maxLog) {
    const limit = maxLog || 300;
    const state = {
      latest: null,
      sampleTimes: [],
      lastEventTimeMs: 0,
      log: [],
      seenPen: false,
      seenMouse: false,
      seenTouch: false,
      hoverCount: 0,
      contactCount: 0,
      pressureValues: new Set(),
      minPressure: Infinity,
      maxPressure: -Infinity,
      tiltSeen: false,
      twistNonZeroSeen: false,
      barrelSeen: false,
      eraserSeen: false,
      maxCoalesced: 0,
      totalEvents: 0
    };

    function recordEvent(ev, nowMs, sampleCount) {
      const t = typeof nowMs === 'number' ? nowMs : (typeof ev.timeStamp === 'number' ? ev.timeStamp : 0);
      const count = sampleCount || 1;
      state.totalEvents += 1;
      state.lastEventTimeMs = t;
      for (let i = 0; i < count; i++) {
        state.sampleTimes.push(t);
      }
      pruneWindow(t);

      const pt = ev.pointerType || 'unknown';
      const contact = isInContact(ev);
      const eraser = isEraser(ev);
      const pressure = Number.isFinite(ev.pressure) ? ev.pressure : 0;
      const buttons = ev.buttons || 0;
      const twist = Number.isFinite(ev.twist) ? ev.twist : 0;
      const angles = extractAngles(ev);

      if (pt === 'pen') {
        state.seenPen = true;
        if (contact) state.contactCount += 1;
        else state.hoverCount += 1;
        if (pressure > 0) {
          state.pressureValues.add(Math.round(pressure * 100000));
          if (pressure < state.minPressure) state.minPressure = pressure;
          if (pressure > state.maxPressure) state.maxPressure = pressure;
        }
        if (angles.tiltX !== 0 || angles.tiltY !== 0) state.tiltSeen = true;
        if (twist !== 0) state.twistNonZeroSeen = true;
        if ((buttons & 2) !== 0) state.barrelSeen = true;
        if (eraser) state.eraserSeen = true;
      } else if (pt === 'mouse') {
        state.seenMouse = true;
      } else if (pt === 'touch') {
        state.seenTouch = true;
      }

      if (count > state.maxCoalesced) state.maxCoalesced = count;

      const entry = {
        type: ev.type || '',
        pointerType: pt,
        pointerId: ev.pointerId,
        clientX: Number.isFinite(ev.clientX) ? ev.clientX : 0,
        clientY: Number.isFinite(ev.clientY) ? ev.clientY : 0,
        pressure,
        tiltX: angles.tiltX,
        tiltY: angles.tiltY,
        azimuth: angles.azimuth,
        altitude: angles.altitude,
        twist,
        buttons,
        contact,
        eraser,
        coalescedCount: count,
        timeStamp: t
      };
      state.latest = entry;
      state.log.unshift(entry);
      if (state.log.length > limit) state.log.length = limit;
      return entry;
    }

    function pruneWindow(nowMs) {
      const cutoff = nowMs - 1000;
      while (state.sampleTimes.length > 0 && state.sampleTimes[0] < cutoff) {
        state.sampleTimes.shift();
      }
    }

    function getSamplesPerSec(nowMs) {
      pruneWindow(nowMs);
      if (state.totalEvents === 0) return { rate: 0, stale: true, neverSeen: true };
      const idle = (nowMs - state.lastEventTimeMs) > 500 || state.sampleTimes.length === 0;
      return { rate: state.sampleTimes.length, stale: idle, neverSeen: false };
    }

    function getSummary() {
      const pressureVaries = state.pressureValues.size >= 2;
      let penStatus = 'No input yet';
      if (state.seenPen) {
        penStatus = pressureVaries ? 'Pen detected (pressure varies)' : 'Pen detected';
      } else if (state.seenMouse) {
        penStatus = 'No pen events (mouse only: no pressure)';
      } else if (state.seenTouch) {
        penStatus = 'No pen events (touch ignored)';
      }
      return {
        penStatus,
        seenPen: state.seenPen,
        seenMouse: state.seenMouse,
        seenTouch: state.seenTouch,
        pressureVaries,
        distinctPressures: state.pressureValues.size,
        hoverCount: state.hoverCount,
        contactCount: state.contactCount,
        tiltSeen: state.tiltSeen,
        twistNonZeroSeen: state.twistNonZeroSeen,
        barrelSeen: state.barrelSeen,
        eraserSeen: state.eraserSeen,
        maxCoalesced: state.maxCoalesced,
        totalEvents: state.totalEvents
      };
    }

    function reset() {
      state.latest = null;
      state.sampleTimes.length = 0;
      state.lastEventTimeMs = 0;
      state.log.length = 0;
      state.seenPen = false;
      state.seenMouse = false;
      state.seenTouch = false;
      state.hoverCount = 0;
      state.contactCount = 0;
      state.pressureValues.clear();
      state.minPressure = Infinity;
      state.maxPressure = -Infinity;
      state.tiltSeen = false;
      state.twistNonZeroSeen = false;
      state.barrelSeen = false;
      state.eraserSeen = false;
      state.maxCoalesced = 0;
      state.totalEvents = 0;
    }

    return { state, recordEvent, getSamplesPerSec, getSummary, reset };
  }

  const api = {
    isInContact,
    isEraser,
    decodeButtons,
    getCoalescedOrSelf,
    tiltToSpherical,
    extractAngles,
    detectWindowsChromiumTwistBug,
    createReadoutTracker
  };

  ns.pointerUtils = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const U = ns.pointerUtils;

  function createInputController(element, display, callbacks, options) {
    const opts = Object.assign({
      accept: { pen: true, mouse: true, touch: false },
      mousePressure: 0.5,
      immediateMicrotask: true
    }, options || {});

    element.style.touchAction = 'none';

    let ownerPointerId = null;     // only set while actively drawing (NEVER locked on hover — I12)
    let inStroke = false;
    let strokeAbandoned = false;   // set by clear() mid-stroke so remaining moves/release draw nothing (I10)
    let strokeStartTimeMs = 0;
    let queue = [];
    let flushScheduled = false;
    let lastStrokeSamples = [];
    let currentStrokeSamples = [];

    const perf = {
      recording: false,
      frames: [],
      flushes: []
    };

    function isAccepted(ev) {
      const t = ev.pointerType;
      if (t === 'pen') return opts.accept.pen !== false;
      if (t === 'mouse') return opts.accept.mouse !== false;
      if (t === 'touch') return opts.accept.touch === true;
      return false;
    }

    function toSample(ev, phase) {
      const doc = display.clientToDoc(ev.clientX, ev.clientY);
      const angles = U.extractAngles(ev);
      const isMouse = ev.pointerType === 'mouse';
      const contact = U.isInContact(ev);
      let pressure = Number.isFinite(ev.pressure) ? ev.pressure : 0;
      if (isMouse) pressure = contact ? opts.mousePressure : 0;
      const nowMs = typeof ev.timeStamp === 'number' && ev.timeStamp > 0 ? ev.timeStamp : performance.now();
      if (phase === 'd') strokeStartTimeMs = nowMs;
      return {
        x: doc.x,
        y: doc.y,
        localX: doc.localX,
        localY: doc.localY,
        clientX: ev.clientX,
        clientY: ev.clientY,
        pressure,
        timeUs: Math.max(0, (nowMs - strokeStartTimeMs) * 1000),
        timeStamp: nowMs,
        tiltX: angles.tiltX,
        tiltY: angles.tiltY,
        azimuth: angles.azimuth,
        altitude: angles.altitude,
        twist: Number.isFinite(ev.twist) ? ev.twist : 0,
        buttons: ev.buttons || 0,
        eraser: U.isEraser(ev),
        phase,
        pointerType: ev.pointerType || 'pen',
        pointerId: ev.pointerId
      };
    }

    function scheduleFlush() {
      if (flushScheduled) return;
      flushScheduled = true;
      if (opts.immediateMicrotask) {
        queueMicrotask(flushQueue);
      } else {
        requestAnimationFrame(flushQueue);
      }
    }

    function flushQueue() {
      flushScheduled = false;
      if (queue.length === 0) return;
      const batch = queue;
      queue = [];

      const tStart = performance.now();
      const oldestTs = batch[0].timeStamp || tStart;
      let hasPenUp = false;

      for (let i = 0; i < batch.length; i++) {
        const s = batch[i];
        if (s.phase === 'cancel') {
          currentStrokeSamples = [];
          if (callbacks.onCancel) callbacks.onCancel();
          continue;
        }
        if (s.phase === 'd') {
          currentStrokeSamples = [s];
          if (callbacks.onStrokeStart) callbacks.onStrokeStart(s);
        } else if (s.phase === 'm') {
          currentStrokeSamples.push(s);
          if (callbacks.onStrokeMove) callbacks.onStrokeMove(s);
        } else if (s.phase === 'u') {
          hasPenUp = true;
          currentStrokeSamples.push(s);
          lastStrokeSamples = currentStrokeSamples.slice();
          currentStrokeSamples = [];
          if (callbacks.onStrokeEnd) callbacks.onStrokeEnd(s);
        } else if (s.phase === 'h') {
          if (callbacks.onHover) callbacks.onHover(s);
        }
      }

      if (callbacks.onBatchDone) callbacks.onBatchDone(batch);

      const tEnd = performance.now();
      if (perf.recording) {
        perf.flushes.push({
          waitMs: Math.max(0, tStart - oldestTs),
          workMs: tEnd - tStart,
          penToDrawnMs: Math.max(0, tEnd - oldestTs),
          penUp: hasPenUp,
          count: batch.length
        });
      }
    }

    function processSingleSample(ev, isUpEvent) {
      const contact = !isUpEvent && U.isInContact(ev);

      // If another pointer owns an active stroke, ignore this event completely (I5)
      if (ownerPointerId !== null && ev.pointerId !== ownerPointerId) {
        return;
      }

      if (strokeAbandoned) {
        if (!contact || isUpEvent) {
          strokeAbandoned = false;
          ownerPointerId = null;
          inStroke = false;
        }
        return;
      }

      if (contact) {
        if (!inStroke) {
          inStroke = true;
          ownerPointerId = ev.pointerId;
          queue.push(toSample(ev, 'd'));
        } else {
          queue.push(toSample(ev, 'm'));
        }
      } else {
        if (inStroke) {
          inStroke = false;
          ownerPointerId = null;
          // Preserve release sample's pressure so brush.end() draws it iff pressure > 0 (I9)
          const upSample = toSample(ev, 'u');
          if (ev.pointerType === 'mouse') upSample.pressure = 0;
          queue.push(upSample);
        } else {
          queue.push(toSample(ev, 'h'));
        }
      }
    }

    function onPointerDown(ev) {
      if (callbacks.onRawEvent) callbacks.onRawEvent(ev, 1);
      if (!isAccepted(ev)) return;
      if (ownerPointerId !== null && ev.pointerId !== ownerPointerId) return;

      try {
        element.setPointerCapture(ev.pointerId);
      } catch (_) {
        // Script-made PointerEvents throw here (Layer 0 & Layer 6)
      }

      processSingleSample(ev, false);
      scheduleFlush();
    }

    function onPointerMove(ev) {
      const list = U.getCoalescedOrSelf(ev);
      if (callbacks.onRawEvent) callbacks.onRawEvent(ev, list.length, list);
      if (!isAccepted(ev)) return;
      if (ownerPointerId !== null && ev.pointerId !== ownerPointerId) return;

      for (let i = 0; i < list.length; i++) {
        processSingleSample(list[i], false);
      }
      scheduleFlush();
    }

    function onPointerUp(ev) {
      if (callbacks.onRawEvent) callbacks.onRawEvent(ev, 1);
      if (!isAccepted(ev)) return;
      if (ownerPointerId !== null && ev.pointerId !== ownerPointerId) return;

      processSingleSample(ev, true);
      scheduleFlush();
    }

    function cancelActive(ev) {
      if (callbacks.onRawEvent) callbacks.onRawEvent(ev, 1);
      if (!isAccepted(ev)) return;
      if (ownerPointerId !== null && ev.pointerId !== ownerPointerId) return;

      if (inStroke || strokeAbandoned) {
        inStroke = false;
        strokeAbandoned = false;
        ownerPointerId = null;
        queue = [];
        queue.push({ phase: 'cancel', timeStamp: ev.timeStamp || performance.now() });
        scheduleFlush();
      }
    }

    function onPointerCancel(ev) {
      cancelActive(ev);
    }

    function onLostPointerCapture(ev) {
      // After a normal pointerup, inStroke is already false -> do nothing (I7)
      if (inStroke && ev.pointerId === ownerPointerId) {
        cancelActive(ev);
      }
    }

    function onPointerLeave(ev) {
      if (callbacks.onRawEvent) callbacks.onRawEvent(ev, 1);
      if (!isAccepted(ev)) return;
      // During an active stroke, pointer capture keeps moves coming; do not end stroke
      if (!inStroke) {
        if (callbacks.onHoverEnd) callbacks.onHoverEnd(ev);
      }
    }

    function onContextMenu(ev) {
      ev.preventDefault();
    }

    // Clear mid-stroke: abandon open stroke without touching input's knowledge of active pointer (I10)
    function clearStroke() {
      queue = [];
      currentStrokeSamples = [];
      if (inStroke) {
        strokeAbandoned = true;
        inStroke = false;
      }
    }

    element.addEventListener('pointerdown', onPointerDown);
    element.addEventListener('pointermove', onPointerMove);
    element.addEventListener('pointerup', onPointerUp);
    element.addEventListener('pointercancel', onPointerCancel);
    element.addEventListener('lostpointercapture', onLostPointerCapture);
    element.addEventListener('pointerleave', onPointerLeave);
    element.addEventListener('contextmenu', onContextMenu);

    return {
      flushNow: flushQueue,
      clearStroke,
      perf,
      getLastStrokeSamples: function () { return lastStrokeSamples.slice(); },
      getState: function () { return { ownerPointerId, inStroke, strokeAbandoned }; },
      destroy: function () {
        element.removeEventListener('pointerdown', onPointerDown);
        element.removeEventListener('pointermove', onPointerMove);
        element.removeEventListener('pointerup', onPointerUp);
        element.removeEventListener('pointercancel', onPointerCancel);
        element.removeEventListener('lostpointercapture', onLostPointerCapture);
        element.removeEventListener('pointerleave', onPointerLeave);
        element.removeEventListener('contextmenu', onContextMenu);
      }
    };
  }

  const api = { createInputController };
  ns.input = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

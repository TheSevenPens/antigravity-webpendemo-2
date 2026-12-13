(function (global) {
  'use strict';

  function shouldRun() {
    return new URLSearchParams(window.location.search).has('selftest');
  }

  function runChecks() {
    const app = global.__stage1App;
    const area = app.area;
    const marker = app.marker;
    const rect = area.getBoundingClientRect();
    const cx = rect.left + 80.375;
    const cy = rect.top + 60.625;
    const results = [];

    function check(id, name, pass, detail) {
      results.push({ id, name, pass: Boolean(pass), detail });
    }

    function send(type, init) {
      const ev = new PointerEvent(type, Object.assign({
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        isPrimary: true
      }, init));
      area.dispatchEvent(ev);
    }

    // Z5: Mouse-only input is reported as "no pen events"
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

    // Z1 & Z2: Pen events reach readout and log; varying pressure, hover and contact counted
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
      `seenPen=${summary.seenPen}, distinctPressures=${summary.distinctPressures}, hover=${summary.hoverCount}, contact=${summary.contactCount}`);

    // Z3: Tilt, twist and barrel button reported
    check('Z3', 'Tilt, twist and barrel button are reported',
      summary.tiltSeen && summary.twistNonZeroSeen && summary.barrelSeen &&
      document.getElementById('ro-twist').textContent.includes('seen'),
      `tilt=${summary.tiltSeen}, twist=${summary.twistNonZeroSeen}, barrel=${summary.barrelSeen}, twistText="${document.getElementById('ro-twist').textContent}"`);

    // Z4: Fractional positions are labelled as display scaling
    const xyNote = document.getElementById('ro-xy-note').textContent;
    const xyVal = document.getElementById('ro-xy').textContent;
    check('Z4', 'Fractional positions are labelled as display scaling',
      /display scaling/i.test(xyNote) && /\d+\.\d/.test(xyVal),
      `xy="${xyVal}", note="${xyNote}"`);

    // Z6: Pen marker: ring on hover, dot on touch, red for eraser, gone on leave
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
      `hover=${hoverDisplay}/contact=${hoverContactClass}, touch=${touchDisplay}/contact=${touchContactClass}, eraser=${eraserDisplay}/eraser=${eraserClass}, leave=${leaveDisplay}`);

    // Reset clean after tests
    app.clear();

    const passed = results.filter(r => r.pass).length;
    const report = { done: true, stage: 'stage-1-step-1', passed, total: results.length, results };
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
      requestAnimationFrame(runChecks);
    });
  }
})(window);

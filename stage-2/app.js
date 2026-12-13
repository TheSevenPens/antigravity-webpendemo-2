(function (global) {
  'use strict';

  const U = global.PenKernel.pointerUtils;
  const D = global.PenKernel.display;
  const V = global.PenKernel.view;
  const Doc = global.PenKernel.document;

  const params = new URLSearchParams(window.location.search);
  const docParam = params.get('doc') || '4000x3000';
  const docMatch = /^(\d+)x(\d+)$/.exec(docParam);
  const INIT_DOC_W = docMatch ? parseInt(docMatch[1], 10) : 4000;
  const INIT_DOC_H = docMatch ? parseInt(docMatch[2], 10) : 3000;

  const shell = document.getElementById('app-shell');
  const viewCanvas = document.getElementById('view-canvas');
  const overlayCanvas = document.getElementById('overlay-canvas');
  const overlayCtx = overlayCanvas.getContext('2d');
  const mirrorBadge = document.getElementById('mirror-badge');
  const statusBar = document.getElementById('status-bar');

  const fitBtn = document.getElementById('fit-btn');
  const actualBtn = document.getElementById('actual-btn');
  const zoomOutBtn = document.getElementById('zoom-out-btn');
  const zoomInBtn = document.getElementById('zoom-in-btn');
  const zoomSelect = document.getElementById('zoom-select');
  const rotCcwBtn = document.getElementById('rot-ccw-btn');
  const rotCwBtn = document.getElementById('rot-cw-btn');
  const angleInput = document.getElementById('angle-input');
  const flipHBtn = document.getElementById('flip-h-btn');
  const flipVBtn = document.getElementById('flip-v-btn');
  const brushButtons = document.querySelectorAll('[data-brush]');

  // Off-screen document canvas (never willReadFrequently — Part 2, 1-view.md)
  const docCanvas = document.createElement('canvas');
  docCanvas.width = INIT_DOC_W;
  docCanvas.height = INIT_DOC_H;
  const docCtx = docCanvas.getContext('2d', { alpha: false });
  const scratch256 = docCtx.createImageData(Doc.CHUNK_SIZE, Doc.CHUNK_SIZE);

  let doc = new Doc.PainterDocument(INIT_DOC_W, INIT_DOC_H, { initialLayers: 3 });
  const view = new V.ViewTransform();

  let currentBrush = 'round';
  let brushSize = 16;
  let lastViewW = 0;
  let lastViewH = 0;
  let initializedView = false;

  // Input state
  let spaceDown = false;
  let activePointerId = null;
  let activeMode = null; // 'paint' | 'pan'
  let lastPanViewX = 0;
  let lastPanViewY = 0;
  let lastStrokeDocPt = null;
  let strokeCarry = 0;
  let strokeLastStep = 2;
  let lastOverlayBounds = null;

  const display = D.createDisplay(viewCanvas, {
    alpha: false,
    desynchronized: true,
    onResize: function (w, h) {
      if (overlayCanvas.width !== w || overlayCanvas.height !== h) {
        overlayCanvas.width = w;
        overlayCanvas.height = h;
        lastOverlayBounds = null;
      }
      if (!initializedView) {
        initializedView = true;
        doc.syncToCanvas(docCtx, scratch256, { x: 0, y: 0, w: doc.width, h: doc.height }, true);
        doc.consumeDirty();
        view.fitDocument(doc.width, doc.height, w, h);
      } else if (lastViewW > 0 && lastViewH > 0 && (w !== lastViewW || h !== lastViewH)) {
        // Keep the document point at the view centre in place (V13)
        view.preserveCenterOnResize(lastViewW, lastViewH, w, h);
      }
      lastViewW = w;
      lastViewH = h;
      renderViewFull();
      updateViewControls();
    }
  });

  function renderViewFull() {
    const ctx = display.ctx;
    const vw = viewCanvas.width;
    const vh = viewCanvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#181c22';
    ctx.fillRect(0, 0, vw, vh);

    const m = view.getMatrix();
    ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    const smooth = view.shouldSmooth();
    ctx.imageSmoothingEnabled = smooth;
    if (smooth) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(docCanvas, 0, 0);
    ctx.restore();
  }

  function renderViewDirtyDocRect(docRect) {
    if (!docRect) return;
    const bounds = view.docRectToViewBounds(docRect, viewCanvas.width, viewCanvas.height);
    if (!bounds) return;
    const ctx = display.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(bounds.x, bounds.y, bounds.w, bounds.h);
    ctx.clip();
    ctx.fillStyle = '#181c22';
    ctx.fillRect(bounds.x, bounds.y, bounds.w, bounds.h);

    const m = view.getMatrix();
    ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    const smooth = view.shouldSmooth();
    ctx.imageSmoothingEnabled = smooth;
    if (smooth) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(docCanvas, 0, 0);
    ctx.restore();
  }

  function flushDirtyDocument() {
    const dirty = doc.consumeDirty();
    if (!dirty) return;
    doc.syncToCanvas(docCtx, scratch256, dirty, true);
    renderViewDirtyDocRect(dirty);
  }

  function updateViewControls() {
    const pctText = view.formatZoomPercent();
    let matched = false;
    for (let i = 0; i < zoomSelect.options.length; i++) {
      const optVal = parseFloat(zoomSelect.options[i].value);
      if (Math.abs(optVal - view.zoom) < 0.004) {
        zoomSelect.selectedIndex = i;
        matched = true;
        break;
      }
    }
    if (!matched) {
      let custom = zoomSelect.querySelector('option[data-custom="1"]');
      if (!custom) {
        custom = document.createElement('option');
        custom.setAttribute('data-custom', '1');
        zoomSelect.appendChild(custom);
      }
      custom.value = String(view.zoom);
      custom.textContent = pctText;
      zoomSelect.value = custom.value;
    }

    if (document.activeElement !== angleInput) {
      const rounded = Math.abs(view.angleDeg - Math.round(view.angleDeg)) < 1e-4
        ? Math.round(view.angleDeg) : Number(view.angleDeg.toFixed(1));
      angleInput.value = rounded + '°';
    }

    flipHBtn.classList.toggle('active', view.flipH);
    flipVBtn.classList.toggle('active', view.flipV);

    if (view.flipH && view.flipV) {
      mirrorBadge.textContent = 'View mirrored: left to right & top to bottom';
      mirrorBadge.style.display = 'block';
    } else if (view.flipH) {
      mirrorBadge.textContent = 'View mirrored: left to right';
      mirrorBadge.style.display = 'block';
    } else if (view.flipV) {
      mirrorBadge.textContent = 'View mirrored: top to bottom';
      mirrorBadge.style.display = 'block';
    } else {
      mirrorBadge.style.display = 'none';
    }

    const parts = [pctText, angleInput.value];
    if (view.flipH) parts.push('flipped H');
    if (view.flipV) parts.push('flipped V');
    const active = doc.getActiveLayer();
    parts.push('Layer "' + (active ? active.name : 'none') + '"');
    parts.push('document ' + doc.width + ' × ' + doc.height);
    statusBar.textContent = parts.join(' · ');
  }

  function clearOverlay() {
    if (lastOverlayBounds) {
      overlayCtx.clearRect(lastOverlayBounds.x, lastOverlayBounds.y, lastOverlayBounds.w, lastOverlayBounds.h);
      lastOverlayBounds = null;
    }
  }

  function drawOverlayAtView(vx, vy) {
    clearOverlay();
    const r = Math.max(2, (brushSize * 0.5) * view.zoom);
    const lw = Math.max(1, window.devicePixelRatio || 1);
    overlayCtx.save();
    overlayCtx.beginPath();
    overlayCtx.arc(vx, vy, r, 0, Math.PI * 2);
    overlayCtx.lineWidth = lw;
    overlayCtx.strokeStyle = 'rgba(255,255,255,0.85)';
    overlayCtx.stroke();
    overlayCtx.beginPath();
    overlayCtx.arc(vx, vy, Math.max(1, r - lw), 0, Math.PI * 2);
    overlayCtx.strokeStyle = 'rgba(20,24,30,0.85)';
    overlayCtx.stroke();
    overlayCtx.restore();
    const pad = Math.ceil(r + lw + 4);
    const bx = Math.max(0, Math.floor(vx - pad));
    const by = Math.max(0, Math.floor(vy - pad));
    lastOverlayBounds = {
      x: bx, y: by,
      w: Math.min(overlayCanvas.width - bx, pad * 2 + 2),
      h: Math.min(overlayCanvas.height - by, pad * 2 + 2)
    };
  }

  function stampSampleInDoc(docX, docY, pressure, docAzimuth, altitude) {
    const p = Math.max(0, Math.min(1, pressure));
    if (currentBrush === 'pencil') {
      const base = brushSize * (0.15 + 0.85 * p);
      const tiltFrac = Math.max(0, Math.min(1, 1 - altitude / (Math.PI * 0.5)));
      const ry = Math.max(1, base * 0.35);
      const rx = ry * (1 + tiltFrac * 2.0);
      doc.stampMaskEllipse(docX, docY, rx, ry, docAzimuth, 1.0, 0.35);
      return Math.max(0.5, 0.15 * (ry * 2));
    }
    const diam = brushSize * (0.1 + 0.9 * p);
    doc.stampMaskRound(docX, docY, diam * 0.5, 1.0, 1.0);
    return Math.max(0.5, 0.15 * diam);
  }

  function handlePaintSample(ev, isDown, isUp) {
    const vPt = display.clientToDoc(ev.clientX, ev.clientY); // view device pixels
    const dPt = view.viewToDoc(vPt.x, vPt.y);                // document pixels
    const angles = U.extractAngles(ev);
    const docAz = view.viewAzimuthToDoc(angles.azimuth);
    const p = ev.pointerType === 'mouse' ? (isUp ? 0 : 0.5) : (Number.isFinite(ev.pressure) ? ev.pressure : 0);

    if (isDown) {
      doc.beginStroke({ color: { r: 0.08, g: 0.1, b: 0.14 }, opacity: 1.0, erase: false, blend: 'max' });
      strokeCarry = 0;
      strokeLastStep = stampSampleInDoc(dPt.x, dPt.y, p, docAz, angles.altitude);
      lastStrokeDocPt = { x: dPt.x, y: dPt.y, p, docAz, alt: angles.altitude };
    } else if (isUp) {
      if (p > 0 && lastStrokeDocPt) {
        walkStrokeSegment(lastStrokeDocPt, { x: dPt.x, y: dPt.y, p, docAz, alt: angles.altitude });
      }
      doc.commitStroke();
      lastStrokeDocPt = null;
    } else if (lastStrokeDocPt) {
      const next = { x: dPt.x, y: dPt.y, p, docAz, alt: angles.altitude };
      walkStrokeSegment(lastStrokeDocPt, next);
      lastStrokeDocPt = next;
    }
    drawOverlayAtView(vPt.x, vPt.y);
  }

  function walkStrokeSegment(a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len <= 1e-12) return;
    let walked = 0;
    while (true) {
      const need = strokeLastStep - strokeCarry;
      if (walked + need <= len + 1e-12) {
        walked += need;
        strokeCarry = 0;
        const t = Math.min(1, walked / len);
        const px = a.x + dx * t;
        const py = a.y + dy * t;
        const pp = a.p + (b.p - a.p) * t;
        const alt = a.alt + (b.alt - a.alt) * t;
        let diff = b.docAz - a.docAz;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const az = a.docAz + diff * t;
        strokeLastStep = stampSampleInDoc(px, py, pp, az, alt);
      } else {
        strokeCarry += (len - walked);
        break;
      }
    }
  }

  function onPointerDown(ev) {
    if (ev.pointerType === 'touch') return;
    if (activePointerId !== null && ev.pointerId !== activePointerId) return;
    const contact = U.isInContact(ev);
    if (!contact) return;

    try { viewCanvas.setPointerCapture(ev.pointerId); } catch (_) {}
    activePointerId = ev.pointerId;
    const vPt = display.clientToDoc(ev.clientX, ev.clientY);

    if (spaceDown || ev.button === 1) {
      activeMode = 'pan';
      lastPanViewX = vPt.x;
      lastPanViewY = vPt.y;
      viewCanvas.classList.add('panning');
      return;
    }

    activeMode = 'paint';
    handlePaintSample(ev, true, false);
    flushDirtyDocument();
  }

  function onPointerMove(ev) {
    if (ev.pointerType === 'touch') return;
    if (activePointerId !== null && ev.pointerId !== activePointerId) return;

    const list = U.getCoalescedOrSelf(ev);
    if (activeMode === 'pan') {
      const vPt = display.clientToDoc(ev.clientX, ev.clientY);
      view.panBy(vPt.x - lastPanViewX, vPt.y - lastPanViewY);
      lastPanViewX = vPt.x;
      lastPanViewY = vPt.y;
      renderViewFull();
      updateViewControls();
      return;
    }

    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const contact = U.isInContact(s);
      if (activeMode === 'paint') {
        if (contact) {
          handlePaintSample(s, false, false);
        } else {
          handlePaintSample(s, false, true);
          activeMode = null;
          activePointerId = null;
        }
      } else if (contact) {
        activePointerId = s.pointerId;
        activeMode = spaceDown ? 'pan' : 'paint';
        if (activeMode === 'pan') {
          const vp = display.clientToDoc(s.clientX, s.clientY);
          lastPanViewX = vp.x; lastPanViewY = vp.y;
        } else {
          handlePaintSample(s, true, false);
        }
      } else {
        const vp = display.clientToDoc(s.clientX, s.clientY);
        drawOverlayAtView(vp.x, vp.y);
      }
    }
    flushDirtyDocument();
  }

  function onPointerUp(ev) {
    if (ev.pointerType === 'touch') return;
    if (activePointerId !== ev.pointerId) return;
    if (activeMode === 'paint') {
      handlePaintSample(ev, false, true);
      flushDirtyDocument();
    } else if (activeMode === 'pan') {
      viewCanvas.classList.remove('panning');
    }
    activeMode = null;
    activePointerId = null;
  }

  function onPointerCancel(ev) {
    if (activePointerId !== ev.pointerId) return;
    if (activeMode === 'paint') {
      doc.cancelStroke();
      flushDirtyDocument();
    }
    viewCanvas.classList.remove('panning');
    activeMode = null;
    activePointerId = null;
    clearOverlay();
  }

  viewCanvas.addEventListener('pointerdown', onPointerDown);
  viewCanvas.addEventListener('pointermove', onPointerMove);
  viewCanvas.addEventListener('pointerup', onPointerUp);
  viewCanvas.addEventListener('pointercancel', onPointerCancel);
  viewCanvas.addEventListener('lostpointercapture', function (ev) {
    if (activeMode !== null && activePointerId === ev.pointerId) onPointerCancel(ev);
  });
  viewCanvas.addEventListener('pointerleave', function () {
    if (activeMode === null) clearOverlay();
  });
  viewCanvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // Mouse wheel zooms smoothly about the cursor
  viewCanvas.addEventListener('wheel', function (ev) {
    ev.preventDefault();
    const vPt = display.clientToDoc(ev.clientX, ev.clientY);
    const factor = Math.pow(1.0015, -ev.deltaY);
    view.setZoomAbout(view.zoom * factor, vPt.x, vPt.y);
    renderViewFull();
    updateViewControls();
  }, { passive: false });

  // Top bar view controls
  function viewCenter() {
    return { x: viewCanvas.width * 0.5, y: viewCanvas.height * 0.5 };
  }
  fitBtn.addEventListener('click', function () {
    view.fitDocument(doc.width, doc.height, viewCanvas.width, viewCanvas.height);
    renderViewFull(); updateViewControls();
  });
  actualBtn.addEventListener('click', function () {
    view.setActualPixels(viewCanvas.width, viewCanvas.height);
    renderViewFull(); updateViewControls();
  });
  zoomOutBtn.addEventListener('click', function () {
    const c = viewCenter();
    view.stepZoomOut(c.x, c.y);
    renderViewFull(); updateViewControls();
  });
  zoomInBtn.addEventListener('click', function () {
    const c = viewCenter();
    view.stepZoomIn(c.x, c.y);
    renderViewFull(); updateViewControls();
  });
  zoomSelect.addEventListener('change', function () {
    const z = parseFloat(zoomSelect.value);
    if (Number.isFinite(z) && z > 0) {
      const c = viewCenter();
      view.setZoomAbout(z, c.x, c.y);
      renderViewFull(); updateViewControls();
    }
  });
  rotCcwBtn.addEventListener('click', function () {
    const c = viewCenter();
    view.stepRotateAbout(-15, c.x, c.y);
    renderViewFull(); updateViewControls();
  });
  rotCwBtn.addEventListener('click', function () {
    const c = viewCenter();
    view.stepRotateAbout(15, c.x, c.y);
    renderViewFull(); updateViewControls();
  });
  angleInput.addEventListener('change', function () {
    const v = parseFloat(angleInput.value);
    if (Number.isFinite(v)) {
      const c = viewCenter();
      view.setAngleAbout(v, c.x, c.y);
      renderViewFull();
    }
    updateViewControls();
  });
  angleInput.addEventListener('dblclick', function () {
    const c = viewCenter();
    view.resetRotationAbout(c.x, c.y);
    renderViewFull(); updateViewControls();
  });
  flipHBtn.addEventListener('click', function () {
    const c = viewCenter();
    view.toggleFlipHAbout(c.x, c.y);
    renderViewFull(); updateViewControls();
  });
  flipVBtn.addEventListener('click', function () {
    const c = viewCenter();
    view.toggleFlipVAbout(c.x, c.y);
    renderViewFull(); updateViewControls();
  });

  brushButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (btn.disabled) return;
      currentBrush = btn.getAttribute('data-brush');
      brushButtons.forEach(b => b.classList.toggle('active', b === btn));
    });
  });

  function isTextFocused() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  function toggleCanvasOnly() {
    shell.classList.toggle('canvas-only');
  }

  window.addEventListener('keydown', function (ev) {
    if (ev.key === 'Tab') {
      if (isTextFocused()) return; // normal focus movement while a text field has focus
      ev.preventDefault();
      toggleCanvasOnly();
      return;
    }
    if (isTextFocused()) return;

    if (ev.code === 'Space') {
      ev.preventDefault();
      spaceDown = true;
      viewCanvas.classList.add('panning');
      return;
    }
    if (ev.ctrlKey || ev.metaKey) {
      if (ev.key === '0') { ev.preventDefault(); fitBtn.click(); }
      else if (ev.key === '1') { ev.preventDefault(); actualBtn.click(); }
      else if (ev.key === '=' || ev.key === '+') { ev.preventDefault(); zoomInBtn.click(); }
      else if (ev.key === '-' || ev.key === '_') { ev.preventDefault(); zoomOutBtn.click(); }
      return;
    }
    if (ev.key === '4') { rotCcwBtn.click(); }
    else if (ev.key === '6') { rotCwBtn.click(); }
    else if (ev.key === '5') { const c = viewCenter(); view.resetRotationAbout(c.x, c.y); renderViewFull(); updateViewControls(); }
    else if (ev.key === 'm' || ev.key === 'M') { flipHBtn.click(); }
  });

  window.addEventListener('keyup', function (ev) {
    if (ev.code === 'Space') {
      spaceDown = false;
      if (activeMode !== 'pan') viewCanvas.classList.remove('panning');
    }
  });

  function replaceDocument(newDoc) {
    doc = newDoc;
    docCanvas.width = doc.width;
    docCanvas.height = doc.height;
    doc.syncToCanvas(docCtx, scratch256, { x: 0, y: 0, w: doc.width, h: doc.height }, true);
    doc.consumeDirty();
    renderViewFull();
    updateViewControls();
  }

  // V9 helper: draws a 300x200 deterministic pattern framed by a 1px magenta border at 100%, returns expected pixels & rect
  global.__prepareV9Patch = function () {
    const patchW = 300, patchH = 200;
    const d9 = new Doc.PainterDocument(patchW, patchH, { initialLayers: 1 });
    const px = d9.layers[0].pixels;
    let seed = 987654321;
    function rndByte() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed >>> 24) & 255;
    }
    for (let y = 0; y < patchH; y++) {
      for (let x = 0; x < patchW; x++) {
        const off = (y * patchW + x) * 4;
        const border = x === 0 || y === 0 || x === patchW - 1 || y === patchH - 1;
        if (border) {
          px[off] = 255; px[off + 1] = 0; px[off + 2] = 255; px[off + 3] = 255;
        } else {
          px[off] = rndByte(); px[off + 1] = rndByte(); px[off + 2] = rndByte(); px[off + 3] = 255;
        }
      }
    }
    replaceDocument(d9);
    view.angleDeg = 0; view.flipH = false; view.flipV = false;
    view.zoom = 1.0;
    view.panX = Math.round((viewCanvas.width - patchW) * 0.5);
    view.panY = Math.round((viewCanvas.height - patchH) * 0.5);
    clearOverlay();
    renderViewFull();
    const ov = document.getElementById('selftest-overlay');
    if (ov) ov.style.display = 'none';
    const r = viewCanvas.getBoundingClientRect();
    // Compute a simple checksum + sample pixels to verify in C# against actual screen PNG
    return {
      left: r.left, top: r.top,
      panX: view.panX, panY: view.panY,
      patchW, patchH,
      dpr: window.devicePixelRatio,
      expectedRgbaBase64: (function () {
        let bin = '';
        for (let i = 0; i < px.length; i++) bin += String.fromCharCode(px[i]);
        return btoa(bin);
      })()
    };
  };

  global.__penAppHasInk = function () {
    const lay = doc.getActiveLayer();
    if (!lay) return false;
    const p = lay.pixels;
    for (let i = 3; i < p.length; i += 4) if (p[i] > 0) return true;
    return false;
  };

  global.__stage2App = {
    display,
    view,
    viewCanvas,
    overlayCanvas,
    docCanvas,
    docCtx,
    scratch256,
    getDoc: function () { return doc; },
    replaceDocument,
    renderViewFull,
    renderViewDirtyDocRect,
    flushDirtyDocument,
    updateViewControls,
    toggleCanvasOnly,
    setBrush: function (name) { currentBrush = name; },
    setBrushSize: function (sz) { brushSize = sz; }
  };
  global.__penAppReady = true;
})(window);

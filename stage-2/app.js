(function (global) {
  'use strict';

  const U = global.PenKernel.pointerUtils;
  const D = global.PenKernel.display;
  const V = global.PenKernel.view;
  const Doc = global.PenKernel.document;
  const H = global.PenKernel.history;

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
  const canvasNotice = document.getElementById('canvas-notice');
  const statusBar = document.getElementById('status-bar');

  const undoBtn = document.getElementById('undo-btn');
  const redoBtn = document.getElementById('redo-btn');
  const importBtn = document.getElementById('import-btn');
  const importFileInput = document.getElementById('import-file');
  const exportBtn = document.getElementById('export-btn');
  const exportMenu = document.getElementById('export-menu');
  const exportPaperBtn = document.getElementById('export-paper-btn');
  const exportTransBtn = document.getElementById('export-transparent-btn');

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
  const paintModeRow = document.getElementById('paint-mode-row');
  const paintModeRadios = document.querySelectorAll('input[name="paint-mode"]');

  const layersListEl = document.getElementById('layers-list');
  const layerAddBtn = document.getElementById('layer-add-btn');
  const layerDupBtn = document.getElementById('layer-dup-btn');
  const layerClearBtn = document.getElementById('layer-clear-btn');
  const layerDelBtn = document.getElementById('layer-del-btn');
  const layerOpSlider = document.getElementById('layer-opacity-slider');
  const layerOpNum = document.getElementById('layer-opacity-num');

  // Off-screen document canvas (never willReadFrequently)
  const docCanvas = document.createElement('canvas');
  docCanvas.width = INIT_DOC_W;
  docCanvas.height = INIT_DOC_H;
  const docCtx = docCanvas.getContext('2d', { alpha: false });
  const scratch256 = docCtx.createImageData(Doc.CHUNK_SIZE, Doc.CHUNK_SIZE);

  let doc = new Doc.PainterDocument(INIT_DOC_W, INIT_DOC_H, { initialLayers: 3 });
  let history = new H.HistoryManager(doc);
  const view = new V.ViewTransform();

  // Cached thumbnail canvases by layer.id (updated ONLY for changed layers after stroke/edit — never mid-stroke)
  const thumbCache = new Map();
  let thumbnailsEnabled = true;
  let noticeTimer = null;

  let currentBrush = 'round';
  let eraseMode = false;
  let brushSize = 16;
  let brushColor = { r: 0.08, g: 0.1, b: 0.14 };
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
        renderLayersPanel(true);
      } else if (lastViewW > 0 && lastViewH > 0 && (w !== lastViewW || h !== lastViewH)) {
        view.preserveCenterOnResize(lastViewW, lastViewH, w, h);
      }
      lastViewW = w;
      lastViewH = h;
      renderViewFull();
      updateViewControls();
    }
  });

  function showNotice(msg, highlightLayerId) {
    canvasNotice.textContent = msg;
    canvasNotice.style.display = 'block';
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(function () {
      canvasNotice.style.display = 'none';
    }, 2400);
    if (highlightLayerId !== undefined && highlightLayerId !== null) {
      const row = layersListEl.querySelector(`[data-layer-id="${highlightLayerId}"]`);
      if (row) {
        row.classList.add('flash-warn');
        setTimeout(() => row.classList.remove('flash-warn'), 800);
      }
    }
  }

  function updateUndoButtons() {
    undoBtn.disabled = !history.canUndo();
    redoBtn.disabled = !history.canRedo();
  }

  function getOrCreateThumb(layer) {
    let c = thumbCache.get(layer.id);
    if (!c) {
      c = document.createElement('canvas');
      c.width = 40;
      c.height = 30;
      c.className = 'layer-thumb';
      thumbCache.set(layer.id, c);
      if (thumbnailsEnabled) H.renderLayerThumbnail(layer, c);
    }
    return c;
  }

  function updateThumbnail(layerId) {
    if (!thumbnailsEnabled) return;
    const layer = doc.getLayerById(layerId);
    if (!layer) return;
    const c = getOrCreateThumb(layer);
    H.renderLayerThumbnail(layer, c);
  }

  // Drag-and-drop reorder state
  let dragLayerId = null;
  let dragTargetIndex = null;

  function renderLayersPanel(refreshAllThumbs) {
    layersListEl.innerHTML = '';
    // Topmost layer first (reverse order of doc.layers)
    for (let i = doc.layers.length - 1; i >= 0; i--) {
      const layer = doc.layers[i];
      const row = document.createElement('div');
      row.className = 'layer-row' + (layer.id === doc.activeLayerId ? ' selected' : '');
      row.setAttribute('data-layer-id', String(layer.id));
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', layer.id === doc.activeLayerId ? 'true' : 'false');

      const grip = document.createElement('span');
      grip.className = 'layer-grip';
      grip.textContent = '≡';
      grip.title = 'Drag to reorder layer';
      grip.addEventListener('pointerdown', function (ev) {
        ev.stopPropagation();
        dragLayerId = layer.id;
        dragTargetIndex = doc.layers.findIndex(l => l.id === layer.id);
        try { grip.setPointerCapture(ev.pointerId); } catch (_) {}
      });
      grip.addEventListener('pointermove', function (ev) {
        if (dragLayerId !== layer.id) return;
        const rows = Array.from(layersListEl.querySelectorAll('.layer-row'));
        rows.forEach(r => r.classList.remove('drop-above', 'drop-below'));
        const listRect = layersListEl.getBoundingClientRect();
        if (ev.clientX < listRect.left - 40 || ev.clientX > listRect.right + 40 ||
            ev.clientY < listRect.top - 40 || ev.clientY > listRect.bottom + 40) {
          dragTargetIndex = null; // outside cancels
          return;
        }
        for (let rIdx = 0; rIdx < rows.length; rIdx++) {
          const r = rows[rIdx];
          const b = r.getBoundingClientRect();
          if (ev.clientY >= b.top && ev.clientY <= b.bottom) {
            const topHalf = ev.clientY < b.top + b.height * 0.5;
            r.classList.add(topHalf ? 'drop-above' : 'drop-below');
            const targetId = parseInt(r.getAttribute('data-layer-id'), 10);
            const docIdx = doc.layers.findIndex(l => l.id === targetId);
            const fromIdx = doc.layers.findIndex(l => l.id === dragLayerId);
            let desired = topHalf ? docIdx + 1 : docIdx;
            if (fromIdx < desired) desired -= 1;
            dragTargetIndex = Math.max(0, Math.min(doc.layers.length - 1, desired));
            break;
          }
        }
      });
      grip.addEventListener('pointerup', function () {
        if (dragLayerId !== layer.id) return;
        const id = dragLayerId;
        const tgt = dragTargetIndex;
        dragLayerId = null;
        dragTargetIndex = null;
        layersListEl.querySelectorAll('.layer-row').forEach(r => r.classList.remove('drop-above', 'drop-below'));
        if (tgt !== null && history.reorderLayer(id, tgt)) {
          flushDirtyDocument();
          renderLayersPanel(false);
          updateUndoButtons();
          updateViewControls();
        }
      });

      const visBtn = document.createElement('button');
      visBtn.type = 'button';
      visBtn.className = 'layer-toggle ' + (layer.visible ? 'on' : 'off-dim');
      visBtn.textContent = layer.visible ? '👁' : '⊘';
      visBtn.setAttribute('aria-label', (layer.visible ? 'Hide layer ' : 'Show layer ') + layer.name);
      visBtn.title = layer.visible ? 'Hide layer' : 'Show layer';
      visBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        history.setLayerProp(layer.id, 'visible', !layer.visible);
        flushDirtyDocument();
        renderLayersPanel(false);
        updateUndoButtons();
      });

      const lockBtn = document.createElement('button');
      lockBtn.type = 'button';
      lockBtn.className = 'layer-toggle ' + (layer.locked ? 'on' : 'off-dim');
      lockBtn.textContent = layer.locked ? '🔒' : '🔓';
      lockBtn.setAttribute('aria-label', (layer.locked ? 'Unlock layer ' : 'Lock layer ') + layer.name);
      lockBtn.title = layer.locked ? 'Unlock layer' : 'Lock layer';
      lockBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        history.setLayerProp(layer.id, 'locked', !layer.locked);
        renderLayersPanel(false);
        updateUndoButtons();
      });

      const alphaBtn = document.createElement('button');
      alphaBtn.type = 'button';
      alphaBtn.className = 'layer-toggle ' + (layer.alphaLock ? 'on' : 'off-dim');
      alphaBtn.textContent = layer.alphaLock ? '▣' : '▢';
      alphaBtn.setAttribute('aria-label', (layer.alphaLock ? 'Disable alpha lock on ' : 'Enable alpha lock on ') + layer.name);
      alphaBtn.title = 'Alpha lock';
      alphaBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        history.setLayerProp(layer.id, 'alphaLock', !layer.alphaLock);
        renderLayersPanel(false);
        updateUndoButtons();
      });

      const thumb = getOrCreateThumb(layer);
      if (refreshAllThumbs && thumbnailsEnabled) H.renderLayerThumbnail(layer, thumb);

      const nameEl = document.createElement('span');
      nameEl.className = 'layer-name';
      nameEl.textContent = layer.name;
      nameEl.title = 'Double-click to rename';
      nameEl.addEventListener('dblclick', function (ev) {
        ev.stopPropagation();
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'layer-name-input';
        input.value = layer.name;
        let finished = false;
        function finish(commit) {
          if (finished) return;
          finished = true;
          const nextName = input.value.trim();
          if (commit && nextName && nextName !== layer.name) {
            history.setLayerProp(layer.id, 'name', nextName);
            updateUndoButtons();
            updateViewControls();
          }
          renderLayersPanel(false);
        }
        input.addEventListener('keydown', function (ke) {
          ke.stopPropagation();
          if (ke.key === 'Enter') { ke.preventDefault(); finish(true); }
          else if (ke.key === 'Escape') { ke.preventDefault(); finish(false); }
        });
        input.addEventListener('blur', function () { finish(true); });
        row.replaceChild(input, nameEl);
        input.focus();
        input.select();
      });

      const opEl = document.createElement('span');
      opEl.className = 'layer-op-text';
      opEl.textContent = Math.round(layer.opacity * 100) + '%';

      row.addEventListener('click', function () {
        doc.activeLayerId = layer.id;
        renderLayersPanel(false);
        updateViewControls();
      });

      row.append(grip, visBtn, lockBtn, alphaBtn, thumb, nameEl, opEl);
      layersListEl.appendChild(row);
    }

    const active = doc.getActiveLayer();
    const pct = active ? Math.round(active.opacity * 100) : 100;
    layerOpSlider.value = String(pct);
    layerOpNum.value = String(pct);
    layerOpSlider.disabled = !active;
    layerOpNum.disabled = !active;
    layerDelBtn.disabled = doc.layers.length <= 1;
    updateUndoButtons();
  }

  // Layer opacity slider: 1 drag = 1 undo step (L6)
  let opDragStartValue = null;
  layerOpSlider.addEventListener('pointerdown', function () {
    const active = doc.getActiveLayer();
    opDragStartValue = active ? active.opacity : null;
  });
  layerOpSlider.addEventListener('input', function () {
    const active = doc.getActiveLayer();
    if (!active) return;
    if (opDragStartValue === null) opDragStartValue = active.opacity;
    const val = Math.max(0, Math.min(100, parseInt(layerOpSlider.value, 10) || 0));
    active.opacity = val / 100;
    layerOpNum.value = String(val);
    const rowOp = layersListEl.querySelector(`[data-layer-id="${active.id}"] .layer-op-text`);
    if (rowOp) rowOp.textContent = val + '%';
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    flushDirtyDocument();
  });
  layerOpSlider.addEventListener('change', function () {
    const active = doc.getActiveLayer();
    if (!active) return;
    const newOp = Math.max(0, Math.min(100, parseInt(layerOpSlider.value, 10) || 0)) / 100;
    const oldOp = opDragStartValue !== null ? opDragStartValue : active.opacity;
    opDragStartValue = null;
    if (oldOp !== newOp) {
      history.setLayerProp(active.id, 'opacity', newOp, oldOp);
      flushDirtyDocument();
      renderLayersPanel(false);
    }
  });
  layerOpNum.addEventListener('change', function () {
    const active = doc.getActiveLayer();
    if (!active) return;
    const val = Math.max(0, Math.min(100, parseInt(layerOpNum.value, 10) || 0));
    history.setLayerProp(active.id, 'opacity', val / 100);
    flushDirtyDocument();
    renderLayersPanel(false);
  });

  // Layer toolbar buttons
  layerAddBtn.addEventListener('click', function () {
    const lay = history.addLayerAboveActive();
    flushDirtyDocument();
    updateThumbnail(lay.id);
    renderLayersPanel(false);
    updateViewControls();
  });
  layerDupBtn.addEventListener('click', function () {
    const lay = history.duplicateActiveLayer();
    if (!lay) return;
    flushDirtyDocument();
    updateThumbnail(lay.id);
    renderLayersPanel(false);
    updateViewControls();
  });
  layerClearBtn.addEventListener('click', function () {
    const res = history.clearActiveLayer();
    if (!res.ok) {
      showNotice(res.reason, res.layerId);
      return;
    }
    if (res.changed) {
      flushDirtyDocument();
      updateThumbnail(res.layerId);
      renderLayersPanel(false);
    }
  });
  layerDelBtn.addEventListener('click', function () {
    if (doc.layers.length <= 1) {
      showNotice('Cannot delete the last remaining layer');
      return;
    }
    const res = history.deleteActiveLayer();
    if (res.ok) {
      flushDirtyDocument();
      renderLayersPanel(false);
      updateViewControls();
    }
  });

  function doUndo() {
    const res = history.undo();
    if (!res) return;
    flushDirtyDocument();
    for (const id of res.dirtyLayerIds) updateThumbnail(id);
    renderLayersPanel(false);
    updateViewControls();
  }
  function doRedo() {
    const res = history.redo();
    if (!res) return;
    flushDirtyDocument();
    for (const id of res.dirtyLayerIds) updateThumbnail(id);
    renderLayersPanel(false);
    updateViewControls();
  }
  undoBtn.addEventListener('click', doUndo);
  redoBtn.addEventListener('click', doRedo);

  // Import PNG / JPEG as a new layer
  importBtn.addEventListener('click', function () { importFileInput.click(); });
  importFileInput.addEventListener('change', function () {
    const file = importFileInput.files && importFileInput.files[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = function () {
      URL.revokeObjectURL(url);
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'Imported';
      const lay = history.importImageAsLayer(img, baseName);
      flushDirtyDocument();
      updateThumbnail(lay.id);
      renderLayersPanel(false);
      updateViewControls();
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      showNotice('Could not load image file');
    };
    img.src = url;
    importFileInput.value = '';
  });

  // Export PNG (on paper or with transparency)
  function exportPngBlob(includePaper) {
    return new Promise(function (resolve, reject) {
      let targetCanvas;
      if (includePaper) {
        doc.syncToCanvas(docCtx, scratch256, { x: 0, y: 0, w: doc.width, h: doc.height }, true);
        doc.consumeDirty();
        targetCanvas = docCanvas;
      } else {
        targetCanvas = document.createElement('canvas');
        targetCanvas.width = doc.width;
        targetCanvas.height = doc.height;
        const eCtx = targetCanvas.getContext('2d', { alpha: true });
        const eScratch = eCtx.createImageData(Doc.CHUNK_SIZE, Doc.CHUNK_SIZE);
        doc.syncToCanvas(eCtx, eScratch, { x: 0, y: 0, w: doc.width, h: doc.height }, false);
      }
      targetCanvas.toBlob(function (blob) {
        if (blob) resolve(blob);
        else reject(new Error('toBlob returned null'));
      }, 'image/png');
    });
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  exportBtn.addEventListener('click', function (ev) {
    ev.stopPropagation();
    exportMenu.classList.toggle('open');
  });
  document.addEventListener('click', function () { exportMenu.classList.remove('open'); });
  exportPaperBtn.addEventListener('click', function () {
    exportMenu.classList.remove('open');
    exportPngBlob(true).then(b => triggerDownload(b, 'painting-on-paper.png'));
  });
  exportTransBtn.addEventListener('click', function () {
    exportMenu.classList.remove('open');
    exportPngBlob(false).then(b => triggerDownload(b, 'painting-transparent.png'));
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
      if (Math.abs(parseFloat(zoomSelect.options[i].value) - view.zoom) < 0.004) {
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

  function stampSampleInDoc(docX, docY, pressure, docAzimuth, altitude, activeBrush) {
    const p = Math.max(0, Math.min(1, pressure));
    if (activeBrush === 'pencil') {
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

  let activeStrokeBrush = 'round';
  function handlePaintSample(ev, isDown, isUp) {
    const vPt = display.clientToDoc(ev.clientX, ev.clientY);
    const dPt = view.viewToDoc(vPt.x, vPt.y);
    const angles = U.extractAngles(ev);
    const docAz = view.viewAzimuthToDoc(angles.azimuth);
    const p = ev.pointerType === 'mouse' ? (isUp ? 0 : 0.5) : (Number.isFinite(ev.pressure) ? ev.pressure : 0);

    if (isDown) {
      const isPenEraserEnd = U.isEraser(ev);
      const willErase = isPenEraserEnd || currentBrush === 'eraser' || eraseMode;
      const perm = history.checkEditPermission(willErase ? 'erase' : 'paint');
      if (!perm.ok) {
        showNotice(perm.reason, perm.layerId);
        return false;
      }
      activeStrokeBrush = isPenEraserEnd ? 'eraser' : currentBrush;
      doc.beginStroke({ color: brushColor, opacity: 1.0, erase: willErase, blend: 'max' });
      strokeCarry = 0;
      strokeLastStep = stampSampleInDoc(dPt.x, dPt.y, p, docAz, angles.altitude, activeStrokeBrush);
      lastStrokeDocPt = { x: dPt.x, y: dPt.y, p, docAz, alt: angles.altitude };
    } else if (isUp) {
      if (p > 0 && lastStrokeDocPt) {
        walkStrokeSegment(lastStrokeDocPt, { x: dPt.x, y: dPt.y, p, docAz, alt: angles.altitude });
      }
      const res = history.commitActiveStroke();
      lastStrokeDocPt = null;
      if (res.layerId !== null) updateThumbnail(res.layerId);
      updateUndoButtons();
    } else if (lastStrokeDocPt) {
      const next = { x: dPt.x, y: dPt.y, p, docAz, alt: angles.altitude };
      walkStrokeSegment(lastStrokeDocPt, next);
      lastStrokeDocPt = next;
    }
    drawOverlayAtView(vPt.x, vPt.y);
    return true;
  }

  function walkStrokeSegment(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len <= 1e-12) return;
    let walked = 0;
    while (true) {
      const need = strokeLastStep - strokeCarry;
      if (walked + need <= len + 1e-12) {
        walked += need;
        strokeCarry = 0;
        const t = Math.min(1, walked / len);
        const px = a.x + dx * t, py = a.y + dy * t;
        const pp = a.p + (b.p - a.p) * t;
        const alt = a.alt + (b.alt - a.alt) * t;
        let diff = b.docAz - a.docAz;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const az = a.docAz + diff * t;
        strokeLastStep = stampSampleInDoc(px, py, pp, az, alt, activeStrokeBrush);
      } else {
        strokeCarry += (len - walked);
        break;
      }
    }
  }

  function onPointerDown(ev) {
    if (ev.pointerType === 'touch') return;
    if (activePointerId !== null && ev.pointerId !== activePointerId) return;
    if (!U.isInContact(ev)) return;

    try { viewCanvas.setPointerCapture(ev.pointerId); } catch (_) {}
    const vPt = display.clientToDoc(ev.clientX, ev.clientY);

    if (spaceDown || ev.button === 1) {
      activePointerId = ev.pointerId;
      activeMode = 'pan';
      lastPanViewX = vPt.x;
      lastPanViewY = vPt.y;
      viewCanvas.classList.add('panning');
      return;
    }

    if (handlePaintSample(ev, true, false)) {
      activePointerId = ev.pointerId;
      activeMode = 'paint';
      flushDirtyDocument();
    }
  }

  function onPointerMove(ev) {
    if (ev.pointerType === 'touch') return;
    if (activePointerId !== null && ev.pointerId !== activePointerId) return;
    const list = U.getCoalescedOrSelf(ev);

    if (activeMode === 'pan') {
      const vPt = display.clientToDoc(ev.clientX, ev.clientY);
      view.panBy(vPt.x - lastPanViewX, vPt.y - lastPanViewY);
      lastPanViewX = vPt.x; lastPanViewY = vPt.y;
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
        if (spaceDown) {
          activePointerId = s.pointerId;
          activeMode = 'pan';
          const vp = display.clientToDoc(s.clientX, s.clientY);
          lastPanViewX = vp.x; lastPanViewY = vp.y;
        } else if (handlePaintSample(s, true, false)) {
          activePointerId = s.pointerId;
          activeMode = 'paint';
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
  viewCanvas.addEventListener('pointerleave', function () { if (activeMode === null) clearOverlay(); });
  viewCanvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  viewCanvas.addEventListener('wheel', function (ev) {
    ev.preventDefault();
    const vPt = display.clientToDoc(ev.clientX, ev.clientY);
    view.setZoomAbout(view.zoom * Math.pow(1.0015, -ev.deltaY), vPt.x, vPt.y);
    renderViewFull();
    updateViewControls();
  }, { passive: false });

  function viewCenter() { return { x: viewCanvas.width * 0.5, y: viewCanvas.height * 0.5 }; }
  fitBtn.addEventListener('click', function () {
    view.fitDocument(doc.width, doc.height, viewCanvas.width, viewCanvas.height);
    renderViewFull(); updateViewControls();
  });
  actualBtn.addEventListener('click', function () {
    view.setActualPixels(viewCanvas.width, viewCanvas.height);
    renderViewFull(); updateViewControls();
  });
  zoomOutBtn.addEventListener('click', function () {
    const c = viewCenter(); view.stepZoomOut(c.x, c.y); renderViewFull(); updateViewControls();
  });
  zoomInBtn.addEventListener('click', function () {
    const c = viewCenter(); view.stepZoomIn(c.x, c.y); renderViewFull(); updateViewControls();
  });
  zoomSelect.addEventListener('change', function () {
    const z = parseFloat(zoomSelect.value);
    if (Number.isFinite(z) && z > 0) { const c = viewCenter(); view.setZoomAbout(z, c.x, c.y); renderViewFull(); updateViewControls(); }
  });
  rotCcwBtn.addEventListener('click', function () {
    const c = viewCenter(); view.stepRotateAbout(-15, c.x, c.y); renderViewFull(); updateViewControls();
  });
  rotCwBtn.addEventListener('click', function () {
    const c = viewCenter(); view.stepRotateAbout(15, c.x, c.y); renderViewFull(); updateViewControls();
  });
  angleInput.addEventListener('change', function () {
    const v = parseFloat(angleInput.value);
    if (Number.isFinite(v)) { const c = viewCenter(); view.setAngleAbout(v, c.x, c.y); renderViewFull(); }
    updateViewControls();
  });
  angleInput.addEventListener('dblclick', function () {
    const c = viewCenter(); view.resetRotationAbout(c.x, c.y); renderViewFull(); updateViewControls();
  });
  flipHBtn.addEventListener('click', function () {
    const c = viewCenter(); view.toggleFlipHAbout(c.x, c.y); renderViewFull(); updateViewControls();
  });
  flipVBtn.addEventListener('click', function () {
    const c = viewCenter(); view.toggleFlipVAbout(c.x, c.y); renderViewFull(); updateViewControls();
  });

  brushButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (btn.disabled) return;
      currentBrush = btn.getAttribute('data-brush');
      brushButtons.forEach(b => b.classList.toggle('active', b === btn));
      paintModeRow.style.display = currentBrush === 'eraser' ? 'none' : 'flex';
    });
  });
  paintModeRadios.forEach(function (r) {
    r.addEventListener('change', function () {
      if (r.checked) eraseMode = r.value === 'erase';
    });
  });

  function isTextFocused() {
    const el = document.activeElement;
    if (!el) return false;
    return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
  }
  function toggleCanvasOnly() { shell.classList.toggle('canvas-only'); }

  window.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && dragLayerId !== null) {
      dragLayerId = null; dragTargetIndex = null;
      layersListEl.querySelectorAll('.layer-row').forEach(r => r.classList.remove('drop-above', 'drop-below'));
      return;
    }
    if (ev.key === 'Tab') {
      if (isTextFocused()) return;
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
      const k = ev.key.toLowerCase();
      if (k === 'z' && !ev.shiftKey) { ev.preventDefault(); doUndo(); }
      else if ((k === 'z' && ev.shiftKey) || k === 'y') { ev.preventDefault(); doRedo(); }
      else if (ev.key === '0') { ev.preventDefault(); fitBtn.click(); }
      else if (ev.key === '1') { ev.preventDefault(); actualBtn.click(); }
      else if (ev.key === '=' || ev.key === '+') { ev.preventDefault(); zoomInBtn.click(); }
      else if (ev.key === '-' || ev.key === '_') { ev.preventDefault(); zoomOutBtn.click(); }
      return;
    }
    if (ev.key === '4') rotCcwBtn.click();
    else if (ev.key === '6') rotCwBtn.click();
    else if (ev.key === '5') { const c = viewCenter(); view.resetRotationAbout(c.x, c.y); renderViewFull(); updateViewControls(); }
    else if (ev.key === 'm' || ev.key === 'M') flipHBtn.click();
  });

  window.addEventListener('keyup', function (ev) {
    if (ev.code === 'Space') {
      spaceDown = false;
      if (activeMode !== 'pan') viewCanvas.classList.remove('panning');
    }
  });

  function replaceDocument(newDoc, newHistory) {
    doc = newDoc;
    history = newHistory || new H.HistoryManager(doc);
    thumbCache.clear();
    docCanvas.width = doc.width;
    docCanvas.height = doc.height;
    doc.syncToCanvas(docCtx, scratch256, { x: 0, y: 0, w: doc.width, h: doc.height }, true);
    doc.consumeDirty();
    renderViewFull();
    renderLayersPanel(true);
    updateViewControls();
  }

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
        if (border) { px[off] = 255; px[off + 1] = 0; px[off + 2] = 255; px[off + 3] = 255; }
        else { px[off] = rndByte(); px[off + 1] = rndByte(); px[off + 2] = rndByte(); px[off + 3] = 255; }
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
    return {
      left: r.left, top: r.top, panX: view.panX, panY: view.panY, patchW, patchH, dpr: window.devicePixelRatio,
      expectedRgbaBase64: (function () {
        let bin = '';
        for (let i = 0; i < px.length; i++) bin += String.fromCharCode(px[i]);
        return btoa(bin);
      })()
    };
  };

  global.__penAppHasInk = function () {
    for (let li = 0; li < doc.layers.length; li++) {
      const p = doc.layers[li].pixels;
      for (let i = 3; i < p.length; i += 4) if (p[i] > 0) return true;
    }
    return false;
  };

  global.__stage2App = {
    display, view, viewCanvas, overlayCanvas, docCanvas, docCtx, scratch256, canvasNotice,
    getDoc: function () { return doc; },
    getHistory: function () { return history; },
    replaceDocument, renderViewFull, renderViewDirtyDocRect, flushDirtyDocument,
    updateViewControls, renderLayersPanel, updateThumbnail, toggleCanvasOnly,
    exportPngBlob, doUndo, doRedo,
    setThumbnailsEnabled: function (v) { thumbnailsEnabled = Boolean(v); },
    getThumbCanvas: function (layerId) { return thumbCache.get(layerId) || null; },
    setBrush: function (name) {
      currentBrush = name;
      brushButtons.forEach(b => b.classList.toggle('active', b.getAttribute('data-brush') === name));
      paintModeRow.style.display = name === 'eraser' ? 'none' : 'flex';
    },
    setEraseMode: function (v) { eraseMode = Boolean(v); },
    setBrushSize: function (sz) { brushSize = sz; },
    setBrushColor: function (c) { brushColor = { r: c.r, g: c.g, b: c.b }; }
  };
  global.__penAppReady = true;
})(window);

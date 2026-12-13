(function (global) {
  'use strict';

  const U = global.PenKernel.pointerUtils;
  const D = global.PenKernel.display;
  const V = global.PenKernel.view;
  const R = global.PenKernel.replay;
  const P = global.PenKernel.pressure;
  const Col = global.PenKernel.colour;
  const Doc = global.PenKernel.document;
  const H = global.PenKernel.history;
  const PB = global.PenKernel.painterBrush;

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
  const brushSizeSlider = document.getElementById('brush-size-slider');
  const brushSizeNum = document.getElementById('brush-size-num');
  const brushOpSlider = document.getElementById('brush-op-slider');
  const brushOpNum = document.getElementById('brush-op-num');
  const brushSettingsBtn = document.getElementById('brush-settings-btn');

  const bsBackdrop = document.getElementById('brush-settings-backdrop');
  const bsPanel = document.getElementById('brush-settings-panel');
  const bsTitle = document.getElementById('bs-title');
  const bsCloseBtn = document.getElementById('bs-close-btn');
  const previewCanvas = document.getElementById('brush-preview-canvas');
  const previewCtx = previewCanvas.getContext('2d');
  const curveCanvas = document.getElementById('curve-canvas');
  const curveCtx = curveCanvas.getContext('2d');
  const curveReadout = document.getElementById('curve-readout');
  const curveBendSlider = document.getElementById('curve-bend-slider');
  const curveResetBtn = document.getElementById('curve-reset-btn');

  const bsPosSmooth = document.getElementById('bs-pos-smooth');
  const bsPosSmoothNum = document.getElementById('bs-pos-smooth-num');
  const bsPresSmooth = document.getElementById('bs-pres-smooth');
  const bsPresSmoothNum = document.getElementById('bs-pres-smooth-num');
  const bsTaper = document.getElementById('bs-taper');
  const bsTaperNum = document.getElementById('bs-taper-num');
  const bsMinw = document.getElementById('bs-minw');
  const bsMinwNum = document.getElementById('bs-minw-num');
  const bsHardnessRow = document.getElementById('bs-hardness-row');
  const bsHardness = document.getElementById('bs-hardness');
  const bsHardnessNum = document.getElementById('bs-hardness-num');
  const bsFlowRow = document.getElementById('bs-flow-row');
  const bsFlow = document.getElementById('bs-flow');
  const bsFlowNum = document.getElementById('bs-flow-num');
  const bsRateRow = document.getElementById('bs-rate-row');
  const bsRate = document.getElementById('bs-rate');
  const bsRateNum = document.getElementById('bs-rate-num');
  const bsGrainRow = document.getElementById('bs-grain-row');
  const bsGrain = document.getElementById('bs-grain');
  const bsGrainNum = document.getElementById('bs-grain-num');

  const fgSwatch = document.getElementById('fg-swatch');
  const bgSwatch = document.getElementById('bg-swatch');
  const swapColourBtn = document.getElementById('swap-colour-btn');
  const hexInput = document.getElementById('hex-input');
  const oklchReadout = document.getElementById('oklch-readout');
  const svCanvas = document.getElementById('sv-canvas');
  const svCtx = svCanvas.getContext('2d');
  const hueCanvas = document.getElementById('hue-canvas');
  const hueCtx = hueCanvas.getContext('2d');
  const rgbRInput = document.getElementById('rgb-r-input');
  const rgbGInput = document.getElementById('rgb-g-input');
  const rgbBInput = document.getElementById('rgb-b-input');
  const recentColoursEl = document.getElementById('recent-colours');

  const layersListEl = document.getElementById('layers-list');
  const layerAddBtn = document.getElementById('layer-add-btn');
  const layerDupBtn = document.getElementById('layer-dup-btn');
  const layerClearBtn = document.getElementById('layer-clear-btn');
  const layerDelBtn = document.getElementById('layer-del-btn');
  const layerOpSlider = document.getElementById('layer-opacity-slider');
  const layerOpNum = document.getElementById('layer-opacity-num');

  const docCanvas = document.createElement('canvas');
  docCanvas.width = INIT_DOC_W;
  docCanvas.height = INIT_DOC_H;
  const docCtx = docCanvas.getContext('2d', { alpha: false });
  const scratch256 = docCtx.createImageData(Doc.CHUNK_SIZE, Doc.CHUNK_SIZE);

  let doc = new Doc.PainterDocument(INIT_DOC_W, INIT_DOC_H, { initialLayers: 3 });
  let history = new H.HistoryManager(doc);
  const view = new V.ViewTransform();
  const engine = new PB.PainterBrushEngine(doc);
  const brushConfigs = PB.createDefaultBrushConfigs();

  const thumbCache = new Map();
  let thumbnailsEnabled = true;
  let noticeTimer = null;

  let currentBrushId = 'round';
  let eraseMode = false;
  const colourState = new Col.ColourState();
  let lastLiveRawP = null;
  let lastLiveCurvedP = null;

  let lastViewW = 0, lastViewH = 0, initializedView = false;
  let spaceDown = false;
  let activePointerId = null;
  let activeMode = null; // 'paint' | 'pan' | 'eyedropper'
  let suppressPaintUntilUp = false;
  let lastPanViewX = 0, lastPanViewY = 0;
  let lastOverlayBounds = null;
  let pendingOverlayPos = null;
  let pendingCurveDotRedraw = false;

  function activeBrushConfig() {
    return brushConfigs[currentBrushId];
  }

  // Recorded Stroke Corpus preview stroke fitted once into 240x68 preview doc
  const PREVIEW_W = 240, PREVIEW_H = 68;
  const previewDoc = new Doc.PainterDocument(PREVIEW_W, PREVIEW_H, { initialLayers: 1 });
  const previewEngine = new PB.PainterBrushEngine(previewDoc);
  const previewImgData = previewCtx.createImageData(PREVIEW_W, PREVIEW_H);
  const previewStrokeSamples = (function () {
    const scTake = global.PenKernel.strokeCorpusData && global.PenKernel.strokeCorpusData.smoothPressureChange;
    if (scTake) {
      return R.fromStrokeCorpus(scTake, { fitRect: { x: 18, y: 12, w: PREVIEW_W - 36, h: PREVIEW_H - 24 }, preserveAspect: false }).samples;
    }
    return R.synthetic.pressureRamp(18, 34, PREVIEW_W - 18, 34, 60);
  })();

  function renderBrushPreview() {
    const cfg = activeBrushConfig();
    const lay = previewDoc.layers[0];
    lay.pixels.fill(0);
    // For Eraser preview, draw a tinted backdrop band first so the erasing stroke is visible!
    if (cfg.id === 'eraser') {
      const p = lay.pixels;
      for (let y = 14; y < PREVIEW_H - 14; y++) {
        for (let x = 10; x < PREVIEW_W - 10; x++) {
          const o = (y * PREVIEW_W + x) * 4;
          p[o] = 75; p[o + 1] = 110; p[o + 2] = 170; p[o + 3] = 255;
        }
      }
    }
    // Scale preview size gracefully so huge brushes (e.g. 200px) still read clearly inside 68px height
    const previewCfg = Object.assign({}, cfg, {
      size: Math.min(cfg.size, 34),
      taper: Math.min(cfg.taper || 0, 60),
      curve: Object.assign({}, cfg.curve)
    });
    previewEngine.playStroke(previewStrokeSamples, previewCfg, {
      color: cfg.id === 'eraser' ? { r: 0, g: 0, b: 0 } : colourState.getFgUnit(),
      erase: cfg.id === 'eraser'
    });
    previewDoc.composeToImageData(previewImgData, 0, 0, PREVIEW_W, PREVIEW_H, true);
    previewCtx.putImageData(previewImgData, 0, 0);
  }

  // ==================== SQUARE PRESSURE CURVE EDITOR (T6) ====================
  const CURVE_PAD_CSS = 14;
  let curveSelectedNode = 'low'; // 'low' | 'high'
  let curveDragNode = null;

  function syncCurveCanvasSize() {
    const r = curveCanvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    // Enforce exact square backing store (width === height within 0 device pixels — T6!)
    const side = Math.max(1, Math.round(Math.min(r.width, r.height) * dpr));
    if (curveCanvas.width !== side || curveCanvas.height !== side) {
      curveCanvas.width = side;
      curveCanvas.height = side;
    }
  }

  const curveObserver = new ResizeObserver(function (entries) {
    const entry = entries[0];
    if (!entry) return;
    const box = entry.devicePixelContentBoxSize && entry.devicePixelContentBoxSize[0];
    let side;
    if (box) {
      side = Math.max(1, Math.min(box.inlineSize, box.blockSize));
    } else {
      side = Math.max(1, Math.round(Math.min(entry.contentRect.width, entry.contentRect.height) * (window.devicePixelRatio || 1)));
    }
    if (side > 1 && (curveCanvas.width !== side || curveCanvas.height !== side)) {
      curveCanvas.width = side;
      curveCanvas.height = side;
      renderCurveEditor();
    }
  });
  try { curveObserver.observe(curveCanvas, { box: 'device-pixel-content-box' }); }
  catch (_) { curveObserver.observe(curveCanvas); }

  function renderCurveEditor() {
    const w = curveCanvas.width;
    const h = curveCanvas.height;
    if (w <= 0 || h <= 0) return;
    const cfg = activeBrushConfig();
    const dpr = window.devicePixelRatio || 1;
    const pad = Math.round(CURVE_PAD_CSS * dpr);
    const inner = Math.max(1, w - pad * 2);

    const toX = v => pad + v * inner;
    const toY = v => pad + (1 - v) * inner;

    curveCtx.clearRect(0, 0, w, h);

    // Quarter grid lines
    curveCtx.strokeStyle = '#2f3744';
    curveCtx.lineWidth = Math.max(1, dpr);
    curveCtx.beginPath();
    for (const q of [0, 0.25, 0.5, 0.75, 1]) {
      const gx = Math.round(toX(q)) + 0.5;
      const gy = Math.round(toY(q)) + 0.5;
      curveCtx.moveTo(gx, pad); curveCtx.lineTo(gx, pad + inner);
      curveCtx.moveTo(pad, gy); curveCtx.lineTo(pad + inner, gy);
    }
    curveCtx.stroke();

    // Faint 45 deg reference diagonal
    curveCtx.strokeStyle = '#475569';
    curveCtx.setLineDash([4 * dpr, 4 * dpr]);
    curveCtx.beginPath();
    curveCtx.moveTo(toX(0), toY(0));
    curveCtx.lineTo(toX(1), toY(1));
    curveCtx.stroke();
    curveCtx.setLineDash([]);

    // Active curve plot
    curveCtx.strokeStyle = '#4c8dff';
    curveCtx.lineWidth = Math.max(2, 2 * dpr);
    curveCtx.beginPath();
    const steps = 128;
    for (let i = 0; i <= steps; i++) {
      const x = i / steps;
      const y = P.applyCurve(x, cfg.curve);
      const px = toX(x), py = toY(y);
      if (i === 0) curveCtx.moveTo(px, py);
      else curveCtx.lineTo(px, py);
    }
    curveCtx.stroke();

    // Latest live pen pressure dot (input, output)
    if (lastLiveRawP !== null) {
      const liveOut = P.applyCurve(lastLiveRawP, cfg.curve);
      curveCtx.beginPath();
      curveCtx.arc(toX(lastLiveRawP), toY(liveOut), 4 * dpr, 0, Math.PI * 2);
      curveCtx.fillStyle = '#f59e0b';
      curveCtx.fill();
    }

    // Two draggable endpoint nodes (14 CSS px across -> radius 7 * dpr)
    const nodeR = 7 * dpr;
    const nodes = [
      { id: 'low', x: toX(cfg.curve.low), y: toY(0) },
      { id: 'high', x: toX(cfg.curve.high), y: toY(1) }
    ];
    for (const nd of nodes) {
      curveCtx.beginPath();
      curveCtx.arc(nd.x, nd.y, nodeR, 0, Math.PI * 2);
      curveCtx.fillStyle = nd.id === curveSelectedNode ? '#ffffff' : '#cbd5e1';
      curveCtx.fill();
      curveCtx.lineWidth = Math.max(2, 2 * dpr);
      curveCtx.strokeStyle = nd.id === curveSelectedNode ? '#4c8dff' : '#1e293b';
      curveCtx.stroke();
    }

    curveReadout.textContent = `low ${Math.round(cfg.curve.low * 100)}% · high ${Math.round(cfg.curve.high * 100)}%`;
    curveBendSlider.value = String(cfg.curve.bend);
  }

  function curveClientToNorm(clientX, clientY) {
    const r = curveCanvas.getBoundingClientRect();
    const innerCss = Math.max(1, Math.min(r.width, r.height) - CURVE_PAD_CSS * 2);
    const nx = (clientX - r.left - CURVE_PAD_CSS) / innerCss;
    const ny = 1 - (clientY - r.top - CURVE_PAD_CSS) / innerCss;
    return { x: Math.max(0, Math.min(1, nx)), y: Math.max(0, Math.min(1, ny)), rawX: clientX - r.left, rawY: clientY - r.top, r };
  }

  function setCurveNode(nodeId, normX) {
    const cfg = activeBrushConfig();
    const gap = 0.01;
    if (nodeId === 'low') {
      cfg.curve.low = Math.max(0, Math.min(cfg.curve.high - gap, normX));
    } else if (nodeId === 'high') {
      cfg.curve.high = Math.min(1, Math.max(cfg.curve.low + gap, normX));
    }
    renderCurveEditor();
    renderBrushPreview();
  }

  curveCanvas.addEventListener('pointerdown', function (ev) {
    ev.stopPropagation();
    const cfg = activeBrushConfig();
    const pos = curveClientToNorm(ev.clientX, ev.clientY);
    const innerCss = Math.max(1, Math.min(pos.r.width, pos.r.height) - CURVE_PAD_CSS * 2);
    const lowX = CURVE_PAD_CSS + cfg.curve.low * innerCss, lowY = CURVE_PAD_CSS + innerCss;
    const highX = CURVE_PAD_CSS + cfg.curve.high * innerCss, highY = CURVE_PAD_CSS;
    const dLow = Math.hypot(pos.rawX - lowX, pos.rawY - lowY);
    const dHigh = Math.hypot(pos.rawX - highX, pos.rawY - highY);
    // Grab radius 12+ CSS px (or nearest node when clicking near top/bottom edge)
    if (dLow <= 18 && dLow <= dHigh) curveDragNode = 'low';
    else if (dHigh <= 18) curveDragNode = 'high';
    else curveDragNode = pos.y < 0.5 ? 'low' : 'high';
    curveSelectedNode = curveDragNode;
    try { curveCanvas.setPointerCapture(ev.pointerId); } catch (_) {}
    setCurveNode(curveDragNode, pos.x);
    curveCanvas.focus();
  });
  curveCanvas.addEventListener('pointermove', function (ev) {
    if (!curveDragNode) return;
    ev.stopPropagation();
    const pos = curveClientToNorm(ev.clientX, ev.clientY);
    setCurveNode(curveDragNode, pos.x);
  });
  curveCanvas.addEventListener('pointerup', function (ev) {
    if (!curveDragNode) return;
    ev.stopPropagation();
    curveDragNode = null;
  });
  curveCanvas.addEventListener('pointercancel', function () { curveDragNode = null; });
  curveCanvas.addEventListener('keydown', function (ev) {
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
      ev.preventDefault();
      ev.stopPropagation();
      const cfg = activeBrushConfig();
      const step = ev.shiftKey ? 0.05 : 0.01;
      const cur = curveSelectedNode === 'low' ? cfg.curve.low : cfg.curve.high;
      setCurveNode(curveSelectedNode, cur + (ev.key === 'ArrowRight' ? step : -step));
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault(); curveSelectedNode = 'high'; renderCurveEditor();
    } else if (ev.key === 'ArrowDown') {
      ev.preventDefault(); curveSelectedNode = 'low'; renderCurveEditor();
    }
  });

  curveBendSlider.addEventListener('input', function () {
    activeBrushConfig().curve.bend = parseFloat(curveBendSlider.value) || 0;
    renderCurveEditor();
    renderBrushPreview();
  });
  curveResetBtn.addEventListener('click', function () {
    const cfg = activeBrushConfig();
    cfg.curve.low = 0; cfg.curve.high = 1; cfg.curve.bend = 0;
    renderCurveEditor();
    renderBrushPreview();
  });

  // Sync Brush Panel & Brush Settings Panel controls to active brush config
  function syncBrushControls() {
    const cfg = activeBrushConfig();
    brushButtons.forEach(b => b.classList.toggle('active', b.getAttribute('data-brush') === currentBrushId));
    paintModeRow.style.display = currentBrushId === 'eraser' ? 'none' : 'flex';
    brushSizeSlider.value = String(Math.round(cfg.size));
    brushSizeNum.value = String(Math.round(cfg.size));
    const opPct = Math.round(cfg.opacity * 100);
    brushOpSlider.value = String(opPct);
    brushOpNum.value = String(opPct);

    bsTitle.textContent = cfg.label.toUpperCase() + ': SETTINGS';
    const posPct = Math.round((cfg.positionSmoothing || 0) * 100);
    bsPosSmooth.value = String(posPct); bsPosSmoothNum.value = String(posPct);
    const presPct = Math.round((cfg.pressureSmoothing || 0) * 100);
    bsPresSmooth.value = String(presPct); bsPresSmoothNum.value = String(presPct);
    bsTaper.value = String(cfg.taper || 0); bsTaperNum.value = String(cfg.taper || 0);
    bsMinw.value = String(cfg.minWidth || 0); bsMinwNum.value = String(cfg.minWidth || 0);

    // Show ONLY the brush-specific settings that apply to this brush
    bsHardnessRow.style.display = (cfg.id === 'round' || cfg.id === 'eraser') ? 'grid' : 'none';
    if (cfg.id === 'round' || cfg.id === 'eraser') {
      const hp = Math.round((cfg.hardness !== undefined ? cfg.hardness : 1) * 100);
      bsHardness.value = String(hp); bsHardnessNum.value = String(hp);
    }
    bsFlowRow.style.display = cfg.id === 'airbrush' ? 'grid' : 'none';
    bsRateRow.style.display = cfg.id === 'airbrush' ? 'grid' : 'none';
    if (cfg.id === 'airbrush') {
      const fp = Math.round((cfg.flow || 0.04) * 100);
      bsFlow.value = String(fp); bsFlowNum.value = String(fp);
      bsRate.value = String(cfg.rateHz || 60); bsRateNum.value = String(cfg.rateHz || 60);
    }
    bsGrainRow.style.display = cfg.id === 'pencil' ? 'grid' : 'none';
    if (cfg.id === 'pencil') {
      const gp = Math.round((cfg.grain !== undefined ? cfg.grain : 0.45) * 100);
      bsGrain.value = String(gp); bsGrainNum.value = String(gp);
    }

    if (bsBackdrop.classList.contains('open')) {
      syncCurveCanvasSize();
      renderCurveEditor();
      renderBrushPreview();
    }
    updateViewControls();
  }

  function openBrushSettings() {
    bsBackdrop.classList.add('open');
    syncBrushControls();
  }
  function closeBrushSettings() {
    bsBackdrop.classList.remove('open');
  }
  brushSettingsBtn.addEventListener('click', openBrushSettings);
  bsCloseBtn.addEventListener('click', closeBrushSettings);
  // Backdrop catches pointerdown/click outside the settings drawer so closing NEVER paints on the canvas!
  bsBackdrop.addEventListener('pointerdown', function (ev) {
    if (ev.target === bsBackdrop) {
      ev.preventDefault();
      ev.stopPropagation();
      suppressPaintUntilUp = true;
      closeBrushSettings();
    }
  });
  window.addEventListener('pointerup', () => { suppressPaintUntilUp = false; });
  window.addEventListener('pointercancel', () => { suppressPaintUntilUp = false; });
  bsPanel.addEventListener('pointerdown', function (ev) { ev.stopPropagation(); });

  function bindPairedControl(slider, num, onChange) {
    slider.addEventListener('input', function () {
      num.value = slider.value;
      onChange(parseFloat(slider.value));
    });
    num.addEventListener('change', function () {
      const min = parseFloat(slider.min), max = parseFloat(slider.max);
      const val = Math.max(min, Math.min(max, parseFloat(num.value) || 0));
      slider.value = String(val); num.value = String(val);
      onChange(val);
    });
  }

  bindPairedControl(brushSizeSlider, brushSizeNum, v => { activeBrushConfig().size = v; if (bsBackdrop.classList.contains('open')) renderBrushPreview(); updateViewControls(); });
  bindPairedControl(brushOpSlider, brushOpNum, v => { activeBrushConfig().opacity = v / 100; if (bsBackdrop.classList.contains('open')) renderBrushPreview(); });
  bindPairedControl(bsPosSmooth, bsPosSmoothNum, v => { activeBrushConfig().positionSmoothing = v / 100; renderBrushPreview(); });
  bindPairedControl(bsPresSmooth, bsPresSmoothNum, v => { activeBrushConfig().pressureSmoothing = v / 100; renderBrushPreview(); });
  bindPairedControl(bsTaper, bsTaperNum, v => { activeBrushConfig().taper = v; renderBrushPreview(); });
  bindPairedControl(bsMinw, bsMinwNum, v => { activeBrushConfig().minWidth = v; renderBrushPreview(); });
  bindPairedControl(bsHardness, bsHardnessNum, v => { activeBrushConfig().hardness = v / 100; renderBrushPreview(); });
  bindPairedControl(bsFlow, bsFlowNum, v => { activeBrushConfig().flow = v / 100; renderBrushPreview(); });
  bindPairedControl(bsRate, bsRateNum, v => { activeBrushConfig().rateHz = v; renderBrushPreview(); });
  bindPairedControl(bsGrain, bsGrainNum, v => { activeBrushConfig().grain = v / 100; renderBrushPreview(); });

  // ==================== CUSTOM HSV CLASSIC COLOUR PICKER (K1-K9) ====================
  let svDragging = false;
  let hueDragging = false;

  function syncPickerCanvasSizes() {
    const dpr = window.devicePixelRatio || 1;
    const sr = svCanvas.getBoundingClientRect();
    const svSide = Math.max(1, Math.round(Math.min(sr.width || 210, sr.height || 210) * dpr));
    if (svCanvas.width !== svSide || svCanvas.height !== svSide) {
      svCanvas.width = svSide;
      svCanvas.height = svSide;
    }
    const hr = hueCanvas.getBoundingClientRect();
    const hw = Math.max(1, Math.round((hr.width || 22) * dpr));
    const hh = Math.max(1, Math.round((hr.height || 210) * dpr));
    if (hueCanvas.width !== hw || hueCanvas.height !== hh) {
      hueCanvas.width = hw;
      hueCanvas.height = hh;
    }
  }

  const svObserver = new ResizeObserver(function (entries) {
    const entry = entries[0];
    if (!entry) return;
    const box = entry.devicePixelContentBoxSize && entry.devicePixelContentBoxSize[0];
    const side = box
      ? Math.max(1, Math.min(box.inlineSize, box.blockSize))
      : Math.max(1, Math.round(Math.min(entry.contentRect.width, entry.contentRect.height) * (window.devicePixelRatio || 1)));
    if (side > 1 && (svCanvas.width !== side || svCanvas.height !== side)) {
      svCanvas.width = side;
      svCanvas.height = side;
      renderSvSquare();
    }
  });
  try { svObserver.observe(svCanvas, { box: 'device-pixel-content-box' }); }
  catch (_) { svObserver.observe(svCanvas); }

  const hueObserver = new ResizeObserver(function (entries) {
    const entry = entries[0];
    if (!entry) return;
    const box = entry.devicePixelContentBoxSize && entry.devicePixelContentBoxSize[0];
    const dpr = window.devicePixelRatio || 1;
    const hw = box ? Math.max(1, box.inlineSize) : Math.max(1, Math.round(entry.contentRect.width * dpr));
    const hh = box ? Math.max(1, box.blockSize) : Math.max(1, Math.round(entry.contentRect.height * dpr));
    if (hw > 1 && hh > 1 && (hueCanvas.width !== hw || hueCanvas.height !== hh)) {
      hueCanvas.width = hw;
      hueCanvas.height = hh;
      renderHueStrip();
    }
  });
  try { hueObserver.observe(hueCanvas, { box: 'device-pixel-content-box' }); }
  catch (_) { hueObserver.observe(hueCanvas); }

  function renderSvSquare() {
    const w = svCanvas.width, h = svCanvas.height;
    if (w <= 0 || h <= 0) return;
    const pure = Col.hsvToRgb(colourState.fg.h, 1, 1);
    svCtx.fillStyle = `rgb(${pure.r},${pure.g},${pure.b})`;
    svCtx.fillRect(0, 0, w, h);

    // Saturation gradient left (white) -> right (transparent)
    const gWhite = svCtx.createLinearGradient(0, 0, w, 0);
    gWhite.addColorStop(0, 'rgba(255,255,255,1)');
    gWhite.addColorStop(1, 'rgba(255,255,255,0)');
    svCtx.fillStyle = gWhite;
    svCtx.fillRect(0, 0, w, h);

    // Value gradient top (transparent) -> bottom (black)
    const gBlack = svCtx.createLinearGradient(0, 0, 0, h);
    gBlack.addColorStop(0, 'rgba(0,0,0,0)');
    gBlack.addColorStop(1, 'rgba(0,0,0,1)');
    svCtx.fillStyle = gBlack;
    svCtx.fillRect(0, 0, w, h);

    // Reticle at (s, 1-v)
    const dpr = window.devicePixelRatio || 1;
    const cx = colourState.fg.s * (w - 1);
    const cy = (1 - colourState.fg.v) * (h - 1);
    const r = 6 * dpr;
    svCtx.beginPath(); svCtx.arc(cx, cy, r, 0, Math.PI * 2);
    svCtx.lineWidth = Math.max(2, 2 * dpr); svCtx.strokeStyle = '#ffffff'; svCtx.stroke();
    svCtx.beginPath(); svCtx.arc(cx, cy, Math.max(1, r - 1.5 * dpr), 0, Math.PI * 2);
    svCtx.lineWidth = Math.max(1, dpr); svCtx.strokeStyle = '#0f172a'; svCtx.stroke();
  }

  function renderHueStrip() {
    const w = hueCanvas.width, h = hueCanvas.height;
    if (w <= 0 || h <= 0) return;
    const grad = hueCtx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#ff0000');
    grad.addColorStop(1 / 6, '#ffff00');
    grad.addColorStop(2 / 6, '#00ff00');
    grad.addColorStop(3 / 6, '#00ffff');
    grad.addColorStop(4 / 6, '#0000ff');
    grad.addColorStop(5 / 6, '#ff00ff');
    grad.addColorStop(1, '#ff0000');
    hueCtx.fillStyle = grad;
    hueCtx.fillRect(0, 0, w, h);

    const dpr = window.devicePixelRatio || 1;
    const y = (colourState.fg.h / 360) * (h - 1);
    hueCtx.strokeStyle = '#ffffff';
    hueCtx.lineWidth = Math.max(2, 2 * dpr);
    hueCtx.strokeRect(1, y - 3 * dpr, w - 2, 6 * dpr);
    hueCtx.strokeStyle = '#0f172a';
    hueCtx.lineWidth = Math.max(1, dpr);
    hueCtx.strokeRect(0.5, y - 4 * dpr, w - 1, 8 * dpr);
  }

  function renderRecentColours() {
    recentColoursEl.textContent = '';
    for (let i = 0; i < colourState.maxRecent; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'recent-swatch';
      const item = colourState.recent[i];
      if (item) {
        btn.style.background = item.hex;
        btn.title = item.hex;
        btn.setAttribute('aria-label', 'Recent colour ' + item.hex);
        btn.addEventListener('click', () => {
          colourState.setFgRgb(item.r, item.g, item.b);
          syncColourUI();
        });
      } else {
        btn.classList.add('empty');
        btn.disabled = true;
        btn.title = 'Empty recent slot';
      }
      recentColoursEl.appendChild(btn);
    }
  }

  function syncColourUI(skipHexField) {
    syncPickerCanvasSizes();
    const fg = colourState.getFgRgb();
    const fgHex = colourState.getFgHex();
    const bgHex = colourState.getBgHex();
    fgSwatch.style.background = fgHex;
    bgSwatch.style.background = bgHex;
    if (!skipHexField && document.activeElement !== hexInput) {
      hexInput.value = fgHex;
      hexInput.classList.remove('invalid');
    }
    if (document.activeElement !== rgbRInput) rgbRInput.value = String(fg.r);
    if (document.activeElement !== rgbGInput) rgbGInput.value = String(fg.g);
    if (document.activeElement !== rgbBInput) rgbBInput.value = String(fg.b);
    oklchReadout.textContent = 'L ' + colourState.getFgOklchPercent().toFixed(1) + '%';
    renderSvSquare();
    renderHueStrip();
    renderRecentColours();
    if (bsBackdrop.classList.contains('open')) renderBrushPreview();
    updateViewControls();
  }

  function updateSvFromPointer(ev) {
    const r = svCanvas.getBoundingClientRect();
    const s = Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width)));
    const v = Math.max(0, Math.min(1, 1 - (ev.clientY - r.top) / Math.max(1, r.height)));
    colourState.setFgHsv(null, s, v);
    syncColourUI();
  }

  svCanvas.addEventListener('pointerdown', ev => {
    ev.stopPropagation();
    svDragging = true;
    try { svCanvas.setPointerCapture(ev.pointerId); } catch (_) {}
    updateSvFromPointer(ev);
  });
  svCanvas.addEventListener('pointermove', ev => {
    if (!svDragging) return;
    ev.stopPropagation();
    updateSvFromPointer(ev);
  });
  svCanvas.addEventListener('pointerup', ev => { if (svDragging) { ev.stopPropagation(); svDragging = false; } });
  svCanvas.addEventListener('pointercancel', () => { svDragging = false; });

  function updateHueFromPointer(ev) {
    const r = hueCanvas.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (ev.clientY - r.top) / Math.max(1, r.height)));
    colourState.setFgHsv(t >= 1 ? 359.999 : t * 360, null, null);
    syncColourUI();
  }

  hueCanvas.addEventListener('pointerdown', ev => {
    ev.stopPropagation();
    hueDragging = true;
    try { hueCanvas.setPointerCapture(ev.pointerId); } catch (_) {}
    updateHueFromPointer(ev);
  });
  hueCanvas.addEventListener('pointermove', ev => {
    if (!hueDragging) return;
    ev.stopPropagation();
    updateHueFromPointer(ev);
  });
  hueCanvas.addEventListener('pointerup', ev => { if (hueDragging) { ev.stopPropagation(); hueDragging = false; } });
  hueCanvas.addEventListener('pointercancel', () => { hueDragging = false; });

  function swapColours() {
    colourState.swapFgBg();
    syncColourUI();
  }
  swapColourBtn.addEventListener('click', swapColours);
  bgSwatch.addEventListener('click', swapColours);

  hexInput.addEventListener('input', () => {
    const ok = colourState.setFgHex(hexInput.value);
    hexInput.classList.toggle('invalid', !ok);
    if (ok) syncColourUI(true);
  });
  hexInput.addEventListener('change', () => {
    const ok = colourState.setFgHex(hexInput.value);
    if (ok) {
      hexInput.classList.remove('invalid');
      hexInput.value = colourState.getFgHex();
      syncColourUI(true);
    } else {
      hexInput.classList.remove('invalid');
      hexInput.value = colourState.getFgHex();
    }
  });
  hexInput.addEventListener('blur', () => {
    hexInput.classList.remove('invalid');
    hexInput.value = colourState.getFgHex();
  });

  function onRgbFieldChange() {
    const r = Math.max(0, Math.min(255, parseInt(rgbRInput.value, 10) || 0));
    const g = Math.max(0, Math.min(255, parseInt(rgbGInput.value, 10) || 0));
    const b = Math.max(0, Math.min(255, parseInt(rgbBInput.value, 10) || 0));
    colourState.setFgRgb(r, g, b);
    syncColourUI();
  }
  rgbRInput.addEventListener('change', onRgbFieldChange);
  rgbGInput.addEventListener('change', onRgbFieldChange);
  rgbBInput.addEventListener('change', onRgbFieldChange);

  syncColourUI();

  // ==================== DISPLAY & VIEW ====================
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
        syncBrushControls();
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
    noticeTimer = setTimeout(() => { canvasNotice.style.display = 'none'; }, 2400);
    if (highlightLayerId !== undefined && highlightLayerId !== null) {
      const row = layersListEl.querySelector(`[data-layer-id="${highlightLayerId}"]`);
      if (row) { row.classList.add('flash-warn'); setTimeout(() => row.classList.remove('flash-warn'), 800); }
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
      c.width = 40; c.height = 30; c.className = 'layer-thumb';
      thumbCache.set(layer.id, c);
      if (thumbnailsEnabled) H.renderLayerThumbnail(layer, c);
    }
    return c;
  }

  function updateThumbnail(layerId) {
    if (!thumbnailsEnabled) return;
    const layer = doc.getLayerById(layerId);
    if (!layer) return;
    H.renderLayerThumbnail(layer, getOrCreateThumb(layer));
  }

  let dragLayerId = null, dragTargetIndex = null;
  function renderLayersPanel(refreshAllThumbs) {
    layersListEl.innerHTML = '';
    for (let i = doc.layers.length - 1; i >= 0; i--) {
      const layer = doc.layers[i];
      const row = document.createElement('div');
      row.className = 'layer-row' + (layer.id === doc.activeLayerId ? ' selected' : '');
      row.setAttribute('data-layer-id', String(layer.id));
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', layer.id === doc.activeLayerId ? 'true' : 'false');

      const grip = document.createElement('span');
      grip.className = 'layer-grip'; grip.textContent = '≡'; grip.title = 'Drag to reorder layer';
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
        const lb = layersListEl.getBoundingClientRect();
        if (ev.clientX < lb.left - 40 || ev.clientX > lb.right + 40 || ev.clientY < lb.top - 40 || ev.clientY > lb.bottom + 40) {
          dragTargetIndex = null; return;
        }
        for (const r of rows) {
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
        const id = dragLayerId, tgt = dragTargetIndex;
        dragLayerId = null; dragTargetIndex = null;
        layersListEl.querySelectorAll('.layer-row').forEach(r => r.classList.remove('drop-above', 'drop-below'));
        if (tgt !== null && history.reorderLayer(id, tgt)) {
          flushDirtyDocument(); renderLayersPanel(false); updateUndoButtons(); updateViewControls();
        }
      });

      const visBtn = document.createElement('button');
      visBtn.type = 'button'; visBtn.className = 'layer-toggle ' + (layer.visible ? 'on' : 'off-dim');
      visBtn.textContent = layer.visible ? '👁' : '⊘';
      visBtn.setAttribute('aria-label', (layer.visible ? 'Hide layer ' : 'Show layer ') + layer.name);
      visBtn.addEventListener('click', ev => { ev.stopPropagation(); history.setLayerProp(layer.id, 'visible', !layer.visible); flushDirtyDocument(); renderLayersPanel(false); });

      const lockBtn = document.createElement('button');
      lockBtn.type = 'button'; lockBtn.className = 'layer-toggle ' + (layer.locked ? 'on' : 'off-dim');
      lockBtn.textContent = layer.locked ? '🔒' : '🔓';
      lockBtn.setAttribute('aria-label', (layer.locked ? 'Unlock layer ' : 'Lock layer ') + layer.name);
      lockBtn.addEventListener('click', ev => { ev.stopPropagation(); history.setLayerProp(layer.id, 'locked', !layer.locked); renderLayersPanel(false); });

      const alphaBtn = document.createElement('button');
      alphaBtn.type = 'button'; alphaBtn.className = 'layer-toggle ' + (layer.alphaLock ? 'on' : 'off-dim');
      alphaBtn.textContent = layer.alphaLock ? '▣' : '▢';
      alphaBtn.setAttribute('aria-label', (layer.alphaLock ? 'Disable alpha lock on ' : 'Enable alpha lock on ') + layer.name);
      alphaBtn.addEventListener('click', ev => { ev.stopPropagation(); history.setLayerProp(layer.id, 'alphaLock', !layer.alphaLock); renderLayersPanel(false); });

      const thumb = getOrCreateThumb(layer);
      if (refreshAllThumbs && thumbnailsEnabled) H.renderLayerThumbnail(layer, thumb);

      const nameEl = document.createElement('span');
      nameEl.className = 'layer-name'; nameEl.textContent = layer.name; nameEl.title = 'Double-click to rename';
      nameEl.addEventListener('dblclick', ev => {
        ev.stopPropagation();
        const input = document.createElement('input');
        input.type = 'text'; input.className = 'layer-name-input'; input.value = layer.name;
        let done = false;
        function finish(commit) {
          if (done) return; done = true;
          const next = input.value.trim();
          if (commit && next && next !== layer.name) { history.setLayerProp(layer.id, 'name', next); updateViewControls(); }
          renderLayersPanel(false);
        }
        input.addEventListener('keydown', ke => {
          ke.stopPropagation();
          if (ke.key === 'Enter') { ke.preventDefault(); finish(true); }
          else if (ke.key === 'Escape') { ke.preventDefault(); finish(false); }
        });
        input.addEventListener('blur', () => finish(true));
        row.replaceChild(input, nameEl);
        input.focus(); input.select();
      });

      const opEl = document.createElement('span');
      opEl.className = 'layer-op-text'; opEl.textContent = Math.round(layer.opacity * 100) + '%';

      row.addEventListener('click', () => { doc.activeLayerId = layer.id; renderLayersPanel(false); updateViewControls(); });
      row.append(grip, visBtn, lockBtn, alphaBtn, thumb, nameEl, opEl);
      layersListEl.appendChild(row);
    }

    const active = doc.getActiveLayer();
    const pct = active ? Math.round(active.opacity * 100) : 100;
    layerOpSlider.value = String(pct); layerOpNum.value = String(pct);
    layerOpSlider.disabled = !active; layerOpNum.disabled = !active;
    layerDelBtn.disabled = doc.layers.length <= 1;
    updateUndoButtons();
  }

  let opDragStartValue = null;
  layerOpSlider.addEventListener('pointerdown', () => { const a = doc.getActiveLayer(); opDragStartValue = a ? a.opacity : null; });
  layerOpSlider.addEventListener('input', () => {
    const a = doc.getActiveLayer(); if (!a) return;
    if (opDragStartValue === null) opDragStartValue = a.opacity;
    const val = Math.max(0, Math.min(100, parseInt(layerOpSlider.value, 10) || 0));
    a.opacity = val / 100; layerOpNum.value = String(val);
    const ro = layersListEl.querySelector(`[data-layer-id="${a.id}"] .layer-op-text`);
    if (ro) ro.textContent = val + '%';
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    flushDirtyDocument();
  });
  layerOpSlider.addEventListener('change', () => {
    const a = doc.getActiveLayer(); if (!a) return;
    const newOp = Math.max(0, Math.min(100, parseInt(layerOpSlider.value, 10) || 0)) / 100;
    const oldOp = opDragStartValue !== null ? opDragStartValue : a.opacity;
    opDragStartValue = null;
    if (oldOp !== newOp) { history.setLayerProp(a.id, 'opacity', newOp, oldOp); flushDirtyDocument(); renderLayersPanel(false); }
  });
  layerOpNum.addEventListener('change', () => {
    const a = doc.getActiveLayer(); if (!a) return;
    const val = Math.max(0, Math.min(100, parseInt(layerOpNum.value, 10) || 0));
    history.setLayerProp(a.id, 'opacity', val / 100); flushDirtyDocument(); renderLayersPanel(false);
  });

  layerAddBtn.addEventListener('click', () => { const l = history.addLayerAboveActive(); flushDirtyDocument(); updateThumbnail(l.id); renderLayersPanel(false); updateViewControls(); });
  layerDupBtn.addEventListener('click', () => { const l = history.duplicateActiveLayer(); if (!l) return; flushDirtyDocument(); updateThumbnail(l.id); renderLayersPanel(false); updateViewControls(); });
  layerClearBtn.addEventListener('click', () => { const r = history.clearActiveLayer(); if (!r.ok) { showNotice(r.reason, r.layerId); return; } if (r.changed) { flushDirtyDocument(); updateThumbnail(r.layerId); renderLayersPanel(false); } });
  layerDelBtn.addEventListener('click', () => { if (doc.layers.length <= 1) { showNotice('Cannot delete the last remaining layer'); return; } if (history.deleteActiveLayer().ok) { flushDirtyDocument(); renderLayersPanel(false); updateViewControls(); } });

  function doUndo() {
    if (engine.active) return;
    const res = history.undo(); if (!res) return;
    flushDirtyDocument();
    for (const id of res.dirtyLayerIds) updateThumbnail(id);
    renderLayersPanel(false); updateViewControls();
  }
  function doRedo() {
    if (engine.active) return;
    const res = history.redo(); if (!res) return;
    flushDirtyDocument();
    for (const id of res.dirtyLayerIds) updateThumbnail(id);
    renderLayersPanel(false); updateViewControls();
  }
  undoBtn.addEventListener('click', doUndo);
  redoBtn.addEventListener('click', doRedo);

  importBtn.addEventListener('click', () => importFileInput.click());
  importFileInput.addEventListener('change', () => {
    const file = importFileInput.files && importFileInput.files[0]; if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const lay = history.importImageAsLayer(img, file.name.replace(/\.[^.]+$/, '') || 'Imported');
      flushDirtyDocument(); updateThumbnail(lay.id); renderLayersPanel(false); updateViewControls();
    };
    img.onerror = () => { URL.revokeObjectURL(url); showNotice('Could not load image file'); };
    img.src = url; importFileInput.value = '';
  });

  function exportPngBlob(includePaper) {
    return new Promise((resolve, reject) => {
      let target;
      if (includePaper) {
        doc.syncToCanvas(docCtx, scratch256, { x: 0, y: 0, w: doc.width, h: doc.height }, true);
        doc.consumeDirty();
        target = docCanvas;
      } else {
        target = document.createElement('canvas');
        target.width = doc.width; target.height = doc.height;
        const eCtx = target.getContext('2d', { alpha: true });
        doc.syncToCanvas(eCtx, eCtx.createImageData(Doc.CHUNK_SIZE, Doc.CHUNK_SIZE), { x: 0, y: 0, w: doc.width, h: doc.height }, false);
      }
      target.toBlob(b => b ? resolve(b) : reject(new Error('toBlob failed')), 'image/png');
    });
  }
  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  exportBtn.addEventListener('click', ev => { ev.stopPropagation(); exportMenu.classList.toggle('open'); });
  document.addEventListener('click', () => exportMenu.classList.remove('open'));
  exportPaperBtn.addEventListener('click', () => { exportMenu.classList.remove('open'); exportPngBlob(true).then(b => triggerDownload(b, 'painting-on-paper.png')); });
  exportTransBtn.addEventListener('click', () => { exportMenu.classList.remove('open'); exportPngBlob(false).then(b => triggerDownload(b, 'painting-transparent.png')); });

  function renderViewFull() {
    const ctx = display.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#181c22';
    ctx.fillRect(0, 0, viewCanvas.width, viewCanvas.height);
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
    ctx.beginPath(); ctx.rect(bounds.x, bounds.y, bounds.w, bounds.h); ctx.clip();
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
      if (Math.abs(parseFloat(zoomSelect.options[i].value) - view.zoom) < 0.004) { zoomSelect.selectedIndex = i; matched = true; break; }
    }
    if (!matched) {
      let custom = zoomSelect.querySelector('option[data-custom="1"]');
      if (!custom) { custom = document.createElement('option'); custom.setAttribute('data-custom', '1'); zoomSelect.appendChild(custom); }
      custom.value = String(view.zoom); custom.textContent = pctText; zoomSelect.value = custom.value;
    }
    if (document.activeElement !== angleInput) {
      const rounded = Math.abs(view.angleDeg - Math.round(view.angleDeg)) < 1e-4 ? Math.round(view.angleDeg) : Number(view.angleDeg.toFixed(1));
      angleInput.value = rounded + '°';
    }
    flipHBtn.classList.toggle('active', view.flipH);
    flipVBtn.classList.toggle('active', view.flipV);
    if (view.flipH && view.flipV) { mirrorBadge.textContent = 'View mirrored: left to right & top to bottom'; mirrorBadge.style.display = 'block'; }
    else if (view.flipH) { mirrorBadge.textContent = 'View mirrored: left to right'; mirrorBadge.style.display = 'block'; }
    else if (view.flipV) { mirrorBadge.textContent = 'View mirrored: top to bottom'; mirrorBadge.style.display = 'block'; }
    else { mirrorBadge.style.display = 'none'; }

    const cfg = activeBrushConfig();
    const isErasing = currentBrushId === 'eraser' || eraseMode;
    const parts = [pctText, angleInput.value];
    if (view.flipH) parts.push('flipped H');
    if (view.flipV) parts.push('flipped V');
    const active = doc.getActiveLayer();
    parts.push(`${cfg.label} ${Math.round(cfg.size)}px · ${colourState.getFgHex()} (${isErasing ? 'Erasing' : 'Painting'})`);
    parts.push('Layer "' + (active ? active.name : 'none') + '"');
    parts.push('document ' + doc.width + ' × ' + doc.height);
    statusBar.textContent = parts.join(' · ');
  }

  function clearOverlay() {
    pendingOverlayPos = null;
    if (lastOverlayBounds) {
      overlayCtx.clearRect(lastOverlayBounds.x, lastOverlayBounds.y, lastOverlayBounds.w, lastOverlayBounds.h);
      lastOverlayBounds = null;
    }
  }

  function drawOverlayAtView(vx, vy) {
    clearOverlay();
    const cfg = activeBrushConfig();
    const r = Math.max(2, (cfg.size * 0.5) * view.zoom);
    const lw = Math.max(1, window.devicePixelRatio || 1);
    overlayCtx.save();
    overlayCtx.beginPath(); overlayCtx.arc(vx, vy, r, 0, Math.PI * 2);
    overlayCtx.lineWidth = lw; overlayCtx.strokeStyle = 'rgba(255,255,255,0.85)'; overlayCtx.stroke();
    overlayCtx.beginPath(); overlayCtx.arc(vx, vy, Math.max(1, r - lw), 0, Math.PI * 2);
    overlayCtx.strokeStyle = 'rgba(20,24,30,0.85)'; overlayCtx.stroke();
    overlayCtx.restore();
    const pad = Math.ceil(r + lw + 4);
    const bx = Math.max(0, Math.floor(vx - pad)), by = Math.max(0, Math.floor(vy - pad));
    lastOverlayBounds = { x: bx, y: by, w: Math.min(overlayCanvas.width - bx, pad * 2 + 2), h: Math.min(overlayCanvas.height - by, pad * 2 + 2) };
  }

  function sampleFromEvent(ev, isUp) {
    const vPt = display.clientToDoc(ev.clientX, ev.clientY);
    const dPt = view.viewToDoc(vPt.x, vPt.y);
    const angles = U.extractAngles(ev);
    const docAz = view.viewAzimuthToDoc(angles.azimuth);
    const p = ev.pointerType === 'mouse' ? (isUp ? 0 : 0.5) : (Number.isFinite(ev.pressure) ? ev.pressure : 0);
    return {
      x: dPt.x, y: dPt.y, vx: vPt.x, vy: vPt.y,
      pressure: p,
      azimuth: docAz,
      altitude: angles.altitude,
      timeMs: performance.now(),
      eraser: U.isEraser(ev)
    };
  }

  function handlePaintSample(ev, isDown, isUp) {
    const s = sampleFromEvent(ev, isUp);
    if (isDown) {
      const isPenEraserEnd = s.eraser;
      const strokeCfg = isPenEraserEnd ? brushConfigs.eraser : activeBrushConfig();
      const willErase = isPenEraserEnd || strokeCfg.id === 'eraser' || eraseMode;
      const perm = history.checkEditPermission(willErase ? 'erase' : 'paint');
      if (!perm.ok) { showNotice(perm.reason, perm.layerId); return false; }
      if (!willErase) {
        colourState.recordStrokeColor();
        renderRecentColours();
      }
      const pt = engine.begin(s, strokeCfg, { color: colourState.getFgUnit(), erase: willErase });
      lastLiveRawP = pt.smoothedPressure; lastLiveCurvedP = pt.curvedPressure;
    } else if (isUp) {
      const res = engine.end(s, () => history.commitActiveStroke());
      if (res && res.layerId !== null) updateThumbnail(res.layerId);
      updateUndoButtons();
    } else if (engine.active) {
      const pt = engine.move(s);
      if (pt) { lastLiveRawP = pt.smoothedPressure; lastLiveCurvedP = pt.curvedPressure; }
    }
    pendingOverlayPos = { x: s.vx, y: s.vy };
    if (bsBackdrop.classList.contains('open')) pendingCurveDotRedraw = true;
    return true;
  }

  function pickColourAtClient(clientX, clientY) {
    const vPt = display.clientToDoc(clientX, clientY);
    const dPt = view.viewToDoc(vPt.x, vPt.y);
    const px = doc.sampleCompositePixel(Math.floor(dPt.x), Math.floor(dPt.y), true);
    colourState.setFgRgb(px[0], px[1], px[2]);
    syncColourUI();
  }

  function onPointerDown(ev) {
    if (ev.pointerType === 'touch') return;
    if (activePointerId !== null && ev.pointerId !== activePointerId) return;
    if (!U.isInContact(ev)) return;
    try { viewCanvas.setPointerCapture(ev.pointerId); } catch (_) {}
    const vPt = display.clientToDoc(ev.clientX, ev.clientY);
    if (ev.altKey) {
      ev.preventDefault();
      activePointerId = ev.pointerId; activeMode = 'eyedropper';
      pickColourAtClient(ev.clientX, ev.clientY);
      return;
    }
    if (spaceDown || ev.button === 1) {
      activePointerId = ev.pointerId; activeMode = 'pan';
      lastPanViewX = vPt.x; lastPanViewY = vPt.y;
      viewCanvas.classList.add('panning');
      return;
    }
    if (handlePaintSample(ev, true, false)) {
      activePointerId = ev.pointerId; activeMode = 'paint';
    }
  }

  function onPointerMove(ev) {
    if (ev.pointerType === 'touch') return;
    if (activePointerId !== null && ev.pointerId !== activePointerId) return;
    const list = U.getCoalescedOrSelf(ev);
    if (activeMode === 'eyedropper') {
      if (U.isInContact(ev)) pickColourAtClient(ev.clientX, ev.clientY);
      else { activeMode = null; activePointerId = null; }
      return;
    }
    if (activeMode === 'pan') {
      const vPt = display.clientToDoc(ev.clientX, ev.clientY);
      view.panBy(vPt.x - lastPanViewX, vPt.y - lastPanViewY);
      lastPanViewX = vPt.x; lastPanViewY = vPt.y;
      renderViewFull(); updateViewControls();
      return;
    }
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const contact = U.isInContact(s);
      if (activeMode === 'paint') {
        if (contact) handlePaintSample(s, false, false);
        else { handlePaintSample(s, false, true); activeMode = null; activePointerId = null; }
      } else if (contact) {
        if (suppressPaintUntilUp) return;
        if (s.altKey) {
          activePointerId = s.pointerId; activeMode = 'eyedropper';
          pickColourAtClient(s.clientX, s.clientY);
        } else if (spaceDown) {
          activePointerId = s.pointerId; activeMode = 'pan';
          const vp = display.clientToDoc(s.clientX, s.clientY);
          lastPanViewX = vp.x; lastPanViewY = vp.y;
        } else if (handlePaintSample(s, true, false)) {
          activePointerId = s.pointerId; activeMode = 'paint';
        }
      } else {
        const vp = display.clientToDoc(s.clientX, s.clientY);
        pendingOverlayPos = { x: vp.x, y: vp.y };
      }
    }
    // Note: doc.dirtyRect is flushed once per animation frame in rafTick (preventing 200Hz syncToCanvas backlog).
    // If contact ended via a move sample (buttons dropped to 0), commit flushed synchronously above.
    if (activeMode === null && doc.dirtyRect) flushDirtyDocument();
  }

  function onPointerUp(ev) {
    if (ev.pointerType === 'touch') return;
    if (activePointerId !== ev.pointerId) return;
    if (activeMode === 'paint') { handlePaintSample(ev, false, true); flushDirtyDocument(); }
    else if (activeMode === 'pan') viewCanvas.classList.remove('panning');
    activeMode = null; activePointerId = null;
  }

  function onPointerCancel(ev) {
    if (activePointerId !== ev.pointerId) return;
    if (activeMode === 'paint') { engine.cancel(); flushDirtyDocument(); }
    viewCanvas.classList.remove('panning');
    activeMode = null; activePointerId = null;
    clearOverlay();
  }

  viewCanvas.addEventListener('pointerdown', onPointerDown);
  viewCanvas.addEventListener('pointermove', onPointerMove);
  viewCanvas.addEventListener('pointerup', onPointerUp);
  viewCanvas.addEventListener('pointercancel', onPointerCancel);
  viewCanvas.addEventListener('lostpointercapture', ev => { if (activeMode !== null && activePointerId === ev.pointerId) onPointerCancel(ev); });
  viewCanvas.addEventListener('pointerleave', () => { if (activeMode === null) clearOverlay(); });
  viewCanvas.addEventListener('contextmenu', e => e.preventDefault());
  viewCanvas.addEventListener('wheel', ev => {
    ev.preventDefault();
    const vPt = display.clientToDoc(ev.clientX, ev.clientY);
    view.setZoomAbout(view.zoom * Math.pow(1.0015, -ev.deltaY), vPt.x, vPt.y);
    renderViewFull(); updateViewControls();
  }, { passive: false });

  // Animation-frame loop: airbrush clock (T1, M36) + coalesced once-per-frame document flush & cursor overlay
  function rafTick(now) {
    if (engine.active && engine.config && engine.config.id === 'airbrush') {
      engine.advanceAirbrushClock(now);
    }
    if (doc.dirtyRect) flushDirtyDocument();
    if (pendingOverlayPos) {
      drawOverlayAtView(pendingOverlayPos.x, pendingOverlayPos.y);
      pendingOverlayPos = null;
    }
    if (pendingCurveDotRedraw) {
      pendingCurveDotRedraw = false;
      if (bsBackdrop.classList.contains('open')) renderCurveEditor();
    }
    requestAnimationFrame(rafTick);
  }
  requestAnimationFrame(rafTick);

  function viewCenter() { return { x: viewCanvas.width * 0.5, y: viewCanvas.height * 0.5 }; }
  fitBtn.addEventListener('click', () => { view.fitDocument(doc.width, doc.height, viewCanvas.width, viewCanvas.height); renderViewFull(); updateViewControls(); });
  actualBtn.addEventListener('click', () => { view.setActualPixels(viewCanvas.width, viewCanvas.height); renderViewFull(); updateViewControls(); });
  zoomOutBtn.addEventListener('click', () => { const c = viewCenter(); view.stepZoomOut(c.x, c.y); renderViewFull(); updateViewControls(); });
  zoomInBtn.addEventListener('click', () => { const c = viewCenter(); view.stepZoomIn(c.x, c.y); renderViewFull(); updateViewControls(); });
  zoomSelect.addEventListener('change', () => { const z = parseFloat(zoomSelect.value); if (Number.isFinite(z) && z > 0) { const c = viewCenter(); view.setZoomAbout(z, c.x, c.y); renderViewFull(); updateViewControls(); } });
  rotCcwBtn.addEventListener('click', () => { const c = viewCenter(); view.stepRotateAbout(-15, c.x, c.y); renderViewFull(); updateViewControls(); });
  rotCwBtn.addEventListener('click', () => { const c = viewCenter(); view.stepRotateAbout(15, c.x, c.y); renderViewFull(); updateViewControls(); });
  angleInput.addEventListener('change', () => { const v = parseFloat(angleInput.value); if (Number.isFinite(v)) { const c = viewCenter(); view.setAngleAbout(v, c.x, c.y); renderViewFull(); } updateViewControls(); });
  angleInput.addEventListener('dblclick', () => { const c = viewCenter(); view.resetRotationAbout(c.x, c.y); renderViewFull(); updateViewControls(); });
  flipHBtn.addEventListener('click', () => { const c = viewCenter(); view.toggleFlipHAbout(c.x, c.y); renderViewFull(); updateViewControls(); });
  flipVBtn.addEventListener('click', () => { const c = viewCenter(); view.toggleFlipVAbout(c.x, c.y); renderViewFull(); updateViewControls(); });

  brushButtons.forEach(btn => btn.addEventListener('click', () => {
    currentBrushId = btn.getAttribute('data-brush');
    syncBrushControls();
  }));
  paintModeRadios.forEach(r => r.addEventListener('change', () => {
    if (r.checked) { eraseMode = r.value === 'erase'; updateViewControls(); }
  }));

  function isTextFocused() {
    const el = document.activeElement;
    return Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT'));
  }
  function toggleCanvasOnly() { shell.classList.toggle('canvas-only'); }

  window.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') {
      if (bsBackdrop.classList.contains('open')) { ev.preventDefault(); closeBrushSettings(); return; }
      if (dragLayerId !== null) {
        dragLayerId = null; dragTargetIndex = null;
        layersListEl.querySelectorAll('.layer-row').forEach(r => r.classList.remove('drop-above', 'drop-below'));
        return;
      }
    }
    if (ev.key === 'Tab') { if (isTextFocused()) return; ev.preventDefault(); toggleCanvasOnly(); return; }
    if (isTextFocused()) return;
    if (ev.key === 'Alt') { ev.preventDefault(); return; }
    if (ev.code === 'Space') { ev.preventDefault(); spaceDown = true; viewCanvas.classList.add('panning'); return; }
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
    else if (ev.key === 'x' || ev.key === 'X') swapColours();
    else if (ev.key === '[') { activeBrushConfig().size = Math.max(1, activeBrushConfig().size - 2); syncBrushControls(); }
    else if (ev.key === ']') { activeBrushConfig().size = Math.min(200, activeBrushConfig().size + 2); syncBrushControls(); }
  });

  window.addEventListener('beforeunload', ev => {
    if (history && history.hasUnsavedChanges) {
      ev.preventDefault();
      ev.returnValue = '';
    }
  });

  window.addEventListener('keyup', ev => {
    if (ev.code === 'Space') { spaceDown = false; if (activeMode !== 'pan') viewCanvas.classList.remove('panning'); }
  });

  function replaceDocument(newDoc, newHistory) {
    doc = newDoc;
    history = newHistory || new H.HistoryManager(doc);
    engine.setDocument(doc);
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
    function rndByte() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed >>> 24) & 255; }
    for (let y = 0; y < patchH; y++) for (let x = 0; x < patchW; x++) {
      const o = (y * patchW + x) * 4;
      if (x === 0 || y === 0 || x === patchW - 1 || y === patchH - 1) { px[o] = 255; px[o + 1] = 0; px[o + 2] = 255; px[o + 3] = 255; }
      else { px[o] = rndByte(); px[o + 1] = rndByte(); px[o + 2] = rndByte(); px[o + 3] = 255; }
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
      expectedRgbaBase64: (function () { let b = ''; for (let i = 0; i < px.length; i++) b += String.fromCharCode(px[i]); return btoa(b); })()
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
    display, view, engine, brushConfigs, colourState, viewCanvas, overlayCanvas, docCanvas, docCtx, scratch256,
    curveCanvas, previewCanvas, bsBackdrop, canvasNotice,
    svCanvas, hueCanvas, hexInput, swapColourBtn, recentColoursEl,
    getDoc: () => doc,
    getHistory: () => history,
    getBrushId: () => currentBrushId,
    getEraseMode: () => eraseMode,
    activeBrushConfig,
    replaceDocument, renderViewFull, renderViewDirtyDocRect, flushDirtyDocument,
    updateViewControls, renderLayersPanel, updateThumbnail, toggleCanvasOnly,
    exportPngBlob, doUndo, doRedo, openBrushSettings, closeBrushSettings, syncBrushControls, syncColourUI,
    setThumbnailsEnabled: v => { thumbnailsEnabled = Boolean(v); },
    getThumbCanvas: id => thumbCache.get(id) || null,
    setBrush: id => { currentBrushId = id; syncBrushControls(); },
    setEraseMode: v => { eraseMode = Boolean(v); paintModeRadios.forEach(r => r.checked = (r.value === (eraseMode ? 'erase' : 'paint'))); updateViewControls(); },
    setBrushSize: sz => { activeBrushConfig().size = sz; syncBrushControls(); },
    setBrushColor: c => { colourState.setFgRgb(Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)); syncColourUI(); }
  };
  global.__penAppReady = true;
})(window);

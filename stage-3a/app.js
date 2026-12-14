(function (global) {
  'use strict';

  const U = global.PenKernel.pointerUtils;
  const D = global.PenKernel.display;
  const V = global.PenKernel.view;
  const R = global.PenKernel.replay;
  const P = global.PenKernel.pressure;
  const Col = global.PenKernel.colour;
  const B = global.PenKernel.blend;
  const C = global.PenKernel.compositing;
  const PB = global.PenKernel.painterBrush;

  const params = new URLSearchParams(window.location.search);
  const docParam = params.get('doc') || '4000x3000';
  const docMatch = /^(\d+)x(\d+)$/.exec(docParam);
  const INIT_DOC_W = docMatch ? parseInt(docMatch[1], 10) : 4000;
  const INIT_DOC_H = docMatch ? parseInt(docMatch[2], 10) : 3000;

  // DOM refs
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
  const aboutBtn = document.getElementById('about-btn');
  const aboutModal = document.getElementById('about-modal');
  const aboutCloseBtn = document.getElementById('about-close-btn');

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
  const eyedropperRadios = document.querySelectorAll('input[name="eyedropper-mode"]');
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

  // Stage 3A Layers DOM
  const layersListEl = document.getElementById('layers-list');
  const layerAddBtn = document.getElementById('layer-add-btn');
  const layerGroupBtn = document.getElementById('layer-group-btn');
  const layerAdjBtn = document.getElementById('layer-adj-btn');
  const adjMenu = document.getElementById('adj-menu');
  const layerMaskBtn = document.getElementById('layer-mask-btn');
  const layerDupBtn = document.getElementById('layer-dup-btn');
  const layerClearBtn = document.getElementById('layer-clear-btn');
  const layerDelBtn = document.getElementById('layer-del-btn');
  const layerOpSlider = document.getElementById('layer-opacity-slider');
  const layerOpNum = document.getElementById('layer-opacity-num');
  const blendMenuBtn = document.getElementById('blend-menu-btn');
  const blendMenuLabel = document.getElementById('blend-menu-label');
  const blendMenuPopup = document.getElementById('blend-menu-popup');
  const clipToggleBtn = document.getElementById('clip-toggle-btn');
  const targetLayerBtn = document.getElementById('target-layer-btn');
  const targetMaskBtn = document.getElementById('target-mask-btn');
  const maskActionsRow = document.getElementById('mask-actions-row');
  const maskToggleBtn = document.getElementById('mask-toggle-btn');
  const maskApplyBtn = document.getElementById('mask-apply-btn');
  const maskDeleteBtn = document.getElementById('mask-delete-btn');
  const adjInspector = document.getElementById('adj-inspector');

  // Document & Engine
  const docCanvas = document.createElement('canvas');
  docCanvas.width = INIT_DOC_W;
  docCanvas.height = INIT_DOC_H;
  const docCtx = docCanvas.getContext('2d', { alpha: false });
  const scratch256 = docCtx.createImageData(C.CHUNK_SIZE, C.CHUNK_SIZE);

  let doc = new C.CompositingDocument(INIT_DOC_W, INIT_DOC_H, { initialLayers: 3 });
  let history = new C.CompositingHistory(doc);
  const view = new V.ViewTransform();
  const engine = new PB.PainterBrushEngine(doc);
  const brushConfigs = PB.createDefaultBrushConfigs();
  const colourState = new Col.ColourState();

  const thumbCache = new Map();
  const maskThumbCache = new Map();
  let thumbnailsEnabled = true;
  let noticeTimer = null;

  let currentBrushId = 'round';
  let eraseMode = false;
  let eyedropperMode = 'composite'; // 'composite' | 'layer'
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

  // Blend menu hover preview state
  let blendPreviewNodeId = null;
  let blendPreviewOrigMode = null;

  function activeBrushConfig() { return brushConfigs[currentBrushId]; }

  // ==================== STROKE CORPUS BRUSH PREVIEW ====================
  const PREVIEW_W = 240, PREVIEW_H = 68;
  const previewDoc = new C.CompositingDocument(PREVIEW_W, PREVIEW_H, { initialLayers: 1 });
  const previewEngine = new PB.PainterBrushEngine(previewDoc);
  const previewImgData = previewCtx.createImageData(PREVIEW_W, PREVIEW_H);
  const previewStrokeSamples = (function () {
    const scTake = global.PenKernel.strokeCorpusData && global.PenKernel.strokeCorpusData.smoothPressureChange;
    if (scTake) return R.fromStrokeCorpus(scTake, { fitRect: { x: 18, y: 12, w: PREVIEW_W - 36, h: PREVIEW_H - 24 }, preserveAspect: false }).samples;
    return R.synthetic.pressureRamp(18, 34, PREVIEW_W - 18, 34, 60);
  })();

  function renderBrushPreview() {
    const cfg = activeBrushConfig();
    const lay = previewDoc.rootChildren[0];
    lay.pixels.fill(0);
    if (cfg.id === 'eraser') {
      const p = lay.pixels;
      for (let y = 14; y < PREVIEW_H - 14; y++) {
        for (let x = 10; x < PREVIEW_W - 10; x++) {
          const o = (y * PREVIEW_W + x) * 4;
          p[o] = 75; p[o + 1] = 110; p[o + 2] = 170; p[o + 3] = 255;
        }
      }
    }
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

  // ==================== SQUARE PRESSURE CURVE EDITOR ====================
  const CURVE_PAD_CSS = 14;
  let curveSelectedNode = 'low';
  let curveDragNode = null;

  function syncCurveCanvasSize() {
    const r = curveCanvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const side = Math.max(1, Math.round(Math.min(r.width, r.height) * dpr));
    if (curveCanvas.width !== side || curveCanvas.height !== side) { curveCanvas.width = side; curveCanvas.height = side; }
  }
  const curveObserver = new ResizeObserver(entries => {
    const entry = entries[0]; if (!entry) return;
    const box = entry.devicePixelContentBoxSize && entry.devicePixelContentBoxSize[0];
    const side = box ? Math.max(1, Math.min(box.inlineSize, box.blockSize)) : Math.max(1, Math.round(Math.min(entry.contentRect.width, entry.contentRect.height) * (window.devicePixelRatio || 1)));
    if (side > 1 && (curveCanvas.width !== side || curveCanvas.height !== side)) { curveCanvas.width = side; curveCanvas.height = side; renderCurveEditor(); }
  });
  try { curveObserver.observe(curveCanvas, { box: 'device-pixel-content-box' }); } catch (_) { curveObserver.observe(curveCanvas); }

  function renderCurveEditor() {
    const w = curveCanvas.width, h = curveCanvas.height; if (w <= 0 || h <= 0) return;
    const cfg = activeBrushConfig(), dpr = window.devicePixelRatio || 1;
    const pad = Math.round(CURVE_PAD_CSS * dpr), inner = Math.max(1, w - pad * 2);
    const toX = v => pad + v * inner, toY = v => pad + (1 - v) * inner;
    curveCtx.clearRect(0, 0, w, h);
    curveCtx.strokeStyle = '#2f3744'; curveCtx.lineWidth = Math.max(1, dpr); curveCtx.beginPath();
    for (const q of [0, 0.25, 0.5, 0.75, 1]) {
      const gx = Math.round(toX(q)) + 0.5, gy = Math.round(toY(q)) + 0.5;
      curveCtx.moveTo(gx, pad); curveCtx.lineTo(gx, pad + inner);
      curveCtx.moveTo(pad, gy); curveCtx.lineTo(pad + inner, gy);
    }
    curveCtx.stroke();
    curveCtx.strokeStyle = '#475569'; curveCtx.setLineDash([4 * dpr, 4 * dpr]); curveCtx.beginPath();
    curveCtx.moveTo(toX(0), toY(0)); curveCtx.lineTo(toX(1), toY(1)); curveCtx.stroke(); curveCtx.setLineDash([]);
    curveCtx.strokeStyle = '#4c8dff'; curveCtx.lineWidth = Math.max(2, 2 * dpr); curveCtx.beginPath();
    for (let i = 0; i <= 128; i++) {
      const x = i / 128, y = P.applyCurve(x, cfg.curve);
      if (i === 0) curveCtx.moveTo(toX(x), toY(y)); else curveCtx.lineTo(toX(x), toY(y));
    }
    curveCtx.stroke();
    if (lastLiveRawP !== null) {
      curveCtx.beginPath(); curveCtx.arc(toX(lastLiveRawP), toY(P.applyCurve(lastLiveRawP, cfg.curve)), 4 * dpr, 0, Math.PI * 2);
      curveCtx.fillStyle = '#f59e0b'; curveCtx.fill();
    }
    const nodeR = 7 * dpr;
    for (const nd of [{ id: 'low', x: toX(cfg.curve.low), y: toY(0) }, { id: 'high', x: toX(cfg.curve.high), y: toY(1) }]) {
      curveCtx.beginPath(); curveCtx.arc(nd.x, nd.y, nodeR, 0, Math.PI * 2);
      curveCtx.fillStyle = nd.id === curveSelectedNode ? '#ffffff' : '#cbd5e1'; curveCtx.fill();
      curveCtx.lineWidth = Math.max(2, 2 * dpr); curveCtx.strokeStyle = nd.id === curveSelectedNode ? '#4c8dff' : '#1e293b'; curveCtx.stroke();
    }
    curveReadout.textContent = `low ${Math.round(cfg.curve.low * 100)}% · high ${Math.round(cfg.curve.high * 100)}%`;
    curveBendSlider.value = String(cfg.curve.bend);
  }

  function curveClientToNorm(clientX, clientY) {
    const r = curveCanvas.getBoundingClientRect();
    const innerCss = Math.max(1, Math.min(r.width, r.height) - CURVE_PAD_CSS * 2);
    return {
      x: Math.max(0, Math.min(1, (clientX - r.left - CURVE_PAD_CSS) / innerCss)),
      y: Math.max(0, Math.min(1, 1 - (clientY - r.top - CURVE_PAD_CSS) / innerCss)),
      rawX: clientX - r.left, rawY: clientY - r.top, r
    };
  }
  function setCurveNode(nodeId, normX) {
    const cfg = activeBrushConfig();
    if (nodeId === 'low') cfg.curve.low = Math.max(0, Math.min(cfg.curve.high - 0.01, normX));
    else if (nodeId === 'high') cfg.curve.high = Math.min(1, Math.max(cfg.curve.low + 0.01, normX));
    renderCurveEditor(); renderBrushPreview();
  }
  curveCanvas.addEventListener('pointerdown', ev => {
    ev.stopPropagation();
    const cfg = activeBrushConfig(), pos = curveClientToNorm(ev.clientX, ev.clientY);
    const innerCss = Math.max(1, Math.min(pos.r.width, pos.r.height) - CURVE_PAD_CSS * 2);
    const dLow = Math.hypot(pos.rawX - (CURVE_PAD_CSS + cfg.curve.low * innerCss), pos.rawY - (CURVE_PAD_CSS + innerCss));
    const dHigh = Math.hypot(pos.rawX - (CURVE_PAD_CSS + cfg.curve.high * innerCss), pos.rawY - CURVE_PAD_CSS);
    if (dLow <= 18 && dLow <= dHigh) curveDragNode = 'low';
    else if (dHigh <= 18) curveDragNode = 'high';
    else curveDragNode = pos.y < 0.5 ? 'low' : 'high';
    curveSelectedNode = curveDragNode;
    try { curveCanvas.setPointerCapture(ev.pointerId); } catch (_) {}
    setCurveNode(curveDragNode, pos.x); curveCanvas.focus();
  });
  curveCanvas.addEventListener('pointermove', ev => { if (!curveDragNode) return; ev.stopPropagation(); setCurveNode(curveDragNode, curveClientToNorm(ev.clientX, ev.clientY).x); });
  curveCanvas.addEventListener('pointerup', ev => { if (!curveDragNode) return; ev.stopPropagation(); curveDragNode = null; });
  curveCanvas.addEventListener('pointercancel', () => { curveDragNode = null; });
  curveCanvas.addEventListener('keydown', ev => {
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
      ev.preventDefault(); ev.stopPropagation();
      const cfg = activeBrushConfig(), step = ev.shiftKey ? 0.05 : 0.01;
      setCurveNode(curveSelectedNode, (curveSelectedNode === 'low' ? cfg.curve.low : cfg.curve.high) + (ev.key === 'ArrowRight' ? step : -step));
    } else if (ev.key === 'ArrowUp') { ev.preventDefault(); curveSelectedNode = 'high'; renderCurveEditor(); }
    else if (ev.key === 'ArrowDown') { ev.preventDefault(); curveSelectedNode = 'low'; renderCurveEditor(); }
  });
  curveBendSlider.addEventListener('input', () => { activeBrushConfig().curve.bend = parseFloat(curveBendSlider.value) || 0; renderCurveEditor(); renderBrushPreview(); });
  curveResetBtn.addEventListener('click', () => { const c = activeBrushConfig().curve; c.low = 0; c.high = 1; c.bend = 0; renderCurveEditor(); renderBrushPreview(); });

  function syncBrushControls() {
    const cfg = activeBrushConfig();
    brushButtons.forEach(b => b.classList.toggle('active', b.getAttribute('data-brush') === currentBrushId));
    paintModeRow.style.display = currentBrushId === 'eraser' ? 'none' : 'flex';
    brushSizeSlider.value = String(Math.round(cfg.size)); brushSizeNum.value = String(Math.round(cfg.size));
    const opPct = Math.round(cfg.opacity * 100);
    brushOpSlider.value = String(opPct); brushOpNum.value = String(opPct);
    bsTitle.textContent = cfg.label.toUpperCase() + ': SETTINGS';
    bsPosSmooth.value = bsPosSmoothNum.value = String(Math.round((cfg.positionSmoothing || 0) * 100));
    bsPresSmooth.value = bsPresSmoothNum.value = String(Math.round((cfg.pressureSmoothing || 0) * 100));
    bsTaper.value = bsTaperNum.value = String(cfg.taper || 0);
    bsMinw.value = bsMinwNum.value = String(cfg.minWidth || 0);
    bsHardnessRow.style.display = (cfg.id === 'round' || cfg.id === 'eraser') ? 'grid' : 'none';
    if (cfg.id === 'round' || cfg.id === 'eraser') bsHardness.value = bsHardnessNum.value = String(Math.round((cfg.hardness !== undefined ? cfg.hardness : 1) * 100));
    bsFlowRow.style.display = bsRateRow.style.display = cfg.id === 'airbrush' ? 'grid' : 'none';
    if (cfg.id === 'airbrush') { bsFlow.value = bsFlowNum.value = String(Math.round((cfg.flow || 0.04) * 100)); bsRate.value = bsRateNum.value = String(cfg.rateHz || 60); }
    bsGrainRow.style.display = cfg.id === 'pencil' ? 'grid' : 'none';
    if (cfg.id === 'pencil') bsGrain.value = bsGrainNum.value = String(Math.round((cfg.grain !== undefined ? cfg.grain : 0.45) * 100));
    if (bsBackdrop.classList.contains('open')) { syncCurveCanvasSize(); renderCurveEditor(); renderBrushPreview(); }
    updateViewControls();
  }

  function openBrushSettings() { bsBackdrop.classList.add('open'); syncBrushControls(); }
  function closeBrushSettings() { bsBackdrop.classList.remove('open'); }
  brushSettingsBtn.addEventListener('click', openBrushSettings);
  bsCloseBtn.addEventListener('click', closeBrushSettings);
  bsBackdrop.addEventListener('pointerdown', ev => { if (ev.target === bsBackdrop) { ev.preventDefault(); ev.stopPropagation(); suppressPaintUntilUp = true; closeBrushSettings(); } });
  bsPanel.addEventListener('pointerdown', ev => ev.stopPropagation());
  window.addEventListener('pointerup', () => { suppressPaintUntilUp = false; });
  window.addEventListener('pointercancel', () => { suppressPaintUntilUp = false; });

  function bindPairedControl(slider, num, onChange) {
    slider.addEventListener('input', () => { num.value = slider.value; onChange(parseFloat(slider.value)); });
    num.addEventListener('change', () => {
      const val = Math.max(parseFloat(slider.min), Math.min(parseFloat(slider.max), parseFloat(num.value) || 0));
      slider.value = num.value = String(val); onChange(val);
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

  // ==================== CUSTOM HSV COLOUR PICKER ====================
  let svDragging = false, hueDragging = false;
  function syncPickerCanvasSizes() {
    const dpr = window.devicePixelRatio || 1;
    const sr = svCanvas.getBoundingClientRect();
    const svSide = Math.max(1, Math.round(Math.min(sr.width || 210, sr.height || 210) * dpr));
    if (svCanvas.width !== svSide || svCanvas.height !== svSide) { svCanvas.width = svSide; svCanvas.height = svSide; }
    const hr = hueCanvas.getBoundingClientRect();
    const hw = Math.max(1, Math.round((hr.width || 22) * dpr)), hh = Math.max(1, Math.round((hr.height || 210) * dpr));
    if (hueCanvas.width !== hw || hueCanvas.height !== hh) { hueCanvas.width = hw; hueCanvas.height = hh; }
  }
  const svObserver = new ResizeObserver(entries => {
    const e = entries[0]; if (!e) return;
    const box = e.devicePixelContentBoxSize && e.devicePixelContentBoxSize[0];
    const side = box ? Math.max(1, Math.min(box.inlineSize, box.blockSize)) : Math.max(1, Math.round(Math.min(e.contentRect.width, e.contentRect.height) * (window.devicePixelRatio || 1)));
    if (side > 1 && (svCanvas.width !== side || svCanvas.height !== side)) { svCanvas.width = side; svCanvas.height = side; renderSvSquare(); }
  });
  try { svObserver.observe(svCanvas, { box: 'device-pixel-content-box' }); } catch (_) { svObserver.observe(svCanvas); }
  const hueObserver = new ResizeObserver(entries => {
    const e = entries[0]; if (!e) return;
    const box = e.devicePixelContentBoxSize && e.devicePixelContentBoxSize[0];
    const dpr = window.devicePixelRatio || 1;
    const hw = box ? Math.max(1, box.inlineSize) : Math.max(1, Math.round(e.contentRect.width * dpr));
    const hh = box ? Math.max(1, box.blockSize) : Math.max(1, Math.round(e.contentRect.height * dpr));
    if (hw > 1 && hh > 1 && (hueCanvas.width !== hw || hueCanvas.height !== hh)) { hueCanvas.width = hw; hueCanvas.height = hh; renderHueStrip(); }
  });
  try { hueObserver.observe(hueCanvas, { box: 'device-pixel-content-box' }); } catch (_) { hueObserver.observe(hueCanvas); }

  function renderSvSquare() {
    const w = svCanvas.width, h = svCanvas.height; if (w <= 0 || h <= 0) return;
    const pure = Col.hsvToRgb(colourState.fg.h, 1, 1);
    svCtx.fillStyle = `rgb(${pure.r},${pure.g},${pure.b})`; svCtx.fillRect(0, 0, w, h);
    const gW = svCtx.createLinearGradient(0, 0, w, 0); gW.addColorStop(0, '#fff'); gW.addColorStop(1, 'rgba(255,255,255,0)');
    svCtx.fillStyle = gW; svCtx.fillRect(0, 0, w, h);
    const gB = svCtx.createLinearGradient(0, 0, 0, h); gB.addColorStop(0, 'rgba(0,0,0,0)'); gB.addColorStop(1, '#000');
    svCtx.fillStyle = gB; svCtx.fillRect(0, 0, w, h);
    const dpr = window.devicePixelRatio || 1, cx = colourState.fg.s * (w - 1), cy = (1 - colourState.fg.v) * (h - 1), r = 6 * dpr;
    svCtx.beginPath(); svCtx.arc(cx, cy, r, 0, Math.PI * 2); svCtx.lineWidth = Math.max(2, 2 * dpr); svCtx.strokeStyle = '#fff'; svCtx.stroke();
    svCtx.beginPath(); svCtx.arc(cx, cy, Math.max(1, r - 1.5 * dpr), 0, Math.PI * 2); svCtx.lineWidth = Math.max(1, dpr); svCtx.strokeStyle = '#0f172a'; svCtx.stroke();
  }
  function renderHueStrip() {
    const w = hueCanvas.width, h = hueCanvas.height; if (w <= 0 || h <= 0) return;
    const grad = hueCtx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#f00'); grad.addColorStop(1 / 6, '#ff0'); grad.addColorStop(2 / 6, '#0f0');
    grad.addColorStop(3 / 6, '#0ff'); grad.addColorStop(4 / 6, '#00f'); grad.addColorStop(5 / 6, '#f0f'); grad.addColorStop(1, '#f00');
    hueCtx.fillStyle = grad; hueCtx.fillRect(0, 0, w, h);
    const dpr = window.devicePixelRatio || 1, y = (colourState.fg.h / 360) * (h - 1);
    hueCtx.strokeStyle = '#fff'; hueCtx.lineWidth = Math.max(2, 2 * dpr); hueCtx.strokeRect(1, y - 3 * dpr, w - 2, 6 * dpr);
  }
  function renderRecentColours() {
    recentColoursEl.textContent = '';
    for (let i = 0; i < colourState.maxRecent; i++) {
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'recent-swatch';
      const item = colourState.recent[i];
      if (item) { btn.style.background = item.hex; btn.title = item.hex; btn.addEventListener('click', () => { colourState.setFgRgb(item.r, item.g, item.b); syncColourUI(); }); }
      else { btn.classList.add('empty'); btn.disabled = true; }
      recentColoursEl.appendChild(btn);
    }
  }
  function syncColourUI(skipHex) {
    syncPickerCanvasSizes();
    const fg = colourState.getFgRgb(), fgHex = colourState.getFgHex();
    fgSwatch.style.background = fgHex; bgSwatch.style.background = colourState.getBgHex();
    if (!skipHex && document.activeElement !== hexInput) { hexInput.value = fgHex; hexInput.classList.remove('invalid'); }
    if (document.activeElement !== rgbRInput) rgbRInput.value = String(fg.r);
    if (document.activeElement !== rgbGInput) rgbGInput.value = String(fg.g);
    if (document.activeElement !== rgbBInput) rgbBInput.value = String(fg.b);
    oklchReadout.textContent = 'L ' + colourState.getFgOklchPercent().toFixed(1) + '%';
    renderSvSquare(); renderHueStrip(); renderRecentColours();
    if (bsBackdrop.classList.contains('open')) renderBrushPreview();
    updateViewControls();
  }
  function updateSvFromPointer(ev) {
    const r = svCanvas.getBoundingClientRect();
    colourState.setFgHsv(null, Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width))), Math.max(0, Math.min(1, 1 - (ev.clientY - r.top) / Math.max(1, r.height))));
    syncColourUI();
  }
  svCanvas.addEventListener('pointerdown', ev => { ev.stopPropagation(); svDragging = true; try { svCanvas.setPointerCapture(ev.pointerId); } catch (_) {} updateSvFromPointer(ev); });
  svCanvas.addEventListener('pointermove', ev => { if (!svDragging) return; ev.stopPropagation(); updateSvFromPointer(ev); });
  svCanvas.addEventListener('pointerup', ev => { if (svDragging) { ev.stopPropagation(); svDragging = false; } });
  svCanvas.addEventListener('pointercancel', () => { svDragging = false; });
  function updateHueFromPointer(ev) {
    const r = hueCanvas.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (ev.clientY - r.top) / Math.max(1, r.height)));
    colourState.setFgHsv(t >= 1 ? 359.999 : t * 360, null, null); syncColourUI();
  }
  hueCanvas.addEventListener('pointerdown', ev => { ev.stopPropagation(); hueDragging = true; try { hueCanvas.setPointerCapture(ev.pointerId); } catch (_) {} updateHueFromPointer(ev); });
  hueCanvas.addEventListener('pointermove', ev => { if (!hueDragging) return; ev.stopPropagation(); updateHueFromPointer(ev); });
  hueCanvas.addEventListener('pointerup', ev => { if (hueDragging) { ev.stopPropagation(); hueDragging = false; } });
  hueCanvas.addEventListener('pointercancel', () => { hueDragging = false; });
  function swapColours() { colourState.swapFgBg(); syncColourUI(); }
  swapColourBtn.addEventListener('click', swapColours); bgSwatch.addEventListener('click', swapColours);
  hexInput.addEventListener('input', () => { const ok = colourState.setFgHex(hexInput.value); hexInput.classList.toggle('invalid', !ok); if (ok) syncColourUI(true); });
  hexInput.addEventListener('change', () => { colourState.setFgHex(hexInput.value); hexInput.classList.remove('invalid'); hexInput.value = colourState.getFgHex(); syncColourUI(true); });
  hexInput.addEventListener('blur', () => { hexInput.classList.remove('invalid'); hexInput.value = colourState.getFgHex(); });
  function onRgbFieldChange() {
    colourState.setFgRgb(Math.max(0, Math.min(255, parseInt(rgbRInput.value, 10) || 0)), Math.max(0, Math.min(255, parseInt(rgbGInput.value, 10) || 0)), Math.max(0, Math.min(255, parseInt(rgbBInput.value, 10) || 0)));
    syncColourUI();
  }
  rgbRInput.addEventListener('change', onRgbFieldChange); rgbGInput.addEventListener('change', onRgbFieldChange); rgbBInput.addEventListener('change', onRgbFieldChange);

  // ==================== DISPLAY & VIEW ====================
  const display = D.createDisplay(viewCanvas, {
    alpha: false,
    desynchronized: true,
    onResize: function (w, h) {
      if (overlayCanvas.width !== w || overlayCanvas.height !== h) {
        overlayCanvas.width = w; overlayCanvas.height = h; lastOverlayBounds = null;
      }
      if (!initializedView) {
        doc.syncToCanvas(docCtx, scratch256, { x: 0, y: 0, w: doc.width, h: doc.height }, doc.paperVisible);
        doc.consumeDirty();
        view.fitDocument(doc.width, doc.height, w, h);
        initializedView = true;
      } else if (lastViewW > 0 && lastViewH > 0) {
        view.keepCenterOnResize(lastViewW, lastViewH, w, h);
      }
      lastViewW = w; lastViewH = h;
      renderViewFull();
      renderLayersPanel(true);
      syncColourUI();
      updateViewControls();
    }
  });

  function showNotice(msg, flashNodeId) {
    canvasNotice.textContent = msg; canvasNotice.style.display = 'block';
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { canvasNotice.style.display = 'none'; }, 2400);
    if (flashNodeId !== null && flashNodeId !== undefined) {
      const row = layersListEl.querySelector(`[data-layer-id="${flashNodeId}"]`);
      if (row) { row.classList.add('flash-warn'); setTimeout(() => row.classList.remove('flash-warn'), 700); }
    }
  }

  // ==================== THUMBNAILS (DIRECT-BUFFER, <0.3 ms) ====================
  function updateLayerThumb(nodeId) {
    if (!thumbnailsEnabled) return;
    const node = doc.getLayerById(nodeId);
    if (!node) return;
    if (node.kind === 'layer') {
      let c = thumbCache.get(nodeId);
      if (!c) { c = document.createElement('canvas'); c.width = 32; c.height = 24; c.className = 'layer-thumb'; thumbCache.set(nodeId, c); }
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(32, 24);
      const dst = img.data, src = node.pixels, dw = node.width, dh = node.height;
      for (let ty = 0; ty < 24; ty++) {
        const sy = Math.min(dh - 1, Math.floor((ty + 0.5) * dh / 24));
        for (let tx = 0; tx < 32; tx++) {
          const sx = Math.min(dw - 1, Math.floor((tx + 0.5) * dw / 32));
          const so = (sy * dw + sx) * 4, d = (ty * 32 + tx) * 4;
          const a = src[so + 3] / 255, inv = 1 - a;
          const bg = (((tx >> 2) + (ty >> 2)) & 1) === 0 ? 235 : 205;
          dst[d] = Math.round(src[so] + bg * inv); dst[d + 1] = Math.round(src[so + 1] + bg * inv);
          dst[d + 2] = Math.round(src[so + 2] + bg * inv); dst[d + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    }
    if (node.mask) {
      let mc = maskThumbCache.get(nodeId);
      if (!mc) { mc = document.createElement('canvas'); mc.width = 24; mc.height = 24; mc.className = 'mask-thumb'; maskThumbCache.set(nodeId, mc); }
      const mctx = mc.getContext('2d');
      const mimg = mctx.createImageData(24, 24);
      const dst = mimg.data, md = node.mask.data, dw = node.mask.width, dh = node.mask.height;
      for (let ty = 0; ty < 24; ty++) {
        const sy = Math.min(dh - 1, Math.floor((ty + 0.5) * dh / 24));
        for (let tx = 0; tx < 24; tx++) {
          const sx = Math.min(dw - 1, Math.floor((tx + 0.5) * dw / 24));
          const v = md[sy * dw + sx], d = (ty * 24 + tx) * 4;
          dst[d] = v; dst[d + 1] = v; dst[d + 2] = v; dst[d + 3] = 255;
        }
      }
      mctx.putImageData(mimg, 0, 0);
    }
  }

  function updateUndoButtons() {
    undoBtn.disabled = !history.canUndo();
    redoBtn.disabled = !history.canRedo();
  }

  // ==================== BLEND MODE GROUPED MENU WITH LIVE HOVER PREVIEW ====================
  function buildBlendMenuPopup() {
    blendMenuPopup.textContent = '';
    for (let gi = 0; gi < B.BLEND_MODE_GROUPS.length; gi++) {
      if (gi > 0) {
        const sep = document.createElement('div');
        sep.className = 'blend-sep';
        blendMenuPopup.appendChild(sep);
      }
      const grp = B.BLEND_MODE_GROUPS[gi];
      for (let mi = 0; mi < grp.modes.length; mi++) {
        const m = grp.modes[mi];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'blend-opt';
        btn.setAttribute('data-blend-mode', m.id);
        btn.textContent = m.label;
        // Hover with pen or mouse previews live without adding an undo step!
        btn.addEventListener('pointerenter', () => previewBlendMode(m.id));
        btn.addEventListener('mouseover', () => previewBlendMode(m.id));
        btn.addEventListener('click', ev => {
          ev.stopPropagation();
          commitBlendMode(m.id);
        });
        blendMenuPopup.appendChild(btn);
      }
    }
  }
  buildBlendMenuPopup();

  function openBlendMenu() {
    const active = doc.getActiveLayer();
    if (!active || active.kind === 'adjustment' || (active.kind === 'group' && !active.isolated)) return;
    blendPreviewNodeId = active.id;
    blendPreviewOrigMode = active.blendMode;
    blendMenuPopup.querySelectorAll('.blend-opt').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-blend-mode') === active.blendMode);
    });
    blendMenuPopup.classList.add('open');
    blendMenuBtn.setAttribute('aria-expanded', 'true');
  }

  function previewBlendMode(modeId) {
    if (!blendMenuPopup.classList.contains('open') || blendPreviewNodeId === null) return;
    const node = doc.getLayerById(blendPreviewNodeId);
    if (!node || node.blendMode === modeId) return;
    node.blendMode = modeId;
    blendMenuLabel.textContent = B.BLEND_MODE_LABELS[modeId] || modeId;
    doc.invalidateStructure();
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    flushDirtyDocument();
  }

  function cancelBlendMenuPreview() {
    if (!blendMenuPopup.classList.contains('open')) return;
    blendMenuPopup.classList.remove('open');
    blendMenuBtn.setAttribute('aria-expanded', 'false');
    if (blendPreviewNodeId !== null && blendPreviewOrigMode !== null) {
      const node = doc.getLayerById(blendPreviewNodeId);
      if (node && node.blendMode !== blendPreviewOrigMode) {
        node.blendMode = blendPreviewOrigMode;
        doc.invalidateStructure();
        doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
        flushDirtyDocument();
      }
    }
    blendPreviewNodeId = null;
    blendPreviewOrigMode = null;
    renderLayersPanel(false);
  }

  function commitBlendMode(modeId) {
    const nodeId = blendPreviewNodeId !== null ? blendPreviewNodeId : doc.activeLayerId;
    const origMode = blendPreviewOrigMode !== null ? blendPreviewOrigMode : (doc.getLayerById(nodeId) ? doc.getLayerById(nodeId).blendMode : 'normal');
    blendMenuPopup.classList.remove('open');
    blendMenuBtn.setAttribute('aria-expanded', 'false');
    blendPreviewNodeId = null;
    blendPreviewOrigMode = null;
    if (origMode !== modeId) {
      history.setNodeProp(nodeId, 'blendMode', modeId, origMode);
      flushDirtyDocument();
    }
    renderLayersPanel(false);
    updateViewControls();
  }

  blendMenuBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    if (blendMenuPopup.classList.contains('open')) cancelBlendMenuPreview();
    else openBlendMenu();
  });
  blendMenuPopup.addEventListener('pointerleave', () => {
    if (blendPreviewNodeId !== null && blendPreviewOrigMode !== null) {
      previewBlendMode(blendPreviewOrigMode);
    }
  });

  // ==================== ADJUSTMENT INSPECTOR ====================
  let adjDragStartParams = null;

  function renderAdjustmentInspector(node) {
    if (!node || node.kind !== 'adjustment') {
      adjInspector.classList.remove('open');
      adjInspector.textContent = '';
      return;
    }
    adjInspector.classList.add('open');
    adjInspector.textContent = '';
    const title = document.createElement('div');
    title.className = 'adj-title';
    title.textContent = node.adjustType === 'hsl' ? 'Hue / Saturation / Lightness'
      : node.adjustType === 'levels' ? 'Levels' : 'Invert';
    adjInspector.appendChild(title);

    if (node.adjustType === 'invert') {
      const note = document.createElement('div');
      note.style.fontSize = '11px'; note.style.color = 'var(--muted)';
      note.textContent = 'Inverts RGB channels of everything below (or below inside its isolated group).';
      adjInspector.appendChild(note);
      return;
    }

    function addAdjSlider(label, key, min, max, step, fmt) {
      const row = document.createElement('div');
      row.className = 'slider-row';
      const lbl = document.createElement('label'); lbl.textContent = label;
      const sl = document.createElement('input');
      sl.type = 'range'; sl.min = String(min); sl.max = String(max); sl.step = String(step);
      sl.value = String(node.params[key]);
      const valEl = document.createElement('span');
      valEl.style.fontSize = '11px'; valEl.style.textAlign = 'right'; valEl.style.fontFamily = 'ui-monospace,Consolas,monospace';
      valEl.textContent = fmt(node.params[key]);

      sl.addEventListener('pointerdown', () => { adjDragStartParams = Object.assign({}, node.params); });
      sl.addEventListener('input', () => {
        if (!adjDragStartParams) adjDragStartParams = Object.assign({}, node.params);
        const v = parseFloat(sl.value);
        node.params[key] = v;
        if (node.adjustType === 'levels') node._lut = B.buildLevelsLut(node.params);
        valEl.textContent = fmt(v);
        doc.invalidateCache();
        doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
        flushDirtyDocument();
      });
      sl.addEventListener('change', () => {
        const oldP = adjDragStartParams || Object.assign({}, node.params);
        adjDragStartParams = null;
        history.setAdjustmentParams(node.id, Object.assign({}, node.params), oldP);
        flushDirtyDocument();
        updateUndoButtons();
      });
      row.append(lbl, sl, valEl);
      adjInspector.appendChild(row);
    }

    if (node.adjustType === 'hsl') {
      addAdjSlider('Hue', 'hue', -180, 180, 1, v => Math.round(v) + '°');
      addAdjSlider('Sat', 'saturation', -1, 1, 0.02, v => Math.round(v * 100) + '%');
      addAdjSlider('Light', 'lightness', -1, 1, 0.02, v => Math.round(v * 100) + '%');
    } else if (node.adjustType === 'levels') {
      addAdjSlider('In Blk', 'inBlack', 0, 0.95, 0.01, v => v.toFixed(2));
      addAdjSlider('In Wht', 'inWhite', 0.05, 1, 0.01, v => v.toFixed(2));
      addAdjSlider('Gamma', 'gamma', 0.2, 4.0, 0.05, v => v.toFixed(2));
      addAdjSlider('Out Blk', 'outBlack', 0, 1, 0.01, v => v.toFixed(2));
      addAdjSlider('Out Wht', 'outWhite', 0, 1, 0.01, v => v.toFixed(2));
    }
  }

  // ==================== LAYERS TREE PANEL ====================
  let dragNodeId = null;
  let dragTarget = null; // { parentId, index }

  function renderLayersPanel(refreshAllThumbs) {
    layersListEl.textContent = '';

    function appendNodes(list, depth) {
      for (let i = list.length - 1; i >= 0; i--) {
        const node = list[i];
        if (refreshAllThumbs) updateLayerThumb(node.id);
        const isSelected = node.id === doc.activeLayerId;

        const row = document.createElement('div');
        row.className = 'layer-row' + (isSelected ? ' selected' : '');
        row.setAttribute('data-layer-id', String(node.id));
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(isSelected));
        row.style.paddingLeft = (5 + depth * 14 + (node.clipped ? 8 : 0)) + 'px';

        // Grip for drag-and-drop reorder / group nesting
        const grip = document.createElement('span');
        grip.className = 'layer-grip'; grip.textContent = '≡'; grip.title = 'Drag to reorder or drop into group (Esc cancels)';
        grip.addEventListener('pointerdown', ev => {
          ev.stopPropagation();
          dragNodeId = node.id;
          dragTarget = null;
          try { grip.setPointerCapture(ev.pointerId); } catch (_) {}
        });
        grip.addEventListener('pointermove', ev => {
          if (dragNodeId === null) return;
          layersListEl.querySelectorAll('.layer-row').forEach(r => r.classList.remove('drop-above', 'drop-below', 'drop-inside'));
          dragTarget = null;
          const rows = Array.from(layersListEl.querySelectorAll('.layer-row[data-layer-id]'));
          for (const r of rows) {
            const rect = r.getBoundingClientRect();
            if (ev.clientY >= rect.top && ev.clientY <= rect.bottom) {
              const targetId = parseInt(r.getAttribute('data-layer-id'), 10);
              const tInfo = doc.findNodeInfo(targetId);
              if (!tInfo) break;
              const frac = (ev.clientY - rect.top) / Math.max(1, rect.height);
              if (tInfo.node.kind === 'group' && frac > 0.28 && frac < 0.72) {
                r.classList.add('drop-inside');
                dragTarget = { parentId: tInfo.node.id, index: tInfo.node.children.length };
              } else if (frac <= 0.5) {
                r.classList.add('drop-above');
                dragTarget = { parentId: tInfo.parent ? tInfo.parent.id : null, index: tInfo.index + 1 };
              } else {
                r.classList.add('drop-below');
                dragTarget = { parentId: tInfo.parent ? tInfo.parent.id : null, index: tInfo.index };
              }
              break;
            }
          }
        });
        const finishDrag = () => {
          if (dragNodeId === null) return;
          const nid = dragNodeId, tgt = dragTarget;
          dragNodeId = null; dragTarget = null;
          layersListEl.querySelectorAll('.layer-row').forEach(r => r.classList.remove('drop-above', 'drop-below', 'drop-inside'));
          if (tgt) {
            const res = history.moveNode(nid, tgt.parentId, tgt.index);
            if (!res.ok) showNotice(res.reason, nid);
            else { flushDirtyDocument(); renderLayersPanel(false); updateViewControls(); }
          }
        };
        grip.addEventListener('pointerup', finishDrag);
        grip.addEventListener('pointercancel', () => {
          dragNodeId = null; dragTarget = null;
          layersListEl.querySelectorAll('.layer-row').forEach(r => r.classList.remove('drop-above', 'drop-below', 'drop-inside'));
        });

        const visBtn = document.createElement('button');
        visBtn.type = 'button'; visBtn.className = 'layer-toggle ' + (node.visible ? 'on' : 'off-dim');
        visBtn.textContent = node.visible ? '👁' : '⊘';
        visBtn.setAttribute('aria-label', (node.visible ? 'Hide ' : 'Show ') + node.name);
        visBtn.addEventListener('click', ev => { ev.stopPropagation(); history.setNodeProp(node.id, 'visible', !node.visible); flushDirtyDocument(); renderLayersPanel(false); updateViewControls(); });

        const lockBtn = document.createElement('button');
        lockBtn.type = 'button'; lockBtn.className = 'layer-toggle' + (node.locked ? ' on' : '');
        lockBtn.textContent = node.locked ? '🔒' : '🔓';
        lockBtn.setAttribute('aria-label', (node.locked ? 'Unlock ' : 'Lock ') + node.name);
        lockBtn.addEventListener('click', ev => { ev.stopPropagation(); history.setNodeProp(node.id, 'locked', !node.locked); renderLayersPanel(false); });

        row.append(grip, visBtn, lockBtn);

        if (node.kind === 'layer') {
          const alphaBtn = document.createElement('button');
          alphaBtn.type = 'button'; alphaBtn.className = 'layer-toggle' + (node.alphaLock ? ' on' : '');
          alphaBtn.textContent = node.alphaLock ? '▣' : '▢';
          alphaBtn.title = 'Alpha lock (paint only where paint exists)';
          alphaBtn.setAttribute('aria-label', 'Toggle alpha lock on ' + node.name);
          alphaBtn.addEventListener('click', ev => { ev.stopPropagation(); history.setNodeProp(node.id, 'alphaLock', !node.alphaLock); renderLayersPanel(false); });
          row.appendChild(alphaBtn);
        }

        if (node.clipped) {
          const arrow = document.createElement('span'); arrow.className = 'clip-arrow'; arrow.textContent = '↳'; arrow.title = 'Clipped to layer below';
          row.appendChild(arrow);
        }

        if (node.kind === 'group') {
          const colBtn = document.createElement('button');
          colBtn.type = 'button'; colBtn.className = 'layer-toggle';
          colBtn.textContent = node.collapsed ? '▸' : '▾';
          colBtn.title = node.collapsed ? 'Expand group' : 'Collapse group';
          colBtn.addEventListener('click', ev => { ev.stopPropagation(); node.collapsed = !node.collapsed; renderLayersPanel(false); });
          const badge = document.createElement('span'); badge.className = 'node-badge'; badge.textContent = '📁';
          row.append(colBtn, badge);
        } else if (node.kind === 'adjustment') {
          const badge = document.createElement('span'); badge.className = 'node-badge'; badge.textContent = '◑';
          row.appendChild(badge);
        } else {
          let thumb = thumbCache.get(node.id);
          if (!thumb) { updateLayerThumb(node.id); thumb = thumbCache.get(node.id); }
          if (thumb) {
            thumb.classList.toggle('active-target', isSelected && doc.paintTarget === 'layer');
            thumb.onclick = ev => { ev.stopPropagation(); doc.activeLayerId = node.id; doc.paintTarget = 'layer'; renderLayersPanel(false); updateViewControls(); };
            row.appendChild(thumb);
          }
        }

        if (node.mask) {
          let mt = maskThumbCache.get(node.id);
          if (!mt) { updateLayerThumb(node.id); mt = maskThumbCache.get(node.id); }
          if (mt) {
            mt.classList.toggle('active-target', isSelected && doc.paintTarget === 'mask');
            mt.classList.toggle('disabled', !node.mask.enabled);
            mt.title = 'Click to paint on mask · Shift-click to disable/enable mask';
            mt.onclick = ev => {
              ev.stopPropagation();
              if (ev.shiftKey) {
                history.toggleMaskEnabled(node.id);
                flushDirtyDocument();
              } else {
                doc.activeLayerId = node.id;
                doc.paintTarget = 'mask';
              }
              renderLayersPanel(false);
              updateViewControls();
            };
            row.appendChild(mt);
          }
        }

        const mainCol = document.createElement('div'); mainCol.className = 'layer-main';
        const nameEl = document.createElement('span'); nameEl.className = 'layer-name'; nameEl.textContent = node.name;
        nameEl.title = 'Double-click to rename';
        nameEl.addEventListener('dblclick', ev => {
          ev.stopPropagation();
          const input = document.createElement('input'); input.type = 'text'; input.className = 'layer-name-input'; input.value = node.name;
          let done = false;
          function finish(commit) {
            if (done) return; done = true;
            if (commit) { const t = input.value.trim(); if (t && t !== node.name) history.setNodeProp(node.id, 'name', t); }
            renderLayersPanel(false); updateViewControls();
          }
          input.addEventListener('keydown', ke => { ke.stopPropagation(); if (ke.key === 'Enter') { ke.preventDefault(); finish(true); } else if (ke.key === 'Escape') { ke.preventDefault(); finish(false); } });
          input.addEventListener('blur', () => finish(true));
          mainCol.replaceChild(input, nameEl); input.focus(); input.select();
        });

        const subEl = document.createElement('div'); subEl.className = 'layer-sub';
        if (node.kind === 'group') {
          const isoBtn = document.createElement('button');
          isoBtn.type = 'button'; isoBtn.className = 'group-iso-btn';
          isoBtn.textContent = node.isolated ? 'isolated' : 'pass-through';
          isoBtn.title = 'Toggle isolated vs pass-through group compositing';
          isoBtn.addEventListener('click', ev => {
            ev.stopPropagation();
            history.setNodeProp(node.id, 'isolated', !node.isolated);
            flushDirtyDocument(); renderLayersPanel(false); updateViewControls();
          });
          subEl.appendChild(isoBtn);
        }
        const metaTxt = document.createElement('span');
        const modeTxt = node.kind === 'adjustment' ? node.adjustType
          : (node.kind === 'group' && !node.isolated) ? '' : (B.BLEND_MODE_LABELS[node.blendMode] || node.blendMode);
        metaTxt.textContent = (modeTxt ? modeTxt + ' · ' : '') + Math.round(node.opacity * 100) + '%';
        subEl.appendChild(metaTxt);
        mainCol.append(nameEl, subEl);
        row.appendChild(mainCol);

        row.addEventListener('click', () => {
          doc.activeLayerId = node.id;
          if (!node.mask && doc.paintTarget === 'mask') doc.paintTarget = 'layer';
          renderLayersPanel(false); updateViewControls();
        });
        layersListEl.appendChild(row);

        if (node.kind === 'group' && !node.collapsed) {
          appendNodes(node.children, depth + 1);
        }
      }
    }

    appendNodes(doc.rootChildren, 0);

    // Bottom Paper row (non-paintable colour swatch + visibility toggle)
    const paperRow = document.createElement('div');
    paperRow.className = 'layer-row paper-row';
    const pVis = document.createElement('button');
    pVis.type = 'button'; pVis.className = 'layer-toggle ' + (doc.paperVisible ? 'on' : 'off-dim');
    pVis.textContent = doc.paperVisible ? '👁' : '⊘';
    pVis.setAttribute('aria-label', doc.paperVisible ? 'Hide Paper' : 'Show Paper');
    pVis.addEventListener('click', ev => {
      ev.stopPropagation();
      doc.paperVisible = !doc.paperVisible;
      doc.invalidateCache();
      doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
      flushDirtyDocument();
      renderLayersPanel(false);
    });
    const pSw = document.createElement('span');
    pSw.style.cssText = `width:20px;height:16px;border-radius:3px;border:1px solid var(--border);background:rgb(${doc.paperColor.r},${doc.paperColor.g},${doc.paperColor.b});display:inline-block;flex:none;`;
    const pLbl = document.createElement('span'); pLbl.className = 'layer-name'; pLbl.textContent = 'Paper (background)';
    paperRow.append(pVis, pSw, pLbl);
    layersListEl.appendChild(paperRow);

    // Sync controls below layers list
    const active = doc.getActiveLayer();
    const pct = active ? Math.round(active.opacity * 100) : 100;
    layerOpSlider.value = layerOpNum.value = String(pct);
    layerOpSlider.disabled = layerOpNum.disabled = !active;

    const blendSupported = Boolean(active && (active.kind === 'layer' || (active.kind === 'group' && active.isolated)));
    blendMenuBtn.disabled = !blendSupported;
    blendMenuLabel.textContent = !active ? '—'
      : active.kind === 'adjustment' ? 'Adjustment'
      : (active.kind === 'group' && !active.isolated) ? 'Pass-through'
      : (B.BLEND_MODE_LABELS[active.blendMode] || active.blendMode);

    clipToggleBtn.disabled = !active;
    clipToggleBtn.classList.toggle('active', Boolean(active && active.clipped));

    const hasMask = Boolean(active && active.mask);
    targetLayerBtn.classList.toggle('active', doc.paintTarget === 'layer');
    targetMaskBtn.disabled = !hasMask;
    targetMaskBtn.classList.toggle('active', hasMask && doc.paintTarget === 'mask');
    maskActionsRow.classList.toggle('open', hasMask);
    if (hasMask) {
      maskToggleBtn.textContent = active.mask.enabled ? 'Disable' : 'Enable';
      maskApplyBtn.disabled = active.kind !== 'layer';
    }
    renderAdjustmentInspector(active);
    updateUndoButtons();
  }

  // Layer actions
  let opDragStartValue = null;
  layerOpSlider.addEventListener('pointerdown', () => { const a = doc.getActiveLayer(); opDragStartValue = a ? a.opacity : null; });
  layerOpSlider.addEventListener('input', () => {
    const a = doc.getActiveLayer(); if (!a) return;
    if (opDragStartValue === null) opDragStartValue = a.opacity;
    const val = Math.max(0, Math.min(100, parseInt(layerOpSlider.value, 10) || 0));
    a.opacity = val / 100; layerOpNum.value = String(val);
    doc.invalidateStructure(); doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height }); flushDirtyDocument();
  });
  layerOpSlider.addEventListener('change', () => {
    const a = doc.getActiveLayer(); if (!a) return;
    const newOp = Math.max(0, Math.min(100, parseInt(layerOpSlider.value, 10) || 0)) / 100;
    const oldOp = opDragStartValue !== null ? opDragStartValue : a.opacity;
    opDragStartValue = null;
    if (oldOp !== newOp) { history.setNodeProp(a.id, 'opacity', newOp, oldOp); flushDirtyDocument(); renderLayersPanel(false); }
  });
  layerOpNum.addEventListener('change', () => {
    const a = doc.getActiveLayer(); if (!a) return;
    history.setNodeProp(a.id, 'opacity', Math.max(0, Math.min(100, parseInt(layerOpNum.value, 10) || 0)) / 100);
    flushDirtyDocument(); renderLayersPanel(false);
  });

  clipToggleBtn.addEventListener('click', () => {
    const a = doc.getActiveLayer(); if (!a) return;
    history.setNodeProp(a.id, 'clipped', !a.clipped);
    flushDirtyDocument(); renderLayersPanel(false); updateViewControls();
  });
  targetLayerBtn.addEventListener('click', () => { doc.paintTarget = 'layer'; renderLayersPanel(false); updateViewControls(); });
  targetMaskBtn.addEventListener('click', () => { const a = doc.getActiveLayer(); if (a && a.mask) { doc.paintTarget = 'mask'; renderLayersPanel(false); updateViewControls(); } });
  maskToggleBtn.addEventListener('click', () => { const a = doc.getActiveLayer(); if (a && a.mask) { history.toggleMaskEnabled(a.id); flushDirtyDocument(); renderLayersPanel(false); } });
  maskApplyBtn.addEventListener('click', () => { const a = doc.getActiveLayer(); if (a && a.kind === 'layer' && a.mask) { history.applyMaskToLayer(a.id); flushDirtyDocument(); updateLayerThumb(a.id); renderLayersPanel(false); updateViewControls(); } });
  maskDeleteBtn.addEventListener('click', () => { const a = doc.getActiveLayer(); if (a && a.mask) { history.deleteMask(a.id); flushDirtyDocument(); renderLayersPanel(false); updateViewControls(); } });

  layerAddBtn.addEventListener('click', () => { const n = history.addLayerAboveActive(); flushDirtyDocument(); updateLayerThumb(n.id); renderLayersPanel(false); updateViewControls(); });
  layerGroupBtn.addEventListener('click', () => { const g = history.wrapActiveInGroup(); if (!g) return; flushDirtyDocument(); renderLayersPanel(false); updateViewControls(); });
  layerAdjBtn.addEventListener('click', ev => { ev.stopPropagation(); adjMenu.classList.toggle('open'); });
  adjMenu.querySelectorAll('[data-add-adj]').forEach(btn => btn.addEventListener('click', () => {
    adjMenu.classList.remove('open');
    history.addAdjustmentAboveActive(btn.getAttribute('data-add-adj'));
    flushDirtyDocument(); renderLayersPanel(false); updateViewControls();
  }));
  layerMaskBtn.addEventListener('click', () => {
    const a = doc.getActiveLayer(); if (!a) return;
    if (a.mask) { doc.paintTarget = 'mask'; renderLayersPanel(false); updateViewControls(); return; }
    history.addMask(a.id); updateLayerThumb(a.id); flushDirtyDocument(); renderLayersPanel(false); updateViewControls();
  });
  layerDupBtn.addEventListener('click', () => { const n = history.duplicateActiveNode(); if (!n) return; flushDirtyDocument(); renderLayersPanel(true); updateViewControls(); });
  layerClearBtn.addEventListener('click', () => {
    const r = history.clearActive();
    if (!r.ok) { showNotice(r.reason, r.layerId); return; }
    if (r.changed) { flushDirtyDocument(); updateLayerThumb(r.layerId); renderLayersPanel(false); }
  });
  layerDelBtn.addEventListener('click', () => {
    const r = history.deleteNode(doc.activeLayerId);
    if (!r.ok) { showNotice(r.reason); return; }
    flushDirtyDocument(); renderLayersPanel(false); updateViewControls();
  });

  function doUndo() {
    if (engine.active) return;
    const res = history.undo(); if (!res) return;
    flushDirtyDocument();
    for (const id of res.dirtyLayerIds) updateLayerThumb(id);
    renderLayersPanel(false); updateViewControls();
  }
  function doRedo() {
    if (engine.active) return;
    const res = history.redo(); if (!res) return;
    flushDirtyDocument();
    for (const id of res.dirtyLayerIds) updateLayerThumb(id);
    renderLayersPanel(false); updateViewControls();
  }
  undoBtn.addEventListener('click', doUndo);
  redoBtn.addEventListener('click', doRedo);

  // Import & Export
  importBtn.addEventListener('click', () => importFileInput.click());
  importFileInput.addEventListener('change', () => {
    const file = importFileInput.files && importFileInput.files[0]; if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const lay = history.importImageAsLayer(img, file.name.replace(/\.[^.]+$/, '') || 'Imported');
      flushDirtyDocument(); updateLayerThumb(lay.id); renderLayersPanel(false); updateViewControls();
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
        target = document.createElement('canvas'); target.width = doc.width; target.height = doc.height;
        const eCtx = target.getContext('2d', { alpha: true });
        doc.syncToCanvas(eCtx, eCtx.createImageData(C.CHUNK_SIZE, C.CHUNK_SIZE), { x: 0, y: 0, w: doc.width, h: doc.height }, false);
      }
      target.toBlob(b => b ? resolve(b) : reject(new Error('toBlob failed')), 'image/png');
    });
  }
  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  exportBtn.addEventListener('click', ev => { ev.stopPropagation(); exportMenu.classList.toggle('open'); });
  exportPaperBtn.addEventListener('click', () => { exportMenu.classList.remove('open'); exportPngBlob(true).then(b => triggerDownload(b, 'painting-on-paper.png')); });
  exportTransBtn.addEventListener('click', () => { exportMenu.classList.remove('open'); exportPngBlob(false).then(b => triggerDownload(b, 'painting-transparent.png')); });
  aboutBtn.addEventListener('click', ev => { ev.stopPropagation(); aboutModal.classList.toggle('open'); });
  aboutCloseBtn.addEventListener('click', () => aboutModal.classList.remove('open'));
  document.addEventListener('click', () => {
    exportMenu.classList.remove('open');
    adjMenu.classList.remove('open');
    if (blendMenuPopup.classList.contains('open')) cancelBlendMenuPreview();
  });

  // ==================== VIEW RENDERING ====================
  function renderViewFull() {
    const ctx = display.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#181c22'; ctx.fillRect(0, 0, viewCanvas.width, viewCanvas.height);
    const m = view.getMatrix(); ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    const smooth = view.shouldSmooth(); ctx.imageSmoothingEnabled = smooth;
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
    ctx.fillStyle = '#181c22'; ctx.fillRect(bounds.x, bounds.y, bounds.w, bounds.h);
    const m = view.getMatrix(); ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    const smooth = view.shouldSmooth(); ctx.imageSmoothingEnabled = smooth;
    if (smooth) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(docCanvas, 0, 0);
    ctx.restore();
  }

  function flushDirtyDocument() {
    const dirty = doc.consumeDirty();
    if (!dirty) return;
    doc.syncToCanvas(docCtx, scratch256, dirty, doc.paperVisible);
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
    const active = doc.getActiveLayer();
    const targetTxt = doc.paintTarget === 'mask' ? 'MASK' : 'Layer';
    const parts = [pctText, angleInput.value];
    if (view.flipH) parts.push('flipped H');
    if (view.flipV) parts.push('flipped V');
    parts.push(`${cfg.label} ${Math.round(cfg.size)}px · ${colourState.getFgHex()} (${isErasing ? 'Erasing' : 'Painting'} ${targetTxt})`);
    parts.push((active ? `"${active.name}"` : 'none') + (active && active.kind === 'layer' ? ` [${B.BLEND_MODE_LABELS[active.blendMode] || active.blendMode}]` : ''));
    parts.push('doc ' + doc.width + '×' + doc.height);
    statusBar.textContent = parts.join(' · ');
  }

  // ==================== OVERLAY & LIVE INPUT ====================
  function clearOverlay() {
    pendingOverlayPos = null;
    if (lastOverlayBounds) { overlayCtx.clearRect(lastOverlayBounds.x, lastOverlayBounds.y, lastOverlayBounds.w, lastOverlayBounds.h); lastOverlayBounds = null; }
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
    return { x: dPt.x, y: dPt.y, vx: vPt.x, vy: vPt.y, pressure: p, azimuth: docAz, altitude: angles.altitude, timeMs: performance.now(), eraser: U.isEraser(ev) };
  }

  function handlePaintSample(ev, isDown, isUp) {
    const s = sampleFromEvent(ev, isUp);
    if (isDown) {
      const isPenEraserEnd = s.eraser;
      const strokeCfg = isPenEraserEnd ? brushConfigs.eraser : activeBrushConfig();
      const willErase = isPenEraserEnd || strokeCfg.id === 'eraser' || eraseMode;
      const perm = history.checkEditPermission(willErase ? 'erase' : 'paint');
      if (!perm.ok) { showNotice(perm.reason, perm.layerId); return false; }
      if (!willErase && doc.paintTarget === 'layer') { colourState.recordStrokeColor(); renderRecentColours(); }
      const pt = engine.begin(s, strokeCfg, { color: colourState.getFgUnit(), erase: willErase, target: doc.paintTarget });
      lastLiveRawP = pt.smoothedPressure; lastLiveCurvedP = pt.curvedPressure;
    } else if (isUp) {
      const res = engine.end(s, () => history.commitActiveStroke());
      if (res && res.layerId !== null) updateLayerThumb(res.layerId);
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
    const px = eyedropperMode === 'layer'
      ? doc.sampleActiveLayerPixel(Math.floor(dPt.x), Math.floor(dPt.y))
      : doc.sampleCompositePixel(Math.floor(dPt.x), Math.floor(dPt.y), doc.paperVisible);
    if (px) { colourState.setFgRgb(px[0], px[1], px[2]); syncColourUI(); }
  }

  function onPointerDown(ev) {
    if (ev.pointerType === 'touch') return;
    if (activePointerId !== null && ev.pointerId !== activePointerId) return;
    if (!U.isInContact(ev)) return;
    try { viewCanvas.setPointerCapture(ev.pointerId); } catch (_) {}
    const vPt = display.clientToDoc(ev.clientX, ev.clientY);
    if (ev.altKey) {
      ev.preventDefault(); activePointerId = ev.pointerId; activeMode = 'eyedropper';
      pickColourAtClient(ev.clientX, ev.clientY); return;
    }
    if (spaceDown || ev.button === 1) {
      activePointerId = ev.pointerId; activeMode = 'pan'; lastPanViewX = vPt.x; lastPanViewY = vPt.y;
      viewCanvas.classList.add('panning'); return;
    }
    if (handlePaintSample(ev, true, false)) { activePointerId = ev.pointerId; activeMode = 'paint'; }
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
      renderViewFull(); updateViewControls(); return;
    }
    for (let i = 0; i < list.length; i++) {
      const s = list[i], contact = U.isInContact(s);
      if (activeMode === 'paint') {
        if (contact) handlePaintSample(s, false, false);
        else { handlePaintSample(s, false, true); activeMode = null; activePointerId = null; }
      } else if (contact) {
        if (suppressPaintUntilUp) return;
        if (s.altKey) { activePointerId = s.pointerId; activeMode = 'eyedropper'; pickColourAtClient(s.clientX, s.clientY); }
        else if (spaceDown) { activePointerId = s.pointerId; activeMode = 'pan'; const vp = display.clientToDoc(s.clientX, s.clientY); lastPanViewX = vp.x; lastPanViewY = vp.y; }
        else if (handlePaintSample(s, true, false)) { activePointerId = s.pointerId; activeMode = 'paint'; }
      } else {
        const vp = display.clientToDoc(s.clientX, s.clientY);
        pendingOverlayPos = { x: vp.x, y: vp.y };
      }
    }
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
    viewCanvas.classList.remove('panning'); activeMode = null; activePointerId = null; clearOverlay();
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

  function rafTick(now) {
    if (engine.active && engine.config && engine.config.id === 'airbrush') engine.advanceAirbrushClock(now);
    if (doc.dirtyRect) flushDirtyDocument();
    if (pendingOverlayPos) { drawOverlayAtView(pendingOverlayPos.x, pendingOverlayPos.y); pendingOverlayPos = null; }
    if (pendingCurveDotRedraw) { pendingCurveDotRedraw = false; if (bsBackdrop.classList.contains('open')) renderCurveEditor(); }
    requestAnimationFrame(rafTick);
  }
  requestAnimationFrame(rafTick);

  // View & Brush buttons + Shortcuts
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

  brushButtons.forEach(btn => btn.addEventListener('click', () => { currentBrushId = btn.getAttribute('data-brush'); syncBrushControls(); }));
  paintModeRadios.forEach(r => r.addEventListener('change', () => { if (r.checked) { eraseMode = r.value === 'erase'; updateViewControls(); } }));
  eyedropperRadios.forEach(r => r.addEventListener('change', () => { if (r.checked) eyedropperMode = r.value; }));

  function isTextFocused() { const el = document.activeElement; return Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')); }
  function toggleCanvasOnly() { shell.classList.toggle('canvas-only'); }

  window.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') {
      if (blendMenuPopup.classList.contains('open')) { ev.preventDefault(); cancelBlendMenuPreview(); return; }
      if (aboutModal.classList.contains('open')) { ev.preventDefault(); aboutModal.classList.remove('open'); return; }
      if (bsBackdrop.classList.contains('open')) { ev.preventDefault(); closeBrushSettings(); return; }
      if (dragNodeId !== null) { dragNodeId = null; dragTarget = null; layersListEl.querySelectorAll('.layer-row').forEach(r => r.classList.remove('drop-above', 'drop-below', 'drop-inside')); return; }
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
  window.addEventListener('keyup', ev => { if (ev.code === 'Space') { spaceDown = false; if (activeMode !== 'pan') viewCanvas.classList.remove('panning'); } });
  window.addEventListener('beforeunload', ev => { if (history && history.hasUnsavedChanges) { ev.preventDefault(); ev.returnValue = ''; } });

  function replaceDocument(newDoc, newHistory) {
    doc = newDoc;
    history = newHistory || new C.CompositingHistory(doc);
    engine.setDocument(doc);
    thumbCache.clear();
    maskThumbCache.clear();
    docCanvas.width = doc.width;
    docCanvas.height = doc.height;
    doc.syncToCanvas(docCtx, scratch256, { x: 0, y: 0, w: doc.width, h: doc.height }, doc.paperVisible);
    doc.consumeDirty();
    renderViewFull();
    renderLayersPanel(true);
    updateViewControls();
  }

  global.__penAppHasInk = function () {
    let found = false;
    function walk(list) {
      for (let i = 0; i < list.length && !found; i++) {
        const n = list[i];
        if (n.kind === 'layer') {
          for (let j = 3; j < n.pixels.length; j += 4) if (n.pixels[j] > 0) { found = true; break; }
        } else if (n.kind === 'group') walk(n.children);
      }
    }
    walk(doc.rootChildren);
    return found;
  };

  const api = {
    display, view, engine, brushConfigs, colourState, viewCanvas, overlayCanvas, docCanvas, docCtx, scratch256,
    curveCanvas, previewCanvas, bsBackdrop, canvasNotice, svCanvas, hueCanvas,
    blendMenuBtn, blendMenuPopup,
    getDoc: () => doc,
    getHistory: () => history,
    getBrushId: () => currentBrushId,
    getEraseMode: () => eraseMode,
    activeBrushConfig,
    replaceDocument, renderViewFull, renderViewDirtyDocRect, flushDirtyDocument,
    updateViewControls, renderLayersPanel, updateThumbnail: updateLayerThumb, toggleCanvasOnly,
    exportPngBlob, doUndo, doRedo, openBrushSettings, closeBrushSettings, syncBrushControls, syncColourUI,
    openBlendMenu, previewBlendMode, cancelBlendMenuPreview, commitBlendMode,
    setEyedropperMode: m => { eyedropperMode = m; eyedropperRadios.forEach(r => r.checked = (r.value === m)); },
    setThumbnailsEnabled: v => { thumbnailsEnabled = Boolean(v); },
    setBrush: id => { currentBrushId = id; syncBrushControls(); },
    setEraseMode: v => { eraseMode = Boolean(v); paintModeRadios.forEach(r => r.checked = (r.value === (eraseMode ? 'erase' : 'paint'))); updateViewControls(); },
    setBrushSize: sz => { activeBrushConfig().size = sz; syncBrushControls(); },
    setBrushColor: c => { colourState.setFgRgb(Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)); syncColourUI(); }
  };
  global.__stage3App = api;
  global.__stage2App = api; // Compat alias for reusable harness checks (PF8, etc.)
  global.__penAppReady = true;
})(window);

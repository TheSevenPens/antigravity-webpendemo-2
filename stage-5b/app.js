(function (global) {
  'use strict';

  const U = global.PenKernel.pointerUtils;
  const HK = global.PenKernel.hotkeys;
  const D = global.PenKernel.display;
  const V = global.PenKernel.view;
  const R = global.PenKernel.replay;
  const P = global.PenKernel.pressure;
  const Col = global.PenKernel.colour;
  const B = global.PenKernel.blend;
  const C = global.PenKernel.compositing;
  const Dyn = global.PenKernel.dynamics;
  const B3 = global.PenKernel.brush3B;
  const Mods = global.PenKernel.strokeMods;
  const VB = global.PenKernel.vectorBezier;
  const VR = global.PenKernel.vectorRenderer;
  const VE = global.PenKernel.vectorEraser;
  const VS = global.PenKernel.vectorShapes;
  const Ed = global.PenKernel.vectorEditor;
  const Sel = global.PenKernel.selection;
  const Tr = global.PenKernel.transform;
  const Fl = global.PenKernel.fill;
  const Docs = global.PenKernel.documents;
  const Ora = global.PenKernel.openraster;
  const FW = global.PenKernel.fileWorker;
  const Rec = global.PenKernel.recentStore;
  const SC = global.PenKernel.saveController;
  const AS = global.PenKernel.autosave;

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
  const menuNewBtn = document.getElementById('menu-new-btn');
  const menuOpenBtn = document.getElementById('menu-open-btn');
  const menuRecentBtn = document.getElementById('menu-recent-btn');
  const recentSubmenu = document.getElementById('recent-submenu');
  const menuSaveBtn = document.getElementById('menu-save-btn');
  const menuSaveAsBtn = document.getElementById('menu-save-as-btn');
  const menuCloseBtn = document.getElementById('menu-close-btn');
  const openDocFileInput = document.getElementById('open-doc-file');
  const importBtn = document.getElementById('import-btn');
  const importFileInput = document.getElementById('import-file');
  const exportPaperBtn = document.getElementById('export-paper-btn');
  const exportTransBtn = document.getElementById('export-transparent-btn');
  const storageBtn = document.getElementById('storage-btn');
  const aboutBtn = document.getElementById('about-btn');
  const aboutModal = document.getElementById('about-modal');
  const aboutCloseBtn = document.getElementById('about-close-btn');
  const shortcutsBtn = document.getElementById('shortcuts-btn');
  const shortcutsBackdrop = document.getElementById('shortcuts-backdrop');
  const shortcutsModal = document.getElementById('shortcuts-modal');
  const shortcutsCloseBtn = document.getElementById('shortcuts-close-btn');
  const shortcutsSummary = document.getElementById('shortcuts-summary');
  const shortcutsFilter = document.getElementById('shortcuts-filter');
  const shortcutsBody = document.getElementById('shortcuts-body');

  // Stage 4A/4B Tab strip, Empty window & Dialogs DOM
  const tabListEl = document.getElementById('tab-list');
  const tabNewBtn = document.getElementById('tab-new-btn');
  const tabOverflowBtn = document.getElementById('tab-overflow-btn');
  const tabOverflowMenu = document.getElementById('tab-overflow-menu');
  const canvasHost = document.getElementById('canvas-host');
  const emptyOverlay = document.getElementById('empty-window-overlay');
  const emptyNewBtn = document.getElementById('empty-new-btn');
  const emptyOpenBtn = document.getElementById('empty-open-btn');
  const emptyRecentWrap = document.getElementById('empty-recent-wrap');
  const emptyRecentList = document.getElementById('empty-recent-list');
  const layersSectionEl = document.getElementById('layers-section');

  const fmBackdrop = document.getElementById('file-msg-backdrop');
  const fmTitle = document.getElementById('fm-title');
  const fmLead = document.getElementById('fm-lead');
  const fmList = document.getElementById('fm-list');
  const fmCloseBtn = document.getElementById('fm-close-btn');
  const fmOkBtn = document.getElementById('fm-ok-btn');

  const stBackdrop = document.getElementById('storage-backdrop');
  const stSummary = document.getElementById('st-summary');
  const stPersistStatus = document.getElementById('st-persist-status');
  const stPersistBtn = document.getElementById('st-persist-btn');
  const stCloseBtn = document.getElementById('st-close-btn');
  const stOkBtn = document.getElementById('st-ok-btn');

  const recBackdrop = document.getElementById('recovery-backdrop');
  const recListEl = document.getElementById('rec-list');
  const recDiscardBtn = document.getElementById('rec-discard-btn');
  const recRecoverBtn = document.getElementById('rec-recover-btn');
  const recCloseBtn = document.getElementById('rec-close-btn');

  const ndBackdrop = document.getElementById('new-doc-backdrop');
  const ndCloseBtn = document.getElementById('nd-close-btn');
  const ndNameInput = document.getElementById('nd-name');
  const ndPresetSel = document.getElementById('nd-preset');
  const ndWidthInput = document.getElementById('nd-width');
  const ndHeightInput = document.getElementById('nd-height');
  const ndSwapBtn = document.getElementById('nd-swap-btn');
  const ndBgRadios = document.querySelectorAll('input[name="nd-bg"]');
  const ndBgColorInput = document.getElementById('nd-bg-color');
  const ndErrorEl = document.getElementById('nd-error');
  const ndMemInfoEl = document.getElementById('nd-mem-info');
  const ndCancelBtn = document.getElementById('nd-cancel-btn');
  const ndCreateBtn = document.getElementById('nd-create-btn');

  const cdBackdrop = document.getElementById('close-doc-backdrop');
  const cdCloseBtn = document.getElementById('cd-close-btn');
  const cdMessageEl = document.getElementById('cd-message');
  const cdDontSaveBtn = document.getElementById('cd-dont-save-btn');
  const cdCancelBtn = document.getElementById('cd-cancel-btn');
  const cdSaveBtn = document.getElementById('cd-save-btn');

  const tsBackdrop = document.getElementById('tr-switch-backdrop');
  const tsCloseBtn = document.getElementById('ts-close-btn');
  const tsDiscardBtn = document.getElementById('ts-discard-btn');
  const tsStayBtn = document.getElementById('ts-stay-btn');
  const tsApplyBtn = document.getElementById('ts-apply-btn');

  // Main menu bar DOM
  const menuBarItems = Array.from(document.querySelectorAll('.menu-bar-item'));
  const menuClearBtn = document.getElementById('menu-clear-btn');
  const menuTransformBtn = document.getElementById('menu-transform-btn');
  const menuLayerAddBtn = document.getElementById('menu-layer-add-btn');
  const menuLayerVecBtn = document.getElementById('menu-layer-vec-btn');
  const menuLayerGroupBtn = document.getElementById('menu-layer-group-btn');
  const menuLayerDupBtn = document.getElementById('menu-layer-dup-btn');
  const menuLayerMergeBtn = document.getElementById('menu-layer-merge-btn');
  const menuLayerMaskBtn = document.getElementById('menu-layer-mask-btn');
  const layerCtxMenu = document.getElementById('layer-ctx-menu');
  const menuLayerClipBtn = document.getElementById('menu-layer-clip-btn');
  const menuLayerClipChk = document.getElementById('menu-layer-clip-chk');
  const menuLayerRefBtn = document.getElementById('menu-layer-ref-btn');
  const menuLayerRefChk = document.getElementById('menu-layer-ref-chk');
  const menuLayerRastBtn = document.getElementById('menu-layer-rast-btn');
  const menuLayerDelBtn = document.getElementById('menu-layer-del-btn');
  const menuViewPathsBtn = document.getElementById('menu-view-paths-btn');
  const menuViewPathsChk = document.getElementById('menu-view-paths-chk');
  const menuViewPathsSettingsBtn = document.getElementById('menu-view-paths-settings-btn');
  const menuThemeBtns = document.querySelectorAll('[data-theme-pref]');
  const menuThemeChks = {
    system: document.getElementById('menu-theme-system-chk'),
    light: document.getElementById('menu-theme-light-chk'),
    dark: document.getElementById('menu-theme-dark-chk')
  };

  // ==================== THEME (SYSTEM / LIGHT / DARK) ====================
  const THEME_STORAGE_KEY = 'pen-web-app-theme-v1';
  const themeMediaQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  let themePreference = 'system';
  let canvasSurroundColor = '#181c22';

  function loadThemePreference() {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'system' || saved === 'light' || saved === 'dark') return saved;
    } catch (_) {}
    return 'system';
  }

  function resolveTheme(pref) {
    if (pref === 'light' || pref === 'dark') return pref;
    return (themeMediaQuery && !themeMediaQuery.matches) ? 'light' : 'dark';
  }

  function syncThemeMenuChecks() {
    if (menuThemeChks.system) menuThemeChks.system.textContent = themePreference === 'system' ? '✓' : '';
    if (menuThemeChks.light) menuThemeChks.light.textContent = themePreference === 'light' ? '✓' : '';
    if (menuThemeChks.dark) menuThemeChks.dark.textContent = themePreference === 'dark' ? '✓' : '';
  }

  function applyTheme(pref, persist, rerender) {
    if (pref === 'system' || pref === 'light' || pref === 'dark') themePreference = pref;
    if (persist) {
      try { window.localStorage.setItem(THEME_STORAGE_KEY, themePreference); } catch (_) {}
    }
    const resolved = resolveTheme(themePreference);
    document.documentElement.setAttribute('data-theme', resolved);
    canvasSurroundColor = resolved === 'light' ? '#d4dbe4' : '#181c22';
    syncThemeMenuChecks();
    if (rerender !== false) {
      try { renderViewFull(); } catch (_) {}
    }
  }

  menuThemeBtns.forEach(btn => btn.addEventListener('click', () => {
    const pref = btn.getAttribute('data-theme-pref');
    applyTheme(pref, true, true);
  }));
  if (themeMediaQuery) {
    const onSystemThemeChange = () => { if (themePreference === 'system') applyTheme('system', false, true); };
    if (typeof themeMediaQuery.addEventListener === 'function') themeMediaQuery.addEventListener('change', onSystemThemeChange);
    else if (typeof themeMediaQuery.addListener === 'function') themeMediaQuery.addListener(onSystemThemeChange);
  }
  applyTheme(loadThemePreference(), false, false);
  const layerAddVecBtn = document.getElementById('layer-add-vec-btn');
  const vecEraserOpts = document.getElementById('vec-eraser-opts');
  const vecEraserModeRadios = document.querySelectorAll('input[name="vec-eraser-mode"]');
  const vecEraserScopeRow = document.getElementById('vec-eraser-scope-row');
  const vecEraserScopeSel = document.getElementById('vec-eraser-scope-sel');
  const vpathBackdrop = document.getElementById('vpath-backdrop');
  const vpathCloseBtn = document.getElementById('vpath-close-btn');
  const vpathOkBtn = document.getElementById('vpath-ok-btn');
  const vpathShowCb = document.getElementById('vpath-show-cb');
  const vpathColorInput = document.getElementById('vpath-color-input');
  const vpathColorResetBtn = document.getElementById('vpath-color-reset-btn');
  const vpathScopeRadios = document.querySelectorAll('input[name="vpath-scope"]');
  const vrastBackdrop = document.getElementById('vrast-backdrop');
  const vrastCloseBtn = document.getElementById('vrast-close-btn');
  const vrastCancelBtn = document.getElementById('vrast-cancel-btn');
  const vrastOkBtn = document.getElementById('vrast-ok-btn');
  const vrastMsg = document.getElementById('vrast-msg');

  // Stage 5B Tool Options DOM
  const optShape = document.getElementById('opt-shape');
  const optObject = document.getElementById('opt-object');
  const optPoints = document.getElementById('opt-points');
  const optConnect = document.getElementById('opt-connect');
  const shapeKindBtns = document.querySelectorAll('[data-shape-kind]');
  const shapePolyCloseRow = document.getElementById('shape-poly-close-row');
  const shapePolyClosedCb = document.getElementById('shape-poly-closed-cb');
  const objDragRadios = document.querySelectorAll('input[name="obj-drag-mode"]');
  const objSelCountEl = document.getElementById('obj-sel-count');
  const objScaleWidthCb = document.getElementById('obj-scale-width-cb');
  const objBrushSel = document.getElementById('obj-brush-sel');
  const objSizeSlider = document.getElementById('obj-size-slider');
  const objSizeNum = document.getElementById('obj-size-num');
  const objOpSlider = document.getElementById('obj-op-slider');
  const objOpNum = document.getElementById('obj-op-num');
  const objApplyColorBtn = document.getElementById('obj-apply-color-btn');
  const objTransformBtn = document.getElementById('obj-transform-btn');
  const objSimplifyTol = document.getElementById('obj-simplify-tol');
  const objSimplifyBtn = document.getElementById('obj-simplify-btn');
  const objCopyBtn = document.getElementById('obj-copy-btn');
  const objPasteBtn = document.getElementById('obj-paste-btn');
  const objDeleteBtn = document.getElementById('obj-delete-btn');
  const cpModeRadios = document.querySelectorAll('input[name="cp-mode"]');
  const cpEndsStatusEl = document.getElementById('cp-ends-status');
  const cpConnectBtn = document.getElementById('cp-connect-btn');
  const fillVecPathCb = document.getElementById('fill-vecpath-cb');
  const fillIncVecCb = document.getElementById('fill-incvec-cb');
  const fillIncVecRow = document.getElementById('fill-incvec-row');
  const menuNextDocBtn = document.getElementById('menu-next-doc-btn');
  const menuPrevDocBtn = document.getElementById('menu-prev-doc-btn');
  const menuLayerAdjBtns = document.querySelectorAll('[data-menu-adj]');
  const selAntsLabel = document.getElementById('sel-ants-label');
  const menuFitBtn = document.getElementById('menu-fit-btn');
  const menuActualBtn = document.getElementById('menu-actual-btn');
  const menuZoomInBtn = document.getElementById('menu-zoom-in-btn');
  const menuZoomOutBtn = document.getElementById('menu-zoom-out-btn');
  const menuRotCcwBtn = document.getElementById('menu-rot-ccw-btn');
  const menuRotCwBtn = document.getElementById('menu-rot-cw-btn');
  const menuRotResetBtn = document.getElementById('menu-rot-reset-btn');
  const menuFlipHBtn = document.getElementById('menu-flip-h-btn');
  const menuFlipVBtn = document.getElementById('menu-flip-v-btn');
  const menuFlipHChk = document.getElementById('menu-flip-h-chk');
  const menuFlipVChk = document.getElementById('menu-flip-v-chk');
  const menuCanvasOnlyBtn = document.getElementById('menu-canvas-only-btn');
  const menuCanvasOnlyChk = document.getElementById('menu-canvas-only-chk');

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
  const paintModeBtns = document.querySelectorAll('.paint-mode-btn');
  const eyedropperRadios = document.querySelectorAll('input[name="eyedropper-mode"]');
  const brushPromotedList = document.getElementById('brush-promoted-list');
  const brushSettingsBtn = document.getElementById('brush-settings-btn');

  const bsBackdrop = document.getElementById('brush-settings-backdrop');
  const bsPanel = document.getElementById('brush-settings-panel');
  const bsTitle = document.getElementById('bs-title');
  const bsResetBtn = document.getElementById('bs-reset-btn');
  const bsCloseBtn = document.getElementById('bs-close-btn');
  const previewCanvas = document.getElementById('brush-preview-canvas');
  const previewCtx = previewCanvas.getContext('2d');
  const bsCatBtns = document.querySelectorAll('[data-bs-cat]');
  const bsCatSections = document.querySelectorAll('[data-bs-section]');
  const dynBtns = document.querySelectorAll('[data-dyn-setting]');
  const dynEditorBox = document.getElementById('dyn-editor-box');
  const dynEditorTitle = document.getElementById('dyn-editor-title');
  const dynEditorClose = document.getElementById('dyn-editor-close');
  const dynInputsGrid = document.getElementById('dyn-inputs-grid');
  const dynCurveSection = document.getElementById('dyn-curve-section');
  const curveInputLabel = document.getElementById('curve-input-label');
  const curveCanvas = document.getElementById('curve-canvas');
  const curveCtx = curveCanvas.getContext('2d');
  const curveReadout = document.getElementById('curve-readout');
  const curveBendSlider = document.getElementById('curve-bend-slider');
  const curveResetBtn = document.getElementById('curve-reset-btn');

  const bsSize = document.getElementById('bs-size');
  const bsSizeNum = document.getElementById('bs-size-num');
  const bsOpacity = document.getElementById('bs-opacity');
  const bsOpacityNum = document.getElementById('bs-opacity-num');
  const bsFlow = document.getElementById('bs-flow');
  const bsFlowNum = document.getElementById('bs-flow-num');
  const bsHardness = document.getElementById('bs-hardness');
  const bsHardnessNum = document.getElementById('bs-hardness-num');
  const bsSpacing = document.getElementById('bs-spacing');
  const bsSpacingNum = document.getElementById('bs-spacing-num');
  const bsMinw = document.getElementById('bs-minw');
  const bsMinwNum = document.getElementById('bs-minw-num');
  const bsAirbrushTimedRow = document.getElementById('bs-airbrush-timed-row');
  const bsAirbrushTimed = document.getElementById('bs-airbrush-timed');
  const bsRateRow = document.getElementById('bs-rate-row');
  const bsRate = document.getElementById('bs-rate');
  const bsRateNum = document.getElementById('bs-rate-num');

  const bsTipBtns = document.querySelectorAll('[data-tip]');
  const bsAngleMode = document.getElementById('bs-angle-mode');
  const bsAngle = document.getElementById('bs-angle');
  const bsAngleNum = document.getElementById('bs-angle-num');
  const bsScatter = document.getElementById('bs-scatter');
  const bsScatterNum = document.getElementById('bs-scatter-num');

  const bsTexBtns = document.querySelectorAll('[data-tex]');
  const bsTexStr = document.getElementById('bs-tex-str');
  const bsTexStrNum = document.getElementById('bs-tex-str-num');
  const bsTexScale = document.getElementById('bs-tex-scale');
  const bsTexScaleNum = document.getElementById('bs-tex-scale-num');

  const bsPosSmooth = document.getElementById('bs-pos-smooth');
  const bsPosSmoothNum = document.getElementById('bs-pos-smooth-num');
  const bsPresSmooth = document.getElementById('bs-pres-smooth');
  const bsPresSmoothNum = document.getElementById('bs-pres-smooth-num');
  const bsTaper = document.getElementById('bs-taper');
  const bsTaperNum = document.getElementById('bs-taper-num');

  const bsStrength = document.getElementById('bs-strength');
  const bsStrengthNum = document.getElementById('bs-strength-num');
  const bsLength = document.getElementById('bs-length');
  const bsLengthNum = document.getElementById('bs-length-num');
  const bsColorRate = document.getElementById('bs-color-rate');
  const bsColorRateNum = document.getElementById('bs-color-rate-num');
  const bsSampleAll = document.getElementById('bs-sample-all');

  const bsStabLen = document.getElementById('bs-stab-len');
  const bsStabLenNum = document.getElementById('bs-stab-len-num');
  const bsStabCatchup = document.getElementById('bs-stab-catchup');

  const bsSymMode = document.getElementById('bs-sym-mode');
  const bsSymRadial = document.getElementById('bs-sym-radial');
  const bsSymRadialNum = document.getElementById('bs-sym-radial-num');
  const bsSymCenterBtn = document.getElementById('bs-sym-center-btn');

  const fgSwatch = document.getElementById('fg-swatch');
  const bgSwatch = document.getElementById('bg-swatch');
  const swapColourBtn = document.getElementById('swap-colour-btn');
  const hexInput = document.getElementById('hex-input');
  const oklchReadout = document.getElementById('oklch-readout');
  const svCanvas = document.getElementById('sv-canvas');
  const svCtx = svCanvas.getContext('2d');
  const rgbRInput = document.getElementById('rgb-r-input');
  const rgbGInput = document.getElementById('rgb-g-input');
  const rgbBInput = document.getElementById('rgb-b-input');
  const recentColoursEl = document.getElementById('recent-colours');
  const favDragGhost = document.getElementById('fav-drag-ghost');
  const favCtxMenu = document.getElementById('fav-ctx-menu');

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

  // Stage 3C Tool / Options / Selection / Fill / Transform DOM
  const toolGroupBtns = document.querySelectorAll('[data-tool-group]');
  const toolButtons = document.querySelectorAll('[data-tool]');
  const toolOptionsTitle = document.getElementById('tool-options-title');
  const transformBtn = document.getElementById('transform-btn');
  const selectMenuBtn = document.getElementById('select-menu-btn');
  const selectMenu = document.getElementById('select-menu');
  const selAllBtn = document.getElementById('sel-all-btn');
  const selNoneBtn = document.getElementById('sel-none-btn');
  const selReselectBtn = document.getElementById('sel-reselect-btn');
  const selInvertBtn = document.getElementById('sel-invert-btn');
  const selGrowBtn = document.getElementById('sel-grow-btn');
  const selShrinkBtn = document.getElementById('sel-shrink-btn');
  const selFeatherBtn = document.getElementById('sel-feather-btn');
  const selAntsBtn = document.getElementById('sel-ants-btn');
  const editCutBtn = document.getElementById('edit-cut-btn');
  const editCopyBtn = document.getElementById('edit-copy-btn');
  const editPasteBtn = document.getElementById('edit-paste-btn');

  const optBrush = document.getElementById('opt-brush');
  const optSelect = document.getElementById('opt-select');
  const optWandExtra = document.getElementById('opt-wand-extra');
  const optFill = document.getElementById('opt-fill');
  const optEyedropper = document.getElementById('opt-eyedropper');
  const optTransform = document.getElementById('opt-transform');
  const selModeBtns = document.querySelectorAll('[data-sel-mode]');
  const selAaCb = document.getElementById('sel-aa-cb');
  const selFeatherNum = document.getElementById('sel-feather-num');
  const wandTolNum = document.getElementById('wand-tol-num');
  const wandContigCb = document.getElementById('wand-contig-cb');
  const wandSampleSel = document.getElementById('wand-sample-sel');

  const fillSampleSel = document.getElementById('fill-sample-sel');
  const fillTolNum = document.getElementById('fill-tol-num');
  const fillGapCb = document.getElementById('fill-gap-cb');
  const fillGapNum = document.getElementById('fill-gap-num');
  const fillExpandNum = document.getElementById('fill-expand-num');
  const fillAaCb = document.getElementById('fill-aa-cb');

  const trResampleSel = document.getElementById('tr-resample-sel');
  const trXNum = document.getElementById('tr-x-num');
  const trYNum = document.getElementById('tr-y-num');
  const trSxNum = document.getElementById('tr-sx-num');
  const trSyNum = document.getElementById('tr-sy-num');
  const trAngNum = document.getElementById('tr-ang-num');
  const trPropCb = document.getElementById('tr-prop-cb');
  const trSnapCb = document.getElementById('tr-snap-cb');
  const trFlipHBtn = document.getElementById('tr-fliph-btn');
  const trFlipVBtn = document.getElementById('tr-flipv-btn');
  const trClipWarn = document.getElementById('tr-clip-warn');
  const trApplyBtn = document.getElementById('tr-apply-btn');
  const trCancelBtn = document.getElementById('tr-cancel-btn');

  // Document Manager & Shared Offscreen Composite Canvas (1 docCanvas shared by front document!)
  const docCanvas = document.createElement('canvas');
  docCanvas.width = INIT_DOC_W;
  docCanvas.height = INIT_DOC_H;
  const docCtx = docCanvas.getContext('2d', { alpha: false });
  const scratch256 = docCtx.createImageData(C.CHUNK_SIZE, C.CHUNK_SIZE);

  const docManager = new Docs.DocumentManager({
    maxMemoryBytes: Docs.DEFAULT_MAX_MEMORY_BYTES,
    maxUndoBytes: Docs.DEFAULT_MAX_UNDO_BYTES
  });
  const initRes = docManager.createDocument({
    width: INIT_DOC_W,
    height: INIT_DOC_H,
    initialLayers: 3,
    background: 'white',
    name: 'Untitled 1'
  });
  let activeSession = initRes.session;
  let doc = activeSession.doc;
  let history = activeSession.history;
  let view = activeSession.view;
  let selection = activeSession.selection;
  let transform = activeSession.transform;
  let thumbCache = activeSession.thumbCache;
  let maskThumbCache = activeSession.maskThumbCache;
  let clipboard = null; // App-level shared clipboard across all open documents!

  // Stage 3C Tool State (App-level: shared across all documents!)
  let activeTool = 'brush'; // 'brush' | 'rect' | 'ellipse' | 'lasso' | 'polygon' | 'wand' | 'fill' | 'eyedropper' | 'transform'
  let lastSelectSubTool = 'rect';
  let selMode = 'replace';  // 'replace' | 'add' | 'subtract' | 'intersect'
  let selDraft = null;      // { kind, startDoc, curDoc, points, shift, alt }
  let polyPoints = [];
  let polyHoverDoc = null;
  let lastPolyTapMs = 0;
  let trDrag = null;        // { handle, startDoc, origState, startAngle, startDist }
  let antsPhase = 0;
  let lastAntsDrawMs = 0;
  const engine = new B3.BrushEngine3B(doc, history);
  const defaultBrushConfigs = B3.createDefaultBrushConfigs3B();
  const brushConfigs = B3.createDefaultBrushConfigs3B();
  const colourState = new Col.ColourState();

  // Shared Stage 3B stroke settings (Stabiliser in screen px, Symmetry mode shared; axis per document)
  const stabiliserState = { lengthPx: 0, catchUp: true };
  const symmetryState = { mode: 'off', axisX: INIT_DOC_W * 0.5, axisY: INIT_DOC_H * 0.5, radialCount: 6 };

  // ==================== STAGE 5A VECTOR STATE & PATH DISPLAY SETTINGS ====================
  const VPATH_STORAGE_KEY = 'pen-web-app-vector-paths-v1';
  const vectorPathSettings = (function () {
    const def = { show: false, color: '#ff5a1f', scope: 'current' };
    try {
      const raw = global.localStorage && global.localStorage.getItem(VPATH_STORAGE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p.show === 'boolean') def.show = p.show;
        if (typeof p.color === 'string' && /^#[0-9a-f]{6}$/i.test(p.color)) def.color = p.color;
        if (p.scope === 'current' || p.scope === 'all') def.scope = p.scope;
      }
    } catch (_) {}
    return def;
  })();

  function saveVectorPathSettings() {
    try {
      if (global.localStorage) global.localStorage.setItem(VPATH_STORAGE_KEY, JSON.stringify(vectorPathSettings));
    } catch (_) {}
  }

  function syncVectorPathDialogUI() {
    if (vpathShowCb) vpathShowCb.checked = Boolean(vectorPathSettings.show);
    if (vpathColorInput) vpathColorInput.value = vectorPathSettings.color;
    vpathScopeRadios.forEach(r => { r.checked = (r.value === vectorPathSettings.scope); });
    if (menuViewPathsChk) menuViewPathsChk.textContent = vectorPathSettings.show ? '✓' : '';
  }

  let vecEraserMode = 'intersection'; // 'whole' | 'intersection' | 'touched'
  let vecEraserScope = 'current';     // 'current' | 'reference' | 'all'
  let activeVecEraser = null;
  let activeVecPaintLayerId = null;
  let nextVecSeed = 1001;
  let lastVectorFitMs = 0;
  let vecTransform = null; // { layerId, origStrokes, selectedIdxSet, bbox, state, lastDirtyBbox }
  let pendingRasterizeTransformIgnoreSel = false;

  if (vecEraserModeRadios) {
    vecEraserModeRadios.forEach(r => r.addEventListener('change', () => {
      if (r.checked) {
        vecEraserMode = r.value;
        if (vecEraserScopeRow) vecEraserScopeRow.style.display = (vecEraserMode === 'intersection') ? 'flex' : 'none';
        updateViewControls();
      }
    }));
  }
  if (vecEraserScopeSel) {
    vecEraserScopeSel.addEventListener('change', () => {
      vecEraserScope = vecEraserScopeSel.value;
      updateViewControls();
    });
  }
  if (vpathShowCb) vpathShowCb.addEventListener('change', () => { vectorPathSettings.show = vpathShowCb.checked; saveVectorPathSettings(); drawPersistentOverlay(); updateViewControls(); });
  if (vpathColorInput) vpathColorInput.addEventListener('input', () => { vectorPathSettings.color = vpathColorInput.value; saveVectorPathSettings(); drawPersistentOverlay(); });
  if (vpathColorResetBtn) vpathColorResetBtn.addEventListener('click', () => { vectorPathSettings.color = '#ff5a1f'; saveVectorPathSettings(); syncVectorPathDialogUI(); drawPersistentOverlay(); });
  vpathScopeRadios.forEach(r => r.addEventListener('change', () => { if (r.checked) { vectorPathSettings.scope = r.value; saveVectorPathSettings(); drawPersistentOverlay(); } }));
  if (vpathCloseBtn) vpathCloseBtn.addEventListener('click', () => vpathBackdrop && vpathBackdrop.classList.remove('open'));
  if (vpathOkBtn) vpathOkBtn.addEventListener('click', () => vpathBackdrop && vpathBackdrop.classList.remove('open'));
  if (vrastCloseBtn) vrastCloseBtn.addEventListener('click', () => vrastBackdrop && vrastBackdrop.classList.remove('open'));
  if (vrastCancelBtn) vrastCancelBtn.addEventListener('click', () => vrastBackdrop && vrastBackdrop.classList.remove('open'));
  if (vrastOkBtn) vrastOkBtn.addEventListener('click', () => {
    if (vrastBackdrop) vrastBackdrop.classList.remove('open');
    if (!doc) return;
    const a = doc.getActiveLayer();
    if (a && a.isVector) {
      history.rasterizeVectorLayer(a.id);
      flushDirtyDocument();
      renderLayersPanel(false);
      drawPersistentOverlay();
      startTransform(pendingRasterizeTransformIgnoreSel);
    }
  });
  syncVectorPathDialogUI();

  function getPathDisplayLayers() {
    if (!doc || !vectorPathSettings.show) return [];
    const out = [];
    if (vectorPathSettings.scope === 'all') {
      const all = doc.getAllNodesFlat();
      for (let i = 0; i < all.length; i++) {
        const e = all[i];
        if (e.effectiveVisible && e.node.kind === 'layer' && e.node.isVector && e.node.strokes && e.node.strokes.length > 0) {
          out.push(e.node);
        }
      }
    } else {
      const a = doc.getActiveLayer();
      if (a && a.kind === 'layer' && a.isVector && doc.getEffectiveState(a.id).visible && a.strokes && a.strokes.length > 0) {
        out.push(a);
      }
    }
    return out;
  }

  function transformVectorStrokeByState(stroke, st, scaleLineWidth) {
    return Ed.transformOneStroke(stroke, st, scaleLineWidth !== false);
  }

  function updateVecTransformPreview() {
    if (!vecTransform || !doc) return;
    const lay = doc.getLayerById(vecTransform.layerId);
    if (!lay || !lay.isVector) return;
    const nextStrokes = [];
    let dirty = vecTransform.lastDirtyBbox ? Object.assign({}, vecTransform.lastDirtyBbox) : null;
    for (let i = 0; i < vecTransform.origStrokes.length; i++) {
      const orig = vecTransform.origStrokes[i];
      if (vecTransform.selectedIdxSet.has(i)) {
        const trS = transformVectorStrokeByState(orig, vecTransform.state, vecTransform.scaleLineWidth);
        nextStrokes.push(trS);
        dirty = VR.unionBboxes(dirty, orig._bbox);
        dirty = VR.unionBboxes(dirty, trS._bbox);
      } else {
        nextStrokes.push(orig);
      }
    }
    lay.strokes = nextStrokes;
    vecTransform.lastDirtyBbox = dirty;
    if (dirty) {
      const rect = VR.bboxToRect(dirty);
      if (rect) VR.rerenderVectorLayerRegion(lay, rect, doc);
    }
  }

  function getVecTransformBoxCorners() {
    if (!vecTransform) return null;
    const b = vecTransform.bbox;
    const st = vecTransform.state;
    const rad = (st.angleDeg || 0) * Math.PI / 180;
    const cosA = Math.cos(rad), sinA = Math.sin(rad);
    const sx = (st.scaleX || 1) * (st.flipH ? -1 : 1);
    const sy = (st.scaleY || 1) * (st.flipV ? -1 : 1);
    const px = st.pivotX, py = st.pivotY;
    const tx = st.tx || 0, ty = st.ty || 0;
    const pts = [
      { x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY },
      { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }
    ];
    return pts.map(p => {
      const lx = (p.x - px) * sx, ly = (p.y - py) * sy;
      return { x: px + tx + lx * cosA - ly * sinA, y: py + ty + lx * sinA + ly * cosA };
    });
  }

  function setActiveTransformState(patch) {
    if (vecTransform) {
      Object.assign(vecTransform.state, patch);
      updateVecTransformPreview();
    } else if (transform && transform.active) {
      transform.setTransform(patch);
    }
  }

  function isAnyTransformActive() {
    return Boolean((transform && transform.active) || vecTransform);
  }

  // ==================== STAGE 5B SHAPE, OBJECT, CONTROL POINT & CONNECT STATE ====================
  let activeShapeKind = 'line'; // 'line' | 'polyline' | 'rect' | 'ellipse'
  let shapeDraft = null;        // { kind, startDoc, curDoc, shift, alt }
  let shapePolyPts = [];
  let shapePolyHoverDoc = null;
  let lastShapePolyTapMs = 0;

  let objDragMode = 'rect'; // 'rect' | 'lasso'
  let objSelectedIds = new Set();
  let objDragDraft = null;  // { mode, startDoc, curDoc, points }
  let vectorClipboard = null;

  let cpMode = 'move';      // 'move' | 'add' | 'delete' | 'corner' | 'width' | 'select-ends'
  let cpFocusStrokeId = null;
  let cpActiveAnchorIdx = -1;
  let cpSelectedEnds = [];  // up to 2: [{ strokeId, isEnd }]
  let cpDrag = null;        // { kind: 'anchor'|'handle'|'width', layerId, strokeId, anchorIdx, which, startDoc, origStrokes, origStroke, origWidthScale, dirtyBbox }

  let connectDraft = null;  // { startDoc, curDoc }

  function getActiveVectorLayer() {
    if (!doc || doc.paintTarget !== 'layer') return null;
    const a = doc.getActiveLayer();
    return (a && a.isVector && !a.newerEngineLocked) ? a : null;
  }

  function syncObjectOptionsUI() {
    const lay = getActiveVectorLayer();
    const strokes = lay ? (lay.strokes || []) : [];
    const validIds = new Set(strokes.map(s => s.id));
    for (const id of Array.from(objSelectedIds)) {
      if (!validIds.has(id)) objSelectedIds.delete(id);
    }
    const selList = strokes.filter(s => objSelectedIds.has(s.id));
    if (objSelCountEl) {
      objSelCountEl.textContent = lay
        ? `${selList.length} stroke${selList.length === 1 ? '' : 's'} selected`
        : 'Select a vector layer to pick strokes';
    }
    if (selList.length > 0) {
      const first = selList[0];
      if (objSizeSlider && document.activeElement !== objSizeNum) {
        objSizeSlider.value = objSizeNum.value = String(Math.round(first.brush.size || 16));
      }
      if (objOpSlider && document.activeElement !== objOpNum) {
        objOpSlider.value = objOpNum.value = String(Math.round((first.brush.opacity !== undefined ? first.brush.opacity : 1) * 100));
      }
      if (objBrushSel) objBrushSel.value = first.brush.id || '';
    }
    if (objTransformBtn) objTransformBtn.disabled = selList.length === 0;
    if (objSimplifyBtn) objSimplifyBtn.disabled = selList.length === 0;
    if (objApplyColorBtn) objApplyColorBtn.disabled = selList.length === 0;
    if (objCopyBtn) objCopyBtn.disabled = selList.length === 0;
    if (objDeleteBtn) objDeleteBtn.disabled = selList.length === 0;
    if (objPasteBtn) objPasteBtn.disabled = !lay || !vectorClipboard || vectorClipboard.length === 0;
  }

  function syncControlPointOptionsUI() {
    if (cpEndsStatusEl) cpEndsStatusEl.textContent = `Selected ends: ${cpSelectedEnds.length} / 2`;
    if (cpConnectBtn) cpConnectBtn.disabled = cpSelectedEnds.length !== 2;
  }

  function applyObjectRestyle(patch) {
    const lay = getActiveVectorLayer();
    if (!lay || objSelectedIds.size === 0) return false;
    const perm = history.checkEditPermission('paint');
    if (!perm.ok) { showNotice(perm.reason, perm.layerId); return false; }
    const res = Ed.restyleSelectedStrokes(lay.strokes || [], objSelectedIds, patch);
    if (!res.changed) return false;
    const rect = res.dirtyBbox ? VR.bboxToRect(res.dirtyBbox) : null;
    history.replaceVectorStrokes(lay.id, res.strokes, rect);
    flushDirtyDocument(); updateLayerThumb(lay.id); drawPersistentOverlay(); syncObjectOptionsUI(); updateUndoButtons();
    autosaveManager.notifyIdle();
    return true;
  }

  function startObjectTransform() {
    const lay = getActiveVectorLayer();
    if (!lay || objSelectedIds.size === 0) return false;
    const strokes = lay.strokes || [];
    const selectedIdxSet = new Set();
    let unionBox = null;
    for (let i = 0; i < strokes.length; i++) {
      if (objSelectedIds.has(strokes[i].id)) {
        selectedIdxSet.add(i);
        if (!strokes[i]._bbox) VB.computeStrokeBboxes(strokes[i]);
        unionBox = VR.unionBboxes(unionBox, strokes[i]._bbox);
      }
    }
    if (selectedIdxSet.size === 0 || !unionBox) return false;
    vecTransform = {
      layerId: lay.id,
      origStrokes: strokes.slice(),
      selectedIdxSet,
      scaleLineWidth: objScaleWidthCb ? objScaleWidthCb.checked : true,
      bbox: unionBox,
      lastDirtyBbox: Object.assign({}, unionBox),
      state: {
        tx: 0, ty: 0, scaleX: 1, scaleY: 1, angleDeg: 0, flipH: false, flipV: false,
        pivotX: 0.5 * (unionBox.minX + unionBox.maxX),
        pivotY: 0.5 * (unionBox.minY + unionBox.maxY),
        resampling: 'auto'
      }
    };
    activeTool = 'transform';
    syncToolOptionsUI();
    drawPersistentOverlay();
    updateViewControls();
    return true;
  }

  function deleteSelectedVectorStrokes() {
    const lay = getActiveVectorLayer();
    if (!lay || objSelectedIds.size === 0) return false;
    const perm = history.checkEditPermission('erase');
    if (!perm.ok) { showNotice(perm.reason, perm.layerId); return false; }
    let dirty = null;
    const kept = [];
    for (const s of (lay.strokes || [])) {
      if (objSelectedIds.has(s.id)) dirty = VR.unionBboxes(dirty, s._bbox);
      else kept.push(s);
    }
    if (kept.length === (lay.strokes || []).length) return false;
    objSelectedIds.clear();
    history.replaceVectorStrokes(lay.id, kept, dirty ? VR.bboxToRect(dirty) : null);
    flushDirtyDocument(); updateLayerThumb(lay.id); syncObjectOptionsUI(); drawPersistentOverlay(); updateUndoButtons();
    autosaveManager.notifyIdle();
    return true;
  }

  function copySelectedVectorStrokes() {
    const lay = getActiveVectorLayer();
    if (!lay || objSelectedIds.size === 0) return false;
    vectorClipboard = (lay.strokes || []).filter(s => objSelectedIds.has(s.id)).map(s => VB.cloneVectorStroke(s, false));
    syncObjectOptionsUI();
    return vectorClipboard.length > 0;
  }

  function pasteVectorStrokes() {
    const lay = getActiveVectorLayer();
    if (!lay || !vectorClipboard || vectorClipboard.length === 0) return false;
    const perm = history.checkEditPermission('paint');
    if (!perm.ok) { showNotice(perm.reason, perm.layerId); return false; }
    const pasted = [];
    let dirty = null;
    const newSel = new Set();
    for (const s of vectorClipboard) {
      const c = Ed.transformOneStroke(s, { tx: 16, ty: 16, scaleX: 1, scaleY: 1, angleDeg: 0, pivotX: 0, pivotY: 0 }, false);
      const fresh = VB.cloneVectorStroke(c, false); // assign fresh unique ID!
      pasted.push(fresh);
      newSel.add(fresh.id);
      dirty = VR.unionBboxes(dirty, fresh._bbox);
    }
    history.replaceVectorStrokes(lay.id, (lay.strokes || []).concat(pasted), dirty ? VR.bboxToRect(dirty) : null);
    objSelectedIds = newSel;
    flushDirtyDocument(); updateLayerThumb(lay.id); syncObjectOptionsUI(); drawPersistentOverlay(); updateUndoButtons();
    autosaveManager.notifyIdle();
    return true;
  }

  function simplifySelectedStrokes(tolPx) {
    const lay = getActiveVectorLayer();
    if (!lay || objSelectedIds.size === 0) return false;
    const perm = history.checkEditPermission('paint');
    if (!perm.ok) { showNotice(perm.reason, perm.layerId); return false; }
    const tol = tolPx !== undefined ? tolPx : (parseFloat(objSimplifyTol && objSimplifyTol.value) || 2.0);
    let dirty = null;
    const next = (lay.strokes || []).map(s => {
      if (!objSelectedIds.has(s.id)) return s;
      const simp = Ed.simplifyStroke(s, tol);
      dirty = VR.unionBboxes(dirty, VR.unionBboxes(s._bbox, simp._bbox));
      return simp;
    });
    history.replaceVectorStrokes(lay.id, next, dirty ? VR.bboxToRect(dirty) : null);
    flushDirtyDocument(); updateLayerThumb(lay.id); drawPersistentOverlay(); updateUndoButtons();
    autosaveManager.notifyIdle();
    return true;
  }

  function connectSelectedControlPointEnds() {
    const lay = getActiveVectorLayer();
    if (!lay || cpSelectedEnds.length !== 2) return false;
    const perm = history.checkEditPermission('paint');
    if (!perm.ok) { showNotice(perm.reason, perm.layerId); return false; }
    const res = Ed.connectChosenEnds(lay.strokes || [], cpSelectedEnds[0], cpSelectedEnds[1]);
    if (!res) { showNotice('Could not connect those two ends (strokes must be open).', lay.id); return false; }
    cpSelectedEnds = [];
    cpFocusStrokeId = res.joinedStroke.id;
    cpActiveAnchorIdx = -1;
    history.replaceVectorStrokes(lay.id, res.strokes, res.dirtyBbox ? VR.bboxToRect(res.dirtyBbox) : null);
    flushDirtyDocument(); updateLayerThumb(lay.id); syncControlPointOptionsUI(); drawPersistentOverlay(); updateUndoButtons();
    autosaveManager.notifyIdle();
    return true;
  }

  function buildShapeStrokeFromDraft(dr) {
    if (!dr) return null;
    const cfg = activeBrushConfig();
    const brushForShape = cfg.isSmudge || cfg.id === 'eraser' ? brushConfigs.round : cfg;
    const opts = { brush: brushForShape, color: colourState.getFgUnit(), seed: (nextVecSeed++) * 2654435761 };
    if (dr.kind === 'line') {
      const end = dr.shift ? VS.constrainLineEnd(dr.startDoc.x, dr.startDoc.y, dr.curDoc.x, dr.curDoc.y) : dr.curDoc;
      if (Math.hypot(end.x - dr.startDoc.x, end.y - dr.startDoc.y) < 0.5) return null;
      return VS.createLineStroke(dr.startDoc.x, dr.startDoc.y, end.x, end.y, opts);
    }
    const b = VS.computeShapeBounds(dr.startDoc.x, dr.startDoc.y, dr.curDoc.x, dr.curDoc.y, dr.shift, dr.alt);
    if (b.w < 0.5 || b.h < 0.5) return null;
    if (dr.kind === 'rect') return VS.createRectangleStroke(b.x, b.y, b.w, b.h, opts);
    if (dr.kind === 'ellipse') return VS.createEllipseStroke(b.x + b.w * 0.5, b.y + b.h * 0.5, b.w * 0.5, b.h * 0.5, opts);
    return null;
  }

  function commitShapePolyline(closedOverride) {
    if (shapePolyPts.length < 2) { shapePolyPts.length = 0; shapePolyHoverDoc = null; drawPersistentOverlay(); return; }
    const cfg = activeBrushConfig();
    const brushForShape = cfg.isSmudge || cfg.id === 'eraser' ? brushConfigs.round : cfg;
    const closed = closedOverride !== undefined ? Boolean(closedOverride) : Boolean(shapePolyClosedCb && shapePolyClosedCb.checked);
    const st = VS.createPolylineStroke(shapePolyPts, { brush: brushForShape, color: colourState.getFgUnit(), seed: (nextVecSeed++) * 2654435761, closed });
    shapePolyPts.length = 0;
    shapePolyHoverDoc = null;
    if (st) {
      const res = VS.commitShapeToLayer(st, doc, history);
      if (!res.ok && res.reason) showNotice(res.reason, res.layerId);
      else { flushDirtyDocument(); const a = doc.getActiveLayer(); if (a) updateLayerThumb(a.id); updateUndoButtons(); autosaveManager.notifyIdle(); }
    }
    drawPersistentOverlay();
  }

  shapeKindBtns.forEach(b => b.addEventListener('click', () => {
    activeShapeKind = b.getAttribute('data-shape-kind');
    shapePolyPts.length = 0; shapePolyHoverDoc = null; shapeDraft = null;
    shapeKindBtns.forEach(x => x.classList.toggle('active', x.getAttribute('data-shape-kind') === activeShapeKind));
    if (shapePolyCloseRow) shapePolyCloseRow.style.display = activeShapeKind === 'polyline' ? 'flex' : 'none';
    drawPersistentOverlay(); updateViewControls();
  }));
  objDragRadios.forEach(r => r.addEventListener('change', () => { if (r.checked) objDragMode = r.value; }));
  if (objBrushSel) objBrushSel.addEventListener('change', () => {
    const bid = objBrushSel.value;
    if (bid && brushConfigs[bid]) applyObjectRestyle({ brushPreset: brushConfigs[bid] });
  });
  if (objSizeSlider && objSizeNum) {
    objSizeSlider.addEventListener('change', () => { objSizeNum.value = objSizeSlider.value; applyObjectRestyle({ size: parseFloat(objSizeSlider.value) || 16 }); });
    objSizeNum.addEventListener('change', () => { objSizeSlider.value = objSizeNum.value; applyObjectRestyle({ size: parseFloat(objSizeNum.value) || 16 }); });
  }
  if (objOpSlider && objOpNum) {
    objOpSlider.addEventListener('change', () => { objOpNum.value = objOpSlider.value; applyObjectRestyle({ opacity: (parseFloat(objOpSlider.value) || 100) / 100 }); });
    objOpNum.addEventListener('change', () => { objOpSlider.value = objOpNum.value; applyObjectRestyle({ opacity: (parseFloat(objOpNum.value) || 100) / 100 }); });
  }
  if (objApplyColorBtn) objApplyColorBtn.addEventListener('click', () => applyObjectRestyle({ color: colourState.getFgUnit() }));
  if (objTransformBtn) objTransformBtn.addEventListener('click', () => startObjectTransform());
  if (objSimplifyBtn) objSimplifyBtn.addEventListener('click', () => simplifySelectedStrokes());
  if (objCopyBtn) objCopyBtn.addEventListener('click', () => copySelectedVectorStrokes());
  if (objPasteBtn) objPasteBtn.addEventListener('click', () => pasteVectorStrokes());
  if (objDeleteBtn) objDeleteBtn.addEventListener('click', () => deleteSelectedVectorStrokes());
  cpModeRadios.forEach(r => r.addEventListener('change', () => { if (r.checked) { cpMode = r.value; drawPersistentOverlay(); updateViewControls(); } }));
  if (cpConnectBtn) cpConnectBtn.addEventListener('click', () => connectSelectedControlPointEnds());
  if (fillVecPathCb && fillIncVecRow) {
    fillVecPathCb.addEventListener('change', () => { fillIncVecRow.style.display = fillVecPathCb.checked ? 'flex' : 'none'; });
  }

  // Brush Settings UI state
  let activeBsCategory = 'shape';
  let activeDynSetting = null; // e.g. 'size' | 'opacity' | 'flow' | 'angle' | 'scatter' | 'strength'
  let activeDynInput = 'pressure';

  let thumbnailsEnabled = true;
  let noticeTimer = null;

  let currentBrushId = 'round';
  let lastPaintBrushId = 'round';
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

  // ==================== STROKE CORPUS BRUSH PREVIEW (LIVE 3B ENGINE) ====================
  const PREVIEW_W = 420, PREVIEW_H = 68;
  const previewDoc = new C.CompositingDocument(PREVIEW_W, PREVIEW_H, { initialLayers: 1 });
  const previewEngine = new B3.BrushEngine3B(previewDoc, null);
  const previewImgData = previewCtx.createImageData(PREVIEW_W, PREVIEW_H);
  const previewStrokeSamples = (function () {
    const scTake = global.PenKernel.strokeCorpusData && global.PenKernel.strokeCorpusData.smoothPressureChange;
    const raw = scTake
      ? R.fromStrokeCorpus(scTake, { fitRect: { x: 24, y: 12, w: PREVIEW_W - 48, h: PREVIEW_H - 24 }, preserveAspect: false }).samples
      : R.synthetic.pressureRamp(24, 34, PREVIEW_W - 24, 34, 80);
    return raw.map((s, idx) => Object.assign({}, s, {
      screenX: s.x,
      screenY: s.y,
      timeMs: s.timeMs !== undefined ? s.timeMs : idx * 10
    }));
  })();

  function renderBrushPreview() {
    const cfg = activeBrushConfig();
    const lay = previewDoc.rootChildren[0];
    lay.pixels.fill(0);
    if (cfg.id === 'eraser') {
      const p = lay.pixels;
      for (let y = 12; y < PREVIEW_H - 12; y++) {
        for (let x = 12; x < PREVIEW_W - 12; x++) {
          const o = (y * PREVIEW_W + x) * 4;
          p[o] = 75; p[o + 1] = 110; p[o + 2] = 170; p[o + 3] = 255;
        }
      }
    } else if (cfg.isSmudge) {
      // Two-tone red -> blue paint band so Smudge & Blender mixing is immediately visible!
      const p = lay.pixels;
      const splitX = Math.floor(PREVIEW_W * 0.45);
      for (let y = 10; y < PREVIEW_H - 10; y++) {
        for (let x = 12; x < PREVIEW_W - 12; x++) {
          const o = (y * PREVIEW_W + x) * 4;
          if (x < splitX) { p[o] = 220; p[o + 1] = 52; p[o + 2] = 52; p[o + 3] = 255; }
          else { p[o] = 45; p[o + 1] = 110; p[o + 2] = 220; p[o + 3] = 255; }
        }
      }
    }
    const previewCfg = Object.assign({}, cfg, {
      size: Math.min(cfg.size, 34),
      taper: Math.min(cfg.taper || 0, 60),
      scatter: Math.min(cfg.scatter || 0, 18),
      dynamics: cfg.dynamics
    });
    previewEngine.playStroke(previewStrokeSamples, previewCfg, {
      color: cfg.id === 'eraser' ? { r: 0, g: 0, b: 0 } : colourState.getFgUnit(),
      erase: cfg.id === 'eraser',
      stabiliser: { lengthPx: Math.min(stabiliserState.lengthPx, 24), catchUp: stabiliserState.catchUp },
      symmetry: { mode: 'off', axisX: PREVIEW_W * 0.5, axisY: PREVIEW_H * 0.5, radialCount: 2 }
    });
    previewDoc.composeToImageData(previewImgData, 0, 0, PREVIEW_W, PREVIEW_H, true);
    previewCtx.putImageData(previewImgData, 0, 0);
  }

  // ==================== DYNAMICS & SQUARE CURVE EDITOR ====================
  const INPUT_LABELS = {
    pressure: 'Pressure',
    tiltAmount: 'Tilt amt',
    tiltDirection: 'Tilt dir',
    twist: 'Twist',
    speed: 'Speed',
    random: 'Random'
  };
  const CURVE_PAD_CSS = 14;
  let curveSelectedNode = 'low';
  let curveDragNode = null;

  function findPairing(cfg, setting, input) {
    if (!cfg.dynamics) cfg.dynamics = [];
    for (let i = 0; i < cfg.dynamics.length; i++) {
      if (cfg.dynamics[i].setting === setting && cfg.dynamics[i].input === input) return cfg.dynamics[i];
    }
    return null;
  }

  function ensurePairing(cfg, setting, input) {
    let p = findPairing(cfg, setting, input);
    if (!p) {
      p = { input, setting, enabled: true, curve: { low: 0, high: 1, bend: 0 } };
      cfg.dynamics.push(p);
    }
    return p;
  }

  function getActiveCurveObj() {
    const cfg = activeBrushConfig();
    if (!activeDynSetting) return { low: 0, high: 1, bend: 0 };
    const p = findPairing(cfg, activeDynSetting, activeDynInput);
    return p ? p.curve : { low: 0, high: 1, bend: 0 };
  }

  function syncCurveCanvasSize() {
    const r = curveCanvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const side = Math.max(1, Math.round(Math.min(r.width || 168, r.height || 168) * dpr));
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
    const curve = getActiveCurveObj();
    const dpr = window.devicePixelRatio || 1;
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
      const x = i / 128, y = P.applyCurve(x, curve);
      if (i === 0) curveCtx.moveTo(toX(x), toY(y)); else curveCtx.lineTo(toX(x), toY(y));
    }
    curveCtx.stroke();
    if (lastLiveRawP !== null && activeDynInput === 'pressure') {
      curveCtx.beginPath(); curveCtx.arc(toX(lastLiveRawP), toY(P.applyCurve(lastLiveRawP, curve)), 4 * dpr, 0, Math.PI * 2);
      curveCtx.fillStyle = '#f59e0b'; curveCtx.fill();
    }
    const nodeR = 7 * dpr;
    for (const nd of [{ id: 'low', x: toX(curve.low), y: toY(0) }, { id: 'high', x: toX(curve.high), y: toY(1) }]) {
      curveCtx.beginPath(); curveCtx.arc(nd.x, nd.y, nodeR, 0, Math.PI * 2);
      curveCtx.fillStyle = nd.id === curveSelectedNode ? '#ffffff' : '#cbd5e1'; curveCtx.fill();
      curveCtx.lineWidth = Math.max(2, 2 * dpr); curveCtx.strokeStyle = nd.id === curveSelectedNode ? '#4c8dff' : '#1e293b'; curveCtx.stroke();
    }
    curveReadout.textContent = `low ${Math.round(curve.low * 100)}% · high ${Math.round(curve.high * 100)}%`;
    curveBendSlider.value = String(curve.bend);
  }

  function renderDynEditor() {
    const cfg = activeBrushConfig();
    dynBtns.forEach(btn => {
      const s = btn.getAttribute('data-dyn-setting');
      const hasAny = (cfg.dynamics || []).some(p => p.setting === s && p.enabled);
      btn.classList.toggle('has-dyn', hasAny);
      btn.classList.toggle('open', activeDynSetting === s);
    });
    if (!activeDynSetting) {
      dynEditorBox.classList.remove('open');
      return;
    }
    dynEditorBox.classList.add('open');
    dynEditorTitle.textContent = 'DYNAMICS: ' + activeDynSetting.toUpperCase();
    dynInputsGrid.textContent = '';

    // Pick first enabled input for this setting if current activeDynInput isn't enabled
    const enabledForSetting = (cfg.dynamics || []).filter(p => p.setting === activeDynSetting && p.enabled);
    if (enabledForSetting.length > 0 && !enabledForSetting.some(p => p.input === activeDynInput)) {
      activeDynInput = enabledForSetting[0].input;
    }

    for (const inp of Dyn.DYNAMIC_INPUTS) {
      const p = findPairing(cfg, activeDynSetting, inp);
      const isOn = Boolean(p && p.enabled);
      const pill = document.createElement('label');
      pill.className = 'dyn-input-pill' + (activeDynInput === inp ? ' selected' : '');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = isOn;
      cb.addEventListener('change', () => {
        if (cb.checked) {
          const pr = ensurePairing(cfg, activeDynSetting, inp);
          pr.enabled = true;
          activeDynInput = inp;
        } else if (p) {
          p.enabled = false;
        }
        renderDynEditor();
        renderBrushPreview();
      });
      const txt = document.createElement('span');
      txt.textContent = INPUT_LABELS[inp] || inp;
      pill.addEventListener('click', ev => {
        if (ev.target !== cb) {
          activeDynInput = inp;
          if (!findPairing(cfg, activeDynSetting, inp)) {
            const pr = ensurePairing(cfg, activeDynSetting, inp);
            pr.enabled = true;
          }
          renderDynEditor();
          renderBrushPreview();
        }
      });
      pill.append(cb, txt);
      dynInputsGrid.appendChild(pill);
    }

    const activePair = findPairing(cfg, activeDynSetting, activeDynInput);
    dynCurveSection.style.display = (activePair && activePair.enabled) ? 'flex' : 'none';
    curveInputLabel.textContent = 'Curve: ' + (INPUT_LABELS[activeDynInput] || activeDynInput);
    if (activePair && activePair.enabled) {
      syncCurveCanvasSize();
      renderCurveEditor();
    }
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
    if (!activeDynSetting) return;
    const p = ensurePairing(activeBrushConfig(), activeDynSetting, activeDynInput);
    p.enabled = true;
    if (nodeId === 'low') p.curve.low = Math.max(0, Math.min(p.curve.high - 0.01, normX));
    else if (nodeId === 'high') p.curve.high = Math.min(1, Math.max(p.curve.low + 0.01, normX));
    renderCurveEditor(); renderBrushPreview();
  }
  curveCanvas.addEventListener('pointerdown', ev => {
    ev.stopPropagation();
    const c = getActiveCurveObj(), pos = curveClientToNorm(ev.clientX, ev.clientY);
    const innerCss = Math.max(1, Math.min(pos.r.width, pos.r.height) - CURVE_PAD_CSS * 2);
    const dLow = Math.hypot(pos.rawX - (CURVE_PAD_CSS + c.low * innerCss), pos.rawY - (CURVE_PAD_CSS + innerCss));
    const dHigh = Math.hypot(pos.rawX - (CURVE_PAD_CSS + c.high * innerCss), pos.rawY - CURVE_PAD_CSS);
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
      const c = getActiveCurveObj(), step = ev.shiftKey ? 0.05 : 0.01;
      setCurveNode(curveSelectedNode, (curveSelectedNode === 'low' ? c.low : c.high) + (ev.key === 'ArrowRight' ? step : -step));
    } else if (ev.key === 'ArrowUp') { ev.preventDefault(); curveSelectedNode = 'high'; renderCurveEditor(); }
    else if (ev.key === 'ArrowDown') { ev.preventDefault(); curveSelectedNode = 'low'; renderCurveEditor(); }
  });
  curveBendSlider.addEventListener('input', () => {
    if (!activeDynSetting) return;
    const p = ensurePairing(activeBrushConfig(), activeDynSetting, activeDynInput);
    p.curve.bend = parseFloat(curveBendSlider.value) || 0;
    renderCurveEditor(); renderBrushPreview();
  });
  curveResetBtn.addEventListener('click', () => {
    if (!activeDynSetting) return;
    const p = ensurePairing(activeBrushConfig(), activeDynSetting, activeDynInput);
    p.curve.low = 0; p.curve.high = 1; p.curve.bend = 0;
    renderCurveEditor(); renderBrushPreview();
  });

  function setBsCategory(cat) {
    activeBsCategory = cat;
    bsCatBtns.forEach(b => b.classList.toggle('active', b.getAttribute('data-bs-cat') === cat));
    bsCatSections.forEach(s => s.classList.toggle('active', s.getAttribute('data-bs-section') === cat));
  }
  bsCatBtns.forEach(b => b.addEventListener('click', () => setBsCategory(b.getAttribute('data-bs-cat'))));
  dynBtns.forEach(b => b.addEventListener('click', () => {
    const s = b.getAttribute('data-dyn-setting');
    activeDynSetting = (activeDynSetting === s) ? null : s;
    renderDynEditor();
  }));
  dynEditorClose.addEventListener('click', () => { activeDynSetting = null; renderDynEditor(); });

  bsResetBtn.addEventListener('click', () => {
    brushConfigs[currentBrushId] = B3.cloneBrushConfig3B(defaultBrushConfigs[currentBrushId]);
    syncBrushControls();
  });

  // ==================== CSP-STYLE PROMOTABLE BRUSH SETTINGS (EYE TOGGLE) ====================
  const BRUSH_PROMOTED_STORAGE_KEY = 'pen-web-app-brush-promoted-v1';
  const EYE_ICON_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.2 12 C4.6 7.5 8.1 5.5 12 5.5 C15.9 5.5 19.4 7.5 21.8 12 C19.4 16.5 15.9 18.5 12 18.5 C8.1 18.5 4.6 16.5 2.2 12 Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>';

  function resetSymmetryAxisToCenter() {
    if (!doc) return;
    symmetryState.axisX = doc.width * 0.5;
    symmetryState.axisY = doc.height * 0.5;
    if (activeSession) {
      activeSession.symmetryAxis.x = symmetryState.axisX;
      activeSession.symmetryAxis.y = symmetryState.axisY;
    }
    drawPersistentOverlay();
  }

  const PROMOTABLE_SETTINGS = [
    // Shape
    { key: 'size', kind: 'slider', label: 'Size', min: 1, max: 200, step: 1, sliderId: 'brush-size-slider', numId: 'brush-size-num',
      get: cfg => Math.round(cfg.size),
      set: (cfg, v) => { cfg.size = v; updateViewControls(); } },
    { key: 'opacity', kind: 'slider', label: 'Opacity', min: 1, max: 100, step: 1, sliderId: 'brush-op-slider', numId: 'brush-op-num',
      get: cfg => Math.round((cfg.opacity !== undefined ? cfg.opacity : 1) * 100),
      set: (cfg, v) => { cfg.opacity = v / 100; } },
    { key: 'flow', kind: 'slider', label: 'Flow %', min: 1, max: 100, step: 1,
      get: cfg => Math.round((cfg.flow !== undefined ? cfg.flow : 1) * 100),
      set: (cfg, v) => { cfg.flow = v / 100; } },
    { key: 'hardness', kind: 'slider', label: 'Hardness', min: 0, max: 100, step: 1,
      get: cfg => Math.round((cfg.hardness !== undefined ? cfg.hardness : 1) * 100),
      set: (cfg, v) => { cfg.hardness = v / 100; } },
    { key: 'spacing', kind: 'slider', label: 'Spacing %', min: 5, max: 100, step: 1,
      get: cfg => Math.round((cfg.spacing || 0.15) * 100),
      set: (cfg, v) => { cfg.spacing = v / 100; } },
    { key: 'minWidth', kind: 'slider', label: 'Min width', min: 0, max: 20, step: 0.5,
      get: cfg => cfg.minWidth || 0,
      set: (cfg, v) => { cfg.minWidth = v; } },
    { key: 'airbrushTimed', kind: 'checkbox', label: 'Spray while held still', cbId: 'airbrush-timed-cb',
      title: 'Off by default (paints only while moving). Check to spray continuously while held still.',
      visibleFor: cfg => cfg.id === 'airbrush',
      get: cfg => Boolean(cfg.airbrushTimed),
      set: (cfg, v) => { setAirbrushTimed(v); } },
    { key: 'rateHz', kind: 'slider', label: 'Rate Hz', min: 10, max: 120, step: 5,
      visibleFor: cfg => cfg.id === 'airbrush' && Boolean(cfg.airbrushTimed),
      get: cfg => cfg.rateHz || 60,
      set: (cfg, v) => { cfg.rateHz = v; } },
    // Tip
    { key: 'tip', kind: 'buttons', label: 'Tip',
      options: [['round', 'Round'], ['chisel', 'Chisel'], ['bristle', 'Bristle'], ['charcoal', 'Charcoal'], ['lopsided', 'Lopsided']],
      get: cfg => cfg.tip || 'round',
      set: (cfg, v) => { cfg.tip = v; } },
    { key: 'angleMode', kind: 'select', label: 'Angle from',
      options: [['fixed', 'Fixed angle'], ['stroke', 'Stroke direction'], ['tilt', 'Pen tilt direction']],
      get: cfg => cfg.angleMode || 'fixed',
      set: (cfg, v) => { cfg.angleMode = v; } },
    { key: 'angleDeg', kind: 'slider', label: 'Angle °', min: -180, max: 180, step: 1,
      get: cfg => Math.round(cfg.angleDeg || 0),
      set: (cfg, v) => { cfg.angleDeg = v; } },
    { key: 'scatter', kind: 'slider', label: 'Scatter', min: 0, max: 80, step: 1,
      get: cfg => Math.round(cfg.scatter || 0),
      set: (cfg, v) => { cfg.scatter = v; } },
    // Texture
    { key: 'texture', kind: 'buttons', label: 'Texture',
      options: [['none', 'None'], ['paper', 'Paper'], ['canvas', 'Canvas'], ['stipple', 'Stipple']],
      get: cfg => cfg.texture || 'none',
      set: (cfg, v) => {
        cfg.texture = v;
        if (v !== 'none' && !(cfg.textureStrength > 0)) cfg.textureStrength = 0.5;
        if (v === 'none') cfg.textureStrength = 0;
      } },
    { key: 'textureStrength', kind: 'slider', label: 'Tex str %', min: 0, max: 100, step: 1,
      get: cfg => Math.round((cfg.textureStrength || 0) * 100),
      set: (cfg, v) => { cfg.textureStrength = v / 100; } },
    { key: 'textureScale', kind: 'slider', label: 'Tex scale', min: 0.5, max: 4, step: 0.1,
      get: cfg => Number((cfg.textureScale || 1).toFixed(1)),
      set: (cfg, v) => { cfg.textureScale = v; } },
    // Stroke
    { key: 'positionSmoothing', kind: 'slider', label: 'Pos smth', min: 0, max: 95, step: 1,
      get: cfg => Math.round((cfg.positionSmoothing || 0) * 100),
      set: (cfg, v) => { cfg.positionSmoothing = v / 100; } },
    { key: 'pressureSmoothing', kind: 'slider', label: 'Pres smth', min: 0, max: 95, step: 1,
      get: cfg => Math.round((cfg.pressureSmoothing || 0) * 100),
      set: (cfg, v) => { cfg.pressureSmoothing = v / 100; } },
    { key: 'taper', kind: 'slider', label: 'Taper px', min: 0, max: 120, step: 1,
      get: cfg => cfg.taper || 0,
      set: (cfg, v) => { cfg.taper = v; } },
    // Smudge / Blender
    { key: 'strength', kind: 'slider', label: 'Strength', min: 0, max: 100, step: 1,
      get: cfg => Math.round((cfg.strength !== undefined ? cfg.strength : 0.7) * 100),
      set: (cfg, v) => { cfg.strength = v / 100; } },
    { key: 'length', kind: 'slider', label: 'Length %', min: 0, max: 98, step: 1,
      get: cfg => Math.round((cfg.length !== undefined ? cfg.length : 0.78) * 100),
      set: (cfg, v) => { cfg.length = v / 100; } },
    { key: 'colorRate', kind: 'slider', label: 'Color %', min: 0, max: 100, step: 1,
      get: cfg => Math.round((cfg.colorRate || 0) * 100),
      set: (cfg, v) => { cfg.colorRate = v / 100; } },
    { key: 'sampleAll', kind: 'checkbox', label: 'Sample all visible layers',
      get: cfg => Boolean(cfg.sampleAll),
      set: (cfg, v) => { cfg.sampleAll = Boolean(v); } },
    // Stabilizer (shared)
    { key: 'stabLen', kind: 'slider', label: 'Stabilizer', min: 0, max: 80, step: 1,
      get: () => Math.round(stabiliserState.lengthPx),
      set: (_cfg, v) => { stabiliserState.lengthPx = v; updateViewControls(); } },
    { key: 'stabCatchup', kind: 'checkbox', label: 'Catch up to pen-up point',
      get: () => Boolean(stabiliserState.catchUp),
      set: (_cfg, v) => { stabiliserState.catchUp = Boolean(v); } },
    // Symmetry (shared)
    { key: 'symMode', kind: 'select', label: 'Symmetry',
      options: [['off', 'Off'], ['mirror-h', 'Mirror left–right'], ['mirror-v', 'Mirror top–bottom'], ['both', 'Both (4 copies)'], ['radial', 'Radial']],
      get: () => symmetryState.mode,
      set: (_cfg, v) => { symmetryState.mode = v; drawPersistentOverlay(); updateViewControls(); } },
    { key: 'symRadial', kind: 'slider', label: 'Radial N', min: 2, max: 12, step: 1,
      get: () => symmetryState.radialCount,
      set: (_cfg, v) => { symmetryState.radialCount = Math.round(v); drawPersistentOverlay(); updateViewControls(); } },
    { key: 'symCenter', kind: 'action', label: 'Reset symmetry axis',
      run: () => resetSymmetryAxisToCenter() }
  ];

  const PROMOTABLE_BY_KEY = new Map(PROMOTABLE_SETTINGS.map(d => [d.key, d]));

  function defaultPromotedKeysForBrush(brushId) {
    return brushId === 'airbrush' ? ['size', 'opacity', 'airbrushTimed'] : ['size', 'opacity'];
  }

  const promotedByBrush = (function loadPromotedState() {
    const map = {};
    let saved = null;
    try {
      const raw = global.localStorage && global.localStorage.getItem(BRUSH_PROMOTED_STORAGE_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch (_) {}
    Object.keys(brushConfigs).forEach(bid => {
      const arr = (saved && Array.isArray(saved[bid])) ? saved[bid].filter(k => PROMOTABLE_BY_KEY.has(k)) : defaultPromotedKeysForBrush(bid);
      map[bid] = new Set(arr);
    });
    return map;
  })();

  function savePromotedState() {
    try {
      if (!global.localStorage) return;
      const obj = {};
      Object.keys(promotedByBrush).forEach(bid => { obj[bid] = Array.from(promotedByBrush[bid]); });
      global.localStorage.setItem(BRUSH_PROMOTED_STORAGE_KEY, JSON.stringify(obj));
    } catch (_) {}
  }

  function getPromotedSet(brushId) {
    if (!promotedByBrush[brushId]) promotedByBrush[brushId] = new Set(defaultPromotedKeysForBrush(brushId));
    return promotedByBrush[brushId];
  }

  const promoWrapByKey = new Map();
  const eyeBtnByKey = new Map();
  let lastPromotedSig = '';
  let promotedUpdaters = [];

  (function mountBrushPromotionEyes() {
    if (!bsPanel) return;
    const rows = Array.from(bsPanel.querySelectorAll('[data-bs-row]'));
    for (const row of rows) {
      const key = row.getAttribute('data-bs-row');
      if (!PROMOTABLE_BY_KEY.has(key)) continue;
      const wrap = document.createElement('div');
      wrap.className = 'bs-promo-row' + (row.getAttribute('data-bs-align') === 'top' ? ' align-top' : '');
      const eyeBtn = document.createElement('button');
      eyeBtn.type = 'button';
      eyeBtn.className = 'bs-eye-btn';
      eyeBtn.setAttribute('data-promote', key);
      eyeBtn.innerHTML = EYE_ICON_SVG;
      eyeBtn.addEventListener('click', () => {
        const set = getPromotedSet(currentBrushId);
        if (set.has(key)) set.delete(key);
        else set.add(key);
        savePromotedState();
        syncBrushControls();
      });
      row.parentNode.insertBefore(wrap, row);
      wrap.appendChild(eyeBtn);
      wrap.appendChild(row);
      promoWrapByKey.set(key, wrap);
      eyeBtnByKey.set(key, eyeBtn);
    }
  })();

  function syncPromotionEyeStates() {
    const set = getPromotedSet(currentBrushId);
    eyeBtnByKey.forEach((btn, key) => {
      const on = set.has(key);
      btn.classList.toggle('promoted', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      const def = PROMOTABLE_BY_KEY.get(key);
      const name = def ? def.label : key;
      btn.title = on ? `${name}: shown in Brush Options (click to hide)` : `${name}: hidden in Brush Options (click to promote)`;
      btn.setAttribute('aria-label', btn.title);
    });
  }

  function buildPromotedControl(def) {
    if (def.kind === 'slider') {
      const row = document.createElement('div');
      row.className = 'slider-row';
      const lbl = document.createElement('label');
      lbl.textContent = def.label;
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = String(def.min); slider.max = String(def.max); slider.step = String(def.step);
      const num = document.createElement('input');
      num.type = 'number';
      num.min = String(def.min); num.max = String(def.max); num.step = String(def.step);
      num.setAttribute('aria-label', def.label);
      if (def.sliderId) { slider.id = def.sliderId; lbl.htmlFor = def.sliderId; }
      if (def.numId) num.id = def.numId;
      bindPairedControl(slider, num, v => {
        def.set(activeBrushConfig(), v);
        syncBrushControls();
      });
      row.appendChild(lbl); row.appendChild(slider); row.appendChild(num);
      return {
        el: row,
        update: cfg => {
          const val = String(def.get(cfg));
          slider.value = val;
          if (document.activeElement !== num) num.value = val;
        }
      };
    }
    if (def.kind === 'checkbox') {
      const lbl = document.createElement('label');
      lbl.className = 'promo-cb-row';
      if (def.title) lbl.title = def.title;
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      if (def.cbId) cb.id = def.cbId;
      cb.addEventListener('change', () => {
        def.set(activeBrushConfig(), cb.checked);
        syncBrushControls();
      });
      lbl.appendChild(cb);
      lbl.appendChild(document.createTextNode(' ' + def.label));
      return {
        el: lbl,
        update: cfg => { cb.checked = Boolean(def.get(cfg)); }
      };
    }
    if (def.kind === 'select') {
      const row = document.createElement('div');
      row.className = 'opt-row';
      const lbl = document.createElement('label');
      lbl.textContent = def.label;
      const sel = document.createElement('select');
      for (const [val, txt] of def.options) {
        const opt = document.createElement('option');
        opt.value = val; opt.textContent = txt;
        sel.appendChild(opt);
      }
      sel.addEventListener('change', () => {
        def.set(activeBrushConfig(), sel.value);
        syncBrushControls();
      });
      row.appendChild(lbl); row.appendChild(sel);
      return {
        el: row,
        update: cfg => { sel.value = String(def.get(cfg)); }
      };
    }
    if (def.kind === 'buttons') {
      const wrap = document.createElement('div');
      wrap.className = 'promo-btn-group';
      const head = document.createElement('span');
      head.textContent = def.label;
      const grid = document.createElement('div');
      grid.className = 'promo-pill-grid';
      const btns = [];
      for (const [val, txt] of def.options) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'promo-pill';
        b.textContent = txt;
        b.addEventListener('click', () => {
          def.set(activeBrushConfig(), val);
          syncBrushControls();
        });
        grid.appendChild(b);
        btns.push([val, b]);
      }
      wrap.appendChild(head); wrap.appendChild(grid);
      return {
        el: wrap,
        update: cfg => {
          const cur = String(def.get(cfg));
          for (const [val, b] of btns) b.classList.toggle('active', val === cur);
        }
      };
    }
    // kind === 'action'
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'panel-btn';
    btn.textContent = def.label;
    btn.addEventListener('click', () => def.run());
    return { el: btn, update: () => {} };
  }

  function syncPromotedBrushControls() {
    if (!brushPromotedList) return;
    const cfg = activeBrushConfig();
    const set = getPromotedSet(currentBrushId);
    const activeDefs = PROMOTABLE_SETTINGS.filter(d => set.has(d.key) && (!d.visibleFor || d.visibleFor(cfg)));
    const sig = currentBrushId + ':' + activeDefs.map(d => d.key).join(',');
    if (sig !== lastPromotedSig) {
      lastPromotedSig = sig;
      brushPromotedList.textContent = '';
      promotedUpdaters = [];
      for (const def of activeDefs) {
        const built = buildPromotedControl(def);
        brushPromotedList.appendChild(built.el);
        promotedUpdaters.push(built.update);
      }
    }
    for (let i = 0; i < promotedUpdaters.length; i++) promotedUpdaters[i](cfg);
  }

  function syncBrushControls() {
    const cfg = activeBrushConfig();
    const activeLay = doc ? doc.getActiveLayer() : null;
    const isVecTarget = Boolean(doc && doc.paintTarget === 'layer' && activeLay && activeLay.isVector);
    brushButtons.forEach(b => {
      const bid = b.getAttribute('data-brush');
      const bcfg = brushConfigs[bid];
      const dis = Boolean(isVecTarget && bcfg && bcfg.isSmudge);
      b.disabled = dis;
      if (dis) b.title = `${bcfg.label} needs pixels below and cannot be used on a vector layer (rasterize first)`;
      else if (bid === 'smudge') b.title = 'Smudge brush';
      else if (bid === 'blender') b.title = 'Blender brush';
      b.classList.toggle('active', bid === currentBrushId);
    });
    paintModeRow.style.display = (cfg.id === 'eraser' || cfg.isSmudge) ? 'none' : 'inline-flex';
    paintModeBtns.forEach(btn => {
      const on = (btn.getAttribute('data-paint-mode') === 'erase') === eraseMode;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-checked', String(on));
    });
    const showVecEraser = isVecTarget && (cfg.id === 'eraser' || (!cfg.isSmudge && eraseMode));
    if (vecEraserOpts) {
      vecEraserOpts.classList.toggle('visible', showVecEraser);
      if (vecEraserScopeRow) vecEraserScopeRow.style.display = (vecEraserMode === 'intersection') ? 'flex' : 'none';
    }
    bsSize.value = String(Math.round(cfg.size));
    if (document.activeElement !== bsSizeNum) bsSizeNum.value = String(Math.round(cfg.size));
    const opPct = Math.round((cfg.opacity !== undefined ? cfg.opacity : 1) * 100);
    bsOpacity.value = String(opPct);
    if (document.activeElement !== bsOpacityNum) bsOpacityNum.value = String(opPct);
    bsTitle.textContent = cfg.label.toUpperCase() + ': SETTINGS';

    bsFlow.value = String(Math.round((cfg.flow !== undefined ? cfg.flow : 1) * 100));
    if (document.activeElement !== bsFlowNum) bsFlowNum.value = bsFlow.value;
    bsHardness.value = String(Math.round((cfg.hardness !== undefined ? cfg.hardness : 1) * 100));
    if (document.activeElement !== bsHardnessNum) bsHardnessNum.value = bsHardness.value;
    bsSpacing.value = String(Math.round((cfg.spacing || 0.15) * 100));
    if (document.activeElement !== bsSpacingNum) bsSpacingNum.value = bsSpacing.value;
    bsMinw.value = String(cfg.minWidth || 0);
    if (document.activeElement !== bsMinwNum) bsMinwNum.value = bsMinw.value;
    const isAir = cfg.id === 'airbrush';
    const airTimed = Boolean(cfg.airbrushTimed);
    const airTimedWrap = promoWrapByKey.get('airbrushTimed');
    if (airTimedWrap) airTimedWrap.style.display = isAir ? 'grid' : 'none';
    bsAirbrushTimedRow.style.display = 'flex';
    bsAirbrushTimed.checked = airTimed;
    const rateWrap = promoWrapByKey.get('rateHz');
    if (rateWrap) rateWrap.style.display = (isAir && airTimed) ? 'grid' : 'none';
    bsRateRow.style.display = 'grid';
    if (isAir) {
      bsRate.value = String(cfg.rateHz || 60);
      if (document.activeElement !== bsRateNum) bsRateNum.value = bsRate.value;
    }

    bsTipBtns.forEach(b => b.classList.toggle('active', b.getAttribute('data-tip') === (cfg.tip || 'round')));
    bsAngleMode.value = cfg.angleMode || 'fixed';
    bsAngle.value = String(Math.round(cfg.angleDeg || 0));
    if (document.activeElement !== bsAngleNum) bsAngleNum.value = bsAngle.value;
    bsScatter.value = String(Math.round(cfg.scatter || 0));
    if (document.activeElement !== bsScatterNum) bsScatterNum.value = bsScatter.value;

    bsTexBtns.forEach(b => b.classList.toggle('active', b.getAttribute('data-tex') === (cfg.texture || 'none')));
    bsTexStr.value = String(Math.round((cfg.textureStrength || 0) * 100));
    if (document.activeElement !== bsTexStrNum) bsTexStrNum.value = bsTexStr.value;
    bsTexScale.value = String(Number((cfg.textureScale || 1).toFixed(1)));
    if (document.activeElement !== bsTexScaleNum) bsTexScaleNum.value = bsTexScale.value;

    bsPosSmooth.value = String(Math.round((cfg.positionSmoothing || 0) * 100));
    if (document.activeElement !== bsPosSmoothNum) bsPosSmoothNum.value = bsPosSmooth.value;
    bsPresSmooth.value = String(Math.round((cfg.pressureSmoothing || 0) * 100));
    if (document.activeElement !== bsPresSmoothNum) bsPresSmoothNum.value = bsPresSmooth.value;
    bsTaper.value = String(cfg.taper || 0);
    if (document.activeElement !== bsTaperNum) bsTaperNum.value = bsTaper.value;

    bsStrength.value = String(Math.round((cfg.strength !== undefined ? cfg.strength : 0.7) * 100));
    if (document.activeElement !== bsStrengthNum) bsStrengthNum.value = bsStrength.value;
    bsLength.value = String(Math.round((cfg.length !== undefined ? cfg.length : 0.78) * 100));
    if (document.activeElement !== bsLengthNum) bsLengthNum.value = bsLength.value;
    bsColorRate.value = String(Math.round((cfg.colorRate || 0) * 100));
    if (document.activeElement !== bsColorRateNum) bsColorRateNum.value = bsColorRate.value;
    bsSampleAll.checked = Boolean(cfg.sampleAll);

    bsStabLen.value = String(Math.round(stabiliserState.lengthPx));
    if (document.activeElement !== bsStabLenNum) bsStabLenNum.value = bsStabLen.value;
    bsStabCatchup.checked = Boolean(stabiliserState.catchUp);
    bsSymMode.value = symmetryState.mode;
    bsSymRadial.value = String(symmetryState.radialCount);
    if (document.activeElement !== bsSymRadialNum) bsSymRadialNum.value = bsSymRadial.value;

    syncPromotionEyeStates();
    syncPromotedBrushControls();
    renderDynEditor();
    if (bsBackdrop.classList.contains('open')) renderBrushPreview();
    updateViewControls();
  }

  function openBrushSettings(cat) {
    if (cat) setBsCategory(cat);
    else if (activeBrushConfig().isSmudge && activeBsCategory === 'shape') setBsCategory('smudge');
    bsBackdrop.classList.add('open');
    syncBrushControls();
  }
  function closeBrushSettings() { bsBackdrop.classList.remove('open'); }
  brushSettingsBtn.addEventListener('click', () => {
    if (bsBackdrop.classList.contains('open')) closeBrushSettings();
    else openBrushSettings();
  });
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
  bindPairedControl(bsSize, bsSizeNum, v => { activeBrushConfig().size = v; syncPromotedBrushControls(); renderBrushPreview(); updateViewControls(); });
  bindPairedControl(bsOpacity, bsOpacityNum, v => { activeBrushConfig().opacity = v / 100; syncPromotedBrushControls(); renderBrushPreview(); });
  bindPairedControl(bsFlow, bsFlowNum, v => { activeBrushConfig().flow = v / 100; syncPromotedBrushControls(); renderBrushPreview(); });
  bindPairedControl(bsHardness, bsHardnessNum, v => { activeBrushConfig().hardness = v / 100; syncPromotedBrushControls(); renderBrushPreview(); });
  bindPairedControl(bsSpacing, bsSpacingNum, v => { activeBrushConfig().spacing = v / 100; syncPromotedBrushControls(); renderBrushPreview(); });
  bindPairedControl(bsMinw, bsMinwNum, v => { activeBrushConfig().minWidth = v; syncPromotedBrushControls(); renderBrushPreview(); });
  bindPairedControl(bsRate, bsRateNum, v => { activeBrushConfig().rateHz = v; syncPromotedBrushControls(); renderBrushPreview(); });
  function setAirbrushTimed(val) {
    brushConfigs.airbrush.airbrushTimed = Boolean(val);
    bsAirbrushTimed.checked = brushConfigs.airbrush.airbrushTimed;
    const rateWrap = promoWrapByKey.get('rateHz');
    if (rateWrap) rateWrap.style.display = (currentBrushId === 'airbrush' && brushConfigs.airbrush.airbrushTimed) ? 'grid' : 'none';
    syncPromotedBrushControls();
    if (bsBackdrop.classList.contains('open')) renderBrushPreview();
    updateViewControls();
  }
  bsAirbrushTimed.addEventListener('change', () => setAirbrushTimed(bsAirbrushTimed.checked));

  bsTipBtns.forEach(b => b.addEventListener('click', () => { activeBrushConfig().tip = b.getAttribute('data-tip'); syncBrushControls(); }));
  bsAngleMode.addEventListener('change', () => { activeBrushConfig().angleMode = bsAngleMode.value; syncPromotedBrushControls(); renderBrushPreview(); });
  bindPairedControl(bsAngle, bsAngleNum, v => { activeBrushConfig().angleDeg = v; syncPromotedBrushControls(); renderBrushPreview(); });
  bindPairedControl(bsScatter, bsScatterNum, v => { activeBrushConfig().scatter = v; syncPromotedBrushControls(); renderBrushPreview(); });

  bsTexBtns.forEach(b => b.addEventListener('click', () => {
    const id = b.getAttribute('data-tex');
    const cfg = activeBrushConfig();
    cfg.texture = id;
    if (id !== 'none' && !(cfg.textureStrength > 0)) cfg.textureStrength = 0.5;
    if (id === 'none') cfg.textureStrength = 0;
    syncBrushControls();
  }));
  bindPairedControl(bsTexStr, bsTexStrNum, v => { activeBrushConfig().textureStrength = v / 100; syncPromotedBrushControls(); renderBrushPreview(); });
  bindPairedControl(bsTexScale, bsTexScaleNum, v => { activeBrushConfig().textureScale = v; syncPromotedBrushControls(); renderBrushPreview(); });

  bindPairedControl(bsPosSmooth, bsPosSmoothNum, v => { activeBrushConfig().positionSmoothing = v / 100; syncPromotedBrushControls(); renderBrushPreview(); });
  bindPairedControl(bsPresSmooth, bsPresSmoothNum, v => { activeBrushConfig().pressureSmoothing = v / 100; syncPromotedBrushControls(); renderBrushPreview(); });
  bindPairedControl(bsTaper, bsTaperNum, v => { activeBrushConfig().taper = v; syncPromotedBrushControls(); renderBrushPreview(); });

  bindPairedControl(bsStrength, bsStrengthNum, v => { activeBrushConfig().strength = v / 100; syncPromotedBrushControls(); renderBrushPreview(); });
  bindPairedControl(bsLength, bsLengthNum, v => { activeBrushConfig().length = v / 100; syncPromotedBrushControls(); renderBrushPreview(); });
  bindPairedControl(bsColorRate, bsColorRateNum, v => { activeBrushConfig().colorRate = v / 100; syncPromotedBrushControls(); renderBrushPreview(); });
  bsSampleAll.addEventListener('change', () => { activeBrushConfig().sampleAll = bsSampleAll.checked; syncPromotedBrushControls(); });

  bindPairedControl(bsStabLen, bsStabLenNum, v => { stabiliserState.lengthPx = v; syncPromotedBrushControls(); renderBrushPreview(); updateViewControls(); });
  bsStabCatchup.addEventListener('change', () => { stabiliserState.catchUp = bsStabCatchup.checked; syncPromotedBrushControls(); renderBrushPreview(); });

  bsSymMode.addEventListener('change', () => { symmetryState.mode = bsSymMode.value; syncPromotedBrushControls(); drawPersistentOverlay(); updateViewControls(); });
  bindPairedControl(bsSymRadial, bsSymRadialNum, v => { symmetryState.radialCount = Math.round(v); syncPromotedBrushControls(); drawPersistentOverlay(); updateViewControls(); });
  bsSymCenterBtn.addEventListener('click', () => resetSymmetryAxisToCenter());

  // ==================== CLIP STUDIO-STYLE HSV COLOR WHEEL (HUE RING + SV TRIANGLE) ====================
  const WHEEL_HUE_OFFSET_DEG = -150; // H=0° (Red) at 10 o'clock, Yellow at 12 o'clock, Blue at 6 o'clock (matches CSP)
  const SQRT3_OVER_2 = 0.8660254037844386;
  let wheelDragZone = null; // 'ring' | 'tri' | null
  let wheelRingCache = null, wheelRingCacheSide = 0;
  let wheelTriCache = null, wheelTriCacheSide = 0, wheelTriCacheHue = -1;
  let wheelTriScratch = null;

  function getWheelGeom(side) {
    const cx = side * 0.5;
    const cy = side * 0.5;
    const outerR = side * 0.482;
    const ringW = side * 0.095;
    const innerR = outerR - ringW;
    const triR = innerR - Math.max(3, side * 0.025);
    const xLeft = cx - 0.5 * triR;
    const xRight = cx + triR;
    const hHalf = SQRT3_OVER_2 * triR;
    return {
      side, cx, cy, outerR, ringW, innerR, triR,
      C: { x: xRight, y: cy },               // Pure Hue (right tip)
      W: { x: xLeft, y: cy - hHalf },        // Pure White (top-left)
      K: { x: xLeft, y: cy + hHalf },        // Pure Black (bottom-left)
      xLeft, hHalf
    };
  }

  function pointToTriBary(x, y, g) {
    const wC = (x - g.xLeft) / (1.5 * g.triR);
    const yNorm = (y - g.cy) / g.hHalf;
    const wW = 0.5 * (1 - wC - yNorm);
    const wK = 0.5 * (1 - wC + yNorm);
    return { wC, wW, wK };
  }

  function projectPointToSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
    const qx = ax + dx * t, qy = ay + dy * t;
    const ex = px - qx, ey = py - qy;
    return { x: qx, y: qy, d2: ex * ex + ey * ey };
  }

  function clampPointToTriBary(px, py, g) {
    let b = pointToTriBary(px, py, g);
    if (b.wC >= 0 && b.wW >= 0 && b.wK >= 0) return b;
    const pCW = projectPointToSegment(px, py, g.C.x, g.C.y, g.W.x, g.W.y);
    const pWK = projectPointToSegment(px, py, g.W.x, g.W.y, g.K.x, g.K.y);
    const pKC = projectPointToSegment(px, py, g.K.x, g.K.y, g.C.x, g.C.y);
    let best = pCW;
    if (pWK.d2 < best.d2) best = pWK;
    if (pKC.d2 < best.d2) best = pKC;
    b = pointToTriBary(best.x, best.y, g);
    const wC = Math.max(0, b.wC), wW = Math.max(0, b.wW), wK = Math.max(0, b.wK);
    const sum = wC + wW + wK;
    return sum > 1e-9 ? { wC: wC / sum, wW: wW / sum, wK: wK / sum } : { wC: 0, wW: 0, wK: 1 };
  }

  function ensureWheelRingCache(side) {
    if (wheelRingCache && wheelRingCacheSide === side) return wheelRingCache;
    if (!wheelRingCache) wheelRingCache = document.createElement('canvas');
    wheelRingCache.width = side;
    wheelRingCache.height = side;
    wheelRingCacheSide = side;
    const ctx = wheelRingCache.getContext('2d');
    const g = getWheelGeom(side);
    const dpr = window.devicePixelRatio || 1;
    ctx.clearRect(0, 0, side, side);

    const startRad = WHEEL_HUE_OFFSET_DEG * Math.PI / 180;
    const grad = ctx.createConicGradient(startRad, g.cx, g.cy);
    grad.addColorStop(0 / 6, '#ff0000');
    grad.addColorStop(1 / 6, '#ffff00');
    grad.addColorStop(2 / 6, '#00ff00');
    grad.addColorStop(3 / 6, '#00ffff');
    grad.addColorStop(4 / 6, '#0000ff');
    grad.addColorStop(5 / 6, '#ff00ff');
    grad.addColorStop(1, '#ff0000');

    ctx.save();
    ctx.beginPath();
    ctx.arc(g.cx, g.cy, g.outerR, 0, Math.PI * 2);
    ctx.arc(g.cx, g.cy, g.innerR, 0, Math.PI * 2, true);
    ctx.fillStyle = grad;
    ctx.fill('evenodd');
    ctx.lineWidth = Math.max(1, 0.9 * dpr);
    ctx.strokeStyle = 'rgba(128, 128, 128, 0.35)';
    ctx.beginPath(); ctx.arc(g.cx, g.cy, g.outerR, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(g.cx, g.cy, g.innerR, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    return wheelRingCache;
  }

  function ensureWheelTriCache(side, hueDeg) {
    const hKey = Math.round(((hueDeg % 360) + 360) % 360 * 10);
    if (wheelTriCache && wheelTriCacheSide === side && wheelTriCacheHue === hKey) return wheelTriCache;
    if (!wheelTriCache) wheelTriCache = document.createElement('canvas');
    if (wheelTriCache.width !== side || wheelTriCache.height !== side) {
      wheelTriCache.width = side;
      wheelTriCache.height = side;
    }
    wheelTriCacheSide = side;
    wheelTriCacheHue = hKey;

    const g = getWheelGeom(side);
    const minX = Math.max(0, Math.floor(g.xLeft) - 2);
    const maxX = Math.min(side, Math.ceil(g.C.x) + 2);
    const minY = Math.max(0, Math.floor(g.W.y) - 2);
    const maxY = Math.min(side, Math.ceil(g.K.y) + 2);
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);

    if (!wheelTriScratch) wheelTriScratch = document.createElement('canvas');
    if (wheelTriScratch.width !== bw || wheelTriScratch.height !== bh) {
      wheelTriScratch.width = bw;
      wheelTriScratch.height = bh;
    }
    const sctx = wheelTriScratch.getContext('2d');
    const img = sctx.createImageData(bw, bh);
    const data = img.data;
    const pure = Col.hsvToRgb(hueDeg, 1, 1);
    const pr = pure.r, pg = pure.g, pb = pure.b;
    const invTriW = 1 / (1.5 * g.triR);
    const invHHalf = 1 / g.hHalf;

    for (let ry = 0; ry < bh; ry++) {
      const py = minY + ry + 0.5;
      const yNorm = (py - g.cy) * invHHalf;
      let off = ry * bw * 4;
      for (let rx = 0; rx < bw; rx++, off += 4) {
        const px = minX + rx + 0.5;
        let wC = (px - g.xLeft) * invTriW;
        let wW = 0.5 * (1 - wC - yNorm);
        let wK = 0.5 * (1 - wC + yNorm);
        if (wC < 0 || wW < 0 || wK < 0) {
          if (wC < 0) wC = 0;
          if (wW < 0) wW = 0;
          if (wK < 0) wK = 0;
          const s = wC + wW + wK;
          if (s > 1e-6) { const inv = 1 / s; wC *= inv; wW *= inv; }
        }
        data[off] = (wC * pr + wW * 255 + 0.5) | 0;
        data[off + 1] = (wC * pg + wW * 255 + 0.5) | 0;
        data[off + 2] = (wC * pb + wW * 255 + 0.5) | 0;
        data[off + 3] = 255;
      }
    }
    sctx.putImageData(img, 0, 0);

    const ctx = wheelTriCache.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    ctx.clearRect(0, 0, side, side);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(g.C.x, g.C.y);
    ctx.lineTo(g.W.x, g.W.y);
    ctx.lineTo(g.K.x, g.K.y);
    ctx.closePath();
    ctx.save();
    ctx.clip();
    ctx.drawImage(wheelTriScratch, minX, minY);
    ctx.restore();
    ctx.lineWidth = Math.max(1, 1 * dpr);
    ctx.strokeStyle = 'rgba(128, 128, 128, 0.45)';
    ctx.stroke();
    ctx.restore();
    return wheelTriCache;
  }

  function syncPickerCanvasSizes() {
    const dpr = window.devicePixelRatio || 1;
    const sr = svCanvas.getBoundingClientRect();
    const svSide = Math.max(1, Math.round(Math.min(sr.width || 228, sr.height || 228) * dpr));
    if (svCanvas.width !== svSide || svCanvas.height !== svSide) { svCanvas.width = svSide; svCanvas.height = svSide; }
  }
  const svObserver = new ResizeObserver(entries => {
    const e = entries[0]; if (!e) return;
    const box = e.devicePixelContentBoxSize && e.devicePixelContentBoxSize[0];
    const side = box ? Math.max(1, Math.min(box.inlineSize, box.blockSize)) : Math.max(1, Math.round(Math.min(e.contentRect.width, e.contentRect.height) * (window.devicePixelRatio || 1)));
    if (side > 1 && (svCanvas.width !== side || svCanvas.height !== side)) { svCanvas.width = side; svCanvas.height = side; renderColorWheel(); }
  });
  try { svObserver.observe(svCanvas, { box: 'device-pixel-content-box' }); } catch (_) { svObserver.observe(svCanvas); }

  function renderColorWheel() {
    const w = svCanvas.width, h = svCanvas.height;
    const side = Math.min(w, h);
    if (side <= 4) return;
    const g = getWheelGeom(side);
    const dpr = window.devicePixelRatio || 1;
    const hue = colourState.fg.h;
    const sat = colourState.fg.s;
    const val = colourState.fg.v;
    const pure = Col.hsvToRgb(hue, 1, 1);

    svCtx.clearRect(0, 0, w, h);
    svCtx.drawImage(ensureWheelRingCache(side), 0, 0);
    svCtx.drawImage(ensureWheelTriCache(side, hue), 0, 0);

    // CSP-style radial rectangular hue notch on the outer ring
    const hueRad = (hue + WHEEL_HUE_OFFSET_DEG) * Math.PI / 180;
    const notchH = Math.max(5, 6.5 * dpr);
    const notchPad = 1.2 * dpr;
    const rx0 = g.innerR - notchPad;
    const rw = g.ringW + notchPad * 2;
    svCtx.save();
    svCtx.translate(g.cx, g.cy);
    svCtx.rotate(hueRad);
    svCtx.fillStyle = `rgb(${pure.r},${pure.g},${pure.b})`;
    svCtx.fillRect(rx0, -notchH * 0.5, rw, notchH);
    svCtx.lineWidth = Math.max(2, 2.2 * dpr);
    svCtx.strokeStyle = '#ffffff';
    svCtx.strokeRect(rx0, -notchH * 0.5, rw, notchH);
    svCtx.lineWidth = Math.max(1, 1 * dpr);
    svCtx.strokeStyle = '#0f172a';
    svCtx.strokeRect(rx0 - 1.1 * dpr, -notchH * 0.5 - 1.1 * dpr, rw + 2.2 * dpr, notchH + 2.2 * dpr);
    svCtx.restore();

    // Reticle inside triangle: P = (v*s)*C + (v*(1-s))*W + (1-v)*K
    const wC = val * sat;
    const wW = val * (1 - sat);
    const wK = 1 - val;
    const px = wC * g.C.x + wW * g.W.x + wK * g.K.x;
    const py = wC * g.C.y + wW * g.W.y + wK * g.K.y;
    const retR = 5.5 * dpr;
    svCtx.save();
    svCtx.beginPath();
    svCtx.arc(px, py, retR, 0, Math.PI * 2);
    svCtx.lineWidth = Math.max(2, 2 * dpr);
    svCtx.strokeStyle = '#ffffff';
    svCtx.stroke();
    svCtx.beginPath();
    svCtx.arc(px, py, retR + 1.1 * dpr, 0, Math.PI * 2);
    svCtx.lineWidth = Math.max(1, 1 * dpr);
    svCtx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
    svCtx.stroke();
    svCtx.restore();
  }
  // ==================== EXPLICIT COLOR FAVORITES (8 PERSISTENT SLOTS) ====================
  const COLOR_FAVS_STORAGE_KEY = 'pen-web-app-color-favorites-v1';
  const COLOR_FAVS_COUNT = 8;
  const colorFavorites = (function loadColorFavorites() {
    const slots = new Array(COLOR_FAVS_COUNT).fill(null);
    try {
      const raw = global.localStorage && global.localStorage.getItem(COLOR_FAVS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (let i = 0; i < COLOR_FAVS_COUNT; i++) {
            const it = parsed[i];
            if (it && typeof it.r === 'number' && typeof it.g === 'number' && typeof it.b === 'number') {
              const r = Math.max(0, Math.min(255, Math.round(it.r)));
              const g = Math.max(0, Math.min(255, Math.round(it.g)));
              const b = Math.max(0, Math.min(255, Math.round(it.b)));
              slots[i] = { r, g, b, hex: Col.rgbToHex(r, g, b) };
            }
          }
        }
      }
    } catch (_) {}
    return slots;
  })();

  function saveColorFavorites() {
    try {
      if (global.localStorage) global.localStorage.setItem(COLOR_FAVS_STORAGE_KEY, JSON.stringify(colorFavorites));
    } catch (_) {}
  }

  function setFavoriteSlotFromFg(idx) {
    if (idx < 0 || idx >= COLOR_FAVS_COUNT) return;
    const fg = colourState.getFgRgb();
    colorFavorites[idx] = { r: fg.r, g: fg.g, b: fg.b, hex: Col.rgbToHex(fg.r, fg.g, fg.b) };
    saveColorFavorites();
    renderRecentColours();
  }

  function clearFavoriteSlot(idx) {
    if (idx < 0 || idx >= COLOR_FAVS_COUNT) return;
    colorFavorites[idx] = null;
    saveColorFavorites();
    renderRecentColours();
  }

  function closeFavCtxMenu() {
    if (favCtxMenu) favCtxMenu.classList.remove('open');
  }

  function openFavCtxMenu(idx, clientX, clientY) {
    if (!favCtxMenu) return;
    const item = colorFavorites[idx];
    const anyFilled = colorFavorites.some(Boolean);
    favCtxMenu.textContent = '';

    function addItem(label, onClick) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.textContent = label;
      b.addEventListener('click', ev => { ev.stopPropagation(); closeFavCtxMenu(); onClick(); });
      favCtxMenu.appendChild(b);
    }

    if (item) {
      addItem('Replace with current color', () => setFavoriteSlotFromFg(idx));
      addItem('Clear slot', () => clearFavoriteSlot(idx));
    } else {
      addItem('Save current color here', () => setFavoriteSlotFromFg(idx));
    }
    if (anyFilled) {
      const sep = document.createElement('div');
      sep.className = 'fav-ctx-sep';
      favCtxMenu.appendChild(sep);
      addItem('Clear all favorites', () => {
        for (let k = 0; k < COLOR_FAVS_COUNT; k++) colorFavorites[k] = null;
        saveColorFavorites();
        renderRecentColours();
      });
    }

    favCtxMenu.classList.add('open');
    const mw = favCtxMenu.offsetWidth || 170;
    const mh = favCtxMenu.offsetHeight || 90;
    const left = Math.max(6, Math.min(window.innerWidth - mw - 6, clientX));
    const top = Math.max(6, Math.min(window.innerHeight - mh - 6, clientY));
    favCtxMenu.style.left = left + 'px';
    favCtxMenu.style.top = top + 'px';
  }

  document.addEventListener('pointerdown', ev => {
    if (favCtxMenu && favCtxMenu.classList.contains('open') && !favCtxMenu.contains(ev.target)) {
      closeFavCtxMenu();
    }
  });

  let favDragState = null;

  function findFavoriteSlotIndexAt(clientX, clientY) {
    const el = document.elementFromPoint(clientX, clientY);
    const btn = el && el.closest ? el.closest('.recent-swatch[data-fav-idx]') : null;
    if (!btn) return -1;
    return parseInt(btn.getAttribute('data-fav-idx'), 10);
  }

  function clearFavDragHighlight() {
    if (!recentColoursEl) return;
    recentColoursEl.querySelectorAll('.recent-swatch').forEach(el => {
      el.classList.remove('dragging', 'drop-target');
    });
    if (favDragGhost) favDragGhost.style.display = 'none';
  }

  function renderRecentColours() {
    if (!recentColoursEl) return;
    recentColoursEl.textContent = '';
    for (let i = 0; i < COLOR_FAVS_COUNT; i++) {
      const idx = i;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'recent-swatch';
      btn.setAttribute('data-fav-idx', String(idx));
      const item = colorFavorites[idx];
      if (item) {
        btn.style.background = item.hex;
        btn.title = `${item.hex} · Click to pick · Shift+click to replace · Alt+click to clear · Right-click for menu · Drag to reorder`;
        btn.setAttribute('aria-label', `Favorite slot ${idx + 1}: ${item.hex}`);
      } else {
        btn.classList.add('empty');
        btn.title = `Empty slot ${idx + 1} · Click to save current color`;
        btn.setAttribute('aria-label', `Empty favorite slot ${idx + 1}: click to save current color`);
      }

      btn.addEventListener('contextmenu', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        openFavCtxMenu(idx, ev.clientX, ev.clientY);
      });

      btn.addEventListener('pointerdown', ev => {
        if (ev.button !== 0) return;
        ev.stopPropagation();
        closeFavCtxMenu();
        favDragState = {
          pointerId: ev.pointerId,
          srcIdx: idx,
          startX: ev.clientX,
          startY: ev.clientY,
          dragging: false,
          hoverIdx: -1,
          hasColor: Boolean(colorFavorites[idx]),
          shiftKey: ev.shiftKey,
          altKey: ev.altKey
        };
        try { btn.setPointerCapture(ev.pointerId); } catch (_) {}
      });

      btn.addEventListener('pointermove', ev => {
        if (!favDragState || favDragState.pointerId !== ev.pointerId) return;
        if (!favDragState.hasColor) return;
        const dist = Math.hypot(ev.clientX - favDragState.startX, ev.clientY - favDragState.startY);
        if (!favDragState.dragging && dist >= 5) {
          favDragState.dragging = true;
          btn.classList.add('dragging');
          if (favDragGhost && colorFavorites[idx]) {
            favDragGhost.style.background = colorFavorites[idx].hex;
            favDragGhost.style.display = 'block';
          }
        }
        if (favDragState.dragging) {
          if (favDragGhost) {
            favDragGhost.style.left = ev.clientX + 'px';
            favDragGhost.style.top = ev.clientY + 'px';
          }
          const hitIdx = findFavoriteSlotIndexAt(ev.clientX, ev.clientY);
          if (hitIdx !== favDragState.hoverIdx) {
            favDragState.hoverIdx = hitIdx;
            recentColoursEl.querySelectorAll('.recent-swatch').forEach(el => {
              const ei = parseInt(el.getAttribute('data-fav-idx'), 10);
              el.classList.toggle('drop-target', ei === hitIdx && ei !== favDragState.srcIdx);
            });
          }
        }
      });

      btn.addEventListener('pointerup', ev => {
        if (!favDragState || favDragState.pointerId !== ev.pointerId) return;
        const st = favDragState;
        favDragState = null;
        try { btn.releasePointerCapture(ev.pointerId); } catch (_) {}
        clearFavDragHighlight();
        if (st.dragging) {
          const dropIdx = findFavoriteSlotIndexAt(ev.clientX, ev.clientY);
          if (dropIdx >= 0 && dropIdx !== st.srcIdx) {
            const tmp = colorFavorites[dropIdx];
            colorFavorites[dropIdx] = colorFavorites[st.srcIdx];
            colorFavorites[st.srcIdx] = tmp;
            saveColorFavorites();
            renderRecentColours();
          }
          return;
        }
        // Regular tap / click
        const curItem = colorFavorites[idx];
        if (!curItem) {
          setFavoriteSlotFromFg(idx);
        } else if (ev.altKey || st.altKey) {
          clearFavoriteSlot(idx);
        } else if (ev.shiftKey || st.shiftKey) {
          setFavoriteSlotFromFg(idx);
        } else {
          colourState.setFgRgb(curItem.r, curItem.g, curItem.b);
          syncColourUI();
        }
      });

      btn.addEventListener('pointercancel', () => {
        if (favDragState && favDragState.srcIdx === idx) {
          favDragState = null;
          clearFavDragHighlight();
        }
      });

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
    renderColorWheel(); renderRecentColours();
    if (bsBackdrop.classList.contains('open')) renderBrushPreview();
    updateViewControls();
  }
  function pointerToWheelLocal(ev) {
    const r = svCanvas.getBoundingClientRect();
    const scaleX = svCanvas.width / Math.max(1, r.width);
    const scaleY = svCanvas.height / Math.max(1, r.height);
    return { x: (ev.clientX - r.left) * scaleX, y: (ev.clientY - r.top) * scaleY };
  }
  function updateWheelFromPointer(ev, zone) {
    const side = Math.min(svCanvas.width, svCanvas.height);
    if (side <= 4) return;
    const g = getWheelGeom(side);
    const pt = pointerToWheelLocal(ev);
    if (zone === 'ring') {
      const angDeg = Math.atan2(pt.y - g.cy, pt.x - g.cx) * 180 / Math.PI;
      const hue = ((angDeg - WHEEL_HUE_OFFSET_DEG) % 360 + 360) % 360;
      colourState.setFgHsv(hue, null, null);
      syncColourUI();
    } else if (zone === 'tri') {
      const b = clampPointToTriBary(pt.x, pt.y, g);
      const v = Math.max(0, Math.min(1, b.wC + b.wW));
      const s = v > 1e-6 ? Math.max(0, Math.min(1, b.wC / v)) : 0;
      colourState.setFgHsv(null, s, v);
      syncColourUI();
    }
  }
  svCanvas.addEventListener('pointerdown', ev => {
    ev.stopPropagation();
    const side = Math.min(svCanvas.width, svCanvas.height);
    if (side <= 4) return;
    const g = getWheelGeom(side);
    const pt = pointerToWheelLocal(ev);
    const dist = Math.hypot(pt.x - g.cx, pt.y - g.cy);
    const pad = Math.max(4, side * 0.02);
    if (dist >= g.innerR - pad && dist <= g.outerR + pad * 1.5) {
      wheelDragZone = 'ring';
    } else if (dist < g.innerR - pad) {
      wheelDragZone = 'tri';
    } else {
      return;
    }
    try { svCanvas.setPointerCapture(ev.pointerId); } catch (_) {}
    updateWheelFromPointer(ev, wheelDragZone);
  });
  svCanvas.addEventListener('pointermove', ev => {
    if (!wheelDragZone) return;
    ev.stopPropagation();
    updateWheelFromPointer(ev, wheelDragZone);
  });
  svCanvas.addEventListener('pointerup', ev => {
    if (wheelDragZone) { ev.stopPropagation(); wheelDragZone = null; }
  });
  svCanvas.addEventListener('pointercancel', () => { wheelDragZone = null; });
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
      if (activeSession && doc && view) {
        if (!activeSession.viewInitialized) {
          doc.syncToCanvas(docCtx, scratch256, { x: 0, y: 0, w: doc.width, h: doc.height }, doc.paperVisible);
          doc.consumeDirty();
          view.fitDocument(doc.width, doc.height, w, h);
          activeSession.viewInitialized = true;
          initializedView = true;
        } else if (lastViewW > 0 && lastViewH > 0) {
          view.keepCenterOnResize(lastViewW, lastViewH, w, h);
        }
      }
      lastViewW = w; lastViewH = h;
      renderTabs();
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
    if (!thumbnailsEnabled || !doc) return;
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
    undoBtn.disabled = !history || !history.canUndo();
    redoBtn.disabled = !history || !history.canRedo();
    updateDocumentTitleAndTabs();
  }

  function updateDocumentTitleAndTabs() {
    if (activeSession) {
      document.title = (activeSession.isUnsaved() ? '● ' : '') + activeSession.name + ' — Stage 4B';
    } else {
      document.title = 'Stage 4B — Painting App (No documents)';
    }
    // Update unsaved dots & names in-place for speed (full re-render only on add/close/switch)
    const tabs = tabListEl ? tabListEl.querySelectorAll('.doc-tab[data-doc-id]') : [];
    if (tabs.length !== docManager.sessions.length) {
      renderTabs();
      return;
    }
    for (let i = 0; i < tabs.length; i++) {
      const s = docManager.sessions[i];
      const dot = tabs[i].querySelector('.doc-tab-dot');
      const nm = tabs[i].querySelector('.doc-tab-name');
      if (dot && s) dot.classList.toggle('visible', s.isUnsaved());
      if (nm && s && nm.textContent !== s.name) nm.textContent = s.name;
    }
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
    if (!doc) return;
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
  let layerDragState = null; // { nodeId, pointerId, startX, startY, active, rowEl }
  let suppressNextLayerRowClick = false;

  function clearLayerDragVisuals() {
    layersListEl.querySelectorAll('.layer-row').forEach(r => r.classList.remove('drop-above', 'drop-below', 'drop-inside', 'dragging'));
  }

  function updateLayerDragTarget(clientY) {
    layersListEl.querySelectorAll('.layer-row').forEach(r => r.classList.remove('drop-above', 'drop-below', 'drop-inside'));
    dragTarget = null;
    const rows = Array.from(layersListEl.querySelectorAll('.layer-row[data-layer-id]'));
    if (rows.length === 0) return;
    for (const r of rows) {
      const rect = r.getBoundingClientRect();
      if (clientY >= rect.top && clientY <= rect.bottom) {
        const targetId = parseInt(r.getAttribute('data-layer-id'), 10);
        const tInfo = doc.findNodeInfo(targetId);
        if (!tInfo) break;
        const frac = (clientY - rect.top) / Math.max(1, rect.height);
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
        return;
      }
    }
    // Clamp gracefully when dragging above the top row or below the bottom row
    const firstRect = rows[0].getBoundingClientRect();
    if (clientY < firstRect.top) {
      const topId = parseInt(rows[0].getAttribute('data-layer-id'), 10);
      const tInfo = doc.findNodeInfo(topId);
      if (tInfo) {
        rows[0].classList.add('drop-above');
        dragTarget = { parentId: tInfo.parent ? tInfo.parent.id : null, index: tInfo.index + 1 };
      }
      return;
    }
    const lastRow = rows[rows.length - 1];
    const lastRect = lastRow.getBoundingClientRect();
    if (clientY > lastRect.bottom) {
      const botId = parseInt(lastRow.getAttribute('data-layer-id'), 10);
      const tInfo = doc.findNodeInfo(botId);
      if (tInfo) {
        lastRow.classList.add('drop-below');
        dragTarget = { parentId: tInfo.parent ? tInfo.parent.id : null, index: tInfo.index };
      }
    }
  }

  function finishLayerDrag(commit) {
    const st = layerDragState;
    const nid = dragNodeId;
    const tgt = dragTarget;
    layerDragState = null;
    dragNodeId = null;
    dragTarget = null;
    clearLayerDragVisuals();
    if (commit && st && st.active && nid !== null && tgt) {
      suppressNextLayerRowClick = true;
      setTimeout(() => { suppressNextLayerRowClick = false; }, 0);
      const res = history.moveNode(nid, tgt.parentId, tgt.index);
      if (!res.ok) showNotice(res.reason, nid);
      else { flushDirtyDocument(); renderLayersPanel(false); updateViewControls(); }
    }
  }

  window.addEventListener('pointermove', ev => {
    if (!layerDragState || layerDragState.pointerId !== ev.pointerId) return;
    if (!layerDragState.active) {
      if (Math.hypot(ev.clientX - layerDragState.startX, ev.clientY - layerDragState.startY) < 5) return;
      layerDragState.active = true;
      dragNodeId = layerDragState.nodeId;
      dragTarget = null;
      if (layerDragState.rowEl) {
        layerDragState.rowEl.classList.add('dragging');
        try { layerDragState.rowEl.setPointerCapture(ev.pointerId); } catch (_) {}
      }
    }
    ev.preventDefault();
    updateLayerDragTarget(ev.clientY);
  });
  window.addEventListener('pointerup', ev => {
    if (!layerDragState || layerDragState.pointerId !== ev.pointerId) return;
    finishLayerDrag(true);
  });
  window.addEventListener('pointercancel', ev => {
    if (!layerDragState || layerDragState.pointerId !== ev.pointerId) return;
    finishLayerDrag(false);
  });

  function closeLayerCtxMenu() {
    if (layerCtxMenu) layerCtxMenu.classList.remove('open');
  }

  function doMergeDown(nodeId) {
    if (!doc || !history) return;
    if (isAnyTransformActive()) { showNotice('Apply or cancel transform before merging layers'); return; }
    const res = history.mergeDown(nodeId || doc.activeLayerId);
    if (!res.ok) { showNotice(res.reason); return; }
    flushDirtyDocument();
    updateLayerThumb(res.targetId);
    renderLayersPanel(false);
    drawPersistentOverlay();
    updateViewControls();
  }

  function startInlineLayerRename(nodeId) {
    if (!doc) return;
    const node = doc.getLayerById(nodeId);
    if (!node) return;
    const row = layersListEl.querySelector(`.layer-row[data-layer-id="${nodeId}"]`);
    if (!row) return;
    const mainCol = row.querySelector('.layer-main');
    const nameEl = row.querySelector('.layer-name');
    if (!mainCol || !nameEl) return;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'layer-name-input';
    input.value = node.name;
    let done = false;
    function finish(commit) {
      if (done) return;
      done = true;
      if (commit) {
        const t = input.value.trim();
        if (t && t !== node.name) history.setNodeProp(node.id, 'name', t);
      }
      renderLayersPanel(false);
      updateViewControls();
    }
    input.addEventListener('keydown', ke => {
      ke.stopPropagation();
      if (ke.key === 'Enter') { ke.preventDefault(); finish(true); }
      else if (ke.key === 'Escape') { ke.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
    mainCol.replaceChild(input, nameEl);
    input.focus();
    input.select();
  }

  function positionFixedContextMenu(menuEl, clientX, clientY) {
    menuEl.classList.add('open');
    const mw = menuEl.offsetWidth || 210;
    const mh = menuEl.offsetHeight || 240;
    const left = Math.max(6, Math.min(window.innerWidth - mw - 6, clientX));
    const top = Math.max(6, Math.min(window.innerHeight - mh - 6, clientY));
    menuEl.style.left = left + 'px';
    menuEl.style.top = top + 'px';
  }

  function openLayerCtxMenu(nodeId, clientX, clientY) {
    if (!layerCtxMenu || !doc || !history) return;
    const node = doc.getLayerById(nodeId);
    if (!node) return;
    closeAllMenus();
    closeFavCtxMenu();
    if (blendMenuPopup.classList.contains('open')) cancelBlendMenuPreview();

    // Select the right-clicked layer so visual context matches the menu
    if (doc.activeLayerId !== node.id) {
      doc.activeLayerId = node.id;
      if (!node.mask && doc.paintTarget === 'mask') doc.paintTarget = 'layer';
      renderLayersPanel(false);
      syncBrushControls();
      drawPersistentOverlay();
      updateViewControls();
    }

    layerCtxMenu.textContent = '';

    const addItem = (label, onClick, opts) => {
      const o = opts || {};
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'menuitem');
      if (o.danger) btn.classList.add('danger');
      if (o.disabled) btn.disabled = true;
      if (o.title) btn.title = o.title;

      const left = document.createElement('span');
      left.className = 'lctx-left';
      const chk = document.createElement('span');
      chk.className = 'lctx-chk';
      chk.textContent = o.checked ? '✓' : '';
      const txt = document.createElement('span');
      txt.textContent = label;
      left.append(chk, txt);
      btn.appendChild(left);

      if (o.shortcut) {
        const key = document.createElement('span');
        key.className = 'lctx-key';
        key.textContent = o.shortcut;
        btn.appendChild(key);
      }

      btn.addEventListener('click', ev => {
        ev.stopPropagation();
        if (btn.disabled) return;
        closeLayerCtxMenu();
        onClick();
      });
      layerCtxMenu.appendChild(btn);
    };

    const addSep = () => {
      const sep = document.createElement('div');
      sep.className = 'lctx-sep';
      sep.setAttribute('role', 'separator');
      layerCtxMenu.appendChild(sep);
    };

    // Core layer management
    addItem('Rename…', () => startInlineLayerRename(node.id));
    addItem('Duplicate', () => {
      const n = history.duplicateActiveNode();
      if (!n) return;
      flushDirtyDocument();
      renderLayersPanel(true);
      updateViewControls();
    });

    const mergeCheck = history.canMergeDown(node.id);
    addItem('Merge Down', () => doMergeDown(node.id), {
      disabled: !mergeCheck.ok,
      title: mergeCheck.ok ? 'Merge this layer into the layer directly below' : mergeCheck.reason,
      shortcut: hotkeys.getPrimaryShortcut('layer.mergeDown') || 'Ctrl+E'
    });

    addSep();

    // Toggles & flags
    const clipCheck = doc.canClipNode(node.id);
    const clipDisabled = !node.clipped && !clipCheck.ok;
    addItem('Clip to Layer Below', () => {
      history.setNodeProp(node.id, 'clipped', !node.clipped);
      flushDirtyDocument();
      renderLayersPanel(false);
      updateViewControls();
    }, {
      checked: Boolean(node.clipped),
      disabled: clipDisabled,
      title: clipDisabled ? clipCheck.reason : 'Clip to layer or isolated group below'
    });

    if (node.kind === 'layer') {
      addItem('Reference Layer', () => {
        history.setNodeProp(node.id, 'reference', !node.reference);
        renderLayersPanel(false);
      }, { checked: Boolean(node.reference) });

      if (!node.isVector) {
        addItem('Alpha Lock', () => {
          history.setNodeProp(node.id, 'alphaLock', !node.alphaLock);
          renderLayersPanel(false);
        }, { checked: Boolean(node.alphaLock) });
      }
    } else if (node.kind === 'group') {
      addItem('Isolated Group', () => {
        history.setNodeProp(node.id, 'isolated', !node.isolated);
        flushDirtyDocument();
        renderLayersPanel(false);
        updateViewControls();
      }, { checked: Boolean(node.isolated), title: 'Toggle isolated vs pass-through group compositing' });
    }

    addItem(node.visible ? 'Hide' : 'Show', () => {
      history.setNodeProp(node.id, 'visible', !node.visible);
      flushDirtyDocument();
      renderLayersPanel(false);
      updateViewControls();
    });

    addItem(node.locked ? 'Unlock' : 'Lock', () => {
      history.setNodeProp(node.id, 'locked', !node.locked);
      renderLayersPanel(false);
    });

    addSep();

    // Masks, vector rasterization, grouping
    if (!node.mask) {
      addItem('Add Layer Mask', () => {
        history.addMask(node.id);
        updateLayerThumb(node.id);
        flushDirtyDocument();
        renderLayersPanel(false);
        updateViewControls();
      });
    } else {
      addItem('Edit Mask', () => {
        doc.activeLayerId = node.id;
        doc.paintTarget = 'mask';
        renderLayersPanel(false);
        updateViewControls();
      }, { checked: doc.paintTarget === 'mask' });

      addItem(node.mask.enabled ? 'Disable Mask' : 'Enable Mask', () => {
        history.toggleMaskEnabled(node.id);
        flushDirtyDocument();
        renderLayersPanel(false);
      });

      if (node.kind === 'layer') {
        addItem('Apply Mask', () => {
          history.applyMaskToLayer(node.id);
          flushDirtyDocument();
          updateLayerThumb(node.id);
          renderLayersPanel(false);
          updateViewControls();
        });
      }

      addItem('Delete Mask', () => {
        history.deleteMask(node.id);
        flushDirtyDocument();
        renderLayersPanel(false);
        updateViewControls();
      });
    }

    if (node.isVector) {
      addItem('Rasterize Vector Layer', () => {
        history.rasterizeVectorLayer(node.id);
        flushDirtyDocument();
        renderLayersPanel(false);
        drawPersistentOverlay();
        updateViewControls();
      });
    }

    addItem('Wrap in New Group', () => {
      const g = history.wrapActiveInGroup();
      if (!g) return;
      flushDirtyDocument();
      renderLayersPanel(false);
      updateViewControls();
    });

    addSep();

    // Destructive actions
    if (node.kind === 'layer') {
      const clearPerm = history.checkEditPermission('clear');
      addItem('Clear Layer', () => {
        const r = history.clearActive();
        if (!r.ok) { showNotice(r.reason, r.layerId); return; }
        if (r.changed) { flushDirtyDocument(); updateLayerThumb(r.layerId); renderLayersPanel(false); }
      }, {
        disabled: !clearPerm.ok,
        title: clearPerm.ok ? 'Clear layer contents (or active selection)' : clearPerm.reason,
        shortcut: 'Del'
      });
    }

    const info = doc.findNodeInfo(node.id);
    const isLastLayer = Boolean(info && doc.rootChildren.length <= 1 && info.parent === null && node.kind !== 'group');
    addItem('Delete', () => {
      const r = history.deleteNode(node.id);
      if (!r.ok) { showNotice(r.reason); return; }
      flushDirtyDocument();
      renderLayersPanel(false);
      updateViewControls();
    }, {
      danger: true,
      disabled: isLastLayer,
      title: isLastLayer ? 'Cannot delete the last remaining layer' : 'Delete this layer'
    });

    positionFixedContextMenu(layerCtxMenu, clientX, clientY);
  }

  function openPaperCtxMenu(clientX, clientY) {
    if (!layerCtxMenu || !doc) return;
    closeAllMenus();
    closeFavCtxMenu();
    layerCtxMenu.textContent = '';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'menuitem');
    const left = document.createElement('span');
    left.className = 'lctx-left';
    const chk = document.createElement('span');
    chk.className = 'lctx-chk';
    chk.textContent = doc.paperVisible ? '✓' : '';
    const txt = document.createElement('span');
    txt.textContent = 'Show Paper Background';
    left.append(chk, txt);
    btn.appendChild(left);
    btn.addEventListener('click', ev => {
      ev.stopPropagation();
      closeLayerCtxMenu();
      doc.paperVisible = !doc.paperVisible;
      doc.invalidateCache();
      doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
      flushDirtyDocument();
      renderLayersPanel(false);
    });
    layerCtxMenu.appendChild(btn);
    positionFixedContextMenu(layerCtxMenu, clientX, clientY);
  }

  document.addEventListener('pointerdown', ev => {
    if (layerCtxMenu && layerCtxMenu.classList.contains('open') && !layerCtxMenu.contains(ev.target)) {
      closeLayerCtxMenu();
    }
  }, true);
  if (layersListEl) {
    layersListEl.addEventListener('scroll', closeLayerCtxMenu, { passive: true });
  }

  function renderLayersPanel(refreshAllThumbs) {
    layersListEl.textContent = '';
    if (!doc) {
      const emptyMsg = document.createElement('div');
      emptyMsg.style.cssText = 'padding:12px 8px;font-size:11px;color:var(--muted);text-align:center;';
      emptyMsg.textContent = 'No document open.';
      layersListEl.appendChild(emptyMsg);
      layerOpSlider.disabled = layerOpNum.disabled = true;
      blendMenuBtn.disabled = true;
      blendMenuLabel.textContent = '—';
      clipToggleBtn.disabled = true;
      targetMaskBtn.disabled = true;
      maskActionsRow.classList.remove('open');
      renderAdjustmentInspector(null);
      updateUndoButtons();
      return;
    }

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

        // Grip + full-row pointer drag-and-drop reorder / group nesting (pen & mouse friendly)
        const grip = document.createElement('span');
        grip.className = 'layer-grip'; grip.textContent = '≡'; grip.title = 'Drag to reorder or drop into group (Esc cancels)';

        const beginRowDrag = (ev, immediate) => {
          if (ev.button !== 0) return;
          if (!immediate && ev.target && ev.target.closest && ev.target.closest('button, input')) return;
          if (immediate) ev.preventDefault();
          layerDragState = {
            nodeId: node.id,
            pointerId: ev.pointerId,
            startX: ev.clientX,
            startY: ev.clientY,
            active: Boolean(immediate),
            rowEl: row
          };
          if (immediate) {
            dragNodeId = node.id;
            dragTarget = null;
            row.classList.add('dragging');
            try { row.setPointerCapture(ev.pointerId); } catch (_) {}
          }
        };
        grip.addEventListener('pointerdown', ev => { ev.stopPropagation(); beginRowDrag(ev, true); });
        row.addEventListener('pointerdown', ev => beginRowDrag(ev, false));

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

          const refBtn = document.createElement('button');
          refBtn.type = 'button'; refBtn.className = 'ref-toggle' + (node.reference ? ' on' : '');
          refBtn.textContent = 'Ref';
          refBtn.title = node.reference ? 'Reference layer (active — click to unmark)' : 'Mark as reference layer (stops vector eraser in Reference scope)';
          refBtn.setAttribute('aria-label', 'Toggle reference on ' + node.name);
          refBtn.addEventListener('click', ev => { ev.stopPropagation(); history.setNodeProp(node.id, 'reference', !node.reference); renderLayersPanel(false); });
          row.appendChild(refBtn);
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
          if (node.isVector) {
            const vBadge = document.createElement('span');
            vBadge.className = 'vec-badge';
            vBadge.textContent = node.newerEngineLocked ? 'V🔒' : 'V';
            vBadge.title = node.newerEngineLocked
              ? 'Vector layer from a newer stroke engine (locked to protect saved picture)'
              : `Vector layer (${(node.strokes || []).length} strokes)`;
            row.appendChild(vBadge);
          }
          let thumb = thumbCache.get(node.id);
          if (!thumb) { updateLayerThumb(node.id); thumb = thumbCache.get(node.id); }
          if (thumb) {
            thumb.classList.toggle('active-target', isSelected && doc.paintTarget === 'layer');
            thumb.onclick = ev => { ev.stopPropagation(); doc.activeLayerId = node.id; doc.paintTarget = 'layer'; renderLayersPanel(false); syncBrushControls(); drawPersistentOverlay(); updateViewControls(); };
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
        nameEl.title = 'Double-click to rename · Right-click row for layer actions';
        nameEl.addEventListener('dblclick', ev => {
          ev.stopPropagation();
          startInlineLayerRename(node.id);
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
          if (suppressNextLayerRowClick) return;
          doc.activeLayerId = node.id;
          if (!node.mask && doc.paintTarget === 'mask') doc.paintTarget = 'layer';
          renderLayersPanel(false); syncBrushControls(); drawPersistentOverlay(); updateViewControls();
        });
        row.addEventListener('contextmenu', ev => {
          ev.preventDefault();
          ev.stopPropagation();
          openLayerCtxMenu(node.id, ev.clientX, ev.clientY);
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
    paperRow.addEventListener('contextmenu', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      openPaperCtxMenu(ev.clientX, ev.clientY);
    });
    layersListEl.appendChild(paperRow);

    // Sync controls below layers list
    const active = doc.getActiveLayer();
    const pct = active ? Math.round(active.opacity * 100) : 100;
    layerOpSlider.value = layerOpNum.value = String(pct);
    layerOpSlider.disabled = layerOpNum.disabled = !active;

    const blendSupported = Boolean(active && (active.kind === 'layer' || (active.kind === 'group' && active.isolated)));
    blendMenuBtn.disabled = !blendSupported;
    blendMenuBtn.title = !active ? 'No active layer'
      : active.kind === 'adjustment' ? 'Adjustment layers have no blend mode of their own'
      : (active.kind === 'group' && !active.isolated) ? 'Pass-through groups have no blend mode of their own'
      : 'Blend mode (hover to preview)';
    blendMenuLabel.textContent = !active ? '—'
      : active.kind === 'adjustment' ? 'Adjustment'
      : (active.kind === 'group' && !active.isolated) ? 'Pass-through'
      : (B.BLEND_MODE_LABELS[active.blendMode] || active.blendMode);

    const clipCheck = active ? doc.canClipNode(active.id) : { ok: false, reason: 'No active layer' };
    const clipDisabled = !active || (!active.clipped && !clipCheck.ok);
    clipToggleBtn.disabled = clipDisabled;
    clipToggleBtn.title = clipDisabled ? clipCheck.reason : 'Clip to layer or isolated group below';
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
    if (typeof syncBrushControls === 'function') syncBrushControls();
  }

  // Layer actions
  let opDragStartValue = null;
  layerOpSlider.addEventListener('pointerdown', () => { if (!doc) return; const a = doc.getActiveLayer(); opDragStartValue = a ? a.opacity : null; });
  layerOpSlider.addEventListener('input', () => {
    if (!doc) return;
    const a = doc.getActiveLayer(); if (!a) return;
    if (opDragStartValue === null) opDragStartValue = a.opacity;
    const val = Math.max(0, Math.min(100, parseInt(layerOpSlider.value, 10) || 0));
    a.opacity = val / 100; layerOpNum.value = String(val);
    doc.invalidateStructure(); doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height }); flushDirtyDocument();
  });
  layerOpSlider.addEventListener('change', () => {
    if (!doc) return;
    const a = doc.getActiveLayer(); if (!a) return;
    const newOp = Math.max(0, Math.min(100, parseInt(layerOpSlider.value, 10) || 0)) / 100;
    const oldOp = opDragStartValue !== null ? opDragStartValue : a.opacity;
    opDragStartValue = null;
    if (oldOp !== newOp) { history.setNodeProp(a.id, 'opacity', newOp, oldOp); flushDirtyDocument(); renderLayersPanel(false); }
  });
  layerOpNum.addEventListener('change', () => {
    if (!doc) return;
    const a = doc.getActiveLayer(); if (!a) return;
    history.setNodeProp(a.id, 'opacity', Math.max(0, Math.min(100, parseInt(layerOpNum.value, 10) || 0)) / 100);
    flushDirtyDocument(); renderLayersPanel(false);
  });

  clipToggleBtn.addEventListener('click', () => {
    if (!doc) return;
    const a = doc.getActiveLayer(); if (!a) return;
    history.setNodeProp(a.id, 'clipped', !a.clipped);
    flushDirtyDocument(); renderLayersPanel(false); updateViewControls();
  });
  targetLayerBtn.addEventListener('click', () => { if (!doc) return; doc.paintTarget = 'layer'; renderLayersPanel(false); updateViewControls(); });
  targetMaskBtn.addEventListener('click', () => { if (!doc) return; const a = doc.getActiveLayer(); if (a && a.mask) { doc.paintTarget = 'mask'; renderLayersPanel(false); updateViewControls(); } });
  maskToggleBtn.addEventListener('click', () => { if (!doc) return; const a = doc.getActiveLayer(); if (a && a.mask) { history.toggleMaskEnabled(a.id); flushDirtyDocument(); renderLayersPanel(false); } });
  maskApplyBtn.addEventListener('click', () => { if (!doc) return; const a = doc.getActiveLayer(); if (a && a.kind === 'layer' && a.mask) { history.applyMaskToLayer(a.id); flushDirtyDocument(); updateLayerThumb(a.id); renderLayersPanel(false); updateViewControls(); } });
  maskDeleteBtn.addEventListener('click', () => { if (!doc) return; const a = doc.getActiveLayer(); if (a && a.mask) { history.deleteMask(a.id); flushDirtyDocument(); renderLayersPanel(false); updateViewControls(); } });

  layerAddBtn.addEventListener('click', () => { adjMenu.classList.remove('open'); if (!doc) return; const n = history.addLayerAboveActive(); flushDirtyDocument(); updateLayerThumb(n.id); renderLayersPanel(false); drawPersistentOverlay(); updateViewControls(); });
  if (layerAddVecBtn) {
    layerAddVecBtn.addEventListener('click', () => {
      adjMenu.classList.remove('open');
    if (layerAdjBtn) layerAdjBtn.setAttribute('aria-expanded', 'false');
      if (!doc) return;
      const n = history.addVectorLayerAboveActive();
      flushDirtyDocument(); updateLayerThumb(n.id); renderLayersPanel(false); drawPersistentOverlay(); updateViewControls();
    });
  }
  layerGroupBtn.addEventListener('click', () => { adjMenu.classList.remove('open'); if (!doc) return; const g = history.wrapActiveInGroup(); if (!g) return; flushDirtyDocument(); renderLayersPanel(false); updateViewControls(); });
  layerAdjBtn.addEventListener('click', ev => {
    ev.stopPropagation();
    if (!doc) return;
    const wasOpen = adjMenu.classList.contains('open');
    closeAllMenus();
    if (!wasOpen) {
      adjMenu.classList.add('open');
      layerAdjBtn.setAttribute('aria-expanded', 'true');
      positionPopupMenu(layerAdjBtn, adjMenu, 4);
    }
  });
  adjMenu.querySelectorAll('[data-add-adj]').forEach(btn => btn.addEventListener('click', () => {
    adjMenu.classList.remove('open');
    if (layerAdjBtn) layerAdjBtn.setAttribute('aria-expanded', 'false');
    if (!doc) return;
    history.addAdjustmentAboveActive(btn.getAttribute('data-add-adj'));
    flushDirtyDocument(); renderLayersPanel(false); updateViewControls();
  }));
  layerMaskBtn.addEventListener('click', () => {
    adjMenu.classList.remove('open');
    if (layerAdjBtn) layerAdjBtn.setAttribute('aria-expanded', 'false');
    if (!doc) return;
    const a = doc.getActiveLayer(); if (!a) return;
    if (a.mask) { doc.paintTarget = 'mask'; renderLayersPanel(false); updateViewControls(); return; }
    history.addMask(a.id); updateLayerThumb(a.id); flushDirtyDocument(); renderLayersPanel(false); updateViewControls();
  });
  layerDupBtn.addEventListener('click', () => { if (!doc) return; const n = history.duplicateActiveNode(); if (!n) return; flushDirtyDocument(); renderLayersPanel(true); updateViewControls(); });
  layerClearBtn.addEventListener('click', () => {
    if (!doc) return;
    const r = history.clearActive();
    if (!r.ok) { showNotice(r.reason, r.layerId); return; }
    if (r.changed) { flushDirtyDocument(); updateLayerThumb(r.layerId); renderLayersPanel(false); }
  });
  layerDelBtn.addEventListener('click', () => {
    if (!doc) return;
    const r = history.deleteNode(doc.activeLayerId);
    if (!r.ok) { showNotice(r.reason); return; }
    flushDirtyDocument(); renderLayersPanel(false); updateViewControls();
  });

  function doUndo() {
    if (!doc || !history || engine.active || activeVecEraser) return;
    if (vecTransform) cancelTransform();
    const res = history.undo(); if (!res) return;
    flushDirtyDocument();
    for (const id of res.dirtyLayerIds) updateLayerThumb(id);
    renderLayersPanel(false); drawPersistentOverlay(); updateViewControls();
  }
  function doRedo() {
    if (!doc || !history || engine.active || activeVecEraser) return;
    if (vecTransform) cancelTransform();
    const res = history.redo(); if (!res) return;
    flushDirtyDocument();
    for (const id of res.dirtyLayerIds) updateLayerThumb(id);
    renderLayersPanel(false); drawPersistentOverlay(); updateViewControls();
  }
  undoBtn.addEventListener('click', doUndo);
  redoBtn.addEventListener('click', doRedo);

  // Import & Export & Open Image as Document
  function importImageFileAsLayer(file) {
    if (!file) return;
    if (!doc) { openImageFileAsDocument(file); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const lay = history.importImageAsLayer(img, file.name.replace(/\.[^.]+$/, '') || 'Imported');
      flushDirtyDocument(); updateLayerThumb(lay.id); renderLayersPanel(false); updateViewControls();
    };
    img.onerror = () => { URL.revokeObjectURL(url); showNotice('Could not load image file'); };
    img.src = url;
  }

  function openImageSourceAsDocument(imgSource, width, height, name) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const check = docManager.validateNewDocument({ width: w, height: h, initialLayers: 1 });
    if (!check.ok) { showNotice(check.reason); return null; }
    let newDoc;
    try {
      newDoc = new C.CompositingDocument(w, h, { initialLayers: 1, paperVisible: true });
    } catch (err) {
      showNotice(err instanceof RangeError ? `Not enough memory to open ${w}×${h} image.` : String(err));
      return null;
    }
    const lay = newDoc.rootChildren[0];
    lay.name = name || 'Image';
    if (imgSource instanceof ImageData) {
      const src = imgSource.data;
      const dst = lay.pixels;
      for (let i = 0; i < dst.length; i += 4) {
        const a = src[i + 3];
        if (a === 255) { dst[i] = src[i]; dst[i + 1] = src[i + 1]; dst[i + 2] = src[i + 2]; dst[i + 3] = 255; }
        else if (a > 0) { const f = a / 255; dst[i] = Math.round(src[i] * f); dst[i + 1] = Math.round(src[i + 1] * f); dst[i + 2] = Math.round(src[i + 2] * f); dst[i + 3] = a; }
      }
    } else {
      const tmp = document.createElement('canvas');
      tmp.width = w; tmp.height = h;
      const tctx = tmp.getContext('2d', { willReadFrequently: true });
      tctx.drawImage(imgSource, 0, 0, w, h);
      const src = tctx.getImageData(0, 0, w, h).data;
      const dst = lay.pixels;
      for (let i = 0; i < dst.length; i += 4) {
        const a = src[i + 3];
        if (a === 255) { dst[i] = src[i]; dst[i + 1] = src[i + 1]; dst[i + 2] = src[i + 2]; dst[i + 3] = 255; }
        else if (a > 0) { const f = a / 255; dst[i] = Math.round(src[i] * f); dst[i + 1] = Math.round(src[i + 1] * f); dst[i + 2] = Math.round(src[i + 2] * f); dst[i + 3] = a; }
      }
    }
    newDoc.markDirty({ x: 0, y: 0, w, h });
    // Spec 4A: Opened photo starts with no fileHandle (never saved as .ora) and clean until edited so closing an unedited reference photo doesn't nag!
    const res = docManager.addExistingDocument({
      doc: newDoc,
      name: name || 'Image',
      fileHandle: null,
      initialUnsaved: false,
      activate: true
    });
    if (!res.ok) { showNotice(res.reason); return null; }
    syncActiveSession();
    return res.session;
  }

  function openImageFileAsDocument(file) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const base = file.name ? file.name.replace(/\.[^.]+$/, '') : 'Image';
      openImageSourceAsDocument(img, img.naturalWidth || img.width, img.naturalHeight || img.height, base || 'Image');
    };
    img.onerror = () => { URL.revokeObjectURL(url); showNotice('Could not open image file'); };
    img.src = url;
  }

  // ==================== STAGE 4B: FILE WORKER, SAVE CONTROLLER, OPEN & RECENT ====================
  const workerClient = FW.createClient('../shared/file/ora-worker.js');
  const recentStore = Rec.createRecentStore();
  let savingProgressText = '';
  let lastFileMessage = null;
  let onSessionSavedHooks = [];

  function showFileMessage(title, lead, items) {
    lastFileMessage = { title, lead, items: items ? items.slice() : [] };
    if (!fmBackdrop) return;
    if (fmTitle) fmTitle.textContent = title || 'Notice';
    if (fmLead) fmLead.textContent = lead || '';
    if (fmList) {
      fmList.textContent = '';
      if (items && items.length > 0) {
        fmList.style.display = 'block';
        for (let i = 0; i < items.length; i++) {
          const li = document.createElement('li');
          li.textContent = items[i];
          fmList.appendChild(li);
        }
      } else {
        fmList.style.display = 'none';
      }
    }
    fmBackdrop.classList.add('open');
  }
  function closeFileMessage() { if (fmBackdrop) fmBackdrop.classList.remove('open'); }
  if (fmCloseBtn) fmCloseBtn.addEventListener('click', closeFileMessage);
  if (fmOkBtn) fmOkBtn.addEventListener('click', closeFileMessage);
  if (fmBackdrop) fmBackdrop.addEventListener('click', ev => { if (ev.target === fmBackdrop) closeFileMessage(); });

  const saveController = SC.createSaveController({
    workerClient,
    triggerDownload: (blob, filename) => triggerDownload(blob, filename),
    onProgress: (session, name, frac) => {
      if (frac === null || frac === undefined) {
        savingProgressText = '';
      } else {
        const pct = Math.max(0, Math.min(100, Math.round(frac * 100)));
        savingProgressText = `Saving ${name}… ${pct}%`;
      }
      updateViewControls();
    },
    onSaved: async (session, info) => {
      if (session.fileHandle) {
        await recentStore.add({ name: session.name, handle: session.fileHandle, thumbnailPng: info.thumbnailPng });
        refreshRecentUI();
      }
      for (let i = 0; i < onSessionSavedHooks.length; i++) {
        try { await onSessionSavedHooks[i](session, info); } catch (_) {}
      }
      renderTabs();
      updateViewControls();
      showNotice(`Saved ${session.name}`);
    },
    onError: (session, msg) => {
      updateViewControls();
      showFileMessage('Could not save document', msg, []);
    }
  });

  async function doSave(saveAs, extraOpts) {
    if (!activeSession) return { ok: false, cancelled: false, error: 'No active document' };
    if (transform && transform.active) applyTransform();
    const opts = Object.assign({ saveAs: Boolean(saveAs) }, extraOpts || {});
    return saveController.saveSession(activeSession, opts);
  }

  async function openOraBytes(bytes, name, handle, opts) {
    const o = opts || {};
    // 1. Check if this file handle is already open (DC4)
    if (handle || o.fileKey) {
      const existing = await docManager.findSessionByHandle(handle, o.fileKey);
      if (existing) {
        await requestSwitchToSession(existing.id);
        return { ok: true, session: existing, alreadyOpen: true, warnings: [] };
      }
    }
    // 2. Decode & strictly validate entire archive BEFORE creating a document (OR8)
    let parsed;
    try {
      parsed = await Ora.readOra(bytes);
    } catch (err) {
      const msg = (err && err.message) ? err.message : String(err);
      if (!o.silent) showFileMessage(`Could not open "${name || 'file.ora'}"`, msg, []);
      return { ok: false, error: msg, warnings: [] };
    }

    // 3. Check memory budget before adding to workspace
    const addRes = docManager.addExistingDocument({
      doc: parsed.doc,
      name: name || 'Untitled.ora',
      fileHandle: handle || null,
      fileKey: o.fileKey || null,
      initialUnsaved: Boolean(o.initialUnsaved),
      activate: true
    });
    if (!addRes.ok) {
      if (!o.silent) showFileMessage(`Could not open "${name || 'file.ora'}"`, addRes.reason, []);
      return { ok: false, error: addRes.reason, warnings: parsed.warnings };
    }
    syncActiveSession();

    if (handle) {
      await recentStore.add({ name: addRes.session.name, handle, thumbnailPng: parsed.thumbnailPng });
      refreshRecentUI();
    }
    if (parsed.warnings.length > 0 && !o.silent) {
      showFileMessage(`Opened "${addRes.session.name}" with warnings`, 'The painting opened, with the following notes:', parsed.warnings);
    }
    return { ok: true, session: addRes.session, alreadyOpen: false, warnings: parsed.warnings };
  }

  async function openFileObject(file, handle) {
    if (!file) return { ok: false };
    const isOra = /\.ora$/i.test(file.name || '') || file.type === 'image/openraster';
    if (isOra) {
      const buf = new Uint8Array(await file.arrayBuffer());
      return openOraBytes(buf, file.name, handle || null);
    }
    openImageFileAsDocument(file);
    return { ok: true };
  }

  async function openFromFileHandle(handle) {
    if (!handle) return { ok: false };
    // Check if already open first (DC4)
    const existing = await docManager.findSessionByHandle(handle, null);
    if (existing) {
      await requestSwitchToSession(existing.id);
      return { ok: true, session: existing, alreadyOpen: true };
    }
    if (typeof handle.queryPermission === 'function') {
      try {
        let perm = await handle.queryPermission({ mode: 'read' });
        if (perm !== 'granted' && typeof handle.requestPermission === 'function') {
          perm = await handle.requestPermission({ mode: 'read' });
        }
        if (perm !== 'granted') {
          showFileMessage('Permission needed', `Browser denied read access to "${handle.name}".`, []);
          return { ok: false, error: 'permission-denied' };
        }
      } catch (err) {
        showFileMessage('Could not open file', String(err && err.message || err), []);
        return { ok: false, error: String(err) };
      }
    }
    try {
      const file = await handle.getFile();
      return openFileObject(file, handle);
    } catch (err) {
      showFileMessage('Could not open file', `Could not read "${handle.name}": ` + (err && err.message ? err.message : String(err)), []);
      return { ok: false, error: String(err) };
    }
  }

  async function doOpenDialog() {
    closeAllMenus();
    if (typeof window.showOpenFilePicker === 'function') {
      try {
        const handles = await window.showOpenFilePicker({
          multiple: false,
          types: [
            { description: 'OpenRaster & Images', accept: { 'image/openraster': ['.ora'], 'image/png': ['.png'], 'image/jpeg': ['.jpg', '.jpeg'], 'image/webp': ['.webp'] } }
          ]
        });
        if (handles && handles[0]) return openFromFileHandle(handles[0]);
      } catch (err) {
        if (err && err.name === 'AbortError') return { ok: false, cancelled: true };
        showFileMessage('Could not open picker', String(err && err.message || err), []);
        return { ok: false };
      }
      return { ok: false };
    }
    if (openDocFileInput) openDocFileInput.click();
    return { ok: true };
  }

  // Open Recent submenu + Empty Window recent list (hidden when file handles are unavailable!)
  let recentObjectUrls = [];
  function revokeRecentUrls() {
    for (let i = 0; i < recentObjectUrls.length; i++) URL.revokeObjectURL(recentObjectUrls[i]);
    recentObjectUrls.length = 0;
  }

  async function refreshRecentUI() {
    const supported = typeof window.showOpenFilePicker === 'function';
    if (menuRecentBtn) menuRecentBtn.style.display = supported ? '' : 'none';
    if (!supported) {
      if (emptyRecentWrap) emptyRecentWrap.style.display = 'none';
      return;
    }
    const items = await recentStore.list();
    revokeRecentUrls();

    function populateContainer(container, closeOnPick) {
      if (!container) return;
      container.textContent = '';
      if (items.length === 0) {
        const empty = document.createElement('div');
        empty.style.cssText = 'padding:8px 10px;font-size:11.5px;color:var(--muted);';
        empty.textContent = 'No recent files yet.';
        container.appendChild(empty);
        return;
      }
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'recent-item';
        if (it.thumbnailPng && it.thumbnailPng.length > 0) {
          const url = URL.createObjectURL(new Blob([it.thumbnailPng], { type: 'image/png' }));
          recentObjectUrls.push(url);
          const img = document.createElement('img');
          img.className = 'recent-thumb';
          img.src = url;
          img.alt = '';
          btn.appendChild(img);
        }
        const nm = document.createElement('span');
        nm.className = 'recent-name';
        nm.textContent = it.name;
        btn.appendChild(nm);
        btn.addEventListener('click', ev => {
          ev.stopPropagation();
          if (closeOnPick) closeAllMenus();
          openFromFileHandle(it.handle);
        });
        container.appendChild(btn);
      }
    }

    populateContainer(recentSubmenu, true);
    if (emptyRecentWrap && emptyRecentList) {
      emptyRecentWrap.style.display = items.length > 0 ? 'block' : 'none';
      populateContainer(emptyRecentList, false);
    }
  }

  if (menuRecentBtn && recentSubmenu) {
    const showRecent = async () => {
      await refreshRecentUI();
      const r = menuRecentBtn.getBoundingClientRect();
      recentSubmenu.style.top = Math.round(r.top) + 'px';
      recentSubmenu.style.left = Math.round(r.right + 2) + 'px';
      recentSubmenu.classList.add('open');
      menuRecentBtn.setAttribute('aria-expanded', 'true');
    };
    menuRecentBtn.addEventListener('pointerenter', showRecent);
    menuRecentBtn.addEventListener('click', ev => { ev.stopPropagation(); showRecent(); });
  }

  // Help -> Storage & Autosave modal
  async function openStorageDialog() {
    closeAllMenus();
    if (!stBackdrop) return;
    stBackdrop.classList.add('open');
    if (navigator.storage && typeof navigator.storage.estimate === 'function') {
      try {
        const est = await navigator.storage.estimate();
        const used = est.usage || 0;
        const quota = est.quota || 0;
        const pct = quota > 0 ? ((used / quota) * 100).toFixed(2) : '0';
        if (stSummary) stSummary.textContent = `Origin storage in use: ${Docs.formatMB(used)} of ${Docs.formatMB(quota)} (${pct}%).`;
      } catch (_) {
        if (stSummary) stSummary.textContent = 'Browser storage estimate is unavailable in this environment.';
      }
    } else if (stSummary) {
      stSummary.textContent = 'StorageManager API is unavailable in this browser.';
    }
    if (navigator.storage && typeof navigator.storage.persisted === 'function') {
      try {
        const isP = await navigator.storage.persisted();
        if (stPersistStatus) stPersistStatus.textContent = isP ? 'Storage persistence: Granted (browser will try not to evict autosaves).' : 'Storage persistence: Best-effort (browser may evict under space pressure).';
        if (stPersistBtn) stPersistBtn.disabled = isP;
      } catch (_) {}
    }
  }
  function closeStorageDialog() { if (stBackdrop) stBackdrop.classList.remove('open'); }
  if (storageBtn) storageBtn.addEventListener('click', openStorageDialog);
  if (stCloseBtn) stCloseBtn.addEventListener('click', closeStorageDialog);
  if (stOkBtn) stOkBtn.addEventListener('click', closeStorageDialog);
  if (stBackdrop) stBackdrop.addEventListener('click', ev => { if (ev.target === stBackdrop) closeStorageDialog(); });
  if (stPersistBtn) {
    stPersistBtn.addEventListener('click', async () => {
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        try {
          const granted = await navigator.storage.persist();
          if (stPersistStatus) stPersistStatus.textContent = granted ? 'Storage persistence: Granted.' : 'Storage persistence: Not granted by browser.';
          stPersistBtn.disabled = granted;
        } catch (_) {}
      }
    });
  }

  importBtn.addEventListener('click', () => { if (!doc) return; importFileInput.click(); });
  importFileInput.addEventListener('change', () => {
    const file = importFileInput.files && importFileInput.files[0];
    if (file) importImageFileAsLayer(file);
    importFileInput.value = '';
  });
  if (menuOpenBtn) menuOpenBtn.addEventListener('click', doOpenDialog);
  if (emptyOpenBtn) emptyOpenBtn.addEventListener('click', doOpenDialog);
  if (menuSaveBtn) menuSaveBtn.addEventListener('click', () => doSave(false));
  if (menuSaveAsBtn) menuSaveAsBtn.addEventListener('click', () => doSave(true));
  if (openDocFileInput) openDocFileInput.addEventListener('change', () => {
    const file = openDocFileInput.files && openDocFileInput.files[0];
    if (file) openFileObject(file, null);
    openDocFileInput.value = '';
  });

  // Drag-and-drop: onto Layers panel -> import image as layer; onto canvas -> open .ora or image as new document (with handle when supported!)
  function extractDroppedImageFile(ev) {
    const files = ev.dataTransfer && ev.dataTransfer.files;
    if (!files || !files.length) return null;
    for (let i = 0; i < files.length; i++) {
      if (files[i].type && files[i].type.startsWith('image/')) return files[i];
      if (/\.(png|jpe?g|webp|gif|bmp)$/i.test(files[i].name || '')) return files[i];
    }
    return null;
  }
  if (layersSectionEl) {
    layersSectionEl.addEventListener('dragover', ev => { ev.preventDefault(); ev.stopPropagation(); layersSectionEl.classList.add('drop-active'); });
    layersSectionEl.addEventListener('dragleave', () => { layersSectionEl.classList.remove('drop-active'); });
    layersSectionEl.addEventListener('drop', ev => {
      ev.preventDefault(); ev.stopPropagation(); layersSectionEl.classList.remove('drop-active');
      const file = extractDroppedImageFile(ev);
      if (file) importImageFileAsLayer(file);
    });
  }
  if (canvasHost) {
    canvasHost.addEventListener('dragover', ev => { ev.preventDefault(); canvasHost.classList.add('drop-active'); });
    canvasHost.addEventListener('dragleave', () => { canvasHost.classList.remove('drop-active'); });
    canvasHost.addEventListener('drop', async ev => {
      ev.preventDefault(); canvasHost.classList.remove('drop-active');
      const items = ev.dataTransfer && ev.dataTransfer.items;
      if (items && items.length > 0 && typeof items[0].getAsFileSystemHandle === 'function') {
        try {
          const handle = await items[0].getAsFileSystemHandle();
          if (handle && handle.kind === 'file') {
            await openFromFileHandle(handle);
            return;
          }
        } catch (_) {}
      }
      const files = ev.dataTransfer && ev.dataTransfer.files;
      if (files && files[0]) await openFileObject(files[0], null);
    });
  }

  function exportPngBlob(includePaper) {
    if (!doc) return Promise.reject(new Error('No active document'));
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
  function positionPopupMenu(btn, menu, gap) {
    const offset = gap !== undefined ? gap : 4;
    const r = btn.getBoundingClientRect();
    menu.style.top = Math.round(r.bottom + offset) + 'px';
    menu.style.left = Math.round(r.left) + 'px';
    menu.style.right = 'auto';
    // Clamp inside viewport right/bottom edges once visible
    const mr = menu.getBoundingClientRect();
    if (mr.right > window.innerWidth - 8) {
      menu.style.left = Math.max(8, Math.round(window.innerWidth - mr.width - 8)) + 'px';
    }
    if (mr.bottom > window.innerHeight - 8) {
      menu.style.top = Math.max(8, Math.round(r.top - mr.height - offset)) + 'px';
    }
  }

  // ==================== STAGE 4A: TABS, MULTI-DOCUMENT SWITCHING & DIALOGS ====================
  function syncActiveSession() {
    // Cancel ephemeral pointer/UI state from previous doc
    if (blendMenuPopup.classList.contains('open')) {
      blendMenuPopup.classList.remove('open');
      blendMenuBtn.setAttribute('aria-expanded', 'false');
      blendPreviewNodeId = null;
      blendPreviewOrigMode = null;
    }
    selDraft = null;
    polyPoints.length = 0;
    polyHoverDoc = null;
    trDrag = null;
    dragNodeId = null;
    dragTarget = null;
    pendingOverlayPos = null;

    activeSession = docManager.getActive();
    if (activeSession) {
      doc = activeSession.doc;
      history = activeSession.history;
      view = activeSession.view;
      selection = activeSession.selection;
      transform = activeSession.transform;
      thumbCache = activeSession.thumbCache;
      maskThumbCache = activeSession.maskThumbCache;
      symmetryState.axisX = activeSession.symmetryAxis.x;
      symmetryState.axisY = activeSession.symmetryAxis.y;
      engine.setDocument(doc, history);

      if (emptyOverlay) emptyOverlay.classList.remove('open');

      if (docCanvas.width !== doc.width || docCanvas.height !== doc.height) {
        docCanvas.width = doc.width;
        docCanvas.height = doc.height;
      }
      doc.syncToCanvas(docCtx, scratch256, { x: 0, y: 0, w: doc.width, h: doc.height }, doc.paperVisible);
      doc.consumeDirty();

      if (!activeSession.viewInitialized && viewCanvas.width > 0 && viewCanvas.height > 0) {
        view.fitDocument(doc.width, doc.height, viewCanvas.width, viewCanvas.height);
        activeSession.viewInitialized = true;
      }
      if (!transform.active && activeTool === 'transform') activeTool = 'brush';
    } else {
      doc = null;
      history = null;
      view = null;
      selection = null;
      transform = null;
      thumbCache = new Map();
      maskThumbCache = new Map();
      if (emptyOverlay) emptyOverlay.classList.add('open');
    }

    syncDocumentDependentControls();
    renderTabs();
    renderViewFull();
    renderLayersPanel(false);
    syncToolOptionsUI();
    updateViewControls();
  }

  function syncDocumentDependentControls() {
    const hasDoc = Boolean(doc);
    const hasMulti = docManager.sessions.length > 1;
    const viewCtrls = [fitBtn, actualBtn, zoomOutBtn, zoomInBtn, zoomSelect, rotCcwBtn, rotCwBtn, angleInput, flipHBtn, flipVBtn];
    viewCtrls.forEach(el => { if (el) el.disabled = !hasDoc; });
    const layerCtrls = [layerAddBtn, layerAddVecBtn, layerGroupBtn, layerAdjBtn, layerMaskBtn, layerDupBtn, layerClearBtn, layerDelBtn, targetLayerBtn];
    layerCtrls.forEach(el => { if (el) el.disabled = !hasDoc; });
    if (menuCloseBtn) menuCloseBtn.disabled = !hasDoc;
    if (menuSaveBtn) menuSaveBtn.disabled = !hasDoc;
    if (menuSaveAsBtn) menuSaveAsBtn.disabled = !hasDoc;
    if (importBtn) importBtn.disabled = !hasDoc;
    if (exportPaperBtn) exportPaperBtn.disabled = !hasDoc;
    if (exportTransBtn) exportTransBtn.disabled = !hasDoc;
    if (menuNextDocBtn) menuNextDocBtn.disabled = !hasMulti;
    if (menuPrevDocBtn) menuPrevDocBtn.disabled = !hasMulti;
  }

  function updateTabOverflowButton() {
    if (!tabListEl || !tabOverflowBtn) return;
    const overflows = tabListEl.scrollWidth > tabListEl.clientWidth + 2;
    tabOverflowBtn.classList.toggle('visible', overflows);
    if (!overflows && tabOverflowMenu) tabOverflowMenu.classList.remove('open');
  }

  function renderTabs() {
    if (!tabListEl) return;
    tabListEl.textContent = '';
    for (let i = 0; i < docManager.sessions.length; i++) {
      const s = docManager.sessions[i];
      const isActive = activeSession && s.id === activeSession.id;
      const tab = document.createElement('div');
      tab.className = 'doc-tab' + (isActive ? ' active' : '');
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
      tab.setAttribute('data-doc-id', s.id);
      tab.title = `${s.name} (${s.doc.width} × ${s.doc.height} px)`;

      const dot = document.createElement('span');
      dot.className = 'doc-tab-dot' + (s.isUnsaved() ? ' visible' : '');
      dot.title = 'Unsaved changes';

      const nameEl = document.createElement('span');
      nameEl.className = 'doc-tab-name';
      nameEl.textContent = s.name;

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'doc-tab-close';
      closeBtn.textContent = '×';
      closeBtn.title = `Close ${s.name}`;
      closeBtn.setAttribute('aria-label', `Close ${s.name}`);
      closeBtn.addEventListener('click', ev => {
        ev.stopPropagation();
        requestCloseSession(s.id);
      });

      tab.addEventListener('click', () => requestSwitchToSession(s.id));
      tab.append(dot, nameEl, closeBtn);
      tabListEl.appendChild(tab);
      if (isActive && typeof tab.scrollIntoView === 'function') {
        try { tab.scrollIntoView({ inline: 'nearest', block: 'nearest' }); } catch (_) {}
      }
    }
    updateDocumentTitleAndTabs();
    updateTabOverflowButton();
  }

  function openTabOverflowMenu() {
    if (!tabOverflowMenu) return;
    tabOverflowMenu.textContent = '';
    for (let i = 0; i < docManager.sessions.length; i++) {
      const s = docManager.sessions[i];
      const isActive = activeSession && s.id === activeSession.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'menu-item';
      const lbl = document.createElement('span');
      lbl.textContent = (s.isUnsaved() ? '● ' : '') + s.name;
      const meta = document.createElement('span');
      meta.className = 'menu-shortcut';
      meta.textContent = isActive ? '✓' : `${s.doc.width}×${s.doc.height}`;
      btn.append(lbl, meta);
      btn.addEventListener('click', ev => {
        ev.stopPropagation();
        tabOverflowMenu.classList.remove('open');
        requestSwitchToSession(s.id);
      });
      tabOverflowMenu.appendChild(btn);
    }
    tabOverflowMenu.classList.add('open');
    positionPopupMenu(tabOverflowBtn, tabOverflowMenu, 2);
  }

  if (tabOverflowBtn) {
    tabOverflowBtn.addEventListener('click', ev => {
      ev.stopPropagation();
      const wasOpen = tabOverflowMenu && tabOverflowMenu.classList.contains('open');
      closeAllMenus();
      if (!wasOpen) openTabOverflowMenu();
    });
  }
  window.addEventListener('resize', updateTabOverflowButton);

  // Transform switch prompt (Ask before switching when transform is active!)
  let pendingTrSwitchResolver = null;
  function closeTrSwitchDialog(choice) {
    if (tsBackdrop) tsBackdrop.classList.remove('open');
    const r = pendingTrSwitchResolver;
    pendingTrSwitchResolver = null;
    if (r) r(choice || 'stay');
  }
  function promptTransformSwitch() {
    if (!tsBackdrop) return Promise.resolve('stay');
    closeAllMenus();
    tsBackdrop.classList.add('open');
    return new Promise(resolve => { pendingTrSwitchResolver = resolve; });
  }
  if (tsCloseBtn) tsCloseBtn.addEventListener('click', () => closeTrSwitchDialog('stay'));
  if (tsStayBtn) tsStayBtn.addEventListener('click', () => closeTrSwitchDialog('stay'));
  if (tsDiscardBtn) tsDiscardBtn.addEventListener('click', () => closeTrSwitchDialog('cancel-transform'));
  if (tsApplyBtn) tsApplyBtn.addEventListener('click', () => closeTrSwitchDialog('apply'));
  if (tsBackdrop) tsBackdrop.addEventListener('click', ev => { if (ev.target === tsBackdrop) closeTrSwitchDialog('stay'); });

  async function requestSwitchToSession(id) {
    if (engine.active) return false;
    if (activeSession && activeSession.id === id) return true;
    if (!docManager.getById(id)) return false;
    if (transform && transform.active) {
      const choice = await promptTransformSwitch();
      if (choice === 'stay') return false;
      if (choice === 'apply') applyTransform();
      else if (choice === 'cancel-transform') cancelTransform();
    }
    if (activeSession) {
      activeSession.symmetryAxis.x = symmetryState.axisX;
      activeSession.symmetryAxis.y = symmetryState.axisY;
    }
    docManager.activate(id);
    syncActiveSession();
    return true;
  }

  async function requestSwitchDelta(delta) {
    if (engine.active || docManager.sessions.length <= 1) return false;
    const idx = docManager.getActiveIndex();
    if (idx < 0) return false;
    const nextIdx = (idx + delta + docManager.sessions.length) % docManager.sessions.length;
    return requestSwitchToSession(docManager.sessions[nextIdx].id);
  }

  // Close Unsaved Dialog (DC5)
  let pendingCloseResolver = null;
  function closeUnsavedDialog(choice) {
    if (cdBackdrop) cdBackdrop.classList.remove('open');
    const r = pendingCloseResolver;
    pendingCloseResolver = null;
    if (r) r(choice || 'cancel');
  }
  function promptCloseUnsaved(session) {
    if (!cdBackdrop) return Promise.resolve('cancel');
    closeAllMenus();
    if (cdMessageEl) cdMessageEl.textContent = `Save changes to "${session.name}" before closing?`;
    cdBackdrop.classList.add('open');
    return new Promise(resolve => { pendingCloseResolver = resolve; });
  }
  if (cdCloseBtn) cdCloseBtn.addEventListener('click', () => closeUnsavedDialog('cancel'));
  if (cdCancelBtn) cdCancelBtn.addEventListener('click', () => closeUnsavedDialog('cancel'));
  if (cdDontSaveBtn) cdDontSaveBtn.addEventListener('click', () => closeUnsavedDialog('dont-save'));
  if (cdSaveBtn) cdSaveBtn.addEventListener('click', () => closeUnsavedDialog('save'));
  if (cdBackdrop) cdBackdrop.addEventListener('click', ev => { if (ev.target === cdBackdrop) closeUnsavedDialog('cancel'); });

  let onSessionClosedHooks = [];

  async function requestCloseSession(id, closeOpts) {
    if (engine.active) return { closed: false, reason: 'stroke-active' };
    const session = docManager.getById(id);
    if (!session) return { closed: false, reason: 'not-found' };
    const res = await docManager.requestClose(id, {
      promptSave: (closeOpts && closeOpts.promptSave) || promptCloseUnsaved,
      saveSession: async s => {
        const sr = await saveController.saveSession(s, closeOpts && closeOpts.saveOptions);
        return Boolean(sr && sr.ok);
      }
    });
    if (res.closed) {
      if (session.transform && session.transform.active) session.transform.cancel();
      for (let i = 0; i < onSessionClosedHooks.length; i++) {
        try { await onSessionClosedHooks[i](session); } catch (_) {}
      }
      syncActiveSession();
    }
    return res;
  }

  // New Document Dialog
  function getSelectedNewBg() {
    let val = 'white';
    ndBgRadios.forEach(r => { if (r.checked) val = r.value; });
    return val;
  }

  function populateNewDocPresets() {
    if (!ndPresetSel) return;
    ndPresetSel.textContent = '';
    for (let i = 0; i < Docs.DOCUMENT_PRESETS.length; i++) {
      const p = Docs.DOCUMENT_PRESETS[i];
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.label;
      ndPresetSel.appendChild(opt);
    }
    if (clipboard && clipboard.w > 0 && clipboard.h > 0) {
      const opt = document.createElement('option');
      opt.value = 'clipboard';
      opt.textContent = `Clipboard (${clipboard.w} × ${clipboard.h})`;
      ndPresetSel.appendChild(opt);
    }
    const cust = document.createElement('option');
    cust.value = 'custom';
    cust.textContent = 'Custom';
    ndPresetSel.appendChild(cust);
  }

  function validateNewDocForm() {
    const rawW = ndWidthInput ? ndWidthInput.value.trim() : '';
    const rawH = ndHeightInput ? ndHeightInput.value.trim() : '';
    const w = rawW === '' ? NaN : Number(rawW);
    const h = rawH === '' ? NaN : Number(rawH);
    const res = docManager.validateNewDocument({ width: w, height: h, initialLayers: 1 });
    if (ndErrorEl) {
      ndErrorEl.textContent = res.ok ? '' : res.reason;
      ndErrorEl.classList.toggle('visible', !res.ok);
    }
    if (ndCreateBtn) ndCreateBtn.disabled = !res.ok;
    if (ndMemInfoEl) {
      const st = res.stats;
      const layerTxt = res.oneLayerBytes > 0 ? `One layer: ${Docs.formatMB(res.oneLayerBytes)} · ` : '';
      ndMemInfoEl.textContent = `${layerTxt}App memory: ${Docs.formatMB(st.usedBytes)} of ${Docs.formatMB(st.maxBytes)} (${Docs.formatMB(st.freeBytes)} free)`;
    }
    return res;
  }

  function syncNewDocBgInput() {
    if (ndBgColorInput) ndBgColorInput.disabled = getSelectedNewBg() !== 'colour';
  }

  function openNewDocDialog() {
    closeAllMenus();
    populateNewDocPresets();
    const last = docManager.lastNewSettings;
    if (ndNameInput) ndNameInput.value = docManager.nextUntitledName();
    if (ndWidthInput) ndWidthInput.value = String(last.width);
    if (ndHeightInput) ndHeightInput.value = String(last.height);
    if (ndPresetSel) {
      const hasPreset = Array.from(ndPresetSel.options).some(o => o.value === last.presetId);
      ndPresetSel.value = hasPreset ? last.presetId : 'custom';
    }
    ndBgRadios.forEach(r => { r.checked = (r.value === last.background); });
    if (ndBgColorInput) ndBgColorInput.value = last.backgroundColor || '#ffffff';
    syncNewDocBgInput();
    validateNewDocForm();
    if (ndBackdrop) ndBackdrop.classList.add('open');
    if (ndWidthInput) { ndWidthInput.focus(); ndWidthInput.select(); }
  }

  function closeNewDocDialog() {
    if (ndBackdrop) {
      if (document.activeElement && ndBackdrop.contains(document.activeElement)) {
        document.activeElement.blur();
      }
      ndBackdrop.classList.remove('open');
    }
  }

  function submitNewDocDialog() {
    const check = validateNewDocForm();
    if (!check.ok) return null;
    const w = Number(ndWidthInput.value.trim());
    const h = Number(ndHeightInput.value.trim());
    const bg = getSelectedNewBg();
    const bgColor = ndBgColorInput ? ndBgColorInput.value : '#ffffff';
    const name = ndNameInput ? ndNameInput.value.trim() : '';
    const presetId = ndPresetSel ? ndPresetSel.value : 'custom';
    if (activeSession) {
      activeSession.symmetryAxis.x = symmetryState.axisX;
      activeSession.symmetryAxis.y = symmetryState.axisY;
    }
    const res = docManager.createDocument({
      width: w,
      height: h,
      initialLayers: 1,
      background: bg,
      backgroundColor: bgColor,
      name: name || undefined,
      presetId,
      rememberSettings: true,
      activate: true
    });
    if (!res.ok) {
      if (ndErrorEl) { ndErrorEl.textContent = res.reason; ndErrorEl.classList.add('visible'); }
      return null;
    }
    closeNewDocDialog();
    syncActiveSession();
    return res.session;
  }

  if (tabNewBtn) tabNewBtn.addEventListener('click', openNewDocDialog);
  if (menuNewBtn) menuNewBtn.addEventListener('click', openNewDocDialog);
  if (emptyNewBtn) emptyNewBtn.addEventListener('click', openNewDocDialog);
  if (menuCloseBtn) menuCloseBtn.addEventListener('click', () => { if (activeSession) requestCloseSession(activeSession.id); });
  if (menuNextDocBtn) menuNextDocBtn.addEventListener('click', () => requestSwitchDelta(1));
  if (menuPrevDocBtn) menuPrevDocBtn.addEventListener('click', () => requestSwitchDelta(-1));

  if (ndCloseBtn) ndCloseBtn.addEventListener('click', closeNewDocDialog);
  if (ndCancelBtn) ndCancelBtn.addEventListener('click', closeNewDocDialog);
  if (ndCreateBtn) ndCreateBtn.addEventListener('click', submitNewDocDialog);
  if (ndBackdrop) ndBackdrop.addEventListener('click', ev => { if (ev.target === ndBackdrop) closeNewDocDialog(); });
  if (ndPresetSel) {
    ndPresetSel.addEventListener('change', () => {
      const val = ndPresetSel.value;
      if (val === 'clipboard' && clipboard) {
        ndWidthInput.value = String(clipboard.w);
        ndHeightInput.value = String(clipboard.h);
      } else {
        const found = Docs.DOCUMENT_PRESETS.find(p => p.id === val);
        if (found) {
          ndWidthInput.value = String(found.width);
          ndHeightInput.value = String(found.height);
        }
      }
      validateNewDocForm();
    });
  }
  if (ndWidthInput) ndWidthInput.addEventListener('input', () => { if (ndPresetSel) ndPresetSel.value = 'custom'; validateNewDocForm(); });
  if (ndHeightInput) ndHeightInput.addEventListener('input', () => { if (ndPresetSel) ndPresetSel.value = 'custom'; validateNewDocForm(); });
  if (ndSwapBtn) {
    ndSwapBtn.addEventListener('click', () => {
      const w = ndWidthInput.value;
      ndWidthInput.value = ndHeightInput.value;
      ndHeightInput.value = w;
      if (ndPresetSel) ndPresetSel.value = 'custom';
      validateNewDocForm();
    });
  }
  ndBgRadios.forEach(r => r.addEventListener('change', syncNewDocBgInput));
  if (ndBackdrop) {
    ndBackdrop.addEventListener('keydown', ev => {
      if (ev.key === 'Enter' && ndBackdrop.classList.contains('open')) {
        ev.preventDefault();
        submitNewDocDialog();
      }
    });
  }

  // ==================== MAIN MENU BAR CONTROLLER ====================
  let openMenuItem = null;

  function syncMenuItemStates() {
    const hasDoc = Boolean(doc);
    updateSelectMenuState();
    editPasteBtn.disabled = !hasDoc || !clipboard;
    editCutBtn.disabled = !hasDoc;
    editCopyBtn.disabled = !hasDoc;
    menuClearBtn.disabled = !hasDoc;
    menuTransformBtn.disabled = !hasDoc;
    menuLayerAddBtn.disabled = !hasDoc;
    if (menuLayerVecBtn) menuLayerVecBtn.disabled = !hasDoc;
    menuLayerGroupBtn.disabled = !hasDoc;
    menuLayerDupBtn.disabled = !hasDoc;
    menuLayerMaskBtn.disabled = !hasDoc;
    menuLayerDelBtn.disabled = !hasDoc;
    menuLayerAdjBtns.forEach(b => { b.disabled = !hasDoc; });
    selAllBtn.disabled = !hasDoc;
    selNoneBtn.disabled = !hasDoc;
    selInvertBtn.disabled = !hasDoc;
    selGrowBtn.disabled = !hasDoc;
    selShrinkBtn.disabled = !hasDoc;
    selFeatherBtn.disabled = !hasDoc;
    selAntsBtn.disabled = !hasDoc;
    menuFitBtn.disabled = !hasDoc;
    menuActualBtn.disabled = !hasDoc;
    menuZoomInBtn.disabled = !hasDoc;
    menuZoomOutBtn.disabled = !hasDoc;
    menuRotCcwBtn.disabled = !hasDoc;
    menuRotCwBtn.disabled = !hasDoc;
    menuRotResetBtn.disabled = !hasDoc;
    menuFlipHBtn.disabled = !hasDoc;
    menuFlipVBtn.disabled = !hasDoc;
    syncDocumentDependentControls();

    const active = doc ? doc.getActiveLayer() : null;
    if (menuLayerMergeBtn) {
      const mCheck = (doc && history && active) ? history.canMergeDown(active.id) : { ok: false, reason: 'No active layer' };
      menuLayerMergeBtn.disabled = !mCheck.ok;
      menuLayerMergeBtn.title = mCheck.ok ? 'Merge active layer into the layer directly below' : mCheck.reason;
    }
    if (menuLayerClipBtn) {
      const clipCheck = (doc && active) ? doc.canClipNode(active.id) : { ok: false, reason: 'No active layer' };
      const clipDisabled = !active || (!active.clipped && !clipCheck.ok);
      menuLayerClipBtn.disabled = clipDisabled;
      menuLayerClipBtn.title = clipDisabled ? clipCheck.reason : 'Clip to layer or isolated group below';
      if (menuLayerClipChk) menuLayerClipChk.textContent = (active && active.clipped) ? '✓' : '';
    }
    if (menuLayerRefBtn) {
      menuLayerRefBtn.disabled = !active || active.kind !== 'layer';
      if (menuLayerRefChk) menuLayerRefChk.textContent = (active && active.reference) ? '✓' : '';
    }
    if (menuLayerRastBtn) {
      menuLayerRastBtn.disabled = !active || !active.isVector;
    }
    if (menuViewPathsChk) menuViewPathsChk.textContent = vectorPathSettings.show ? '✓' : '';
    syncThemeMenuChecks();
    if (selAntsLabel) selAntsLabel.textContent = (selection && !selection.visible) ? 'Show Marching Ants' : 'Hide Marching Ants';
    if (menuFlipHChk) menuFlipHChk.textContent = (view && view.flipH) ? '✓' : '';
    if (menuFlipVChk) menuFlipVChk.textContent = (view && view.flipV) ? '✓' : '';
    if (menuCanvasOnlyChk) menuCanvasOnlyChk.textContent = shell.classList.contains('canvas-only') ? '✓' : '';
  }

  function closeAllMenus() {
    menuBarItems.forEach(item => {
      item.classList.remove('open');
      const btn = item.querySelector('.menu-bar-btn');
      const menu = item.querySelector('.dropdown-menu');
      if (btn) btn.setAttribute('aria-expanded', 'false');
      if (menu) menu.classList.remove('open');
    });
    openMenuItem = null;
    adjMenu.classList.remove('open');
    if (layerAdjBtn) layerAdjBtn.setAttribute('aria-expanded', 'false');
    if (tabOverflowMenu) tabOverflowMenu.classList.remove('open');
    if (recentSubmenu) recentSubmenu.classList.remove('open');
    if (menuRecentBtn) menuRecentBtn.setAttribute('aria-expanded', 'false');
    closeLayerCtxMenu();
    closeFavCtxMenu();
  }

  function openMenuBarItem(item) {
    closeAllMenus();
    if (blendMenuPopup.classList.contains('open')) cancelBlendMenuPreview();
    const btn = item.querySelector('.menu-bar-btn');
    const menu = item.querySelector('.dropdown-menu');
    if (!btn || !menu) return;
    syncMenuItemStates();
    item.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
    menu.classList.add('open');
    positionPopupMenu(btn, menu, 1);
    openMenuItem = item;
  }

  menuBarItems.forEach(item => {
    const btn = item.querySelector('.menu-bar-btn');
    const menu = item.querySelector('.dropdown-menu');
    if (btn) {
      btn.addEventListener('click', ev => {
        ev.stopPropagation();
        if (openMenuItem === item) closeAllMenus();
        else openMenuBarItem(item);
      });
      btn.addEventListener('pointerenter', () => {
        if (openMenuItem && openMenuItem !== item) openMenuBarItem(item);
      });
    }
    if (menu) {
      menu.addEventListener('click', ev => {
        const mi = ev.target && ev.target.closest ? ev.target.closest('button[role="menuitem"]') : null;
        if (mi && !mi.disabled) closeAllMenus();
      });
    }
  });

  exportPaperBtn.addEventListener('click', () => { if (!doc) return; exportPngBlob(true).then(b => triggerDownload(b, (activeSession ? activeSession.name : 'painting') + '-on-paper.png')); });
  exportTransBtn.addEventListener('click', () => { if (!doc) return; exportPngBlob(false).then(b => triggerDownload(b, (activeSession ? activeSession.name : 'painting') + '-transparent.png')); });
  aboutBtn.addEventListener('click', ev => { ev.stopPropagation(); closeAllMenus(); aboutModal.classList.toggle('open'); });
  aboutCloseBtn.addEventListener('click', () => aboutModal.classList.remove('open'));
  menuClearBtn.addEventListener('click', () => { if (doc) layerClearBtn.click(); });
  menuTransformBtn.addEventListener('click', () => { if (!doc) return; if (isAnyTransformActive()) applyTransform(); else startTransform(); });
  menuLayerAddBtn.addEventListener('click', () => { if (doc) layerAddBtn.click(); });
  if (menuLayerVecBtn) menuLayerVecBtn.addEventListener('click', () => { if (doc && layerAddVecBtn) layerAddVecBtn.click(); });
  if (menuLayerRefBtn) menuLayerRefBtn.addEventListener('click', () => {
    if (!doc) return;
    const a = doc.getActiveLayer();
    if (!a || a.kind !== 'layer') return;
    history.setNodeProp(a.id, 'reference', !a.reference);
    renderLayersPanel(false);
  });
  if (menuLayerRastBtn) menuLayerRastBtn.addEventListener('click', () => {
    if (!doc) return;
    const a = doc.getActiveLayer();
    if (!a || !a.isVector) return;
    history.rasterizeVectorLayer(a.id);
    flushDirtyDocument(); renderLayersPanel(false); drawPersistentOverlay(); updateViewControls();
  });
  if (menuViewPathsBtn) menuViewPathsBtn.addEventListener('click', () => {
    vectorPathSettings.show = !vectorPathSettings.show;
    saveVectorPathSettings();
    syncVectorPathDialogUI();
    drawPersistentOverlay();
    updateViewControls();
  });
  if (menuViewPathsSettingsBtn) menuViewPathsSettingsBtn.addEventListener('click', () => {
    syncVectorPathDialogUI();
    if (vpathBackdrop) vpathBackdrop.classList.add('open');
  });
  menuLayerGroupBtn.addEventListener('click', () => { if (doc) layerGroupBtn.click(); });
  menuLayerDupBtn.addEventListener('click', () => { if (doc) layerDupBtn.click(); });
  if (menuLayerMergeBtn) menuLayerMergeBtn.addEventListener('click', () => { if (doc) doMergeDown(); });
  menuLayerMaskBtn.addEventListener('click', () => { if (doc) layerMaskBtn.click(); });
  if (menuLayerClipBtn) menuLayerClipBtn.addEventListener('click', () => { if (doc) clipToggleBtn.click(); });
  menuLayerDelBtn.addEventListener('click', () => { if (doc) layerDelBtn.click(); });
  menuLayerAdjBtns.forEach(btn => btn.addEventListener('click', () => {
    if (!doc) return;
    history.addAdjustmentAboveActive(btn.getAttribute('data-menu-adj'));
    flushDirtyDocument(); renderLayersPanel(false); updateViewControls();
  }));
  menuFitBtn.addEventListener('click', () => { if (doc) fitBtn.click(); });
  menuActualBtn.addEventListener('click', () => { if (doc) actualBtn.click(); });
  menuZoomInBtn.addEventListener('click', () => { if (doc) zoomInBtn.click(); });
  menuZoomOutBtn.addEventListener('click', () => { if (doc) zoomOutBtn.click(); });
  menuRotCcwBtn.addEventListener('click', () => { if (doc) rotCcwBtn.click(); });
  menuRotCwBtn.addEventListener('click', () => { if (doc) rotCwBtn.click(); });
  menuRotResetBtn.addEventListener('click', () => { if (!doc) return; const c = viewCenter(); view.resetRotationAbout(c.x, c.y); renderViewFull(); updateViewControls(); });
  menuFlipHBtn.addEventListener('click', () => { if (doc) flipHBtn.click(); });
  menuFlipVBtn.addEventListener('click', () => { if (doc) flipVBtn.click(); });
  menuCanvasOnlyBtn.addEventListener('click', () => toggleCanvasOnly());

  document.addEventListener('click', () => {
    closeAllMenus();
    if (blendMenuPopup.classList.contains('open')) cancelBlendMenuPreview();
  });

  // ==================== STAGE 3C TOOL & OPTIONS UI ====================
  function isSelectionTool(t) { return t === 'rect' || t === 'ellipse' || t === 'lasso' || t === 'polygon' || t === 'wand'; }

  const TOOL_OPTION_TITLES = {
    brush: 'Brush Options',
    select: 'Select Options',
    fill: 'Fill Options',
    eyedropper: 'Eyedropper Options',
    transform: 'Transform Options',
    shape: 'Shape Options',
    object: 'Object Options',
    points: 'Control Point Options',
    connect: 'Connect Tool'
  };

  function getActiveToolGroup() {
    if (isAnyTransformActive()) return 'transform';
    if (isSelectionTool(activeTool)) return 'select';
    return activeTool;
  }

  function syncToolOptionsUI() {
    const grp = getActiveToolGroup();
    toolGroupBtns.forEach(b => b.classList.toggle('active', b.getAttribute('data-tool-group') === grp));
    toolButtons.forEach(b => b.classList.toggle('active', b.getAttribute('data-tool') === (isSelectionTool(activeTool) ? activeTool : lastSelectSubTool)));
    if (toolOptionsTitle) toolOptionsTitle.textContent = TOOL_OPTION_TITLES[grp] || 'Tool Options';
    if (brushSettingsBtn) brushSettingsBtn.style.display = grp === 'brush' ? '' : 'none';
    optBrush.classList.toggle('active', grp === 'brush');
    optSelect.classList.toggle('active', grp === 'select');
    optWandExtra.style.display = (grp === 'select' && activeTool === 'wand') ? 'flex' : 'none';
    optFill.classList.toggle('active', grp === 'fill');
    if (optEyedropper) optEyedropper.classList.toggle('active', grp === 'eyedropper');
    optTransform.classList.toggle('active', grp === 'transform');
    if (optShape) optShape.classList.toggle('active', grp === 'shape');
    if (optObject) { optObject.classList.toggle('active', grp === 'object'); if (grp === 'object') syncObjectOptionsUI(); }
    if (optPoints) { optPoints.classList.toggle('active', grp === 'points'); if (grp === 'points') syncControlPointOptionsUI(); }
    if (optConnect) optConnect.classList.toggle('active', grp === 'connect');
    selModeBtns.forEach(b => b.classList.toggle('active', b.getAttribute('data-sel-mode') === selMode));
    if (isAnyTransformActive()) syncTransformBar();
  }

  function setTool(t) {
    if (t === 'transform') {
      startTransform();
      return;
    }
    if (t === 'select') {
      t = lastSelectSubTool;
    }
    if (isSelectionTool(t)) {
      lastSelectSubTool = t;
    }
    if (isAnyTransformActive()) {
      // Leaving transform tool applies current floating transform cleanly
      applyTransform();
    }
    polyPoints.length = 0;
    polyHoverDoc = null;
    selDraft = null;
    activeTool = t;
    syncToolOptionsUI();
    drawPersistentOverlay();
    updateViewControls();
  }

  toolGroupBtns.forEach(b => b.addEventListener('click', () => {
    const g = b.getAttribute('data-tool-group');
    if (g === 'transform') {
      if (!doc) return;
      if (isAnyTransformActive()) applyTransform();
      else startTransform();
    } else {
      setTool(g);
    }
  }));
  toolButtons.forEach(b => b.addEventListener('click', () => setTool(b.getAttribute('data-tool'))));
  selModeBtns.forEach(b => b.addEventListener('click', () => { selMode = b.getAttribute('data-sel-mode'); syncToolOptionsUI(); }));

  function resolveEffectiveSelMode(ev) {
    if (ev && ev.shiftKey && ev.altKey) return 'intersect';
    if (ev && ev.shiftKey) return 'add';
    if (ev && ev.altKey) return 'subtract';
    return selMode;
  }

  // Select Menu & Clipboard actions
  function updateSelectMenuState() {
    selReselectBtn.disabled = !selection || !selection.canReselect();
  }
  function doCut() {
    if (!doc) return;
    const c = Tr.cutSelection(doc, history, selection);
    if (!c) { showNotice('Nothing to cut'); return; }
    clipboard = c; flushDirtyDocument(); updateLayerThumb(doc.activeLayerId); updateUndoButtons();
  }
  function doCopy() {
    if (!doc) return;
    const c = Tr.copySelection(doc, selection);
    if (!c) { showNotice('Nothing to copy'); return; }
    clipboard = c; showNotice('Copied selection');
  }
  function doPaste() {
    if (!doc) return;
    if (!clipboard) { showNotice('Clipboard is empty'); return; }
    const lay = Tr.pasteClipboard(doc, history, clipboard);
    if (lay) {
      flushDirtyDocument();
      updateLayerThumb(lay.id);
      renderLayersPanel(false);
      updateUndoButtons();
      startTransform(true);
    }
  }
  selAllBtn.addEventListener('click', () => { if (!selection) return; selection.selectAll(); updateSelectMenuState(); drawPersistentOverlay(); updateViewControls(); });
  selNoneBtn.addEventListener('click', () => { if (!selection) return; selection.selectNone(); updateSelectMenuState(); drawPersistentOverlay(); updateViewControls(); });
  selReselectBtn.addEventListener('click', () => { if (!selection) return; if (selection.reselect()) { updateSelectMenuState(); drawPersistentOverlay(); updateViewControls(); } });
  selInvertBtn.addEventListener('click', () => { if (!selection) return; selection.invert(); updateSelectMenuState(); drawPersistentOverlay(); updateViewControls(); });
  selGrowBtn.addEventListener('click', () => { if (!selection) return; selection.grow(2); drawPersistentOverlay(); });
  selShrinkBtn.addEventListener('click', () => { if (!selection) return; selection.shrink(2); drawPersistentOverlay(); });
  selFeatherBtn.addEventListener('click', () => { if (!selection) return; selection.feather(4); drawPersistentOverlay(); });
  selAntsBtn.addEventListener('click', () => { if (!selection) return; selection.visible = !selection.visible; drawPersistentOverlay(); });
  editCutBtn.addEventListener('click', doCut);
  editCopyBtn.addEventListener('click', doCopy);
  editPasteBtn.addEventListener('click', doPaste);

  // ==================== COLLAPSIBLE SIDEBAR PANELS ====================
  function setSidebarPanelCollapsed(panelId, collapsed) {
    const sec = document.querySelector(`.sidebar .panel-section[data-panel-id="${panelId}"]`);
    if (!sec) return;
    sec.classList.toggle('collapsed', Boolean(collapsed));
    const btn = sec.querySelector('.panel-toggle');
    if (btn) btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    if (!collapsed && panelId === 'colour') syncColourUI();
  }
  document.querySelectorAll('.sidebar .panel-section[data-panel-id]').forEach(sec => {
    const btn = sec.querySelector('.panel-toggle');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const id = sec.getAttribute('data-panel-id');
      setSidebarPanelCollapsed(id, !sec.classList.contains('collapsed'));
    });
  });

  // Transform controls
  function syncTransformBar() {
    if (!isAnyTransformActive()) return;
    const st = vecTransform ? vecTransform.state : transform.state;
    trResampleSel.value = st.resampling || 'auto';
    trResampleSel.disabled = Boolean(vecTransform);
    if (document.activeElement !== trXNum) trXNum.value = String(Math.round(st.tx));
    if (document.activeElement !== trYNum) trYNum.value = String(Math.round(st.ty));
    if (document.activeElement !== trSxNum) trSxNum.value = String(Math.round(st.scaleX * 100));
    if (document.activeElement !== trSyNum) trSyNum.value = String(Math.round(st.scaleY * 100));
    if (document.activeElement !== trAngNum) trAngNum.value = String(Math.round(st.angleDeg));
    if (vecTransform) {
      trClipWarn.textContent = '';
      trClipWarn.classList.remove('visible');
    } else {
      const info = transform.getOutsideCanvasInfo();
      trClipWarn.textContent = info.warningText;
      trClipWarn.classList.toggle('visible', info.willClip);
    }
  }

  function startTransform(ignoreSelection) {
    if (!doc || !transform) return false;
    if (isAnyTransformActive()) return true;
    const active = doc.getActiveLayer();
    // Stage 5A: Selections & transforms on a vector layer!
    if (active && active.isVector && doc.paintTarget === 'layer') {
      const perm = history.checkEditPermission('transform');
      if (!perm.ok) { showNotice(perm.reason, perm.layerId); return false; }
      const strokes = active.strokes || [];
      if (strokes.length === 0) { showNotice('Vector layer has no strokes to transform.', active.id); return false; }

      const selMask = (!ignoreSelection && selection && selection.hasSelection) ? selection.mask.data : null;
      const selectedIdxSet = new Set();
      let hasPartialStroke = false;
      let unionBox = null;

      for (let i = 0; i < strokes.length; i++) {
        const s = strokes[i];
        if (!selMask) {
          selectedIdxSet.add(i);
          if (!s._bbox) VB.computeStrokeBboxes(s);
          unionBox = VR.unionBboxes(unionBox, s._bbox);
          continue;
        }
        const segCount = VB.getSegmentCount(s);
        let inCnt = 0, outCnt = 0;
        const nSamp = Math.max(12, segCount * 12);
        for (let k = 0; k <= nSamp; k++) {
          const p = VB.evalStrokeAtS(s, (k / nSamp) * segCount);
          const ix = Math.round(p.x), iy = Math.round(p.y);
          const inside = (ix >= 0 && ix < doc.width && iy >= 0 && iy < doc.height && selMask[iy * doc.width + ix] >= 128);
          if (inside) inCnt++; else outCnt++;
        }
        if (inCnt > 0 && outCnt > 0) {
          hasPartialStroke = true;
          break;
        }
        if (inCnt > 0 && outCnt === 0) {
          selectedIdxSet.add(i);
          if (!s._bbox) VB.computeStrokeBboxes(s);
          unionBox = VR.unionBboxes(unionBox, s._bbox);
        }
      }

      if (hasPartialStroke) {
        pendingRasterizeTransformIgnoreSel = Boolean(ignoreSelection);
        if (vrastBackdrop) vrastBackdrop.classList.add('open');
        showNotice('Selection cuts partway through vector strokes — rasterize first to transform.', active.id);
        return false;
      }
      if (selectedIdxSet.size === 0 || !unionBox) {
        showNotice('No vector strokes are inside the selection.', active.id);
        return false;
      }
      vecTransform = {
        layerId: active.id,
        origStrokes: strokes.slice(),
        selectedIdxSet,
        bbox: unionBox,
        lastDirtyBbox: Object.assign({}, unionBox),
        state: {
          tx: 0, ty: 0, scaleX: 1, scaleY: 1, angleDeg: 0, flipH: false, flipV: false,
          pivotX: 0.5 * (unionBox.minX + unionBox.maxX),
          pivotY: 0.5 * (unionBox.minY + unionBox.maxY),
          resampling: 'auto'
        }
      };
      activeTool = 'transform';
      setSidebarPanelCollapsed('tool-options', false);
      syncToolOptionsUI();
      drawPersistentOverlay();
      updateViewControls();
      return true;
    }

    const r = transform.begin(doc, history, ignoreSelection ? null : selection);
    if (!r.ok) { showNotice(r.reason); return false; }
    activeTool = 'transform';
    setSidebarPanelCollapsed('tool-options', false);
    flushDirtyDocument();
    syncToolOptionsUI();
    drawPersistentOverlay();
    updateViewControls();
    return true;
  }

  function applyTransform() {
    if (!doc || !isAnyTransformActive()) return;
    if (vecTransform) {
      const vt = vecTransform;
      const lay = doc.getLayerById(vt.layerId);
      const finalStrokes = lay ? lay.strokes.slice() : vt.origStrokes.slice();
      const dirtyRect = vt.lastDirtyBbox ? VR.bboxToRect(vt.lastDirtyBbox) : null;
      vecTransform = null;
      if (lay) {
        lay.strokes = vt.origStrokes.slice();
        history.replaceVectorStrokes(lay.id, finalStrokes, dirtyRect);
        flushDirtyDocument();
        updateLayerThumb(lay.id);
      }
      updateUndoButtons();
      activeTool = 'brush';
      syncToolOptionsUI();
      drawPersistentOverlay();
      updateViewControls();
      autosaveManager.notifyIdle();
      return;
    }
    const r = transform.apply();
    flushDirtyDocument();
    if (r.layerId !== null) updateLayerThumb(r.layerId);
    updateUndoButtons();
    activeTool = 'brush';
    syncToolOptionsUI();
    drawPersistentOverlay();
    updateViewControls();
    autosaveManager.notifyIdle();
  }

  function cancelTransform() {
    if (!doc || !isAnyTransformActive()) return;
    if (vecTransform) {
      const vt = vecTransform;
      const lay = doc.getLayerById(vt.layerId);
      vecTransform = null;
      if (lay) {
        lay.strokes = vt.origStrokes.slice();
        if (vt.lastDirtyBbox) {
          const rect = VR.bboxToRect(vt.lastDirtyBbox);
          if (rect) VR.rerenderVectorLayerRegion(lay, rect, doc);
        }
        flushDirtyDocument();
      }
      activeTool = 'brush';
      syncToolOptionsUI();
      drawPersistentOverlay();
      updateViewControls();
      autosaveManager.notifyIdle();
      return;
    }
    transform.cancel();
    flushDirtyDocument();
    activeTool = 'brush';
    syncToolOptionsUI();
    drawPersistentOverlay();
    updateViewControls();
    autosaveManager.notifyIdle();
  }

  trApplyBtn.addEventListener('click', applyTransform);
  trCancelBtn.addEventListener('click', cancelTransform);
  trResampleSel.addEventListener('change', () => { setActiveTransformState({ resampling: trResampleSel.value }); flushDirtyDocument(); syncTransformBar(); });
  trXNum.addEventListener('change', () => { setActiveTransformState({ tx: parseFloat(trXNum.value) || 0 }); flushDirtyDocument(); syncTransformBar(); drawPersistentOverlay(); });
  trYNum.addEventListener('change', () => { setActiveTransformState({ ty: parseFloat(trYNum.value) || 0 }); flushDirtyDocument(); syncTransformBar(); drawPersistentOverlay(); });
  trSxNum.addEventListener('change', () => {
    const sx = Math.max(0.01, (parseFloat(trSxNum.value) || 100) / 100);
    setActiveTransformState(trPropCb.checked ? { scaleX: sx, scaleY: sx } : { scaleX: sx });
    flushDirtyDocument(); syncTransformBar(); drawPersistentOverlay();
  });
  trSyNum.addEventListener('change', () => {
    const sy = Math.max(0.01, (parseFloat(trSyNum.value) || 100) / 100);
    setActiveTransformState(trPropCb.checked ? { scaleX: sy, scaleY: sy } : { scaleY: sy });
    flushDirtyDocument(); syncTransformBar(); drawPersistentOverlay();
  });
  trAngNum.addEventListener('change', () => { setActiveTransformState({ angleDeg: parseFloat(trAngNum.value) || 0 }); flushDirtyDocument(); syncTransformBar(); drawPersistentOverlay(); });
  trFlipHBtn.addEventListener('click', () => { const cur = vecTransform ? vecTransform.state : transform.state; setActiveTransformState({ flipH: !cur.flipH }); flushDirtyDocument(); syncTransformBar(); drawPersistentOverlay(); });
  trFlipVBtn.addEventListener('click', () => { const cur = vecTransform ? vecTransform.state : transform.state; setActiveTransformState({ flipV: !cur.flipV }); flushDirtyDocument(); syncTransformBar(); drawPersistentOverlay(); });

  function getTransformHandlesView() {
    if (!isAnyTransformActive()) return null;
    const c = vecTransform ? getVecTransformBoxCorners() : transform.getBoxCorners(); // [TL, TR, BR, BL] in doc space
    const v = c.map(p => view.docToView(p.x, p.y));
    const midTop = { x: (v[0].x + v[1].x) * 0.5, y: (v[0].y + v[1].y) * 0.5 };
    const midBot = { x: (v[3].x + v[2].x) * 0.5, y: (v[3].y + v[2].y) * 0.5 };
    const midL = { x: (v[0].x + v[3].x) * 0.5, y: (v[0].y + v[3].y) * 0.5 };
    const midR = { x: (v[1].x + v[2].x) * 0.5, y: (v[1].y + v[2].y) * 0.5 };
    const cx = (v[0].x + v[2].x) * 0.5, cy = (v[0].y + v[2].y) * 0.5;
    let ux = midTop.x - cx, uy = midTop.y - cy;
    const ulen = Math.hypot(ux, uy) || 1;
    ux /= ulen; uy /= ulen;
    const rotDist = 26 * (window.devicePixelRatio || 1);
    const rot = { x: midTop.x + ux * rotDist, y: midTop.y + uy * rotDist };
    return {
      corners: v,
      handles: [
        { id: 'tl', x: v[0].x, y: v[0].y },
        { id: 'tr', x: v[1].x, y: v[1].y },
        { id: 'br', x: v[2].x, y: v[2].y },
        { id: 'bl', x: v[3].x, y: v[3].y },
        { id: 't', x: midTop.x, y: midTop.y },
        { id: 'r', x: midR.x, y: midR.y },
        { id: 'b', x: midBot.x, y: midBot.y },
        { id: 'l', x: midL.x, y: midL.y },
        { id: 'rot', x: rot.x, y: rot.y }
      ],
      midTop, center: { x: cx, y: cy }
    };
  }

  function pointInQuad(px, py, q) {
    let inside = false;
    for (let i = 0, j = 3; i < 4; j = i++) {
      const xi = q[i].x, yi = q[i].y, xj = q[j].x, yj = q[j].y;
      if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi + 1e-9) + xi)) inside = !inside;
    }
    return inside;
  }

  function hitTestTransform(vx, vy) {
    const info = getTransformHandlesView();
    if (!info) return null;
    const tol = 18 * (window.devicePixelRatio || 1); // pen-friendly hit radius!
    for (let i = 0; i < info.handles.length; i++) {
      const h = info.handles[i];
      if (Math.hypot(vx - h.x, vy - h.y) <= tol) return h.id;
    }
    if (pointInQuad(vx, vy, info.corners)) return 'move';
    return null;
  }

  // ==================== VIEW RENDERING ====================
  function renderViewFull() {
    const ctx = display.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = canvasSurroundColor; ctx.fillRect(0, 0, viewCanvas.width, viewCanvas.height);
    if (doc && view) {
      const m = view.getMatrix(); ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
      const smooth = view.shouldSmooth(); ctx.imageSmoothingEnabled = smooth;
      if (smooth) ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(docCanvas, 0, 0);
    }
    ctx.restore();
    drawPersistentOverlay();
  }

  function renderViewDirtyDocRect(docRect) {
    if (!docRect || !doc || !view) return;
    const bounds = view.docRectToViewBounds(docRect, viewCanvas.width, viewCanvas.height);
    if (!bounds) return;
    const ctx = display.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath(); ctx.rect(bounds.x, bounds.y, bounds.w, bounds.h); ctx.clip();
    ctx.fillStyle = canvasSurroundColor; ctx.fillRect(bounds.x, bounds.y, bounds.w, bounds.h);
    const m = view.getMatrix(); ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    const smooth = view.shouldSmooth(); ctx.imageSmoothingEnabled = smooth;
    if (smooth) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(docCanvas, 0, 0);
    ctx.restore();
  }

  function flushDirtyDocument() {
    if (!doc) return;
    const region = doc.consumeDirtyRegion();
    if (!region) return;
    doc.syncDirtyRegionToCanvas(docCtx, scratch256, region, doc.paperVisible);
    renderViewDirtyDocRect(region.rect);
  }

  function updateViewControls() {
    const memStats = docManager.getMemoryStats();
    if (!doc || !view) {
      mirrorBadge.style.display = 'none';
      statusBar.textContent = `No document open · memory ${Docs.formatMB(memStats.usedBytes)} of ${Docs.formatMB(memStats.maxBytes)}`;
      return;
    }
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
    if (transform && transform.active) {
      parts.push('Transform');
    } else if (activeTool === 'brush') {
      parts.push(`${cfg.label} ${Math.round(cfg.size)}px · ${colourState.getFgHex()} (${cfg.isSmudge ? 'Smudge' : (isErasing ? 'Erasing' : 'Painting')} ${targetTxt})`);
    } else if (activeTool === 'eyedropper') {
      parts.push(`Eyedropper (${eyedropperMode === 'layer' ? 'Current layer' : 'Composite'}) · ${colourState.getFgHex()}`);
    } else if (activeTool === 'fill') {
      parts.push(`Fill · ${colourState.getFgHex()}`);
    } else {
      const selNames = { rect: 'Rect', ellipse: 'Ellipse', lasso: 'Lasso', polygon: 'Polygon', wand: 'Magic Wand' };
      parts.push(`Select: ${selNames[activeTool] || activeTool}`);
    }
    if (stabiliserState.lengthPx > 0) parts.push(`Stab ${Math.round(stabiliserState.lengthPx)}px`);
    if (symmetryState.mode !== 'off') parts.push(symmetryState.mode === 'radial' ? `Sym ${symmetryState.radialCount}×` : `Sym ${symmetryState.mode}`);
    parts.push((active ? `"${active.name}"` : 'none') + (active && active.kind === 'layer' ? ` [${B.BLEND_MODE_LABELS[active.blendMode] || active.blendMode}]` : ''));
    parts.push('undo ' + (history.totalBytes / (1024 * 1024)).toFixed(1) + ' MB');
    parts.push(`mem ${Docs.formatMB(memStats.usedBytes)} / ${Docs.formatMB(memStats.maxBytes)}`);
    parts.push('doc ' + doc.width + '×' + doc.height);
    statusBar.textContent = (savingProgressText ? (savingProgressText + ' · ') : '') + parts.join(' · ');
  }

  // ==================== OVERLAY (SYMMETRY AXES, STABILISER STRING & CURSOR) ====================
  let lastCursorViewPos = null;

  function drawSymmetryOverlay(ctx) {
    if (symmetryState.mode === 'off') return;
    const dpr = window.devicePixelRatio || 1;
    const w = doc.width, h = doc.height;
    const ax = symmetryState.axisX, ay = symmetryState.axisY;
    ctx.save();
    ctx.strokeStyle = 'rgba(76, 141, 255, 0.85)';
    ctx.lineWidth = Math.max(1.5, 1.5 * dpr);
    ctx.setLineDash([6 * dpr, 5 * dpr]);

    function drawDocLine(x0, y0, x1, y1) {
      const p0 = view.docToView(x0, y0);
      const p1 = view.docToView(x1, y1);
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
    }

    if (symmetryState.mode === 'mirror-h' || symmetryState.mode === 'both') {
      drawDocLine(ax, 0, ax, h);
    }
    if (symmetryState.mode === 'mirror-v' || symmetryState.mode === 'both') {
      drawDocLine(0, ay, w, ay);
    }
    if (symmetryState.mode === 'radial') {
      const n = Math.max(2, symmetryState.radialCount);
      const rad = Math.hypot(w, h);
      for (let k = 0; k < n; k++) {
        const th = (k * Math.PI * 2) / n;
        drawDocLine(ax, ay, ax + Math.cos(th) * rad, ay + Math.sin(th) * rad);
      }
    }
    ctx.setLineDash([]);
    // Draggable centre handle in view space
    const c = view.docToView(ax, ay);
    const hr = 7 * dpr;
    ctx.beginPath(); ctx.arc(c.x, c.y, hr, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(76, 141, 255, 0.92)'; ctx.fill();
    ctx.lineWidth = Math.max(2, 2 * dpr); ctx.strokeStyle = '#ffffff'; ctx.stroke();
    ctx.restore();
  }

  function drawMarchingAntsOverlay(ctx) {
    if (!selection.hasSelection || !selection.visible) return;
    const segs = selection.getOutlineSegments();
    if (!segs || segs.length === 0) return;
    const dpr = window.devicePixelRatio || 1;
    const m = view.getMatrix();
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < segs.length; i += 4) {
      const x0 = segs[i], y0 = segs[i + 1], x1 = segs[i + 2], y1 = segs[i + 3];
      ctx.moveTo(m.a * x0 + m.c * y0 + m.e, m.b * x0 + m.d * y0 + m.f);
      ctx.lineTo(m.a * x1 + m.c * y1 + m.e, m.b * x1 + m.d * y1 + m.f);
    }
    const dash = 5 * dpr;
    ctx.lineWidth = Math.max(1, dpr);
    ctx.strokeStyle = '#ffffff';
    ctx.setLineDash([]);
    ctx.stroke();
    ctx.strokeStyle = '#0f172a';
    ctx.setLineDash([dash, dash]);
    ctx.lineDashOffset = -antsPhase * dpr;
    ctx.stroke();
    ctx.restore();
  }

  function drawSelectionDraftOverlay(ctx) {
    const dpr = window.devicePixelRatio || 1;
    if (selDraft) {
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = Math.max(1.5, 1.5 * dpr);
      ctx.setLineDash([4 * dpr, 4 * dpr]);
      if (selDraft.kind === 'rect') {
        const b = computeRectFromDraft(selDraft);
        const pts = [
          view.docToView(b.x, b.y),
          view.docToView(b.x + b.w, b.y),
          view.docToView(b.x + b.w, b.y + b.h),
          view.docToView(b.x, b.y + b.h)
        ];
        ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath(); ctx.stroke();
      } else if (selDraft.kind === 'ellipse') {
        const b = computeRectFromDraft(selDraft);
        const cx = b.x + b.w * 0.5, cy = b.y + b.h * 0.5, rx = b.w * 0.5, ry = b.h * 0.5;
        ctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const a = (i / 48) * Math.PI * 2;
          const p = view.docToView(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry);
          if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      } else if (selDraft.kind === 'lasso' && selDraft.points.length > 1) {
        ctx.beginPath();
        for (let i = 0; i < selDraft.points.length; i++) {
          const p = view.docToView(selDraft.points[i].x, selDraft.points[i].y);
          if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
    if (activeTool === 'polygon' && polyPoints.length > 0) {
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = Math.max(1.5, 1.5 * dpr);
      ctx.beginPath();
      for (let i = 0; i < polyPoints.length; i++) {
        const p = view.docToView(polyPoints[i].x, polyPoints[i].y);
        if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      }
      if (polyHoverDoc) {
        const hp = view.docToView(polyHoverDoc.x, polyHoverDoc.y);
        ctx.lineTo(hp.x, hp.y);
      }
      ctx.stroke();
      const first = view.docToView(polyPoints[0].x, polyPoints[0].y);
      ctx.beginPath(); ctx.arc(first.x, first.y, 5 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = '#38bdf8'; ctx.fill();
      ctx.restore();
    }
  }

  function drawTransformOverlay(ctx) {
    if (!isAnyTransformActive()) return;
    const info = getTransformHandlesView();
    if (!info) return;
    const dpr = window.devicePixelRatio || 1;
    const v = info.corners;
    ctx.save();
    ctx.strokeStyle = '#4c8dff';
    ctx.lineWidth = Math.max(1.5, 1.5 * dpr);
    ctx.beginPath();
    ctx.moveTo(v[0].x, v[0].y); ctx.lineTo(v[1].x, v[1].y); ctx.lineTo(v[2].x, v[2].y); ctx.lineTo(v[3].x, v[3].y);
    ctx.closePath(); ctx.stroke();
    // Stem to rotate handle
    const rotH = info.handles[8];
    ctx.beginPath(); ctx.moveTo(info.midTop.x, info.midTop.y); ctx.lineTo(rotH.x, rotH.y); ctx.stroke();
    const hs = 5 * dpr;
    for (let i = 0; i < 8; i++) {
      const h = info.handles[i];
      ctx.fillStyle = '#ffffff'; ctx.fillRect(h.x - hs, h.y - hs, hs * 2, hs * 2);
      ctx.strokeStyle = '#1d4ed8'; ctx.strokeRect(h.x - hs, h.y - hs, hs * 2, hs * 2);
    }
    ctx.beginPath(); ctx.arc(rotH.x, rotH.y, 6 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = '#f59e0b'; ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.stroke();
    ctx.restore();
  }

  function hasPersistentOverlay() {
    if (!doc || !selection || !transform) return false;
    return symmetryState.mode !== 'off'
      || (selection.hasSelection && selection.visible)
      || isAnyTransformActive()
      || Boolean(selDraft)
      || polyPoints.length > 0
      || getPathDisplayLayers().length > 0
      || activeTool === 'object'
      || activeTool === 'points'
      || activeTool === 'connect'
      || Boolean(shapeDraft)
      || shapePolyPts.length > 0
      || Boolean(objDragDraft)
      || Boolean(connectDraft);
  }

  function drawPersistentOverlay() {
    if (!doc) {
      if (lastOverlayBounds) { overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height); lastOverlayBounds = null; }
      return;
    }
    if (!hasPersistentOverlay() && !lastCursorViewPos) {
      if (lastOverlayBounds) { overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height); lastOverlayBounds = null; }
      return;
    }
    drawOverlayAtView(lastCursorViewPos ? lastCursorViewPos.x : null, lastCursorViewPos ? lastCursorViewPos.y : null);
  }

  function clearOverlay() {
    pendingOverlayPos = null;
    lastCursorViewPos = null;
    if (hasPersistentOverlay()) {
      drawOverlayAtView(null, null);
    } else if (lastOverlayBounds) {
      overlayCtx.clearRect(lastOverlayBounds.x, lastOverlayBounds.y, lastOverlayBounds.w, lastOverlayBounds.h);
      lastOverlayBounds = null;
    }
  }

  function drawOverlayAtView(vx, vy) {
    if (!doc || !view) return;
    if (vx !== null && vy !== null) lastCursorViewPos = { x: vx, y: vy };
    const persistent = hasPersistentOverlay() || (engine.active && stabiliserState.lengthPx > 0);
    if (persistent) {
      overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
      lastOverlayBounds = { x: 0, y: 0, w: overlayCanvas.width, h: overlayCanvas.height };
      drawSymmetryOverlay(overlayCtx);
      const pathLayers = getPathDisplayLayers();
      const forceVecOverlay = (activeTool === 'object' || activeTool === 'points' || activeTool === 'connect');
      const activeVecLay = getActiveVectorLayer();
      const layersForPaths = pathLayers.length > 0
        ? pathLayers
        : (forceVecOverlay && activeVecLay && activeVecLay.strokes.length > 0 ? [activeVecLay] : []);
      if (layersForPaths.length > 0) {
        VR.drawVectorPathsOverlay(overlayCtx, view, layersForPaths, {
          color: vectorPathSettings.color,
          dpr: window.devicePixelRatio || 1,
          forceAnchors: activeTool === 'points',
          selectedStrokeIds: activeTool === 'object' ? objSelectedIds : null
        });
      }
      // Control Point handles & selected ends overlay
      if (activeTool === 'points' && activeVecLay) {
        const focusSt = (activeVecLay.strokes || []).find(s => s.id === cpFocusStrokeId) || (activeVecLay.strokes || [])[0];
        if (focusSt) {
          Ed.drawControlPointsOverlay(overlayCtx, view, focusSt, {
            dpr: window.devicePixelRatio || 1,
            activeAnchorIdx: cpActiveAnchorIdx,
            selectedEnds: cpSelectedEnds,
            showAllHandles: false
          });
        }
        // Also highlight chosen Connect ends on other strokes!
        for (const s of (activeVecLay.strokes || [])) {
          if (focusSt && s.id === focusSt.id) continue;
          if (cpSelectedEnds.some(e => e.strokeId === s.id)) {
            Ed.drawControlPointsOverlay(overlayCtx, view, s, { dpr: window.devicePixelRatio || 1, activeAnchorIdx: -1, selectedEnds: cpSelectedEnds });
          }
        }
      }
      // Shape draft preview overlay
      if (shapeDraft || shapePolyPts.length > 0) {
        const dpr = window.devicePixelRatio || 1;
        overlayCtx.save();
        overlayCtx.setTransform(1, 0, 0, 1, 0, 0);
        overlayCtx.strokeStyle = '#38bdf8';
        overlayCtx.lineWidth = Math.max(1.5, 1.5 * dpr);
        overlayCtx.setLineDash([5 * dpr, 4 * dpr]);
        if (shapeDraft) {
          const previewSt = buildShapeStrokeFromDraft(shapeDraft);
          if (previewSt) {
            const m = view.getMatrix();
            overlayCtx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
            overlayCtx.lineWidth = (1.5 * dpr) / Math.max(1e-4, view.zoom);
            overlayCtx.setLineDash([]);
            const p2d = VR.getStrokePath2D(previewSt);
            if (p2d) overlayCtx.stroke(p2d);
          }
        } else if (shapePolyPts.length > 0) {
          overlayCtx.beginPath();
          const p0 = view.docToView(shapePolyPts[0].x, shapePolyPts[0].y);
          overlayCtx.moveTo(p0.x, p0.y);
          for (let i = 1; i < shapePolyPts.length; i++) {
            const pi = view.docToView(shapePolyPts[i].x, shapePolyPts[i].y);
            overlayCtx.lineTo(pi.x, pi.y);
          }
          if (shapePolyHoverDoc) {
            const ph = view.docToView(shapePolyHoverDoc.x, shapePolyHoverDoc.y);
            overlayCtx.lineTo(ph.x, ph.y);
          }
          overlayCtx.stroke();
        }
        overlayCtx.restore();
      }
      // Object marquee / lasso drag overlay
      if (objDragDraft) {
        const dpr = window.devicePixelRatio || 1;
        overlayCtx.save();
        overlayCtx.setTransform(1, 0, 0, 1, 0, 0);
        overlayCtx.strokeStyle = '#38bdf8';
        overlayCtx.fillStyle = 'rgba(56, 189, 248, 0.12)';
        overlayCtx.lineWidth = Math.max(1.5, 1.5 * dpr);
        overlayCtx.setLineDash([4 * dpr, 4 * dpr]);
        if (objDragDraft.mode === 'rect') {
          const a = view.docToView(objDragDraft.startDoc.x, objDragDraft.startDoc.y);
          const b = view.docToView(objDragDraft.curDoc.x, objDragDraft.curDoc.y);
          overlayCtx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
          overlayCtx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        } else if (objDragDraft.points.length >= 2) {
          overlayCtx.beginPath();
          const p0 = view.docToView(objDragDraft.points[0].x, objDragDraft.points[0].y);
          overlayCtx.moveTo(p0.x, p0.y);
          for (let i = 1; i < objDragDraft.points.length; i++) {
            const pi = view.docToView(objDragDraft.points[i].x, objDragDraft.points[i].y);
            overlayCtx.lineTo(pi.x, pi.y);
          }
          overlayCtx.closePath(); overlayCtx.fill(); overlayCtx.stroke();
        }
        overlayCtx.restore();
      }
      // Connect gesture line overlay
      if (connectDraft) {
        const dpr = window.devicePixelRatio || 1;
        const a = view.docToView(connectDraft.startDoc.x, connectDraft.startDoc.y);
        const b = view.docToView(connectDraft.curDoc.x, connectDraft.curDoc.y);
        overlayCtx.save();
        overlayCtx.setTransform(1, 0, 0, 1, 0, 0);
        overlayCtx.strokeStyle = '#22c55e';
        overlayCtx.lineWidth = Math.max(2, 2 * dpr);
        overlayCtx.setLineDash([5 * dpr, 3 * dpr]);
        overlayCtx.beginPath(); overlayCtx.moveTo(a.x, a.y); overlayCtx.lineTo(b.x, b.y); overlayCtx.stroke();
        overlayCtx.restore();
      }
      drawMarchingAntsOverlay(overlayCtx);
      drawSelectionDraftOverlay(overlayCtx);
      drawTransformOverlay(overlayCtx);
    } else if (lastOverlayBounds) {
      overlayCtx.clearRect(lastOverlayBounds.x, lastOverlayBounds.y, lastOverlayBounds.w, lastOverlayBounds.h);
      lastOverlayBounds = null;
    }

    if (vx === null || vy === null || activeTool !== 'brush' || isAnyTransformActive()) return;
    const cfg = activeBrushConfig();
    const r = Math.max(2, (cfg.size * 0.5) * view.zoom);
    const lw = Math.max(1, window.devicePixelRatio || 1);
    overlayCtx.save();
    if (engine.active && stabiliserState.lengthPx > 0 && engine.stabiliser.active) {
      overlayCtx.beginPath();
      overlayCtx.moveTo(engine.stabiliser.bx, engine.stabiliser.by);
      overlayCtx.lineTo(vx, vy);
      overlayCtx.lineWidth = Math.max(1.5, lw * 1.5);
      overlayCtx.strokeStyle = 'rgba(245, 158, 11, 0.9)';
      overlayCtx.stroke();
    }
    overlayCtx.beginPath(); overlayCtx.arc(vx, vy, r, 0, Math.PI * 2);
    overlayCtx.lineWidth = lw; overlayCtx.strokeStyle = 'rgba(255,255,255,0.85)'; overlayCtx.stroke();
    overlayCtx.beginPath(); overlayCtx.arc(vx, vy, Math.max(1, r - lw), 0, Math.PI * 2);
    overlayCtx.strokeStyle = 'rgba(20,24,30,0.85)'; overlayCtx.stroke();
    overlayCtx.restore();
    if (!persistent) {
      const pad = Math.ceil(r + lw + 4);
      const bx = Math.max(0, Math.floor(vx - pad)), by = Math.max(0, Math.floor(vy - pad));
      lastOverlayBounds = { x: bx, y: by, w: Math.min(overlayCanvas.width - bx, pad * 2 + 2), h: Math.min(overlayCanvas.height - by, pad * 2 + 2) };
    }
  }

  function computeRectFromDraft(dr) {
    let x0 = dr.startDoc.x, y0 = dr.startDoc.y, x1 = dr.curDoc.x, y1 = dr.curDoc.y;
    let dx = x1 - x0, dy = y1 - y0;
    if (dr.shift) {
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx || 1) * side;
      dy = Math.sign(dy || 1) * side;
      x1 = x0 + dx; y1 = y0 + dy;
    }
    if (dr.center) {
      return { x: x0 - Math.abs(dx), y: y0 - Math.abs(dy), w: Math.abs(dx) * 2, h: Math.abs(dy) * 2 };
    }
    return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
  }

  function hitTestSymmetryHandle(vx, vy) {
    if (symmetryState.mode === 'off') return false;
    const c = view.docToView(symmetryState.axisX, symmetryState.axisY);
    const tol = 14 * (window.devicePixelRatio || 1);
    return Math.hypot(vx - c.x, vy - c.y) <= tol;
  }

  function sampleFromEvent(ev, isUp) {
    const vPt = display.clientToDoc(ev.clientX, ev.clientY);
    const dPt = view.viewToDoc(vPt.x, vPt.y);
    const angles = U.extractAngles(ev);
    const docAz = view.viewAzimuthToDoc(angles.azimuth);
    const docTwist = view.viewTwistToDoc(Number.isFinite(ev.twist) ? ev.twist : 0);
    const p = ev.pointerType === 'mouse' ? (isUp ? 0 : 0.5) : (Number.isFinite(ev.pressure) ? ev.pressure : 0);
    const tMs = (Number.isFinite(ev.timeStamp) && ev.timeStamp > 0) ? ev.timeStamp : performance.now();
    return {
      x: dPt.x, y: dPt.y,
      screenX: vPt.x, screenY: vPt.y,
      vx: vPt.x, vy: vPt.y,
      pressure: p,
      azimuth: docAz,
      altitude: angles.altitude,
      twist: docTwist,
      timeMs: tMs,
      eraser: U.isEraser(ev)
    };
  }

  function commitFittedVectorPoints(layer, points, cfg, color, sym) {
    if (!layer || !layer.isVector || !points || points.length === 0) return null;
    const tFit0 = performance.now();
    // Expand points with active symmetry if enabled!
    const tracks = [];
    if (sym && sym.mode && sym.mode !== 'off' && Mods && Mods.expandSymmetryDab) {
      const sample0 = Mods.expandSymmetryDab({ x: points[0].x, y: points[0].y }, sym);
      for (let k = 0; k < sample0.length; k++) tracks.push([]);
      for (let i = 0; i < points.length; i++) {
        const copies = Mods.expandSymmetryDab({ x: points[i].x, y: points[i].y }, sym);
        for (let k = 0; k < copies.length; k++) {
          tracks[k].push({ x: copies[k].x, y: copies[k].y, pressure: points[i].pressure });
        }
      }
    } else {
      tracks.push(points);
    }
    const cssStepDoc = (window.devicePixelRatio || 1) / Math.max(0.05, view ? view.zoom : 1);
    const fitPosTol = cssStepDoc > 1.0 ? Math.max(0.5, 0.85 * cssStepDoc) : 0.5;
    const fitted = [];
    for (let k = 0; k < tracks.length; k++) {
      const st = VB.fitPointsToStroke(tracks[k], {
        posTol: fitPosTol,
        pressureTol: 0.05,
        cornerAngleDeg: 70,
        brush: cfg,
        color,
        seed: (nextVecSeed++) * 2654435761
      });
      if (st) fitted.push(st);
    }
    lastVectorFitMs = performance.now() - tFit0;
    if (fitted.length === 1) {
      history.addVectorStroke(layer.id, fitted[0]);
    } else if (fitted.length > 1) {
      history.replaceVectorStrokes(layer.id, (layer.strokes || []).concat(fitted));
    }
    return fitted;
  }

  function handlePaintSample(ev, isDown, isUp) {
    const s = sampleFromEvent(ev, isUp);
    const activeLay = doc ? doc.getActiveLayer() : null;
    const onVectorLayer = Boolean(activeLay && activeLay.isVector && doc.paintTarget === 'layer');

    if (isDown) {
      if (eKeyHoldState) eKeyHoldState.drewWhileHeld = true;
      const isPenEraserEnd = s.eraser;
      const strokeCfg = isPenEraserEnd ? brushConfigs.eraser : activeBrushConfig();
      const willErase = isPenEraserEnd || strokeCfg.id === 'eraser' || (!strokeCfg.isSmudge && eraseMode);
      const perm = history.checkEditPermission(willErase ? 'erase' : 'paint');
      if (!perm.ok) { showNotice(perm.reason, perm.layerId); return false; }

      if (onVectorLayer) {
        if (willErase) {
          // Vector eraser: NEVER paint transparent strokes!
          activeVecEraser = new VE.VectorEraserSession({
            doc,
            layer: activeLay,
            mode: vecEraserMode,
            scope: vecEraserScope,
            radius: Math.max(1, strokeCfg.size * 0.5)
          });
          activeVecEraser.addPoint(s.x, s.y);
          flushDirtyDocument();
          drawPersistentOverlay();
          pendingOverlayPos = { x: s.vx, y: s.vy };
          return true;
        }
        if (strokeCfg.isSmudge) {
          showNotice(`${strokeCfg.label} needs pixels below and cannot paint on a vector layer (rasterize first).`, activeLay.id);
          return false;
        }
        activeVecPaintLayerId = activeLay.id;
      } else {
        activeVecPaintLayerId = null;
      }

      // Explicit Color Favorites only: painting no longer auto-overwrites user slots
      const pt = engine.begin(s, strokeCfg, {
        color: colourState.getFgUnit(),
        erase: willErase,
        target: doc.paintTarget,
        view,
        stabiliser: stabiliserState,
        symmetry: symmetryState
      });
      if (pt) { lastLiveRawP = pt.smoothedPressure; lastLiveCurvedP = pt.curvedPressure; }
    } else if (isUp) {
      if (activeVecEraser) {
        const sess = activeVecEraser;
        activeVecEraser = null;
        sess.addPoint(s.x, s.y);
        sess.commit(history);
        flushDirtyDocument();
        if (sess.layer) updateLayerThumb(sess.layer.id);
        updateUndoButtons();
        drawPersistentOverlay();
        autosaveManager.notifyIdle();
      } else if (activeVecPaintLayerId !== null && engine.active) {
        const layId = activeVecPaintLayerId;
        activeVecPaintLayerId = null;
        const vecData = engine.finishForVector(s);
        const targetLay = doc.getLayerById(layId);
        if (vecData && targetLay && targetLay.isVector) {
          commitFittedVectorPoints(targetLay, vecData.points, vecData.config, vecData.color, vecData.symmetry);
        }
        flushDirtyDocument();
        updateLayerThumb(layId);
        updateUndoButtons();
        drawPersistentOverlay();
        autosaveManager.notifyIdle();
      } else {
        const res = engine.end(s, history);
        if (res && res.layerId !== null) updateLayerThumb(res.layerId);
        updateUndoButtons();
        autosaveManager.notifyIdle();
      }
    } else if (activeVecEraser) {
      activeVecEraser.addPoint(s.x, s.y);
      // Let rafTick flush viewCanvas + overlayCanvas together once per vsync instead of per coalesced sample!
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

  function commitSelectionDraft(dr) {
    if (!dr) return;
    const opts = {
      mode: dr.mode,
      antiAlias: selAaCb.checked,
      feather: Math.max(0, parseInt(selFeatherNum.value, 10) || 0)
    };
    if (dr.kind === 'rect') {
      const b = computeRectFromDraft(dr);
      if (b.w >= 0.5 && b.h >= 0.5) selection.selectRect(b.x, b.y, b.w, b.h, opts);
      else if (dr.mode === 'replace') selection.selectNone();
    } else if (dr.kind === 'ellipse') {
      const b = computeRectFromDraft(dr);
      if (b.w >= 0.5 && b.h >= 0.5) selection.selectEllipse(b.x + b.w * 0.5, b.y + b.h * 0.5, b.w * 0.5, b.h * 0.5, opts);
      else if (dr.mode === 'replace') selection.selectNone();
    } else if (dr.kind === 'lasso') {
      if (dr.points.length >= 3) selection.selectLasso(dr.points, opts);
      else if (dr.mode === 'replace') selection.selectNone();
    }
    drawPersistentOverlay();
    updateViewControls();
  }

  function closePolygonSelection(mode) {
    if (polyPoints.length >= 3) {
      selection.selectPolygon(polyPoints, {
        mode: mode || selMode,
        antiAlias: selAaCb.checked,
        feather: Math.max(0, parseInt(selFeatherNum.value, 10) || 0),
        fillRule: 'nonzero'
      });
    }
    polyPoints.length = 0;
    polyHoverDoc = null;
    drawPersistentOverlay();
    updateViewControls();
  }

  function onPointerDown(ev) {
    if (!doc || !view) return;
    if (ev.pointerType === 'touch') return;
    if (activePointerId !== null && ev.pointerId !== activePointerId) return;
    if (!U.isInContact(ev)) return;
    try { viewCanvas.setPointerCapture(ev.pointerId); } catch (_) {}
    const vPt = display.clientToDoc(ev.clientX, ev.clientY);
    const dPt = view.viewToDoc(vPt.x, vPt.y);

    if (spaceDown || ev.button === 1) {
      activePointerId = ev.pointerId; activeMode = 'pan'; lastPanViewX = vPt.x; lastPanViewY = vPt.y;
      viewCanvas.classList.add('panning'); return;
    }

    // Active Transform Box handles & move (tap outside NEVER paints!)
    if (isAnyTransformActive()) {
      const hit = hitTestTransform(vPt.x, vPt.y);
      if (!hit) {
        // Tap outside transform box: do nothing & suppress painting until pen lifts!
        suppressPaintUntilUp = true;
        return;
      }
      activePointerId = ev.pointerId;
      activeMode = 'transform-drag';
      const st = Object.assign({}, vecTransform ? vecTransform.state : transform.state);
      const cx = st.pivotX + st.tx, cy = st.pivotY + st.ty;
      trDrag = {
        handle: hit,
        startDoc: dPt,
        origState: st,
        startAngle: Math.atan2(dPt.y - cy, dPt.x - cx),
        startDist: Math.max(4, Math.hypot(dPt.x - cx, dPt.y - cy))
      };
      return;
    }

    // Dedicated Eyedropper tool (direct pen tap/drag, no keyboard needed) or Alt while on Brush/Fill
    if (activeTool === 'eyedropper' || (ev.altKey && !isSelectionTool(activeTool))) {
      if (ev.altKey) ev.preventDefault();
      activePointerId = ev.pointerId; activeMode = 'eyedropper';
      pickColourAtClient(ev.clientX, ev.clientY); return;
    }

    if (activeTool === 'brush' && hitTestSymmetryHandle(vPt.x, vPt.y)) {
      activePointerId = ev.pointerId; activeMode = 'sym-drag'; return;
    }

    if (activeTool === 'rect' || activeTool === 'ellipse') {
      activePointerId = ev.pointerId; activeMode = 'sel-drag';
      selDraft = { kind: activeTool, startDoc: dPt, curDoc: dPt, shift: ev.shiftKey, center: ev.ctrlKey, mode: resolveEffectiveSelMode(ev) };
      drawPersistentOverlay();
      return;
    }

    if (activeTool === 'lasso') {
      activePointerId = ev.pointerId; activeMode = 'sel-drag';
      selDraft = { kind: 'lasso', points: [dPt], mode: resolveEffectiveSelMode(ev) };
      drawPersistentOverlay();
      return;
    }

    if (activeTool === 'polygon') {
      const now = performance.now();
      if (polyPoints.length >= 3) {
        const firstV = view.docToView(polyPoints[0].x, polyPoints[0].y);
        const closeDist = 14 * (window.devicePixelRatio || 1);
        if (Math.hypot(vPt.x - firstV.x, vPt.y - firstV.y) <= closeDist || (now - lastPolyTapMs < 320)) {
          closePolygonSelection(resolveEffectiveSelMode(ev));
          lastPolyTapMs = 0;
          return;
        }
      }
      polyPoints.push(dPt);
      polyHoverDoc = dPt;
      lastPolyTapMs = now;
      drawPersistentOverlay();
      return;
    }

    if (activeTool === 'wand') {
      selection.selectMagicWand(doc, dPt.x, dPt.y, {
        tolerance: Math.max(0, Math.min(255, parseInt(wandTolNum.value, 10) || 0)),
        contiguous: wandContigCb.checked,
        sampleAll: wandSampleSel.value === 'all',
        mode: resolveEffectiveSelMode(ev),
        feather: Math.max(0, parseInt(selFeatherNum.value, 10) || 0)
      });
      drawPersistentOverlay();
      updateViewControls();
      return;
    }

    if (activeTool === 'shape') {
      if (activeShapeKind === 'polyline') {
        const now = performance.now();
        if (shapePolyPts.length >= 2) {
          const firstV = view.docToView(shapePolyPts[0].x, shapePolyPts[0].y);
          const closeDist = 14 * (window.devicePixelRatio || 1);
          if (shapePolyPts.length >= 3 && Math.hypot(vPt.x - firstV.x, vPt.y - firstV.y) <= closeDist) {
            commitShapePolyline(true);
            lastShapePolyTapMs = 0;
            return;
          }
          if (now - lastShapePolyTapMs < 320) {
            commitShapePolyline();
            lastShapePolyTapMs = 0;
            return;
          }
        }
        const ptAdd = (ev.shiftKey && shapePolyPts.length > 0)
          ? VS.constrainLineEnd(shapePolyPts[shapePolyPts.length - 1].x, shapePolyPts[shapePolyPts.length - 1].y, dPt.x, dPt.y)
          : dPt;
        shapePolyPts.push(ptAdd);
        shapePolyHoverDoc = ptAdd;
        lastShapePolyTapMs = now;
        drawPersistentOverlay();
        return;
      }
      activePointerId = ev.pointerId; activeMode = 'shape-drag';
      shapeDraft = { kind: activeShapeKind, startDoc: dPt, curDoc: dPt, shift: ev.shiftKey, alt: ev.altKey };
      drawPersistentOverlay();
      return;
    }

    if (activeTool === 'object') {
      const lay = getActiveVectorLayer();
      if (!lay) { showNotice('Object tool requires an unlocked vector layer.'); return; }
      const tolDoc = (10 * (window.devicePixelRatio || 1)) / Math.max(1e-4, view.zoom);
      const hit = Ed.pickStrokeAtPoint(lay.strokes || [], dPt.x, dPt.y, tolDoc);
      if (hit) {
        if (ev.shiftKey) {
          if (objSelectedIds.has(hit.stroke.id)) objSelectedIds.delete(hit.stroke.id);
          else objSelectedIds.add(hit.stroke.id);
        } else {
          objSelectedIds = new Set([hit.stroke.id]);
        }
        syncObjectOptionsUI();
        drawPersistentOverlay();
        return;
      }
      // Drag marquee box or lasso to pick multiple strokes!
      activePointerId = ev.pointerId; activeMode = 'obj-drag';
      objDragDraft = { mode: objDragMode, startDoc: dPt, curDoc: dPt, points: [dPt], shift: ev.shiftKey };
      drawPersistentOverlay();
      return;
    }

    if (activeTool === 'points') {
      const lay = getActiveVectorLayer();
      if (!lay) { showNotice('Control Point tool requires an unlocked vector layer.'); return; }
      const tolDoc = (12 * (window.devicePixelRatio || 1)) / Math.max(1e-4, view.zoom);
      const strokes = lay.strokes || [];

      // 1. Check handle hit on currently focused stroke (in move mode)
      if (cpMode === 'move' && cpFocusStrokeId !== null && cpActiveAnchorIdx >= 0) {
        const focusSt = strokes.find(s => s.id === cpFocusStrokeId);
        if (focusSt) {
          const which = Ed.pickHandleAtPoint(focusSt, cpActiveAnchorIdx, dPt.x, dPt.y, tolDoc);
          if (which) {
            activePointerId = ev.pointerId; activeMode = 'cp-drag';
            cpDrag = { kind: 'handle', layerId: lay.id, strokeId: focusSt.id, anchorIdx: cpActiveAnchorIdx, which, startDoc: dPt, origStrokes: strokes.slice(), origStroke: focusSt, dirtyBbox: null };
            return;
          }
        }
      }

      // 2. Check anchor hit
      const ancHit = Ed.pickAnchorAtPoint(strokes, dPt.x, dPt.y, tolDoc, null);
      if (ancHit) {
        cpFocusStrokeId = ancHit.strokeId;
        cpActiveAnchorIdx = ancHit.anchorIndex;
        if (cpMode === 'delete') {
          const res = Ed.deleteAnchor(ancHit.stroke, ancHit.anchorIndex);
          if (res) {
            const next = strokes.map(s => s.id === ancHit.strokeId ? res.stroke : s);
            cpActiveAnchorIdx = -1;
            history.replaceVectorStrokes(lay.id, next, res.dirtyBbox ? VR.bboxToRect(res.dirtyBbox) : null);
            flushDirtyDocument(); updateLayerThumb(lay.id); updateUndoButtons(); autosaveManager.notifyIdle();
          } else {
            showNotice('Cannot delete point: minimum anchor count reached.', lay.id);
          }
          drawPersistentOverlay();
          return;
        }
        if (cpMode === 'corner') {
          const res = Ed.toggleAnchorCorner(ancHit.stroke, ancHit.anchorIndex);
          const next = strokes.map(s => s.id === ancHit.strokeId ? res.stroke : s);
          history.replaceVectorStrokes(lay.id, next, res.dirtyBbox ? VR.bboxToRect(res.dirtyBbox) : null);
          flushDirtyDocument(); updateLayerThumb(lay.id); updateUndoButtons(); drawPersistentOverlay(); autosaveManager.notifyIdle();
          return;
        }
        if (cpMode === 'select-ends') {
          if (!ancHit.isEndpoint) { showNotice('Tap an open stroke endpoint (first or last anchor) to select for Connect.', lay.id); drawPersistentOverlay(); return; }
          const isEnd = ancHit.anchorIndex > 0;
          const existingIdx = cpSelectedEnds.findIndex(e => e.strokeId === ancHit.strokeId && e.isEnd === isEnd);
          if (existingIdx >= 0) cpSelectedEnds.splice(existingIdx, 1);
          else {
            if (cpSelectedEnds.length >= 2) cpSelectedEnds.shift();
            cpSelectedEnds.push({ strokeId: ancHit.strokeId, isEnd });
          }
          syncControlPointOptionsUI(); drawPersistentOverlay();
          return;
        }
        if (cpMode === 'width') {
          activePointerId = ev.pointerId; activeMode = 'cp-drag';
          cpDrag = {
            kind: 'width', layerId: lay.id, strokeId: ancHit.strokeId, anchorIdx: ancHit.anchorIndex,
            startDoc: dPt, startClientY: ev.clientY, origStrokes: strokes.slice(), origStroke: ancHit.stroke,
            origWidthScale: ancHit.stroke.anchors[ancHit.anchorIndex].widthScale || 1.0, dirtyBbox: null
          };
          drawPersistentOverlay();
          return;
        }
        // Default: drag anchor!
        activePointerId = ev.pointerId; activeMode = 'cp-drag';
        cpDrag = { kind: 'anchor', layerId: lay.id, strokeId: ancHit.strokeId, anchorIdx: ancHit.anchorIndex, startDoc: dPt, origStrokes: strokes.slice(), origStroke: ancHit.stroke, dirtyBbox: null };
        drawPersistentOverlay();
        return;
      }

      // 3. No anchor hit -> tap on a stroke line adds an anchor (exact de Casteljau!) in 'move' or 'add' mode, or focuses the stroke!
      const lineHit = Ed.pickStrokeAtPoint(strokes, dPt.x, dPt.y, tolDoc);
      if (lineHit) {
        cpFocusStrokeId = lineHit.stroke.id;
        if (cpMode === 'move' || cpMode === 'add') {
          const added = Ed.addAnchorAtS(lineHit.stroke, lineHit.s);
          const next = strokes.map(s => s.id === lineHit.stroke.id ? added.stroke : s);
          history.replaceVectorStrokes(lay.id, next, null); // exact cut -> 0 px redraw needed!
          updateUndoButtons(); autosaveManager.notifyIdle();
        }
        drawPersistentOverlay();
        return;
      }
      cpActiveAnchorIdx = -1;
      drawPersistentOverlay();
      return;
    }

    if (activeTool === 'connect') {
      const lay = getActiveVectorLayer();
      if (!lay) { showNotice('Connect tool requires an unlocked vector layer.'); return; }
      activePointerId = ev.pointerId; activeMode = 'connect-drag';
      connectDraft = { startDoc: dPt, curDoc: dPt };
      drawPersistentOverlay();
      return;
    }

    if (activeTool === 'fill') {
      const activeLay = doc.getActiveLayer();
      if (activeLay && activeLay.isVector && doc.paintTarget === 'layer') {
        showNotice('Fill cannot paint directly on a vector layer. Fill on a pixel layer below, or Rasterize first.', activeLay.id);
        return;
      }
      const res = Fl.bucketFill(doc, history, dPt.x, dPt.y, {
        color: colourState.getFgUnit(),
        opacity: activeBrushConfig().opacity !== undefined ? activeBrushConfig().opacity : 1,
        tolerance: Math.max(0, Math.min(255, parseInt(fillTolNum.value, 10) || 0)),
        referenceMode: fillSampleSel.value,
        sampleAll: fillSampleSel.value === 'all',
        fillToVectorPath: Boolean(fillVecPathCb && fillVecPathCb.checked),
        includeVectorPath: Boolean(!fillIncVecCb || fillIncVecCb.checked),
        closeGapsPx: fillGapCb.checked ? (parseInt(fillGapNum.value, 10) || 4) : 0,
        expandPx: Math.max(0, Math.min(4, parseInt(fillExpandNum.value, 10) || 0)),
        antiAlias: fillAaCb.checked
      });
      if (!res.ok && res.reason) showNotice(res.reason, res.layerId);
      else if (res.filledPixels > 0) {
        flushDirtyDocument();
        if (res.layerId !== null) updateLayerThumb(res.layerId);
        updateUndoButtons();
      }
      return;
    }

    if (handlePaintSample(ev, true, false)) { activePointerId = ev.pointerId; activeMode = 'paint'; }
  }

  function onPointerMove(ev) {
    if (!doc || !view) return;
    if (ev.pointerType === 'touch') return;
    if (activePointerId !== null && ev.pointerId !== activePointerId) return;
    const list = U.getCoalescedOrSelf(ev);
    if (activeMode === 'transform-drag' && trDrag) {
      const vPt = display.clientToDoc(ev.clientX, ev.clientY);
      const dPt = view.viewToDoc(vPt.x, vPt.y);
      const st = trDrag.origState;
      const cx = st.pivotX + st.tx, cy = st.pivotY + st.ty;
      if (trDrag.handle === 'move') {
        setActiveTransformState({ tx: Math.round(st.tx + (dPt.x - trDrag.startDoc.x)), ty: Math.round(st.ty + (dPt.y - trDrag.startDoc.y)) });
      } else if (trDrag.handle === 'rot') {
        const ang = Math.atan2(dPt.y - cy, dPt.x - cx);
        let deg = st.angleDeg + ((ang - trDrag.startAngle) * 180) / Math.PI;
        if (trSnapCb.checked || ev.shiftKey) deg = Math.round(deg / 15) * 15;
        setActiveTransformState({ angleDeg: deg });
      } else {
        const curDist = Math.max(4, Math.hypot(dPt.x - cx, dPt.y - cy));
        const ratio = curDist / trDrag.startDist;
        const keepProp = trPropCb.checked !== ev.shiftKey;
        if (trDrag.handle === 'l' || trDrag.handle === 'r') {
          setActiveTransformState({ scaleX: Math.max(0.05, st.scaleX * ratio) });
        } else if (trDrag.handle === 't' || trDrag.handle === 'b') {
          setActiveTransformState({ scaleY: Math.max(0.05, st.scaleY * ratio) });
        } else if (keepProp) {
          setActiveTransformState({ scaleX: Math.max(0.05, st.scaleX * ratio), scaleY: Math.max(0.05, st.scaleY * ratio) });
        } else {
          const sx = Math.max(0.05, st.scaleX * (Math.abs(dPt.x - cx) / Math.max(4, Math.abs(trDrag.startDoc.x - cx))));
          const sy = Math.max(0.05, st.scaleY * (Math.abs(dPt.y - cy) / Math.max(4, Math.abs(trDrag.startDoc.y - cy))));
          setActiveTransformState({ scaleX: sx, scaleY: sy });
        }
      }
      flushDirtyDocument();
      syncTransformBar();
      drawPersistentOverlay();
      return;
    }
    if (activeMode === 'sel-drag' && selDraft) {
      for (let i = 0; i < list.length; i++) {
        const vp = display.clientToDoc(list[i].clientX, list[i].clientY);
        const dp = view.viewToDoc(vp.x, vp.y);
        if (selDraft.kind === 'lasso') {
          const last = selDraft.points[selDraft.points.length - 1];
          if (!last || Math.hypot(dp.x - last.x, dp.y - last.y) >= 1.5) selDraft.points.push(dp);
        } else {
          selDraft.curDoc = dp;
          selDraft.shift = list[i].shiftKey;
          selDraft.center = list[i].ctrlKey;
        }
      }
      drawPersistentOverlay();
      return;
    }
    if (activeMode === 'sym-drag') {
      const vPt = display.clientToDoc(ev.clientX, ev.clientY);
      const dPt = view.viewToDoc(vPt.x, vPt.y);
      symmetryState.axisX = Math.max(0, Math.min(doc.width, Math.round(dPt.x)));
      symmetryState.axisY = Math.max(0, Math.min(doc.height, Math.round(dPt.y)));
      if (activeSession) { activeSession.symmetryAxis.x = symmetryState.axisX; activeSession.symmetryAxis.y = symmetryState.axisY; }
      drawPersistentOverlay();
      return;
    }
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
    if (activeMode === 'shape-drag' && shapeDraft) {
      const vp = display.clientToDoc(ev.clientX, ev.clientY);
      shapeDraft.curDoc = view.viewToDoc(vp.x, vp.y);
      shapeDraft.shift = ev.shiftKey;
      shapeDraft.alt = ev.altKey;
      drawPersistentOverlay();
      return;
    }
    if (activeMode === 'obj-drag' && objDragDraft) {
      for (let i = 0; i < list.length; i++) {
        const vp = display.clientToDoc(list[i].clientX, list[i].clientY);
        const dp = view.viewToDoc(vp.x, vp.y);
        if (objDragDraft.mode === 'lasso') {
          const last = objDragDraft.points[objDragDraft.points.length - 1];
          if (!last || Math.hypot(dp.x - last.x, dp.y - last.y) >= 2) objDragDraft.points.push(dp);
        } else {
          objDragDraft.curDoc = dp;
        }
      }
      drawPersistentOverlay();
      return;
    }
    if (activeMode === 'cp-drag' && cpDrag) {
      const lay = doc.getLayerById(cpDrag.layerId);
      if (!lay || !lay.isVector) return;
      const vp = display.clientToDoc(ev.clientX, ev.clientY);
      const dp = view.viewToDoc(vp.x, vp.y);
      let editRes = null;
      if (cpDrag.kind === 'anchor') {
        editRes = Ed.moveAnchor(cpDrag.origStroke, cpDrag.anchorIdx, dp.x - cpDrag.startDoc.x, dp.y - cpDrag.startDoc.y);
      } else if (cpDrag.kind === 'handle') {
        editRes = Ed.moveHandle(cpDrag.origStroke, cpDrag.anchorIdx, cpDrag.which, dp.x, dp.y);
      } else if (cpDrag.kind === 'width') {
        const dyPx = (cpDrag.startClientY - ev.clientY); // drag UP thickens, drag DOWN thins!
        const newScale = Math.max(0.05, Math.min(4.0, cpDrag.origWidthScale * Math.pow(2, dyPx / 60)));
        editRes = Ed.adjustAnchorWidth(cpDrag.origStroke, cpDrag.anchorIdx, newScale);
      }
      if (editRes) {
        const unionD = VR.unionBboxes(cpDrag.dirtyBbox, editRes.dirtyBbox);
        cpDrag.dirtyBbox = unionD;
        lay.strokes = cpDrag.origStrokes.map(s => s.id === cpDrag.strokeId ? editRes.stroke : s);
        if (unionD) {
          const r = VR.bboxToRect(unionD);
          if (r) VR.rerenderVectorLayerRegion(lay, r, doc);
        }
        flushDirtyDocument();
        drawPersistentOverlay();
      }
      return;
    }
    if (activeMode === 'connect-drag' && connectDraft) {
      const vp = display.clientToDoc(ev.clientX, ev.clientY);
      connectDraft.curDoc = view.viewToDoc(vp.x, vp.y);
      drawPersistentOverlay();
      return;
    }
    if (activeTool === 'shape' && activeShapeKind === 'polyline' && shapePolyPts.length > 0 && !U.isInContact(ev)) {
      const vp = display.clientToDoc(ev.clientX, ev.clientY);
      shapePolyHoverDoc = view.viewToDoc(vp.x, vp.y);
      drawPersistentOverlay();
      return;
    }
    if (activeTool === 'polygon' && polyPoints.length > 0 && !U.isInContact(ev)) {
      const vp = display.clientToDoc(ev.clientX, ev.clientY);
      polyHoverDoc = view.viewToDoc(vp.x, vp.y);
      drawPersistentOverlay();
      return;
    }
    if (activeTool !== 'brush') return;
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
    else if (activeMode === 'shape-drag') {
      const dr = shapeDraft; shapeDraft = null;
      const st = buildShapeStrokeFromDraft(dr);
      if (st) {
        const res = VS.commitShapeToLayer(st, doc, history);
        if (!res.ok && res.reason) showNotice(res.reason, res.layerId);
        else { flushDirtyDocument(); const a = doc.getActiveLayer(); if (a) updateLayerThumb(a.id); updateUndoButtons(); autosaveManager.notifyIdle(); }
      }
      drawPersistentOverlay();
    } else if (activeMode === 'obj-drag') {
      const dr = objDragDraft; objDragDraft = null;
      const lay = getActiveVectorLayer();
      if (lay && dr) {
        let picked = [];
        if (dr.mode === 'rect') {
          const x = Math.min(dr.startDoc.x, dr.curDoc.x), y = Math.min(dr.startDoc.y, dr.curDoc.y);
          const w = Math.abs(dr.curDoc.x - dr.startDoc.x), h = Math.abs(dr.curDoc.y - dr.startDoc.y);
          if (w >= 1 || h >= 1) picked = Ed.pickStrokesInRect(lay.strokes || [], { x, y, w, h });
        } else if (dr.points.length >= 3) {
          picked = Ed.pickStrokesInLasso(lay.strokes || [], dr.points);
        }
        if (dr.shift) { for (const id of picked) objSelectedIds.add(id); }
        else objSelectedIds = new Set(picked);
        syncObjectOptionsUI();
      }
      drawPersistentOverlay();
    } else if (activeMode === 'cp-drag' && cpDrag) {
      const drag = cpDrag; cpDrag = null;
      const lay = doc.getLayerById(drag.layerId);
      if (lay && lay.isVector && drag.dirtyBbox) {
        const finalStrokes = lay.strokes.slice();
        lay.strokes = drag.origStrokes.slice();
        history.replaceVectorStrokes(lay.id, finalStrokes, VR.bboxToRect(drag.dirtyBbox));
        flushDirtyDocument(); updateLayerThumb(lay.id); updateUndoButtons(); autosaveManager.notifyIdle();
      }
      drawPersistentOverlay();
    } else if (activeMode === 'connect-drag' && connectDraft) {
      const dr = connectDraft; connectDraft = null;
      const lay = getActiveVectorLayer();
      if (lay) {
        const tolDoc = Math.max(12, (16 * (window.devicePixelRatio || 1)) / Math.max(1e-4, view.zoom));
        const res = Ed.connectByGesture(lay.strokes || [], dr.startDoc, dr.curDoc, tolDoc);
        if (res) {
          history.replaceVectorStrokes(lay.id, res.strokes, res.dirtyBbox ? VR.bboxToRect(res.dirtyBbox) : null);
          flushDirtyDocument(); updateLayerThumb(lay.id); updateUndoButtons(); autosaveManager.notifyIdle();
        } else {
          showNotice('Drag from near one open stroke end to near another to Connect.', lay.id);
        }
      }
      drawPersistentOverlay();
    }
    else if (activeMode === 'sel-drag') { const dr = selDraft; selDraft = null; commitSelectionDraft(dr); }
    else if (activeMode === 'transform-drag') { trDrag = null; }
    else if (activeMode === 'pan') viewCanvas.classList.remove('panning');
    activeMode = null; activePointerId = null;
  }

  function onPointerCancel(ev) {
    if (activePointerId !== ev.pointerId) return;
    if (activeMode === 'paint') {
      if (activeVecEraser) { activeVecEraser.cancel(); activeVecEraser = null; flushDirtyDocument(); drawPersistentOverlay(); }
      else { activeVecPaintLayerId = null; engine.cancel(); flushDirtyDocument(); }
    }
    else if (activeMode === 'sel-drag') { selDraft = null; drawPersistentOverlay(); }
    else if (activeMode === 'transform-drag') { trDrag = null; }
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
    if (!doc || !view) return;
    const vPt = display.clientToDoc(ev.clientX, ev.clientY);
    view.setZoomAbout(view.zoom * Math.pow(1.0015, -ev.deltaY), vPt.x, vPt.y);
    renderViewFull(); updateViewControls();
  }, { passive: false });

  function rafTick(now) {
    if (doc) {
      if (engine.active && engine.config && engine.config.id === 'airbrush') engine.advanceAirbrushClock(now);
      if (doc.dirtyRect) flushDirtyDocument();
      if (pendingOverlayPos) {
        drawOverlayAtView(pendingOverlayPos.x, pendingOverlayPos.y);
        pendingOverlayPos = null;
      } else if (selection && selection.hasSelection && selection.visible && activeMode !== 'paint' && (now - lastAntsDrawMs >= 90)) {
        // Shift dash offset only (outline segments cached once on change; zero cost during active painting!)
        antsPhase = (antsPhase + 1) % 10;
        lastAntsDrawMs = now;
        drawPersistentOverlay();
      }
    }
    if (pendingCurveDotRedraw) { pendingCurveDotRedraw = false; if (bsBackdrop.classList.contains('open')) renderCurveEditor(); }
    requestAnimationFrame(rafTick);
  }
  requestAnimationFrame(rafTick);

  // View & Brush buttons + Shortcuts
  function viewCenter() { return { x: viewCanvas.width * 0.5, y: viewCanvas.height * 0.5 }; }
  fitBtn.addEventListener('click', () => { if (!doc || !view) return; view.fitDocument(doc.width, doc.height, viewCanvas.width, viewCanvas.height); renderViewFull(); updateViewControls(); });
  actualBtn.addEventListener('click', () => { if (!doc || !view) return; view.setActualPixels(viewCanvas.width, viewCanvas.height); renderViewFull(); updateViewControls(); });
  zoomOutBtn.addEventListener('click', () => { if (!doc || !view) return; const c = viewCenter(); view.stepZoomOut(c.x, c.y); renderViewFull(); updateViewControls(); });
  zoomInBtn.addEventListener('click', () => { if (!doc || !view) return; const c = viewCenter(); view.stepZoomIn(c.x, c.y); renderViewFull(); updateViewControls(); });
  zoomSelect.addEventListener('change', () => { if (!doc || !view) return; const z = parseFloat(zoomSelect.value); if (Number.isFinite(z) && z > 0) { const c = viewCenter(); view.setZoomAbout(z, c.x, c.y); renderViewFull(); updateViewControls(); } });
  rotCcwBtn.addEventListener('click', () => { if (!doc || !view) return; const c = viewCenter(); view.stepRotateAbout(-15, c.x, c.y); renderViewFull(); updateViewControls(); });
  rotCwBtn.addEventListener('click', () => { if (!doc || !view) return; const c = viewCenter(); view.stepRotateAbout(15, c.x, c.y); renderViewFull(); updateViewControls(); });
  angleInput.addEventListener('change', () => { if (!doc || !view) return; const v = parseFloat(angleInput.value); if (Number.isFinite(v)) { const c = viewCenter(); view.setAngleAbout(v, c.x, c.y); renderViewFull(); } updateViewControls(); });
  angleInput.addEventListener('dblclick', () => { if (!doc || !view) return; const c = viewCenter(); view.resetRotationAbout(c.x, c.y); renderViewFull(); updateViewControls(); });
  flipHBtn.addEventListener('click', () => { if (!doc || !view) return; const c = viewCenter(); view.toggleFlipHAbout(c.x, c.y); renderViewFull(); updateViewControls(); });
  flipVBtn.addEventListener('click', () => { if (!doc || !view) return; const c = viewCenter(); view.toggleFlipVAbout(c.x, c.y); renderViewFull(); updateViewControls(); });

  function selectBrush(id) {
    if (!brushConfigs[id]) return;
    currentBrushId = id;
    if (id !== 'eraser') lastPaintBrushId = id;
    syncBrushControls();
    drawPersistentOverlay();
  }
  brushButtons.forEach(btn => btn.addEventListener('click', () => selectBrush(btn.getAttribute('data-brush'))));
  paintModeBtns.forEach(btn => btn.addEventListener('click', () => {
    const nextErase = btn.getAttribute('data-paint-mode') === 'erase';
    if (nextErase === eraseMode) return;
    eraseMode = nextErase;
    syncBrushControls();
    updateViewControls();
  }));
  eyedropperRadios.forEach(r => r.addEventListener('change', () => { if (r.checked) { eyedropperMode = r.value; updateViewControls(); } }));

  function isTextFocused() {
    const el = document.activeElement;
    if (!el || el === document.body) return false;
    if (el.offsetParent === null) return false; // hidden modal inputs must never swallow hotkeys!
    if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
    if (el.tagName === 'INPUT') {
      const t = (el.type || 'text').toLowerCase();
      return t === 'text' || t === 'number' || t === 'search' || t === 'email' || t === 'url' || t === 'password';
    }
    return false;
  }
  function stepBrushSize(dir) {
    const cfg = activeBrushConfig();
    const cur = cfg.size;
    // Proportional step (~12%, reversible, minimum 1 px): fine at 3 px, brisk at 200 px
    const factor = 1.12;
    const raw = dir > 0 ? Math.max(cur + 1, Math.round(cur * factor)) : Math.min(cur - 1, Math.round(cur / factor));
    cfg.size = Math.max(1, Math.min(200, raw));
    syncBrushControls();
    drawPersistentOverlay();
  }
  function toggleCanvasOnly() { shell.classList.toggle('canvas-only'); }

  // Tap-or-hold state for E (Eraser): tap (<250 ms, nothing drawn) toggles Eraser; hold (>=250 ms or stroke drawn) erases temporarily then restores previous tool/brush
  const ERASER_HOLD_MS = 250;
  let eKeyHoldState = null;

  // ==================== CENTRAL COMMAND & HOTKEY REGISTRY ====================
  const hotkeys = new HK.HotkeyRegistry();

  function renderShortcutsModal(filterQuery) {
    const q = String(filterQuery || '').trim().toLowerCase();
    const counts = hotkeys.getCounts();
    if (shortcutsSummary) {
      shortcutsSummary.textContent = `${counts.commands} commands · ${counts.conflicts} conflict${counts.conflicts === 1 ? '' : 's'}`;
      shortcutsSummary.classList.toggle('has-conflict', counts.conflicts > 0);
    }
    if (!shortcutsBody) return;
    shortcutsBody.textContent = '';

    const groups = hotkeys.listByCategory();
    let totalShown = 0;
    for (let gi = 0; gi < groups.length; gi++) {
      const grp = groups[gi];
      const matches = grp.items.filter(item => {
        if (!q) return true;
        if (grp.category.toLowerCase().includes(q)) return true;
        if (item.label.toLowerCase().includes(q)) return true;
        if (item.id.toLowerCase().includes(q)) return true;
        if (item.description && item.description.toLowerCase().includes(q)) return true;
        return item.displayShortcuts.some(s => s.toLowerCase().includes(q));
      });
      if (matches.length === 0) continue;
      totalShown += matches.length;

      const sec = document.createElement('div');
      sec.className = 'shortcuts-group';
      const title = document.createElement('div');
      title.className = 'shortcuts-cat-title';
      title.textContent = grp.category;
      sec.appendChild(title);

      for (let i = 0; i < matches.length; i++) {
        const item = matches[i];
        const row = document.createElement('div');
        row.className = 'shortcuts-row';
        row.setAttribute('data-shortcut-id', item.id);
        const lbl = document.createElement('span');
        lbl.className = 'shortcuts-label';
        lbl.textContent = item.label;
        const keys = document.createElement('span');
        keys.className = 'shortcuts-keys';
        for (let k = 0; k < item.displayShortcuts.length; k++) {
          const kbd = document.createElement('kbd');
          kbd.className = 'kbd-key';
          kbd.textContent = item.displayShortcuts[k];
          keys.appendChild(kbd);
        }
        row.appendChild(lbl);
        row.appendChild(keys);
        sec.appendChild(row);
      }
      shortcutsBody.appendChild(sec);
    }

    if (totalShown === 0) {
      const empty = document.createElement('div');
      empty.className = 'shortcuts-empty';
      empty.textContent = `No shortcuts matching "${filterQuery}"`;
      shortcutsBody.appendChild(empty);
    }
  }

  function openShortcutsModal() {
    closeAllMenus();
    aboutModal.classList.remove('open');
    if (shortcutsFilter) shortcutsFilter.value = '';
    renderShortcutsModal('');
    shortcutsBackdrop.classList.add('open');
  }

  function closeShortcutsModal() {
    if (shortcutsFilter && document.activeElement === shortcutsFilter) shortcutsFilter.blur();
    shortcutsBackdrop.classList.remove('open');
  }

  if (shortcutsBtn) shortcutsBtn.addEventListener('click', ev => { ev.stopPropagation(); openShortcutsModal(); });
  if (shortcutsCloseBtn) shortcutsCloseBtn.addEventListener('click', closeShortcutsModal);
  if (shortcutsBackdrop) shortcutsBackdrop.addEventListener('click', ev => { if (ev.target === shortcutsBackdrop) closeShortcutsModal(); });
  if (shortcutsFilter) shortcutsFilter.addEventListener('input', () => renderShortcutsModal(shortcutsFilter.value));

  hotkeys.registerAll([
    // File & Documents
    { id: 'file.new', category: 'File & Documents', label: 'New document…', shortcuts: ['ctrl+n', 'alt+n'], run: () => openNewDocDialog() },
    { id: 'file.open', category: 'File & Documents', label: 'Open painting or image…', shortcut: 'ctrl+o', run: () => doOpenDialog() },
    { id: 'file.save', category: 'File & Documents', label: 'Save (.ora)', shortcut: 'ctrl+s', when: () => Boolean(activeSession), run: () => doSave(false) },
    { id: 'file.saveAs', category: 'File & Documents', label: 'Save as… (.ora)', shortcut: 'ctrl+shift+s', when: () => Boolean(activeSession), run: () => doSave(true) },
    { id: 'file.close', category: 'File & Documents', label: 'Close active document', shortcuts: ['ctrl+w', 'alt+w'], when: () => Boolean(activeSession), run: () => { if (activeSession) requestCloseSession(activeSession.id); } },
    { id: 'view.nextDoc', category: 'File & Documents', label: 'Next document tab', shortcut: 'alt+]', when: () => docManager.sessions.length > 1, run: () => requestSwitchDelta(1) },
    { id: 'view.prevDoc', category: 'File & Documents', label: 'Previous document tab', shortcut: 'alt+[', when: () => docManager.sessions.length > 1, run: () => requestSwitchDelta(-1) },

    // Tools, Brush & Colour
    { id: 'tool.brush', category: 'Tools & Brush', label: 'Brush tool', shortcut: 'b', run: () => { if (currentBrushId === 'eraser') selectBrush(lastPaintBrushId); setTool('brush'); } },
    {
      id: 'brush.eraser',
      category: 'Tools & Brush',
      label: 'Eraser (tap to toggle, hold to erase)',
      shortcut: 'e',
      run: ev => {
        if (ev && ev.repeat) return true;
        if (!eKeyHoldState) {
          eKeyHoldState = {
            downMs: performance.now(),
            drewWhileHeld: false,
            prevTool: activeTool,
            prevBrushId: currentBrushId,
            wasAlreadyEraser: activeTool === 'brush' && currentBrushId === 'eraser'
          };
          if (!eKeyHoldState.wasAlreadyEraser) {
            selectBrush('eraser');
            setTool('brush');
          }
        }
        return true;
      },
      onKeyUp: () => {
        const st = eKeyHoldState;
        eKeyHoldState = null;
        if (!st) return;
        const heldMs = performance.now() - st.downMs;
        if (st.drewWhileHeld || heldMs >= ERASER_HOLD_MS) {
          if (!st.wasAlreadyEraser) {
            selectBrush(st.prevBrushId);
            setTool(st.prevTool);
          }
        } else if (st.wasAlreadyEraser) {
          selectBrush(lastPaintBrushId);
          setTool('brush');
        }
      }
    },
    { id: 'tool.select', category: 'Tools & Brush', label: 'Select tool (last shape)', shortcut: 's', run: () => setTool('select') },
    { id: 'tool.fill', category: 'Tools & Brush', label: 'Fill Bucket tool', shortcut: 'g', run: () => setTool('fill') },
    { id: 'tool.eyedropper', category: 'Tools & Brush', label: 'Eyedropper tool', shortcut: 'i', run: () => setTool('eyedropper') },
    { id: 'tool.shape', category: 'Tools & Brush', label: 'Shape tool (Line/Poly/Rect/Ellipse)', shortcut: 'u', run: () => setTool('shape') },
    { id: 'tool.object', category: 'Tools & Brush', label: 'Object tool (select/restyle strokes)', shortcut: 'o', run: () => setTool('object') },
    { id: 'tool.points', category: 'Tools & Brush', label: 'Control Point tool', shortcut: 'a', run: () => setTool('points') },
    { id: 'tool.connect', category: 'Tools & Brush', label: 'Connect vector ends tool', shortcut: 'j', run: () => setTool('connect') },
    { id: 'brush.sizeDown', category: 'Tools & Brush', label: 'Decrease brush size', shortcut: '[', run: () => stepBrushSize(-1) },
    { id: 'brush.sizeUp', category: 'Tools & Brush', label: 'Increase brush size', shortcut: ']', run: () => stepBrushSize(1) },
    { id: 'colour.swap', category: 'Tools & Brush', label: 'Swap foreground / background', shortcut: 'x', run: () => swapColours() },

    // Edit & Transform
    { id: 'edit.undo', category: 'Edit & Transform', label: 'Undo', shortcut: 'ctrl+z', run: () => doUndo() },
    { id: 'edit.redo', category: 'Edit & Transform', label: 'Redo', shortcuts: ['ctrl+shift+z', 'ctrl+y'], run: () => doRedo() },
    { id: 'edit.cut', category: 'Edit & Transform', label: 'Cut selection', shortcut: 'ctrl+x', run: () => doCut() },
    { id: 'edit.copy', category: 'Edit & Transform', label: 'Copy selection / strokes', shortcut: 'ctrl+c', run: () => { if (activeTool === 'object' && objSelectedIds.size > 0) copySelectedVectorStrokes(); else doCopy(); } },
    { id: 'edit.paste', category: 'Edit & Transform', label: 'Paste as new layer / strokes', shortcut: 'ctrl+v', run: () => { if (activeTool === 'object' && vectorClipboard && vectorClipboard.length > 0 && getActiveVectorLayer()) pasteVectorStrokes(); else doPaste(); } },
    { id: 'edit.clear', category: 'Edit & Transform', label: 'Clear active layer / delete strokes', shortcuts: ['delete', 'backspace'], when: () => Boolean(doc && !isAnyTransformActive()), run: () => { if (activeTool === 'object' && objSelectedIds.size > 0) deleteSelectedVectorStrokes(); else layerClearBtn.click(); } },
    { id: 'layer.mergeDown', category: 'Edit & Transform', label: 'Merge layer down', shortcut: 'ctrl+e', when: () => Boolean(doc && !isAnyTransformActive()), run: () => doMergeDown() },
    { id: 'transform.start', category: 'Edit & Transform', label: 'Free Transform', shortcut: 'ctrl+t', when: () => Boolean(doc), run: () => { if (activeTool === 'object' && objSelectedIds.size > 0) startObjectTransform(); else startTransform(); } },
    { id: 'transform.apply', category: 'Edit & Transform', label: 'Apply active Transform / Finish Polyline', shortcut: 'enter', when: () => Boolean(isAnyTransformActive() || shapePolyPts.length >= 2), run: () => { if (isAnyTransformActive()) applyTransform(); else if (shapePolyPts.length >= 2) commitShapePolyline(); } },
    {
      id: 'ui.cancel',
      category: 'Edit & Transform',
      label: 'Cancel / close active menu, modal, or transform',
      shortcut: 'escape',
      allowInTextInput: true,
      preventDefault: false,
      run: ev => {
        if (vpathBackdrop && vpathBackdrop.classList.contains('open')) { ev.preventDefault(); vpathBackdrop.classList.remove('open'); return true; }
        if (vrastBackdrop && vrastBackdrop.classList.contains('open')) { ev.preventDefault(); vrastBackdrop.classList.remove('open'); return true; }
        if (fmBackdrop && fmBackdrop.classList.contains('open')) { ev.preventDefault(); closeFileMessage(); return true; }
        if (stBackdrop && stBackdrop.classList.contains('open')) { ev.preventDefault(); closeStorageDialog(); return true; }
        if (ndBackdrop && ndBackdrop.classList.contains('open')) { ev.preventDefault(); closeNewDocDialog(); return true; }
        if (cdBackdrop && cdBackdrop.classList.contains('open')) { ev.preventDefault(); closeUnsavedDialog('cancel'); return true; }
        if (tsBackdrop && tsBackdrop.classList.contains('open')) { ev.preventDefault(); closeTrSwitchDialog('stay'); return true; }
        if (shortcutsBackdrop.classList.contains('open')) { ev.preventDefault(); closeShortcutsModal(); return true; }
        if (openMenuItem || adjMenu.classList.contains('open') || (tabOverflowMenu && tabOverflowMenu.classList.contains('open')) || (recentSubmenu && recentSubmenu.classList.contains('open')) || (layerCtxMenu && layerCtxMenu.classList.contains('open')) || (favCtxMenu && favCtxMenu.classList.contains('open'))) { ev.preventDefault(); closeAllMenus(); return true; }
        if (isAnyTransformActive()) { ev.preventDefault(); cancelTransform(); return true; }
        if (shapePolyPts.length > 0) { ev.preventDefault(); shapePolyPts.length = 0; shapePolyHoverDoc = null; drawPersistentOverlay(); return true; }
        if (polyPoints.length > 0) { ev.preventDefault(); polyPoints.length = 0; polyHoverDoc = null; drawPersistentOverlay(); return true; }
        if (blendMenuPopup.classList.contains('open')) { ev.preventDefault(); cancelBlendMenuPreview(); return true; }
        if (aboutModal.classList.contains('open')) { ev.preventDefault(); aboutModal.classList.remove('open'); return true; }
        if (bsBackdrop.classList.contains('open')) { ev.preventDefault(); closeBrushSettings(); return true; }
        if (dragNodeId !== null || layerDragState !== null) { finishLayerDrag(false); return true; }
        return false;
      }
    },

    // Selection
    { id: 'select.all', category: 'Selection', label: 'Select All', shortcut: 'ctrl+a', when: () => Boolean(selection), run: () => { selection.selectAll(); updateSelectMenuState(); drawPersistentOverlay(); updateViewControls(); } },
    { id: 'select.none', category: 'Selection', label: 'Deselect', shortcut: 'ctrl+d', when: () => Boolean(selection), run: () => { selection.selectNone(); updateSelectMenuState(); drawPersistentOverlay(); updateViewControls(); } },
    { id: 'select.reselect', category: 'Selection', label: 'Reselect previous selection', shortcut: 'ctrl+shift+d', when: () => Boolean(selection), run: () => { if (selection.reselect()) { updateSelectMenuState(); drawPersistentOverlay(); updateViewControls(); } } },
    { id: 'select.invert', category: 'Selection', label: 'Invert selection', shortcut: 'ctrl+shift+i', when: () => Boolean(selection), run: () => { selection.invert(); updateSelectMenuState(); drawPersistentOverlay(); updateViewControls(); } },
    { id: 'select.toggleAnts', category: 'Selection', label: 'Hide / show marching ants', shortcut: 'ctrl+h', when: () => Boolean(selection), run: () => { selection.visible = !selection.visible; drawPersistentOverlay(); } },

    // View & Navigation
    {
      id: 'view.pan',
      category: 'View & Navigation',
      label: 'Pan canvas (hold + drag)',
      shortcut: 'space',
      run: () => { spaceDown = true; viewCanvas.classList.add('panning'); },
      onKeyUp: () => { spaceDown = false; if (activeMode !== 'pan') viewCanvas.classList.remove('panning'); }
    },
    { id: 'view.fit', category: 'View & Navigation', label: 'Fit document to window', shortcut: 'ctrl+0', when: () => Boolean(doc), run: () => fitBtn.click() },
    { id: 'view.actual', category: 'View & Navigation', label: 'Actual pixels (100%)', shortcut: 'ctrl+1', when: () => Boolean(doc), run: () => actualBtn.click() },
    { id: 'view.zoomIn', category: 'View & Navigation', label: 'Zoom in', shortcut: 'ctrl+=', when: () => Boolean(doc), run: () => zoomInBtn.click() },
    { id: 'view.zoomOut', category: 'View & Navigation', label: 'Zoom out', shortcut: 'ctrl+-', when: () => Boolean(doc), run: () => zoomOutBtn.click() },
    { id: 'view.rotateCcw', category: 'View & Navigation', label: 'Rotate view −15°', shortcut: '4', when: () => Boolean(doc), run: () => rotCcwBtn.click() },
    { id: 'view.rotateCw', category: 'View & Navigation', label: 'Rotate view +15°', shortcut: '6', when: () => Boolean(doc), run: () => rotCwBtn.click() },
    { id: 'view.rotateReset', category: 'View & Navigation', label: 'Reset view rotation (0°)', shortcut: '5', when: () => Boolean(doc), run: () => { const c = viewCenter(); view.resetRotationAbout(c.x, c.y); renderViewFull(); updateViewControls(); } },
    { id: 'view.flipH', category: 'View & Navigation', label: 'Flip view horizontally', shortcut: 'm', when: () => Boolean(doc), run: () => flipHBtn.click() },
    { id: 'view.canvasOnly', category: 'View & Navigation', label: 'Toggle Canvas-Only mode', shortcut: 'tab', run: () => toggleCanvasOnly() },
    { id: 'view.vectorPaths', category: 'View & Navigation', label: 'Show / hide vector paths', shortcut: 'shift+v', run: () => { if (menuViewPathsBtn) menuViewPathsBtn.click(); } },

    // Help
    { id: 'help.shortcuts', category: 'Help', label: 'Show Keyboard Shortcuts', shortcut: '?', run: () => { if (shortcutsBackdrop.classList.contains('open')) closeShortcutsModal(); else openShortcutsModal(); } },

    // Pointer-drag modifiers (documented in registry for the Shortcuts view)
    { id: 'mod.eyedropper', category: 'Pointer Modifiers', label: 'Temporary Eyedropper (on Brush / Fill)', kind: 'modifier', displayShortcuts: ['Alt + Drag'] },
    { id: 'mod.selAdd', category: 'Pointer Modifiers', label: 'Add to selection / 1:1 Rect & Ellipse', kind: 'modifier', displayShortcuts: ['Shift + Drag'] },
    { id: 'mod.selSub', category: 'Pointer Modifiers', label: 'Subtract from selection', kind: 'modifier', displayShortcuts: ['Alt + Drag'] },
    { id: 'mod.selInt', category: 'Pointer Modifiers', label: 'Intersect selection', kind: 'modifier', displayShortcuts: ['Shift+Alt + Drag'] },
    { id: 'mod.selCenter', category: 'Pointer Modifiers', label: 'Draw Rect / Ellipse from center', kind: 'modifier', displayShortcuts: ['Ctrl + Drag'] },
    { id: 'mod.transform', category: 'Pointer Modifiers', label: 'Transform: snap 15° / toggle ratio', kind: 'modifier', displayShortcuts: ['Shift + Drag'] },
    { id: 'mod.layerSolo', category: 'Pointer Modifiers', label: 'Layers: solo / un-solo layer eye', kind: 'modifier', displayShortcuts: ['Shift + Click'] },

    // Widget-local shortcuts
    { id: 'widget.curve', category: 'Widget Controls', label: 'Dynamics curve (when focused)', kind: 'widget', displayShortcuts: ['↑ / ↓', '← / →', 'Shift+← / →'] },
    { id: 'widget.layerRename', category: 'Widget Controls', label: 'Layer inline rename', kind: 'widget', displayShortcuts: ['Enter', 'Esc'] }
  ]);

  hotkeys.syncDomBindings(document);
  if (hotkeys.getConflicts().length > 0) {
    console.warn('Hotkey registry conflicts detected:', hotkeys.getConflicts());
  }

  window.addEventListener('keydown', ev => {
    if (ev.key === 'Alt' && !isTextFocused()) { ev.preventDefault(); return; }
    hotkeys.handleKeyDown(ev, { isTextFocused });
  });
  window.addEventListener('keyup', ev => { hotkeys.handleKeyUp(ev); });
  window.addEventListener('beforeunload', ev => { if (docManager.hasAnyUnsaved()) { ev.preventDefault(); ev.returnValue = ''; } });

  function replaceDocument(newDoc, newHistory) {
    if (isAnyTransformActive()) cancelTransform();
    if (!activeSession) {
      const added = docManager.addExistingDocument({ doc: newDoc, history: newHistory, activate: true });
      if (added.ok) syncActiveSession();
      return;
    }
    activeSession.doc = newDoc;
    activeSession.history = newHistory || new C.CompositingHistory(newDoc, { budgetBytes: docManager.maxUndoBytes });
    activeSession.history.onHistoryChange = () => {
      docManager.enforceSharedUndoBudget();
      updateDocumentTitleAndTabs();
    };
    activeSession.selection = new Sel.SelectionMask(newDoc.width, newDoc.height);
    newDoc.selectionMask = activeSession.selection.getDocMaskRef();
    activeSession.transform = new Tr.TransformSession();
    activeSession.thumbCache.clear();
    activeSession.maskThumbCache.clear();
    activeSession.symmetryAxis = { x: newDoc.width * 0.5, y: newDoc.height * 0.5 };
    activeSession.viewInitialized = true;
    syncActiveSession();
  }

  global.__penAppHasInk = function () {
    if (!doc) return false;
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

  // ==================== STAGE 4B: AUTOSAVE & CRASH RECOVERY ====================
  const autosaveManager = AS.createAutosaveManager({
    workerClient,
    isBusy: () => Boolean(engine.active || activeVecEraser || isAnyTransformActive()),
    onStorageError: msg => showNotice(msg)
  });

  // Delete autosave snapshot when a document is saved or closed without saving (SV4!)
  onSessionSavedHooks.push(session => autosaveManager.clearDocument(session));
  onSessionClosedHooks.push(session => autosaveManager.clearDocument(session));

  // Snapshot unsaved documents when tab goes hidden (Page 16: visibilitychange -> hidden)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      autosaveManager.snapshotAllUnsaved(docManager.sessions);
    }
  });

  let pendingRecoveryItems = [];
  let discardConfirmArmed = false;
  let recoveryThumbUrls = [];
  function revokeRecoveryThumbUrls() {
    for (let i = 0; i < recoveryThumbUrls.length; i++) URL.revokeObjectURL(recoveryThumbUrls[i]);
    recoveryThumbUrls.length = 0;
  }

  function formatRecoveryTime(ts) {
    try {
      const d = new Date(ts);
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return `${hh}:${mm}, ${d.getDate()} ${months[d.getMonth()]}`;
    } catch (_) {
      return '';
    }
  }

  function openRecoveryDialog(items) {
    if (!recBackdrop || !recListEl || !items || items.length === 0) return;
    pendingRecoveryItems = items.slice();
    discardConfirmArmed = false;
    if (recDiscardBtn) recDiscardBtn.textContent = 'Discard all';
    revokeRecoveryThumbUrls();
    recListEl.textContent = '';

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const row = document.createElement('label');
      row.className = 'recovery-row';
      row.setAttribute('data-rec-key', it.docKey);
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = true;
      cb.setAttribute('data-rec-idx', String(i));
      row.appendChild(cb);
      if (it.thumbnailPng && it.thumbnailPng.length > 0) {
        const url = URL.createObjectURL(new Blob([it.thumbnailPng], { type: 'image/png' }));
        recoveryThumbUrls.push(url);
        const img = document.createElement('img');
        img.src = url;
        img.alt = '';
        row.appendChild(img);
      }
      const meta = document.createElement('div');
      meta.className = 'recovery-meta';
      const ttl = document.createElement('span');
      ttl.className = 'recovery-title';
      ttl.textContent = it.name;
      const tm = document.createElement('span');
      tm.className = 'recovery-time';
      tm.textContent = 'Unsaved changes from ' + formatRecoveryTime(it.updatedAt);
      meta.append(ttl, tm);
      row.appendChild(meta);
      recListEl.appendChild(row);
    }
    recBackdrop.classList.add('open');
  }

  function closeRecoveryDialog() {
    if (recBackdrop) recBackdrop.classList.remove('open');
    discardConfirmArmed = false;
    if (recDiscardBtn) recDiscardBtn.textContent = 'Discard all';
    revokeRecoveryThumbUrls();
  }

  async function recoverSelectedSnapshots() {
    if (!recListEl) return [];
    const checks = Array.from(recListEl.querySelectorAll('input[type="checkbox"][data-rec-idx]'));
    const recovered = [];
    for (let i = 0; i < checks.length; i++) {
      const idx = parseInt(checks[i].getAttribute('data-rec-idx'), 10);
      const item = pendingRecoveryItems[idx];
      if (!item) continue;
      if (checks[i].checked) {
        const res = await openOraBytes(item.bytes, item.name, item.handle || null, { initialUnsaved: true, silent: true });
        if (res.ok && res.session) {
          recovered.push(res.session);
          // Re-snapshot under THIS instance so it stays protected until saved, then remove old instance's entry
          autosaveManager.notifyChange(res.session);
          await autosaveManager.deleteSnapshotEntry(item.docKey);
        }
      }
    }
    pendingRecoveryItems = [];
    closeRecoveryDialog();
    return recovered;
  }

  async function discardAllRecoverySnapshots(force) {
    if (!force && !discardConfirmArmed) {
      discardConfirmArmed = true;
      if (recDiscardBtn) recDiscardBtn.textContent = 'Confirm discard all';
      return false;
    }
    for (let i = 0; i < pendingRecoveryItems.length; i++) {
      await autosaveManager.deleteSnapshotEntry(pendingRecoveryItems[i].docKey);
    }
    pendingRecoveryItems = [];
    closeRecoveryDialog();
    return true;
  }

  if (recRecoverBtn) recRecoverBtn.addEventListener('click', () => recoverSelectedSnapshots());
  if (recDiscardBtn) recDiscardBtn.addEventListener('click', () => discardAllRecoverySnapshots(false));
  if (recCloseBtn) recCloseBtn.addEventListener('click', closeRecoveryDialog);

  async function checkStartupRecovery() {
    const items = await autosaveManager.findRecoverableSnapshots();
    if (items.length > 0) openRecoveryDialog(items);
    return items;
  }

  // Wire docManager onChange to keep tab unsaved dots, status bar & autosave schedule fresh
  docManager.onChange = function (reason, detail) {
    updateDocumentTitleAndTabs();
    syncDocumentDependentControls();
    if (reason === 'history' && detail && detail.session) {
      autosaveManager.notifyChange(detail.session);
    }
  };

  renderTabs();
  syncDocumentDependentControls();
  refreshRecentUI();
  if (!params.has('selftest')) {
    checkStartupRecovery();
  }

  const api = {
    docManager, workerClient, recentStore, saveController, autosaveManager,
    display, engine, brushConfigs, colourState, stabiliserState, symmetryState, hotkeys,
    viewCanvas, overlayCanvas, docCanvas, docCtx, scratch256,
    curveCanvas, previewCanvas, bsBackdrop, canvasNotice, svCanvas,
    blendMenuBtn, blendMenuPopup, trClipWarn,
    ndBackdrop, cdBackdrop, tsBackdrop, fmBackdrop, stBackdrop, recBackdrop,
    emptyOverlay, tabListEl, tabOverflowBtn, tabOverflowMenu, recentSubmenu,
    openShortcutsModal, closeShortcutsModal,
    openNewDocDialog, closeNewDocDialog, submitNewDocDialog, validateNewDocForm,
    openImageSourceAsDocument, openImageFileAsDocument,
    doSave, doOpenDialog, openOraBytes, openFromFileHandle, openFileObject,
    refreshRecentUI, openStorageDialog, closeStorageDialog, showFileMessage, closeFileMessage,
    checkStartupRecovery, openRecoveryDialog, closeRecoveryDialog, recoverSelectedSnapshots, discardAllRecoverySnapshots,
    getLastFileMessage: () => lastFileMessage,
    onSessionSavedHooks, onSessionClosedHooks,
    requestSwitchToSession, requestSwitchDelta, requestCloseSession,
    syncActiveSession, renderTabs,
    getActiveSession: () => activeSession,
    getDoc: () => doc,
    getHistory: () => history,
    getSelection: () => selection,
    getTransform: () => transform,
    getView: () => view,
    getClipboard: () => clipboard,
    setClipboard: c => { clipboard = c; },
    getTool: () => activeTool,
    setTool,
    setSelMode: m => { selMode = m; syncToolOptionsUI(); },
    startTransform, applyTransform, cancelTransform,
    getBrushId: () => currentBrushId,
    getEraseMode: () => eraseMode,
    activeBrushConfig,
    replaceDocument, renderViewFull, renderViewDirtyDocRect, flushDirtyDocument, drawPersistentOverlay,
    updateViewControls, renderLayersPanel, updateThumbnail: updateLayerThumb, toggleCanvasOnly,
    exportPngBlob, doUndo, doRedo, doCut, doCopy, doPaste,
    openBrushSettings, closeBrushSettings, setBsCategory, syncBrushControls, syncColourUI,
    openBlendMenu, previewBlendMode, cancelBlendMenuPreview, commitBlendMode,
    setTheme: pref => applyTheme(pref, true),
    getTheme: () => ({ preference: themePreference, resolved: resolveTheme(themePreference) }),
    setEyedropperMode: m => { eyedropperMode = m; eyedropperRadios.forEach(r => r.checked = (r.value === m)); },
    setThumbnailsEnabled: v => { thumbnailsEnabled = Boolean(v); },
    setBrush: id => selectBrush(id),
    setEraseMode: v => { eraseMode = Boolean(v); syncBrushControls(); updateViewControls(); },
    setBrushSize: sz => { activeBrushConfig().size = sz; syncBrushControls(); },
    setBrushColor: c => { colourState.setFgRgb(Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)); syncColourUI(); },
    setStabiliser: o => { Object.assign(stabiliserState, o || {}); syncBrushControls(); },
    setSymmetry: o => { Object.assign(symmetryState, o || {}); syncBrushControls(); drawPersistentOverlay(); },
    // Stage 5A Vector API
    addVectorLayer: name => { if (!doc) return null; const n = history.addVectorLayerAboveActive(name); flushDirtyDocument(); updateLayerThumb(n.id); renderLayersPanel(false); drawPersistentOverlay(); updateViewControls(); return n; },
    rasterizeActiveLayer: () => { if (!doc) return null; const a = doc.getActiveLayer(); if (!a || !a.isVector) return null; const r = history.rasterizeVectorLayer(a.id); flushDirtyDocument(); renderLayersPanel(false); drawPersistentOverlay(); updateViewControls(); return r; },
    setVectorPaths: o => { Object.assign(vectorPathSettings, o || {}); saveVectorPathSettings(); syncVectorPathDialogUI(); drawPersistentOverlay(); updateViewControls(); },
    getVectorPathSettings: () => Object.assign({}, vectorPathSettings),
    setVectorEraser: o => {
      if (o && o.mode) { vecEraserMode = o.mode; vecEraserModeRadios.forEach(r => { r.checked = (r.value === vecEraserMode); }); }
      if (o && o.scope) { vecEraserScope = o.scope; if (vecEraserScopeSel) vecEraserScopeSel.value = vecEraserScope; }
      syncBrushControls(); updateViewControls();
    },
    getVectorEraserSettings: () => ({ mode: vecEraserMode, scope: vecEraserScope }),
    getLastVectorFitMs: () => lastVectorFitMs,
    commitFittedVectorPoints,
    isVecTransformActive: () => Boolean(vecTransform),
    // Stage 5B Editing API
    setShapeKind: k => { activeShapeKind = k; shapeKindBtns.forEach(x => x.classList.toggle('active', x.getAttribute('data-shape-kind') === k)); },
    commitShapeStroke: st => VS.commitShapeToLayer(st, doc, history),
    getObjectSelectedIds: () => Array.from(objSelectedIds),
    setObjectSelectedIds: ids => { objSelectedIds = new Set(ids || []); syncObjectOptionsUI(); drawPersistentOverlay(); },
    setObjectScaleLineWidth: v => { if (objScaleWidthCb) objScaleWidthCb.checked = Boolean(v); },
    applyObjectRestyle,
    startObjectTransform,
    deleteSelectedVectorStrokes,
    copySelectedVectorStrokes,
    pasteVectorStrokes,
    simplifySelectedStrokes,
    setControlPointMode: m => { cpMode = m; cpModeRadios.forEach(r => { r.checked = (r.value === m); }); drawPersistentOverlay(); },
    setControlPointSelectedEnds: ends => { cpSelectedEnds = (ends || []).slice(0, 2); syncControlPointOptionsUI(); drawPersistentOverlay(); },
    connectSelectedControlPointEnds
  };
  Object.defineProperties(api, {
    view: { get: () => view, enumerable: true },
    transform: { get: () => transform, enumerable: true }
  });
  global.__stage5BApp = api;
  global.__stage5AApp = api;
  global.__stage4BApp = api;
  global.__stage4AApp = api;
  global.__stage3CApp = api;
  global.__stage3BApp = api;
  global.__stage3App = api;
  global.__stage2App = api; // Compat alias for reusable harness checks (PF8, etc.)
  global.__penAppReady = true;
})(window);

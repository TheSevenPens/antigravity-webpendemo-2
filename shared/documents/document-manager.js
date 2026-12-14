(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const C = ns.compositing;
  const V = ns.view;
  const Sel = ns.selection;
  const Tr = ns.transform;

  const MIN_DIM = 1;
  const MAX_DIM = 16384;
  const DEFAULT_MAX_MEMORY_BYTES = 2048 * 1024 * 1024; // 2048 MB total budget across all open documents
  const DEFAULT_MAX_UNDO_BYTES = 512 * 1024 * 1024;    // 512 MB shared undo budget across all open documents

  const DOCUMENT_PRESETS = [
    { id: 'screen-fhd', label: 'Screen 1920 × 1080', width: 1920, height: 1080 },
    { id: 'screen-qhd', label: 'QHD 2560 × 1440', width: 2560, height: 1440 },
    { id: 'screen-4k', label: '4K 3840 × 2160', width: 3840, height: 2160 },
    { id: 'square-2k', label: 'Square 2048 × 2048', width: 2048, height: 2048 },
    { id: 'square-4k', label: 'Square 4096 × 4096', width: 4096, height: 4096 },
    { id: 'a4-300', label: 'A4 (300 dpi) 2480 × 3508', width: 2480, height: 3508 },
    { id: 'a5-300', label: 'A5 (300 dpi) 1748 × 2480', width: 1748, height: 2480 },
    { id: 'letter-300', label: 'US Letter (300 dpi) 2550 × 3300', width: 2550, height: 3300 },
    { id: 'canvas-4x3', label: 'Canvas 4000 × 3000', width: 4000, height: 3000 }
  ];

  function parseHexRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return { r: 255, g: 255, b: 255 };
    const v = parseInt(m[1], 16);
    return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
  }

  function formatMB(bytes) {
    const mb = bytes / (1024 * 1024);
    return mb >= 100 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
  }

  function estimateLayerBytes(width, height) {
    return width * height * 4;
  }

  // Layers + room for cached picture (Page 14: layers + composite headroom)
  function estimateDocumentBytes(width, height, layerCount) {
    const n = Math.max(1, layerCount || 1);
    return estimateLayerBytes(width, height) * (n + 1);
  }

  function DocumentSession(opts) {
    this.id = opts.id;
    this.name = opts.name || 'Untitled 1';
    this.fileHandle = opts.fileHandle || null;
    this.fileKey = opts.fileKey || null; // optional string identity for tests / non-FSAA deduplication
    this.doc = opts.doc;
    this.history = opts.history;
    this.view = opts.view || new V.ViewTransform();
    this.viewInitialized = Boolean(opts.viewInitialized);
    this.selection = opts.selection || new Sel.SelectionMask(this.doc.width, this.doc.height);
    this.doc.selectionMask = this.selection.getDocMaskRef();
    this.transform = opts.transform || new Tr.TransformSession();
    this.thumbCache = new Map();
    this.maskThumbCache = new Map();
    this.symmetryAxis = { x: this.doc.width * 0.5, y: this.doc.height * 0.5 };
    this.saving = false;
    this.lastSavedAt = null;
    this.unknownExtensions = opts.unknownExtensions || []; // preserved for Stage 4B (OR5)
  }

  DocumentSession.prototype.isUnsaved = function () {
    return this.history ? this.history.isUnsaved() : false;
  };

  DocumentSession.prototype.getMemoryBytes = function () {
    const layerBytes = this.doc ? this.doc.getLayerMemoryBytes() : 0;
    const undoBytes = this.history ? this.history.totalBytes : 0;
    return layerBytes + undoBytes;
  };

  DocumentSession.prototype.dropBackgroundCaches = function () {
    if (this.doc) this.doc.invalidateCache();
  };

  function DocumentManager(options) {
    const o = options || {};
    this.maxMemoryBytes = o.maxMemoryBytes !== undefined ? o.maxMemoryBytes : DEFAULT_MAX_MEMORY_BYTES;
    this.maxUndoBytes = o.maxUndoBytes !== undefined ? o.maxUndoBytes : DEFAULT_MAX_UNDO_BYTES;
    this.sessions = [];
    this.activeId = null;
    this._nextSessionNum = 1;
    this._nextUntitledNum = 1;
    this.lastNewSettings = {
      width: 1920,
      height: 1080,
      presetId: 'screen-fhd',
      background: 'white', // 'white' | 'transparent' | 'colour'
      backgroundColor: '#ffffff'
    };
    this.onChange = typeof o.onChange === 'function' ? o.onChange : null;
  }

  DocumentManager.prototype._emitChange = function (reason, detail) {
    if (this.onChange) this.onChange(reason, detail);
  };

  DocumentManager.prototype.nextUntitledName = function () {
    const used = new Set(this.sessions.map(s => s.name));
    while (used.has(`Untitled ${this._nextUntitledNum}`)) this._nextUntitledNum++;
    return `Untitled ${this._nextUntitledNum}`;
  };

  DocumentManager.prototype.getActive = function () {
    if (this.activeId === null) return null;
    for (let i = 0; i < this.sessions.length; i++) {
      if (this.sessions[i].id === this.activeId) return this.sessions[i];
    }
    return null;
  };

  DocumentManager.prototype.getActiveIndex = function () {
    if (this.activeId === null) return -1;
    for (let i = 0; i < this.sessions.length; i++) {
      if (this.sessions[i].id === this.activeId) return i;
    }
    return -1;
  };

  DocumentManager.prototype.getById = function (id) {
    for (let i = 0; i < this.sessions.length; i++) {
      if (this.sessions[i].id === id) return this.sessions[i];
    }
    return null;
  };

  DocumentManager.prototype.getMemoryStats = function () {
    let layerBytes = 0;
    let undoBytes = 0;
    for (let i = 0; i < this.sessions.length; i++) {
      const s = this.sessions[i];
      layerBytes += s.doc ? s.doc.getLayerMemoryBytes() : 0;
      undoBytes += s.history ? s.history.totalBytes : 0;
    }
    const usedBytes = layerBytes + undoBytes;
    const freeBytes = Math.max(0, this.maxMemoryBytes - usedBytes);
    return {
      layerBytes,
      undoBytes,
      usedBytes,
      maxBytes: this.maxMemoryBytes,
      maxUndoBytes: this.maxUndoBytes,
      freeBytes
    };
  };

  DocumentManager.prototype.enforceSharedUndoBudget = function () {
    let totalUndo = 0;
    for (let i = 0; i < this.sessions.length; i++) totalUndo += this.sessions[i].history.totalBytes;
    if (totalUndo <= this.maxUndoBytes) return 0;
    let droppedTotal = 0;
    // Drop oldest steps from background documents first (Page 14: Memory across documents)
    let safety = 10000;
    while (totalUndo > this.maxUndoBytes && safety-- > 0) {
      let victim = null;
      for (let i = 0; i < this.sessions.length; i++) {
        const s = this.sessions[i];
        if (s.id === this.activeId) continue;
        if (s.history.undoStack.length > 0) { victim = s; break; }
      }
      if (!victim) {
        const active = this.getActive();
        if (active && active.history.undoStack.length > 0) victim = active;
      }
      if (!victim) break;
      const freed = victim.history.dropOldestUndo();
      if (freed <= 0) break;
      totalUndo -= freed;
      droppedTotal += freed;
    }
    return droppedTotal;
  };

  DocumentManager.prototype.validateNewDocument = function (spec) {
    const rawW = spec && spec.width !== undefined ? Number(spec.width) : NaN;
    const rawH = spec && spec.height !== undefined ? Number(spec.height) : NaN;
    const initialLayers = Math.max(1, (spec && spec.initialLayers) ? parseInt(spec.initialLayers, 10) : 1);
    const stats = this.getMemoryStats();

    if (!Number.isFinite(rawW) || !Number.isInteger(rawW) || rawW < MIN_DIM || rawW > MAX_DIM) {
      return {
        ok: false,
        field: 'width',
        reason: `Width must be a whole number from ${MIN_DIM} to ${MAX_DIM} px`,
        oneLayerBytes: 0,
        requiredBytes: 0,
        stats
      };
    }
    if (!Number.isFinite(rawH) || !Number.isInteger(rawH) || rawH < MIN_DIM || rawH > MAX_DIM) {
      return {
        ok: false,
        field: 'height',
        reason: `Height must be a whole number from ${MIN_DIM} to ${MAX_DIM} px`,
        oneLayerBytes: 0,
        requiredBytes: 0,
        stats
      };
    }
    const oneLayerBytes = estimateLayerBytes(rawW, rawH);
    const requiredBytes = estimateDocumentBytes(rawW, rawH, initialLayers);
    if (stats.usedBytes + requiredBytes > this.maxMemoryBytes) {
      return {
        ok: false,
        field: 'memory',
        reason: `Needs ${formatMB(requiredBytes)} (${initialLayers} layer${initialLayers > 1 ? 's' : ''} + cache), but only ${formatMB(stats.freeBytes)} of ${formatMB(this.maxMemoryBytes)} is free. Close a document or use a smaller size.`,
        oneLayerBytes,
        requiredBytes,
        stats
      };
    }
    return {
      ok: true,
      field: null,
      reason: '',
      oneLayerBytes,
      requiredBytes,
      stats
    };
  };

  DocumentManager.prototype._insertSession = function (session, activate) {
    const curIdx = this.getActiveIndex();
    const insertIdx = curIdx >= 0 ? curIdx + 1 : this.sessions.length;
    this.sessions.splice(insertIdx, 0, session);
    if (activate !== false) {
      this.activate(session.id);
    } else {
      this._emitChange('add', { session });
    }
    return session;
  };

  DocumentManager.prototype.createDocument = function (opts) {
    const o = opts || {};
    const initialLayers = o.initialLayers !== undefined ? o.initialLayers : 1;
    const check = this.validateNewDocument({ width: o.width, height: o.height, initialLayers });
    if (!check.ok) return { ok: false, reason: check.reason, field: check.field, session: null };

    const bg = o.background || 'white';
    const paperVisible = bg !== 'transparent';
    const paperColor = bg === 'colour' ? parseHexRgb(o.backgroundColor) : { r: 255, g: 255, b: 255 };
    const name = (o.name && String(o.name).trim()) ? String(o.name).trim() : this.nextUntitledName();
    if (!o.name) this._nextUntitledNum++;

    let doc, history, selection, session;
    try {
      doc = new C.CompositingDocument(o.width, o.height, { initialLayers, paperVisible, paperColor });
      history = new C.CompositingHistory(doc, {
        budgetBytes: this.maxUndoBytes,
        initialUnsaved: Boolean(o.initialUnsaved),
        onHistoryChange: () => {
          this.enforceSharedUndoBudget();
          this._emitChange('history', { session });
        }
      });
      selection = new Sel.SelectionMask(o.width, o.height);
      session = new DocumentSession({
        id: 'doc-' + (this._nextSessionNum++),
        name,
        fileHandle: o.fileHandle || null,
        fileKey: o.fileKey || null,
        doc,
        history,
        selection
      });
    } catch (err) {
      const msg = (err instanceof RangeError)
        ? `Not enough browser memory to allocate ${o.width} × ${o.height} px. Try closing a document or using a smaller size.`
        : String(err && err.message || err);
      return { ok: false, reason: msg, field: 'memory', session: null };
    }

    if (o.rememberSettings) {
      this.lastNewSettings = {
        width: o.width,
        height: o.height,
        presetId: o.presetId || 'custom',
        background: bg,
        backgroundColor: o.backgroundColor || '#ffffff'
      };
    }

    this._insertSession(session, o.activate !== false);
    return { ok: true, reason: '', field: null, session };
  };

  DocumentManager.prototype.addExistingDocument = function (opts) {
    const o = opts || {};
    const doc = o.doc;
    if (!doc) return { ok: false, reason: 'Missing document', session: null };
    const needed = doc.getLayerMemoryBytes() + estimateLayerBytes(doc.width, doc.height);
    const stats = this.getMemoryStats();
    if (stats.usedBytes + needed > this.maxMemoryBytes) {
      return {
        ok: false,
        reason: `Opening "${o.name || 'document'}" needs ${formatMB(needed)}, but only ${formatMB(stats.freeBytes)} of ${formatMB(this.maxMemoryBytes)} is free. Close a document first.`,
        session: null
      };
    }
    let session = null;
    const history = o.history || new C.CompositingHistory(doc, {
      budgetBytes: this.maxUndoBytes,
      initialUnsaved: Boolean(o.initialUnsaved),
      onHistoryChange: () => {
        this.enforceSharedUndoBudget();
        this._emitChange('history', { session });
      }
    });
    history.onHistoryChange = () => {
      this.enforceSharedUndoBudget();
      this._emitChange('history', { session });
    };
    session = new DocumentSession({
      id: 'doc-' + (this._nextSessionNum++),
      name: o.name || this.nextUntitledName(),
      fileHandle: o.fileHandle || null,
      fileKey: o.fileKey || null,
      doc,
      history,
      unknownExtensions: o.unknownExtensions || []
    });
    this._insertSession(session, o.activate !== false);
    return { ok: true, reason: '', session };
  };

  DocumentManager.prototype.findSessionByHandle = async function (handle, fileKey) {
    for (let i = 0; i < this.sessions.length; i++) {
      const s = this.sessions[i];
      if (handle && s.fileHandle) {
        if (s.fileHandle === handle) return s;
        if (typeof s.fileHandle.isSameEntry === 'function') {
          try {
            if (await s.fileHandle.isSameEntry(handle)) return s;
          } catch (_) {}
        }
      }
      if (fileKey && s.fileKey && s.fileKey === fileKey) return s;
    }
    return null;
  };

  DocumentManager.prototype.activate = function (id) {
    const next = this.getById(id);
    if (!next) return false;
    if (this.activeId === id) {
      this._emitChange('activate', { session: next, prev: next });
      return true;
    }
    const prev = this.getActive();
    if (prev && prev !== next) {
      prev.dropBackgroundCaches();
    }
    this.activeId = id;
    this._emitChange('activate', { session: next, prev });
    return true;
  };

  DocumentManager.prototype.activateDelta = function (delta) {
    if (this.sessions.length <= 1) return false;
    const idx = this.getActiveIndex();
    if (idx < 0) return false;
    const nextIdx = (idx + delta + this.sessions.length) % this.sessions.length;
    return this.activate(this.sessions[nextIdx].id);
  };

  // Closes a session unconditionally (caller handles unsaved confirmation / save-before-close first).
  // Tab selection rule (DC5): closing front tab activates tab to its right, or left if it was last; closing background tab leaves front tab unchanged.
  DocumentManager.prototype.closeImmediate = function (id) {
    const idx = this.sessions.findIndex(s => s.id === id);
    if (idx < 0) return { closed: false, nextActive: this.getActive() };
    const wasActive = (this.activeId === id);
    const removed = this.sessions.splice(idx, 1)[0];
    removed.dropBackgroundCaches();
    removed.thumbCache.clear();
    removed.maskThumbCache.clear();

    if (wasActive) {
      if (this.sessions.length === 0) {
        this.activeId = null;
      } else {
        const nextIdx = idx < this.sessions.length ? idx : this.sessions.length - 1;
        this.activeId = this.sessions[nextIdx].id;
      }
    }
    const nextActive = this.getActive();
    this._emitChange('close', { removed, nextActive, wasActive });
    return { closed: true, removed, nextActive };
  };

  // High-level close workflow supporting DC5 (prompts only when unsaved; Cancel or failed Save keeps open).
  // callbacks: { promptSave(session) -> 'save' | 'dont-save' | 'cancel', saveSession(session) -> Promise<boolean> | boolean }
  DocumentManager.prototype.requestClose = async function (id, callbacks) {
    const session = this.getById(id);
    if (!session) return { closed: false, reason: 'not-found' };
    if (!session.isUnsaved()) {
      return this.closeImmediate(id);
    }
    const choice = callbacks && typeof callbacks.promptSave === 'function'
      ? await callbacks.promptSave(session)
      : 'cancel';
    if (choice === 'cancel' || !choice) {
      return { closed: false, reason: 'cancelled' };
    }
    if (choice === 'save') {
      if (!callbacks || typeof callbacks.saveSession !== 'function') {
        return { closed: false, reason: 'save-unavailable' };
      }
      let saved = false;
      try {
        saved = Boolean(await callbacks.saveSession(session));
      } catch (_) {
        saved = false;
      }
      if (!saved) return { closed: false, reason: 'save-failed' };
      return this.closeImmediate(id);
    }
    if (choice === 'dont-save') {
      return this.closeImmediate(id);
    }
    return { closed: false, reason: 'cancelled' };
  };

  DocumentManager.prototype.hasAnyUnsaved = function () {
    for (let i = 0; i < this.sessions.length; i++) {
      if (this.sessions[i].isUnsaved()) return true;
    }
    return false;
  };

  ns.documents = {
    MIN_DIM,
    MAX_DIM,
    DEFAULT_MAX_MEMORY_BYTES,
    DEFAULT_MAX_UNDO_BYTES,
    DOCUMENT_PRESETS,
    formatMB,
    estimateLayerBytes,
    estimateDocumentBytes,
    DocumentSession,
    DocumentManager
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = ns.documents;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

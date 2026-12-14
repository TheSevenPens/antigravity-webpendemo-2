(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const Ora = ns.openraster;

  function ensureOraExtension(name) {
    const clean = String(name || 'Untitled').trim() || 'Untitled';
    return /\.ora$/i.test(clean) ? clean : (clean + '.ora');
  }

  function hasFileSystemPicker() {
    return typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function';
  }

  async function ensureWritePermission(handle) {
    if (!handle || typeof handle.queryPermission !== 'function') return true;
    try {
      const state = await handle.queryPermission({ mode: 'readwrite' });
      if (state === 'granted') return true;
      if (typeof handle.requestPermission === 'function') {
        const next = await handle.requestPermission({ mode: 'readwrite' });
        return next === 'granted';
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  // Serializes a DocumentSession to .ora using its per-session encodeCache and the off-thread Worker client!
  async function encodeSessionToOra(session, workerClient, options) {
    const opts = options || {};
    if (!session.encodeCache) session.encodeCache = new Map();
    const delayMs = opts.artificialDelayMs || 0;
    const res = await Ora.writeOra(session.doc, {
      encodeCache: session.encodeCache,
      encodeLayerFn: (premul, w, h, fixedBounds) => workerClient.encodeCroppedPremulLayer(premul, w, h, delayMs, fixedBounds),
      encodeMaskFn: (data, w, h) => workerClient.encodePng(data, w, h, 0, delayMs),
      encodeRgbaFn: (data, w, h) => workerClient.encodePng(data, w, h, 6, 0),
      onProgress: opts.onProgress
    });
    return res;
  }

  // Creates a SaveController coordinating:
  // - One save at a time per document (queued follow-up save if changed during save)
  // - Two-half unsaved tracking (beginSave at start -> completeSave ONLY after writable.close() succeeds!)
  // - FSAA file handles (write in place via createWritable) AND download fallback when picker unavailable
  function createSaveController(opts) {
    const workerClient = opts.workerClient;
    const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
    const onSaved = typeof opts.onSaved === 'function' ? opts.onSaved : null;
    const onError = typeof opts.onError === 'function' ? opts.onError : null;
    const triggerDownload = typeof opts.triggerDownload === 'function' ? opts.triggerDownload : null;

    let lastDownloadedBytes = null;
    let lastDownloadedFilename = null;

    async function saveOnce(session, options) {
      const o = options || {};
      const saveAs = Boolean(o.saveAs);
      let targetHandle = o.handleOverride || (saveAs ? null : session.fileHandle);
      const useFsaa = Boolean(targetHandle) || hasFileSystemPicker();

      // 1. If using FSAA and we don't have a handle yet, ask the user where to save BEFORE starting encode!
      if (!targetHandle && hasFileSystemPicker() && !o.forceDownload) {
        try {
          targetHandle = await window.showSaveFilePicker({
            suggestedName: ensureOraExtension(session.name),
            types: [{ description: 'OpenRaster painting', accept: { 'image/openraster': ['.ora'] } }]
          });
        } catch (err) {
          if (err && err.name === 'AbortError') {
            return { ok: false, cancelled: true, error: '' };
          }
          const msg = 'Could not open save picker: ' + (err && err.message ? err.message : String(err));
          if (onError) onError(session, msg);
          return { ok: false, cancelled: false, error: msg };
        }
      }

      // Check write permission on existing handle before doing encode work
      if (targetHandle) {
        const allowed = await ensureWritePermission(targetHandle);
        if (!allowed) {
          const msg = `Permission denied to write "${targetHandle.name || session.name}".`;
          if (onError) onError(session, msg);
          return { ok: false, cancelled: false, error: msg };
        }
      }

      // 2. Capture history position NOW (before encoding starts!) so strokes painted during save stay unsaved! (DC2, SV4)
      const saveToken = session.history.beginSave();
      const targetName = targetHandle && targetHandle.name ? targetHandle.name : ensureOraExtension(session.name);
      session.saving = true;
      if (onProgress) onProgress(session, targetName, 0);

      let encoded;
      try {
        encoded = await encodeSessionToOra(session, workerClient, {
          artificialDelayMs: o.artificialDelayMs || 0,
          onProgress: frac => { if (onProgress) onProgress(session, targetName, frac); }
        });
      } catch (err) {
        session.saving = false;
        if (onProgress) onProgress(session, targetName, null);
        const msg = `Failed to encode "${targetName}": ` + (err && err.message ? err.message : String(err));
        if (onError) onError(session, msg);
        return { ok: false, cancelled: false, error: msg };
      }

      // 3. Write bytes atomically: createWritable -> write -> close (abort on failure so old file is untouched!)
      if (targetHandle && !o.forceDownload) {
        let writable = null;
        try {
          writable = await targetHandle.createWritable();
          await writable.write(encoded.bytes);
          await writable.close(); // File on disk changes ONLY here!
        } catch (err) {
          if (writable && typeof writable.abort === 'function') {
            try { await writable.abort(); } catch (_) {}
          }
          session.saving = false;
          if (onProgress) onProgress(session, targetName, null);
          const msg = `Could not write "${targetName}": ` + (err && err.message ? err.message : String(err));
          if (onError) onError(session, msg);
          return { ok: false, cancelled: false, error: msg };
        }
        // Success! Update session handle/name and mark the save-START revision saved!
        session.fileHandle = targetHandle;
        if (targetHandle.name) session.name = targetHandle.name;
        session.lastSavedAt = Date.now();
        session.history.completeSave(saveToken);
        session.saving = false;
        if (onProgress) onProgress(session, session.name, null);
        if (onSaved) await onSaved(session, { bytes: encoded.bytes, thumbnailPng: encoded.thumbnailPng, stats: encoded.stats, usedHandle: true });
        return { ok: true, cancelled: false, bytes: encoded.bytes, stats: encoded.stats, usedHandle: true };
      }

      // 4. Download fallback when File System Access API is absent (or forceDownload in test)
      const filename = ensureOraExtension(session.name);
      lastDownloadedBytes = encoded.bytes;
      lastDownloadedFilename = filename;
      if (triggerDownload && !o.suppressBrowserDownload) {
        triggerDownload(new Blob([encoded.bytes], { type: 'image/openraster' }), filename);
      }
      session.lastSavedAt = Date.now();
      session.history.completeSave(saveToken);
      session.saving = false;
      if (onProgress) onProgress(session, filename, null);
      if (onSaved) await onSaved(session, { bytes: encoded.bytes, thumbnailPng: encoded.thumbnailPng, stats: encoded.stats, usedHandle: false });
      return { ok: true, cancelled: false, bytes: encoded.bytes, stats: encoded.stats, usedHandle: false };
    }

    // One save at a time per document (Page 16: a second Ctrl+S during a save waits and saves again ONLY if changed!)
    async function saveSession(session, options) {
      if (!session) return { ok: false, cancelled: false, error: 'No active document' };
      if (session._saveInFlight) {
        session._saveQueuedOptions = options || {};
        await session._saveInFlight;
        // After the first save finishes, save again ONLY if there are new unsaved changes (or explicit Save As)
        if (session.isUnsaved() || (session._saveQueuedOptions && session._saveQueuedOptions.saveAs)) {
          const nextOpts = session._saveQueuedOptions;
          session._saveQueuedOptions = null;
          return saveSession(session, nextOpts);
        }
        session._saveQueuedOptions = null;
        return { ok: true, cancelled: false, skippedUnchanged: true };
      }

      const promise = saveOnce(session, options);
      session._saveInFlight = promise;
      try {
        return await promise;
      } finally {
        if (session._saveInFlight === promise) session._saveInFlight = null;
      }
    }

    return {
      saveSession,
      encodeSessionToOra,
      hasFileSystemPicker,
      getLastDownload: () => ({ bytes: lastDownloadedBytes, filename: lastDownloadedFilename })
    };
  }

  ns.saveController = { createSaveController, encodeSessionToOra, ensureOraExtension, hasFileSystemPicker };
  if (typeof module === 'object' && module.exports) {
    module.exports = ns.saveController;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

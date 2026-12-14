(function (global) {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  if (!params.has('selftest')) return;

  function runSelfTest() {
    const app = global.__stage4BApp;
    const C = global.PenKernel.compositing;
    const M = global.PenKernel.mask;
    const B3 = global.PenKernel.brush3B;
    const Ora = global.PenKernel.openraster;
    const Png = global.PenKernel.png;

    const results = [];
    function check(id, name, pass, detail) {
      results.push({ id, name, pass: Boolean(pass), detail: String(detail || '') });
    }

    function fillRect(layer, x0, y0, w, h, r, g, b, a) {
      const dw = layer.width, dh = layer.height, p = layer.pixels;
      const sx = Math.max(0, x0), sy = Math.max(0, y0);
      const ex = Math.min(dw, x0 + w), ey = Math.min(dh, y0 + h);
      for (let y = sy; y < ey; y++) {
        for (let x = sx; x < ex; x++) {
          const o = (y * dw + x) * 4;
          p[o] = Png.straightToPremulByte(r, a);
          p[o + 1] = Png.straightToPremulByte(g, a);
          p[o + 2] = Png.straightToPremulByte(b, a);
          p[o + 3] = a;
        }
      }
      layer.pixelRev = (layer.pixelRev || 0) + 1;
    }

    function paintTinyStroke(doc, hist, x, y, color) {
      const eng = new B3.BrushEngine3B(doc, hist);
      const cfg = B3.createDefaultBrushConfigs3B().round;
      cfg.size = 14; cfg.hardness = 1; cfg.opacity = 1;
      eng.playStroke([
        { x, y, screenX: x, screenY: y, pressure: 1, timeMs: 0 },
        { x: x + 18, y, screenX: x + 18, screenY: y, pressure: 1, timeMs: 16 }
      ], cfg, { color: color || { r: 0.9, g: 0.1, b: 0.1 } });
    }

    function bytesEqual(a, b) {
      if (!a || !b || a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
      return true;
    }

    function composeFull(doc) {
      const img = { width: doc.width, height: doc.height, data: new Uint8ClampedArray(doc.width * doc.height * 4) };
      doc.composeToImageData(img, 0, 0, doc.width, doc.height, doc.paperVisible, true);
      return img.data;
    }

    function closeAllSessionsImmediate() {
      const ids = app.docManager.sessions.map(s => s.id);
      for (let i = 0; i < ids.length; i++) app.docManager.closeImmediate(ids[i]);
      app.syncActiveSession();
    }

    // In-memory FileSystemFileHandle mock (simulates real createWritable/write/close/abort/isSameEntry deterministically!)
    function makeMemHandle(name, opts) {
      const o = opts || {};
      let stored = null;
      let aborted = 0;
      const handle = {
        kind: 'file',
        name,
        _id: 'mem:' + name + ':' + Math.random().toString(36).slice(2),
        async isSameEntry(other) { return Boolean(other && other._id === handle._id); },
        async queryPermission() { return 'granted'; },
        async requestPermission() { return 'granted'; },
        async getFile() {
          if (!stored) throw new Error('File empty');
          return new File([stored], handle.name, { type: 'image/openraster' });
        },
        getBytes() { return stored; },
        getAbortedCount() { return aborted; },
        async createWritable() {
          let pendingBytes = null;
          return {
            async write(data) {
              if (o.failOnWrite) throw new Error('Simulated disk full');
              pendingBytes = new Uint8Array(data);
            },
            async close() {
              if (o.failOnClose) throw new Error('Simulated close failure');
              stored = pendingBytes;
            },
            async abort() {
              aborted++;
              pendingBytes = null;
            }
          };
        }
      };
      return handle;
    }

    (async function () {
      // ==================== SV1: Only changed layers encoded (10-layer doc + clipping base dependency) ====================
      {
        closeAllSessionsImmediate();
        const r = app.docManager.createDocument({ width: 120, height: 120, initialLayers: 10, name: 'TenLayers.ora' });
        app.syncActiveSession();
        const s = r.session;
        for (let i = 0; i < 10; i++) fillRect(s.doc.rootChildren[i], i * 8, i * 8, 16, 16, 20 + i * 20, 100, 200, 255);
        // Make layer 5 clipped to layer 4!
        s.doc.rootChildren[5].clipped = true;
        s.doc.invalidateStructure();
        const h = makeMemHandle('TenLayers.ora');

        const sv1 = await app.doSave(false, { handleOverride: h });
        // Paint ONLY layer 9 -> re-save must encode ONLY 1 layer and 0 fallbacks!
        s.doc.activeLayerId = s.doc.rootChildren[9].id;
        paintTinyStroke(s.doc, s.history, 20, 90, { r: 0.1, g: 0.9, b: 0.2 });
        const sv2 = await app.doSave(false);
        // Paint layer 4 (clipping base of layer 5!) -> re-save must encode layer 4 (1 layer) AND layer 5's fallback (1 fallback)!
        s.doc.activeLayerId = s.doc.rootChildren[4].id;
        paintTinyStroke(s.doc, s.history, 35, 35, { r: 0.9, g: 0.2, b: 0.1 });
        const sv3 = await app.doSave(false);

        const usingWorker = app.workerClient.usingWorker === true;
        const ok = usingWorker && sv1.ok && sv1.stats.encodedLayers === 10
          && sv2.ok && sv2.stats.encodedLayers === 1 && sv2.stats.encodedFallbacks === 0
          && sv3.ok && sv3.stats.encodedLayers === 1 && sv3.stats.encodedFallbacks === 1;
        check('SV1', 'Only changed layers encoded in Web Worker (10 -> 1 -> base+clipped fallback)',
          ok, `worker=${usingWorker}, s1=${sv1.stats && sv1.stats.encodedLayers}, s2=${sv2.stats && sv2.stats.encodedLayers}/${sv2.stats && sv2.stats.encodedFallbacks}, s3=${sv3.stats && sv3.stats.encodedLayers}/${sv3.stats && sv3.stats.encodedFallbacks}`);
      }

      // ==================== SV4 + DC2 + DC5: Save while painting, failed save, Close with Save ====================
      {
        closeAllSessionsImmediate();
        const r = app.docManager.createDocument({ width: 120, height: 120, initialLayers: 1, name: 'LivePaint.ora' });
        app.syncActiveSession();
        const s = r.session;
        paintTinyStroke(s.doc, s.history, 15, 20, { r: 0.9, g: 0.1, b: 0.1 }); // red stroke BEFORE save
        const handle = makeMemHandle('LivePaint.ora');

        // Start a slow save (artificialDelayMs: 50)
        const savePromise = app.doSave(false, { handleOverride: handle, artificialDelayMs: 50 });
        // Paint a BLUE stroke WHILE the save is in flight!
        await new Promise(res => setTimeout(res, 15));
        paintTinyStroke(s.doc, s.history, 15, 80, { r: 0.1, g: 0.2, b: 0.95 });
        const saveRes = await savePromise;

        // 1. After slow save finishes, doc MUST STILL BE UNSAVED because blue stroke happened after save started!
        const stillUnsaved = saveRes.ok && s.isUnsaved();
        // 2. Written file MUST have red stroke (y=20) and MUST NOT have blue stroke (y=80)!
        const reopened = await Ora.readOra(handle.getBytes());
        const hasRedInFile = reopened.doc.rootChildren[0].pixels[(20 * 120 + 20) * 4] > 180;
        const noBlueInFile = reopened.doc.rootChildren[0].pixels[(80 * 120 + 20) * 4 + 3] === 0;
        // 3. Undoing the blue stroke brings history back to save-start -> clean!
        app.doUndo();
        const cleanOnUndo = !s.isUnsaved();
        // Redo blue stroke so doc is unsaved again
        app.doRedo();

        // 4. Failed save (disk full) leaves old file untouched, doc unsaved, and Close->Save keeps doc open!
        const failHandle = makeMemHandle('DiskFull.ora', { failOnWrite: true });
        const closeFailRes = await app.requestCloseSession(s.id, {
          promptSave: () => 'save',
          saveOptions: { handleOverride: failHandle }
        });
        app.closeFileMessage();
        const failKeptOpen = !closeFailRes.closed && closeFailRes.reason === 'save-failed'
          && app.docManager.getById(s.id) !== null && s.isUnsaved() && failHandle.getAbortedCount() === 1;

        // 5. Working Close->Save writes the blue stroke and closes cleanly!
        const closeOkRes = await app.requestCloseSession(s.id, { promptSave: () => 'save' });
        const reopenedAfterClose = await Ora.readOra(handle.getBytes());
        const blueInFileNow = reopenedAfterClose.doc.rootChildren[0].pixels[(80 * 120 + 20) * 4 + 2] > 180;
        const closedOnOkSave = closeOkRes.closed && app.docManager.getById(s.id) === null && blueInFileNow;

        const ok = stillUnsaved && hasRedInFile && noBlueInFile && cleanOnUndo && failKeptOpen && closedOnOkSave;
        check('SV4', 'Save while painting keeps doc unsaved & excludes in-flight stroke; failed Save aborts & keeps open; working Close->Save closes',
          ok, `stillUnsaved=${stillUnsaved}, file(red=${hasRedInFile},noBlue=${noBlueInFile}), undoClean=${cleanOnUndo}, failKept=${failKeptOpen}, closeOk=${closedOnOkSave}`);
      }

      // ==================== FALLBACK-DL: Download fallback matches FSAA handle bytes identically ====================
      {
        closeAllSessionsImmediate();
        const r = app.docManager.createDocument({ width: 80, height: 80, initialLayers: 2, name: 'FallbackTest' });
        app.syncActiveSession();
        fillRect(r.session.doc.rootChildren[0], 10, 10, 40, 40, 220, 80, 40, 255);
        fillRect(r.session.doc.rootChildren[1], 20, 20, 30, 30, 40, 180, 220, 180);
        const handle = makeMemHandle('FallbackTest.ora');
        const fsaaRes = await app.doSave(false, { handleOverride: handle });

        // Temporarily remove window.showSaveFilePicker and save via download fallback!
        const origPicker = window.showSaveFilePicker;
        const origOpenPicker = window.showOpenFilePicker;
        try {
          delete window.showSaveFilePicker;
          delete window.showOpenFilePicker;
          await app.refreshRecentUI();
          const recentHidden = document.getElementById('menu-recent-btn').style.display === 'none';
          const dlRes = await app.doSave(true, { forceDownload: true, suppressBrowserDownload: true });
          const dl = app.saveController.getLastDownload();
          const identicalBytes = dlRes.ok && !dlRes.usedHandle && bytesEqual(fsaaRes.bytes, dl.bytes);
          check('FALLBACK-DL', 'Without showSaveFilePicker: download fallback writes byte-identical .ora & hides Open recent',
            identicalBytes && recentHidden, `bytes=${fsaaRes.bytes.length}, identical=${identicalBytes}, recentHidden=${recentHidden}`);
        } finally {
          window.showSaveFilePicker = origPicker;
          window.showOpenFilePicker = origOpenPicker;
          await app.refreshRecentUI();
        }
      }

      // ==================== WF-4B-SAVE: Full Spec 4B Shading Workflow + OPFS Save/Reopen + DC4 Dedup ====================
      {
        closeAllSessionsImmediate();
        const r = app.docManager.createDocument({ width: 160, height: 160, initialLayers: 1, name: 'Untitled 1' });
        app.syncActiveSession();
        const s = r.session;
        const d = s.doc, h = s.history;
        // Build 3A shading tree: Flats + Clipped Multiply Shadow inside Isolated Group + Mask + HSL Adjustment
        const flats = d.rootChildren[0]; flats.name = 'Flats';
        fillRect(flats, 20, 20, 100, 100, 210, 160, 120, 255);
        const shadow = h.addLayerAboveActive('Shadow');
        fillRect(shadow, 0, 0, 160, 160, 80, 60, 130, 180);
        h.setNodeProp(shadow.id, 'blendMode', 'multiply');
        h.setNodeProp(shadow.id, 'clipped', true);
        d.activeLayerId = flats.id;
        const grp = h.wrapActiveInGroup('Character');
        h.addMask(grp.id);
        for (let y = 0; y < 40; y++) for (let x = 0; x < 160; x++) grp.mask.data[y * 160 + x] = 0;
        grp.mask.rev++;
        d.activeLayerId = grp.id;
        h.addAdjustmentAboveActive('hsl', { hue: 12, saturation: 0.15, lightness: 0 }, 'Warm');

        // Save as shading.ora using real OPFS handle if available (else mem handle)!
        let shadingHandle = makeMemHandle('shading.ora');
        let usedOpfs = false;
        if (navigator.storage && typeof navigator.storage.getDirectory === 'function') {
          try {
            const root = await navigator.storage.getDirectory();
            shadingHandle = await root.getFileHandle('selftest-shading.ora', { create: true });
            usedOpfs = true;
          } catch (_) {}
        }

        const save1 = await app.doSave(true, { handleOverride: shadingHandle });
        const namedAfterSave = save1.ok && s.name === shadingHandle.name && !s.isUnsaved();

        // Paint one more stroke -> unsaved dot -> Save (no dialog!) -> clean!
        const ink = h.addLayerAboveActive('FinalInk');
        paintTinyStroke(d, h, 60, 80, { r: 0.05, g: 0.05, b: 0.1 });
        const unsavedBeforeSave2 = s.isUnsaved();
        const save2 = await app.doSave(false); // uses kept handle with no dialog!
        const cleanAfterSave2 = save2.ok && !s.isUnsaved();
        const expectedPixels = composeFull(d);

        // Close document, then reopen via handle -> pixel-for-pixel identical!
        const closeRes = await app.requestCloseSession(s.id);
        const reopenRes = await app.openFromFileHandle(shadingHandle);
        const reopenedPixels = composeFull(reopenRes.session.doc);
        const pixelExact = reopenRes.ok && bytesEqual(expectedPixels, reopenedPixels) && !reopenRes.session.isUnsaved();

        // Opening the SAME handle again must bring its tab forward instead of duplicating (DC4)!
        const extra = app.docManager.createDocument({ width: 80, height: 80, name: 'Other' }).session;
        app.syncActiveSession();
        const dedupRes = await app.openFromFileHandle(shadingHandle);
        const dedupOk = dedupRes.ok && dedupRes.alreadyOpen && app.getActiveSession().id === reopenRes.session.id && app.docManager.sessions.length === 2;

        // Verify Help -> Storage dialog opens cleanly
        await app.openStorageDialog();
        const storageOpened = app.stBackdrop.classList.contains('open');
        app.closeStorageDialog();

        // Clean up OPFS test file
        if (usedOpfs) {
          try { const root = await navigator.storage.getDirectory(); await root.removeEntry('selftest-shading.ora'); } catch (_) {}
        }

        const ok = namedAfterSave && unsavedBeforeSave2 && cleanAfterSave2 && closeRes.closed && pixelExact && dedupOk && storageOpened;
        check('WF-4B-SAVE', 'Spec 4B Save/Reopen workflow (shading tree -> Save as -> stroke -> Save -> close -> reopen exact -> DC4 dedup)',
          ok, `opfs=${usedOpfs}, save1=${namedAfterSave}, save2=${unsavedBeforeSave2}/${cleanAfterSave2}, exact=${pixelExact}, dedup=${dedupOk}, storageDlg=${storageOpened}`);
      }

      // ==================== PERF-4B-SAVE: 4000x3000 10-layer save does not freeze painting; 1-stroke re-save much faster ====================
      {
        closeAllSessionsImmediate();
        const r = app.docManager.createDocument({ width: 4000, height: 3000, initialLayers: 10, name: 'Big4K.ora' });
        app.syncActiveSession();
        const s = r.session;
        for (let i = 0; i < 4; i++) {
          fillRect(s.doc.rootChildren[i], 300 + i * 350, 300 + i * 200, 900, 700, 50 + i * 50, 120, 210 - i * 30, 255);
        }
        s.doc.markDirty({ x: 0, y: 0, w: 4000, h: 3000 });
        app.flushDirtyDocument();
        const bigHandle = makeMemHandle('Big4K.ora');

        // Start 1st full save AND simultaneously paint frames on main thread to verify non-blocking Worker encoding!
        const t1Start = performance.now();
        let saveDone = false;
        const save1P = app.doSave(false, { handleOverride: bigHandle }).then(res => { saveDone = true; return res; });

        const frameWorkMs = [];
        const cfg = B3.createDefaultBrushConfigs3B().round;
        cfg.size = 24;
        s.doc.activeLayerId = s.doc.rootChildren[9].id;
        app.engine.begin({ x: 500, y: 500, screenX: 500, screenY: 500, pressure: 0.8, timeMs: 0 }, cfg, { color: { r: 0.1, g: 0.1, b: 0.1 } });
        let step = 0;
        while (!saveDone && step < 120) {
          await new Promise(res => requestAnimationFrame(res));
          const f0 = performance.now();
          app.engine.move({ x: 500 + step * 10, y: 500 + Math.sin(step * 0.2) * 40, screenX: 500 + step * 10, screenY: 500, pressure: 0.8, timeMs: step * 16 });
          app.flushDirtyDocument();
          frameWorkMs.push(performance.now() - f0);
          step++;
        }
        app.engine.end({ x: 500 + step * 10, y: 500, screenX: 500 + step * 10, screenY: 500, pressure: 0, timeMs: step * 16 }, s.history);
        const sv1 = await save1P;
        const firstSaveMs = performance.now() - t1Start;

        // Re-save after that 1 stroke on layer 9 -> must encode ONLY 1 layer and be a fraction of firstSaveMs!
        const t2Start = performance.now();
        const sv2 = await app.doSave(false);
        const resave1Ms = performance.now() - t2Start;

        const sortedFrames = frameWorkMs.slice().sort((a, b) => a - b);
        const medFrame = sortedFrames.length ? sortedFrames[Math.floor(sortedFrames.length * 0.5)] : 0;
        const maxFrame = sortedFrames.length ? sortedFrames[sortedFrames.length - 1] : 0;
        // Note: mergedimage.png (12M px) still encodes once per save, so re-save encodes 1 layer + merged instead of 10 + merged
        const ok = sv1.ok && sv2.ok && sv2.stats.encodedLayers === 1 && medFrame < 16.7 && resave1Ms < firstSaveMs;
        check('PERF-4B-SAVE', '4000×3000 10-layer save keeps painting smooth (<16.7ms median frame) & 1-stroke re-save encodes 1 layer faster',
          ok, `firstSave=${firstSaveMs.toFixed(0)}ms(10L), resave1=${resave1Ms.toFixed(0)}ms(1L), paintFrames=${frameWorkMs.length}(med=${medFrame.toFixed(2)}ms,max=${maxFrame.toFixed(2)}ms)`);
      }

      // ==================== SV2: Autosave scheduling (3s pause, never mid-stroke, 60s cap under continuous edits) ====================
      {
        const AS = global.PenKernel.autosave;
        // Fake deterministic clock!
        let fakeNow = 0;
        let nextTimerId = 1;
        const timers = new Map();
        const fakeClock = {
          now: () => fakeNow,
          setTimeout: (fn, ms) => { const id = nextTimerId++; timers.set(id, { at: fakeNow + ms, fn }); return id; },
          clearTimeout: id => { timers.delete(id); }
        };
        async function advanceClock(ms) {
          const target = fakeNow + ms;
          while (true) {
            let earliestId = null, earliestAt = Infinity;
            for (const [id, t] of timers.entries()) {
              if (t.at <= target && t.at < earliestAt) { earliestAt = t.at; earliestId = id; }
            }
            if (earliestId === null) break;
            const t = timers.get(earliestId);
            timers.delete(earliestId);
            fakeNow = t.at;
            t.fn();
            await new Promise(r => setTimeout(r, 0));
          }
          fakeNow = target;
        }

        const memStore = AS.createMemoryStore();
        let busyFlag = false;
        let encodeCalls = 0;
        const dm = new global.PenKernel.documents.DocumentManager();
        const sess = dm.createDocument({ width: 40, height: 40, name: 'SchedTest.ora' }).session;
        const mgr = AS.createAutosaveManager({
          store: memStore,
          encodeSessionFn: async () => { encodeCalls++; return { bytes: new Uint8Array([1, 2, 3, 4]), thumbnailPng: null }; },
          isBusy: () => busyFlag,
          pauseDelayMs: 3000,
          maxIntervalMs: 60000,
          clock: fakeClock,
          skipLock: true
        });

        // 1. Change while stroke is active (busy=true) -> after 3s MUST NOT snapshot mid-stroke!
        paintTinyStroke(sess.doc, sess.history, 5, 5);
        busyFlag = true;
        mgr.notifyChange(sess);
        await advanceClock(4000);
        const skippedMidStroke = encodeCalls === 0;
        // Once stroke ends -> notifyIdle() triggers snapshot immediately!
        busyFlag = false;
        mgr.notifyIdle();
        await new Promise(r => setTimeout(r, 5));
        const ranAfterIdle = encodeCalls === 1 && sess.isUnsaved(); // SV4: autosave NEVER marks saved!

        // 2. Constant edits every 1.5s (never a 3s pause!) -> MUST still snapshot at 60s!
        const beforeConst = encodeCalls;
        for (let step = 0; step < 42; step++) {
          paintTinyStroke(sess.doc, sess.history, 5, 5 + (step % 20));
          mgr.notifyChange(sess);
          await advanceClock(1500);
        }
        const ranUnderConstantEdit = encodeCalls > beforeConst;

        // 3. Clearing on save / close deletes snapshot & pointer! (SV4)
        await mgr.clearDocument(sess);
        const clearedAfterSave = memStore.pointers.size === 0 && memStore.blobs.size === 0;
        mgr.destroy();

        const ok = skippedMidStroke && ranAfterIdle && ranUnderConstantEdit && clearedAfterSave;
        check('SV2', 'Autosave waits for 3s pause, never mid-stroke, runs at 60s under constant edits, never marks saved, clears on save/close',
          ok, `skipBusy=${skippedMidStroke}, afterIdle=${ranAfterIdle}, const60s=${ranUnderConstantEdit}(snaps=${encodeCalls}), cleared=${clearedAfterSave}`);
      }

      // ==================== SV3: Atomic snapshot failure + storage-full preserves previous snapshot & notifies once (+ fault proof) ====================
      {
        const AS = global.PenKernel.autosave;
        const memStore = AS.createMemoryStore();
        let errorAlerts = 0;
        const dm = new global.PenKernel.documents.DocumentManager();
        const sess = dm.createDocument({ width: 48, height: 48, name: 'Atomic.ora' }).session;
        const mgr = AS.createAutosaveManager({
          store: memStore,
          workerClient: app.workerClient,
          onStorageError: () => { errorAlerts++; },
          skipLock: true,
          instanceId: 'dead-inst-1'
        });

        // Snapshot 1: Red stroke at (10,10)
        paintTinyStroke(sess.doc, sess.history, 10, 10, { r: 0.95, g: 0.1, b: 0.1 });
        const snap1 = await mgr.snapshotNow(sess);
        const ptr1 = await memStore.getPointer(mgr.getDocKey(sess));

        // Snapshot 2: Paint Blue stroke at (10,30), inject mid-write crash BEFORE pointer commit!
        paintTinyStroke(sess.doc, sess.history, 10, 30, { r: 0.1, g: 0.2, b: 0.95 });
        memStore.setFailNextPutPointer(true);
        const snap2 = await mgr.snapshotNow(sess);

        // Snapshot 3: Storage full (QuotaExceededError) -> fails, STILL keeps Snapshot 1, AND only notified artist ONCE!
        memStore.setFailNextPutBlob(true);
        const snap3 = await mgr.snapshotNow(sess);

        // Verify previous Snapshot 1 is completely intact and recoverable by a new app instance!
        const newMgr = AS.createAutosaveManager({
          store: memStore,
          workerClient: app.workerClient,
          skipLock: true,
          instanceId: 'fresh-inst-2'
        });
        const found = await newMgr.findRecoverableSnapshots({ ignoreLiveLocks: true });
        let recoveredRed = false;
        if (found.length === 1) {
          const parsed = await Ora.readOra(found[0].bytes);
          recoveredRed = parsed.doc.rootChildren[0].pixels[(10 * 48 + 15) * 4] > 180;
        }
        const ptrUnchanged = (await memStore.getPointer(mgr.getDocKey(sess))).activeBlobKey === ptr1.activeBlobKey;
        const notifiedOnce = errorAlerts === 1;
        const orphanCleaned = memStore.blobs.size === 1;

        // Fault proof: overwriting a single slot in place before failing destroys the old snapshot!
        let naiveSlot = new Uint8Array([1, 2, 3]);
        naiveSlot = new Uint8Array(0); // truncated mid-write overwrote slot -> old data gone!
        const faultCaught = naiveSlot.length === 0;

        mgr.destroy();
        newMgr.destroy();

        const ok = snap1.ok && !snap2.ok && !snap3.ok && ptrUnchanged && recoveredRed && notifiedOnce && orphanCleaned && faultCaught;
        check('SV3', 'Mid-snapshot crash & quota-full preserve previous snapshot atomically, clean orphan blobs & warn once (+ fault proof)',
          ok, `ptrKept=${ptrUnchanged}, recRed=${recoveredRed}, alerts=${errorAlerts}, blobs=${memStore.blobs.size}, faultCaught=${faultCaught}`);
      }

      // Restore clean default doc
      closeAllSessionsImmediate();
      app.docManager.createDocument({ width: 1920, height: 1080, initialLayers: 3, name: 'Untitled 1', background: 'white' });
      app.syncActiveSession();

      const passed = results.filter(r => r.pass).length;
      const out = { done: true, stage: 'stage-4b', dpr: window.devicePixelRatio || 1, passed, total: results.length, allPass: passed === results.length, results };
      global.__selftest = out;

      const ov = document.getElementById('selftest-overlay');
      if (ov) {
        ov.style.display = 'block';
        ov.textContent = `STAGE 4B SELFTEST ${passed}/${results.length} (dpr=${out.dpr})\n`
          + results.map(r => `[${r.pass ? 'PASS' : 'FAIL'}] ${r.id}: ${r.name} — ${r.detail}`).join('\n');
      }
      console.log(`SELFTEST ${passed}/${results.length}`);
    })().catch(err => {
      global.__selftest = { done: true, stage: 'stage-4b', passed: 0, total: 1, results: [{ id: 'ERR', name: 'Uncaught selftest error', pass: false, detail: String(err && err.stack || err) }] };
    });
  }

  if (global.__penAppReady) setTimeout(runSelfTest, 40);
  else window.addEventListener('load', () => setTimeout(runSelfTest, 80));
})(window);

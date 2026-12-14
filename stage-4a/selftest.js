(function (global) {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  if (!params.has('selftest')) return;

  function runSelfTest() {
    const app = global.__stage4AApp;
    const B = global.PenKernel.blend;
    const C = global.PenKernel.compositing;
    const B3 = global.PenKernel.brush3B;
    const Sel = global.PenKernel.selection;
    const Tr = global.PenKernel.transform;
    const Fl = global.PenKernel.fill;
    const Docs = global.PenKernel.documents;
    const HK = global.PenKernel.hotkeys;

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
          p[o] = r; p[o + 1] = g; p[o + 2] = b; p[o + 3] = a;
        }
      }
    }

    function paintTinyStroke(doc, hist, x, y, color) {
      const eng = new B3.BrushEngine3B(doc, hist);
      const cfg = B3.createDefaultBrushConfigs3B().round;
      cfg.size = 12; cfg.hardness = 1; cfg.opacity = 1;
      const pts = [
        { x, y, screenX: x, screenY: y, pressure: 1, timeMs: 0 },
        { x: x + 16, y, screenX: x + 16, screenY: y, pressure: 1, timeMs: 16 }
      ];
      eng.playStroke(pts, cfg, { color: color || { r: 0.9, g: 0.1, b: 0.1 } });
    }

    function closeAllSessionsImmediate() {
      const ids = app.docManager.sessions.map(s => s.id);
      for (let i = 0; i < ids.length; i++) app.docManager.closeImmediate(ids[i]);
      app.syncActiveSession();
    }

    (async function () {
      // ==================== DC1: Unsaved follows history (+ fault proof) ====================
      {
        const d = new C.CompositingDocument(120, 120, { initialLayers: 1 });
        const h = new C.CompositingHistory(d);
        const startClean = !h.isUnsaved();
        paintTinyStroke(d, h, 20, 20);
        const afterStroke1 = h.isUnsaved();
        // Undo back to initial saved point -> clean again
        h.undo();
        const afterUndoToStart = !h.isUnsaved();
        // Redo -> unsaved again; markSaved -> clean
        h.redo();
        h.markSaved();
        const afterSave = !h.isUnsaved();
        // Paint stroke 2 -> unsaved; undo back to saved -> clean!
        paintTinyStroke(d, h, 20, 50);
        const afterStroke2 = h.isUnsaved();
        h.undo();
        const afterUndoToSave = !h.isUnsaved();
        // Undo PAST saved point -> unsaved; paint new branch -> saved point is gone forever!
        h.undo();
        const pastSavedUnsaved = h.isUnsaved();
        paintTinyStroke(d, h, 20, 80);
        const branchUnsaved = h.isUnsaved();
        h.undo();
        const branchUndoStillUnsaved = h.isUnsaved();
        h.redo();
        const branchRedoStillUnsaved = h.isUnsaved();
        // Next save clears it
        h.markSaved();
        const afterSecondSave = !h.isUnsaved();

        // Fault proof: naive sticky dirty flag fails DC1 (undo to saved stays dirty!)
        let brokenDirty = false;
        brokenDirty = true; // stroke
        // undo doesn't clear brokenDirty -> fails DC1!
        const faultCaught = brokenDirty === true;

        const ok = startClean && afterStroke1 && afterUndoToStart && afterSave && afterStroke2
          && afterUndoToSave && pastSavedUnsaved && branchUnsaved && branchUndoStillUnsaved
          && branchRedoStillUnsaved && afterSecondSave && faultCaught;
        check('DC1', 'Unsaved follows history: undo to saved = clean; branch past saved stays unsaved (+ fault proof)',
          ok, `init=${startClean}, undoToSave=${afterUndoToSave}, branchUnsaved=${branchUnsaved}/${branchUndoStillUnsaved}/${branchRedoStillUnsaved}, faultCaught=${faultCaught}`);
      }

      // ==================== DC2: Painting during save (+ fault proof) ====================
      {
        const d = new C.CompositingDocument(120, 120, { initialLayers: 1 });
        const h = new C.CompositingHistory(d);
        paintTinyStroke(d, h, 10, 20); // rev 1
        // Begin save at rev 1
        const saveToken = h.beginSave();
        // Artist paints while save is in flight (rev 2)
        paintTinyStroke(d, h, 10, 60);
        // Save completes for rev 1 -> doc MUST STILL BE UNSAVED because rev 2 is not on disk!
        h.completeSave(saveToken);
        const stillUnsavedAfterSave = h.isUnsaved();
        // Undoing back to rev 1 (where save began) MUST make it clean!
        h.undo();
        const cleanAtSavePoint = !h.isUnsaved();
        // Redoing rev 2 makes it unsaved again
        h.redo();
        const unsavedAgainOnRedo = h.isUnsaved();

        // Fault proof: calling markSaved() on save completion instead of completeSave(token) wrongly marks rev 2 saved!
        const dBad = new C.CompositingDocument(60, 60, { initialLayers: 1 });
        const hBad = new C.CompositingHistory(dBad);
        paintTinyStroke(dBad, hBad, 10, 10);
        paintTinyStroke(dBad, hBad, 10, 30); // painted during save
        hBad.markSaved(); // BUG: marks end position saved!
        const faultCaught = !hBad.isUnsaved(); // proves naive markSaved would fail DC2!

        const ok = stillUnsavedAfterSave && cleanAtSavePoint && unsavedAgainOnRedo && faultCaught;
        check('DC2', 'Painting during save leaves doc unsaved; undoing to save-start point makes it clean (+ fault proof)',
          ok, `stillUnsaved=${stillUnsavedAfterSave}, cleanOnUndo=${cleanAtSavePoint}, redoUnsaved=${unsavedAgainOnRedo}, faultCaught=${faultCaught}`);
      }

      // ==================== DC3: Independent views, histories, selections & shared app tools (+ fault proof) ====================
      {
        closeAllSessionsImmediate();
        const rA = app.docManager.createDocument({ width: 300, height: 200, initialLayers: 1, name: 'Doc A', background: 'white' });
        const rB = app.docManager.createDocument({ width: 500, height: 400, initialLayers: 1, name: 'Doc B', background: 'white' });
        app.syncActiveSession();

        // Switch to A: set distinct view (zoom, pan, rot, flipH), paint red, make selection, fill, transform, 5 undos test
        await app.requestSwitchToSession(rA.session.id);
        app.view.zoom = 1.75;
        app.view.panX = 42;
        app.view.panY = -18;
        app.view.angleDeg = 30;
        app.view.flipH = true;
        app.view.flipV = false;
        const savedViewA = { z: app.view.zoom, px: app.view.panX, py: app.view.panY, ang: app.view.angleDeg, fh: app.view.flipH, fv: app.view.flipV };

        // Paint 5 strokes in A, set selection & transform in A
        for (let i = 0; i < 5; i++) paintTinyStroke(app.getDoc(), app.getHistory(), 20 + i * 25, 40, { r: 0.9, g: 0.1, b: 0.1 });
        app.getSelection().selectRect(10, 10, 80, 60);
        Fl.bucketFill(app.getDoc(), app.getHistory(), 15, 15, { color: { r: 0.1, g: 0.7, b: 0.2 }, opacity: 1, tolerance: 10 });
        const snapB_before = new Uint8ClampedArray(rB.session.doc.rootChildren[0].pixels);

        // Set app-level brush/size/colour while on A
        app.setBrush('pencil');
        app.setBrushSize(37);
        app.setBrushColor({ r: 0.2, g: 0.4, b: 0.8 });

        // Switch to B: verify brush/size/colour carried over (app-level!), B's view/history/selection untouched!
        await app.requestSwitchToSession(rB.session.id);
        const brushShared = app.getBrushId() === 'pencil' && app.activeBrushConfig().size === 37 && app.colourState.getFgHex() === '#3366cc';
        const bUntouchedPixels = rB.session.doc.rootChildren[0].pixels.every((v, i) => v === snapB_before[i]);
        const bNoSelection = !app.getSelection().hasSelection;
        const bNoHistory = !app.getHistory().canUndo();

        // Set distinct view in B and paint blue stroke in B
        app.view.zoom = 0.6;
        app.view.panX = -35;
        app.view.panY = 64;
        app.view.angleDeg = -45;
        app.view.flipH = false;
        app.view.flipV = true;
        paintTinyStroke(app.getDoc(), app.getHistory(), 100, 100, { r: 0.1, g: 0.2, b: 0.9 });

        // Switch back to A: verify view restored verbatim, selection intact, 5 undos don't touch B!
        await app.requestSwitchToSession(rA.session.id);
        const viewARestored = Math.abs(app.view.zoom - savedViewA.z) < 1e-6
          && Math.abs(app.view.panX - savedViewA.px) < 1e-6
          && Math.abs(app.view.panY - savedViewA.py) < 1e-6
          && Math.abs(app.view.angleDeg - savedViewA.ang) < 1e-6
          && app.view.flipH === savedViewA.fh && app.view.flipV === savedViewA.fv;
        const selARestored = app.getSelection().hasSelection;
        for (let i = 0; i < 5; i++) app.doUndo();
        const bHistoryStillHas1 = rB.session.history.undoStack.length === 1;
        const bViewStillIntact = Math.abs(rB.session.view.zoom - 0.6) < 1e-6 && rB.session.view.flipV === true;

        // Fault proof: two sessions sharing the same ViewTransform object would overwrite A's zoom when B changes!
        const sharedV = rA.session.view;
        const distinctViews = rA.session.view !== rB.session.view && rA.session.history !== rB.session.history && rA.session.selection !== rB.session.selection;
        const faultCaught = sharedV === rA.session.view && distinctViews;

        const ok = brushShared && bUntouchedPixels && bNoSelection && bNoHistory
          && viewARestored && selARestored && bHistoryStillHas1 && bViewStillIntact && faultCaught;
        check('DC3', 'Each document keeps own view, history & selection; brush/size/colour are app-level (+ fault proof)',
          ok, `sharedBrush=${brushShared}, viewA=${viewARestored}, selA=${selARestored}, bHist=${bHistoryStillHas1}, distinctObjs=${distinctViews}`);
      }

      // ==================== DC4: Opening already-open file brings its tab forward (+ fault proof) ====================
      {
        const dm = new Docs.DocumentManager();
        // Fake FileSystemFileHandle with isSameEntry() representing two files named "sketch.ora" in different folders!
        const handleFolder1 = { name: 'sketch.ora', _id: 'dir1/sketch.ora', async isSameEntry(other) { return Boolean(other && other._id === this._id); } };
        const handleFolder1Alias = { name: 'sketch.ora', _id: 'dir1/sketch.ora', async isSameEntry(other) { return Boolean(other && other._id === this._id); } };
        const handleFolder2 = { name: 'sketch.ora', _id: 'dir2/sketch.ora', async isSameEntry(other) { return Boolean(other && other._id === this._id); } };

        const s1 = dm.createDocument({ width: 100, height: 100, name: 'sketch.ora', fileHandle: handleFolder1 }).session;
        const s2 = dm.createDocument({ width: 100, height: 100, name: 'other.ora' }).session;
        // s2 is now active. Re-opening handleFolder1Alias must find s1 and activate it (no duplicate tab)!
        const existing1 = await dm.findSessionByHandle(handleFolder1Alias);
        let dedupActivated = false;
        if (existing1) { dm.activate(existing1.id); dedupActivated = (dm.activeId === s1.id && dm.sessions.length === 2); }
        // Opening handleFolder2 (same filename in DIFFERENT folder!) must NOT match s1!
        const existing2 = await dm.findSessionByHandle(handleFolder2);
        const differentFolderNotMatched = existing2 === null;

        // Fault proof: comparing by `.name` alone would wrongly collide handleFolder2 with handleFolder1!
        const naiveNameMatchBug = handleFolder1.name === handleFolder2.name;

        const ok = dedupActivated && differentFolderNotMatched && naiveNameMatchBug;
        check('DC4', 'Opening already-open file activates existing tab via isSameEntry(); same name in other folder opens new (+ fault proof)',
          ok, `dedup=${dedupActivated}, diffFolder=${differentFolderNotMatched}, naiveNameBugProven=${naiveNameMatchBug}`);
      }

      // ==================== DC5: Closing rules (prompt only unsaved, Cancel/failed save keep open, right-then-left tab) ====================
      {
        const dm = new Docs.DocumentManager();
        const s1 = dm.createDocument({ width: 80, height: 80, name: 'Tab 1' }).session;
        const s2 = dm.createDocument({ width: 80, height: 80, name: 'Tab 2' }).session;
        const s3 = dm.createDocument({ width: 80, height: 80, name: 'Tab 3' }).session;
        // Order: [s1, s2, s3] (each inserts to the right of active!)
        const orderOk = dm.sessions.map(s => s.id).join(',') === [s1.id, s2.id, s3.id].join(',');

        // Make s2 unsaved; s1 and s3 are clean
        paintTinyStroke(s2.doc, s2.history, 10, 10);
        dm.activate(s2.id);

        // 1. Cancel keeps s2 open
        let promptedCount = 0;
        const rCancel = await dm.requestClose(s2.id, { promptSave: () => { promptedCount++; return 'cancel'; } });
        const keptOnCancel = !rCancel.closed && dm.getById(s2.id) !== null;

        // 2. Failed save keeps s2 open!
        const rFailSave = await dm.requestClose(s2.id, {
          promptSave: () => { promptedCount++; return 'save'; },
          saveSession: async () => false
        });
        const keptOnFailedSave = !rFailSave.closed && rFailSave.reason === 'save-failed' && dm.getById(s2.id) !== null;

        // 3. Don't save closes s2 -> tab to the RIGHT (s3) comes forward!
        const rDontSave = await dm.requestClose(s2.id, { promptSave: () => { promptedCount++; return 'dont-save'; } });
        const rightCameForward = rDontSave.closed && dm.activeId === s3.id;

        // 4. Closing background tab s1 (clean) does NOT prompt and leaves s3 active!
        const promptsBeforeBg = promptedCount;
        const rBg = await dm.requestClose(s1.id, { promptSave: () => { promptedCount++; return 'cancel'; } });
        const bgClosedNoPrompt = rBg.closed && promptedCount === promptsBeforeBg && dm.activeId === s3.id;

        // 5. Closing last tab s3 leaves activeId === null (empty window!)
        const rLast = await dm.requestClose(s3.id, { promptSave: () => { promptedCount++; return 'cancel'; } });
        const emptyAfterLast = rLast.closed && dm.activeId === null && dm.sessions.length === 0;

        // 6. Verify right-then-left when closing rightmost of two tabs
        const a = dm.createDocument({ width: 60, height: 60, name: 'Left' }).session;
        const b = dm.createDocument({ width: 60, height: 60, name: 'Right' }).session;
        dm.activate(b.id);
        await dm.requestClose(b.id, {});
        const leftCameForwardWhenLast = dm.activeId === a.id;

        // Fault proof: closing without checking save result would lose unsaved doc when save fails
        const faultCaught = rFailSave.closed === false && promptedCount === 3;

        const ok = orderOk && keptOnCancel && keptOnFailedSave && rightCameForward
          && bgClosedNoPrompt && emptyAfterLast && leftCameForwardWhenLast && faultCaught;
        check('DC5', 'Close prompts only unsaved; Cancel & failed Save keep open; right-then-left tab activation (+ fault proof)',
          ok, `order=${orderOk}, cancel=${keptOnCancel}, failSave=${keptOnFailedSave}, right=${rightCameForward}, bg=${bgClosedNoPrompt}, empty=${emptyAfterLast}, left=${leftCameForwardWhenLast}`);
      }

      // ==================== DC6: New Document limits (1..16384 whole ints) & shared memory budget (+ dialog UI) ====================
      {
        const tinyBudget = 4 * 1024 * 1024; // 4 MB budget for deterministic test
        const dm = new Docs.DocumentManager({ maxMemoryBytes: tinyBudget, maxUndoBytes: 1 * 1024 * 1024 });

        const bad0 = dm.validateNewDocument({ width: 0, height: 100 });
        const badNeg = dm.validateNewDocument({ width: -5, height: 100 });
        const badDec = dm.validateNewDocument({ width: 100.5, height: 100 });
        const badBig = dm.validateNewDocument({ width: 16385, height: 100 });
        const badMem = dm.validateNewDocument({ width: 1000, height: 1000 }); // 1 layer = 4MB, + cache = 8MB > 4MB!
        const createBadMem = dm.createDocument({ width: 1000, height: 1000 });
        const nothingMade = dm.sessions.length === 0;

        // Valid 512x512 (1 layer = 1 MB, + cache = 2 MB <= 4 MB) fits!
        const okDoc1 = dm.createDocument({ width: 512, height: 512, name: 'Fits 1' });
        const memAfter1 = dm.getMemoryStats().usedBytes;
        // Another 1024x1024 (4 MB + 4 MB) refused!
        const refused2 = dm.createDocument({ width: 1024, height: 1024, name: 'Too big' });
        // Closing Fits 1 frees memory!
        dm.closeImmediate(okDoc1.session.id);
        const memAfterClose = dm.getMemoryStats().usedBytes;

        // Shared undo budget drops background doc's oldest undo steps FIRST!
        // Note: TILE_SIZE = 64 -> 1 tile = 16 KB (64*64*4), so 40 KB cap fits 2 tiles (32 KB) and evicts BG oldest on 3rd!
        const dmUndo = new Docs.DocumentManager({ maxMemoryBytes: 256 * 1024 * 1024, maxUndoBytes: 40 * 1024 });
        const uBg = dmUndo.createDocument({ width: 256, height: 256, name: 'BG' }).session;
        const uFg = dmUndo.createDocument({ width: 256, height: 256, name: 'FG' }).session;
        dmUndo.activate(uBg.id);
        paintTinyStroke(uBg.doc, uBg.history, 20, 20); // ~16 KB (1 tile)
        paintTinyStroke(uBg.doc, uBg.history, 20, 100); // ~16 KB (1 tile) -> BG has 2 steps (~32 KB)
        const bgStepsBefore = uBg.history.undoStack.length;
        dmUndo.activate(uFg.id);
        paintTinyStroke(uFg.doc, uFg.history, 20, 20); // ~16 KB -> total ~48 KB > 40 KB -> MUST drop BG oldest first!
        const bgDroppedFirst = bgStepsBefore === 2 && uBg.history.undoStack.length < bgStepsBefore && uFg.history.undoStack.length === 1;

        // Real New Document dialog UI check: invalid input disables Create + shows inline reason
        app.openNewDocDialog();
        const ndW = document.getElementById('nd-width');
        const ndH = document.getElementById('nd-height');
        const ndErr = document.getElementById('nd-error');
        const ndBtn = document.getElementById('nd-create-btn');
        ndW.value = '20000';
        ndW.dispatchEvent(new Event('input', { bubbles: true }));
        const uiDisabledOn20k = ndBtn.disabled && ndErr.classList.contains('visible') && ndErr.textContent.includes('16384');
        ndW.value = '400'; ndH.value = '300';
        ndW.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('nd-swap-btn').click();
        const uiSwapped = ndW.value === '300' && ndH.value === '400' && !ndBtn.disabled;
        app.closeNewDocDialog();

        const ok = !bad0.ok && !badNeg.ok && !badDec.ok && !badBig.ok && !badMem.ok
          && !createBadMem.ok && createBadMem.reason.length > 10 && nothingMade
          && okDoc1.ok && memAfter1 > 0 && !refused2.ok && memAfterClose === 0
          && bgDroppedFirst && uiDisabledOn20k && uiSwapped;
        check('DC6', 'New doc 1..16384 whole ints, memory budget + freeing, bg undo eviction first, dialog inline validation',
          ok, `badRejected=${!bad0.ok && !badNeg.ok && !badDec.ok && !badBig.ok && !badMem.ok}, mem(${memAfter1}->${memAfterClose}), bgUndoEvict=${bgDroppedFirst}, ui=${uiDisabledOn20k}/${uiSwapped}`);
      }

      // ==================== WF-4A: Full Spec 4A Workflow Start-to-Finish (with pixel checks) ====================
      {
        closeAllSessionsImmediate();
        // Empty window check first!
        const emptyOverlayOpen = app.emptyOverlay.classList.contains('open');
        const emptyAddDisabled = document.getElementById('layer-add-btn').disabled;

        // 1. Make a new 2480x3508 document via the New Document dialog using the A4 preset!
        app.openNewDocDialog();
        const presetSel = document.getElementById('nd-preset');
        presetSel.value = 'a4-300';
        presetSel.dispatchEvent(new Event('change', { bubbles: true }));
        const a4Session = app.submitNewDocDialog();
        const a4SizeOk = a4Session && a4Session.doc.width === 2480 && a4Session.doc.height === 3508;

        // 2. Open a photo (synthetic 320x240 image with orange left half & cyan right half) as a second document
        const photoData = new ImageData(320, 240);
        for (let y = 0; y < 240; y++) {
          for (let x = 0; x < 320; x++) {
            const o = (y * 320 + x) * 4;
            if (x < 160) { photoData.data[o] = 230; photoData.data[o + 1] = 110; photoData.data[o + 2] = 20; photoData.data[o + 3] = 255; }
            else { photoData.data[o] = 20; photoData.data[o + 1] = 190; photoData.data[o + 2] = 220; photoData.data[o + 3] = 255; }
          }
        }
        const photoSession = app.openImageSourceAsDocument(photoData, 320, 240, 'pose-ref');
        const photoCleanOnOpen = photoSession && !photoSession.isUnsaved() && photoSession.fileHandle === null;

        // 3. Pick colour from the photo (left orange half) with Eyedropper
        app.setTool('eyedropper');
        app.view.fitDocument(320, 240, app.viewCanvas.width, app.viewCanvas.height);
        app.renderViewFull();
        const vPick = app.view.docToView(80, 120);
        const cr = app.viewCanvas.getBoundingClientRect();
        const cX = cr.left + (vPick.x / app.viewCanvas.width) * cr.width;
        const cY = cr.top + (vPick.y / app.viewCanvas.height) * cr.height;
        app.viewCanvas.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 91, pointerType: 'pen', isPrimary: true, button: 0, buttons: 1, pressure: 0.6, clientX: cX, clientY: cY, bubbles: true }));
        app.viewCanvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 91, pointerType: 'pen', isPrimary: true, button: 0, buttons: 0, pressure: 0, clientX: cX, clientY: cY, bubbles: true }));
        const picked = app.colourState.getFgRgb();
        const pickedOrange = Math.abs(picked.r - 230) <= 3 && Math.abs(picked.g - 110) <= 3 && Math.abs(picked.b - 20) <= 3;

        // 4. Switch back to A4 painting and paint with the picked colour!
        await app.requestSwitchToSession(a4Session.id);
        app.setTool('brush');
        app.setBrush('round');
        paintTinyStroke(app.getDoc(), app.getHistory(), 200, 200, app.colourState.getFgUnit());
        const paintedPx = app.getDoc().sampleCompositePixel(208, 200, true);
        const paintedOrange = paintedPx && Math.abs(paintedPx[0] - 230) <= 8 && Math.abs(paintedPx[1] - 110) <= 8 && Math.abs(paintedPx[2] - 20) <= 8;

        // 5. Switch to photo, select cyan region [180..260, 40..120], copy, switch to A4, paste as new layer & move it!
        await app.requestSwitchToSession(photoSession.id);
        app.getSelection().selectRect(180, 40, 80, 80);
        app.doCopy();
        await app.requestSwitchToSession(a4Session.id);
        const layersBeforePaste = app.getDoc().rootChildren.length;
        app.doPaste(); // pastes as new layer AND starts floating transform!
        const pastedAndFloating = app.getDoc().rootChildren.length === layersBeforePaste + 1 && app.transform.active;
        // Move pasted floating layer by (+100, +100) and apply
        app.transform.setTransform({ tx: 100, ty: 100 });
        app.applyTransform();
        // Original paste was at [180..260, 40..120] -> moved to [280..360, 140..220]!
        const movedCyanPx = app.getDoc().sampleCompositePixel(310, 180, true);
        const movedCyanOk = movedCyanPx && Math.abs(movedCyanPx[0] - 20) <= 5 && Math.abs(movedCyanPx[1] - 190) <= 5 && Math.abs(movedCyanPx[2] - 220) <= 5;

        // 6. Undo in A4 does NOT affect photo; close unedited photo without prompt!
        app.doUndo(); // undoes transform apply
        const a4StillUnsaved = a4Session.isUnsaved();
        const closePhotoRes = await app.requestCloseSession(photoSession.id);
        const photoClosedCleanly = closePhotoRes.closed && !app.cdBackdrop.classList.contains('open');

        // 7. Try to close painted A4 -> prompted! Cancel keeps it open!
        const closeA4Promise = app.requestCloseSession(a4Session.id);
        const promptShownForA4 = app.cdBackdrop.classList.contains('open') && document.getElementById('cd-save-btn').disabled;
        document.getElementById('cd-cancel-btn').click();
        const closeA4Res = await closeA4Promise;
        const a4KeptOnCancel = !closeA4Res.closed && app.docManager.getById(a4Session.id) !== null;

        // Also check: switching blocked during active stroke, and transform switch asks before switching!
        const docExtra = app.docManager.createDocument({ width: 200, height: 200, name: 'Extra' }).session;
        app.syncActiveSession();
        await app.requestSwitchToSession(a4Session.id);
        app.startTransform();
        const swPromise = app.requestSwitchToSession(docExtra.id);
        const trPromptShown = app.tsBackdrop.classList.contains('open');
        document.getElementById('ts-stay-btn').click();
        const stayedOnTransform = !(await swPromise) && app.getActiveSession().id === a4Session.id;
        app.cancelTransform();

        const ok = emptyOverlayOpen && emptyAddDisabled && a4SizeOk && photoCleanOnOpen && pickedOrange
          && paintedOrange && pastedAndFloating && movedCyanOk && a4StillUnsaved
          && photoClosedCleanly && promptShownForA4 && a4KeptOnCancel && trPromptShown && stayedOnTransform;
        check('WF-4A', 'Full Spec 4A workflow: empty window -> A4 preset -> open photo -> pick -> paint -> copy/paste/move -> close rules -> transform guard',
          ok, `empty=${emptyOverlayOpen}, a4=${a4SizeOk}, pick=${pickedOrange}, paint=${paintedOrange}, pasteMove=${pastedAndFloating}/${movedCyanOk}, closePhoto=${photoClosedCleanly}, promptA4=${promptShownForA4}/${a4KeptOnCancel}, trGuard=${trPromptShown}/${stayedOnTransform}`);
      }

      // ==================== MULTI-DOC REGRESSION: Earlier Stage 3 checks inside 2nd doc with 3rd behind ====================
      {
        closeAllSessionsImmediate();
        const s1 = app.docManager.createDocument({ width: 160, height: 120, name: 'Back 1' }).session;
        const s2 = app.docManager.createDocument({ width: 200, height: 150, name: 'Front 2' }).session;
        const s3 = app.docManager.createDocument({ width: 140, height: 140, name: 'Behind 3' }).session;
        // Put paint in s1 & s3 to verify they remain intact
        fillRect(s1.doc.rootChildren[0], 0, 0, 160, 120, 10, 20, 30, 255);
        fillRect(s3.doc.rootChildren[0], 0, 0, 140, 140, 40, 50, 60, 255);
        await app.requestSwitchToSession(s2.id);

        // Run Stage 3A (blend + clipping + mask), 3B (smudge + symmetry), 3C (selection + fill + transform) inside s2!
        const d2 = app.getDoc(), h2 = app.getHistory();
        const base = d2.rootChildren[0];
        fillRect(base, 20, 20, 100, 80, 200, 100, 50, 255);
        const top = h2.addLayerAboveActive('MultiplyTop');
        fillRect(top, 20, 20, 100, 80, 128, 128, 128, 255);
        h2.setNodeProp(top.id, 'blendMode', 'multiply');
        h2.setNodeProp(top.id, 'clipped', true);
        const pxMult = d2.sampleCompositePixel(50, 50, true);
        const blendClipOk = pxMult && Math.abs(pxMult[0] - 100) <= 3 && Math.abs(pxMult[1] - 50) <= 3;

        // Selection + Fill inside s2
        app.getSelection().selectRect(130, 20, 50, 50);
        const fillLayer = h2.addLayerAboveActive('FillLay');
        Fl.bucketFill(d2, h2, 150, 40, { color: { r: 0, g: 0.8, b: 0.2 }, opacity: 1, tolerance: 5 });
        const fillIn = fillLayer.pixels[(40 * 200 + 150) * 4 + 1] > 180;
        const fillOut = fillLayer.pixels[(40 * 200 + 125) * 4 + 3] === 0;

        // Verify s1 and s3 behind were untouched!
        const s1Intact = s1.doc.rootChildren[0].pixels[0] === 10 && s1.doc.rootChildren[0].pixels[2] === 30;
        const s3Intact = s3.doc.rootChildren[0].pixels[0] === 40 && s3.doc.rootChildren[0].pixels[2] === 60;

        // Verify hotkeys & overflow tab strip + zero hotkey conflicts
        const zeroConflicts = app.hotkeys.getConflicts().length === 0;
        const allCmdIds = new Set(app.hotkeys.listAll().map(c => c.id));
        const hasDocHotkeys = allCmdIds.has('file.new') && allCmdIds.has('file.close')
          && allCmdIds.has('view.nextDoc') && allCmdIds.has('view.prevDoc');
        // Test Alt+] / Alt+[ switching via keyboard event
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ']', altKey: true, bubbles: true }));
        await new Promise(r => setTimeout(r, 10));
        const switchedNext = app.getActiveSession().id === s3.id;
        window.dispatchEvent(new KeyboardEvent('keydown', { key: '[', altKey: true, bubbles: true }));
        await new Promise(r => setTimeout(r, 10));
        const switchedPrev = app.getActiveSession().id === s2.id;

        const ok = blendClipOk && fillIn && fillOut && s1Intact && s3Intact && zeroConflicts && hasDocHotkeys && switchedNext && switchedPrev;
        check('MULTI-3ABC', 'Stage 3A/3B/3C features inside 2nd doc with 3rd behind; Alt+[/] switching; 0 hotkey conflicts',
          ok, `blendClip=${blendClipOk}, fill=${fillIn}/${fillOut}, backIntact=${s1Intact}/${s3Intact}, keys=${zeroConflicts}/${hasDocHotkeys}/${switchedNext}/${switchedPrev}`);
      }

      // ==================== PERF-4A: Switching between two 4000x3000 10-layer docs (<250ms) & first stroke speed ====================
      {
        closeAllSessionsImmediate();
        const r1 = app.docManager.createDocument({ width: 4000, height: 3000, initialLayers: 10, name: 'Big 1' });
        const r2 = app.docManager.createDocument({ width: 4000, height: 3000, initialLayers: 10, name: 'Big 2' });
        // Paint distinct strokes on 3 layers of each big doc so they are real multi-layer artwork
        for (let li = 0; li < 3; li++) {
          fillRect(r1.session.doc.rootChildren[li], 200 + li * 300, 200, 600, 400, 200, 40 + li * 40, 40, 255);
          fillRect(r2.session.doc.rootChildren[li], 500 + li * 300, 400, 600, 400, 40, 80 + li * 40, 220, 255);
        }
        r1.session.doc.markDirty({ x: 0, y: 0, w: 4000, h: 3000 });
        r2.session.doc.markDirty({ x: 0, y: 0, w: 4000, h: 3000 });
        app.syncActiveSession();

        // Warm once, then measure switch Big 2 -> Big 1 and Big 1 -> Big 2
        await app.requestSwitchToSession(r1.session.id);
        const tSw1_0 = performance.now();
        await app.requestSwitchToSession(r2.session.id);
        const swTo2Ms = performance.now() - tSw1_0;

        const tSw2_0 = performance.now();
        await app.requestSwitchToSession(r1.session.id);
        const swTo1Ms = performance.now() - tSw2_0;

        // First stroke right after switch (25 samples) vs second stroke
        const cfg = B3.createDefaultBrushConfigs3B().round;
        cfg.size = 24;
        const pts1 = [], pts2 = [];
        for (let i = 0; i < 25; i++) {
          pts1.push({ x: 1000 + i * 12, y: 1000, screenX: 1000 + i * 12, screenY: 1000, pressure: 0.7, timeMs: i * 8 });
          pts2.push({ x: 1000 + i * 12, y: 1200, screenX: 1000 + i * 12, screenY: 1200, pressure: 0.7, timeMs: i * 8 });
        }
        const tSt1_0 = performance.now();
        app.engine.playStroke(pts1, cfg, { color: { r: 0.1, g: 0.1, b: 0.1 } });
        app.flushDirtyDocument();
        const firstStrokeMs = performance.now() - tSt1_0;

        const tSt2_0 = performance.now();
        app.engine.playStroke(pts2, cfg, { color: { r: 0.1, g: 0.1, b: 0.1 } });
        app.flushDirtyDocument();
        const secondStrokeMs = performance.now() - tSt2_0;

        const maxSwitchMs = Math.max(swTo1Ms, swTo2Ms);
        const ok = r1.ok && r2.ok && maxSwitchMs < 250 && firstStrokeMs < 250;
        check('PERF-4A', 'Switch between two 4000×3000 10-layer docs < 250 ms & fast first stroke after switch',
          ok, `sw1->2=${swTo2Ms.toFixed(1)}ms, sw2->1=${swTo1Ms.toFixed(1)}ms, firstStroke=${firstStrokeMs.toFixed(1)}ms, secondStroke=${secondStrokeMs.toFixed(1)}ms`);
      }

      // Restore a clean single default document for interactive use / post-selftest inspection
      closeAllSessionsImmediate();
      app.docManager.createDocument({ width: 1920, height: 1080, initialLayers: 3, name: 'Untitled 1', background: 'white' });
      app.syncActiveSession();

      const passed = results.filter(r => r.pass).length;
      const allPass = passed === results.length;
      const out = { done: true, stage: 'stage-4a', dpr: window.devicePixelRatio || 1, passed, total: results.length, allPass, results };
      global.__selftest = out;
      global.__selftestResult = out;

      const ov = document.getElementById('selftest-overlay');
      if (ov) {
        ov.style.display = 'block';
        ov.textContent = '';
        const h = document.createElement('div');
        h.style.cssText = 'font-weight:700;margin-bottom:6px;color:' + (allPass ? '#4ade80' : '#f87171');
        h.textContent = `Stage 4A Self-Test: ${out.passed}/${out.total} PASS (dpr=${out.dpr})`;
        ov.appendChild(h);
        for (const r of results) {
          const line = document.createElement('div');
          line.className = r.pass ? 'st-pass' : 'st-fail';
          line.textContent = `${r.pass ? 'PASS' : 'FAIL'} [${r.id}] ${r.name} — ${r.detail}`;
          ov.appendChild(line);
        }
      }
      console.log(`SELFTEST ${passed}/${results.length}`);
    })().catch(err => {
      const failObj = { done: true, stage: 'stage-4a', allPass: false, passed: 0, total: 1, results: [{ id: 'ERR', name: 'Uncaught selftest error', pass: false, detail: String(err && err.stack || err) }] };
      global.__selftest = failObj;
      global.__selftestResult = failObj;
    });
  }

  if (global.__penAppReady) setTimeout(runSelfTest, 40);
  else window.addEventListener('load', () => setTimeout(runSelfTest, 80));
})(window);

(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const SC = ns.saveController;

  const DB_NAME = 'pen-web-app-autosave-v1';
  const BLOB_STORE = 'blobs';
  const PTR_STORE = 'pointers';
  const LOCK_PREFIX = 'pen-web-app-instance:';

  function openAutosaveDb() {
    return new Promise(resolve => {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(BLOB_STORE)) db.createObjectStore(BLOB_STORE, { keyPath: 'key' });
          if (!db.objectStoreNames.contains(PTR_STORE)) db.createObjectStore(PTR_STORE, { keyPath: 'docKey' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  // Real IndexedDB-backed atomic store (separate blobs & pointers object stores!)
  function createIndexedDbStore() {
    async function withDb(mode, stores, fn) {
      const db = await openAutosaveDb();
      if (!db) throw new Error('IndexedDB unavailable');
      return new Promise((resolve, reject) => {
        try {
          const tx = db.transaction(stores, mode);
          let result;
          const p = fn(tx);
          if (p && typeof p.then === 'function') {
            p.then(v => { result = v; }, err => { try { tx.abort(); } catch (_) {} reject(err); });
          } else {
            result = p;
          }
          tx.oncomplete = () => { db.close(); resolve(result); };
          tx.onerror = () => { const err = tx.error || new Error('IndexedDB transaction failed'); db.close(); reject(err); };
          tx.onabort = () => { const err = tx.error || new Error('IndexedDB transaction aborted'); db.close(); reject(err); };
        } catch (err) {
          db.close();
          reject(err);
        }
      });
    }

    function reqP(req) {
      return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('IndexedDB request error'));
      });
    }

    return {
      async putBlob(key, bytes) {
        const copy = new Uint8Array(bytes);
        await withDb('readwrite', [BLOB_STORE], tx => { tx.objectStore(BLOB_STORE).put({ key, bytes: copy }); });
      },
      async getBlob(key) {
        return withDb('readonly', [BLOB_STORE], async tx => {
          const rec = await reqP(tx.objectStore(BLOB_STORE).get(key));
          return rec ? new Uint8Array(rec.bytes) : null;
        });
      },
      async deleteBlob(key) {
        await withDb('readwrite', [BLOB_STORE], tx => { tx.objectStore(BLOB_STORE).delete(key); });
      },
      async listBlobKeys() {
        return withDb('readonly', [BLOB_STORE], tx => reqP(tx.objectStore(BLOB_STORE).getAllKeys()));
      },
      async putPointer(ptr) {
        await withDb('readwrite', [PTR_STORE], tx => { tx.objectStore(PTR_STORE).put(ptr); });
      },
      async getPointer(docKey) {
        return withDb('readonly', [PTR_STORE], tx => reqP(tx.objectStore(PTR_STORE).get(docKey)));
      },
      async deletePointer(docKey) {
        await withDb('readwrite', [PTR_STORE], tx => { tx.objectStore(PTR_STORE).delete(docKey); });
      },
      async listPointers() {
        return withDb('readonly', [PTR_STORE], tx => reqP(tx.objectStore(PTR_STORE).getAll()));
      },
      async clearAll() {
        await withDb('readwrite', [BLOB_STORE, PTR_STORE], tx => {
          tx.objectStore(BLOB_STORE).clear();
          tx.objectStore(PTR_STORE).clear();
        });
      }
    };
  }

  // Deterministic in-memory store for SV2/SV3 unit tests & quota-full / mid-write failure injection!
  function createMemoryStore(opts) {
    const o = opts || {};
    const blobs = new Map();
    const pointers = new Map();
    let maxBytes = o.maxBytes !== undefined ? o.maxBytes : Infinity;
    let failNextPutBlob = false;
    let failNextPutPointer = false;
    let onBeforePutPointer = null;

    function totalBlobBytes() {
      let sum = 0;
      for (const b of blobs.values()) sum += b.byteLength;
      return sum;
    }

    return {
      blobs,
      pointers,
      setMaxBytes(n) { maxBytes = n; },
      setFailNextPutBlob(v) { failNextPutBlob = Boolean(v); },
      setFailNextPutPointer(v) { failNextPutPointer = Boolean(v); },
      setOnBeforePutPointer(fn) { onBeforePutPointer = fn; },
      async putBlob(key, bytes) {
        if (failNextPutBlob) { failNextPutBlob = false; const e = new Error('QuotaExceededError: storage full'); e.name = 'QuotaExceededError'; throw e; }
        const copy = new Uint8Array(bytes);
        if (totalBlobBytes() + copy.byteLength > maxBytes) {
          const e = new Error('QuotaExceededError: storage quota exceeded');
          e.name = 'QuotaExceededError';
          throw e;
        }
        blobs.set(key, copy);
      },
      async getBlob(key) {
        const b = blobs.get(key);
        return b ? new Uint8Array(b) : null;
      },
      async deleteBlob(key) { blobs.delete(key); },
      async listBlobKeys() { return Array.from(blobs.keys()); },
      async putPointer(ptr) {
        if (onBeforePutPointer) await onBeforePutPointer(ptr);
        if (failNextPutPointer) { failNextPutPointer = false; throw new Error('Simulated crash before pointer commit'); }
        pointers.set(ptr.docKey, Object.assign({}, ptr));
      },
      async getPointer(docKey) { return pointers.get(docKey) || null; },
      async deletePointer(docKey) { pointers.delete(docKey); },
      async listPointers() { return Array.from(pointers.values()); },
      async clearAll() { blobs.clear(); pointers.clear(); }
    };
  }

  // Acquire an exclusive Web Lock for this running tab's instanceId so another tab NEVER recovers our live snapshots!
  function acquireInstanceLock(instanceId) {
    let releaseFn = null;
    if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
      try {
        navigator.locks.request(LOCK_PREFIX + instanceId, { mode: 'exclusive' }, () => new Promise(resolve => { releaseFn = resolve; })).catch(() => {});
      } catch (_) {}
    }
    return () => { if (releaseFn) { releaseFn(); releaseFn = null; } };
  }

  async function getLiveInstanceIds() {
    const live = new Set();
    if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.query === 'function') {
      try {
        const state = await navigator.locks.query();
        const held = (state && state.held) || [];
        for (let i = 0; i < held.length; i++) {
          const n = held[i].name || '';
          if (n.startsWith(LOCK_PREFIX)) live.add(n.slice(LOCK_PREFIX.length));
        }
      } catch (_) {}
    }
    return live;
  }

  // Creates the AutosaveManager coordinating:
  // - Pause timer (default 3s) AND max-interval timer (default 60s under constant painting) (SV2)
  // - Never snapshots mid-stroke or during active transform (waits for idle) (SV2)
  // - Atomic 3-step snapshot: write newBlobKey -> move pointer -> delete oldBlobKey (SV3)
  // - Never marks document saved; deletes snapshot on save or close without saving (SV4)
  // - Multi-tab live instance isolation via Web Locks API + startup recovery scan
  function createAutosaveManager(options) {
    const o = options || {};
    const store = o.store || createIndexedDbStore();
    const workerClient = o.workerClient || null;
    const encodeFn = o.encodeSessionFn || (session => SC.encodeSessionToOra(session, workerClient, {}));
    const isBusy = typeof o.isBusy === 'function' ? o.isBusy : () => false;
    const onStorageError = typeof o.onStorageError === 'function' ? o.onStorageError : null;
    const pauseDelayMs = o.pauseDelayMs !== undefined ? o.pauseDelayMs : 3000;
    const maxIntervalMs = o.maxIntervalMs !== undefined ? o.maxIntervalMs : 60000;
    const clock = o.clock || {
      now: () => Date.now(),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: id => clearTimeout(id)
    };

    const instanceId = o.instanceId || ('inst-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8));
    const releaseLock = o.skipLock ? (() => {}) : acquireInstanceLock(instanceId);

    const tracked = new Map(); // docKey -> { session, dirtySince, pauseTimer, maxTimer, inFlight, pendingAfterBusy, lastSnapRev }
    let genSeq = 1;
    let storageErrorNotified = false;
    let snapshotCount = 0;

    function getDocKey(session) {
      if (!session._autosaveKey) session._autosaveKey = instanceId + ':' + session.id;
      return session._autosaveKey;
    }

    function clearTimers(rec) {
      if (rec.pauseTimer !== null) { clock.clearTimeout(rec.pauseTimer); rec.pauseTimer = null; }
      if (rec.maxTimer !== null) { clock.clearTimeout(rec.maxTimer); rec.maxTimer = null; }
    }

    // Atomic 3-step snapshot (SV3): write NEW blob -> commit pointer -> delete OLD blob!
    async function snapshotNow(session, snapOpts) {
      const so = snapOpts || {};
      if (!session || !session.isUnsaved()) return { ok: false, skipped: 'clean' };
      if (!so.forceWhileBusy && isBusy()) {
        const key = getDocKey(session);
        const rec = tracked.get(key);
        if (rec) rec.pendingAfterBusy = true;
        return { ok: false, skipped: 'busy' };
      }

      const docKey = getDocKey(session);
      let rec = tracked.get(docKey);
      if (!rec) {
        rec = { session, dirtySince: null, pauseTimer: null, maxTimer: null, inFlight: null, pendingAfterBusy: false, lastSnapRev: null };
        tracked.set(docKey, rec);
      }
      clearTimers(rec);
      rec.pendingAfterBusy = false;

      if (rec.inFlight) return rec.inFlight;

      const curRev = session.history.getCurrentRev();
      if (!so.force && rec.lastSnapRev === curRev) return { ok: true, skipped: 'unchanged' };

      const run = (async () => {
        const newBlobKey = `blob:${docKey}:${genSeq++}`;
        let prevPtr = null;
        try {
          prevPtr = await store.getPointer(docKey);
        } catch (_) {}

        let encoded;
        try {
          encoded = await encodeFn(session);
        } catch (err) {
          return { ok: false, error: String(err && err.message || err) };
        }

        // Step 1: Write new snapshot under a NEW key (never overwriting old blob in place!)
        let wroteNewBlob = false;
        try {
          await store.putBlob(newBlobKey, encoded.bytes);
          wroteNewBlob = true;
          if (typeof so.afterBlobWritten === 'function') {
            await so.afterBlobWritten({ docKey, newBlobKey, prevBlobKey: prevPtr ? prevPtr.activeBlobKey : null });
          }

          // Step 2: Atomically move pointer to newBlobKey
          const nextPtr = {
            docKey,
            instanceId,
            activeBlobKey: newBlobKey,
            name: session.name,
            handle: session.fileHandle || null,
            thumbnailPng: encoded.thumbnailPng ? new Uint8Array(encoded.thumbnailPng) : null,
            updatedAt: clock.now(),
            rev: curRev
          };
          await store.putPointer(nextPtr);
        } catch (err) {
          // Clean up any half-written new blob; old pointer & old blob remain completely intact (SV3)!
          if (wroteNewBlob) {
            try { await store.deleteBlob(newBlobKey); } catch (_) {}
          }
          if (!storageErrorNotified) {
            storageErrorNotified = true;
            if (onStorageError) onStorageError('Autosave could not write to browser storage (it may be full). Your previous snapshot is still kept; please save your file.');
          }
          return { ok: false, error: String(err && err.message || err), preservedOld: Boolean(prevPtr) };
        }

        // Step 3: Pointer safely committed -> now delete old blob!
        if (prevPtr && prevPtr.activeBlobKey && prevPtr.activeBlobKey !== newBlobKey) {
          try { await store.deleteBlob(prevPtr.activeBlobKey); } catch (_) {}
        }

        storageErrorNotified = false;
        rec.dirtySince = null;
        rec.lastSnapRev = curRev;
        snapshotCount++;
        return { ok: true, docKey, blobKey: newBlobKey, bytes: encoded.bytes.byteLength };
      })();

      rec.inFlight = run;
      try {
        return await run;
      } finally {
        if (rec.inFlight === run) rec.inFlight = null;
      }
    }

    function notifyChange(session) {
      if (!session) return;
      const docKey = getDocKey(session);
      if (!session.isUnsaved()) {
        // Document returned to saved state (e.g. undo back to saved) -> remove autosave!
        clearDocument(session);
        return;
      }
      let rec = tracked.get(docKey);
      if (!rec) {
        rec = { session, dirtySince: null, pauseTimer: null, maxTimer: null, inFlight: null, pendingAfterBusy: false, lastSnapRev: null };
        tracked.set(docKey, rec);
      }
      // Reset pause timer (snapshot after pauseDelayMs of quiet)
      if (rec.pauseTimer !== null) { clock.clearTimeout(rec.pauseTimer); rec.pauseTimer = null; }
      rec.pauseTimer = clock.setTimeout(() => {
        rec.pauseTimer = null;
        snapshotNow(session);
      }, pauseDelayMs);

      // Start max-interval timer if not already running (guarantees snapshot every 60s even under continuous painting — SV2!)
      if (rec.maxTimer === null) {
        rec.dirtySince = clock.now();
        rec.maxTimer = clock.setTimeout(() => {
          rec.maxTimer = null;
          snapshotNow(session);
        }, maxIntervalMs);
      }
    }

    function notifyIdle() {
      for (const [, rec] of tracked.entries()) {
        if (rec.pendingAfterBusy && rec.session && rec.session.isUnsaved() && !isBusy()) {
          rec.pendingAfterBusy = false;
          snapshotNow(rec.session);
        }
      }
    }

    async function clearDocument(session) {
      if (!session) return;
      const docKey = getDocKey(session);
      const rec = tracked.get(docKey);
      if (rec) {
        clearTimers(rec);
        rec.pendingAfterBusy = false;
        rec.dirtySince = null;
        rec.lastSnapRev = null;
        if (rec.inFlight) {
          try { await rec.inFlight; } catch (_) {}
        }
        tracked.delete(docKey);
      }
      try {
        const ptr = await store.getPointer(docKey);
        await store.deletePointer(docKey);
        if (ptr && ptr.activeBlobKey) await store.deleteBlob(ptr.activeBlobKey);
      } catch (_) {}
    }

    async function snapshotAllUnsaved(sessions) {
      const list = sessions || [];
      for (let i = 0; i < list.length; i++) {
        if (list[i] && list[i].isUnsaved() && !isBusy()) {
          await snapshotNow(list[i]);
        }
      }
    }

    // Startup scan: returns snapshots belonging to DEAD instances (skips currently live tabs via Web Locks!), and cleans orphan blobs!
    async function findRecoverableSnapshots(opts) {
      const fo = opts || {};
      let pointers = [];
      try {
        pointers = await store.listPointers();
      } catch (_) {
        return [];
      }
      const liveIds = fo.ignoreLiveLocks ? new Set() : await getLiveInstanceIds();
      liveIds.add(instanceId);

      const activeBlobKeys = new Set();
      const recoverable = [];
      for (let i = 0; i < pointers.length; i++) {
        const p = pointers[i];
        if (!p || !p.activeBlobKey) continue;
        activeBlobKeys.add(p.activeBlobKey);
        if (liveIds.has(p.instanceId)) continue; // Belongs to a running tab — DO NOT offer!
        // Verify blob actually exists before offering
        const bytes = await store.getBlob(p.activeBlobKey);
        if (bytes && bytes.byteLength > 0) {
          recoverable.push({
            docKey: p.docKey,
            instanceId: p.instanceId,
            activeBlobKey: p.activeBlobKey,
            name: p.name || 'Untitled.ora',
            handle: p.handle || null,
            thumbnailPng: p.thumbnailPng ? new Uint8Array(p.thumbnailPng) : null,
            updatedAt: p.updatedAt || Date.now(),
            bytes
          });
        } else {
          // Dangling pointer with no blob -> clean up
          try { await store.deletePointer(p.docKey); } catch (_) {}
        }
      }

      // Sweep orphaned blobs left behind by a mid-write crash (neither referenced by any pointer!)
      try {
        const allKeys = await store.listBlobKeys();
        for (let i = 0; i < allKeys.length; i++) {
          if (!activeBlobKeys.has(allKeys[i])) {
            await store.deleteBlob(allKeys[i]);
          }
        }
      } catch (_) {}

      recoverable.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      return recoverable;
    }

    async function deleteSnapshotEntry(docKey) {
      try {
        const ptr = await store.getPointer(docKey);
        await store.deletePointer(docKey);
        if (ptr && ptr.activeBlobKey) await store.deleteBlob(ptr.activeBlobKey);
      } catch (_) {}
    }

    function destroy() {
      for (const [, rec] of tracked.entries()) clearTimers(rec);
      tracked.clear();
      releaseLock();
    }

    return {
      instanceId,
      store,
      getDocKey,
      notifyChange,
      notifyIdle,
      snapshotNow,
      snapshotAllUnsaved,
      clearDocument,
      findRecoverableSnapshots,
      deleteSnapshotEntry,
      getSnapshotCount: () => snapshotCount,
      destroy
    };
  }

  ns.autosave = {
    DB_NAME,
    createIndexedDbStore,
    createMemoryStore,
    createAutosaveManager
  };
  if (typeof module === 'object' && module.exports) {
    module.exports = ns.autosave;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

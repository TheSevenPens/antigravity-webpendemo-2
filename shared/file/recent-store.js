(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});

  const DB_NAME = 'pen-web-app-recent-v1';
  const STORE_NAME = 'recents';
  const MAX_RECENTS = 10;

  function openDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  function createRecentStore() {
    let memoryItems = [];

    async function list() {
      const db = await openDb();
      if (!db) return memoryItems.slice();
      return new Promise(resolve => {
        try {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const req = tx.objectStore(STORE_NAME).getAll();
          req.onsuccess = () => {
            const items = (req.result || []).sort((a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0));
            db.close();
            resolve(items.slice(0, MAX_RECENTS));
          };
          req.onerror = () => { db.close(); resolve(memoryItems.slice()); };
        } catch (_) {
          db.close();
          resolve(memoryItems.slice());
        }
      });
    }

    async function add(entry) {
      if (!entry || !entry.handle) return;
      const existing = await list();
      let matchId = null;
      for (let i = 0; i < existing.length; i++) {
        const ex = existing[i];
        if (ex.handle && typeof ex.handle.isSameEntry === 'function') {
          try {
            if (await ex.handle.isSameEntry(entry.handle)) { matchId = ex.id; break; }
          } catch (_) {}
        }
      }

      const id = matchId || ('rec-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7));
      const record = {
        id,
        name: entry.name || (entry.handle && entry.handle.name) || 'Untitled.ora',
        handle: entry.handle,
        thumbnailPng: entry.thumbnailPng ? new Uint8Array(entry.thumbnailPng) : null,
        lastOpenedAt: Date.now()
      };

      const updated = [record].concat(existing.filter(x => x.id !== id)).slice(0, MAX_RECENTS);
      const removedIds = existing.filter(x => !updated.some(u => u.id === x.id)).map(x => x.id);
      memoryItems = updated;

      const db = await openDb();
      if (!db) return;
      return new Promise(resolve => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          store.put(record);
          for (let i = 0; i < removedIds.length; i++) store.delete(removedIds[i]);
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => { db.close(); resolve(); };
        } catch (_) {
          db.close();
          resolve();
        }
      });
    }

    async function remove(id) {
      memoryItems = memoryItems.filter(x => x.id !== id);
      const db = await openDb();
      if (!db) return;
      return new Promise(resolve => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).delete(id);
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => { db.close(); resolve(); };
        } catch (_) {
          db.close();
          resolve();
        }
      });
    }

    async function clear() {
      memoryItems = [];
      const db = await openDb();
      if (!db) return;
      return new Promise(resolve => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).clear();
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => { db.close(); resolve(); };
        } catch (_) {
          db.close();
          resolve();
        }
      });
    }

    return { list, add, remove, clear, MAX_RECENTS };
  }

  ns.recentStore = { createRecentStore, MAX_RECENTS };
  if (typeof module === 'object' && module.exports) {
    module.exports = ns.recentStore;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

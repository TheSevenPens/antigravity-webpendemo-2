(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const Png = ns.png;

  // Creates an off-thread PNG worker client when supported (http/https), with seamless async main-thread fallback on file://!
  function createClient(workerUrl) {
    let worker = null;
    let usingWorker = false;
    let nextId = 1;
    const pending = new Map();

    // Avoid triggering SecurityError on file:// origins (E1 compatibility)
    const isFileOrigin = typeof window !== 'undefined' && window.location && window.location.protocol === 'file:';
    if (!isFileOrigin && typeof Worker === 'function') {
      try {
        worker = new Worker(workerUrl || '../shared/file/ora-worker.js');
        usingWorker = true;
        worker.onmessage = function (ev) {
          const msg = ev.data || {};
          const p = pending.get(msg.id);
          if (!p) return;
          pending.delete(msg.id);
          if (msg.ok) p.resolve(msg.result);
          else p.reject(new Error(msg.error || 'Worker encoding failed'));
        };
        worker.onerror = function (err) {
          usingWorker = false;
          worker = null;
          for (const [, p] of pending.entries()) {
            p.reject(new Error('Worker failed: ' + (err && err.message ? err.message : 'unknown error')));
          }
          pending.clear();
        };
      } catch (_) {
        worker = null;
        usingWorker = false;
      }
    }

    function sendToWorker(payload, transfers) {
      return new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        payload.id = id;
        try {
          worker.postMessage(payload, transfers || []);
        } catch (err) {
          pending.delete(id);
          reject(err);
        }
      });
    }

    const client = {
      get usingWorker() { return usingWorker; },
      artificialDelayMs: 0,

      // Copy premultiplied layer pixels at snapshot moment and transfer copy to worker (safe while artist keeps painting!)
      async encodeCroppedPremulLayer(premulPixels, width, height, delayMs, fixedBounds) {
        const dMs = delayMs !== undefined ? delayMs : client.artificialDelayMs;
        // Snapshot copy right now so live strokes on main thread cannot mutate bytes mid-encode!
        const copy = new Uint8ClampedArray(premulPixels);
        if (usingWorker && worker) {
          const res = await sendToWorker({ op: 'encodeCroppedPremul', buffer: copy.buffer, width, height, fixedBounds, artificialDelayMs: dMs }, [copy.buffer]);
          return { png: new Uint8Array(res.pngBuffer), x: res.x, y: res.y, w: res.w, h: res.h, empty: res.empty };
        }
        if (dMs > 0) await new Promise(r => setTimeout(r, dMs));
        return Png.encodeCroppedPremulLayer(copy, width, height, fixedBounds);
      },

      async encodePng(rawPixels, width, height, colorType, delayMs) {
        const dMs = delayMs !== undefined ? delayMs : client.artificialDelayMs;
        const copy = new Uint8Array(rawPixels);
        if (usingWorker && worker) {
          const res = await sendToWorker({ op: 'encodePng', buffer: copy.buffer, width, height, colorType, artificialDelayMs: dMs }, [copy.buffer]);
          return new Uint8Array(res.pngBuffer);
        }
        if (dMs > 0) await new Promise(r => setTimeout(r, dMs));
        return Png.encodePng(width, height, copy, colorType);
      },

      terminate() {
        if (worker) { worker.terminate(); worker = null; usingWorker = false; }
      }
    };

    return client;
  }

  ns.fileWorker = { createClient };
  if (typeof module === 'object' && module.exports) {
    module.exports = ns.fileWorker;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const SCRATCH_SIZE = 512;

  function createDisplay(canvas, options) {
    const opts = options || {};
    const onResize = typeof opts.onResize === 'function' ? opts.onResize : null;
    const contextOpts = {
      alpha: opts.alpha === true,
      desynchronized: opts.desynchronized !== false
    };
    // Explicitly NEVER set willReadFrequently on a displayed canvas (Layer 3, M25, PF3).
    const ctx = canvas.getContext('2d', contextOpts);
    const scratch = ctx.createImageData(SCRATCH_SIZE, SCRATCH_SIZE);

    let ready = false;
    let usingDevicePixelBox = false;
    let resizeResolve = null;
    const readyPromise = new Promise(function (resolve) { resizeResolve = resolve; });

    function applySize(w, h) {
      const iw = Math.max(1, w | 0);
      const ih = Math.max(1, h | 0);
      const changed = canvas.width !== iw || canvas.height !== ih;
      if (changed) {
        canvas.width = iw;
        canvas.height = ih;
      }
      if (!ready) {
        ready = true;
        if (resizeResolve) resizeResolve({ width: iw, height: ih });
      }
      if (onResize) onResize(iw, ih, changed);
    }

    const observer = new ResizeObserver(function (entries) {
      const entry = entries[0];
      if (!entry) return;
      const box = !opts.forceFallbackSizing && entry.devicePixelContentBoxSize && entry.devicePixelContentBoxSize[0];
      let w, h;
      if (box) {
        usingDevicePixelBox = true;
        w = box.inlineSize;
        h = box.blockSize;
      } else {
        usingDevicePixelBox = false;
        w = Math.round(entry.contentRect.width * window.devicePixelRatio);
        h = Math.round(entry.contentRect.height * window.devicePixelRatio);
      }
      applySize(w, h);
    });

    try {
      if (opts.forceFallbackSizing) throw new Error('forced-fallback');
      observer.observe(canvas, { box: 'device-pixel-content-box' });
    } catch (_) {
      observer.observe(canvas);
    }

    // Fresh getBoundingClientRect() + actual backing-store ratio; never rounded (Layer 3, D3, M2, M3)
    function clientToDoc(clientX, clientY) {
      const r = canvas.getBoundingClientRect();
      const localX = clientX - r.left;
      const localY = clientY - r.top;
      return {
        x: localX * (canvas.width / r.width),
        y: localY * (canvas.height / r.height),
        localX: localX,
        localY: localY
      };
    }

    function docToClient(x, y) {
      const r = canvas.getBoundingClientRect();
      return {
        x: r.left + x * (r.width / canvas.width),
        y: r.top + y * (r.height / canvas.height)
      };
    }

    // Present dirty region from a LayerStack in chunks of at most SCRATCH_SIZE x SCRATCH_SIZE
    function presentRect(layerStack, rect) {
      if (!rect) return 0;
      const x0 = Math.max(0, Math.floor(rect.x));
      const y0 = Math.max(0, Math.floor(rect.y));
      const x1 = Math.min(canvas.width, Math.min(layerStack.width, Math.ceil(rect.x + rect.w)));
      const y1 = Math.min(canvas.height, Math.min(layerStack.height, Math.ceil(rect.y + rect.h)));
      if (x1 <= x0 || y1 <= y0) return 0;

      let pixels = 0;
      for (let ty = y0; ty < y1; ty += SCRATCH_SIZE) {
        const bh = Math.min(SCRATCH_SIZE, y1 - ty);
        for (let tx = x0; tx < x1; tx += SCRATCH_SIZE) {
          const bw = Math.min(SCRATCH_SIZE, x1 - tx);
          layerStack.composeToImageData(scratch, tx, ty, bw, bh);
          ctx.putImageData(scratch, tx, ty, 0, 0, bw, bh);
          pixels += bw * bh;
        }
      }
      return pixels;
    }

    function presentDirty(layerStack) {
      const dirty = layerStack.consumeDirty();
      if (!dirty) return 0;
      return presentRect(layerStack, dirty);
    }

    function presentFull(layerStack) {
      layerStack.consumeDirty();
      return presentRect(layerStack, { x: 0, y: 0, w: canvas.width, h: canvas.height });
    }

    function destroy() {
      observer.disconnect();
    }

    return {
      canvas,
      ctx,
      scratch,
      readyPromise,
      isReady: function () { return ready; },
      isUsingDevicePixelBox: function () { return usingDevicePixelBox; },
      getContextAttributes: function () { return ctx.getContextAttributes ? ctx.getContextAttributes() : {}; },
      clientToDoc,
      docToClient,
      presentRect,
      presentDirty,
      presentFull,
      destroy
    };
  }

  const api = { createDisplay, SCRATCH_SIZE };
  ns.display = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

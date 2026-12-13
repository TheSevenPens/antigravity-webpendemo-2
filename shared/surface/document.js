(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const TILE_SIZE = 64;
  const CHUNK_SIZE = 256;

  function clamp01(v) {
    return v <= 0 ? 0 : v >= 1 ? 1 : v;
  }

  function unionRect(a, b) {
    if (!a || a.w <= 0 || a.h <= 0) return b ? { x: b.x, y: b.y, w: b.w, h: b.h } : null;
    if (!b || b.w <= 0 || b.h <= 0) return { x: a.x, y: a.y, w: a.w, h: a.h };
    const x0 = Math.min(a.x, b.x);
    const y0 = Math.min(a.y, b.y);
    const x1 = Math.max(a.x + a.w, b.x + b.w);
    const y1 = Math.max(a.y + a.h, b.y + b.h);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  function clampRect(rect, width, height) {
    if (!rect) return null;
    const x0 = Math.max(0, Math.floor(rect.x));
    const y0 = Math.max(0, Math.floor(rect.y));
    const x1 = Math.min(width, Math.ceil(rect.x + rect.w));
    const y1 = Math.min(height, Math.ceil(rect.y + rect.h));
    if (x1 <= x0 || y1 <= y0) return null;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  let nextLayerId = 1;

  function PaintLayer(width, height, name) {
    this.id = nextLayerId++;
    this.name = name || ('Layer ' + this.id);
    this.width = width | 0;
    this.height = height | 0;
    // 8-bit premultiplied RGBA (4 bytes/pixel: 48 MB at 4000x3000 — Part 2, 2-layers-and-undo.md)
    this.pixels = new Uint8ClampedArray(this.width * this.height * 4);
    this.opacity = 1.0;
    this.visible = true;
    this.locked = false;
    this.alphaLock = false;
  }

  function PainterDocument(width, height, options) {
    const opts = options || {};
    this.width = Math.max(1, width | 0);
    this.height = Math.max(1, height | 0);
    this.paperColor = opts.paperColor || { r: 255, g: 255, b: 255 };
    this.paperVisible = opts.paperVisible !== false;

    // Layers ordered bottom-to-top in array (index 0 = bottom, length-1 = top)
    this.layers = [];
    const initialCount = opts.initialLayers !== undefined ? opts.initialLayers : 3;
    for (let i = 1; i <= initialCount; i++) {
      this.layers.push(new PaintLayer(this.width, this.height, 'Layer ' + i));
    }
    this.activeLayerId = this.layers.length >= 2 ? this.layers[1].id : (this.layers[0] ? this.layers[0].id : null);

    // Single-float coverage mask for stroke in progress (48 MB at 4000x3000 vs 192 MB float RGBA)
    this.strokeMask = new Float32Array(this.width * this.height);
    this.strokeActive = false;
    this.strokeColor = { r: 0, g: 0, b: 0 };
    this.strokeOpacity = 1.0;
    this.strokeErase = false;
    this.strokeBlend = 'max'; // 'max' (stroke opacity) | 'flow' (airbrush build-up)

    this.tilesX = Math.ceil(this.width / TILE_SIZE);
    this.tilesY = Math.ceil(this.height / TILE_SIZE);
    this.tileFlags = new Uint8Array(this.tilesX * this.tilesY);
    this.touchedTiles = [];
    this.dirtyRect = { x: 0, y: 0, w: this.width, h: this.height };
  }

  PainterDocument.prototype.getLayerById = function (id) {
    for (let i = 0; i < this.layers.length; i++) {
      if (this.layers[i].id === id) return this.layers[i];
    }
    return null;
  };

  PainterDocument.prototype.getActiveLayer = function () {
    return this.getLayerById(this.activeLayerId) || this.layers[0] || null;
  };

  PainterDocument.prototype.markDirty = function (rect) {
    const r = clampRect(rect, this.width, this.height);
    if (!r) return;
    this.dirtyRect = unionRect(this.dirtyRect, r);
  };

  PainterDocument.prototype.consumeDirty = function () {
    const r = this.dirtyRect;
    this.dirtyRect = null;
    return r;
  };

  PainterDocument.prototype.markStrokeTiles = function (rect) {
    const r = clampRect(rect, this.width, this.height);
    if (!r) return;
    const tx0 = Math.floor(r.x / TILE_SIZE);
    const ty0 = Math.floor(r.y / TILE_SIZE);
    const tx1 = Math.floor((r.x + r.w - 1) / TILE_SIZE);
    const ty1 = Math.floor((r.y + r.h - 1) / TILE_SIZE);
    const txCount = this.tilesX;
    const flags = this.tileFlags;
    const list = this.touchedTiles;
    for (let ty = ty0; ty <= ty1; ty++) {
      const row = ty * txCount;
      for (let tx = tx0; tx <= tx1; tx++) {
        const idx = row + tx;
        if (!flags[idx]) {
          flags[idx] = 1;
          list.push(idx);
        }
      }
    }
    this.markDirty(r);
  };

  PainterDocument.prototype.beginStroke = function (opts) {
    const o = opts || {};
    this.strokeActive = true;
    this.strokeColor = o.color ? { r: o.color.r, g: o.color.g, b: o.color.b } : { r: 0, g: 0, b: 0 };
    this.strokeOpacity = o.opacity !== undefined ? clamp01(o.opacity) : 1.0;
    this.strokeErase = Boolean(o.erase);
    this.strokeBlend = o.blend === 'flow' ? 'flow' : 'max';
  };

  // Stamp round dab into float coverage mask (supports hardness 0..1 and optional flow)
  PainterDocument.prototype.stampMaskRound = function (cx, cy, radius, dabAlpha, hardness) {
    if (radius <= 0 || dabAlpha <= 0) return null;
    const hard = hardness === undefined ? 1 : clamp01(hardness);
    const outer = radius + 0.5;
    const minX = Math.max(0, Math.floor(cx - outer - 1));
    const minY = Math.max(0, Math.floor(cy - outer - 1));
    const maxX = Math.min(this.width, Math.ceil(cx + outer + 1));
    const maxY = Math.min(this.height, Math.ceil(cy + outer + 1));
    if (maxX <= minX || maxY <= minY) return null;

    const mask = this.strokeMask;
    const w = this.width;
    const outerSq = outer * outer;
    const isFlow = this.strokeBlend === 'flow';

    if (hard >= 0.999) {
      const inner = radius - 0.5;
      const innerSq = inner > 0 ? inner * inner : -1;
      for (let py = minY; py < maxY; py++) {
        const dy = (py + 0.5) - cy;
        const dySq = dy * dy;
        const rowBase = py * w;
        for (let px = minX; px < maxX; px++) {
          const dx = (px + 0.5) - cx;
          const distSq = dx * dx + dySq;
          if (distSq >= outerSq) continue;
          const cov = distSq <= innerSq ? 1 : clamp01(outer - Math.sqrt(distSq));
          const c = cov * dabAlpha;
          if (c <= 0) continue;
          const idx = rowBase + px;
          if (isFlow) mask[idx] = mask[idx] + c * (1 - mask[idx]);
          else if (c > mask[idx]) mask[idx] = c;
        }
      }
    } else {
      const coreR = Math.max(0, (radius - 0.5) * hard);
      const coreSq = coreR * coreR;
      const invSpan = 1 / Math.max(1e-6, outer - coreR);
      for (let py = minY; py < maxY; py++) {
        const dy = (py + 0.5) - cy;
        const dySq = dy * dy;
        const rowBase = py * w;
        for (let px = minX; px < maxX; px++) {
          const dx = (px + 0.5) - cx;
          const distSq = dx * dx + dySq;
          if (distSq >= outerSq) continue;
          let cov;
          if (distSq <= coreSq) cov = 1;
          else {
            const tc = clamp01((outer - Math.sqrt(distSq)) * invSpan);
            cov = tc * tc * (3 - 2 * tc);
          }
          const c = cov * dabAlpha;
          if (c <= 0) continue;
          const idx = rowBase + px;
          if (isFlow) mask[idx] = mask[idx] + c * (1 - mask[idx]);
          else if (c > mask[idx]) mask[idx] = c;
        }
      }
    }
    const rect = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    this.markStrokeTiles(rect);
    return rect;
  };

  // Precomputed seamless 256x256 document-fixed paper grain LUT in [0, 1] (zero trig in hot pixel loops!)
  const GRAIN_SIZE = 256;
  const GRAIN_MASK = GRAIN_SIZE - 1;
  const GRAIN_LUT = (function buildGrainLut() {
    const lut = new Float32Array(GRAIN_SIZE * GRAIN_SIZE);
    const tau = Math.PI * 2 / GRAIN_SIZE;
    for (let py = 0; py < GRAIN_SIZE; py++) {
      const row = py * GRAIN_SIZE;
      for (let px = 0; px < GRAIN_SIZE; px++) {
        let h = Math.imul(px, 374761393) ^ Math.imul(py, 668265263);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        const fine = ((h ^ (h >>> 16)) >>> 0) / 4294967295;
        // Seamless 256-periodic multi-frequency waves matching paper tooth frequency
        const coarse = 0.5 + 0.25 * Math.sin((px * 18 + py * 9) * tau) + 0.25 * Math.cos((py * 21 - px * 8) * tau);
        lut[row + px] = 0.65 * fine + 0.35 * coarse;
      }
    }
    return lut;
  })();

  // Document-fixed deterministic paper grain in [1-grain, 1] (Part 2, 4-brushes-and-tools.md)
  function sampleDocGrain(px, py, grainStrength) {
    if (grainStrength <= 0) return 1;
    const paper = GRAIN_LUT[((py & GRAIN_MASK) << 8) | (px & GRAIN_MASK)];
    return (1 - grainStrength) + grainStrength * paper;
  }

  PainterDocument.prototype.stampMaskEllipse = function (cx, cy, rx, ry, angleRad, dabAlpha, grainStrength) {
    if (rx <= 0 || ry <= 0 || dabAlpha <= 0) return null;
    const cosA = Math.cos(angleRad || 0);
    const sinA = Math.sin(angleRad || 0);
    const outerRx = rx + 1;
    const outerRy = ry + 1;
    const halfW = Math.hypot((rx + 0.5) * cosA, (ry + 0.5) * sinA) + 1;
    const halfH = Math.hypot((rx + 0.5) * sinA, (ry + 0.5) * cosA) + 1;
    const minX = Math.max(0, Math.floor(cx - halfW));
    const minY = Math.max(0, Math.floor(cy - halfH));
    const maxX = Math.min(this.width, Math.ceil(cx + halfW));
    const maxY = Math.min(this.height, Math.ceil(cy + halfH));
    if (maxX <= minX || maxY <= minY) return null;

    const invRx2 = 1 / (rx * rx);
    const invRy2 = 1 / (ry * ry);
    const invOuterRx2 = 1 / (outerRx * outerRx);
    const invOuterRy2 = 1 / (outerRy * outerRy);
    // Strict interior ellipse: pixels inside this have cov === 1 without needing sqrt/gradient!
    const hasInner = rx > 1.5 && ry > 1.5;
    const invInnerRx2 = hasInner ? 1 / ((rx - 1) * (rx - 1)) : 0;
    const invInnerRy2 = hasInner ? 1 / ((ry - 1) * (ry - 1)) : 0;

    // Quadratic coefficients of outer ellipse A*dx^2 + B*dx*dy + C*dy^2 <= 1.02 for exact per-row X span
    const cos2 = cosA * cosA;
    const sin2 = sinA * sinA;
    const qA = cos2 * invOuterRx2 + sin2 * invOuterRy2;
    const qB = 2 * cosA * sinA * (invOuterRx2 - invOuterRy2);
    const qC = sin2 * invOuterRx2 + cos2 * invOuterRy2;
    const inv2A = 0.5 / qA;

    const mask = this.strokeMask;
    const w = this.width;
    const isFlow = this.strokeBlend === 'flow';
    const gStr = grainStrength > 0 ? grainStrength : 0;
    const gBase = 1 - gStr;
    const lut = GRAIN_LUT;

    for (let py = minY; py < maxY; py++) {
      const dy = (py + 0.5) - cy;
      // Solve qA*dx^2 + (qB*dy)*dx + (qC*dy^2 - 1.02) <= 0 to skip empty bounding-box corners
      const bTerm = qB * dy;
      const disc = bTerm * bTerm - 4 * qA * (qC * dy * dy - 1.02);
      if (disc < 0) continue;
      const sqrtDisc = Math.sqrt(disc);
      const dxLo = (-bTerm - sqrtDisc) * inv2A;
      const dxHi = (-bTerm + sqrtDisc) * inv2A;
      let rowMinX = Math.floor(cx + dxLo - 0.5);
      let rowMaxX = Math.ceil(cx + dxHi + 0.5);
      if (rowMinX < minX) rowMinX = minX;
      if (rowMaxX > maxX) rowMaxX = maxX;
      if (rowMaxX <= rowMinX) continue;

      const dySin = dy * sinA;
      const dyCos = dy * cosA;
      const rowBase = py * w;
      const lutRow = (py & GRAIN_MASK) << 8;
      let dx = (rowMinX + 0.5) - cx;
      let u = dx * cosA + dySin;
      let v = -dx * sinA + dyCos;

      for (let px = rowMinX; px < rowMaxX; px++, u += cosA, v -= sinA) {
        const u2 = u * u;
        const v2 = v * v;
        let cov;
        if (hasInner && u2 * invInnerRx2 + v2 * invInnerRy2 <= 1) {
          cov = 1;
        } else {
          if (u2 * invOuterRx2 + v2 * invOuterRy2 > 1.02) continue;
          const f = u2 * invRx2 + v2 * invRy2 - 1;
          const gx = 2 * u * invRx2;
          const gy = 2 * v * invRy2;
          const g = Math.sqrt(gx * gx + gy * gy);
          cov = g === 0 ? 1 : clamp01(0.5 - f / g);
          if (cov <= 0) continue;
        }
        const c = (gStr > 0 ? cov * (gBase + gStr * lut[lutRow | (px & GRAIN_MASK)]) : cov) * dabAlpha;
        const idx = rowBase + px;
        if (isFlow) mask[idx] = mask[idx] + c * (1 - mask[idx]);
        else if (c > mask[idx]) mask[idx] = c;
      }
    }
    const rect = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    this.markStrokeTiles(rect);
    return rect;
  };

  PainterDocument.prototype.clearStrokeMask = function (markDirty) {
    const list = this.touchedTiles;
    const txCount = this.tilesX;
    const flags = this.tileFlags;
    const mask = this.strokeMask;
    const w = this.width;
    const h = this.height;
    for (let i = 0; i < list.length; i++) {
      const idx = list[i];
      flags[idx] = 0;
      const tx = idx % txCount;
      const ty = (idx / txCount) | 0;
      const rx = tx * TILE_SIZE;
      const ry = ty * TILE_SIZE;
      const rw = Math.min(TILE_SIZE, w - rx);
      const rh = Math.min(TILE_SIZE, h - ry);
      for (let y = ry; y < ry + rh; y++) {
        const off = y * w + rx;
        mask.fill(0, off, off + rw);
      }
      if (markDirty) this.markDirty({ x: rx, y: ry, w: rw, h: rh });
    }
    list.length = 0;
  };

  PainterDocument.prototype.commitStroke = function () {
    const layer = this.getActiveLayer();
    const list = this.touchedTiles;
    const count = list.length;
    if (!layer || count === 0) {
      this.strokeActive = false;
      return { tilesCommitted: 0 };
    }

    const txCount = this.tilesX;
    const flags = this.tileFlags;
    const mask = this.strokeMask;
    const px = layer.pixels;
    const w = this.width;
    const h = this.height;
    const op = this.strokeOpacity;
    const isErase = this.strokeErase;
    const alphaLock = layer.alphaLock;
    const sr255 = this.strokeColor.r * 255;
    const sg255 = this.strokeColor.g * 255;
    const sb255 = this.strokeColor.b * 255;

    for (let i = 0; i < count; i++) {
      const idx = list[i];
      flags[idx] = 0;
      const tx = idx % txCount;
      const ty = (idx / txCount) | 0;
      const rx = tx * TILE_SIZE;
      const ry = ty * TILE_SIZE;
      const rw = Math.min(TILE_SIZE, w - rx);
      const rh = Math.min(TILE_SIZE, h - ry);

      for (let y = ry; y < ry + rh; y++) {
        let mOff = y * w + rx;
        let pOff = mOff * 4;
        const mEnd = mOff + rw;
        for (; mOff < mEnd; mOff++, pOff += 4) {
          const cov = mask[mOff];
          if (cov === 0) continue;
          mask[mOff] = 0;
          const sa = cov * op;
          if (sa <= 0) continue;

          if (isErase) {
            if (alphaLock) continue; // Erasing does nothing on alpha-locked layer
            const inv = 1 - sa;
            px[pOff] = Math.round(px[pOff] * inv);
            px[pOff + 1] = Math.round(px[pOff + 1] * inv);
            px[pOff + 2] = Math.round(px[pOff + 2] * inv);
            px[pOff + 3] = Math.round(px[pOff + 3] * inv);
          } else if (alphaLock) {
            const da = px[pOff + 3];
            if (da === 0) continue;
            const inv = 1 - sa;
            const daFrac = da / 255;
            px[pOff] = Math.round(sr255 * sa * daFrac + px[pOff] * inv);
            px[pOff + 1] = Math.round(sg255 * sa * daFrac + px[pOff + 1] * inv);
            px[pOff + 2] = Math.round(sb255 * sa * daFrac + px[pOff + 2] * inv);
            // Alpha stays strictly da
          } else {
            const inv = 1 - sa;
            px[pOff] = Math.round(sr255 * sa + px[pOff] * inv);
            px[pOff + 1] = Math.round(sg255 * sa + px[pOff + 1] * inv);
            px[pOff + 2] = Math.round(sb255 * sa + px[pOff + 2] * inv);
            px[pOff + 3] = Math.round(255 * sa + px[pOff + 3] * inv);
          }
        }
      }
    }
    list.length = 0;
    this.strokeActive = false;
    return { tilesCommitted: count };
  };

  PainterDocument.prototype.cancelStroke = function () {
    this.clearStrokeMask(true);
    this.strokeActive = false;
  };

  // Composite region [sx, sy, rw, rh] into straight-alpha 8-bit ImageData (starting at (0,0) of imageData)
  PainterDocument.prototype.composeToImageData = function (imageData, sx, sy, rw, rh, includePaper) {
    const r = clampRect({ x: sx, y: sy, w: rw, h: rh }, this.width, this.height);
    if (!r) return null;
    const withPaper = includePaper !== undefined ? includePaper : this.paperVisible;
    const dst = imageData.data;
    const dw = imageData.width;
    const docW = this.width;

    const visLayers = [];
    for (let i = 0; i < this.layers.length; i++) {
      if (this.layers[i].visible && this.layers[i].opacity > 0) visLayers.push(this.layers[i]);
    }
    const activeId = this.strokeActive && this.touchedTiles.length > 0 ? this.activeLayerId : -1;
    const mask = this.strokeMask;
    const sOp = this.strokeOpacity;
    const sErase = this.strokeErase;
    const sr = this.strokeColor.r;
    const sg = this.strokeColor.g;
    const sb = this.strokeColor.b;
    const paperR = withPaper ? this.paperColor.r / 255 : 0;
    const paperG = withPaper ? this.paperColor.g / 255 : 0;
    const paperB = withPaper ? this.paperColor.b / 255 : 0;
    const paperA = withPaper ? 1 : 0;
    const inv255 = 1 / 255;

    const visCount = visLayers.length;
    const visPixels = new Array(visCount);
    const visOpacity = new Float64Array(visCount);
    const visAlphaLock = new Uint8Array(visCount);
    let activeVisIdx = -1;
    for (let i = 0; i < visCount; i++) {
      visPixels[i] = visLayers[i].pixels;
      visOpacity[i] = visLayers[i].opacity;
      visAlphaLock[i] = visLayers[i].alphaLock ? 1 : 0;
      if (visLayers[i].id === activeId) activeVisIdx = i;
    }

    for (let row = 0; row < r.h; row++) {
      const y = r.y + row;
      let mBase = y * docW + r.x;
      let dOff = row * dw * 4;
      for (let col = 0; col < r.w; col++, mBase++, dOff += 4) {
        let rr = paperR, rg = paperG, rb = paperB, ra = paperA;
        const pOff = mBase * 4;

        for (let li = 0; li < visCount; li++) {
          const lp = visPixels[li];
          const laByte = lp[pOff + 3];
          if (li !== activeVisIdx) {
            if (laByte === 0) continue;
            const lop = visOpacity[li];
            const la = laByte * inv255;
            const effA = la * lop;
            const invL = 1 - effA;
            rr = lp[pOff] * inv255 * lop + rr * invL;
            rg = lp[pOff + 1] * inv255 * lop + rg * invL;
            rb = lp[pOff + 2] * inv255 * lop + rb * invL;
            ra = effA + ra * invL;
            continue;
          }

          const cov = mask[mBase];
          if (laByte === 0 && cov === 0) continue;

          let lr = laByte === 0 ? 0 : lp[pOff] * inv255;
          let lg = laByte === 0 ? 0 : lp[pOff + 1] * inv255;
          let lb = laByte === 0 ? 0 : lp[pOff + 2] * inv255;
          let la = laByte * inv255;

          if (cov > 0) {
            const sa = cov * sOp;
            if (sErase) {
              if (!visAlphaLock[li]) {
                const inv = 1 - sa;
                lr *= inv; lg *= inv; lb *= inv; la *= inv;
              }
            } else if (visAlphaLock[li]) {
              if (la > 0) {
                const inv = 1 - sa;
                lr = sr * sa * la + lr * inv;
                lg = sg * sa * la + lg * inv;
                lb = sb * sa * la + lb * inv;
              }
            } else {
              const inv = 1 - sa;
              lr = sr * sa + lr * inv;
              lg = sg * sa + lg * inv;
              lb = sb * sa + lb * inv;
              la = sa + la * inv;
            }
          }

          if (la === 0) continue;
          const lop = visOpacity[li];
          const effA = la * lop;
          const invL = 1 - effA;
          rr = lr * lop + rr * invL;
          rg = lg * lop + rg * invL;
          rb = lb * lop + rb * invL;
          ra = effA + ra * invL;
        }

        if (ra >= 0.9999) {
          dst[dOff] = rr <= 0 ? 0 : rr >= 1 ? 255 : (rr * 255 + 0.5) | 0;
          dst[dOff + 1] = rg <= 0 ? 0 : rg >= 1 ? 255 : (rg * 255 + 0.5) | 0;
          dst[dOff + 2] = rb <= 0 ? 0 : rb >= 1 ? 255 : (rb * 255 + 0.5) | 0;
          dst[dOff + 3] = 255;
        } else if (ra <= 0) {
          dst[dOff] = 0; dst[dOff + 1] = 0; dst[dOff + 2] = 0; dst[dOff + 3] = 0;
        } else {
          const invA = 255 / ra;
          const cr = rr * invA, cg = rg * invA, cb = rb * invA;
          dst[dOff] = cr <= 0 ? 0 : cr >= 255 ? 255 : (cr + 0.5) | 0;
          dst[dOff + 1] = cg <= 0 ? 0 : cg >= 255 ? 255 : (cg + 0.5) | 0;
          dst[dOff + 2] = cb <= 0 ? 0 : cb >= 255 ? 255 : (cb + 0.5) | 0;
          dst[dOff + 3] = ra >= 1 ? 255 : (ra * 255 + 0.5) | 0;
        }
      }
    }
    return r;
  };

  // Sample exact single composite pixel from layer data (for Eyedropper without canvas readback — T3)
  PainterDocument.prototype.sampleCompositePixel = function (x, y, includePaper) {
    const xi = Math.floor(x), yi = Math.floor(y);
    if (xi < 0 || yi < 0 || xi >= this.width || yi >= this.height) return null;
    const dummy = { width: 1, height: 1, data: new Uint8ClampedArray(4) };
    this.composeToImageData(dummy, xi, yi, 1, 1, includePaper);
    return [dummy.data[0], dummy.data[1], dummy.data[2], dummy.data[3]];
  };

  // Sync a dirty region into an off-screen document canvas using a single reused 256x256 ImageData
  PainterDocument.prototype.syncToCanvas = function (docCtx, scratch256, rect, includePaper) {
    const r = clampRect(rect || { x: 0, y: 0, w: this.width, h: this.height }, this.width, this.height);
    if (!r) return null;
    for (let ty = r.y; ty < r.y + r.h; ty += CHUNK_SIZE) {
      const bh = Math.min(CHUNK_SIZE, r.y + r.h - ty);
      for (let tx = r.x; tx < r.x + r.w; tx += CHUNK_SIZE) {
        const bw = Math.min(CHUNK_SIZE, r.x + r.w - tx);
        this.composeToImageData(scratch256, tx, ty, bw, bh, includePaper);
        docCtx.putImageData(scratch256, tx, ty, 0, 0, bw, bh);
      }
    }
    return r;
  };

  const api = { PaintLayer, PainterDocument, TILE_SIZE, CHUNK_SIZE, sampleDocGrain, unionRect, clampRect };
  ns.document = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

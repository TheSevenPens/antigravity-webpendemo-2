(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});

  function clamp01(v) {
    return v <= 0 ? 0 : v >= 1 ? 1 : v;
  }

  function premulColor(r, g, b, a) {
    const alpha = a === undefined ? 1 : clamp01(a);
    return { r: r * alpha, g: g * alpha, b: b * alpha, a: alpha };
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

  function Surface(width, height) {
    this.width = Math.max(1, width | 0);
    this.height = Math.max(1, height | 0);
    this.data = new Float32Array(this.width * this.height * 4);
  }

  Surface.prototype.clear = function (rect) {
    const data = this.data;
    if (!rect) {
      data.fill(0);
      return { x: 0, y: 0, w: this.width, h: this.height };
    }
    const r = clampRect(rect, this.width, this.height);
    if (!r) return null;
    const w = this.width;
    const rowLen = r.w * 4;
    for (let y = r.y; y < r.y + r.h; y++) {
      const off = (y * w + r.x) * 4;
      data.fill(0, off, off + rowLen);
    }
    return r;
  };

  Surface.prototype.getPixel = function (x, y) {
    const xi = x | 0;
    const yi = y | 0;
    if (xi < 0 || yi < 0 || xi >= this.width || yi >= this.height) {
      return [0, 0, 0, 0];
    }
    const off = (yi * this.width + xi) * 4;
    const d = this.data;
    return [d[off], d[off + 1], d[off + 2], d[off + 3]];
  };

  Surface.prototype.setPixel = function (x, y, r, g, b, a) {
    const xi = x | 0;
    const yi = y | 0;
    if (xi < 0 || yi < 0 || xi >= this.width || yi >= this.height) return;
    const off = (yi * this.width + xi) * 4;
    const d = this.data;
    d[off] = r;
    d[off + 1] = g;
    d[off + 2] = b;
    d[off + 3] = a;
  };

  Surface.prototype.resizePreserveTopLeft = function (newW, newH) {
    const w = Math.max(1, newW | 0);
    const h = Math.max(1, newH | 0);
    if (w === this.width && h === this.height) return;
    const next = new Float32Array(w * h * 4);
    const copyW = Math.min(this.width, w);
    const copyH = Math.min(this.height, h);
    const src = this.data;
    const rowFloats = copyW * 4;
    for (let y = 0; y < copyH; y++) {
      const srcOff = y * this.width * 4;
      const dstOff = y * w * 4;
      next.set(src.subarray(srcOff, srcOff + rowFloats), dstOff);
    }
    this.width = w;
    this.height = h;
    this.data = next;
  };

  function blendPixel(d, off, sr, sg, sb, sa, mode) {
    if (sa <= 0) return;
    if (mode === 'max') {
      // Premultiplied max decided by alpha; winner replaces the whole pixel (Layer 2).
      if (sa > d[off + 3]) {
        d[off] = sr;
        d[off + 1] = sg;
        d[off + 2] = sb;
        d[off + 3] = sa;
      }
    } else if (mode === 'copy') {
      d[off] = sr;
      d[off + 1] = sg;
      d[off + 2] = sb;
      d[off + 3] = sa;
    } else if (mode === 'erase') {
      const inv = 1 - sa;
      d[off] *= inv;
      d[off + 1] *= inv;
      d[off + 2] *= inv;
      d[off + 3] *= inv;
    } else if (mode === 'alpha-lock') {
      const da = d[off + 3];
      if (da <= 0) return;
      // Blend colour over existing premultiplied colour while keeping exact destination alpha.
      const inv = 1 - sa;
      d[off] = (sr * da) + d[off] * inv;
      d[off + 1] = (sg * da) + d[off + 1] * inv;
      d[off + 2] = (sb * da) + d[off + 2] * inv;
      // d[off + 3] stays da
    } else {
      // Standard premultiplied source-over
      const inv = 1 - sa;
      d[off] = sr + d[off] * inv;
      d[off + 1] = sg + d[off + 1] * inv;
      d[off + 2] = sb + d[off + 2] * inv;
      d[off + 3] = sa + d[off + 3] * inv;
    }
  }

  // Exact area overlap coverage for axis-aligned rectangles (Layer 1, S1/S2)
  Surface.prototype.fillRect = function (x, y, w, h, color, mode) {
    if (w <= 0 || h <= 0) return null;
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    if (x1 <= x0 || y1 <= y0) return null;

    const rEnd = x + w;
    const bEnd = y + h;
    const cr = color.r, cg = color.g, cb = color.b, ca = color.a;
    const d = this.data;
    const sw = this.width;
    const m = mode || 'over';

    for (let py = y0; py < y1; py++) {
      const oy = Math.min(py + 1, bEnd) - Math.max(py, y);
      if (oy <= 0) continue;
      const rowBase = py * sw;
      for (let px = x0; px < x1; px++) {
        const ox = Math.min(px + 1, rEnd) - Math.max(px, x);
        if (ox <= 0) continue;
        const cov = ox * oy;
        const off = (rowBase + px) * 4;
        blendPixel(d, off, cr * cov, cg * cov, cb * cov, ca * cov, m);
      }
    }
    return clampRect({ x: x0 - 1, y: y0 - 1, w: (x1 - x0) + 2, h: (y1 - y0) + 2 }, this.width, this.height);
  };

  // Round-ended segment rasterizer with exact center-to-segment distance ramp (Layer 1, S3)
  Surface.prototype.drawLine = function (x0, y0, x1, y1, lineWidth, color, mode) {
    const halfW = lineWidth * 0.5;
    const reach = halfW + 0.5;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1) - reach - 1));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1) - reach - 1));
    const maxX = Math.min(this.width, Math.ceil(Math.max(x0, x1) + reach + 1));
    const maxY = Math.min(this.height, Math.ceil(Math.max(y0, y1) + reach + 1));
    if (maxX <= minX || maxY <= minY) return null;

    const dx = x1 - x0;
    const dy = y1 - y0;
    const lenSq = dx * dx + dy * dy;
    const outerSq = reach * reach;
    const inner = halfW - 0.5;
    const innerSq = inner > 0 ? inner * inner : -1;

    const cr = color.r, cg = color.g, cb = color.b, ca = color.a;
    const d = this.data;
    const sw = this.width;
    const m = mode || 'over';

    for (let py = minY; py < maxY; py++) {
      const cy = py + 0.5;
      const rowBase = py * sw;
      for (let px = minX; px < maxX; px++) {
        const cx = px + 0.5;
        let t = 0;
        if (lenSq > 0) {
          t = ((cx - x0) * dx + (cy - y0) * dy) / lenSq;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
        }
        const qx = x0 + t * dx;
        const qy = y0 + t * dy;
        const distSq = (cx - qx) * (cx - qx) + (cy - qy) * (cy - qy);
        if (distSq >= outerSq) continue;
        let cov;
        if (distSq <= innerSq) {
          cov = 1;
        } else {
          cov = clamp01(reach - Math.sqrt(distSq));
        }
        if (cov <= 0) continue;
        blendPixel(d, (rowBase + px) * 4, cr * cov, cg * cov, cb * cov, ca * cov, m);
      }
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  };

  // Round dab with 1px coverage ramp and optional hardness (0..1, default 1) (Layer 1, S4, PF1)
  Surface.prototype.stampRoundDab = function (cx, cy, radius, color, mode, hardness) {
    if (radius <= 0) return null;
    const hard = hardness === undefined ? 1 : clamp01(hardness);
    const outer = radius + 0.5;
    const minX = Math.max(0, Math.floor(cx - outer - 1));
    const minY = Math.max(0, Math.floor(cy - outer - 1));
    const maxX = Math.min(this.width, Math.ceil(cx + outer + 1));
    const maxY = Math.min(this.height, Math.ceil(cy + outer + 1));
    if (maxX <= minX || maxY <= minY) return null;

    const outerSq = outer * outer;
    const cr = color.r, cg = color.g, cb = color.b, ca = color.a;
    const d = this.data;
    const sw = this.width;
    const m = mode || 'over';

    if (hard >= 0.999) {
      const inner = radius - 0.5;
      const innerSq = inner > 0 ? inner * inner : -1;
      for (let py = minY; py < maxY; py++) {
        const dy = (py + 0.5) - cy;
        const dySq = dy * dy;
        const rowBase = py * sw;
        for (let px = minX; px < maxX; px++) {
          const dx = (px + 0.5) - cx;
          const distSq = dx * dx + dySq;
          if (distSq >= outerSq) continue;
          const cov = distSq <= innerSq ? 1 : clamp01(outer - Math.sqrt(distSq));
          if (cov <= 0) continue;
          const off = (rowBase + px) * 4;
          if (m === 'max') {
            const sa = ca * cov;
            if (sa > d[off + 3]) {
              d[off] = cr * cov;
              d[off + 1] = cg * cov;
              d[off + 2] = cb * cov;
              d[off + 3] = sa;
            }
          } else {
            blendPixel(d, off, cr * cov, cg * cov, cb * cov, ca * cov, m);
          }
        }
      }
    } else {
      // Soft edge keeping full coverage at the centre and nominal radius
      const coreR = Math.max(0, (radius - 0.5) * hard);
      const coreSq = coreR * coreR;
      const invSpan = 1 / Math.max(1e-6, outer - coreR);
      for (let py = minY; py < maxY; py++) {
        const dy = (py + 0.5) - cy;
        const dySq = dy * dy;
        const rowBase = py * sw;
        for (let px = minX; px < maxX; px++) {
          const dx = (px + 0.5) - cx;
          const distSq = dx * dx + dySq;
          if (distSq >= outerSq) continue;
          let cov;
          if (distSq <= coreSq) {
            cov = 1;
          } else {
            const t = (outer - Math.sqrt(distSq)) * invSpan;
            // Smoothstep falloff for soft brush
            const tc = clamp01(t);
            cov = tc * tc * (3 - 2 * tc);
          }
          if (cov <= 0) continue;
          blendPixel(d, (rowBase + px) * 4, cr * cov, cg * cov, cb * cov, ca * cov, m);
        }
      }
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  };

  // Elliptical dab using gradient-normalized implicit distance (Layer 5, PF1)
  Surface.prototype.stampEllipticalDab = function (cx, cy, rx, ry, angleRad, color, mode) {
    if (rx <= 0 || ry <= 0) return null;
    const cosA = Math.cos(angleRad || 0);
    const sinA = Math.sin(angleRad || 0);
    const rxPad = rx + 0.5;
    const ryPad = ry + 0.5;
    const halfW = Math.hypot(rxPad * cosA, ryPad * sinA) + 1;
    const halfH = Math.hypot(rxPad * sinA, ryPad * cosA) + 1;

    const minX = Math.max(0, Math.floor(cx - halfW));
    const minY = Math.max(0, Math.floor(cy - halfH));
    const maxX = Math.min(this.width, Math.ceil(cx + halfW));
    const maxY = Math.min(this.height, Math.ceil(cy + halfH));
    if (maxX <= minX || maxY <= minY) return null;

    const invRx2 = 1 / (rx * rx);
    const invRy2 = 1 / (ry * ry);
    const invOuterRx2 = 1 / ((rx + 1) * (rx + 1));
    const invOuterRy2 = 1 / ((ry + 1) * (ry + 1));
    const innerRx = rx - 1;
    const innerRy = ry - 1;
    const hasInner = innerRx > 0 && innerRy > 0;
    const invInnerRx2 = hasInner ? 1 / (innerRx * innerRx) : 0;
    const invInnerRy2 = hasInner ? 1 / (innerRy * innerRy) : 0;

    const cr = color.r, cg = color.g, cb = color.b, ca = color.a;
    const d = this.data;
    const sw = this.width;
    const m = mode || 'over';

    for (let py = minY; py < maxY; py++) {
      const dy = (py + 0.5) - cy;
      const rowBase = py * sw;
      const dySin = dy * sinA;
      const dyCos = dy * cosA;
      for (let px = minX; px < maxX; px++) {
        const dx = (px + 0.5) - cx;
        const u = dx * cosA + dySin;
        const v = -dx * sinA + dyCos;
        const u2 = u * u;
        const v2 = v * v;
        if (u2 * invOuterRx2 + v2 * invOuterRy2 > 1.02) continue;

        let cov;
        if (hasInner && (u2 * invInnerRx2 + v2 * invInnerRy2) <= 0.98) {
          cov = 1;
        } else {
          const f = u2 * invRx2 + v2 * invRy2 - 1;
          const gx = 2 * u * invRx2;
          const gy = 2 * v * invRy2;
          const g = Math.hypot(gx, gy);
          cov = g === 0 ? 1 : clamp01(0.5 - f / g);
        }
        if (cov <= 0) continue;
        const off = (rowBase + px) * 4;
        if (m === 'max') {
          const sa = ca * cov;
          if (sa > d[off + 3]) {
            d[off] = cr * cov;
            d[off + 1] = cg * cov;
            d[off + 2] = cb * cov;
            d[off + 3] = sa;
          }
        } else {
          blendPixel(d, off, cr * cov, cg * cov, cb * cov, ca * cov, m);
        }
      }
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  };

  Surface.prototype.compositeFrom = function (src, rect, opacity, mode) {
    const op = opacity === undefined ? 1 : clamp01(opacity);
    if (op <= 0) return null;
    const maxW = Math.min(this.width, src.width);
    const maxH = Math.min(this.height, src.height);
    const r = rect ? clampRect(rect, maxW, maxH) : { x: 0, y: 0, w: maxW, h: maxH };
    if (!r) return null;

    const dstData = this.data;
    const srcData = src.data;
    const dw = this.width;
    const sw = src.width;
    const m = mode || 'over';

    for (let y = r.y; y < r.y + r.h; y++) {
      let dOff = (y * dw + r.x) * 4;
      let sOff = (y * sw + r.x) * 4;
      for (let x = 0; x < r.w; x++, dOff += 4, sOff += 4) {
        const sa = srcData[sOff + 3] * op;
        if (sa <= 0) continue;
        const sr = srcData[sOff] * op;
        const sg = srcData[sOff + 1] * op;
        const sb = srcData[sOff + 2] * op;
        blendPixel(dstData, dOff, sr, sg, sb, sa, m);
      }
    }
    return r;
  };

  Surface.prototype.toImageDataRegion = function (imageData, sx, sy, w, h) {
    const r = clampRect({ x: sx, y: sy, w: w, h: h }, this.width, this.height);
    if (!r) return null;
    const src = this.data;
    const dst = imageData.data;
    const sw = this.width;
    const dw = imageData.width;

    for (let row = 0; row < r.h; row++) {
      let sOff = ((r.y + row) * sw + r.x) * 4;
      let dOff = (row * dw) * 4;
      for (let col = 0; col < r.w; col++, sOff += 4, dOff += 4) {
        const a = src[sOff + 3];
        if (a <= 0) {
          dst[dOff] = 0;
          dst[dOff + 1] = 0;
          dst[dOff + 2] = 0;
          dst[dOff + 3] = 0;
        } else {
          const invA = 1 / a;
          dst[dOff] = Math.round(clamp01(src[sOff] * invA) * 255);
          dst[dOff + 1] = Math.round(clamp01(src[sOff + 1] * invA) * 255);
          dst[dOff + 2] = Math.round(clamp01(src[sOff + 2] * invA) * 255);
          dst[dOff + 3] = Math.round(clamp01(a) * 255);
        }
      }
    }
    return r;
  };

  const api = { Surface, premulColor, unionRect, clampRect, clamp01 };
  ns.surface = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

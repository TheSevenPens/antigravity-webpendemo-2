(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const { crc32 } = ns.crc32;

  const PNG_SIG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

  // Exact reversible 8-bit premultiplied <-> straight alpha conversion (Page 15)
  function premulToStraightByte(premul, alpha) {
    if (alpha === 0) return 0;
    const v = Math.round((premul * 255) / alpha);
    return v > 255 ? 255 : v;
  }

  function straightToPremulByte(straight, alpha) {
    if (alpha === 0) return 0;
    const v = Math.round((straight * alpha) / 255);
    return v > 255 ? 255 : v;
  }

  function premulBufferToStraight(premul, width, height, cropRect) {
    const rx = cropRect ? cropRect.x : 0;
    const ry = cropRect ? cropRect.y : 0;
    const rw = cropRect ? cropRect.w : width;
    const rh = cropRect ? cropRect.h : height;
    const out = new Uint8Array(rw * rh * 4);
    for (let y = 0; y < rh; y++) {
      let sOff = ((ry + y) * width + rx) * 4;
      let dOff = y * rw * 4;
      for (let x = 0; x < rw; x++, sOff += 4, dOff += 4) {
        const a = premul[sOff + 3];
        if (a === 0) {
          out[dOff] = 0; out[dOff + 1] = 0; out[dOff + 2] = 0; out[dOff + 3] = 0;
        } else if (a === 255) {
          out[dOff] = premul[sOff]; out[dOff + 1] = premul[sOff + 1]; out[dOff + 2] = premul[sOff + 2]; out[dOff + 3] = 255;
        } else {
          out[dOff] = premulToStraightByte(premul[sOff], a);
          out[dOff + 1] = premulToStraightByte(premul[sOff + 1], a);
          out[dOff + 2] = premulToStraightByte(premul[sOff + 2], a);
          out[dOff + 3] = a;
        }
      }
    }
    return out;
  }

  function straightBufferToPremul(straight, count) {
    const out = new Uint8ClampedArray(count * 4);
    for (let i = 0, o = 0; i < count; i++, o += 4) {
      const a = straight[o + 3];
      if (a === 0) continue;
      if (a === 255) {
        out[o] = straight[o]; out[o + 1] = straight[o + 1]; out[o + 2] = straight[o + 2]; out[o + 3] = 255;
      } else {
        out[o] = straightToPremulByte(straight[o], a);
        out[o + 1] = straightToPremulByte(straight[o + 1], a);
        out[o + 2] = straightToPremulByte(straight[o + 2], a);
        out[o + 3] = a;
      }
    }
    return out;
  }

  // Tight bounding box of non-zero alpha pixels in a premultiplied buffer (returns null if completely empty)
  function findNonEmptyBounds(premul, width, height) {
    const p32 = new Uint32Array(premul.buffer, premul.byteOffset, premul.byteLength >> 2);
    let minX = width, minY = height, maxX = -1, maxY = -1;
    for (let y = 0; y < height; y++) {
      const row = y * width;
      let rowHas = false;
      for (let x = 0; x < width; ) {
        if (x + 4 <= width && (p32[row + x] | p32[row + x + 1] | p32[row + x + 2] | p32[row + x + 3]) === 0) {
          x += 4;
          continue;
        }
        if (premul[(row + x) * 4 + 3] !== 0) {
          rowHas = true;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
        x++;
      }
      if (rowHas) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < minX || maxY < minY) return null;
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  async function zlibCompress(data) {
    const cs = new CompressionStream('deflate');
    const writer = cs.writable.getWriter();
    const writeP = writer.write(data).then(() => writer.close());
    const chunks = [];
    const reader = cs.readable.getReader();
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
    await writeP;
    const out = new Uint8Array(total);
    let off = 0;
    for (let i = 0; i < chunks.length; i++) {
      out.set(chunks[i], off);
      off += chunks[i].byteLength;
    }
    return out;
  }

  async function zlibDecompress(data) {
    const ds = new DecompressionStream('deflate');
    const writer = ds.writable.getWriter();
    const writeP = writer.write(data).then(() => writer.close()).catch(err => { throw err; });
    const chunks = [];
    const reader = ds.readable.getReader();
    let total = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        chunks.push(value);
        total += value.byteLength;
      }
      await writeP;
    } catch (err) {
      throw new Error('Damaged PNG IDAT stream: ' + (err && err.message ? err.message : String(err)));
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (let i = 0; i < chunks.length; i++) {
      out.set(chunks[i], off);
      off += chunks[i].byteLength;
    }
    return out;
  }

  function makeChunk(typeStr, data) {
    const len = data ? data.length : 0;
    const out = new Uint8Array(12 + len);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, len, false);
    out[4] = typeStr.charCodeAt(0);
    out[5] = typeStr.charCodeAt(1);
    out[6] = typeStr.charCodeAt(2);
    out[7] = typeStr.charCodeAt(3);
    if (len > 0) out.set(data, 8);
    const c = crc32(out, 4, 4 + len);
    dv.setUint32(8 + len, c, false);
    return out;
  }

  // Deterministic PNG encoder (zero DOM, exact bytes — NO canvas.toBlob()!)
  // colorType: 6 = 8-bit RGBA (straight), 0 = 8-bit Grayscale, 2 = 8-bit RGB
  async function encodePng(width, height, rawPixels, colorType) {
    const ct = colorType !== undefined ? colorType : 6;
    const bpp = ct === 6 ? 4 : ct === 2 ? 3 : ct === 0 ? 1 : 0;
    if (!bpp) throw new Error(`Unsupported PNG colorType for encoding: ${ct}`);
    const rowBytes = width * bpp;
    const filtered = new Uint8Array((rowBytes + 1) * height);

    // Deterministic Sub filter (type 1) compresses flat/smooth paintings tightly and fast!
    for (let y = 0; y < height; y++) {
      const dstRow = y * (rowBytes + 1);
      const srcRow = y * rowBytes;
      filtered[dstRow] = 1; // Filter type 1: Sub
      for (let i = 0; i < bpp; i++) {
        filtered[dstRow + 1 + i] = rawPixels[srcRow + i];
      }
      for (let i = bpp; i < rowBytes; i++) {
        filtered[dstRow + 1 + i] = (rawPixels[srcRow + i] - rawPixels[srcRow + i - bpp]) & 0xFF;
      }
    }

    const idatData = await zlibCompress(filtered);
    const ihdr = new Uint8Array(13);
    const idv = new DataView(ihdr.buffer);
    idv.setUint32(0, width, false);
    idv.setUint32(4, height, false);
    ihdr[8] = 8;   // bit depth
    ihdr[9] = ct;  // color type
    ihdr[10] = 0;  // compression
    ihdr[11] = 0;  // filter
    ihdr[12] = 0;  // interlace = none

    const cIHDR = makeChunk('IHDR', ihdr);
    const cIDAT = makeChunk('IDAT', idatData);
    const cIEND = makeChunk('IEND', null);

    const out = new Uint8Array(8 + cIHDR.length + cIDAT.length + cIEND.length);
    let pos = 0;
    out.set(PNG_SIG, pos); pos += 8;
    out.set(cIHDR, pos); pos += cIHDR.length;
    out.set(cIDAT, pos); pos += cIDAT.length;
    out.set(cIEND, pos);
    return out;
  }

  // Crop premultiplied layer buffer to tight non-empty bounds (or optional fixedBounds so fallback & pw:pixels share one crop box!)
  async function encodeCroppedPremulLayer(premul, width, height, fixedBounds) {
    let bounds;
    if (fixedBounds !== undefined) {
      if (!fixedBounds || fixedBounds.empty) {
        const png = await encodePng(1, 1, new Uint8Array(4), 6);
        return { png, x: 0, y: 0, w: 1, h: 1, empty: true };
      }
      bounds = { x: fixedBounds.x, y: fixedBounds.y, w: fixedBounds.w, h: fixedBounds.h };
    } else {
      bounds = findNonEmptyBounds(premul, width, height);
      if (!bounds) {
        const png = await encodePng(1, 1, new Uint8Array(4), 6);
        return { png, x: 0, y: 0, w: 1, h: 1, empty: true };
      }
    }
    const straight = premulBufferToStraight(premul, width, height, bounds);
    const png = await encodePng(bounds.w, bounds.h, straight, 6);
    return { png, x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h, empty: false };
  }

  function paethPredictor(a, b, c) {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
  }

  // Strictly validate and decode 8-bit non-interlaced PNGs (types 0, 2, 3, 4, 6) in pure JS (exact pixel values!)
  // Falls back to createImageBitmap only for unusual PNGs (16-bit, interlaced, <8-bit) when available.
  async function decodePng(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    if (bytes.length < 33) throw new Error('Damaged PNG: file too short.');
    for (let i = 0; i < 8; i++) {
      if (bytes[i] !== PNG_SIG[i]) throw new Error('Damaged PNG: invalid signature.');
    }
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    let pos = 8;
    let width = 0, height = 0, bitDepth = 0, colorType = -1, interlace = 0;
    let sawIHDR = false, sawIEND = false;
    const idatParts = [];
    let idatTotal = 0;
    let palette = null;
    let trns = null;

    while (pos < bytes.length) {
      if (pos + 12 > bytes.length) throw new Error('Damaged PNG: truncated chunk header.');
      const len = dv.getUint32(pos, false);
      const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
      if (pos + 12 + len > bytes.length) throw new Error(`Damaged PNG: truncated chunk "${type}".`);

      const expectedCrc = dv.getUint32(pos + 8 + len, false);
      const actualCrc = crc32(bytes, pos + 4, 4 + len);
      if (actualCrc !== expectedCrc) {
        throw new Error(`Damaged PNG: CRC mismatch in chunk "${type}".`);
      }

      const dataStart = pos + 8;
      if (type === 'IHDR') {
        if (len !== 13) throw new Error('Damaged PNG: invalid IHDR length.');
        width = dv.getUint32(dataStart, false);
        height = dv.getUint32(dataStart + 4, false);
        bitDepth = bytes[dataStart + 8];
        colorType = bytes[dataStart + 9];
        const comp = bytes[dataStart + 10];
        const filt = bytes[dataStart + 11];
        interlace = bytes[dataStart + 12];
        if (width === 0 || height === 0 || comp !== 0 || filt !== 0) {
          throw new Error('Damaged PNG: invalid IHDR parameters.');
        }
        sawIHDR = true;
      } else if (type === 'PLTE') {
        palette = bytes.subarray(dataStart, dataStart + len);
      } else if (type === 'tRNS') {
        trns = bytes.subarray(dataStart, dataStart + len);
      } else if (type === 'IDAT') {
        const part = bytes.subarray(dataStart, dataStart + len);
        idatParts.push(part);
        idatTotal += len;
      } else if (type === 'IEND') {
        sawIEND = true;
        break;
      }
      pos += 12 + len;
    }

    if (!sawIHDR || !sawIEND || idatParts.length === 0) {
      throw new Error('Damaged PNG: missing IHDR, IDAT, or IEND.');
    }

    // Handle 8-bit non-interlaced types 0, 2, 3, 4, 6 directly with exact lossless math
    if (bitDepth === 8 && interlace === 0 && (colorType === 0 || colorType === 2 || colorType === 3 || colorType === 4 || colorType === 6)) {
      const idat = new Uint8Array(idatTotal);
      let ioff = 0;
      for (let i = 0; i < idatParts.length; i++) {
        idat.set(idatParts[i], ioff);
        ioff += idatParts[i].length;
      }
      const raw = await zlibDecompress(idat);
      const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1;
      const rowBytes = width * bpp;
      if (raw.length < height * (rowBytes + 1)) {
        throw new Error('Damaged PNG: decompressed pixel data shorter than expected.');
      }

      const recon = new Uint8Array(height * rowBytes);
      for (let y = 0; y < height; y++) {
        const fType = raw[y * (rowBytes + 1)];
        const srcOff = y * (rowBytes + 1) + 1;
        const dstOff = y * rowBytes;
        const prevOff = (y - 1) * rowBytes;

        if (fType === 0) {
          recon.set(raw.subarray(srcOff, srcOff + rowBytes), dstOff);
        } else if (fType === 1) {
          for (let i = 0; i < rowBytes; i++) {
            const left = i >= bpp ? recon[dstOff + i - bpp] : 0;
            recon[dstOff + i] = (raw[srcOff + i] + left) & 0xFF;
          }
        } else if (fType === 2) {
          for (let i = 0; i < rowBytes; i++) {
            const up = y > 0 ? recon[prevOff + i] : 0;
            recon[dstOff + i] = (raw[srcOff + i] + up) & 0xFF;
          }
        } else if (fType === 3) {
          for (let i = 0; i < rowBytes; i++) {
            const left = i >= bpp ? recon[dstOff + i - bpp] : 0;
            const up = y > 0 ? recon[prevOff + i] : 0;
            recon[dstOff + i] = (raw[srcOff + i] + ((left + up) >> 1)) & 0xFF;
          }
        } else if (fType === 4) {
          for (let i = 0; i < rowBytes; i++) {
            const left = i >= bpp ? recon[dstOff + i - bpp] : 0;
            const up = y > 0 ? recon[prevOff + i] : 0;
            const upLeft = (y > 0 && i >= bpp) ? recon[prevOff + i - bpp] : 0;
            recon[dstOff + i] = (raw[srcOff + i] + paethPredictor(left, up, upLeft)) & 0xFF;
          }
        } else {
          throw new Error(`Damaged PNG: invalid row filter type ${fType}.`);
        }
      }

      const pixCount = width * height;
      const rgba = new Uint8ClampedArray(pixCount * 4);
      let gray = null;

      if (colorType === 6) {
        rgba.set(recon);
      } else if (colorType === 2) {
        const hasTrns = trns && trns.length >= 6;
        const trR = hasTrns ? trns[1] : -1, trG = hasTrns ? trns[3] : -1, trB = hasTrns ? trns[5] : -1;
        for (let i = 0, s = 0, d = 0; i < pixCount; i++, s += 3, d += 4) {
          const r = recon[s], g = recon[s + 1], b = recon[s + 2];
          rgba[d] = r; rgba[d + 1] = g; rgba[d + 2] = b;
          rgba[d + 3] = (hasTrns && r === trR && g === trG && b === trB) ? 0 : 255;
        }
      } else if (colorType === 0) {
        gray = recon;
        const hasTrns = trns && trns.length >= 2;
        const trG = hasTrns ? trns[1] : -1;
        for (let i = 0, d = 0; i < pixCount; i++, d += 4) {
          const g = recon[i];
          rgba[d] = g; rgba[d + 1] = g; rgba[d + 2] = g;
          rgba[d + 3] = (hasTrns && g === trG) ? 0 : 255;
        }
      } else if (colorType === 4) {
        gray = new Uint8Array(pixCount);
        for (let i = 0, s = 0, d = 0; i < pixCount; i++, s += 2, d += 4) {
          const g = recon[s], a = recon[s + 1];
          gray[i] = g;
          rgba[d] = g; rgba[d + 1] = g; rgba[d + 2] = g; rgba[d + 3] = a;
        }
      } else if (colorType === 3) {
        if (!palette) throw new Error('Damaged PNG: indexed image missing PLTE chunk.');
        for (let i = 0, d = 0; i < pixCount; i++, d += 4) {
          const idx = recon[i];
          const pOff = idx * 3;
          rgba[d] = palette[pOff] || 0;
          rgba[d + 1] = palette[pOff + 1] || 0;
          rgba[d + 2] = palette[pOff + 2] || 0;
          rgba[d + 3] = (trns && idx < trns.length) ? trns[idx] : 255;
        }
      }

      return { width, height, bitDepth, colorType, rgba, gray };
    }

    // Fallback for uncommon PNGs (16-bit, Adam7 interlaced, <8-bit) using browser decoder if present
    if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas !== 'undefined') {
      const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const oc = new OffscreenCanvas(bmp.width, bmp.height);
      const ctx = oc.getContext('2d');
      ctx.drawImage(bmp, 0, 0);
      const img = ctx.getImageData(0, 0, bmp.width, bmp.height);
      bmp.close();
      return { width: img.width, height: img.height, bitDepth, colorType, rgba: img.data, gray: null };
    }
    throw new Error(`Unsupported PNG format (bitDepth=${bitDepth}, colorType=${colorType}, interlace=${interlace}).`);
  }

  // Deterministic area/bilinear thumbnail generator (max 256 px on longer side, keeps aspect ratio, zero DOM!)
  function downscaleRgbaForThumbnail(srcRgba, srcW, srcH, maxSide) {
    const limit = maxSide || 256;
    if (srcW <= limit && srcH <= limit) {
      return { width: srcW, height: srcH, rgba: new Uint8Array(srcRgba) };
    }
    const scale = limit / Math.max(srcW, srcH);
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));
    const out = new Uint8Array(dstW * dstH * 4);
    for (let dy = 0; dy < dstH; dy++) {
      const sy0 = Math.floor((dy * srcH) / dstH);
      const sy1 = Math.min(srcH, Math.max(sy0 + 1, Math.ceil(((dy + 1) * srcH) / dstH)));
      for (let dx = 0; dx < dstW; dx++) {
        const sx0 = Math.floor((dx * srcW) / dstW);
        const sx1 = Math.min(srcW, Math.max(sx0 + 1, Math.ceil(((dx + 1) * srcW) / dstW)));
        let rSum = 0, gSum = 0, bSum = 0, aSum = 0, cnt = 0;
        for (let sy = sy0; sy < sy1; sy++) {
          for (let sx = sx0; sx < sx1; sx++) {
            const o = (sy * srcW + sx) * 4;
            const a = srcRgba[o + 3];
            rSum += srcRgba[o] * a;
            gSum += srcRgba[o + 1] * a;
            bSum += srcRgba[o + 2] * a;
            aSum += a;
            cnt++;
          }
        }
        const dOff = (dy * dstW + dx) * 4;
        const avgA = Math.round(aSum / cnt);
        if (avgA === 0 || aSum === 0) {
          out[dOff] = 0; out[dOff + 1] = 0; out[dOff + 2] = 0; out[dOff + 3] = 0;
        } else {
          out[dOff] = Math.min(255, Math.round(rSum / aSum));
          out[dOff + 1] = Math.min(255, Math.round(gSum / aSum));
          out[dOff + 2] = Math.min(255, Math.round(bSum / aSum));
          out[dOff + 3] = avgA;
        }
      }
    }
    return { width: dstW, height: dstH, rgba: out };
  }

  ns.png = {
    premulToStraightByte,
    straightToPremulByte,
    premulBufferToStraight,
    straightBufferToPremul,
    findNonEmptyBounds,
    encodePng,
    encodeCroppedPremulLayer,
    decodePng,
    downscaleRgbaForThumbnail
  };
  if (typeof module === 'object' && module.exports) {
    module.exports = ns.png;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

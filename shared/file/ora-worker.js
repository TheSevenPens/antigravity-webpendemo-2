/* Dedicated Web Worker for off-thread PNG encoding/decoding during Save & Autosave (zero DOM) */
'use strict';

importScripts('crc32.js', 'png.js');

const Png = self.PenKernel.png;

self.onmessage = async function (ev) {
  const msg = ev.data || {};
  const id = msg.id;
  try {
    if (msg.artificialDelayMs > 0) {
      await new Promise(r => setTimeout(r, msg.artificialDelayMs));
    }
    if (msg.op === 'encodeCroppedPremul') {
      const premul = new Uint8ClampedArray(msg.buffer);
      const res = await Png.encodeCroppedPremulLayer(premul, msg.width, msg.height, msg.fixedBounds);
      const buf = res.png.buffer;
      self.postMessage({ id, ok: true, result: { pngBuffer: buf, x: res.x, y: res.y, w: res.w, h: res.h, empty: res.empty } }, [buf]);
      return;
    }
    if (msg.op === 'encodePng') {
      const raw = new Uint8Array(msg.buffer);
      const png = await Png.encodePng(msg.width, msg.height, raw, msg.colorType);
      const buf = png.buffer;
      self.postMessage({ id, ok: true, result: { pngBuffer: buf } }, [buf]);
      return;
    }
    if (msg.op === 'decodePng') {
      const bytes = new Uint8Array(msg.buffer);
      const dec = await Png.decodePng(bytes);
      const transfers = [dec.rgba.buffer];
      if (dec.gray && dec.gray.buffer !== dec.rgba.buffer) transfers.push(dec.gray.buffer);
      self.postMessage({
        id,
        ok: true,
        result: {
          width: dec.width,
          height: dec.height,
          bitDepth: dec.bitDepth,
          colorType: dec.colorType,
          rgbaBuffer: dec.rgba.buffer,
          grayBuffer: dec.gray ? dec.gray.buffer : null
        }
      }, transfers);
      return;
    }
    throw new Error('Unknown worker op: ' + msg.op);
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err && err.message || err) });
  }
};

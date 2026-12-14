(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});

  // Standard IEEE 802.3 CRC-32 lookup table
  const TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    TABLE[i] = c >>> 0;
  }

  function crc32(bytes, start, length) {
    const s = start || 0;
    const end = length !== undefined ? (s + length) : bytes.length;
    let c = 0xFFFFFFFF;
    for (let i = s; i < end; i++) {
      c = TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function crc32Hex(bytes, start, length) {
    return crc32(bytes, start, length).toString(16).padStart(8, '0');
  }

  ns.crc32 = { crc32, crc32Hex };
  if (typeof module === 'object' && module.exports) {
    module.exports = ns.crc32;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

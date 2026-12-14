(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const { crc32 } = ns.crc32;

  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder('utf-8', { fatal: false });

  // Fixed deterministic DOS timestamp (1980-01-01 00:00:00) so identical documents always emit identical ZIP bytes (OR7)
  const FIXED_DOS_TIME = 0x0000;
  const FIXED_DOS_DATE = 0x0021;

  async function deflateRaw(data) {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    const writePromise = writer.write(data).then(() => writer.close());
    const chunks = [];
    const reader = cs.readable.getReader();
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
    await writePromise;
    const out = new Uint8Array(total);
    let off = 0;
    for (let i = 0; i < chunks.length; i++) {
      out.set(chunks[i], off);
      off += chunks[i].byteLength;
    }
    return out;
  }

  async function inflateRaw(data) {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    const writePromise = writer.write(data).then(() => writer.close()).catch(err => { throw err; });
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
      await writePromise;
    } catch (err) {
      throw new Error('Damaged compressed entry in ZIP: ' + (err && err.message ? err.message : String(err)));
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (let i = 0; i < chunks.length; i++) {
      out.set(chunks[i], off);
      off += chunks[i].byteLength;
    }
    return out;
  }

  function hasNonAscii(bytes) {
    for (let i = 0; i < bytes.length; i++) if (bytes[i] >= 0x80) return true;
    return false;
  }

  // Write a deterministic ZIP preserving exact entry order.
  // Each entry: { name: string, data: Uint8Array, compress?: boolean }
  // Note: OpenRaster requires `mimetype` first with compress=false (method 0 STORE, no extra field),
  // placing "mimetype" at byte 30 and "image/openraster" at byte 38!
  async function writeZip(entries) {
    const prepared = [];
    let localTotal = 0;
    let cdTotal = 0;

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const nameBytes = textEncoder.encode(e.name);
      const rawData = e.data instanceof Uint8Array ? e.data : new Uint8Array(e.data);
      const crc = crc32(rawData);
      const useDeflate = Boolean(e.compress);
      const payload = useDeflate ? await deflateRaw(rawData) : rawData;
      const method = useDeflate ? 8 : 0;
      const flags = hasNonAscii(nameBytes) ? 0x0800 : 0x0000;
      const offset = localTotal;
      localTotal += 30 + nameBytes.length + payload.length;
      cdTotal += 46 + nameBytes.length;
      prepared.push({ nameBytes, rawLen: rawData.length, payload, crc, method, flags, offset });
    }

    const totalLen = localTotal + cdTotal + 22;
    const out = new Uint8Array(totalLen);
    const dv = new DataView(out.buffer);
    let pos = 0;

    // 1. Local file headers + data
    for (let i = 0; i < prepared.length; i++) {
      const p = prepared[i];
      dv.setUint32(pos, 0x04034b50, true);
      dv.setUint16(pos + 4, 20, true);                // version needed: 2.0
      dv.setUint16(pos + 6, p.flags, true);
      dv.setUint16(pos + 8, p.method, true);
      dv.setUint16(pos + 10, FIXED_DOS_TIME, true);
      dv.setUint16(pos + 12, FIXED_DOS_DATE, true);
      dv.setUint32(pos + 14, p.crc, true);
      dv.setUint32(pos + 18, p.payload.length, true);
      dv.setUint32(pos + 22, p.rawLen, true);
      dv.setUint16(pos + 26, p.nameBytes.length, true);
      dv.setUint16(pos + 28, 0, true);                // extra len = 0
      out.set(p.nameBytes, pos + 30);
      out.set(p.payload, pos + 30 + p.nameBytes.length);
      pos += 30 + p.nameBytes.length + p.payload.length;
    }

    // 2. Central directory headers
    const cdOffset = pos;
    for (let i = 0; i < prepared.length; i++) {
      const p = prepared[i];
      dv.setUint32(pos, 0x02014b50, true);
      dv.setUint16(pos + 4, 20, true);                // version made by
      dv.setUint16(pos + 6, 20, true);                // version needed
      dv.setUint16(pos + 8, p.flags, true);
      dv.setUint16(pos + 10, p.method, true);
      dv.setUint16(pos + 12, FIXED_DOS_TIME, true);
      dv.setUint16(pos + 14, FIXED_DOS_DATE, true);
      dv.setUint32(pos + 16, p.crc, true);
      dv.setUint32(pos + 20, p.payload.length, true);
      dv.setUint32(pos + 24, p.rawLen, true);
      dv.setUint16(pos + 28, p.nameBytes.length, true);
      dv.setUint16(pos + 30, 0, true);                // extra len
      dv.setUint16(pos + 32, 0, true);                // comment len
      dv.setUint16(pos + 34, 0, true);                // disk number
      dv.setUint16(pos + 36, 0, true);                // internal attrs
      dv.setUint32(pos + 38, 0, true);                // external attrs
      dv.setUint32(pos + 42, p.offset, true);
      out.set(p.nameBytes, pos + 46);
      pos += 46 + p.nameBytes.length;
    }

    // 3. End of Central Directory (EOCD)
    dv.setUint32(pos, 0x06054b50, true);
    dv.setUint16(pos + 4, 0, true);
    dv.setUint16(pos + 6, 0, true);
    dv.setUint16(pos + 8, prepared.length, true);
    dv.setUint16(pos + 10, prepared.length, true);
    dv.setUint32(pos + 12, cdTotal, true);
    dv.setUint32(pos + 16, cdOffset, true);
    dv.setUint16(pos + 20, 0, true);

    return out;
  }

  // Strictly validate and read a ZIP archive (verifies structure, bounds, and CRC-32 of every entry for OR8!)
  async function readZip(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    if (bytes.length < 22) throw new Error('File is too small to be a valid ZIP / OpenRaster archive.');
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    // Search backwards for End of Central Directory signature (0x06054b50)
    const minSearch = Math.max(0, bytes.length - 65557);
    let eocdPos = -1;
    for (let i = bytes.length - 22; i >= minSearch; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) {
        const commentLen = dv.getUint16(i + 20, true);
        if (i + 22 + commentLen === bytes.length) {
          eocdPos = i;
          break;
        }
      }
    }
    if (eocdPos < 0) throw new Error('Damaged or invalid ZIP archive: End of Central Directory record not found.');

    const entryCount = dv.getUint16(eocdPos + 10, true);
    const cdSize = dv.getUint32(eocdPos + 12, true);
    const cdOffset = dv.getUint32(eocdPos + 16, true);
    if (cdOffset + cdSize > eocdPos) {
      throw new Error('Damaged ZIP archive: Central Directory extends past end of file.');
    }

    const entries = [];
    const byName = new Map();
    let cdPos = cdOffset;

    for (let i = 0; i < entryCount; i++) {
      if (cdPos + 46 > cdOffset + cdSize) {
        throw new Error('Damaged ZIP archive: truncated Central Directory entry.');
      }
      if (dv.getUint32(cdPos, true) !== 0x02014b50) {
        throw new Error('Damaged ZIP archive: invalid Central Directory signature.');
      }
      const method = dv.getUint16(cdPos + 10, true);
      const expectedCrc = dv.getUint32(cdPos + 16, true);
      const compSize = dv.getUint32(cdPos + 20, true);
      const uncompSize = dv.getUint32(cdPos + 24, true);
      const nameLen = dv.getUint16(cdPos + 28, true);
      const extraLen = dv.getUint16(cdPos + 30, true);
      const commentLen = dv.getUint16(cdPos + 32, true);
      const localOffset = dv.getUint32(cdPos + 42, true);

      if (cdPos + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize) {
        throw new Error('Damaged ZIP archive: Central Directory entry overflows bounds.');
      }
      const name = textDecoder.decode(bytes.subarray(cdPos + 46, cdPos + 46 + nameLen));
      cdPos += 46 + nameLen + extraLen + commentLen;

      // Read & verify local file header
      if (localOffset + 30 > cdOffset) {
        throw new Error(`Damaged ZIP archive: local header out of bounds for "${name}".`);
      }
      if (dv.getUint32(localOffset, true) !== 0x04034b50) {
        throw new Error(`Damaged ZIP archive: invalid local header signature for "${name}".`);
      }
      const localNameLen = dv.getUint16(localOffset + 26, true);
      const localExtraLen = dv.getUint16(localOffset + 28, true);
      const dataOffset = localOffset + 30 + localNameLen + localExtraLen;
      if (dataOffset + compSize > cdOffset) {
        throw new Error(`Damaged ZIP archive: truncated data for "${name}".`);
      }

      const compSlice = bytes.subarray(dataOffset, dataOffset + compSize);
      let data;
      if (method === 0) {
        data = new Uint8Array(compSlice);
      } else if (method === 8) {
        data = await inflateRaw(compSlice);
      } else {
        throw new Error(`Unsupported ZIP compression method (${method}) for "${name}".`);
      }

      if (data.length !== uncompSize) {
        throw new Error(`Damaged ZIP archive: size mismatch for "${name}" (expected ${uncompSize}, got ${data.length}).`);
      }
      const actualCrc = crc32(data);
      if (actualCrc !== expectedCrc) {
        throw new Error(`Damaged ZIP archive: CRC mismatch for "${name}" (expected ${expectedCrc.toString(16)}, got ${actualCrc.toString(16)}).`);
      }

      const item = { name, data, method, crc32: actualCrc, localHeaderOffset: localOffset, dataOffset };
      entries.push(item);
      byName.set(name, item);
    }

    return { entries, byName };
  }

  ns.zip = { writeZip, readZip, FIXED_DOS_TIME, FIXED_DOS_DATE };
  if (typeof module === 'object' && module.exports) {
    module.exports = ns.zip;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

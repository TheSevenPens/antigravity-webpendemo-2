(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const { crc32Hex } = ns.crc32;
  const Zip = ns.zip;
  const Png = ns.png;
  const C = ns.compositing;
  const M = ns.mask;

  const PW_NS = 'https://docs.sevenpens.com/ns/pen-web-app/1';
  const PW_VERSION = 1;
  const MIMETYPE_STR = 'image/openraster';

  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder('utf-8', { fatal: true });

  // ==================== BLEND MODE MAPPING (17 Stage 3A modes <-> OpenRaster) ====================
  const MODE_TO_ORA = {
    'normal':      { op: 'svg:src-over',   pw: null },
    'multiply':    { op: 'svg:multiply',   pw: null },
    'screen':      { op: 'svg:screen',     pw: null },
    'overlay':     { op: 'svg:overlay',    pw: null },
    'darken':      { op: 'svg:darken',     pw: null },
    'lighten':     { op: 'svg:lighten',    pw: null },
    'color-dodge': { op: 'svg:color-dodge', pw: null },
    'color-burn':  { op: 'svg:color-burn', pw: null },
    'hard-light':  { op: 'svg:hard-light', pw: null },
    'soft-light':  { op: 'svg:soft-light', pw: null },
    'difference':  { op: 'svg:difference', pw: null },
    'exclusion':   { op: 'svg:difference', pw: 'exclusion' },
    'add':         { op: 'svg:plus',       pw: 'add' },
    'hue':         { op: 'svg:hue',        pw: null },
    'saturation':  { op: 'svg:saturation', pw: null },
    'color':       { op: 'svg:color',      pw: null },
    'luminosity':  { op: 'svg:luminosity', pw: null }
  };

  const ORA_TO_MODE = {
    'svg:src-over':    'normal',
    'svg:multiply':    'multiply',
    'svg:screen':      'screen',
    'svg:overlay':     'overlay',
    'svg:darken':      'darken',
    'svg:lighten':     'lighten',
    'svg:color-dodge': 'color-dodge',
    'svg:color-burn':  'color-burn',
    'svg:hard-light':  'hard-light',
    'svg:soft-light':  'soft-light',
    'svg:difference':  'difference',
    'svg:plus':        'add',
    'svg:hue':         'hue',
    'svg:saturation':  'saturation',
    'svg:color':       'color',
    'svg:luminosity':  'luminosity'
  };

  const KNOWN_PW_ATTRS = new Set([
    'version', 'type', 'data', 'reference', 'pixels', 'pixels-x', 'pixels-y', 'src-crc',
    'mask', 'mask-enabled', 'clip', 'visible', 'blend', 'adjust',
    'color', 'locked', 'alpha-lock', 'collapsed'
  ]);

  // ==================== PURE-JS NAMESPACE-AWARE XML PARSER & SERIALIZER (ZERO DOM!) ====================
  function escapeXmlAttr(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function unescapeXml(str) {
    return String(str).replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, ent) => {
      if (ent === 'amp') return '&';
      if (ent === 'lt') return '<';
      if (ent === 'gt') return '>';
      if (ent === 'quot') return '"';
      if (ent === 'apos') return "'";
      if (ent.startsWith('#x') || ent.startsWith('#X')) return String.fromCodePoint(parseInt(ent.slice(2), 16));
      if (ent.startsWith('#')) return String.fromCodePoint(parseInt(ent.slice(1), 10));
      return '&' + ent + ';';
    });
  }

  function parseXml(xmlStr) {
    const len = xmlStr.length;
    let i = 0;
    // Strip UTF-8 BOM if present
    if (xmlStr.charCodeAt(0) === 0xFEFF) i = 1;

    const stack = [];
    let root = null;

    function skipWs() {
      while (i < len) {
        const c = xmlStr.charCodeAt(i);
        if (c === 32 || c === 9 || c === 10 || c === 13) i++;
        else break;
      }
    }

    function readName() {
      const start = i;
      while (i < len) {
        const c = xmlStr.charCodeAt(i);
        if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) ||
            c === 95 || c === 45 || c === 46 || c === 58 || c >= 0x80) {
          i++;
        } else break;
      }
      return xmlStr.slice(start, i);
    }

    while (i < len) {
      skipWs();
      if (i >= len) break;
      if (xmlStr[i] !== '<') {
        // Text content between tags — skip to next '<'
        const nextLt = xmlStr.indexOf('<', i);
        if (nextLt < 0) break;
        i = nextLt;
        continue;
      }
      // XML Declaration / Processing Instruction <?...?>
      if (xmlStr.startsWith('<?', i)) {
        const end = xmlStr.indexOf('?>', i + 2);
        if (end < 0) throw new Error('Damaged XML: unterminated processing instruction.');
        i = end + 2;
        continue;
      }
      // Comment <!--...-->
      if (xmlStr.startsWith('<!--', i)) {
        const end = xmlStr.indexOf('-->', i + 4);
        if (end < 0) throw new Error('Damaged XML: unterminated comment.');
        i = end + 3;
        continue;
      }
      // Closing tag </name>
      if (xmlStr.startsWith('</', i)) {
        i += 2;
        const closeName = readName();
        skipWs();
        if (xmlStr[i] !== '>') throw new Error(`Damaged XML: expected '>' in closing tag </${closeName}>.`);
        i++;
        if (stack.length === 0) throw new Error(`Damaged XML: unexpected closing tag </${closeName}>.`);
        const top = stack.pop();
        if (top.rawTag !== closeName) {
          throw new Error(`Damaged XML: mismatched closing tag </${closeName}> for <${top.rawTag}>.`);
        }
        continue;
      }

      // Opening tag <name attrs...> or <name attrs.../>
      i++; // consume '<'
      const rawTag = readName();
      if (!rawTag) throw new Error('Damaged XML: empty tag name.');

      const rawAttrs = [];
      let selfClosing = false;
      while (i < len) {
        skipWs();
        if (xmlStr.startsWith('/>', i)) {
          selfClosing = true;
          i += 2;
          break;
        }
        if (xmlStr[i] === '>') {
          i++;
          break;
        }
        const aName = readName();
        if (!aName) throw new Error(`Damaged XML: invalid attribute in <${rawTag}>.`);
        skipWs();
        if (xmlStr[i] !== '=') throw new Error(`Damaged XML: expected '=' after attribute "${aName}".`);
        i++;
        skipWs();
        const quote = xmlStr[i];
        if (quote !== '"' && quote !== "'") throw new Error(`Damaged XML: expected quoted value for "${aName}".`);
        i++;
        const vStart = i;
        const vEnd = xmlStr.indexOf(quote, i);
        if (vEnd < 0) throw new Error(`Damaged XML: unterminated value for "${aName}".`);
        const aVal = unescapeXml(xmlStr.slice(vStart, vEnd));
        i = vEnd + 1;
        rawAttrs.push({ name: aName, value: aVal });
      }

      // Build inherited namespace map
      const parentNs = stack.length > 0 ? stack[stack.length - 1].nsMap : { xml: 'http://www.w3.org/XML/1998/namespace' };
      const nsMap = Object.assign({}, parentNs);
      for (let a = 0; a < rawAttrs.length; a++) {
        const ra = rawAttrs[a];
        if (ra.name === 'xmlns') nsMap[''] = ra.value;
        else if (ra.name.startsWith('xmlns:')) nsMap[ra.name.slice(6)] = ra.value;
      }

      // Resolve each attribute into { ns, local, value, rawName }
      const attrs = [];
      for (let a = 0; a < rawAttrs.length; a++) {
        const ra = rawAttrs[a];
        if (ra.name === 'xmlns' || ra.name.startsWith('xmlns:')) continue;
        const colon = ra.name.indexOf(':');
        if (colon >= 0) {
          const pfx = ra.name.slice(0, colon);
          const local = ra.name.slice(colon + 1);
          attrs.push({ ns: nsMap[pfx] || '', local, value: ra.value, rawName: ra.name });
        } else {
          attrs.push({ ns: '', local: ra.name, value: ra.value, rawName: ra.name });
        }
      }

      const tColon = rawTag.indexOf(':');
      const localTag = tColon >= 0 ? rawTag.slice(tColon + 1) : rawTag;
      const node = { rawTag, tag: localTag, nsMap, attrs, children: [] };

      if (stack.length > 0) stack[stack.length - 1].children.push(node);
      else if (!root) root = node;
      else throw new Error('Damaged XML: multiple root elements.');

      if (!selfClosing) stack.push(node);
    }

    if (stack.length > 0) {
      throw new Error(`Damaged XML: unclosed tag <${stack[stack.length - 1].rawTag}>.`);
    }
    if (!root) throw new Error('Damaged XML: empty document.');
    return root;
  }

  function getAttr(el, localName) {
    for (let i = 0; i < el.attrs.length; i++) {
      if (el.attrs[i].ns === '' && el.attrs[i].local === localName) return el.attrs[i].value;
    }
    return null;
  }

  function getAttrNS(el, uri, localName) {
    for (let i = 0; i < el.attrs.length; i++) {
      if (el.attrs[i].ns === uri && el.attrs[i].local === localName) return el.attrs[i].value;
    }
    return null;
  }

  function getAllAttrsNS(el, uri) {
    const out = [];
    for (let i = 0; i < el.attrs.length; i++) {
      if (el.attrs[i].ns === uri) out.push({ local: el.attrs[i].local, value: el.attrs[i].value });
    }
    return out;
  }

  function rgbToHex(c) {
    const h = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return '#' + h(c.r) + h(c.g) + h(c.b);
  }

  function parseHexColor(str) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(str || '').trim());
    if (!m) return { r: 255, g: 255, b: 255 };
    const v = parseInt(m[1], 16);
    return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
  }

  function formatNum(n) {
    const rounded = Math.round(n * 10000) / 10000;
    return String(Object.is(rounded, -0) ? 0 : rounded);
  }

  // Deterministic JSON for adjustment parameters (fixed key order!)
  function serializeAdjustJson(node) {
    const p = node.params || {};
    if (node.adjustType === 'invert') return JSON.stringify({ kind: 'invert' });
    if (node.adjustType === 'hsl') {
      return JSON.stringify({
        kind: 'hsl',
        hue: p.hue || 0,
        saturation: p.saturation || 0,
        lightness: p.lightness || 0
      });
    }
    if (node.adjustType === 'levels') {
      return JSON.stringify({
        kind: 'levels',
        inBlack: p.inBlack !== undefined ? p.inBlack : 0,
        inWhite: p.inWhite !== undefined ? p.inWhite : 1,
        gamma: p.gamma !== undefined ? p.gamma : 1,
        outBlack: p.outBlack !== undefined ? p.outBlack : 0,
        outWhite: p.outWhite !== undefined ? p.outWhite : 1
      });
    }
    return JSON.stringify({ kind: node.adjustType || 'invert' });
  }

  // ==================== FALLBACK COVERAGE COMPUTATION FOR CLIPPED/MASKED LAYERS (OR3) ====================
  // Computes exact base coverage per pixel (baseAlpha * baseMask, NOT base opacity — Page 6 & Page 15!)
  function computeBaseCoverage(doc, baseNode) {
    const w = doc.width, h = doc.height, n = w * h;
    const cov = new Float32Array(n);
    const inv255 = 1 / 255;

    if (baseNode.kind === 'layer') {
      const lp = baseNode.pixels;
      const mask = (baseNode.mask && baseNode.mask.enabled) ? baseNode.mask.data : null;
      for (let i = 0; i < n; i++) {
        const a = lp[i * 4 + 3] * inv255;
        cov[i] = mask ? a * (mask[i] * inv255) : a;
      }
      return cov;
    }

    if (baseNode.kind === 'group' && baseNode.isolated) {
      // Composite the isolated group's children over transparent using a temporary CompositingDocument
      const tmp = new C.CompositingDocument(w, h, { initialLayers: 0, paperVisible: false });
      tmp._cacheEnabled = false;
      tmp.rootChildren = baseNode.children;
      tmp.invalidateStructure();
      const img = { width: w, height: h, data: new Uint8ClampedArray(n * 4) };
      // Composite in 256px chunks to reuse work buffers cleanly
      const CH = 256;
      const chunkImg = { width: CH, height: CH, data: new Uint8ClampedArray(CH * CH * 4) };
      const mask = (baseNode.mask && baseNode.mask.enabled) ? baseNode.mask.data : null;
      for (let ty = 0; ty < h; ty += CH) {
        const bh = Math.min(CH, h - ty);
        for (let tx = 0; tx < w; tx += CH) {
          const bw = Math.min(CH, w - tx);
          tmp.composeToImageData(chunkImg, tx, ty, bw, bh, false, true);
          for (let row = 0; row < bh; row++) {
            const dstRow = (ty + row) * w + tx;
            const srcRow = row * CH;
            for (let col = 0; col < bw; col++) {
              const a = chunkImg.data[(srcRow + col) * 4 + 3] * inv255;
              const idx = dstRow + col;
              cov[idx] = mask ? a * (mask[idx] * inv255) : a;
            }
          }
        }
      }
      tmp.rootChildren = [];
      return cov;
    }
    return cov;
  }

  function buildFallbackPremulPixels(layerNode, baseCoverage) {
    const src = layerNode.pixels;
    const n = layerNode.width * layerNode.height;
    const out = new Uint8ClampedArray(n * 4);
    const mask = (layerNode.mask && layerNode.mask.enabled) ? layerNode.mask.data : null;
    const inv255 = 1 / 255;

    for (let i = 0, o = 0; i < n; i++, o += 4) {
      const sa = src[o + 3];
      if (sa === 0) continue;
      let mul = 1;
      if (mask) mul *= mask[i] * inv255;
      if (baseCoverage) mul *= baseCoverage[i];
      if (mul <= 0) continue;
      if (mul >= 0.9999) {
        out[o] = src[o]; out[o + 1] = src[o + 1]; out[o + 2] = src[o + 2]; out[o + 3] = sa;
      } else {
        out[o] = Math.round(src[o] * mul);
        out[o + 1] = Math.round(src[o + 1] * mul);
        out[o + 2] = Math.round(src[o + 2] * mul);
        out[o + 3] = Math.round(sa * mul);
      }
    }
    return out;
  }

  function computeSubtreeRevisionKey(node) {
    if (!node) return '0';
    if (node.kind === 'layer') {
      const mRev = node.mask ? `${node.mask.enabled ? 1 : 0}:${node.mask.rev || 0}` : '0';
      return `L:${node.id}:${node.pixelRev || 0}:${mRev}:${node.visible ? 1 : 0}`;
    }
    if (node.kind === 'group') {
      const mRev = node.mask ? `${node.mask.enabled ? 1 : 0}:${node.mask.rev || 0}` : '0';
      const kids = node.children.map(computeSubtreeRevisionKey).join(',');
      return `G:${node.id}:${node.visible ? 1 : 0}:${node.isolated ? 1 : 0}:${mRev}:[${kids}]`;
    }
    return `A:${node.id}:${node.visible ? 1 : 0}`;
  }

  // ==================== WRITE OPENRASTER (.ora) ====================
  // options: { encodeCache?: Map, encodeLayerFn?: async (premul, w, h) => { png, x, y, w, h, empty },
  //            encodeMaskFn?: async (data, w, h) => Uint8Array, onProgress?: (fraction) => void }
  async function writeOra(doc, options) {
    const opts = options || {};
    const cache = opts.encodeCache instanceof Map ? opts.encodeCache : null;
    const encodeCropped = opts.encodeLayerFn || Png.encodeCroppedPremulLayer;
    const encodeMask = opts.encodeMaskFn || ((data, w, h) => Png.encodePng(w, h, data, 0));
    const encodeRgba = opts.encodeRgbaFn || ((data, w, h) => Png.encodePng(w, h, data, 6));
    const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;

    const stats = {
      encodedLayers: 0,
      reusedLayers: 0,
      encodedMasks: 0,
      reusedMasks: 0,
      encodedFallbacks: 0,
      reusedFallbacks: 0
    };

    const dataEntries = []; // { name, data }
    const usedNames = new Set();
    let seq = 1;
    function nextDataName(prefix, ext) {
      let name;
      do { name = `data/${prefix}-${seq++}.${ext || 'png'}`; } while (usedNames.has(name));
      usedNames.add(name);
      return name;
    }

    // Count total nodes for progress reporting
    let totalWork = 2; // mergedimage + thumbnail
    function countNodes(list) {
      for (let i = 0; i < list.length; i++) {
        totalWork++;
        if (list[i].kind === 'group') countNodes(list[i].children);
      }
    }
    countNodes(doc.rootChildren);
    let doneWork = 0;
    function tickProgress() {
      doneWork++;
      if (onProgress) onProgress(Math.min(0.95, doneWork / Math.max(1, totalWork)));
    }

    async function getEncodedLayer(node) {
      const key = `layer:${node.id}:${node.pixelRev || 0}:${node.width}x${node.height}`;
      if (cache && cache.has(key)) {
        stats.reusedLayers++;
        return cache.get(key);
      }
      const enc = await encodeCropped(node.pixels, node.width, node.height);
      stats.encodedLayers++;
      if (cache) cache.set(key, enc);
      return enc;
    }

    async function getEncodedMask(node) {
      const m = node.mask;
      const key = `mask:${node.id}:${m.rev || 0}:${m.width}x${m.height}`;
      if (cache && cache.has(key)) {
        stats.reusedMasks++;
        return cache.get(key);
      }
      const png = await encodeMask(m.data, m.width, m.height);
      stats.encodedMasks++;
      if (cache) cache.set(key, png);
      return png;
    }

    async function getEncodedFallback(node, baseNode, hasBaseCov, sharedBounds) {
      const mKey = (node.mask && node.mask.enabled) ? `${node.mask.rev || 0}` : 'none';
      const bKey = (hasBaseCov && baseNode) ? computeSubtreeRevisionKey(baseNode) : 'none';
      const boxKey = sharedBounds ? `${sharedBounds.empty ? 'E' : `${sharedBounds.x},${sharedBounds.y},${sharedBounds.w},${sharedBounds.h}`}` : 'auto';
      const key = `fb:${node.id}:${node.pixelRev || 0}:m=${mKey}:b=${bKey}:box=${boxKey}`;
      if (cache && cache.has(key)) {
        stats.reusedFallbacks++;
        return cache.get(key);
      }
      const baseCov = (hasBaseCov && baseNode) ? computeBaseCoverage(doc, baseNode) : null;
      const fbPremul = buildFallbackPremulPixels(node, baseCov);
      const enc = await encodeCropped(fbPremul, node.width, node.height, sharedBounds);
      stats.encodedFallbacks++;
      if (cache) cache.set(key, enc);
      return enc;
    }

    const xmlLines = [];
    xmlLines.push('<?xml version="1.0" encoding="UTF-8"?>');
    xmlLines.push(`<image version="0.0.6" w="${doc.width}" h="${doc.height}" xmlns:pw="${PW_NS}" pw:version="${PW_VERSION}">`);
    xmlLines.push('  <stack>');

    async function serializeList(list, indent) {
      // Pre-compute clipping base for each index in bottom-to-top order
      const baseForIndex = new Array(list.length).fill(null);
      const baseHiddenForIndex = new Array(list.length).fill(false);
      let curBase = null;
      let curBaseHidden = false;
      for (let i = 0; i < list.length; i++) {
        const nd = list[i];
        const canBeBase = nd.kind === 'layer' || (nd.kind === 'group' && nd.isolated);
        if (!nd.clipped) {
          curBase = canBeBase ? nd : null;
          curBaseHidden = canBeBase ? !nd.visible : true;
        } else {
          baseForIndex[i] = curBase;
          baseHiddenForIndex[i] = !curBase || curBaseHidden;
        }
      }

      // OpenRaster writes TOP child first (reverse of internal bottom-to-top list!)
      for (let i = list.length - 1; i >= 0; i--) {
        const node = list[i];
        const pad = ' '.repeat(indent);

        if (node.kind === 'group') {
          const modeInfo = MODE_TO_ORA[node.blendMode || 'normal'] || MODE_TO_ORA.normal;
          const attrs = [
            `name="${escapeXmlAttr(node.name)}"`,
            `visibility="${node.visible ? 'visible' : 'hidden'}"`,
            `opacity="${formatNum(node.opacity)}"`,
            `composite-op="${modeInfo.op}"`,
            `isolation="${node.isolated ? 'isolate' : 'auto'}"`
          ];
          if (modeInfo.pw) attrs.push(`pw:blend="${modeInfo.pw}"`);
          if (node.clipped) attrs.push('pw:clip="true"');
          if (node.locked) attrs.push('pw:locked="true"');
          if (node.collapsed) attrs.push('pw:collapsed="true"');
          if (node.mask) {
            const maskPath = nextDataName('mask', 'png');
            const maskPng = await getEncodedMask(node);
            dataEntries.push({ name: maskPath, data: maskPng });
            attrs.push(`pw:mask="${maskPath}"`);
            if (!node.mask.enabled) attrs.push('pw:mask-enabled="false"');
          }
          if (node.unknownPwAttrs) {
            for (let u = 0; u < node.unknownPwAttrs.length; u++) {
              attrs.push(`pw:${node.unknownPwAttrs[u].local}="${escapeXmlAttr(node.unknownPwAttrs[u].value)}"`);
            }
          }
          xmlLines.push(`${pad}<stack ${attrs.join(' ')}>`);
          await serializeList(node.children, indent + 2);
          xmlLines.push(`${pad}</stack>`);
          tickProgress();
          continue;
        }

        if (node.kind === 'adjustment') {
          const emptyPath = nextDataName('empty', 'png');
          const emptyPng = await encodeRgba(new Uint8Array(4), 1, 1);
          dataEntries.push({ name: emptyPath, data: emptyPng });
          const attrs = [
            `name="${escapeXmlAttr(node.name)}"`,
            `visibility="${node.visible ? 'visible' : 'hidden'}"`,
            `opacity="${formatNum(node.opacity)}"`,
            `x="0"`,
            `y="0"`,
            `src="${emptyPath}"`,
            `pw:type="adjustment"`,
            `pw:adjust="${escapeXmlAttr(serializeAdjustJson(node))}"`
          ];
          if (node.clipped) attrs.push('pw:clip="true"');
          if (node.locked) attrs.push('pw:locked="true"');
          if (node.mask) {
            const maskPath = nextDataName('mask', 'png');
            const maskPng = await getEncodedMask(node);
            dataEntries.push({ name: maskPath, data: maskPng });
            attrs.push(`pw:mask="${maskPath}"`);
            if (!node.mask.enabled) attrs.push('pw:mask-enabled="false"');
          }
          if (node.unknownPwAttrs) {
            for (let u = 0; u < node.unknownPwAttrs.length; u++) {
              attrs.push(`pw:${node.unknownPwAttrs[u].local}="${escapeXmlAttr(node.unknownPwAttrs[u].value)}"`);
            }
          }
          xmlLines.push(`${pad}<layer ${attrs.join(' ')}/>`);
          tickProgress();
          continue;
        }

        // Unknown newer-version layer type (e.g. pw:type="vector" in 4B, or future types in 5A/5B) — preserve EVERY pw:* attribute & data file byte-for-byte + up-to-date pw:src-crc! (OR5, OR9)
        if (node.unknownType) {
          const ut = node.unknownType;
          const modeInfo = MODE_TO_ORA[node.blendMode || 'normal'] || MODE_TO_ORA.normal;
          const srcEnc = await getEncodedLayer(node);
          const srcPath = nextDataName('layer', 'png');
          const srcCrc = crc32Hex(srcEnc.png);
          dataEntries.push({ name: srcPath, data: srcEnc.png });
          const attrs = [
            `name="${escapeXmlAttr(node.name)}"`,
            `visibility="${node.visible ? 'visible' : 'hidden'}"`,
            `opacity="${formatNum(node.opacity)}"`,
            `composite-op="${modeInfo.op}"`,
            `x="${srcEnc.x}"`,
            `y="${srcEnc.y}"`,
            `src="${srcPath}"`,
            `pw:src-crc="${srcCrc}"`,
            `pw:type="${escapeXmlAttr(ut.type)}"`
          ];
          if (modeInfo.pw) attrs.push(`pw:blend="${modeInfo.pw}"`);
          if (node.clipped) attrs.push('pw:clip="true"');
          if (node.mask) {
            const maskPath = nextDataName('mask', 'png');
            const maskPng = await getEncodedMask(node);
            dataEntries.push({ name: maskPath, data: maskPng });
            attrs.push(`pw:mask="${maskPath}"`);
            if (!node.mask.enabled) attrs.push('pw:mask-enabled="false"');
          }
          // Preserve every unknown pw:* attribute & any referenced files byte-for-byte!
          for (let u = 0; u < ut.attrs.length; u++) {
            const ua = ut.attrs[u];
            if (ua.local === 'type' || ua.local === 'src-crc') continue;
            if (ut.files && ut.files[ua.local]) {
              const fObj = ut.files[ua.local];
              const ext = (fObj.ext || 'bin');
              const outPath = nextDataName(ut.type || 'ext', ext);
              dataEntries.push({ name: outPath, data: fObj.bytes }); // EXACT raw bytes!
              attrs.push(`pw:${ua.local}="${outPath}"`);
            } else {
              attrs.push(`pw:${ua.local}="${escapeXmlAttr(ua.value)}"`);
            }
          }
          xmlLines.push(`${pad}<layer ${attrs.join(' ')}/>`);
          tickProgress();
          continue;
        }

        // Native vector layer (Stage 5A+): pw:type="vector", pw:data="data/vector-N.json", src="data/layer-M.png", pw:src-crc (Page 15 & 17!)
        if (node.isVector && ns.vectorBezier) {
          const modeInfo = MODE_TO_ORA[node.blendMode || 'normal'] || MODE_TO_ORA.normal;
          const hasActiveMask = Boolean(node.mask && node.mask.enabled);
          const isClipped = Boolean(node.clipped);
          const needsFallback = hasActiveMask || isClipped;
          const baseNode = isClipped ? baseForIndex[i] : null;
          const baseHidden = isClipped ? baseHiddenForIndex[i] : false;

          let srcEnc;
          let oraVis = node.visible ? 'visible' : 'hidden';
          let pwVis = null;
          if (needsFallback) {
            if (isClipped && baseHidden) {
              oraVis = 'hidden';
              pwVis = node.visible ? 'visible' : 'hidden';
            }
            const layerEnc = await getEncodedLayer(node);
            const sharedBox = { x: layerEnc.x, y: layerEnc.y, w: layerEnc.w, h: layerEnc.h, empty: layerEnc.empty };
            srcEnc = await getEncodedFallback(node, baseNode, isClipped && !baseHidden, sharedBox);
          } else {
            srcEnc = await getEncodedLayer(node);
          }

          const srcPath = nextDataName('layer', 'png');
          const srcCrc = crc32Hex(srcEnc.png);
          dataEntries.push({ name: srcPath, data: srcEnc.png });

          const vecPath = nextDataName('vector', 'json');
          const vecJsonBytes = textEncoder.encode(ns.vectorBezier.serializeVectorData(node.strokes || []));
          dataEntries.push({ name: vecPath, data: vecJsonBytes });

          const attrs = [
            `name="${escapeXmlAttr(node.name)}"`,
            `visibility="${oraVis}"`,
            `opacity="${formatNum(node.opacity)}"`,
            `composite-op="${modeInfo.op}"`,
            `x="${srcEnc.x}"`,
            `y="${srcEnc.y}"`,
            `src="${srcPath}"`,
            `pw:type="vector"`,
            `pw:data="${vecPath}"`,
            `pw:src-crc="${srcCrc}"`
          ];
          if (modeInfo.pw) attrs.push(`pw:blend="${modeInfo.pw}"`);
          if (isClipped) attrs.push('pw:clip="true"');
          if (pwVis !== null) attrs.push(`pw:visible="${pwVis}"`);
          if (node.locked) attrs.push('pw:locked="true"');
          if (node.alphaLock) attrs.push('pw:alpha-lock="true"');
          if (node.reference) attrs.push('pw:reference="true"');
          if (node.mask) {
            const maskPath = nextDataName('mask', 'png');
            const maskPng = await getEncodedMask(node);
            dataEntries.push({ name: maskPath, data: maskPng });
            attrs.push(`pw:mask="${maskPath}"`);
            if (!node.mask.enabled) attrs.push('pw:mask-enabled="false"');
          }
          if (node.unknownPwAttrs) {
            for (let u = 0; u < node.unknownPwAttrs.length; u++) {
              attrs.push(`pw:${node.unknownPwAttrs[u].local}="${escapeXmlAttr(node.unknownPwAttrs[u].value)}"`);
            }
          }
          xmlLines.push(`${pad}<layer ${attrs.join(' ')}/>`);
          tickProgress();
          continue;
        }

        // Standard paint layer
        const modeInfo = MODE_TO_ORA[node.blendMode || 'normal'] || MODE_TO_ORA.normal;
        const hasActiveMask = Boolean(node.mask && node.mask.enabled);
        const isClipped = Boolean(node.clipped);
        const needsFallback = hasActiveMask || isClipped;

        const baseNode = isClipped ? baseForIndex[i] : null;
        const baseHidden = isClipped ? baseHiddenForIndex[i] : false;

        let srcEnc, pixelsEnc = null, srcCrc = null;
        let oraVis = node.visible ? 'visible' : 'hidden';
        let pwVis = null;

        if (needsFallback) {
          if (isClipped && baseHidden) {
            // Base is hidden or absent: other apps should see it hidden; preserve our own visibility flag in pw:visible!
            oraVis = 'hidden';
            pwVis = node.visible ? 'visible' : 'hidden';
          }
          // PR #101: Crop BOTH copies (fallback src & pw:pixels) to the SAME box (layer's own painted bounds) so x & y place both!
          pixelsEnc = await getEncodedLayer(node);
          const sharedBox = { x: pixelsEnc.x, y: pixelsEnc.y, w: pixelsEnc.w, h: pixelsEnc.h, empty: pixelsEnc.empty };
          srcEnc = await getEncodedFallback(node, baseNode, isClipped && !baseHidden, sharedBox);
          srcCrc = crc32Hex(srcEnc.png);
        } else {
          srcEnc = await getEncodedLayer(node);
        }

        const srcPath = nextDataName('layer', 'png');
        dataEntries.push({ name: srcPath, data: srcEnc.png });

        const attrs = [
          `name="${escapeXmlAttr(node.name)}"`,
          `visibility="${oraVis}"`,
          `opacity="${formatNum(node.opacity)}"`,
          `composite-op="${modeInfo.op}"`,
          `x="${srcEnc.x}"`,
          `y="${srcEnc.y}"`,
          `src="${srcPath}"`
        ];
        if (modeInfo.pw) attrs.push(`pw:blend="${modeInfo.pw}"`);
        if (pixelsEnc) {
          const pixPath = nextDataName('pixels', 'png');
          dataEntries.push({ name: pixPath, data: pixelsEnc.png });
          attrs.push(`pw:pixels="${pixPath}"`);
          attrs.push(`pw:src-crc="${srcCrc}"`);
        }
        if (isClipped) attrs.push('pw:clip="true"');
        if (pwVis !== null) attrs.push(`pw:visible="${pwVis}"`);
        if (node.locked) attrs.push('pw:locked="true"');
        if (node.alphaLock) attrs.push('pw:alpha-lock="true"');
        if (node.reference) attrs.push('pw:reference="true"');
        if (node.mask) {
          const maskPath = nextDataName('mask', 'png');
          const maskPng = await getEncodedMask(node);
          dataEntries.push({ name: maskPath, data: maskPng });
          attrs.push(`pw:mask="${maskPath}"`);
          if (!node.mask.enabled) attrs.push('pw:mask-enabled="false"');
        }
        if (node.unknownPwAttrs) {
          for (let u = 0; u < node.unknownPwAttrs.length; u++) {
            attrs.push(`pw:${node.unknownPwAttrs[u].local}="${escapeXmlAttr(node.unknownPwAttrs[u].value)}"`);
          }
        }
        xmlLines.push(`${pad}<layer ${attrs.join(' ')}/>`);
        tickProgress();
      }
    }

    await serializeList(doc.rootChildren, 4);

    // Paper layer at the very bottom of the root stack (Page 15)
    const paperPath = nextDataName('paper', 'png');
    const paperColor = doc.paperColor || { r: 255, g: 255, b: 255 };
    const paperKey = `paper:${doc.width}x${doc.height}:${paperColor.r},${paperColor.g},${paperColor.b}`;
    let paperPng;
    if (cache && cache.has(paperKey)) {
      paperPng = cache.get(paperKey);
    } else {
      const pBuf = new Uint8Array(doc.width * doc.height * 4);
      const p32 = new Uint32Array(pBuf.buffer);
      const word = ((255 << 24) | (paperColor.b << 16) | (paperColor.g << 8) | paperColor.r) >>> 0;
      p32.fill(word);
      paperPng = await encodeRgba(pBuf, doc.width, doc.height);
      if (cache) cache.set(paperKey, paperPng);
    }
    dataEntries.push({ name: paperPath, data: paperPng });
    xmlLines.push(`    <layer name="Paper" visibility="${doc.paperVisible ? 'visible' : 'hidden'}" opacity="1" composite-op="svg:src-over" x="0" y="0" src="${paperPath}" pw:type="paper" pw:color="${rgbToHex(paperColor)}"/>`);
    xmlLines.push('  </stack>');
    xmlLines.push('</image>');

    const stackXmlBytes = textEncoder.encode(xmlLines.join('\n') + '\n');

    // Merged composite image (exact picture this app shows!)
    const mergedRgba = new Uint8ClampedArray(doc.width * doc.height * 4);
    const CH = 256;
    const chunkImg = { width: CH, height: CH, data: new Uint8ClampedArray(CH * CH * 4) };
    for (let ty = 0; ty < doc.height; ty += CH) {
      const bh = Math.min(CH, doc.height - ty);
      for (let tx = 0; tx < doc.width; tx += CH) {
        const bw = Math.min(CH, doc.width - tx);
        doc.composeToImageData(chunkImg, tx, ty, bw, bh, doc.paperVisible, true);
        for (let row = 0; row < bh; row++) {
          const sOff = row * CH * 4;
          const dOff = ((ty + row) * doc.width + tx) * 4;
          mergedRgba.set(chunkImg.data.subarray(sOff, sOff + bw * 4), dOff);
        }
      }
    }
    const mergedPng = await encodeRgba(mergedRgba, doc.width, doc.height);
    tickProgress();

    // Thumbnail (max 256 px on longer side, aspect-preserving, NOT referenced from stack.xml)
    const thumb = Png.downscaleRgbaForThumbnail(mergedRgba, doc.width, doc.height, 256);
    const thumbPng = await encodeRgba(thumb.rgba, thumb.width, thumb.height);
    tickProgress();

    // Assemble ZIP in exact deterministic OpenRaster order:
    // 1. mimetype (FIRST, STORE uncompressed!)
    // 2. stack.xml
    // 3. data/... (every file referenced from stack.xml)
    // 4. mergedimage.png
    // 5. Thumbnails/thumbnail.png
    const zipEntries = [
      { name: 'mimetype', data: textEncoder.encode(MIMETYPE_STR), compress: false },
      { name: 'stack.xml', data: stackXmlBytes, compress: false }
    ];
    for (let i = 0; i < dataEntries.length; i++) {
      zipEntries.push({ name: dataEntries[i].name, data: dataEntries[i].data, compress: false });
    }
    zipEntries.push({ name: 'mergedimage.png', data: mergedPng, compress: false });
    zipEntries.push({ name: 'Thumbnails/thumbnail.png', data: thumbPng, compress: false });

    const bytes = await Zip.writeZip(zipEntries);
    if (onProgress) onProgress(1);
    return { bytes, stats, thumbnailPng: thumbPng };
  }

  // ==================== READ OPENRASTER (.ora) ====================
  // options: { ignoreExtensions?: boolean, maxDim?: number }
  // Returns { doc, warnings, pwVersion, mergedPng, thumbnailPng }
  async function readOra(inputBytes, options) {
    const opts = options || {};
    const ignoreExt = Boolean(opts.ignoreExtensions);
    const maxDim = opts.maxDim || 16384;
    const warnings = [];

    const zip = await Zip.readZip(inputBytes);
    if (zip.entries.length === 0) {
      throw new Error('Damaged OpenRaster file: archive is empty.');
    }

    // Verify mimetype entry
    const mimeEntry = zip.byName.get('mimetype');
    if (!mimeEntry) {
      throw new Error('Invalid OpenRaster file: missing "mimetype" entry.');
    }
    const mimeText = textDecoder.decode(mimeEntry.data).trim();
    if (mimeText !== MIMETYPE_STR) {
      throw new Error(`Invalid OpenRaster file: unexpected mimetype "${mimeText}".`);
    }

    const stackEntry = zip.byName.get('stack.xml');
    if (!stackEntry) {
      throw new Error('Damaged OpenRaster file: missing "stack.xml".');
    }

    let xmlText;
    try {
      xmlText = textDecoder.decode(stackEntry.data);
    } catch (_) {
      throw new Error('Damaged OpenRaster file: "stack.xml" is not valid UTF-8.');
    }
    const rootEl = parseXml(xmlText);
    if (rootEl.tag !== 'image') {
      throw new Error(`Damaged OpenRaster file: root element must be <image>, got <${rootEl.tag}>.`);
    }

    const docW = parseInt(getAttr(rootEl, 'w'), 10);
    const docH = parseInt(getAttr(rootEl, 'h'), 10);
    if (!Number.isInteger(docW) || !Number.isInteger(docH) || docW < 1 || docH < 1 || docW > maxDim || docH > maxDim) {
      throw new Error(`Invalid OpenRaster dimensions: ${docW} × ${docH}.`);
    }

    const pwVerStr = ignoreExt ? null : getAttrNS(rootEl, PW_NS, 'version');
    const pwVersion = pwVerStr !== null ? parseInt(pwVerStr, 10) : 0;
    if (!ignoreExt && pwVersion > PW_VERSION) {
      warnings.push(`This file was created by a newer format version (v${pwVersion}; this app supports v${PW_VERSION}). Unknown layers will be kept locked and preserved on save.`);
    }

    const rootStack = rootEl.children.find(c => c.tag === 'stack');
    if (!rootStack) {
      throw new Error('Damaged OpenRaster file: <image> contains no <stack>.');
    }

    // Require entry & decode PNG cleanly before building document (OR8: never open half a document!)
    async function requireEntry(path) {
      const e = zip.byName.get(path);
      if (!e) throw new Error(`Damaged OpenRaster file: missing referenced file "${path}".`);
      return e;
    }

    function blitStraightToPremulCanvas(decoded, ox, oy, canvasW, canvasH, layerName) {
      const out = new Uint8ClampedArray(canvasW * canvasH * 4);
      const src = decoded.rgba;
      const sw = decoded.width, sh = decoded.height;
      let clippedNonEmpty = 0;

      for (let sy = 0; sy < sh; sy++) {
        const dy = oy + sy;
        const yOut = dy < 0 || dy >= canvasH;
        for (let sx = 0; sx < sw; sx++) {
          const sOff = (sy * sw + sx) * 4;
          const a = src[sOff + 3];
          if (a === 0) continue;
          const dx = ox + sx;
          if (yOut || dx < 0 || dx >= canvasW) {
            clippedNonEmpty++;
            continue;
          }
          const dOff = (dy * canvasW + dx) * 4;
          if (a === 255) {
            out[dOff] = src[sOff]; out[dOff + 1] = src[sOff + 1]; out[dOff + 2] = src[sOff + 2]; out[dOff + 3] = 255;
          } else {
            out[dOff] = Png.straightToPremulByte(src[sOff], a);
            out[dOff + 1] = Png.straightToPremulByte(src[sOff + 1], a);
            out[dOff + 2] = Png.straightToPremulByte(src[sOff + 2], a);
            out[dOff + 3] = a;
          }
        }
      }
      if (clippedNonEmpty > 0) {
        warnings.push(`Layer "${layerName}" had ${clippedNonEmpty} pixel${clippedNonEmpty === 1 ? '' : 's'} outside the canvas (${canvasW}×${canvasH}) that were cut off.`);
      }
      return out;
    }

    function resolveBlendMode(el, layerName) {
      const pwBlend = ignoreExt ? null : getAttrNS(el, PW_NS, 'blend');
      if (pwBlend && MODE_TO_ORA[pwBlend]) return pwBlend;
      const compOp = getAttr(el, 'composite-op') || 'svg:src-over';
      if (ORA_TO_MODE[compOp]) return ORA_TO_MODE[compOp];
      warnings.push(`Layer "${layerName}" uses unsupported blend mode "${compOp}"; shown as Normal.`);
      return 'normal';
    }

    async function loadMaskIfPresent(el) {
      if (ignoreExt) return null;
      const maskPath = getAttrNS(el, PW_NS, 'mask');
      if (!maskPath) return null;
      const entry = await requireEntry(maskPath);
      const dec = await Png.decodePng(entry.data);
      const gm = new M.GrayMask(docW, docH, 255);
      const enabledAttr = getAttrNS(el, PW_NS, 'mask-enabled');
      gm.enabled = enabledAttr !== 'false';
      const srcGray = dec.gray;
      const cw = Math.min(docW, dec.width);
      const ch = Math.min(docH, dec.height);
      for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) {
          gm.data[y * docW + x] = srcGray ? srcGray[y * dec.width + x] : dec.rgba[(y * dec.width + x) * 4];
        }
      }
      return gm;
    }

    function captureUnknownPwAttrs(el) {
      if (ignoreExt) return null;
      const all = getAllAttrsNS(el, PW_NS);
      const unknown = all.filter(a => !KNOWN_PW_ATTRS.has(a.local));
      return unknown.length > 0 ? unknown : null;
    }

    let foundPaper = false;
    let paperVisible = false;
    let paperColor = { r: 255, g: 255, b: 255 };

    async function parseStackChildren(stackEl, parentId) {
      // OpenRaster lists TOP first -> iterate backwards to build internal BOTTOM-TO-TOP list! (OR4)
      const out = [];
      for (let idx = stackEl.children.length - 1; idx >= 0; idx--) {
        const child = stackEl.children[idx];

        if (child.tag === 'stack') {
          const name = getAttr(child, 'name') || 'Group';
          const isoAttr = getAttr(child, 'isolation');
          const isolated = isoAttr !== 'auto';
          const grp = C.createGroupNode(name, isolated);
          grp.parentId = parentId;
          grp.visible = getAttr(child, 'visibility') !== 'hidden';
          const opVal = parseFloat(getAttr(child, 'opacity'));
          grp.opacity = Number.isFinite(opVal) ? Math.max(0, Math.min(1, opVal)) : 1;
          grp.blendMode = resolveBlendMode(child, name);
          if (!ignoreExt) {
            grp.clipped = getAttrNS(child, PW_NS, 'clip') === 'true';
            grp.locked = getAttrNS(child, PW_NS, 'locked') === 'true';
            grp.collapsed = getAttrNS(child, PW_NS, 'collapsed') === 'true';
            grp.mask = await loadMaskIfPresent(child);
            grp.unknownPwAttrs = captureUnknownPwAttrs(child);
          }
          grp.children = await parseStackChildren(child, grp.id);
          out.push(grp);
          continue;
        }

        if (child.tag === 'layer') {
          const name = getAttr(child, 'name') || 'Layer';
          const srcPath = getAttr(child, 'src');
          if (!srcPath) throw new Error(`Damaged OpenRaster file: layer "${name}" is missing "src".`);
          const srcEntry = await requireEntry(srcPath);
          const pwType = ignoreExt ? null : getAttrNS(child, PW_NS, 'type');

          // 1. Paper layer (in pw: namespace)
          if (pwType === 'paper' && parentId === null) {
            foundPaper = true;
            paperVisible = getAttr(child, 'visibility') !== 'hidden';
            const colStr = getAttrNS(child, PW_NS, 'color');
            paperColor = colStr ? parseHexColor(colStr) : { r: 255, g: 255, b: 255 };
            // Still verify PNG integrity of paper src!
            await Png.decodePng(srcEntry.data);
            continue;
          }

          // 2. Adjustment layer (in pw: namespace)
          if (pwType === 'adjustment') {
            await Png.decodePng(srcEntry.data); // verify integrity
            const adjJsonStr = getAttrNS(child, PW_NS, 'adjust');
            let parsedAdj = { kind: 'invert' };
            if (adjJsonStr) {
              try { parsedAdj = JSON.parse(adjJsonStr); }
              catch (_) { throw new Error(`Damaged OpenRaster file: invalid adjustment JSON on "${name}".`); }
            }
            const adj = C.createAdjustmentNode(parsedAdj.kind || 'invert', parsedAdj, name);
            adj.parentId = parentId;
            adj.visible = getAttr(child, 'visibility') !== 'hidden';
            const opVal = parseFloat(getAttr(child, 'opacity'));
            adj.opacity = Number.isFinite(opVal) ? Math.max(0, Math.min(1, opVal)) : 1;
            adj.clipped = getAttrNS(child, PW_NS, 'clip') === 'true';
            adj.locked = getAttrNS(child, PW_NS, 'locked') === 'true';
            adj.mask = await loadMaskIfPresent(child);
            adj.unknownPwAttrs = captureUnknownPwAttrs(child);
            out.push(adj);
            continue;
          }

          // 2b. Native vector layer (when Stage 5 vector engine is loaded!)
          if (pwType === 'vector' && ns.vectorBezier && ns.vectorRenderer) {
            const dataPath = getAttrNS(child, PW_NS, 'data');
            if (!dataPath) throw new Error(`Damaged OpenRaster file: vector layer "${name}" is missing "pw:data".`);
            const dataEntry = await requireEntry(dataPath);
            let vecJsonStr;
            try {
              vecJsonStr = textDecoder.decode(dataEntry.data);
            } catch (_) {
              throw new Error(`Damaged OpenRaster file: vector data "${dataPath}" is not valid UTF-8.`);
            }
            const parsedVec = ns.vectorBezier.deserializeVectorData(vecJsonStr);

            const dec = await Png.decodePng(srcEntry.data);
            const ox = parseInt(getAttr(child, 'x'), 10) || 0;
            const oy = parseInt(getAttr(child, 'y'), 10) || 0;
            const srcPremul = blitStraightToPremulCanvas(dec, ox, oy, docW, docH, name);

            const lay = C.createVectorLayerNode(docW, docH, name);
            lay.parentId = parentId;
            lay.strokes = parsedVec.strokes;
            const pwVis = getAttrNS(child, PW_NS, 'visible');
            lay.visible = pwVis !== null ? (pwVis !== 'hidden') : (getAttr(child, 'visibility') !== 'hidden');
            const opVal = parseFloat(getAttr(child, 'opacity'));
            lay.opacity = Number.isFinite(opVal) ? Math.max(0, Math.min(1, opVal)) : 1;
            lay.blendMode = resolveBlendMode(child, name);
            lay.clipped = getAttrNS(child, PW_NS, 'clip') === 'true';
            lay.locked = getAttrNS(child, PW_NS, 'locked') === 'true';
            lay.alphaLock = getAttrNS(child, PW_NS, 'alpha-lock') === 'true';
            lay.reference = getAttrNS(child, PW_NS, 'reference') === 'true';
            lay.mask = await loadMaskIfPresent(child);
            lay.unknownPwAttrs = captureUnknownPwAttrs(child);

            if (parsedVec.hasNewerEngine) {
              // VS5: Stroke from a newer engine -> DO NOT re-render with wrong rules; keep saved picture locked!
              lay.pixels.set(srcPremul);
              lay.locked = true;
              lay.newerEngineLocked = true;
              warnings.push(`Vector layer "${name}" uses a newer stroke engine version; showing its saved picture locked to protect it.`);
            } else {
              // Strokes are the truth -> re-render from strokes!
              ns.vectorRenderer.rerenderVectorLayerFull(lay);
            }
            out.push(lay);

            // OR9: If pw:src-crc mismatches src, another app painted on this vector layer's picture!
            // Keep BOTH: the vector layer (below) + the other app's picture as a hidden pixel layer above it!
            const vecSrcCrc = getAttrNS(child, PW_NS, 'src-crc');
            if (vecSrcCrc && crc32Hex(srcEntry.data) !== vecSrcCrc.toLowerCase()) {
              const extLay = C.createLayerNode(docW, docH, `${name} (edited in another app)`);
              extLay.parentId = parentId;
              extLay.pixels.set(srcPremul);
              extLay.visible = false;
              extLay.opacity = lay.opacity;
              extLay.blendMode = lay.blendMode;
              out.push(extLay);
              warnings.push(`Vector layer "${name}" was painted on in another app; kept its vector strokes and added the other app's picture as a hidden pixel layer above it.`);
            }
            continue;
          }

          // 3. Unknown newer-version layer type — open locked, keep ALL pw:* attrs & zip files byte-for-byte (OR5),
          // and if another app painted on its src (pw:src-crc mismatch -> OR9), keep BOTH: unknown layer unchanged + hidden pixel copy above!
          if (pwType) {
            const dec = await Png.decodePng(srcEntry.data);
            const ox = parseInt(getAttr(child, 'x'), 10) || 0;
            const oy = parseInt(getAttr(child, 'y'), 10) || 0;
            const srcPremul = blitStraightToPremulCanvas(dec, ox, oy, docW, docH, name);
            const lay = C.createLayerNode(docW, docH, name);
            lay.parentId = parentId;
            lay.pixels.set(srcPremul);
            lay.visible = getAttr(child, 'visibility') !== 'hidden';
            const opVal = parseFloat(getAttr(child, 'opacity'));
            lay.opacity = Number.isFinite(opVal) ? Math.max(0, Math.min(1, opVal)) : 1;
            lay.blendMode = resolveBlendMode(child, name);
            lay.clipped = getAttrNS(child, PW_NS, 'clip') === 'true';
            lay.locked = true; // MUST be locked so user cannot overwrite unknown type!
            lay.mask = await loadMaskIfPresent(child);

            // Capture EVERY pw:* attribute & any referenced zip entry's raw bytes verbatim!
            const allPw = getAllAttrsNS(child, PW_NS);
            const preservedAttrs = [];
            const preservedFiles = {};
            for (let a = 0; a < allPw.length; a++) {
              const pa = allPw[a];
              if (pa.local === 'type' || pa.local === 'clip' || pa.local === 'blend' || pa.local === 'mask' || pa.local === 'mask-enabled' || pa.local === 'src-crc') continue;
              preservedAttrs.push({ local: pa.local, value: pa.value });
              if (pa.value && (pa.value.startsWith('data/') || zip.byName.has(pa.value))) {
                const refEntry = await requireEntry(pa.value);
                const extMatch = /\.([a-zA-Z0-9]+)$/.exec(pa.value);
                preservedFiles[pa.local] = {
                  origPath: pa.value,
                  ext: extMatch ? extMatch[1] : 'bin',
                  bytes: new Uint8Array(refEntry.data)
                };
              }
            }
            lay.unknownType = { type: pwType, attrs: preservedAttrs, files: preservedFiles };
            warnings.push(`Layer "${name}" has an unknown type ("${pwType}") from a newer version; opened locked and its data will be preserved on save.`);
            out.push(lay);

            // OR9: If pw:src-crc is present and no longer matches src, another app painted on this layer's picture!
            // Keep BOTH: the unknown layer unchanged (below) AND the other app's picture as a hidden pixel layer above it!
            const utSrcCrc = getAttrNS(child, PW_NS, 'src-crc');
            if (utSrcCrc && crc32Hex(srcEntry.data) !== utSrcCrc.toLowerCase()) {
              const extLay = C.createLayerNode(docW, docH, `${name} (edited in another app)`);
              extLay.parentId = parentId;
              extLay.pixels.set(srcPremul);
              extLay.visible = false;
              extLay.opacity = lay.opacity;
              extLay.blendMode = lay.blendMode;
              out.push(extLay); // pushed AFTER lay -> immediately ABOVE lay in bottom-to-top list!
              warnings.push(`Layer "${name}" (${pwType}) was painted on in another app; kept its original ${pwType} data unchanged and added the other app's picture as a hidden pixel layer above it.`);
            }
            continue;
          }

          // 4. Standard paint layer (with OR6 stale-fallback check when pw:pixels + pw:src-crc are present!)
          const lay = C.createLayerNode(docW, docH, name);
          lay.parentId = parentId;
          const opVal = parseFloat(getAttr(child, 'opacity'));
          lay.opacity = Number.isFinite(opVal) ? Math.max(0, Math.min(1, opVal)) : 1;
          lay.blendMode = resolveBlendMode(child, name);

          const pwPixelsPath = ignoreExt ? null : getAttrNS(child, PW_NS, 'pixels');
          const pwSrcCrc = ignoreExt ? null : getAttrNS(child, PW_NS, 'src-crc');

          let useFallbackAsPlain = false;
          if (pwPixelsPath) {
            // Verify fallback PNG integrity & check OR6 CRC match!
            const actualSrcCrc = crc32Hex(srcEntry.data);
            if (pwSrcCrc && actualSrcCrc !== pwSrcCrc.toLowerCase()) {
              useFallbackAsPlain = true;
              warnings.push(`Layer "${name}" was changed by another app (fallback CRC mismatch); using the updated image as a plain layer.`);
            }
          }

          if (pwPixelsPath && !useFallbackAsPlain) {
            const pixEntry = await requireEntry(pwPixelsPath);
            const dec = await Png.decodePng(pixEntry.data);
            const pxXAttr = getAttrNS(child, PW_NS, 'pixels-x');
            const pxYAttr = getAttrNS(child, PW_NS, 'pixels-y');
            const ox = pxXAttr !== null ? (parseInt(pxXAttr, 10) || 0) : (parseInt(getAttr(child, 'x'), 10) || 0);
            const oy = pxYAttr !== null ? (parseInt(pxYAttr, 10) || 0) : (parseInt(getAttr(child, 'y'), 10) || 0);
            lay.pixels.set(blitStraightToPremulCanvas(dec, ox, oy, docW, docH, name));
            const pwVis = getAttrNS(child, PW_NS, 'visible');
            lay.visible = pwVis !== null ? (pwVis !== 'hidden') : (getAttr(child, 'visibility') !== 'hidden');
            lay.clipped = getAttrNS(child, PW_NS, 'clip') === 'true';
            lay.mask = await loadMaskIfPresent(child);
          } else {
            const dec = await Png.decodePng(srcEntry.data);
            const ox = parseInt(getAttr(child, 'x'), 10) || 0;
            const oy = parseInt(getAttr(child, 'y'), 10) || 0;
            lay.pixels.set(blitStraightToPremulCanvas(dec, ox, oy, docW, docH, name));
            lay.visible = getAttr(child, 'visibility') !== 'hidden';
            if (!ignoreExt && !useFallbackAsPlain) {
              lay.clipped = getAttrNS(child, PW_NS, 'clip') === 'true';
              lay.mask = await loadMaskIfPresent(child);
            }
          }

          if (!ignoreExt) {
            lay.locked = getAttrNS(child, PW_NS, 'locked') === 'true';
            lay.alphaLock = getAttrNS(child, PW_NS, 'alpha-lock') === 'true';
            lay.reference = getAttrNS(child, PW_NS, 'reference') === 'true';
            lay.unknownPwAttrs = captureUnknownPwAttrs(child);
          }
          out.push(lay);
          continue;
        }

        // Unknown XML element (e.g. OpenRaster <text> or another app's element): skip with warning (Page 15)
        warnings.push(`Skipped unsupported element <${child.rawTag}>.`);
      }
      return out;
    }

    const rootChildren = await parseStackChildren(rootStack, null);
    if (rootChildren.length === 0) {
      rootChildren.push(C.createLayerNode(docW, docH, 'Layer 1'));
    }

    const doc = new C.CompositingDocument(docW, docH, {
      initialLayers: 0,
      paperVisible: foundPaper ? paperVisible : false,
      paperColor: foundPaper ? paperColor : { r: 255, g: 255, b: 255 }
    });
    doc.rootChildren = rootChildren;
    // Select topmost paintable layer or top root node
    const topNode = rootChildren[rootChildren.length - 1];
    doc.activeLayerId = topNode ? topNode.id : null;
    doc.invalidateStructure();
    doc.markDirty({ x: 0, y: 0, w: docW, h: docH });

    const mergedEntry = zip.byName.get('mergedimage.png');
    const thumbEntry = zip.byName.get('Thumbnails/thumbnail.png');

    return {
      doc,
      warnings,
      pwVersion,
      mergedPng: mergedEntry ? mergedEntry.data : null,
      thumbnailPng: thumbEntry ? thumbEntry.data : null
    };
  }

  ns.openraster = {
    PW_NS,
    PW_VERSION,
    MIMETYPE_STR,
    MODE_TO_ORA,
    ORA_TO_MODE,
    parseXml,
    writeOra,
    readOra
  };
  if (typeof module === 'object' && module.exports) {
    module.exports = ns.openraster;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

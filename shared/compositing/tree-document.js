(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});
  const B = ns.blend;
  const M = ns.mask;
  const Doc = ns.document; // Reuse TILE_SIZE, CHUNK_SIZE, unionRect, clampRect, sampleDocGrain
  const TILE_SIZE = Doc ? Doc.TILE_SIZE : 64;
  const CHUNK_SIZE = Doc ? Doc.CHUNK_SIZE : 256;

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

  // Precomputed seamless 256x256 document-fixed paper grain LUT (zero trig in hot loops)
  const GRAIN_SIZE = 256;
  const GRAIN_MASK = GRAIN_SIZE - 1;
  const GRAIN_LUT = (function () {
    const lut = new Float32Array(GRAIN_SIZE * GRAIN_SIZE);
    const tau = Math.PI * 2 / GRAIN_SIZE;
    for (let py = 0; py < GRAIN_SIZE; py++) {
      const row = py * GRAIN_SIZE;
      for (let px = 0; px < GRAIN_SIZE; px++) {
        let h = Math.imul(px, 374761393) ^ Math.imul(py, 668265263);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        const fine = ((h ^ (h >>> 16)) >>> 0) / 4294967295;
        const coarse = 0.5 + 0.25 * Math.sin((px * 18 + py * 9) * tau) + 0.25 * Math.cos((py * 21 - px * 8) * tau);
        lut[row + px] = 0.65 * fine + 0.35 * coarse;
      }
    }
    return lut;
  })();

  let nextNodeId = 1;

  function createLayerNode(width, height, name) {
    const id = nextNodeId++;
    const w = width | 0, h = height | 0;
    const pixels = new Uint8ClampedArray(w * h * 4);
    return {
      id,
      kind: 'layer',
      name: name || ('Layer ' + id),
      width: w,
      height: h,
      pixels,
      pixels32: new Uint32Array(pixels.buffer, pixels.byteOffset, w * h),
      pixelRev: 0,
      opacity: 1.0,
      blendMode: 'normal',
      visible: true,
      locked: false,
      alphaLock: false,
      clipped: false,
      mask: null,
      parentId: null,
      isVector: false,
      strokes: null,
      reference: false,
      newerEngineLocked: false
    };
  }

  function createVectorLayerNode(width, height, name) {
    const node = createLayerNode(width, height, name || ('Vector ' + nextNodeId));
    node.isVector = true;
    node.strokes = [];
    node.reference = false;
    node.newerEngineLocked = false;
    return node;
  }

  function createGroupNode(name, isolated) {
    const id = nextNodeId++;
    return {
      id,
      kind: 'group',
      name: name || ('Group ' + id),
      children: [], // bottom-to-top
      isolated: isolated !== false, // new groups are isolated by default (stage-3a-compositing.md)
      collapsed: false,
      opacity: 1.0,
      blendMode: 'normal',
      visible: true,
      locked: false,
      alphaLock: false,
      clipped: false,
      mask: null,
      parentId: null,
      isVector: false,
      strokes: null,
      reference: false,
      newerEngineLocked: false
    };
  }

  function createVectorLayerNode(width, height, name) {
    const node = createLayerNode(width, height, name || ('Vector ' + nextNodeId));
    node.isVector = true;
    node.strokes = [];
    node.reference = false;
    node.newerEngineLocked = false;
    return node;
  }

  function createAdjustmentNode(adjustType, params, name) {
    const id = nextNodeId++;
    const type = adjustType || 'invert';
    const defParams = B.createDefaultAdjustmentParams(type);
    const merged = Object.assign(defParams, params || {});
    const defaultLabel = type === 'hsl' ? 'Hue/Sat' : type === 'levels' ? 'Levels' : 'Invert';
    return {
      id,
      kind: 'adjustment',
      adjustType: type,
      params: merged,
      _lut: type === 'levels' ? B.buildLevelsLut(merged) : null,
      name: name || defaultLabel,
      opacity: 1.0,
      blendMode: 'normal',
      visible: true,
      locked: false,
      alphaLock: false,
      clipped: false,
      mask: null,
      parentId: null,
      isVector: false,
      strokes: null,
      reference: false,
      newerEngineLocked: false
    };
  }

  function createVectorLayerNode(width, height, name) {
    const node = createLayerNode(width, height, name || ('Vector ' + nextNodeId));
    node.isVector = true;
    node.strokes = [];
    node.reference = false;
    node.newerEngineLocked = false;
    return node;
  }

  function cloneNodeSubtree(node, suffix) {
    let copy;
    if (node.kind === 'layer') {
      if (node.isVector) {
        copy = createVectorLayerNode(node.width, node.height, node.name + (suffix || ''));
        copy.pixels.set(node.pixels);
        copy.reference = Boolean(node.reference);
        copy.newerEngineLocked = Boolean(node.newerEngineLocked);
        if (ns.vectorBezier && Array.isArray(node.strokes)) {
          copy.strokes = node.strokes.map(s => ns.vectorBezier.cloneVectorStroke(s, false));
        } else {
          copy.strokes = (node.strokes || []).slice();
        }
      } else {
        copy = createLayerNode(node.width, node.height, node.name + (suffix || ''));
        copy.pixels.set(node.pixels);
        copy.reference = Boolean(node.reference);
      }
    } else if (node.kind === 'group') {
      copy = createGroupNode(node.name + (suffix || ''), node.isolated);
      copy.collapsed = node.collapsed;
      for (let i = 0; i < node.children.length; i++) {
        const ch = cloneNodeSubtree(node.children[i], '');
        ch.parentId = copy.id;
        copy.children.push(ch);
      }
    } else {
      copy = createAdjustmentNode(node.adjustType, Object.assign({}, node.params), node.name + (suffix || ''));
    }
    copy.opacity = node.opacity;
    copy.blendMode = node.blendMode;
    copy.visible = node.visible;
    copy.locked = node.locked;
    copy.alphaLock = node.alphaLock;
    copy.clipped = node.clipped;
    copy.mask = node.mask ? node.mask.clone() : null;
    return copy;
  }

  function computeSubtreeBytes(node) {
    let bytes = 256;
    if (node.kind === 'layer' && node.pixels) bytes += node.pixels.byteLength;
    if (node.mask && node.mask.data) bytes += node.mask.data.byteLength;
    if (node.kind === 'group') {
      for (let i = 0; i < node.children.length; i++) bytes += computeSubtreeBytes(node.children[i]);
    }
    return bytes;
  }

  // ==================== COMPOSITING DOCUMENT ====================

  function CompositingDocument(width, height, options) {
    const opts = options || {};
    this.width = Math.max(1, width | 0);
    this.height = Math.max(1, height | 0);
    this.paperColor = opts.paperColor || { r: 255, g: 255, b: 255 };
    this.paperVisible = opts.paperVisible !== false;

    // Root children ordered bottom-to-top (index 0 = bottom)
    this.rootChildren = [];
    // Alias `.layers` to rootChildren for backwards compatibility with Stage 2 helpers
    this.layers = this.rootChildren;

    const initialCount = opts.initialLayers !== undefined ? opts.initialLayers : 3;
    for (let i = 1; i <= initialCount; i++) {
      this.rootChildren.push(createLayerNode(this.width, this.height, 'Layer ' + i));
    }
    this.activeLayerId = this.rootChildren.length >= 2
      ? this.rootChildren[1].id
      : (this.rootChildren[0] ? this.rootChildren[0].id : null);
    this.paintTarget = 'layer'; // 'layer' | 'mask'

    // Active stroke buffer (single-float coverage mask, 48 MB at 4000x3000)
    this.strokeMask = new Float32Array(this.width * this.height);
    this.strokeActive = false;
    this.strokeNodeId = null;
    this.strokeTarget = 'layer'; // 'layer' | 'mask'
    this.strokeColor = { r: 0, g: 0, b: 0 };
    this.strokeMaskValue = 0; // 0..255 grey value when painting on a mask (eraser = 0 to hide!)
    this.strokeOpacity = 1.0;
    this.strokeErase = false;
    this.strokeBlend = 'max';

    // Optional external selection mask (GrayMask, Stage 3C) multiplied into live stroke & commit
    this.selectionMask = null;

    this.tilesX = Math.ceil(this.width / TILE_SIZE);
    this.tilesY = Math.ceil(this.height / TILE_SIZE);
    this.tileFlags = new Uint8Array(this.tilesX * this.tilesY);
    this.touchedTiles = [];
    this.dirtyRect = { x: 0, y: 0, w: this.width, h: this.height };
    this.dirtyTileFlags = new Uint8Array(this.tilesX * this.tilesY);
    this.dirtyTiles = [];
    this.dirtyAll = true;

    // Compiled op list + lazy per-tile 8-bit below-layer cache (GM5, GM6, M42)
    this._ops = null;
    this._cacheEnabled = opts.cacheEnabled !== false;
    this._cacheKey = null; // `${nodeId}:${target}:${includePaper}:${opsVersion}`
    this._cacheSplitOp = 0;
    this._cacheTiles = new Map(); // tileIdx -> { stack: Uint8ClampedArray[], clipAlphas: (Uint8ClampedArray|null)[] }
    this._opsVersion = 1;

    // Reusable per-tile / per-chunk float working stack to avoid GC allocations per frame
    this._workStack = [];
    this._workClipStack = [];
    this._workCap = 0;
    this._tileScratch = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
    this._blendTmp = [0, 0, 0];
    this._adjTmp = [0, 0, 0];

    // Instrumentation for structural cache checks (GM5 & 12-layer perf verification)
    this.lastComposeStats = { totalOps: 0, opsRun: 0, cacheSplitOp: 0, cacheHits: 0, cacheMisses: 0, usedCache: false };
  }

  CompositingDocument.prototype.invalidateStructure = function () {
    this._ops = null;
    this._opsVersion++;
    this.invalidateCache();
  };

  CompositingDocument.prototype.invalidateCache = function () {
    this._cacheTiles.clear();
    this._cacheKey = null;
  };

  CompositingDocument.prototype.setCacheEnabled = function (enabled) {
    this._cacheEnabled = Boolean(enabled);
    if (!this._cacheEnabled) this.invalidateCache();
  };

  // Tree traversal helpers
  CompositingDocument.prototype.findNodeInfo = function (id, list, parent) {
    const arr = list || this.rootChildren;
    for (let i = 0; i < arr.length; i++) {
      const n = arr[i];
      if (n.id === id) return { node: n, list: arr, index: i, parent: parent || null };
      if (n.kind === 'group') {
        const found = this.findNodeInfo(id, n.children, n);
        if (found) return found;
      }
    }
    return null;
  };

  CompositingDocument.prototype.getLayerById = function (id) {
    const info = this.findNodeInfo(id);
    return info ? info.node : null;
  };

  CompositingDocument.prototype.getActiveLayer = function () {
    const n = this.getLayerById(this.activeLayerId);
    if (n) return n;
    return this.rootChildren[0] || null;
  };

  CompositingDocument.prototype.getLayerMemoryBytes = function () {
    let bytes = 0;
    for (let i = 0; i < this.rootChildren.length; i++) bytes += computeSubtreeBytes(this.rootChildren[i]);
    return bytes;
  };

  CompositingDocument.prototype.canClipNode = function (id) {
    const info = this.findNodeInfo(id);
    if (!info) return { ok: false, base: null, reason: 'No active layer' };
    const list = info.list;
    let j = info.index - 1;
    while (j >= 0 && list[j].clipped) j--;
    if (j < 0) return { ok: false, base: null, reason: 'No layer below to clip to' };
    const base = list[j];
    if (base.kind === 'layer' || (base.kind === 'group' && base.isolated)) {
      return { ok: true, base, reason: '' };
    }
    if (base.kind === 'adjustment') {
      return { ok: false, base: null, reason: 'Cannot clip to an adjustment layer (it has no pixels)' };
    }
    return { ok: false, base: null, reason: 'Cannot clip to a pass-through group (it has no picture of its own)' };
  };

  CompositingDocument.prototype.getAllNodesFlat = function () {
    const out = [];
    function walk(arr, depth, parentVis, parentLock) {
      for (let i = arr.length - 1; i >= 0; i--) {
        const n = arr[i];
        const effVis = parentVis && n.visible;
        const effLock = parentLock || n.locked;
        out.push({ node: n, depth, effectiveVisible: effVis, effectiveLocked: effLock });
        if (n.kind === 'group') walk(n.children, depth + 1, effVis, effLock);
      }
    }
    walk(this.rootChildren, 0, true, false);
    return out; // top-to-bottom UI order
  };

  CompositingDocument.prototype.getEffectiveState = function (nodeId) {
    let cur = this.getLayerById(nodeId);
    if (!cur) return { visible: false, locked: true };
    let vis = true, lock = false;
    while (cur) {
      if (!cur.visible) vis = false;
      if (cur.locked) lock = true;
      cur = cur.parentId !== null ? this.getLayerById(cur.parentId) : null;
    }
    return { visible: vis, locked: lock };
  };

  CompositingDocument.prototype.isDescendant = function (ancestorId, maybeChildId) {
    if (ancestorId === maybeChildId) return true;
    let cur = this.getLayerById(maybeChildId);
    while (cur) {
      if (cur.id === ancestorId) return true;
      cur = cur.parentId !== null ? this.getLayerById(cur.parentId) : null;
    }
    return false;
  };

  CompositingDocument.prototype.markDirty = function (rect) {
    const r = clampRect(rect, this.width, this.height);
    if (!r) return;
    this.dirtyRect = unionRect(this.dirtyRect, r);
    if (this.dirtyAll) return;
    if (r.x === 0 && r.y === 0 && r.w >= this.width && r.h >= this.height) {
      this.dirtyAll = true;
      return;
    }
    const tx0 = Math.floor(r.x / TILE_SIZE);
    const ty0 = Math.floor(r.y / TILE_SIZE);
    const tx1 = Math.floor((r.x + r.w - 1) / TILE_SIZE);
    const ty1 = Math.floor((r.y + r.h - 1) / TILE_SIZE);
    const txCount = this.tilesX;
    const flags = this.dirtyTileFlags;
    const list = this.dirtyTiles;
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
  };

  CompositingDocument.prototype.consumeDirty = function () {
    const r = this.dirtyRect;
    this.dirtyRect = null;
    this.dirtyAll = false;
    const flags = this.dirtyTileFlags;
    const list = this.dirtyTiles;
    for (let i = 0; i < list.length; i++) flags[list[i]] = 0;
    list.length = 0;
    return r;
  };

  CompositingDocument.prototype.consumeDirtyRegion = function () {
    const rect = this.dirtyRect;
    if (!rect) return null;
    const all = this.dirtyAll;
    const tiles = all ? null : this.dirtyTiles.slice();
    this.dirtyRect = null;
    this.dirtyAll = false;
    const flags = this.dirtyTileFlags;
    const list = this.dirtyTiles;
    for (let i = 0; i < list.length; i++) flags[list[i]] = 0;
    list.length = 0;
    return { rect, all, tiles };
  };

  CompositingDocument.prototype.markStrokeTiles = function (rect) {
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

  // ==================== FLAT OP LIST COMPILER ====================

  CompositingDocument.prototype.getOps = function () {
    if (this._ops) return this._ops;
    const ops = [];

    function walkList(list, parentOpacity, parentMasks, stackDepth) {
      let clipBaseNode = null;
      let clipBaseOp = null;
      let clipBaseHidden = false;

      for (let i = 0; i < list.length; i++) {
        const node = list[i];
        const canBeBase = node.kind === 'layer' || (node.kind === 'group' && node.isolated);

        if (!node.visible) {
          if (!node.clipped) {
            clipBaseNode = null;
            clipBaseOp = null;
            clipBaseHidden = canBeBase;
          }
          continue;
        }

        if (node.clipped) {
          if (clipBaseHidden || clipBaseNode === null) continue; // Hidden base or invalid base (adjustment/pass-through) hides clipped layers (GM2)
        } else {
          clipBaseHidden = false;
          clipBaseNode = null;
          clipBaseOp = null;
        }

        const isClipped = Boolean(node.clipped && clipBaseNode !== null);
        const ownMask = (node.mask && node.mask.enabled) ? node.mask : null;

        if (node.kind === 'layer') {
          const effOpacity = node.opacity * parentOpacity;
          const masks = ownMask ? parentMasks.concat([ownMask]) : parentMasks;
          const opObj = {
            op: 'layer',
            node,
            effOpacity,
            masks,
            clipped: isClipped,
            clipBaseId: isClipped ? clipBaseNode.id : null,
            producesClipAlpha: false,
            depth: stackDepth
          };
          if (isClipped && clipBaseOp) clipBaseOp.producesClipAlpha = true;
          ops.push(opObj);
          if (!node.clipped) {
            clipBaseNode = node;
            clipBaseOp = opObj;
          }
        } else if (node.kind === 'adjustment') {
          if (node.adjustType === 'levels' && !node._lut) {
            node._lut = B.buildLevelsLut(node.params);
          }
          const effOpacity = node.opacity * parentOpacity;
          const masks = ownMask ? parentMasks.concat([ownMask]) : parentMasks;
          const opObj = {
            op: 'adjust',
            node,
            effOpacity,
            masks,
            clipped: isClipped,
            clipBaseId: isClipped ? clipBaseNode.id : null,
            producesClipAlpha: false,
            depth: stackDepth
          };
          if (isClipped && clipBaseOp) clipBaseOp.producesClipAlpha = true;
          ops.push(opObj);
        } else if (node.kind === 'group') {
          if (node.isolated) {
            ops.push({ op: 'push', node, depth: stackDepth + 1 });
            walkList(node.children, 1.0, [], stackDepth + 1);
            const effOpacity = node.opacity * parentOpacity;
            const masks = ownMask ? parentMasks.concat([ownMask]) : parentMasks;
            const popOp = {
              op: 'pop',
              node,
              effOpacity,
              masks,
              clipped: isClipped,
              clipBaseId: isClipped ? clipBaseNode.id : null,
              producesClipAlpha: false,
              depth: stackDepth
            };
            if (isClipped && clipBaseOp) clipBaseOp.producesClipAlpha = true;
            ops.push(popOp);
            if (!node.clipped) {
              clipBaseNode = node;
              clipBaseOp = popOp;
            }
          } else {
            // Pass-through group: children go straight onto current stack, carrying group opacity & mask
            const childOp = parentOpacity * node.opacity;
            const childMasks = ownMask ? parentMasks.concat([ownMask]) : parentMasks;
            walkList(node.children, childOp, childMasks, stackDepth);
            if (!node.clipped) {
              // Pass-through group cannot be a clipping base (6-groups-clipping-and-masks.md)
              clipBaseNode = null;
              clipBaseOp = null;
            }
          }
        }
      }
    }

    walkList(this.rootChildren, 1.0, [], 0);
    this._ops = ops;
    return ops;
  };

  // Find the first op index that reads the active node (or its mask) so ops [0..k-1] can be cached!
  CompositingDocument.prototype.findCacheSplitOp = function (nodeId, target) {
    const ops = this.getOps();
    const node = this.getLayerById(nodeId);
    if (!node) return ops.length;
    const targetMask = (target === 'mask' && node.mask && node.mask.enabled) ? node.mask : null;

    for (let i = 0; i < ops.length; i++) {
      const o = ops[i];
      if (target === 'layer') {
        if (o.op === 'layer' && o.node.id === nodeId) return i;
      } else if (target === 'mask') {
        if (targetMask && o.masks && o.masks.indexOf(targetMask) !== -1) return i;
      }
    }
    return ops.length;
  };

  // ==================== STROKE LIFECYCLE & DAB RASTERIZATION ====================

  CompositingDocument.prototype.beginStroke = function (opts) {
    const o = opts || {};
    const active = this.getActiveLayer();
    this.strokeActive = true;
    this.strokeNodeId = active ? active.id : null;
    this.strokeTarget = o.target || this.paintTarget || 'layer';
    this.strokeColor = o.color ? { r: o.color.r, g: o.color.g, b: o.color.b } : { r: 0, g: 0, b: 0 };
    this.strokeOpacity = o.opacity !== undefined ? clamp01(o.opacity) : 1.0;
    this.strokeErase = Boolean(o.erase);
    this.strokeBlend = o.blend === 'flow' ? 'flow' : 'max';
    // On a mask: brush paints grey from current colour's lightness; eraser hides (0)!
    if (this.strokeTarget === 'mask') {
      if (this.strokeErase) {
        this.strokeMaskValue = 0;
      } else {
        const lum = 0.3 * this.strokeColor.r + 0.59 * this.strokeColor.g + 0.11 * this.strokeColor.b;
        this.strokeMaskValue = Math.round(clamp01(lum) * 255);
      }
    }
  };

  CompositingDocument.prototype.stampMaskRound = function (cx, cy, radius, dabAlpha, hardness, texOpts) {
    if (radius <= 0 || dabAlpha <= 0) return null;
    const hard = hardness === undefined ? 1 : clamp01(hardness);
    const outer = radius + 0.5;
    const minX = Math.max(0, Math.floor(cx - outer - 1));
    const minY = Math.max(0, Math.floor(cy - outer - 1));
    const maxX = Math.min(this.width, Math.ceil(cx + outer + 1));
    const maxY = Math.min(this.height, Math.ceil(cy + outer + 1));
    if (maxX <= minX || maxY <= minY) return null;

    const mask = this.strokeMask;
    const sel = this.selectionMask && this.selectionMask.enabled ? this.selectionMask.data : null;
    const w = this.width;
    const outerSq = outer * outer;
    const isFlow = this.strokeBlend === 'flow';
    const tex = texOpts && texOpts.texture && texOpts.texture.lut && texOpts.texStrength > 0 ? texOpts.texture : null;
    const texLut = tex ? tex.lut : null;
    const texStr = tex ? clamp01(texOpts.texStrength) : 0;
    const texBase = 1 - texStr;
    const texInvScale = tex && texOpts.texScale > 0 ? (1 / texOpts.texScale) : 1;
    const texMask = tex ? tex.mask : 255;

    if (hard >= 0.999) {
      const inner = radius - 0.5;
      const innerSq = inner > 0 ? inner * inner : -1;
      for (let py = minY; py < maxY; py++) {
        const dy = (py + 0.5) - cy;
        const dySq = dy * dy;
        const rem = outerSq - dySq;
        if (rem <= 0) continue;
        const dxSpan = Math.sqrt(rem);
        const rMinX = Math.max(minX, Math.floor(cx - dxSpan));
        const rMaxX = Math.min(maxX, Math.ceil(cx + dxSpan));
        const rowBase = py * w;
        const texRow = texLut ? ((Math.floor(py * texInvScale) & texMask) << 8) : 0;
        for (let px = rMinX; px < rMaxX; px++) {
          const dx = (px + 0.5) - cx;
          const distSq = dx * dx + dySq;
          if (distSq >= outerSq) continue;
          const idx = rowBase + px;
          const sMul = sel ? sel[idx] / 255 : 1;
          if (sMul === 0) continue;
          let cov = distSq <= innerSq ? 1 : clamp01(outer - Math.sqrt(distSq));
          if (texLut) cov *= (texBase + texStr * texLut[texRow | (Math.floor(px * texInvScale) & texMask)]);
          const c = cov * dabAlpha * sMul;
          if (c <= 0) continue;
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
        const rem = outerSq - dySq;
        if (rem <= 0) continue;
        const dxSpan = Math.sqrt(rem);
        const rMinX = Math.max(minX, Math.floor(cx - dxSpan));
        const rMaxX = Math.min(maxX, Math.ceil(cx + dxSpan));
        const rowBase = py * w;
        const texRow = texLut ? ((Math.floor(py * texInvScale) & texMask) << 8) : 0;
        for (let px = rMinX; px < rMaxX; px++) {
          const dx = (px + 0.5) - cx;
          const distSq = dx * dx + dySq;
          if (distSq >= outerSq) continue;
          const idx = rowBase + px;
          const sMul = sel ? sel[idx] / 255 : 1;
          if (sMul === 0) continue;
          let cov;
          if (distSq <= coreSq) cov = 1;
          else {
            const tc = clamp01((outer - Math.sqrt(distSq)) * invSpan);
            cov = tc * tc * (3 - 2 * tc);
          }
          if (texLut) cov *= (texBase + texStr * texLut[texRow | (Math.floor(px * texInvScale) & texMask)]);
          const c = cov * dabAlpha * sMul;
          if (c <= 0) continue;
          if (isFlow) mask[idx] = mask[idx] + c * (1 - mask[idx]);
          else if (c > mask[idx]) mask[idx] = c;
        }
      }
    }
    const rect = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    this.markStrokeTiles(rect);
    return rect;
  };

  CompositingDocument.prototype.stampMaskEllipse = function (cx, cy, rx, ry, angleRad, dabAlpha, grainStrength) {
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
    const hasInner = rx > 1.5 && ry > 1.5;
    const invInnerRx2 = hasInner ? 1 / ((rx - 1) * (rx - 1)) : 0;
    const invInnerRy2 = hasInner ? 1 / ((ry - 1) * (ry - 1)) : 0;

    const cos2 = cosA * cosA;
    const sin2 = sinA * sinA;
    const qA = cos2 * invOuterRx2 + sin2 * invOuterRy2;
    const qB = 2 * cosA * sinA * (invOuterRx2 - invOuterRy2);
    const qC = sin2 * invOuterRx2 + cos2 * invOuterRy2;
    const inv2A = 0.5 / qA;

    const mask = this.strokeMask;
    const sel = this.selectionMask && this.selectionMask.enabled ? this.selectionMask.data : null;
    const w = this.width;
    const isFlow = this.strokeBlend === 'flow';
    const gStr = grainStrength > 0 ? grainStrength : 0;
    const gBase = 1 - gStr;
    const lut = GRAIN_LUT;

    for (let py = minY; py < maxY; py++) {
      const dy = (py + 0.5) - cy;
      const bTerm = qB * dy;
      const disc = bTerm * bTerm - 4 * qA * (qC * dy * dy - 1.02);
      if (disc < 0) continue;
      const sqrtDisc = Math.sqrt(disc);
      let rowMinX = Math.floor(cx + (-bTerm - sqrtDisc) * inv2A - 0.5);
      let rowMaxX = Math.ceil(cx + (-bTerm + sqrtDisc) * inv2A + 0.5);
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
        const idx = rowBase + px;
        const sMul = sel ? sel[idx] / 255 : 1;
        if (sMul === 0) continue;
        const u2 = u * u, v2 = v * v;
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
        const c = (gStr > 0 ? cov * (gBase + gStr * lut[lutRow | (px & GRAIN_MASK)]) : cov) * dabAlpha * sMul;
        if (isFlow) mask[idx] = mask[idx] + c * (1 - mask[idx]);
        else if (c > mask[idx]) mask[idx] = c;
      }
    }
    const rect = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    this.markStrokeTiles(rect);
    return rect;
  };

  // Backward-sampled bilinear image tip stamp (9-dynamics-tips-and-textures.md, DY3, SY1/M45).
  // Supports arbitrary rotation (angleRad), mirror reflection (flipX/flipY), document-fixed texture LUT, and selection mask.
  CompositingDocument.prototype.stampMaskTip = function (cx, cy, radius, angleRad, dabAlpha, tipObj, opts) {
    if (radius <= 0 || dabAlpha <= 0 || !tipObj || !tipObj.data) return null;
    const o = opts || {};
    const cosA = Math.cos(angleRad || 0);
    const sinA = Math.sin(angleRad || 0);
    const invR = 1 / radius;
    const halfExt = radius * (Math.abs(cosA) + Math.abs(sinA)) + 1;
    const minX = Math.max(0, Math.floor(cx - halfExt));
    const minY = Math.max(0, Math.floor(cy - halfExt));
    const maxX = Math.min(this.width, Math.ceil(cx + halfExt));
    const maxY = Math.min(this.height, Math.ceil(cy + halfExt));
    if (maxX <= minX || maxY <= minY) return null;

    const flipX = o.flipX ? -1 : 1;
    const flipY = o.flipY ? -1 : 1;
    const duDx = cosA * invR * flipX;
    const dvDx = -sinA * invR * flipY;
    const duDy = sinA * invR * flipX;
    const dvDy = cosA * invR * flipY;

    const tipSize = tipObj.size;
    const sm1 = tipSize - 1;
    const halfSm1 = sm1 * 0.5;
    const tipData = tipObj.data;

    const tex = o.texture && o.texture.lut && o.texStrength > 0 ? o.texture : null;
    const texLut = tex ? tex.lut : null;
    const texStr = tex ? clamp01(o.texStrength) : 0;
    const texBase = 1 - texStr;
    const texInvScale = tex && o.texScale > 0 ? (1 / o.texScale) : 1;
    const texMask = tex ? tex.mask : 255;

    const mask = this.strokeMask;
    const sel = this.selectionMask && this.selectionMask.enabled ? this.selectionMask.data : null;
    const w = this.width;
    const isFlow = this.strokeBlend === 'flow';

    for (let py = minY; py < maxY; py++) {
      const dy = (py + 0.5) - cy;
      const dx0 = (minX + 0.5) - cx;
      let u = dx0 * duDx + dy * duDy;
      let v = dx0 * dvDx + dy * dvDy;
      const rowBase = py * w;
      const texRow = texLut ? ((Math.floor(py * texInvScale) & texMask) << 8) : 0;

      for (let px = minX; px < maxX; px++, u += duDx, v += dvDx) {
        if (u < -1 || u > 1 || v < -1 || v > 1) continue;
        const idx = rowBase + px;
        const sMul = sel ? sel[idx] / 255 : 1;
        if (sMul === 0) continue;

        const fx = (u + 1) * halfSm1;
        const fy = (v + 1) * halfSm1;
        const x0 = fx | 0;
        const y0 = fy | 0;
        const x1 = x0 < sm1 ? x0 + 1 : sm1;
        const y1 = y0 < sm1 ? y0 + 1 : sm1;
        const tx = fx - x0;
        const ty = fy - y0;
        const r0 = y0 * tipSize;
        const r1 = y1 * tipSize;
        const top = tipData[r0 + x0] + (tipData[r0 + x1] - tipData[r0 + x0]) * tx;
        const bot = tipData[r1 + x0] + (tipData[r1 + x1] - tipData[r1 + x0]) * tx;
        let cov = top + (bot - top) * ty;
        if (cov <= 0) continue;
        if (texLut) {
          const tVal = texLut[texRow | (Math.floor(px * texInvScale) & texMask)];
          cov *= (texBase + texStr * tVal);
        }
        const c = cov * dabAlpha * sMul;
        if (c <= 0) continue;
        if (isFlow) mask[idx] = mask[idx] + c * (1 - mask[idx]);
        else if (c > mask[idx]) mask[idx] = c;
      }
    }
    const rect = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    this.markStrokeTiles(rect);
    return rect;
  };

  // Clear only a bounded rect of the active strokeMask (used for fast tail-only end-taper redraw!)
  CompositingDocument.prototype.clearStrokeRect = function (rect, markDirty) {
    if (!rect || rect.w <= 0 || rect.h <= 0) return;
    const x0 = Math.max(0, Math.floor(rect.x));
    const y0 = Math.max(0, Math.floor(rect.y));
    const x1 = Math.min(this.width, Math.ceil(rect.x + rect.w));
    const y1 = Math.min(this.height, Math.ceil(rect.y + rect.h));
    if (x1 <= x0 || y1 <= y0) return;
    const mask = this.strokeMask;
    const w = this.width;
    for (let y = y0; y < y1; y++) {
      mask.fill(0, y * w + x0, y * w + x1);
    }
    if (markDirty) this.markDirty({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  };

  CompositingDocument.prototype.clearStrokeMask = function (markDirty) {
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

  CompositingDocument.prototype.commitStroke = function () {
    const node = this.getLayerById(this.strokeNodeId);
    const list = this.touchedTiles;
    const count = list.length;
    if (!node || count === 0) {
      this.strokeActive = false;
      return { tilesCommitted: 0 };
    }

    const txCount = this.tilesX;
    const flags = this.tileFlags;
    const mask = this.strokeMask;
    const w = this.width;
    const h = this.height;
    const op = this.strokeOpacity;

    if (this.strokeTarget === 'mask') {
      if (node.mask) {
        M.applyStrokeMaskToGrayMask(node.mask, mask, list, txCount, this.strokeMaskValue, op);
      }
      for (let i = 0; i < count; i++) {
        const idx = list[i];
        flags[idx] = 0;
        const tx = idx % txCount, ty = (idx / txCount) | 0;
        const rx = tx * TILE_SIZE, ry = ty * TILE_SIZE;
        const rw = Math.min(TILE_SIZE, w - rx), rh = Math.min(TILE_SIZE, h - ry);
        for (let y = ry; y < ry + rh; y++) mask.fill(0, y * w + rx, y * w + rx + rw);
      }
      list.length = 0;
      this.strokeActive = false;
      return { tilesCommitted: count };
    }

    // Layer pixel commit (identical math to live preview!)
    if (node.kind !== 'layer') {
      this.clearStrokeMask(false);
      this.strokeActive = false;
      return { tilesCommitted: 0 };
    }
    const px = node.pixels;
    const isErase = this.strokeErase;
    const alphaLock = node.alphaLock;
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
            if (alphaLock) continue;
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

  CompositingDocument.prototype.cancelStroke = function () {
    this.clearStrokeMask(true);
    this.strokeActive = false;
  };

  // ==================== TREE COMPOSITOR + LAZY PER-TILE BELOW-LAYER CACHE ====================

  CompositingDocument.prototype._ensureWorkBuffers = function (pixelCount, maxDepth) {
    const needStack = maxDepth + 2;
    if (this._workCap < pixelCount || this._workStack.length < needStack) {
      const cap = Math.max(pixelCount, this._workCap);
      this._workCap = cap;
      this._workStack = [];
      this._workClipStack = [];
      for (let d = 0; d < needStack; d++) {
        this._workStack.push(new Float32Array(cap * 4));
        this._workClipStack.push(new Float32Array(cap));
      }
    }
  };

  // Run ops [startOp .. endOp) over rect [rx, ry, rw, rh] on this._workStack (already initialized!).
  // Returns final top stack depth.
  CompositingDocument.prototype._runOpsRange = function (ops, startOp, endOp, rx, ry, rw, rh, initDepth, liveStroke) {
    const docW = this.width;
    const inv255 = 1 / 255;
    const stack = this._workStack;
    const clipStack = this._workClipStack;
    const bTmp = this._blendTmp;
    const aTmp = this._adjTmp;

    const strokeMask = liveStroke ? this.strokeMask : null;
    const strokeNodeId = liveStroke ? this.strokeNodeId : -1;
    const strokeTarget = liveStroke ? this.strokeTarget : '';
    const strokeOp = this.strokeOpacity;
    const strokeErase = this.strokeErase;
    const strokeSr = this.strokeColor.r;
    const strokeSg = this.strokeColor.g;
    const strokeSb = this.strokeColor.b;
    const strokeMaskValNorm = this.strokeMaskValue * inv255;
    const activeNodeForMask = (liveStroke && strokeTarget === 'mask') ? this.getLayerById(strokeNodeId) : null;
    const liveGrayMask = activeNodeForMask ? activeNodeForMask.mask : null;

    let depth = initDepth;
    const pixCount = rw * rh;

    for (let oi = startOp; oi < endOp; oi++) {
      const op = ops[oi];
      if (op.op === 'push') {
        depth++;
        stack[depth].fill(0, 0, pixCount * 4);
        continue;
      }

      if (op.op === 'pop') {
        const srcBuf = stack[depth];
        depth--;
        const dstBuf = stack[depth];
        const dstClip = op.clipped ? clipStack[depth] : null;
        const outClip = op.producesClipAlpha ? clipStack[depth] : null;
        const effOp = op.effOpacity;
        const masks = op.masks;
        const maskCount = masks.length;
        const mode = op.node.blendMode || 'normal';
        const isNormal = mode === 'normal';

        for (let row = 0; row < rh; row++) {
          const y = ry + row;
          let docOff = y * docW + rx;
          let lIdx = row * rw;
          let pOff = lIdx * 4;
          for (let col = 0; col < rw; col++, docOff++, lIdx++, pOff += 4) {
            const saRaw = srcBuf[pOff + 3];
            if (saRaw <= 0) {
              if (outClip) outClip[lIdx] = 0;
              continue;
            }
            let mMul = 1;
            for (let mi = 0; mi < maskCount; mi++) {
              const gm = masks[mi];
              let mv = gm.data[docOff] * inv255;
              if (gm === liveGrayMask) {
                const cov = strokeMask[docOff];
                if (cov > 0) mv = mv + (strokeMaskValNorm - mv) * (cov * strokeOp);
              }
              mMul *= mv;
            }
            if (outClip) outClip[lIdx] = saRaw * mMul;
            const cMul = dstClip ? dstClip[lIdx] : 1;
            const effA = saRaw * mMul * effOp * cMul;
            if (effA <= 0) continue;

            const srP = srcBuf[pOff], sgP = srcBuf[pOff + 1], sbP = srcBuf[pOff + 2];
            if (isNormal) {
              const sc = effA / saRaw;
              const inv = 1 - effA;
              dstBuf[pOff] = srP * sc + dstBuf[pOff] * inv;
              dstBuf[pOff + 1] = sgP * sc + dstBuf[pOff + 1] * inv;
              dstBuf[pOff + 2] = sbP * sc + dstBuf[pOff + 2] * inv;
              dstBuf[pOff + 3] = effA + dstBuf[pOff + 3] * inv;
            } else {
              const invSa = 1 / saRaw;
              const csR = clamp01(srP * invSa), csG = clamp01(sgP * invSa), csB = clamp01(sbP * invSa);
              const ba = dstBuf[pOff + 3];
              let mr, mg, mb;
              if (ba <= 0) {
                mr = csR; mg = csG; mb = csB;
              } else {
                const invBa = 1 / ba;
                B.blendRgb(mode, clamp01(dstBuf[pOff] * invBa), clamp01(dstBuf[pOff + 1] * invBa), clamp01(dstBuf[pOff + 2] * invBa), csR, csG, csB, bTmp);
                const invAb = 1 - ba;
                mr = invAb * csR + ba * bTmp[0];
                mg = invAb * csG + ba * bTmp[1];
                mb = invAb * csB + ba * bTmp[2];
              }
              const invAs = 1 - effA;
              dstBuf[pOff] = effA * mr + invAs * dstBuf[pOff];
              dstBuf[pOff + 1] = effA * mg + invAs * dstBuf[pOff + 1];
              dstBuf[pOff + 2] = effA * mb + invAs * dstBuf[pOff + 2];
              dstBuf[pOff + 3] = effA + invAs * ba;
            }
          }
        }
        continue;
      }

      if (op.op === 'adjust') {
        const dstBuf = stack[depth];
        const dstClip = op.clipped ? clipStack[depth] : null;
        const effOp = op.effOpacity;
        if (effOp <= 0) continue;
        const masks = op.masks;
        const maskCount = masks.length;
        const adjType = op.node.adjustType;
        const adjParams = op.node.params;
        const adjLut = op.node._lut;

        for (let row = 0; row < rh; row++) {
          const y = ry + row;
          let docOff = y * docW + rx;
          let lIdx = row * rw;
          let pOff = lIdx * 4;
          for (let col = 0; col < rw; col++, docOff++, lIdx++, pOff += 4) {
            const ba = dstBuf[pOff + 3];
            if (ba <= 0) continue;
            let strength = effOp;
            if (dstClip) strength *= dstClip[lIdx];
            for (let mi = 0; mi < maskCount; mi++) {
              const gm = masks[mi];
              let mv = gm.data[docOff] * inv255;
              if (gm === liveGrayMask) {
                const cov = strokeMask[docOff];
                if (cov > 0) mv = mv + (strokeMaskValNorm - mv) * (cov * strokeOp);
              }
              strength *= mv;
            }
            if (strength <= 0) continue;
            const invBa = 1 / ba;
            const br = clamp01(dstBuf[pOff] * invBa);
            const bg = clamp01(dstBuf[pOff + 1] * invBa);
            const bb = clamp01(dstBuf[pOff + 2] * invBa);
            B.applyAdjustmentRgb(adjType, adjParams, br, bg, bb, aTmp, adjLut);
            dstBuf[pOff] = (br + (aTmp[0] - br) * strength) * ba;
            dstBuf[pOff + 1] = (bg + (aTmp[1] - bg) * strength) * ba;
            dstBuf[pOff + 2] = (bb + (aTmp[2] - bb) * strength) * ba;
            // Alpha ba stays strictly unchanged
          }
        }
        continue;
      }

      // op.op === 'layer'
      const dstBuf = stack[depth];
      const dstClip = op.clipped ? clipStack[depth] : null;
      const outClip = op.producesClipAlpha ? clipStack[depth] : null;
      const node = op.node;
      const lp = node.pixels;
      const lp32 = node.pixels32 || (node.pixels32 = new Uint32Array(lp.buffer, lp.byteOffset, lp.byteLength >> 2));
      const effOp = op.effOpacity;
      const masks = op.masks;
      const maskCount = masks.length;
      const mode = node.blendMode || 'normal';
      const isNormal = mode === 'normal';
      const isLiveLayer = liveStroke && strokeTarget === 'layer' && node.id === strokeNodeId;
      const alphaLock = node.alphaLock;
      const fastZeroSkip = !isLiveLayer && !outClip;

      for (let row = 0; row < rh; row++) {
        const y = ry + row;
        let docOff = y * docW + rx;
        let lIdx = row * rw;
        let pOff = lIdx * 4;
        for (let col = 0; col < rw; ) {
          if (fastZeroSkip) {
            // Fast 4-pixel Uint32 zero-skip: skips transparent tiles/layers in ~1/6th the time!
            if (col + 4 <= rw && (lp32[docOff] | lp32[docOff + 1] | lp32[docOff + 2] | lp32[docOff + 3]) === 0) {
              col += 4; docOff += 4; lIdx += 4; pOff += 16;
              continue;
            }
            if (lp32[docOff] === 0) {
              col++; docOff++; lIdx++; pOff += 4;
              continue;
            }
          }
          const lpOff = docOff * 4;
          const laByte = lp[lpOff + 3];
          const cov = isLiveLayer ? strokeMask[docOff] : 0;
          if (laByte === 0 && cov === 0) {
            if (outClip) outClip[lIdx] = 0;
            col++; docOff++; lIdx++; pOff += 4;
            continue;
          }

          let lr = laByte === 0 ? 0 : lp[lpOff] * inv255;
          let lg = laByte === 0 ? 0 : lp[lpOff + 1] * inv255;
          let lb = laByte === 0 ? 0 : lp[lpOff + 2] * inv255;
          let la = laByte * inv255;

          if (cov > 0) {
            const sa = cov * strokeOp;
            if (strokeErase) {
              if (!alphaLock) {
                const inv = 1 - sa;
                lr *= inv; lg *= inv; lb *= inv; la *= inv;
              }
            } else if (alphaLock) {
              if (la > 0) {
                const inv = 1 - sa;
                lr = strokeSr * sa * la + lr * inv;
                lg = strokeSg * sa * la + lg * inv;
                lb = strokeSb * sa * la + lb * inv;
              }
            } else {
              const inv = 1 - sa;
              lr = strokeSr * sa + lr * inv;
              lg = strokeSg * sa + lg * inv;
              lb = strokeSb * sa + lb * inv;
              la = sa + la * inv;
            }
          }

          if (la <= 0) {
            if (outClip) outClip[lIdx] = 0;
            col++; docOff++; lIdx++; pOff += 4;
            continue;
          }

          let mMul = 1;
          for (let mi = 0; mi < maskCount; mi++) {
            const gm = masks[mi];
            let mv = gm.data[docOff] * inv255;
            if (gm === liveGrayMask) {
              const mCov = strokeMask[docOff];
              if (mCov > 0) mv = mv + (strokeMaskValNorm - mv) * (mCov * strokeOp);
            }
            mMul *= mv;
          }
          // Clipping base alpha is base's pixel alpha * base's mask (NOT base opacity — 6-groups-clipping-and-masks.md)
          if (outClip) outClip[lIdx] = la * mMul;
          const cMul = dstClip ? dstClip[lIdx] : 1;
          const effA = la * mMul * effOp * cMul;
          if (effA <= 0) { col++; docOff++; lIdx++; pOff += 4; continue; }

          if (isNormal) {
            const sc = effA / la;
            const inv = 1 - effA;
            dstBuf[pOff] = lr * sc + dstBuf[pOff] * inv;
            dstBuf[pOff + 1] = lg * sc + dstBuf[pOff + 1] * inv;
            dstBuf[pOff + 2] = lb * sc + dstBuf[pOff + 2] * inv;
            dstBuf[pOff + 3] = effA + dstBuf[pOff + 3] * inv;
          } else {
            const invLa = 1 / la;
            const csR = clamp01(lr * invLa), csG = clamp01(lg * invLa), csB = clamp01(lb * invLa);
            const ba = dstBuf[pOff + 3];
            let mr, mg, mb;
            if (ba <= 0) {
              mr = csR; mg = csG; mb = csB;
            } else {
              const invBa = 1 / ba;
              B.blendRgb(mode, clamp01(dstBuf[pOff] * invBa), clamp01(dstBuf[pOff + 1] * invBa), clamp01(dstBuf[pOff + 2] * invBa), csR, csG, csB, bTmp);
              const invAb = 1 - ba;
              mr = invAb * csR + ba * bTmp[0];
              mg = invAb * csG + ba * bTmp[1];
              mb = invAb * csB + ba * bTmp[2];
            }
            const invAs = 1 - effA;
            dstBuf[pOff] = effA * mr + invAs * dstBuf[pOff];
            dstBuf[pOff + 1] = effA * mg + invAs * dstBuf[pOff + 1];
            dstBuf[pOff + 2] = effA * mb + invAs * dstBuf[pOff + 2];
            dstBuf[pOff + 3] = effA + invAs * ba;
          }
          col++; docOff++; lIdx++; pOff += 4;
        }
      }
    }
    return depth;
  };

  CompositingDocument.prototype._initRootPaper = function (buf, pixCount, withPaper) {
    if (withPaper) {
      const pr = this.paperColor.r / 255;
      const pg = this.paperColor.g / 255;
      const pb = this.paperColor.b / 255;
      for (let i = 0, p = 0; i < pixCount; i++, p += 4) {
        buf[p] = pr; buf[p + 1] = pg; buf[p + 2] = pb; buf[p + 3] = 1;
      }
    } else {
      buf.fill(0, 0, pixCount * 4);
    }
  };

  // Write premultiplied float buffer (rw x rh) into straight-alpha 8-bit ImageData at (dstOffsetX, dstOffsetY)
  function writeFloatPremulToImageData(srcFloat, rw, rh, imageData, dstOffsetX, dstOffsetY) {
    const dst = imageData.data;
    const dw = imageData.width;
    for (let row = 0; row < rh; row++) {
      let sOff = row * rw * 4;
      let dOff = ((dstOffsetY + row) * dw + dstOffsetX) * 4;
      for (let col = 0; col < rw; col++, sOff += 4, dOff += 4) {
        const ra = srcFloat[sOff + 3];
        if (ra >= 0.9999) {
          const rr = srcFloat[sOff], rg = srcFloat[sOff + 1], rb = srcFloat[sOff + 2];
          dst[dOff] = rr <= 0 ? 0 : rr >= 1 ? 255 : (rr * 255 + 0.5) | 0;
          dst[dOff + 1] = rg <= 0 ? 0 : rg >= 1 ? 255 : (rg * 255 + 0.5) | 0;
          dst[dOff + 2] = rb <= 0 ? 0 : rb >= 1 ? 255 : (rb * 255 + 0.5) | 0;
          dst[dOff + 3] = 255;
        } else if (ra <= 0) {
          dst[dOff] = 0; dst[dOff + 1] = 0; dst[dOff + 2] = 0; dst[dOff + 3] = 0;
        } else {
          const invA = 255 / ra;
          const cr = srcFloat[sOff] * invA, cg = srcFloat[sOff + 1] * invA, cb = srcFloat[sOff + 2] * invA;
          dst[dOff] = cr <= 0 ? 0 : cr >= 255 ? 255 : (cr + 0.5) | 0;
          dst[dOff + 1] = cg <= 0 ? 0 : cg >= 255 ? 255 : (cg + 0.5) | 0;
          dst[dOff + 2] = cb <= 0 ? 0 : cb >= 255 ? 255 : (cb + 0.5) | 0;
          dst[dOff + 3] = ra >= 1 ? 255 : (ra * 255 + 0.5) | 0;
        }
      }
    }
  }

  // Ensure lazy 8-bit tile cache is aligned to the current active node + target + paper + ops version
  CompositingDocument.prototype._prepareCache = function (withPaper) {
    const nodeId = this.strokeActive ? this.strokeNodeId : this.activeLayerId;
    const target = this.strokeActive ? this.strokeTarget : this.paintTarget;
    const key = `${nodeId}:${target}:${withPaper ? 1 : 0}:${this._opsVersion}`;
    if (this._cacheKey !== key) {
      this._cacheTiles.clear();
      this._cacheKey = key;
      this._cacheSplitOp = this.findCacheSplitOp(nodeId, target);
    }
    return this._cacheSplitOp;
  };

  // Compute max stack depth of ops
  function getMaxDepth(ops) {
    let mx = 0;
    for (let i = 0; i < ops.length; i++) if (ops[i].depth > mx) mx = ops[i].depth;
    return mx;
  }

  // Composite region [sx, sy, rw, rh] into straight-alpha 8-bit ImageData starting at (0, 0).
  // Uses lazy per-tile 8-bit below-layer cache when cacheEnabled && splitOp > 0 (skipped on full-doc redraws when skipCache=true).
  CompositingDocument.prototype.composeToImageData = function (imageData, sx, sy, rw, rh, includePaper, skipCache) {
    const r = clampRect({ x: sx, y: sy, w: rw, h: rh }, this.width, this.height);
    if (!r) return null;
    const withPaper = includePaper !== undefined ? includePaper : this.paperVisible;
    const ops = this.getOps();
    const maxDepth = getMaxDepth(ops);
    const liveStroke = this.strokeActive && this.touchedTiles.length > 0;

    // Fast 8-bit path for full-canvas/region redraws when all ops are simple normal-blend layers with no masks/clipping/liveStroke!
    if (skipCache && !liveStroke) {
      let allSimpleNormal = true;
      for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        if (op.op !== 'layer' || op.clipped || op.producesClipAlpha || op.masks.length > 0 || (op.node.blendMode && op.node.blendMode !== 'normal')) {
          allSimpleNormal = false;
          break;
        }
      }
      if (allSimpleNormal) {
        this._composeSimpleNormal8(imageData, ops, r.x, r.y, r.w, r.h, withPaper);
        this.lastComposeStats = { totalOps: ops.length, opsRun: ops.length, cacheSplitOp: 0, cacheHits: 0, cacheMisses: 0, usedCache: false };
        return r;
      }
    }

    // Use tile cache when enabled and there are ops below the active node to skip!
    const splitOp = (!skipCache && this._cacheEnabled) ? this._prepareCache(withPaper) : 0;
    const useCache = !skipCache && this._cacheEnabled && splitOp > 0;

    if (!useCache) {
      this._ensureWorkBuffers(r.w * r.h, maxDepth);
      this._initRootPaper(this._workStack[0], r.w * r.h, withPaper);
      this._runOpsRange(ops, 0, ops.length, r.x, r.y, r.w, r.h, 0, liveStroke);
      writeFloatPremulToImageData(this._workStack[0], r.w, r.h, imageData, 0, 0);
      this.lastComposeStats = {
        totalOps: ops.length,
        opsRun: ops.length,
        cacheSplitOp: 0,
        cacheHits: 0,
        cacheMisses: 0,
        usedCache: false
      };
      return r;
    }

    // Tile-cached path: iterate overlapping 64x64 tiles, building each tile's [0..splitOp) cache lazily once!
    const tx0 = Math.floor(r.x / TILE_SIZE);
    const ty0 = Math.floor(r.y / TILE_SIZE);
    const tx1 = Math.floor((r.x + r.w - 1) / TILE_SIZE);
    const ty1 = Math.floor((r.y + r.h - 1) / TILE_SIZE);
    const txCount = this.tilesX;
    const inv255 = 1 / 255;

    this._ensureWorkBuffers(TILE_SIZE * TILE_SIZE, maxDepth);
    let hits = 0, misses = 0;

    // Determine which stack depth & clip-base states are open right before splitOp
    let splitDepth = 0;
    const clipNeededAtDepth = new Uint8Array(maxDepth + 2);
    for (let i = 0; i < splitOp; i++) {
      if (ops[i].op === 'push') splitDepth++;
      else if (ops[i].op === 'pop') splitDepth--;
      if (ops[i].producesClipAlpha) clipNeededAtDepth[ops[i].depth] = 1;
    }

    for (let ty = ty0; ty <= ty1; ty++) {
      const tileY = ty * TILE_SIZE;
      const th = Math.min(TILE_SIZE, this.height - tileY);
      const subY0 = Math.max(tileY, r.y);
      const subY1 = Math.min(tileY + th, r.y + r.h);

      for (let tx = tx0; tx <= tx1; tx++) {
        const tileX = tx * TILE_SIZE;
        const tw = Math.min(TILE_SIZE, this.width - tileX);
        const tIdx = ty * txCount + tx;
        const tPix = tw * th;

        let entry = this._cacheTiles.get(tIdx);
        if (!entry) {
          misses++;
          this._initRootPaper(this._workStack[0], tPix, withPaper);
          const dAfter = this._runOpsRange(ops, 0, splitOp, tileX, tileY, tw, th, 0, false);
          // Store 8-bit premultiplied snapshot of every open stack level [0..dAfter] (+ clip alphas if active)
          const savedStack = new Array(dAfter + 1);
          const savedClips = new Array(dAfter + 1);
          for (let d = 0; d <= dAfter; d++) {
            const srcF = this._workStack[d];
            const dst8 = new Uint8ClampedArray(tPix * 4);
            for (let k = 0; k < tPix * 4; k++) {
              const v = srcF[k];
              dst8[k] = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0;
            }
            savedStack[d] = dst8;
            if (clipNeededAtDepth[d]) {
              const cSrc = this._workClipStack[d];
              const c8 = new Uint8ClampedArray(tPix);
              for (let k = 0; k < tPix; k++) {
                const v = cSrc[k];
                c8[k] = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0;
              }
              savedClips[d] = c8;
            } else {
              savedClips[d] = null;
            }
          }
          entry = { depth: dAfter, stack: savedStack, clips: savedClips };
          this._cacheTiles.set(tIdx, entry);
        } else {
          hits++;
          // Restore 8-bit cached stack into float workStack [0..entry.depth]
          for (let d = 0; d <= entry.depth; d++) {
            const s8 = entry.stack[d];
            const dstF = this._workStack[d];
            for (let k = 0; k < tPix * 4; k++) dstF[k] = s8[k] * inv255;
            if (entry.clips[d]) {
              const c8 = entry.clips[d];
              const cF = this._workClipStack[d];
              for (let k = 0; k < tPix; k++) cF[k] = c8[k] * inv255;
            }
          }
        }

        // Resume from splitOp .. ops.length for this tile!
        this._runOpsRange(ops, splitOp, ops.length, tileX, tileY, tw, th, entry.depth, liveStroke);

        // Copy only the clipped sub-rect intersection into imageData
        const subX0 = Math.max(tileX, r.x);
        const subX1 = Math.min(tileX + tw, r.x + r.w);
        const rootF = this._workStack[0];
        const dst = imageData.data;
        const dw = imageData.width;
        for (let y = subY0; y < subY1; y++) {
          const ly = y - tileY;
          let sOff = (ly * tw + (subX0 - tileX)) * 4;
          let dOff = ((y - r.y) * dw + (subX0 - r.x)) * 4;
          for (let x = subX0; x < subX1; x++, sOff += 4, dOff += 4) {
            const ra = rootF[sOff + 3];
            if (ra >= 0.9999) {
              const rr = rootF[sOff], rg = rootF[sOff + 1], rb = rootF[sOff + 2];
              dst[dOff] = rr <= 0 ? 0 : rr >= 1 ? 255 : (rr * 255 + 0.5) | 0;
              dst[dOff + 1] = rg <= 0 ? 0 : rg >= 1 ? 255 : (rg * 255 + 0.5) | 0;
              dst[dOff + 2] = rb <= 0 ? 0 : rb >= 1 ? 255 : (rb * 255 + 0.5) | 0;
              dst[dOff + 3] = 255;
            } else if (ra <= 0) {
              dst[dOff] = 0; dst[dOff + 1] = 0; dst[dOff + 2] = 0; dst[dOff + 3] = 0;
            } else {
              const invA = 255 / ra;
              const cr = rootF[sOff] * invA, cg = rootF[sOff + 1] * invA, cb = rootF[sOff + 2] * invA;
              dst[dOff] = cr <= 0 ? 0 : cr >= 255 ? 255 : (cr + 0.5) | 0;
              dst[dOff + 1] = cg <= 0 ? 0 : cg >= 255 ? 255 : (cg + 0.5) | 0;
              dst[dOff + 2] = cb <= 0 ? 0 : cb >= 255 ? 255 : (cb + 0.5) | 0;
              dst[dOff + 3] = ra >= 1 ? 255 : (ra * 255 + 0.5) | 0;
            }
          }
        }
      }
    }

    this.lastComposeStats = {
      totalOps: ops.length,
      opsRun: ops.length - splitOp,
      cacheSplitOp: splitOp,
      cacheHits: hits,
      cacheMisses: misses,
      usedCache: true
    };
    return r;
  };

  CompositingDocument.prototype.sampleCompositePixel = function (x, y, includePaper) {
    const xi = Math.floor(x), yi = Math.floor(y);
    if (xi < 0 || yi < 0 || xi >= this.width || yi >= this.height) return null;
    const dummy = { width: 1, height: 1, data: new Uint8ClampedArray(4) };
    this.composeToImageData(dummy, xi, yi, 1, 1, includePaper);
    return [dummy.data[0], dummy.data[1], dummy.data[2], dummy.data[3]];
  };

  // Sample exact straight-alpha pixel from the active layer only (Stage 3A Eyedropper current-layer option!)
  CompositingDocument.prototype.sampleActiveLayerPixel = function (x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    if (xi < 0 || yi < 0 || xi >= this.width || yi >= this.height) return null;
    const node = this.getActiveLayer();
    if (!node || node.kind !== 'layer') return [0, 0, 0, 0];
    const off = (yi * this.width + xi) * 4;
    const a = node.pixels[off + 3];
    if (a === 0) return [0, 0, 0, 0];
    const inv = 255 / a;
    return [
      Math.min(255, Math.round(node.pixels[off] * inv)),
      Math.min(255, Math.round(node.pixels[off + 1] * inv)),
      Math.min(255, Math.round(node.pixels[off + 2] * inv)),
      a
    ];
  };

  // Ultra-fast 8-bit/32-bit normal-only composite for full-document rebuilds on tab switch (zero float conversion, 4-px zero-skip!)
  CompositingDocument.prototype._composeSimpleNormal8 = function (imageData, ops, rx, ry, rw, rh, withPaper) {
    const dst = imageData.data;
    const dw = imageData.width;
    const dst32 = new Uint32Array(dst.buffer, dst.byteOffset, dst.byteLength >> 2);
    const docW = this.width;

    // Fill background (paper or transparent) in 32-bit words
    const paperWord = withPaper
      ? ((255 << 24) | (this.paperColor.b << 16) | (this.paperColor.g << 8) | this.paperColor.r) >>> 0
      : 0;
    if (rw === dw) {
      dst32.fill(paperWord, 0, dw * rh);
    } else {
      for (let row = 0; row < rh; row++) {
        dst32.fill(paperWord, row * dw, row * dw + rw);
      }
    }

    const inv255 = 1 / 255;
    for (let oi = 0; oi < ops.length; oi++) {
      const op = ops[oi];
      const node = op.node;
      const lp = node.pixels;
      const lp32 = node.pixels32 || (node.pixels32 = new Uint32Array(lp.buffer, lp.byteOffset, lp.byteLength >> 2));
      const effOp = op.effOpacity;
      if (effOp <= 0) continue;
      const fullOp = effOp >= 0.9999;

      for (let row = 0; row < rh; row++) {
        let docOff = (ry + row) * docW + rx;
        let dIdx = row * dw;
        for (let col = 0; col < rw; ) {
          if (col + 4 <= rw && (lp32[docOff] | lp32[docOff + 1] | lp32[docOff + 2] | lp32[docOff + 3]) === 0) {
            col += 4; docOff += 4; dIdx += 4;
            continue;
          }
          const w32 = lp32[docOff];
          if (w32 === 0) {
            col++; docOff++; dIdx++;
            continue;
          }
          const lpOff = docOff * 4;
          const laByte = lp[lpOff + 3];
          if (laByte === 255 && fullOp) {
            dst32[dIdx] = w32;
          } else if (laByte > 0) {
            const dOff = dIdx * 4;
            const la = laByte * inv255;
            const sa = la * effOp;
            const sc = fullOp ? 1 : effOp;
            const sr = lp[lpOff] * sc, sg = lp[lpOff + 1] * sc, sb = lp[lpOff + 2] * sc;
            const daByte = dst[dOff + 3];
            if (daByte === 255) {
              const inv = 1 - sa;
              dst[dOff] = (sr + dst[dOff] * inv + 0.5) | 0;
              dst[dOff + 1] = (sg + dst[dOff + 1] * inv + 0.5) | 0;
              dst[dOff + 2] = (sb + dst[dOff + 2] * inv + 0.5) | 0;
            } else if (daByte === 0) {
              const invSa = 1 / sa;
              dst[dOff] = Math.min(255, (sr * invSa + 0.5) | 0);
              dst[dOff + 1] = Math.min(255, (sg * invSa + 0.5) | 0);
              dst[dOff + 2] = Math.min(255, (sb * invSa + 0.5) | 0);
              dst[dOff + 3] = Math.min(255, (sa * 255 + 0.5) | 0);
            } else {
              const da = daByte * inv255;
              const inv = 1 - sa;
              const outA = sa + da * inv;
              const invOut = outA > 0 ? (1 / outA) : 0;
              dst[dOff] = Math.min(255, ((sr + dst[dOff] * da * inv) * invOut + 0.5) | 0);
              dst[dOff + 1] = Math.min(255, ((sg + dst[dOff + 1] * da * inv) * invOut + 0.5) | 0);
              dst[dOff + 2] = Math.min(255, ((sb + dst[dOff + 2] * da * inv) * invOut + 0.5) | 0);
              dst[dOff + 3] = Math.min(255, (outA * 255 + 0.5) | 0);
            }
          }
          col++; docOff++; dIdx++;
        }
      }
    }
  };

  CompositingDocument.prototype.syncToCanvas = function (docCtx, scratch256, rect, includePaper) {
    const r = clampRect(rect || { x: 0, y: 0, w: this.width, h: this.height }, this.width, this.height);
    if (!r) return null;
    // Skip populating per-tile stroke cache on large non-stroke full-document syncs (e.g. tab switches)!
    const skipCache = !this.strokeActive && (r.w * r.h >= this.width * this.height * 0.5);
    for (let ty = r.y; ty < r.y + r.h; ty += CHUNK_SIZE) {
      const bh = Math.min(CHUNK_SIZE, r.y + r.h - ty);
      for (let tx = r.x; tx < r.x + r.w; tx += CHUNK_SIZE) {
        const bw = Math.min(CHUNK_SIZE, r.x + r.w - tx);
        this.composeToImageData(scratch256, tx, ty, bw, bh, includePaper, skipCache);
        docCtx.putImageData(scratch256, tx, ty, 0, 0, bw, bh);
      }
    }
    return r;
  };

  // Sparse tile-aware sync: skips untouched interior pixels and merges horizontal runs up to 256px wide!
  CompositingDocument.prototype.syncDirtyRegionToCanvas = function (docCtx, scratch256, region, includePaper) {
    if (!region || !region.rect) return null;
    const r = region.rect;
    if (region.all || !region.tiles || region.tiles.length === 0 || (region.tiles.length * TILE_SIZE * TILE_SIZE >= r.w * r.h * 0.5)) {
      return this.syncToCanvas(docCtx, scratch256, r, includePaper);
    }
    const txCount = this.tilesX;
    const w = this.width, h = this.height;
    const tiles = region.tiles;
    tiles.sort((a, b) => a - b);
    const maxRun = Math.max(1, (CHUNK_SIZE / TILE_SIZE) | 0);
    if (!this._scratchTileStrip) {
      this._scratchTileStrip = docCtx.createImageData(CHUNK_SIZE, TILE_SIZE);
    }
    const strip = this._scratchTileStrip;
    let i = 0;
    while (i < tiles.length) {
      const idx0 = tiles[i];
      const ty = (idx0 / txCount) | 0;
      const tx0 = idx0 % txCount;
      let run = 1;
      while (run < maxRun && i + run < tiles.length && tiles[i + run] === idx0 + run && (tx0 + run) < txCount) {
        run++;
      }
      const rx = tx0 * TILE_SIZE;
      const ry = ty * TILE_SIZE;
      const rw = Math.min(run * TILE_SIZE, w - rx);
      const rh = Math.min(TILE_SIZE, h - ry);
      this.composeToImageData(strip, rx, ry, rw, rh, includePaper);
      docCtx.putImageData(strip, rx, ry, 0, 0, rw, rh);
      i += run;
    }
    return r;
  };

  // ==================== TREE HISTORY MANAGER (SWAP-IN-PLACE TILES + FULL TREE UNDO) ====================

  function captureLayerTiles(layer, tileIndices, tilesX) {
    const w = layer.width, h = layer.height, src = layer.pixels;
    const entries = [];
    let bytes = 0;
    for (let i = 0; i < tileIndices.length; i++) {
      const idx = tileIndices[i];
      const tx = idx % tilesX, ty = (idx / tilesX) | 0;
      const rx = tx * TILE_SIZE, ry = ty * TILE_SIZE;
      const rw = Math.min(TILE_SIZE, w - rx), rh = Math.min(TILE_SIZE, h - ry);
      const buf = new Uint8ClampedArray(rw * rh * 4);
      const rowBytes = rw * 4;
      for (let row = 0; row < rh; row++) {
        const sOff = ((ry + row) * w + rx) * 4;
        buf.set(src.subarray(sOff, sOff + rowBytes), row * rowBytes);
      }
      entries.push({ idx, x: rx, y: ry, w: rw, h: rh, data: buf });
      bytes += buf.byteLength;
    }
    return { entries, bytes };
  }

  function swapLayerTilesInPlace(layer, tileEntries) {
    const w = layer.width, px = layer.pixels;
    let dirty = null;
    for (let i = 0; i < tileEntries.length; i++) {
      const t = tileEntries[i];
      const saved = t.data;
      const rowBytes = t.w * 4;
      const tmp = new Uint8ClampedArray(rowBytes);
      for (let row = 0; row < t.h; row++) {
        const pOff = ((t.y + row) * w + t.x) * 4;
        const sOff = row * rowBytes;
        tmp.set(px.subarray(pOff, pOff + rowBytes));
        px.set(saved.subarray(sOff, sOff + rowBytes), pOff);
        saved.set(tmp, sOff);
      }
      dirty = unionRect(dirty, { x: t.x, y: t.y, w: t.w, h: t.h });
    }
    layer.pixelRev = (layer.pixelRev || 0) + 1;
    return dirty;
  }

  function findNonEmptyLayerTiles(layer, tilesX, tilesY) {
    const w = layer.width, h = layer.height, px = layer.pixels;
    const indices = [];
    for (let ty = 0; ty < tilesY; ty++) {
      const ry = ty * TILE_SIZE, rh = Math.min(TILE_SIZE, h - ry);
      for (let tx = 0; tx < tilesX; tx++) {
        const rx = tx * TILE_SIZE, rw = Math.min(TILE_SIZE, w - rx);
        let nonZero = false;
        for (let y = ry; y < ry + rh && !nonZero; y++) {
          let off = (y * w + rx) * 4 + 3;
          const end = off + rw * 4;
          for (; off < end; off += 4) if (px[off] !== 0) { nonZero = true; break; }
        }
        if (nonZero) indices.push(ty * tilesX + tx);
      }
    }
    return indices;
  }

  function CompositingHistory(doc, options) {
    const o = options || {};
    this.doc = doc;
    this.budgetBytes = o.budgetBytes !== undefined ? o.budgetBytes : (512 * 1024 * 1024);
    this.undoStack = [];
    this.redoStack = [];
    this.totalBytes = 0;
    this.peakBytes = 0;
    this.droppedCount = 0;
    this._nextRev = 0;
    this._baseRev = 0;
    this._savedRev = o.initialUnsaved ? null : 0;
    this.onHistoryChange = typeof o.onHistoryChange === 'function' ? o.onHistoryChange : null;
  }

  Object.defineProperty(CompositingHistory.prototype, 'hasUnsavedChanges', {
    get: function () { return this.isUnsaved(); },
    set: function (v) { if (!v) this.markSaved(); else this._savedRev = null; },
    enumerable: true,
    configurable: true
  });

  CompositingHistory.prototype.getCurrentRev = function () {
    return this.undoStack.length > 0 ? this.undoStack[this.undoStack.length - 1].rev : this._baseRev;
  };

  CompositingHistory.prototype.isUnsaved = function () {
    return this._savedRev === null || this.getCurrentRev() !== this._savedRev;
  };

  CompositingHistory.prototype.markSaved = function () {
    this._savedRev = this.getCurrentRev();
  };

  CompositingHistory.prototype.beginSave = function () {
    return { rev: this.getCurrentRev(), startedAt: Date.now() };
  };

  CompositingHistory.prototype._isRevReachable = function (rev) {
    if (rev === this._baseRev) return true;
    for (let i = 0; i < this.undoStack.length; i++) if (this.undoStack[i].rev === rev) return true;
    for (let i = 0; i < this.redoStack.length; i++) if (this.redoStack[i].rev === rev) return true;
    return false;
  };

  CompositingHistory.prototype.completeSave = function (token) {
    const rev = (token && typeof token === 'object') ? token.rev : token;
    if (typeof rev !== 'number') return false;
    if (this._isRevReachable(rev)) {
      this._savedRev = rev;
      return true;
    }
    this._savedRev = null;
    return false;
  };

  CompositingHistory.prototype.dropOldestUndo = function () {
    if (this.undoStack.length === 0) return 0;
    const dropped = this.undoStack.shift();
    if (this._savedRev !== null && this._savedRev === this._baseRev) {
      this._savedRev = null; // saved state was before the dropped step and can no longer be reached by undo
    }
    this._baseRev = dropped.rev;
    this.totalBytes = Math.max(0, this.totalBytes - dropped.bytes);
    this.droppedCount++;
    return dropped.bytes;
  };

  CompositingHistory.prototype._recomputeBytes = function () {
    let sum = 0;
    for (let i = 0; i < this.undoStack.length; i++) sum += this.undoStack[i].bytes;
    for (let i = 0; i < this.redoStack.length; i++) sum += this.redoStack[i].bytes;
    this.totalBytes = sum;
    if (sum > this.peakBytes) this.peakBytes = sum;
  };

  CompositingHistory.prototype._enforceBudget = function () {
    this._recomputeBytes();
    while (this.totalBytes > this.budgetBytes && this.undoStack.length > 0) {
      this.dropOldestUndo();
    }
    while (this.totalBytes > this.budgetBytes && this.redoStack.length > 0) {
      const dropped = this.redoStack.shift();
      if (this._savedRev !== null && dropped.rev === this._savedRev) this._savedRev = null;
      this.totalBytes = Math.max(0, this.totalBytes - dropped.bytes);
      this.droppedCount++;
    }
  };

  CompositingHistory.prototype.push = function (entry) {
    if (this._savedRev !== null && this.redoStack.length > 0) {
      for (let i = 0; i < this.redoStack.length; i++) {
        if (this.redoStack[i].rev === this._savedRev) {
          this._savedRev = null; // branched past the saved state -> permanently unsaved until saved again (DC1)
          break;
        }
      }
    }
    this.redoStack.length = 0;
    entry.rev = ++this._nextRev;
    if (entry.kind === 'layerTiles' || entry.kind === 'applyMask' || entry.kind === 'vectorStrokes' || entry.kind === 'rasterizeVector') {
      const nd = this.doc.getLayerById(entry.nodeId);
      if (nd) nd.pixelRev = (nd.pixelRev || 0) + 1;
    } else if (entry.kind === 'mergeDown') {
      const nd = this.doc.getLayerById(entry.targetId);
      if (nd) nd.pixelRev = (nd.pixelRev || 0) + 1;
    } else if (entry.kind === 'maskTiles') {
      const nd = this.doc.getLayerById(entry.nodeId);
      if (nd && nd.mask) nd.mask.rev = (nd.mask.rev || 0) + 1;
    }
    this.undoStack.push(entry);
    this._enforceBudget();
    if (this.onHistoryChange) this.onHistoryChange(this);
  };

  CompositingHistory.prototype.canUndo = function () { return !this.doc.strokeActive && this.undoStack.length > 0; };
  CompositingHistory.prototype.canRedo = function () { return !this.doc.strokeActive && this.redoStack.length > 0; };

  CompositingHistory.prototype.checkEditPermission = function (action) {
    const node = this.doc.getActiveLayer();
    if (!node) return { ok: false, reason: 'No active layer', layerId: null };
    const eff = this.doc.getEffectiveState(node.id);
    if (!eff.visible) return { ok: false, reason: `Layer "${node.name}" is hidden`, layerId: node.id };
    if (eff.locked) return { ok: false, reason: `Layer "${node.name}" is locked`, layerId: node.id };
    if (this.doc.paintTarget === 'mask') {
      if (!node.mask) return { ok: false, reason: `Layer "${node.name}" has no mask`, layerId: node.id };
      return { ok: true, layerId: node.id };
    }
    if (node.kind === 'group') return { ok: false, reason: `Cannot paint directly on group "${node.name}" (select a layer or add a mask)`, layerId: node.id };
    if (node.kind === 'adjustment') return { ok: false, reason: `Adjustment "${node.name}" has no pixels (add a mask to paint on it)`, layerId: node.id };
    if (node.isVector && node.newerEngineLocked) return { ok: false, reason: `Vector layer "${node.name}" uses a newer stroke engine and is locked`, layerId: node.id };
    if (action === 'clear' && node.alphaLock) return { ok: false, reason: `Layer "${node.name}" is alpha-locked`, layerId: node.id };
    return { ok: true, layerId: node.id };
  };

  CompositingHistory.prototype.commitActiveStroke = function () {
    const doc = this.doc;
    const node = doc.getLayerById(doc.strokeNodeId);
    if (!node || doc.touchedTiles.length === 0) {
      doc.commitStroke();
      return { tilesCommitted: 0, undoBytes: 0, layerId: null };
    }
    const target = doc.strokeTarget;
    if (target === 'mask' && node.mask) {
      const cap = M.captureMaskTiles(node.mask, doc.touchedTiles, doc.tilesX);
      const res = doc.commitStroke();
      this.push({
        kind: 'maskTiles',
        nodeId: node.id,
        tiles: cap.entries,
        bytes: cap.bytes,
        prevActiveId: doc.activeLayerId,
        nextActiveId: doc.activeLayerId,
        prevTarget: 'mask',
        nextTarget: 'mask'
      });
      return { tilesCommitted: res.tilesCommitted, undoBytes: cap.bytes, layerId: node.id };
    }
    if (node.kind === 'layer') {
      const cap = captureLayerTiles(node, doc.touchedTiles, doc.tilesX);
      const res = doc.commitStroke();
      this.push({
        kind: 'layerTiles',
        nodeId: node.id,
        tiles: cap.entries,
        bytes: cap.bytes,
        prevActiveId: doc.activeLayerId,
        nextActiveId: doc.activeLayerId,
        prevTarget: 'layer',
        nextTarget: 'layer'
      });
      return { tilesCommitted: res.tilesCommitted, undoBytes: cap.bytes, layerId: node.id };
    }
    doc.commitStroke();
    return { tilesCommitted: 0, undoBytes: 0, layerId: null };
  };

  CompositingHistory.prototype._getParentList = function (parentId) {
    if (parentId === null || parentId === undefined) return this.doc.rootChildren;
    const p = this.doc.getLayerById(parentId);
    return p && p.kind === 'group' ? p.children : this.doc.rootChildren;
  };

  CompositingHistory.prototype.addNodeAboveActive = function (node) {
    const doc = this.doc;
    const prevActiveId = doc.activeLayerId;
    const prevTarget = doc.paintTarget;
    const info = doc.findNodeInfo(doc.activeLayerId);
    const parentId = info && info.parent ? info.parent.id : null;
    const list = info ? info.list : doc.rootChildren;
    const idx = info ? info.index + 1 : list.length;
    node.parentId = parentId;
    list.splice(idx, 0, node);
    doc.activeLayerId = node.id;
    doc.paintTarget = 'layer';
    doc.invalidateStructure();
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    this.push({
      kind: 'addNode',
      node,
      parentId,
      index: idx,
      bytes: 128,
      prevActiveId,
      nextActiveId: node.id,
      prevTarget,
      nextTarget: 'layer'
    });
    return node;
  };

  CompositingHistory.prototype.addLayerAboveActive = function (name) {
    return this.addNodeAboveActive(createLayerNode(this.doc.width, this.doc.height, name));
  };

  CompositingHistory.prototype.addVectorLayerAboveActive = function (name) {
    return this.addNodeAboveActive(createVectorLayerNode(this.doc.width, this.doc.height, name));
  };

  function computeVectorDiffDirtyRect(prevStrokes, nextStrokes, docW, docH) {
    const VR = ns.vectorRenderer;
    const VB = ns.vectorBezier;
    if (!VR || !VB) return { x: 0, y: 0, w: docW, h: docH };
    const prevSet = new Set(prevStrokes || []);
    const nextSet = new Set(nextStrokes || []);
    let bbox = null;
    for (let i = 0; i < (prevStrokes || []).length; i++) {
      const s = prevStrokes[i];
      if (!nextSet.has(s)) {
        if (!s._bbox) VB.computeStrokeBboxes(s);
        bbox = VR.unionBboxes(bbox, s._bbox);
      }
    }
    for (let i = 0; i < (nextStrokes || []).length; i++) {
      const s = nextStrokes[i];
      if (!prevSet.has(s)) {
        if (!s._bbox) VB.computeStrokeBboxes(s);
        bbox = VR.unionBboxes(bbox, s._bbox);
      }
    }
    const r = VR.bboxToRect(bbox);
    return r ? clampRect(r, docW, docH) : null;
  }

  CompositingHistory.prototype.addVectorStroke = function (nodeId, stroke) {
    const doc = this.doc;
    const node = doc.getLayerById(nodeId || doc.activeLayerId);
    if (!node || !node.isVector || node.newerEngineLocked || !stroke) return { ok: false, reason: 'Invalid vector layer' };
    const prevStrokes = (node.strokes || []).slice();
    const nextStrokes = prevStrokes.concat([stroke]);
    if (ns.vectorBezier && !stroke._bbox) ns.vectorBezier.computeStrokeBboxes(stroke);
    const dirtyRect = (ns.vectorRenderer && stroke._bbox)
      ? clampRect(ns.vectorRenderer.bboxToRect(stroke._bbox), doc.width, doc.height)
      : { x: 0, y: 0, w: doc.width, h: doc.height };
    node.strokes = nextStrokes;
    if (ns.vectorRenderer && dirtyRect) {
      ns.vectorRenderer.rerenderVectorLayerRegion(node, dirtyRect, doc);
    }
    this.push({
      kind: 'vectorStrokes',
      nodeId: node.id,
      prevStrokes,
      nextStrokes,
      dirtyRect,
      bytes: Math.max(256, (stroke.anchors ? stroke.anchors.length : 2) * 96),
      prevActiveId: doc.activeLayerId,
      nextActiveId: doc.activeLayerId,
      prevTarget: doc.paintTarget,
      nextTarget: doc.paintTarget
    });
    return { ok: true, stroke, dirtyRect };
  };

  CompositingHistory.prototype.replaceVectorStrokes = function (nodeId, newStrokes, explicitDirtyRect, skipRerender) {
    const doc = this.doc;
    const node = doc.getLayerById(nodeId || doc.activeLayerId);
    if (!node || !node.isVector || node.newerEngineLocked) return { ok: false, reason: 'Invalid vector layer' };
    const prevStrokes = (node.strokes || []).slice();
    const nextStrokes = (newStrokes || []).slice();
    const dirtyRect = explicitDirtyRect
      ? clampRect(explicitDirtyRect, doc.width, doc.height)
      : computeVectorDiffDirtyRect(prevStrokes, nextStrokes, doc.width, doc.height);
    node.strokes = nextStrokes;
    if (!skipRerender && ns.vectorRenderer && dirtyRect) {
      ns.vectorRenderer.rerenderVectorLayerRegion(node, dirtyRect, doc);
    }
    this.push({
      kind: 'vectorStrokes',
      nodeId: node.id,
      prevStrokes,
      nextStrokes,
      dirtyRect,
      bytes: Math.max(256, Math.abs(prevStrokes.length - nextStrokes.length + 2) * 256),
      prevActiveId: doc.activeLayerId,
      nextActiveId: doc.activeLayerId,
      prevTarget: doc.paintTarget,
      nextTarget: doc.paintTarget
    });
    return { ok: true, dirtyRect };
  };

  CompositingHistory.prototype.rasterizeVectorLayer = function (nodeId) {
    const doc = this.doc;
    const node = doc.getLayerById(nodeId || doc.activeLayerId);
    if (!node || !node.isVector) return { ok: false, reason: 'Layer is not a vector layer' };
    const prevStrokes = (node.strokes || []).slice();
    const prevNewerLocked = Boolean(node.newerEngineLocked);
    node.isVector = false;
    node.strokes = null;
    node.newerEngineLocked = false;
    doc.invalidateStructure();
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    this.push({
      kind: 'rasterizeVector',
      nodeId: node.id,
      strokes: prevStrokes,
      newerEngineLocked: prevNewerLocked,
      bytes: Math.max(256, prevStrokes.length * 256),
      prevActiveId: doc.activeLayerId,
      nextActiveId: doc.activeLayerId,
      prevTarget: doc.paintTarget,
      nextTarget: doc.paintTarget
    });
    return { ok: true, layerId: node.id };
  };

  CompositingHistory.prototype.addAdjustmentAboveActive = function (adjustType, params, name) {
    return this.addNodeAboveActive(createAdjustmentNode(adjustType, params, name));
  };

  // New group containing the selected layer/node (stage-3a-compositing.md)
  CompositingHistory.prototype.wrapActiveInGroup = function (name) {
    const doc = this.doc;
    const info = doc.findNodeInfo(doc.activeLayerId);
    if (!info) return null;
    const prevActiveId = doc.activeLayerId;
    const prevTarget = doc.paintTarget;
    const grp = createGroupNode(name || ('Group ' + (doc.rootChildren.length + 1)), true);
    grp.parentId = info.parent ? info.parent.id : null;
    const child = info.node;
    const prevClipped = child.clipped;
    child.clipped = false;
    child.parentId = grp.id;
    grp.children.push(child);
    info.list.splice(info.index, 1, grp);
    doc.activeLayerId = grp.id;
    doc.paintTarget = 'layer';
    doc.invalidateStructure();
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    this.push({
      kind: 'wrapGroup',
      group: grp,
      child,
      parentId: grp.parentId,
      index: info.index,
      prevClipped,
      bytes: 256,
      prevActiveId,
      nextActiveId: grp.id,
      prevTarget,
      nextTarget: 'layer'
    });
    return grp;
  };

  CompositingHistory.prototype.duplicateActiveNode = function () {
    const doc = this.doc;
    const info = doc.findNodeInfo(doc.activeLayerId);
    if (!info) return null;
    const copy = cloneNodeSubtree(info.node, ' copy');
    return this.addNodeAboveActive(copy);
  };

  CompositingHistory.prototype.canMergeDown = function (nodeId) {
    const doc = this.doc;
    const info = doc.findNodeInfo(nodeId || doc.activeLayerId);
    if (!info) return { ok: false, reason: 'Layer not found' };
    const node = info.node;
    if (node.kind === 'group') return { ok: false, reason: 'Groups cannot be merged down directly' };
    if (info.index <= 0) return { ok: false, reason: 'No layer below to merge into' };
    const target = info.list[info.index - 1];
    if (!target || target.kind !== 'layer') return { ok: false, reason: 'Layer below must be a paint or vector layer' };
    if (!node.visible || !target.visible) return { ok: false, reason: 'Show both layers before merging down' };
    if (doc.getEffectiveState(node.id).locked || doc.getEffectiveState(target.id).locked) {
      return { ok: false, reason: 'Unlock both layers before merging down' };
    }
    if ((node.isVector && node.newerEngineLocked) || (target.isVector && target.newerEngineLocked)) {
      return { ok: false, reason: 'Cannot merge a locked newer-engine vector layer' };
    }
    return {
      ok: true,
      node,
      target,
      list: info.list,
      parentId: info.parent ? info.parent.id : null,
      index: info.index
    };
  };

  CompositingHistory.prototype.mergeDown = function (nodeId) {
    const check = this.canMergeDown(nodeId);
    if (!check.ok) return { ok: false, reason: check.reason };
    const doc = this.doc;
    const { node, target, list, parentId, index } = check;
    const prevActiveId = doc.activeLayerId;
    const prevTarget = doc.paintTarget;
    const prevTargetIsVector = Boolean(target.isVector);
    const prevTargetStrokes = target.isVector ? (target.strokes || []).slice() : null;
    const prevTargetNewerLocked = Boolean(target.newerEngineLocked);

    const canVectorMerge = (
      node.kind === 'layer' &&
      node.isVector &&
      target.isVector &&
      (node.blendMode || 'normal') === 'normal' &&
      (node.opacity === undefined || node.opacity >= 0.9999) &&
      !node.clipped &&
      (!node.mask || !node.mask.enabled)
    );

    if (canVectorMerge) {
      const addedStrokes = (node.strokes || []).map(s =>
        (ns.vectorBezier && ns.vectorBezier.cloneVectorStroke) ? ns.vectorBezier.cloneVectorStroke(s, false) : s
      );
      const nextTargetStrokes = prevTargetStrokes.concat(addedStrokes);
      list.splice(index, 1);
      target.strokes = nextTargetStrokes;
      if (ns.vectorRenderer) {
        ns.vectorRenderer.rerenderVectorLayerRegion(target, { x: 0, y: 0, w: doc.width, h: doc.height }, doc);
      }
      doc.activeLayerId = target.id;
      doc.paintTarget = 'layer';
      doc.invalidateStructure();
      doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
      this.push({
        kind: 'mergeDown',
        vectorMerge: true,
        parentId,
        index,
        removedNode: node,
        targetId: target.id,
        prevTargetIsVector: true,
        prevTargetStrokes,
        prevTargetNewerLocked,
        nextTargetStrokes,
        tiles: null,
        bytes: computeSubtreeBytes(node) + Math.max(256, addedStrokes.length * 128),
        prevActiveId,
        nextActiveId: target.id,
        prevTarget,
        nextTarget: 'layer'
      });
      return { ok: true, targetId: target.id, vectorMerge: true };
    }

    // Pixel composite path (paint/vector layer or adjustment onto target layer)
    const w = doc.width, h = doc.height;
    const inv255 = 1 / 255;
    const tilesToCapture = node.kind === 'adjustment'
      ? findNonEmptyLayerTiles(target, doc.tilesX, doc.tilesY)
      : findNonEmptyLayerTiles(node, doc.tilesX, doc.tilesY);
    const cap = captureLayerTiles(target, tilesToCapture, doc.tilesX);

    if (target.isVector) {
      target.isVector = false;
      target.strokes = null;
      target.newerEngineLocked = false;
    }

    const dst = target.pixels;
    const maskData = (node.mask && node.mask.enabled) ? node.mask.data : null;
    const effOp = clamp01(node.opacity !== undefined ? node.opacity : 1);

    if (node.kind === 'adjustment') {
      if (effOp > 0) {
        const adjType = node.adjustType;
        const adjParams = node.params;
        const adjLut = node._lut;
        const aTmp = doc._adjTmp || new Float32Array(3);
        const total = w * h;
        for (let i = 0, p = 0; i < total; i++, p += 4) {
          const baByte = dst[p + 3];
          if (baByte === 0) continue;
          const strength = maskData ? (effOp * maskData[i] * inv255) : effOp;
          if (strength <= 0) continue;
          const ba = baByte * inv255;
          const invBa = 1 / ba;
          const br = clamp01(dst[p] * inv255 * invBa);
          const bg = clamp01(dst[p + 1] * inv255 * invBa);
          const bb = clamp01(dst[p + 2] * inv255 * invBa);
          B.applyAdjustmentRgb(adjType, adjParams, br, bg, bb, aTmp, adjLut);
          dst[p] = Math.min(255, Math.max(0, Math.round((br + (aTmp[0] - br) * strength) * ba * 255)));
          dst[p + 1] = Math.min(255, Math.max(0, Math.round((bg + (aTmp[1] - bg) * strength) * ba * 255)));
          dst[p + 2] = Math.min(255, Math.max(0, Math.round((bb + (aTmp[2] - bb) * strength) * ba * 255)));
        }
      }
    } else if (effOp > 0) {
      const src = node.pixels;
      const mode = node.blendMode || 'normal';
      const isNormal = mode === 'normal';
      // Clip to target's pixel alpha when node is clipped directly to target (not when both share a lower base)
      const clipToTarget = Boolean(node.clipped && !target.clipped);
      const bTmp = doc._blendTmp || new Float32Array(3);
      const total = w * h;
      for (let i = 0, p = 0; i < total; i++, p += 4) {
        const laByte = src[p + 3];
        if (laByte === 0) continue;
        const la = laByte * inv255;
        const mMul = maskData ? (maskData[i] * inv255) : 1;
        const baByte = dst[p + 3];
        const ba = baByte * inv255;
        const cMul = clipToTarget ? ba : 1;
        const effA = la * mMul * effOp * cMul;
        if (effA <= 0) continue;

        const lr = src[p] * inv255;
        const lg = src[p + 1] * inv255;
        const lb = src[p + 2] * inv255;
        const dr = dst[p] * inv255;
        const dg = dst[p + 1] * inv255;
        const db = dst[p + 2] * inv255;

        let outR, outG, outB, outA;
        if (isNormal) {
          const sc = effA / la;
          const inv = 1 - effA;
          outR = lr * sc + dr * inv;
          outG = lg * sc + dg * inv;
          outB = lb * sc + db * inv;
          outA = effA + ba * inv;
        } else {
          const invLa = 1 / la;
          const csR = clamp01(lr * invLa), csG = clamp01(lg * invLa), csB = clamp01(lb * invLa);
          let mr, mg, mb;
          if (ba <= 0) {
            mr = csR; mg = csG; mb = csB;
          } else {
            const invBa = 1 / ba;
            B.blendRgb(mode, clamp01(dr * invBa), clamp01(dg * invBa), clamp01(db * invBa), csR, csG, csB, bTmp);
            const invAb = 1 - ba;
            mr = invAb * csR + ba * bTmp[0];
            mg = invAb * csG + ba * bTmp[1];
            mb = invAb * csB + ba * bTmp[2];
          }
          const invAs = 1 - effA;
          outR = effA * mr + invAs * dr;
          outG = effA * mg + invAs * dg;
          outB = effA * mb + invAs * db;
          outA = effA + invAs * ba;
        }
        dst[p] = Math.min(255, Math.max(0, Math.round(outR * 255)));
        dst[p + 1] = Math.min(255, Math.max(0, Math.round(outG * 255)));
        dst[p + 2] = Math.min(255, Math.max(0, Math.round(outB * 255)));
        dst[p + 3] = Math.min(255, Math.max(0, Math.round(outA * 255)));
      }
    }

    list.splice(index, 1);
    doc.activeLayerId = target.id;
    doc.paintTarget = 'layer';
    doc.invalidateStructure();
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    this.push({
      kind: 'mergeDown',
      vectorMerge: false,
      parentId,
      index,
      removedNode: node,
      targetId: target.id,
      prevTargetIsVector,
      prevTargetStrokes,
      prevTargetNewerLocked,
      nextTargetStrokes: null,
      tiles: cap.entries,
      bytes: cap.bytes + computeSubtreeBytes(node),
      prevActiveId,
      nextActiveId: target.id,
      prevTarget,
      nextTarget: 'layer'
    });
    return { ok: true, targetId: target.id, vectorMerge: false };
  };

  CompositingHistory.prototype.deleteNode = function (nodeId) {
    const doc = this.doc;
    const info = doc.findNodeInfo(nodeId || doc.activeLayerId);
    if (!info) return { ok: false, reason: 'Layer not found' };
    // Never delete the very last node in the entire document
    if (doc.rootChildren.length <= 1 && info.parent === null && info.node.kind !== 'group') {
      return { ok: false, reason: 'Cannot delete the last remaining layer' };
    }
    const prevActiveId = doc.activeLayerId;
    const prevTarget = doc.paintTarget;
    info.list.splice(info.index, 1);
    let nextActive = null;
    if (info.list.length > 0) {
      nextActive = info.list[Math.min(info.index, info.list.length - 1)].id;
    } else if (info.parent) {
      nextActive = info.parent.id;
    } else if (doc.rootChildren.length > 0) {
      nextActive = doc.rootChildren[0].id;
    }
    doc.activeLayerId = nextActive;
    doc.paintTarget = 'layer';
    doc.invalidateStructure();
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    this.push({
      kind: 'deleteNode',
      node: info.node,
      parentId: info.parent ? info.parent.id : null,
      index: info.index,
      bytes: computeSubtreeBytes(info.node),
      prevActiveId,
      nextActiveId: nextActive,
      prevTarget,
      nextTarget: 'layer'
    });
    return { ok: true, node: info.node };
  };

  // Reorder / reparent node into (targetParentId, targetIndex) with cycle protection (LM11!)
  CompositingHistory.prototype.moveNode = function (nodeId, targetParentId, targetIndex) {
    const doc = this.doc;
    const info = doc.findNodeInfo(nodeId);
    if (!info) return { ok: false, reason: 'Node not found' };
    if (targetParentId !== null && doc.isDescendant(nodeId, targetParentId)) {
      return { ok: false, reason: 'Cannot move a group inside itself' };
    }
    const oldParentId = info.parent ? info.parent.id : null;
    const oldIndex = info.index;
    const dstList = this._getParentList(targetParentId);
    let insIdx = Math.max(0, Math.min(dstList.length, targetIndex));
    if (oldParentId === targetParentId && oldIndex === insIdx) return { ok: true, changed: false };

    info.list.splice(oldIndex, 1);
    if (oldParentId === targetParentId && oldIndex < insIdx) insIdx--;
    insIdx = Math.max(0, Math.min(dstList.length, insIdx));
    info.node.parentId = targetParentId;
    dstList.splice(insIdx, 0, info.node);

    doc.invalidateStructure();
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    this.push({
      kind: 'moveNode',
      nodeId,
      oldParentId,
      oldIndex,
      newParentId: targetParentId,
      newIndex: insIdx,
      bytes: 128,
      prevActiveId: doc.activeLayerId,
      nextActiveId: doc.activeLayerId,
      prevTarget: doc.paintTarget,
      nextTarget: doc.paintTarget
    });
    return { ok: true, changed: true };
  };

  CompositingHistory.prototype.setNodeProp = function (nodeId, prop, newVal, explicitOldVal) {
    const doc = this.doc;
    const node = doc.getLayerById(nodeId);
    if (!node) return false;
    const oldVal = explicitOldVal !== undefined ? explicitOldVal : node[prop];
    if (oldVal === newVal) return false;
    node[prop] = newVal;
    if (prop === 'visible' || prop === 'isolated' || prop === 'clipped' || prop === 'opacity' || prop === 'blendMode') {
      doc.invalidateStructure();
      doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    }
    this.push({
      kind: 'prop',
      nodeId,
      prop,
      oldVal,
      newVal,
      bytes: 96,
      prevActiveId: doc.activeLayerId,
      nextActiveId: doc.activeLayerId,
      prevTarget: doc.paintTarget,
      nextTarget: doc.paintTarget
    });
    return true;
  };

  CompositingHistory.prototype.setAdjustmentParams = function (nodeId, newParams, explicitOldParams) {
    const doc = this.doc;
    const node = doc.getLayerById(nodeId);
    if (!node || node.kind !== 'adjustment') return false;
    const oldP = explicitOldParams ? Object.assign({}, explicitOldParams) : Object.assign({}, node.params);
    const nextP = Object.assign({}, newParams);
    if (JSON.stringify(oldP) === JSON.stringify(nextP)) return false;
    node.params = nextP;
    if (node.adjustType === 'levels') node._lut = B.buildLevelsLut(nextP);
    doc.invalidateCache();
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    this.push({
      kind: 'adjParams',
      nodeId,
      oldParams: oldP,
      newParams: nextP,
      bytes: 128,
      prevActiveId: doc.activeLayerId,
      nextActiveId: doc.activeLayerId,
      prevTarget: doc.paintTarget,
      nextTarget: doc.paintTarget
    });
    return true;
  };

  CompositingHistory.prototype.addMask = function (nodeId) {
    const doc = this.doc;
    const node = doc.getLayerById(nodeId || doc.activeLayerId);
    if (!node || node.mask) return null;
    const prevTarget = doc.paintTarget;
    const mask = new M.GrayMask(doc.width, doc.height, 255);
    node.mask = mask;
    doc.activeLayerId = node.id;
    doc.paintTarget = 'mask';
    doc.invalidateStructure();
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    this.push({
      kind: 'addMask',
      nodeId: node.id,
      mask,
      bytes: 128,
      prevActiveId: doc.activeLayerId,
      nextActiveId: node.id,
      prevTarget,
      nextTarget: 'mask'
    });
    return mask;
  };

  CompositingHistory.prototype.deleteMask = function (nodeId) {
    const doc = this.doc;
    const node = doc.getLayerById(nodeId || doc.activeLayerId);
    if (!node || !node.mask) return false;
    const prevTarget = doc.paintTarget;
    const oldMask = node.mask;
    node.mask = null;
    if (doc.activeLayerId === node.id) doc.paintTarget = 'layer';
    doc.invalidateStructure();
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    this.push({
      kind: 'deleteMask',
      nodeId: node.id,
      mask: oldMask,
      bytes: oldMask.data.byteLength,
      prevActiveId: doc.activeLayerId,
      nextActiveId: doc.activeLayerId,
      prevTarget,
      nextTarget: doc.paintTarget
    });
    return true;
  };

  CompositingHistory.prototype.toggleMaskEnabled = function (nodeId) {
    const doc = this.doc;
    const node = doc.getLayerById(nodeId || doc.activeLayerId);
    if (!node || !node.mask) return false;
    const oldVal = node.mask.enabled;
    node.mask.enabled = !oldVal;
    doc.invalidateStructure();
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    this.push({
      kind: 'maskEnabled',
      nodeId: node.id,
      oldVal,
      newVal: !oldVal,
      bytes: 64,
      prevActiveId: doc.activeLayerId,
      nextActiveId: doc.activeLayerId,
      prevTarget: doc.paintTarget,
      nextTarget: doc.paintTarget
    });
    return true;
  };

  // Apply (bake) a mask permanently into a paint layer's premultiplied RGBA pixels and remove the mask (1 undo step!)
  CompositingHistory.prototype.applyMaskToLayer = function (nodeId) {
    const doc = this.doc;
    const node = doc.getLayerById(nodeId || doc.activeLayerId);
    if (!node || node.kind !== 'layer' || !node.mask) return false;
    const tiles = findNonEmptyLayerTiles(node, doc.tilesX, doc.tilesY);
    const cap = captureLayerTiles(node, tiles, doc.tilesX);
    const oldMask = node.mask;
    const px = node.pixels;
    const md = oldMask.data;
    const inv255 = 1 / 255;
    if (oldMask.enabled) {
      for (let i = 0, p = 0; i < md.length; i++, p += 4) {
        if (px[p + 3] === 0) continue;
        const m = md[i] * inv255;
        if (m >= 1) continue;
        px[p] = Math.round(px[p] * m);
        px[p + 1] = Math.round(px[p + 1] * m);
        px[p + 2] = Math.round(px[p + 2] * m);
        px[p + 3] = Math.round(px[p + 3] * m);
      }
    }
    const prevTarget = doc.paintTarget;
    node.mask = null;
    if (doc.activeLayerId === node.id) doc.paintTarget = 'layer';
    doc.invalidateStructure();
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    this.push({
      kind: 'applyMask',
      nodeId: node.id,
      mask: oldMask,
      tiles: cap.entries,
      bytes: cap.bytes + oldMask.data.byteLength,
      prevActiveId: doc.activeLayerId,
      nextActiveId: doc.activeLayerId,
      prevTarget,
      nextTarget: doc.paintTarget
    });
    return true;
  };

  CompositingHistory.prototype.clearActive = function () {
    const perm = this.checkEditPermission('clear');
    if (!perm.ok) return perm;
    const doc = this.doc;
    const node = doc.getActiveLayer();
    const sel = doc.selectionMask && doc.selectionMask.enabled ? doc.selectionMask.data : null;

    if (doc.paintTarget === 'mask' && node.mask) {
      const allTiles = [];
      for (let i = 0; i < doc.tilesX * doc.tilesY; i++) allTiles.push(i);
      const cap = M.captureMaskTiles(node.mask, allTiles, doc.tilesX);
      if (sel) {
        const md = node.mask.data;
        const inv255 = 1 / 255;
        for (let i = 0; i < md.length; i++) {
          const s = sel[i];
          if (s === 0) continue;
          if (s === 255) md[i] = 255;
          else md[i] = Math.round(md[i] + (255 - md[i]) * (s * inv255));
        }
      } else {
        node.mask.fill(255);
      }
      doc.invalidateCache();
      doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
      this.push({
        kind: 'maskTiles',
        nodeId: node.id,
        tiles: cap.entries,
        bytes: cap.bytes,
        prevActiveId: doc.activeLayerId,
        nextActiveId: doc.activeLayerId,
        prevTarget: 'mask',
        nextTarget: 'mask'
      });
      return { ok: true, changed: true, layerId: node.id };
    }
    if (node.isVector && !sel) {
      if (!node.strokes || node.strokes.length === 0) return { ok: true, changed: false, layerId: node.id };
      this.replaceVectorStrokes(node.id, [], { x: 0, y: 0, w: doc.width, h: doc.height });
      return { ok: true, changed: true, layerId: node.id };
    }
    const nonEmpty = findNonEmptyLayerTiles(node, doc.tilesX, doc.tilesY);
    if (nonEmpty.length === 0) return { ok: true, changed: false, layerId: node.id };
    const cap = captureLayerTiles(node, nonEmpty, doc.tilesX);
    if (sel) {
      const px = node.pixels;
      const inv255 = 1 / 255;
      for (let i = 0, p = 0; i < sel.length; i++, p += 4) {
        const s = sel[i];
        if (s === 0 || px[p + 3] === 0) continue;
        if (s === 255) {
          px[p] = 0; px[p + 1] = 0; px[p + 2] = 0; px[p + 3] = 0;
        } else {
          const keep = 1 - s * inv255;
          px[p] = Math.round(px[p] * keep);
          px[p + 1] = Math.round(px[p + 1] * keep);
          px[p + 2] = Math.round(px[p + 2] * keep);
          px[p + 3] = Math.round(px[p + 3] * keep);
        }
      }
    } else {
      node.pixels.fill(0);
    }
    doc.invalidateCache();
    doc.markDirty({ x: 0, y: 0, w: doc.width, h: doc.height });
    this.push({
      kind: 'layerTiles',
      nodeId: node.id,
      tiles: cap.entries,
      bytes: cap.bytes,
      prevActiveId: doc.activeLayerId,
      nextActiveId: doc.activeLayerId,
      prevTarget: 'layer',
      nextTarget: 'layer'
    });
    return { ok: true, changed: true, layerId: node.id };
  };

  CompositingHistory.prototype.importImageAsLayer = function (imgSource, name) {
    const doc = this.doc;
    const sw = imgSource.naturalWidth || imgSource.width;
    const sh = imgSource.naturalHeight || imgSource.height;
    const scale = Math.min(1, doc.width / Math.max(1, sw), doc.height / Math.max(1, sh));
    const dw = Math.max(1, Math.round(sw * scale));
    const dh = Math.max(1, Math.round(sh * scale));
    const ox = Math.floor((doc.width - dw) * 0.5);
    const oy = Math.floor((doc.height - dh) * 0.5);

    const tmp = document.createElement('canvas');
    tmp.width = dw; tmp.height = dh;
    const tctx = tmp.getContext('2d');
    tctx.imageSmoothingEnabled = true;
    tctx.imageSmoothingQuality = 'high';
    tctx.drawImage(imgSource, 0, 0, dw, dh);
    const srcData = tctx.getImageData(0, 0, dw, dh).data;

    const lay = createLayerNode(doc.width, doc.height, name || 'Imported');
    const dst = lay.pixels;
    for (let y = 0; y < dh; y++) {
      const dstRow = (oy + y) * doc.width + ox;
      const srcRow = y * dw;
      for (let x = 0; x < dw; x++) {
        const s = (srcRow + x) * 4;
        const a = srcData[s + 3];
        if (a === 0) continue;
        const d = (dstRow + x) * 4;
        if (a === 255) {
          dst[d] = srcData[s]; dst[d + 1] = srcData[s + 1]; dst[d + 2] = srcData[s + 2]; dst[d + 3] = 255;
        } else {
          const af = a / 255;
          dst[d] = Math.round(srcData[s] * af);
          dst[d + 1] = Math.round(srcData[s + 1] * af);
          dst[d + 2] = Math.round(srcData[s + 2] * af);
          dst[d + 3] = a;
        }
      }
    }
    return this.addNodeAboveActive(lay);
  };

  CompositingHistory.prototype._applyStep = function (step, isUndo) {
    const doc = this.doc;
    let dirtyRect = null;
    const dirtyNodeIds = [];

    if (step.kind === 'layerTiles') {
      const node = doc.getLayerById(step.nodeId);
      if (node && node.kind === 'layer') {
        dirtyRect = swapLayerTilesInPlace(node, step.tiles);
        dirtyNodeIds.push(node.id);
      }
    } else if (step.kind === 'maskTiles') {
      const node = doc.getLayerById(step.nodeId);
      if (node && node.mask) {
        dirtyRect = M.swapMaskTilesInPlace(node.mask, step.tiles);
        dirtyNodeIds.push(node.id);
      }
    } else if (step.kind === 'addNode') {
      const list = this._getParentList(step.parentId);
      if (isUndo) {
        const idx = list.findIndex(n => n.id === step.node.id);
        if (idx >= 0) list.splice(idx, 1);
        step.bytes = computeSubtreeBytes(step.node);
      } else {
        step.node.parentId = step.parentId;
        list.splice(Math.max(0, Math.min(list.length, step.index)), 0, step.node);
        step.bytes = 128;
        dirtyNodeIds.push(step.node.id);
      }
      doc.invalidateStructure();
      dirtyRect = { x: 0, y: 0, w: doc.width, h: doc.height };
    } else if (step.kind === 'deleteNode') {
      const list = this._getParentList(step.parentId);
      if (isUndo) {
        step.node.parentId = step.parentId;
        list.splice(Math.max(0, Math.min(list.length, step.index)), 0, step.node);
        step.bytes = 128;
        dirtyNodeIds.push(step.node.id);
      } else {
        const idx = list.findIndex(n => n.id === step.node.id);
        if (idx >= 0) list.splice(idx, 1);
        step.bytes = computeSubtreeBytes(step.node);
      }
      doc.invalidateStructure();
      dirtyRect = { x: 0, y: 0, w: doc.width, h: doc.height };
    } else if (step.kind === 'wrapGroup') {
      const list = this._getParentList(step.parentId);
      if (isUndo) {
        const gIdx = list.findIndex(n => n.id === step.group.id);
        step.group.children.length = 0;
        step.child.parentId = step.parentId;
        step.child.clipped = step.prevClipped;
        if (gIdx >= 0) list.splice(gIdx, 1, step.child);
      } else {
        const cIdx = list.findIndex(n => n.id === step.child.id);
        step.child.clipped = false;
        step.child.parentId = step.group.id;
        step.group.children = [step.child];
        step.group.parentId = step.parentId;
        if (cIdx >= 0) list.splice(cIdx, 1, step.group);
      }
      doc.invalidateStructure();
      dirtyRect = { x: 0, y: 0, w: doc.width, h: doc.height };
    } else if (step.kind === 'moveNode') {
      const info = doc.findNodeInfo(step.nodeId);
      if (info) {
        info.list.splice(info.index, 1);
        const targetP = isUndo ? step.oldParentId : step.newParentId;
        const targetI = isUndo ? step.oldIndex : step.newIndex;
        const dstList = this._getParentList(targetP);
        info.node.parentId = targetP;
        dstList.splice(Math.max(0, Math.min(dstList.length, targetI)), 0, info.node);
      }
      doc.invalidateStructure();
      dirtyRect = { x: 0, y: 0, w: doc.width, h: doc.height };
    } else if (step.kind === 'prop') {
      const node = doc.getLayerById(step.nodeId);
      if (node) {
        node[step.prop] = isUndo ? step.oldVal : step.newVal;
        doc.invalidateStructure();
        dirtyRect = { x: 0, y: 0, w: doc.width, h: doc.height };
      }
    } else if (step.kind === 'adjParams') {
      const node = doc.getLayerById(step.nodeId);
      if (node && node.kind === 'adjustment') {
        node.params = Object.assign({}, isUndo ? step.oldParams : step.newParams);
        if (node.adjustType === 'levels') node._lut = B.buildLevelsLut(node.params);
        doc.invalidateCache();
        dirtyRect = { x: 0, y: 0, w: doc.width, h: doc.height };
      }
    } else if (step.kind === 'addMask') {
      const node = doc.getLayerById(step.nodeId);
      if (node) {
        node.mask = isUndo ? null : step.mask;
        step.bytes = isUndo ? step.mask.data.byteLength : 128;
        doc.invalidateStructure();
        dirtyRect = { x: 0, y: 0, w: doc.width, h: doc.height };
        dirtyNodeIds.push(node.id);
      }
    } else if (step.kind === 'deleteMask') {
      const node = doc.getLayerById(step.nodeId);
      if (node) {
        node.mask = isUndo ? step.mask : null;
        step.bytes = isUndo ? 128 : step.mask.data.byteLength;
        doc.invalidateStructure();
        dirtyRect = { x: 0, y: 0, w: doc.width, h: doc.height };
        dirtyNodeIds.push(node.id);
      }
    } else if (step.kind === 'maskEnabled') {
      const node = doc.getLayerById(step.nodeId);
      if (node && node.mask) {
        node.mask.enabled = isUndo ? step.oldVal : step.newVal;
        doc.invalidateStructure();
        dirtyRect = { x: 0, y: 0, w: doc.width, h: doc.height };
      }
    } else if (step.kind === 'applyMask') {
      const node = doc.getLayerById(step.nodeId);
      if (node && node.kind === 'layer') {
        swapLayerTilesInPlace(node, step.tiles);
        node.mask = isUndo ? step.mask : null;
        doc.invalidateStructure();
        dirtyRect = { x: 0, y: 0, w: doc.width, h: doc.height };
        dirtyNodeIds.push(node.id);
      }
    } else if (step.kind === 'vectorStrokes') {
      const node = doc.getLayerById(step.nodeId);
      if (node && node.isVector) {
        node.strokes = (isUndo ? step.prevStrokes : step.nextStrokes).slice();
        const r = step.dirtyRect || { x: 0, y: 0, w: doc.width, h: doc.height };
        if (ns.vectorRenderer) ns.vectorRenderer.rerenderVectorLayerRegion(node, r, doc);
        dirtyRect = r;
        dirtyNodeIds.push(node.id);
      }
    } else if (step.kind === 'rasterizeVector') {
      const node = doc.getLayerById(step.nodeId);
      if (node && node.kind === 'layer') {
        if (isUndo) {
          node.isVector = true;
          node.strokes = (step.strokes || []).slice();
          node.newerEngineLocked = Boolean(step.newerEngineLocked);
        } else {
          node.isVector = false;
          node.strokes = null;
          node.newerEngineLocked = false;
        }
        doc.invalidateStructure();
        dirtyRect = { x: 0, y: 0, w: doc.width, h: doc.height };
        dirtyNodeIds.push(node.id);
      }
    } else if (step.kind === 'mergeDown') {
      const list = this._getParentList(step.parentId);
      const target = doc.getLayerById(step.targetId);
      if (isUndo) {
        if (target && target.kind === 'layer') {
          if (step.vectorMerge) {
            target.isVector = true;
            target.strokes = (step.prevTargetStrokes || []).slice();
            target.newerEngineLocked = Boolean(step.prevTargetNewerLocked);
            if (ns.vectorRenderer) {
              ns.vectorRenderer.rerenderVectorLayerRegion(target, { x: 0, y: 0, w: doc.width, h: doc.height }, doc);
            }
          } else {
            if (step.tiles) swapLayerTilesInPlace(target, step.tiles);
            if (step.prevTargetIsVector) {
              target.isVector = true;
              target.strokes = (step.prevTargetStrokes || []).slice();
              target.newerEngineLocked = Boolean(step.prevTargetNewerLocked);
            }
          }
          dirtyNodeIds.push(target.id);
        }
        step.removedNode.parentId = step.parentId;
        list.splice(Math.max(0, Math.min(list.length, step.index)), 0, step.removedNode);
        dirtyNodeIds.push(step.removedNode.id);
      } else {
        const idx = list.findIndex(n => n.id === step.removedNode.id);
        if (idx >= 0) list.splice(idx, 1);
        if (target && target.kind === 'layer') {
          if (step.vectorMerge) {
            target.isVector = true;
            target.strokes = (step.nextTargetStrokes || []).slice();
            if (ns.vectorRenderer) {
              ns.vectorRenderer.rerenderVectorLayerRegion(target, { x: 0, y: 0, w: doc.width, h: doc.height }, doc);
            }
          } else {
            if (step.tiles) swapLayerTilesInPlace(target, step.tiles);
            if (step.prevTargetIsVector) {
              target.isVector = false;
              target.strokes = null;
              target.newerEngineLocked = false;
            }
          }
          dirtyNodeIds.push(target.id);
        }
      }
      doc.invalidateStructure();
      dirtyRect = { x: 0, y: 0, w: doc.width, h: doc.height };
    }

    doc.activeLayerId = isUndo ? step.prevActiveId : step.nextActiveId;
    doc.paintTarget = isUndo ? (step.prevTarget || 'layer') : (step.nextTarget || 'layer');
    doc.invalidateCache();
    if (dirtyRect) doc.markDirty(dirtyRect);
    return { dirtyRect, dirtyLayerIds: dirtyNodeIds };
  };

  CompositingHistory.prototype.undo = function () {
    if (!this.canUndo()) return null;
    const step = this.undoStack.pop();
    const res = this._applyStep(step, true);
    this.redoStack.push(step);
    this._enforceBudget();
    return res;
  };

  CompositingHistory.prototype.redo = function () {
    if (!this.canRedo()) return null;
    const step = this.redoStack.pop();
    const res = this._applyStep(step, false);
    this.undoStack.push(step);
    this._enforceBudget();
    return res;
  };

  const api = {
    TILE_SIZE,
    CHUNK_SIZE,
    createLayerNode,
    createVectorLayerNode,
    createGroupNode,
    createAdjustmentNode,
    cloneNodeSubtree,
    CompositingDocument,
    CompositingHistory
  };
  ns.compositing = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

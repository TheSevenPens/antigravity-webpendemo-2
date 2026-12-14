(function (global) {
  'use strict';

  const B = global.PenKernel.blend;
  const M = global.PenKernel.mask;
  const C = global.PenKernel.compositing;
  const { crc32Hex } = global.PenKernel.crc32;
  const Zip = global.PenKernel.zip;
  const Png = global.PenKernel.png;
  const Ora = global.PenKernel.openraster;

  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder('utf-8');

  function fillRect(layer, x0, y0, w, h, r, g, b, a) {
    const dw = layer.width, dh = layer.height, p = layer.pixels;
    const sx = Math.max(0, x0), sy = Math.max(0, y0);
    const ex = Math.min(dw, x0 + w), ey = Math.min(dh, y0 + h);
    for (let y = sy; y < ey; y++) {
      for (let x = sx; x < ex; x++) {
        const o = (y * dw + x) * 4;
        // Store premultiplied
        p[o] = Png.straightToPremulByte(r, a);
        p[o + 1] = Png.straightToPremulByte(g, a);
        p[o + 2] = Png.straightToPremulByte(b, a);
        p[o + 3] = a;
      }
    }
    layer.pixelRev = (layer.pixelRev || 0) + 1;
  }

  function composeFullRgba(doc, withPaper) {
    const img = { width: doc.width, height: doc.height, data: new Uint8ClampedArray(doc.width * doc.height * 4) };
    doc.composeToImageData(img, 0, 0, doc.width, doc.height, withPaper !== undefined ? withPaper : doc.paperVisible, true);
    return img.data;
  }

  function maxByteDiff(a, b) {
    if (a.length !== b.length) return 999;
    let mx = 0;
    for (let i = 0; i < a.length; i++) {
      const d = Math.abs(a[i] - b[i]);
      if (d > mx) mx = d;
    }
    return mx;
  }

  function bytesEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  // Build a comprehensive test document using EVERY Stage 2 & 3 feature!
  function buildKitchenSinkDoc(paperVisible, paperColor) {
    const W = 128, H = 96;
    const doc = new C.CompositingDocument(W, H, {
      initialLayers: 0,
      paperVisible,
      paperColor: paperColor || { r: 245, g: 238, b: 220 }
    });
    const hist = new C.CompositingHistory(doc);

    // 1. Base painted layer (with soft/semi-transparent pixels + corner paint + alphaLock)
    const base = C.createLayerNode(W, H, 'Base Flats');
    fillRect(base, 10, 10, 70, 60, 210, 140, 80, 255);
    fillRect(base, 75, 10, 20, 40, 180, 60, 200, 127); // semi-transparent alpha=127!
    base.alphaLock = true;
    doc.rootChildren.push(base);

    // 2. Clipped Multiply shadow layer on top of Base
    const clipShadow = C.createLayerNode(W, H, 'Clipped Shadow');
    fillRect(clipShadow, 0, 0, 100, 90, 80, 60, 140, 200);
    clipShadow.blendMode = 'multiply';
    clipShadow.opacity = 0.7;
    clipShadow.clipped = true;
    doc.rootChildren.push(clipShadow);

    // 3. Isolated group with mask + child layers + clipped child + Add & Exclusion blend modes
    const isoGrp = C.createGroupNode('Isolated Group', true);
    isoGrp.opacity = 0.85;
    isoGrp.blendMode = 'screen';
    isoGrp.mask = new M.GrayMask(W, H, 255);
    for (let y = 0; y < H; y++) for (let x = 0; x < 30; x++) isoGrp.mask.data[y * W + x] = 64;
    const gChild1 = C.createLayerNode(W, H, 'Group Base');
    gChild1.parentId = isoGrp.id;
    fillRect(gChild1, 20, 20, 60, 50, 40, 160, 220, 255);
    const gChild2 = C.createLayerNode(W, H, 'Add Glow');
    gChild2.parentId = isoGrp.id;
    fillRect(gChild2, 30, 25, 40, 35, 120, 90, 30, 180);
    gChild2.blendMode = 'add';
    gChild2.clipped = true;
    const gChild3 = C.createLayerNode(W, H, 'Exclusion Accent');
    gChild3.parentId = isoGrp.id;
    fillRect(gChild3, 40, 30, 30, 25, 200, 220, 40, 190);
    gChild3.blendMode = 'exclusion';
    isoGrp.children.push(gChild1, gChild2, gChild3);
    doc.rootChildren.push(isoGrp);

    // 4. Layer clipped to the ISOLATED GROUP!
    const clipToGrp = C.createLayerNode(W, H, 'Clipped To Group');
    fillRect(clipToGrp, 0, 0, W, H, 255, 80, 80, 160);
    clipToGrp.clipped = true;
    clipToGrp.blendMode = 'overlay';
    doc.rootChildren.push(clipToGrp);

    // 5. Pass-through group containing an HSL adjustment with mask + a locked hidden sketch layer
    const ptGrp = C.createGroupNode('PassThrough', false);
    const hslAdj = C.createAdjustmentNode('hsl', { hue: -15, saturation: 0.2, lightness: 0.05 }, 'Warm HSL');
    hslAdj.parentId = ptGrp.id;
    hslAdj.mask = new M.GrayMask(W, H, 200);
    const sketch = C.createLayerNode(W, H, 'Hidden Sketch');
    sketch.parentId = ptGrp.id;
    fillRect(sketch, 110, 80, 10, 10, 30, 30, 30, 255); // painted near bottom-right corner only!
    sketch.visible = false;
    sketch.locked = true;
    ptGrp.children.push(hslAdj, sketch);
    doc.rootChildren.push(ptGrp);

    // 6. Levels & Invert adjustments (with disabled mask test on Invert!)
    const lvlAdj = C.createAdjustmentNode('levels', { inBlack: 0.05, inWhite: 0.92, gamma: 1.15, outBlack: 0.02, outWhite: 0.98 }, 'Levels');
    lvlAdj.opacity = 0.6;
    const invAdj = C.createAdjustmentNode('invert', {}, 'Invert');
    invAdj.visible = false;
    invAdj.mask = new M.GrayMask(W, H, 128);
    invAdj.mask.enabled = false;
    doc.rootChildren.push(lvlAdj, invAdj);

    // 7. Masked ink layer + completely empty layer + hidden base with clipped child (tests pw:visible!)
    const maskedInk = C.createLayerNode(W, H, 'Masked Ink');
    fillRect(maskedInk, 15, 15, 80, 60, 20, 25, 35, 255);
    maskedInk.mask = new M.GrayMask(W, H, 255);
    for (let y = 35; y < 55; y++) for (let x = 25; x < 65; x++) maskedInk.mask.data[y * W + x] = 0;
    const emptyLayer = C.createLayerNode(W, H, 'Empty Layer');
    const hiddenBase = C.createLayerNode(W, H, 'Hidden Base');
    fillRect(hiddenBase, 5, 5, 20, 20, 255, 0, 0, 255);
    hiddenBase.visible = false;
    const clipOverHidden = C.createLayerNode(W, H, 'Clip Over Hidden');
    fillRect(clipOverHidden, 5, 5, 20, 20, 0, 255, 0, 255);
    clipOverHidden.clipped = true; // visible=true, but base is hidden!
    doc.rootChildren.push(maskedInk, emptyLayer, hiddenBase, clipOverHidden);

    doc.activeLayerId = maskedInk.id;
    doc.invalidateStructure();
    return doc;
  }

  async function runAll() {
    const results = [];
    function check(id, name, pass, detail) {
      results.push({ id, name, pass: Boolean(pass), detail: String(detail || '') });
    }

    try {
      // ==================== OR1: Valid OpenRaster container (+ fault proof) ====================
      {
        const doc = buildKitchenSinkDoc(true, { r: 245, g: 238, b: 220 });
        const { bytes } = await Ora.writeOra(doc);
        const zip = await Zip.readZip(bytes);

        // Verify byte offsets directly on raw ZIP bytes! ("mimetype" at byte 30, "image/openraster" at byte 38!)
        const nameAt30 = textDecoder.decode(bytes.subarray(30, 38));
        const contentAt38 = textDecoder.decode(bytes.subarray(38, 54));
        const firstEntry = zip.entries[0];
        const mimeFirstStored = firstEntry && firstEntry.name === 'mimetype' && firstEntry.method === 0
          && textDecoder.decode(firstEntry.data) === 'image/openraster'
          && nameAt30 === 'mimetype' && contentAt38 === 'image/openraster';

        const hasRequired = zip.byName.has('stack.xml') && zip.byName.has('mergedimage.png') && zip.byName.has('Thumbnails/thumbnail.png');
        const thumbDec = await Png.decodePng(zip.byName.get('Thumbnails/thumbnail.png').data);
        const thumbSizeOk = thumbDec.width <= 256 && thumbDec.height <= 256
          && Math.abs((thumbDec.width / thumbDec.height) - (doc.width / doc.height)) < 0.02;

        // Every file in data/ MUST be referenced from stack.xml; thumbnail MUST NOT be referenced from stack.xml
        const stackStr = textDecoder.decode(zip.byName.get('stack.xml').data);
        const dataFiles = zip.entries.filter(e => e.name.startsWith('data/'));
        const allDataReferenced = dataFiles.length > 0 && dataFiles.every(e => stackStr.includes(`"${e.name}"`));
        const thumbNotInStack = !stackStr.includes('Thumbnails/thumbnail.png');

        // Also test a large 1200x600 doc thumbnail scales proportionally to 256x128!
        const wideDoc = new C.CompositingDocument(1200, 600, { initialLayers: 1, paperVisible: true });
        const wideRes = await Ora.writeOra(wideDoc);
        const wideZip = await Zip.readZip(wideRes.bytes);
        const wideThumb = await Png.decodePng(wideZip.byName.get('Thumbnails/thumbnail.png').data);
        const wideThumbOk = wideThumb.width === 256 && wideThumb.height === 128;

        // Fault proof: compressing mimetype puts method=8 and corrupts raw bytes at offset 38!
        const badZip = await Zip.writeZip([{ name: 'mimetype', data: textEncoder.encode('image/openraster'), compress: true }]);
        const badOffset38 = textDecoder.decode(badZip.subarray(38, 54));
        const faultCaught = badOffset38 !== 'image/openraster';

        const ok = mimeFirstStored && hasRequired && thumbSizeOk && allDataReferenced && thumbNotInStack && wideThumbOk && faultCaught;
        check('OR1', 'Valid OpenRaster container: mimetype at byte 30/38 stored first, required files, data/ refs, proportional <=256 thumbnail (+ fault proof)',
          ok, `mime30/38=${mimeFirstStored}, req=${hasRequired}, dataRefs=${dataFiles.length}/${allDataReferenced}, wideThumb=${wideThumb.width}x${wideThumb.height}, faultCaught=${faultCaught}`);
      }

      // ==================== OR2: Exhaustive round-trip (all 32,896 alpha pairs + all 17 modes + kitchen-sink doc + transparent paper) ====================
      {
        // 1. Verify all 32,896 (premul, alpha) pairs with 0 <= premul <= alpha <= 255 round-trip EXACTLY (0 error!)
        let pairErrors = 0;
        let pairCount = 0;
        for (let a = 0; a <= 255; a++) {
          for (let p = 0; p <= a; p++) {
            pairCount++;
            const s = Png.premulToStraightByte(p, a);
            const p2 = Png.straightToPremulByte(s, a);
            if (p2 !== p) pairErrors++;
          }
        }

        // 2. Test all 17 blend modes round-trip!
        const modeDoc = new C.CompositingDocument(32, 32, { initialLayers: 0, paperVisible: true });
        const allModes = Object.keys(Ora.MODE_TO_ORA);
        for (let i = 0; i < allModes.length; i++) {
          const lay = C.createLayerNode(32, 32, 'M_' + allModes[i]);
          lay.blendMode = allModes[i];
          fillRect(lay, 2, 2, 10, 10, 100 + i * 5, 150, 200 - i * 5, 200);
          modeDoc.rootChildren.push(lay);
        }
        const modeSaved = await Ora.writeOra(modeDoc);
        const modeLoaded = await Ora.readOra(modeSaved.bytes);
        const all17ModesMatch = modeLoaded.doc.rootChildren.length === 17
          && modeLoaded.doc.rootChildren.every((n, idx) => n.blendMode === allModes[idx]);

        // 3. Kitchen-sink doc (coloured paper) round-trip: exact composite pixels (0 diff!), tree, masks, locks, adjustments, paper!
        const doc1 = buildKitchenSinkDoc(true, { r: 245, g: 238, b: 220 });
        const compBefore = composeFullRgba(doc1, true);
        const saved1 = await Ora.writeOra(doc1);
        const loaded1 = await Ora.readOra(saved1.bytes);
        const doc2 = loaded1.doc;
        const compAfter = composeFullRgba(doc2, true);
        const compDiff = maxByteDiff(compBefore, compAfter);

        // Verify tree metadata preserved verbatim
        const paperOk = doc2.paperVisible === true && doc2.paperColor.r === 245 && doc2.paperColor.g === 238 && doc2.paperColor.b === 220;
        const treeCountOk = doc2.rootChildren.length === doc1.rootChildren.length;
        const base2 = doc2.rootChildren[0];
        const iso2 = doc2.rootChildren[2];
        const pt2 = doc2.rootChildren[4];
        const lvl2 = doc2.rootChildren[5];
        const inv2 = doc2.rootChildren[6];
        const clipHidden2 = doc2.rootChildren[10];
        const propsOk = base2.alphaLock === true
          && doc2.rootChildren[1].clipped === true && doc2.rootChildren[1].blendMode === 'multiply'
          && iso2.kind === 'group' && iso2.isolated === true && iso2.mask !== null && iso2.children.length === 3
          && iso2.children[1].blendMode === 'add' && iso2.children[2].blendMode === 'exclusion'
          && doc2.rootChildren[3].clipped === true // clipped to isolated group!
          && pt2.kind === 'group' && pt2.isolated === false && pt2.children[0].kind === 'adjustment' && pt2.children[0].adjustType === 'hsl'
          && pt2.children[1].visible === false && pt2.children[1].locked === true
          && lvl2.kind === 'adjustment' && lvl2.adjustType === 'levels' && Math.abs(lvl2.params.gamma - 1.15) < 1e-4
          && inv2.kind === 'adjustment' && inv2.mask && inv2.mask.enabled === false
          && clipHidden2.visible === true && clipHidden2.clipped === true; // pw:visible preserved!

        // 4. Transparent paper round-trip
        const transDoc = buildKitchenSinkDoc(false, { r: 255, g: 255, b: 255 });
        const transBefore = composeFullRgba(transDoc, false);
        const transLoaded = await Ora.readOra((await Ora.writeOra(transDoc)).bytes);
        const transAfter = composeFullRgba(transLoaded.doc, false);
        const transOk = transLoaded.doc.paperVisible === false && maxByteDiff(transBefore, transAfter) === 0;

        // Fault proof: writing premultiplied bytes directly as straight PNG (forgetting premul->straight) drifts semi-transparent pixels!
        const badStraight = Png.straightToPremulByte(120, 127); // premul=60; if treated as straight -> premul again = 30 != 60!
        const faultCaught = Png.straightToPremulByte(badStraight, 127) !== badStraight;

        const ok = pairCount === 32896 && pairErrors === 0 && all17ModesMatch && compDiff === 0
          && paperOk && treeCountOk && propsOk && transOk && loaded1.warnings.length === 0 && faultCaught;
        check('OR2', 'Lossless round-trip: all 32,896 alpha pairs, 17 modes, groups, clipping, masks, adjustments, locks, paper (+ fault proof)',
          ok, `pairs=${pairCount}(err=${pairErrors}), modes17=${all17ModesMatch}, compDiff=${compDiff}, props=${propsOk}, trans=${transOk}, warn=${loaded1.warnings.length}`);
      }

      // ==================== OR3: Other apps' view (extensions ignored) + exact mergedimage.png (+ fault proof) ====================
      {
        // Document with masked layer, clipped layer (over layer & over isolated group), and clipped layer over hidden base
        const doc = new C.CompositingDocument(80, 80, { initialLayers: 0, paperVisible: true, paperColor: { r: 255, g: 255, b: 255 } });
        const base = C.createLayerNode(80, 80, 'Base');
        fillRect(base, 15, 15, 50, 50, 200, 150, 100, 255);
        base.opacity = 0.6; // NOTE: clipping uses base alpha * base mask, NOT base opacity!
        const clipped = C.createLayerNode(80, 80, 'Clipped');
        fillRect(clipped, 0, 0, 80, 80, 40, 80, 220, 200);
        clipped.clipped = true;
        clipped.blendMode = 'multiply';
        const masked = C.createLayerNode(80, 80, 'Masked');
        fillRect(masked, 10, 10, 60, 60, 220, 50, 50, 255);
        masked.mask = new M.GrayMask(80, 80, 0);
        for (let y = 25; y < 55; y++) for (let x = 25; x < 55; x++) masked.mask.data[y * 80 + x] = 180;
        const hBase = C.createLayerNode(80, 80, 'HiddenBase');
        fillRect(hBase, 0, 0, 20, 20, 0, 255, 0, 255);
        hBase.visible = false;
        const clipOverH = C.createLayerNode(80, 80, 'ClipOverHidden');
        fillRect(clipOverH, 0, 0, 20, 20, 255, 0, 255, 255);
        clipOverH.clipped = true;
        doc.rootChildren.push(base, clipped, masked, hBase, clipOverH);
        doc.invalidateStructure();

        const appPicture = composeFullRgba(doc, true);
        const { bytes } = await Ora.writeOra(doc);

        // 1. mergedimage.png MUST match app's picture EXACTLY (0 diff)!
        const zip = await Zip.readZip(bytes);
        const mergedDec = await Png.decodePng(zip.byName.get('mergedimage.png').data);
        const mergedDiff = maxByteDiff(appPicture, mergedDec.rgba);

        // 2. Reading with ignoreExtensions=true (simulating a plain OpenRaster app!) must match within 1/255!
        const plainRes = await Ora.readOra(bytes, { ignoreExtensions: true });
        // Plain OpenRaster renders paper as the bottom layer, so compose with paperVisible=false (paper is inside rootChildren!)
        const plainPicture = composeFullRgba(plainRes.doc, false);
        const fallbackDiff = maxByteDiff(appPicture, plainPicture);

        // Fault proof: without fallback masking/clipping, clipped layer would bleed magenta/blue into (5,5) where base is empty!
        const unclippedBleed = clipped.pixels[(5 * 80 + 5) * 4 + 3] > 0;
        const plainCleanAt5 = plainPicture[(5 * 80 + 5) * 4] === 255 && plainPicture[(5 * 80 + 5) * 4 + 1] === 255 && plainPicture[(5 * 80 + 5) * 4 + 2] === 255;

        const ok = mergedDiff === 0 && fallbackDiff <= 1 && unclippedBleed && plainCleanAt5;
        check('OR3', 'Other apps (extensions ignored) see masked/clipped layers within 1/255; mergedimage.png exact (+ fault proof)',
          ok, `mergedDiff=${mergedDiff}/255, fallbackDiff=${fallbackDiff}/255, unclippedBleed=${unclippedBleed}, plainCleanCorner=${plainCleanAt5}`);
      }

      // ==================== OR4: Hand-made external OpenRaster file (order, negative offsets, pass-through, unknown mode, grey PNG, custom ns prefix) ====================
      {
        const redPng = await Png.encodePng(20, 20, (() => {
          const d = new Uint8Array(20 * 20 * 4);
          for (let i = 0; i < d.length; i += 4) { d[i] = 255; d[i + 1] = 0; d[i + 2] = 0; d[i + 3] = 255; }
          return d;
        })(), 6);
        // 8-bit grayscale PNG (colorType=0)!
        const greyPng = await Png.encodePng(20, 20, new Uint8Array(20 * 20).fill(120), 0);
        // External file: Top layer (Red, unknown blend svg:dst-atop, offset x=-5, y=-5 -> cuts off pixels!), Bottom layer inside pass-through group (Grey PNG)
        const extXml = `<?xml version="1.0" encoding="UTF-8"?>
<image version="0.0.6" w="40" h="40" xmlns:custom="https://docs.sevenpens.com/ns/pen-web-app/1">
  <stack>
    <layer name="TopRed" visibility="visible" opacity="1" composite-op="svg:dst-atop" x="-5" y="-5" src="data/top.png" custom:locked="true"/>
    <stack name="PTGroup" visibility="visible" opacity="1" isolation="auto">
      <layer name="BottomGrey" visibility="visible" opacity="1" composite-op="svg:src-over" x="10" y="10" src="data/grey.png"/>
    </stack>
  </stack>
</image>`;
        const extBytes = await Zip.writeZip([
          { name: 'mimetype', data: textEncoder.encode('image/openraster'), compress: false },
          { name: 'stack.xml', data: textEncoder.encode(extXml), compress: true }, // DEFLATE method 8 in external ZIP!
          { name: 'data/top.png', data: redPng, compress: false },
          { name: 'data/grey.png', data: greyPng, compress: false },
          { name: 'mergedimage.png', data: redPng, compress: false },
          { name: 'Thumbnails/thumbnail.png', data: redPng, compress: false }
        ]);

        const res = await Ora.readOra(extBytes);
        const d = res.doc;
        // Order: Bottom PTGroup is index 0, TopRed is index 1!
        const orderOk = d.rootChildren.length === 2 && d.rootChildren[0].name === 'PTGroup' && d.rootChildren[0].isolated === false
          && d.rootChildren[1].name === 'TopRed';
        // Custom namespace prefix `custom:locked="true"` resolved by URI, NOT by "pw:" prefix!
        const nsByUriOk = d.rootChildren[1].locked === true;
        // Plain ORA has transparent paper
        const plainPaperTransparent = d.paperVisible === false;
        // Negative offset (-5,-5) placed red at (0..14, 0..14) and clipped 20*20 - 15*15 = 175 pixels with a warning!
        const redAt5 = d.rootChildren[1].pixels[(5 * 40 + 5) * 4] === 255;
        const emptyAt16 = d.rootChildren[1].pixels[(16 * 40 + 16) * 4 + 3] === 0;
        const greyAt15 = d.rootChildren[0].children[0].pixels[(15 * 40 + 15) * 4] === 120;
        const warnedClip = res.warnings.some(w => w.includes('175') && w.includes('outside'));
        const warnedMode = res.warnings.some(w => w.includes('svg:dst-atop'));
        const fallbackModeNormal = d.rootChildren[1].blendMode === 'normal';

        const ok = orderOk && nsByUriOk && plainPaperTransparent && redAt5 && emptyAt16 && greyAt15 && warnedClip && warnedMode && fallbackModeNormal;
        check('OR4', 'External ORA: top-first order, negative offsets + cutoff count warning, pass-through, unknown mode warning, grey PNG, URI namespace lookup',
          ok, `order=${orderOk}, nsByUri=${nsByUriOk}, grey=${greyAt15}, warnings=${res.warnings.length}(clip=${warnedClip},mode=${warnedMode})`);
      }

      // ==================== OR5: Newer version's unknown layer type (vector) preserved byte-for-byte + unknown pw:* attrs ====================
      {
        const vecDataBytes = textEncoder.encode('{"format":"vector-v2","strokes":[{"pts":[[1,2,0.5],[9,8,0.9]],"color":"#ff00aa"}]}\n\x00binary-check');
        const vecPreviewPng = await Png.encodePng(16, 16, new Uint8Array(16 * 16 * 4).fill(200), 6);
        const paintPng = await Png.encodePng(16, 16, new Uint8Array(16 * 16 * 4).fill(50), 6);
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<image version="0.0.6" w="40" h="40" xmlns:pw="${Ora.PW_NS}" pw:version="2">
  <stack>
    <layer name="Vector Lines" visibility="visible" opacity="1" composite-op="svg:src-over" x="4" y="4" src="data/vec-preview.png" pw:type="vector" pw:data="data/vector-5.json" pw:stroke-smoothing="high"/>
    <layer name="Paint" visibility="visible" opacity="1" composite-op="svg:src-over" x="0" y="0" src="data/paint.png" pw:custom-meta="keep-me"/>
  </stack>
</image>`;
        const v2Bytes = await Zip.writeZip([
          { name: 'mimetype', data: textEncoder.encode('image/openraster'), compress: false },
          { name: 'stack.xml', data: textEncoder.encode(xml), compress: false },
          { name: 'data/vec-preview.png', data: vecPreviewPng, compress: false },
          { name: 'data/vector-5.json', data: vecDataBytes, compress: false },
          { name: 'data/paint.png', data: paintPng, compress: false },
          { name: 'mergedimage.png', data: paintPng, compress: false },
          { name: 'Thumbnails/thumbnail.png', data: paintPng, compress: false }
        ]);

        const opened = await Ora.readOra(v2Bytes);
        const vecLayer = opened.doc.rootChildren[1];
        const paintLayer = opened.doc.rootChildren[0];
        const lockedAndWarned = vecLayer.locked === true
          && opened.warnings.some(w => w.includes('newer format version'))
          && opened.warnings.some(w => w.includes('"vector"'));

        // Rename vector layer, paint on Paint layer, and re-save!
        vecLayer.name = 'Vector Lines Renamed';
        fillRect(paintLayer, 20, 20, 10, 10, 0, 200, 100, 255);
        const resaved = await Ora.writeOra(opened.doc);
        const reopened = await Ora.readOra(resaved.bytes);
        const vecAfter = reopened.doc.rootChildren[1];
        const paintAfter = reopened.doc.rootChildren[0];

        const renamedKept = vecAfter.name === 'Vector Lines Renamed' && vecAfter.unknownType && vecAfter.unknownType.type === 'vector';
        const dataKeptExact = vecAfter.unknownType && vecAfter.unknownType.files && vecAfter.unknownType.files.data
          && bytesEqual(vecAfter.unknownType.files.data.bytes, vecDataBytes);
        const attrKeptOnVec = vecAfter.unknownType.attrs.some(a => a.local === 'stroke-smoothing' && a.value === 'high');
        const attrKeptOnPaint = paintAfter.unknownPwAttrs && paintAfter.unknownPwAttrs.some(a => a.local === 'custom-meta' && a.value === 'keep-me');

        const ok = lockedAndWarned && renamedKept && dataKeptExact && attrKeptOnVec && attrKeptOnPaint;
        check('OR5', 'Unknown newer-version layer type (vector) opened locked, warned, and preserved byte-for-byte after rename & edit',
          ok, `lockedWarn=${lockedAndWarned}, renamed=${renamedKept}, dataExact=${dataKeptExact}, attrs=${attrKeptOnVec}/${attrKeptOnPaint}`);
      }

      // ==================== OR6: Fallback changed by another app is detected via pw:src-crc and wins! ====================
      {
        const doc = new C.CompositingDocument(40, 40, { initialLayers: 1, paperVisible: true });
        const lay = doc.rootChildren[0];
        lay.name = 'MaskedArt';
        fillRect(lay, 0, 0, 40, 40, 255, 0, 0, 255); // Red original
        lay.mask = new M.GrayMask(40, 40, 128);
        const { bytes } = await Ora.writeOra(doc);

        // Simulate another app editing `data/layer-1.png` to solid GREEN while leaving pw:pixels & pw:src-crc untouched!
        const zip = await Zip.readZip(bytes);
        const greenRgba = new Uint8Array(40 * 40 * 4);
        for (let i = 0; i < greenRgba.length; i += 4) { greenRgba[i] = 0; greenRgba[i + 1] = 220; greenRgba[i + 2] = 0; greenRgba[i + 3] = 255; }
        const greenPng = await Png.encodePng(40, 40, greenRgba, 6);
        const modifiedEntries = zip.entries.map(e => e.name === 'data/layer-1.png' ? { name: e.name, data: greenPng, compress: false } : { name: e.name, data: e.data, compress: false });
        const modifiedBytes = await Zip.writeZip(modifiedEntries);

        const res = await Ora.readOra(modifiedBytes);
        const lOut = res.doc.rootChildren[0];
        const greenWon = lOut.pixels[(10 * 40 + 10) * 4] === 0 && lOut.pixels[(10 * 40 + 10) * 4 + 1] === 220;
        const maskDropped = lOut.mask === null && lOut.clipped === false;
        const warned = res.warnings.some(w => w.includes('changed by another app'));

        const ok = greenWon && maskDropped && warned;
        check('OR6', 'Fallback edited by another app detected via pw:src-crc; updated pixels win as plain layer with warning',
          ok, `greenWon=${greenWon}, maskDropped=${maskDropped}, warned=${warned}`);
      }

      // ==================== OR7: Byte-for-byte determinism across saves & re-open/re-save ====================
      {
        const doc = buildKitchenSinkDoc(true, { r: 245, g: 238, b: 220 });
        const saveA = (await Ora.writeOra(doc)).bytes;
        await new Promise(r => setTimeout(r, 25)); // ensure clock ticks!
        const saveB = (await Ora.writeOra(doc)).bytes;
        const reopened = (await Ora.readOra(saveA)).doc; // brand new in-memory node IDs!
        const saveC = (await Ora.writeOra(reopened)).bytes;

        const sameAB = bytesEqual(saveA, saveB);
        const sameAC = bytesEqual(saveA, saveC);

        // Also test SV1 encode cache directly here: 2nd save encodes 0 layers; painting 1 layer encodes 1 layer; painting clip base encodes base + clipped fallback!
        const cache = new Map();
        const cDoc = new C.CompositingDocument(64, 64, { initialLayers: 0, paperVisible: true });
        const cBase = C.createLayerNode(64, 64, 'Base'); fillRect(cBase, 10, 10, 30, 30, 200, 100, 50, 255);
        const cClip = C.createLayerNode(64, 64, 'Clip'); fillRect(cClip, 10, 10, 30, 30, 50, 100, 200, 255); cClip.clipped = true;
        const cOther = C.createLayerNode(64, 64, 'Other'); fillRect(cOther, 40, 40, 10, 10, 20, 200, 20, 255);
        cDoc.rootChildren.push(cBase, cClip, cOther);
        const s1 = await Ora.writeOra(cDoc, { encodeCache: cache });
        const s2 = await Ora.writeOra(cDoc, { encodeCache: cache });
        // Paint only cOther -> encodes 1 layer, 0 fallbacks!
        fillRect(cOther, 42, 42, 6, 6, 90, 90, 90, 255);
        const s3 = await Ora.writeOra(cDoc, { encodeCache: cache });
        // Paint cBase -> encodes cBase (1 layer) AND cClip's fallback (1 fallback), reuses cClip's own pixels & cOther!
        fillRect(cBase, 12, 12, 10, 10, 255, 0, 0, 255);
        const s4 = await Ora.writeOra(cDoc, { encodeCache: cache });
        const cacheOk = s1.stats.encodedLayers === 3 && s2.stats.encodedLayers === 0 && s2.stats.encodedFallbacks === 0
          && s3.stats.encodedLayers === 1 && s3.stats.encodedFallbacks === 0
          && s4.stats.encodedLayers === 1 && s4.stats.encodedFallbacks === 1
          && bytesEqual(s4.bytes, (await Ora.writeOra(cDoc)).bytes); // cached bytes match uncached bytes identically!

        const ok = sameAB && sameAC && cacheOk;
        check('OR7', 'Byte-for-byte deterministic saves (across time, fresh session IDs, and encodeCache reuse)',
          ok, `bytes=${saveA.length}, sameAB=${sameAB}, sameAC=${sameAC}, cacheOk=${cacheOk}(s2=${s2.stats.encodedLayers},s3=${s3.stats.encodedLayers}/${s3.stats.encodedFallbacks},s4=${s4.stats.encodedLayers}/${s4.stats.encodedFallbacks})`);
      }

      // ==================== OR8: Damaged files refused with clear message (never half-opened!) ====================
      {
        const doc = new C.CompositingDocument(40, 40, { initialLayers: 2, paperVisible: true });
        fillRect(doc.rootChildren[0], 2, 2, 10, 10, 200, 50, 50, 255);
        fillRect(doc.rootChildren[1], 12, 12, 10, 10, 50, 50, 200, 255);
        const { bytes } = await Ora.writeOra(doc);

        async function expectReject(label, buf) {
          try {
            await Ora.readOra(buf);
            return { label, rejected: false, msg: 'unexpectedly succeeded' };
          } catch (err) {
            return { label, rejected: true, msg: String(err && err.message || err) };
          }
        }

        // 1. Truncated archive (half download)
        const rTrunc = await expectReject('truncated', bytes.subarray(0, Math.floor(bytes.length * 0.6)));
        // 2. Single-bit flip in PNG data inside ZIP (CRC catch!)
        const flipped = new Uint8Array(bytes);
        flipped[Math.floor(bytes.length * 0.5)] ^= 0x01;
        const rFlip = await expectReject('bitflip', flipped);
        // 3. Valid ZIP missing a layer PNG referenced by stack.xml!
        const zip = await Zip.readZip(bytes);
        const missingLayerZip = await Zip.writeZip(zip.entries.filter(e => e.name !== 'data/layer-1.png').map(e => ({ name: e.name, data: e.data, compress: false })));
        const rMissing = await expectReject('missing-layer', missingLayerZip);
        // 4. Corrupt XML in stack.xml
        const badXmlZip = await Zip.writeZip(zip.entries.map(e => e.name === 'stack.xml' ? { name: e.name, data: textEncoder.encode('<image w="40" h="40"><stack><layer name="unclosed"'), compress: false } : { name: e.name, data: e.data, compress: false }));
        const rBadXml = await expectReject('bad-xml', badXmlZip);
        // 5. Wrong mimetype
        const badMimeZip = await Zip.writeZip(zip.entries.map(e => e.name === 'mimetype' ? { name: e.name, data: textEncoder.encode('application/zip'), compress: false } : { name: e.name, data: e.data, compress: false }));
        const rBadMime = await expectReject('bad-mime', badMimeZip);

        const ok = rTrunc.rejected && rFlip.rejected && rMissing.rejected && rBadXml.rejected && rBadMime.rejected;
        check('OR8', 'Damaged files refused cleanly (truncated, 1-bit flip CRC, missing layer, corrupt XML, wrong mimetype)',
          ok, `trunc=${rTrunc.rejected}, flip=${rFlip.rejected}, missing=${rMissing.rejected}, xml=${rBadXml.rejected}, mime=${rBadMime.rejected}`);
      }

      // ==================== OR9 + PR #101 Catch-up: One crop box (no pw:pixels-x/y), disabled mask not applied, unknown pw:type edited externally keeps BOTH & reports once ====================
      {
        // 1. Verify one crop box on masked/clipped layer (no pw:pixels-x / pw:pixels-y written, src & pw:pixels have identical w/h!)
        const dBox = new C.CompositingDocument(80, 80, { initialLayers: 1, paperVisible: true });
        const layBox = dBox.rootChildren[0];
        layBox.name = 'MaskedBox';
        fillRect(layBox, 10, 10, 50, 50, 200, 50, 50, 255);
        layBox.mask = new M.GrayMask(80, 80, 0);
        // Mask only reveals bottom-right 20x20 corner [40..60), while layer pixels span [10..60)!
        for (let y = 40; y < 60; y++) for (let x = 40; x < 60; x++) layBox.mask.data[y * 80 + x] = 255;
        const boxSaved = await Ora.writeOra(dBox);
        const boxZip = await Zip.readZip(boxSaved.bytes);
        const boxXml = textDecoder.decode(boxZip.byName.get('stack.xml').data);
        const noPixelsXY = !boxXml.includes('pw:pixels-x') && !boxXml.includes('pw:pixels-y');
        const srcDec = await Png.decodePng(boxZip.byName.get('data/layer-1.png').data);
        const pixDec = await Png.decodePng(boxZip.byName.get('data/pixels-2.png').data);
        const sameCropBox = srcDec.width === 50 && srcDec.height === 50 && pixDec.width === 50 && pixDec.height === 50;
        const boxReopened = await Ora.readOra(boxSaved.bytes);
        const boxExact = maxByteDiff(composeFullRgba(dBox, true), composeFullRgba(boxReopened.doc, true)) === 0;

        // 2. Disabled mask on layer is NOT applied to fallback (plain OpenRaster sees full unmasked red square!)
        layBox.mask.enabled = false;
        const disSaved = await Ora.writeOra(dBox);
        const disPlain = await Ora.readOra(disSaved.bytes, { ignoreExtensions: true });
        const disPlainPx = composeFullRgba(disPlain.doc, false);
        const disabledMaskNotApplied = disPlainPx[(15 * 80 + 15) * 4] === 200 && disPlainPx[(15 * 80 + 15) * 4 + 1] === 50;

        // 3. OR9: Unknown newer-version layer (pw:type="vector") whose src was painted on in another app (pw:src-crc mismatch!)
        const vecData = textEncoder.encode('{"strokes":[[1,2],[3,4]]}');
        const origPreview = await Png.encodePng(20, 20, new Uint8Array(20 * 20 * 4).fill(80), 6);
        const origCrc = crc32Hex(origPreview);
        const editedRgba = new Uint8Array(20 * 20 * 4);
        for (let i = 0; i < editedRgba.length; i += 4) { editedRgba[i] = 10; editedRgba[i + 1] = 210; editedRgba[i + 2] = 40; editedRgba[i + 3] = 255; }
        const editedPreview = await Png.encodePng(20, 20, editedRgba, 6);
        const xmlOr9 = `<?xml version="1.0" encoding="UTF-8"?>
<image version="0.0.6" w="40" h="40" xmlns:pw="${Ora.PW_NS}" pw:version="2">
  <stack>
    <layer name="Lines" visibility="visible" opacity="1" composite-op="svg:src-over" x="5" y="5" src="data/layer-1.png" pw:src-crc="${origCrc}" pw:type="vector" pw:data="data/vector-2.json"/>
  </stack>
</image>`;
        const or9Bytes = await Zip.writeZip([
          { name: 'mimetype', data: textEncoder.encode('image/openraster'), compress: false },
          { name: 'stack.xml', data: textEncoder.encode(xmlOr9), compress: false },
          { name: 'data/layer-1.png', data: editedPreview, compress: false }, // external app changed src!
          { name: 'data/vector-2.json', data: vecData, compress: false },
          { name: 'mergedimage.png', data: editedPreview, compress: false },
          { name: 'Thumbnails/thumbnail.png', data: editedPreview, compress: false }
        ]);

        const open1 = await Ora.readOra(or9Bytes);
        // Bottom = original Lines (locked, vector data preserved!), immediately ABOVE = hidden pixel layer with edited green pixels!
        const hasTwoLayers = open1.doc.rootChildren.length === 2;
        const vecKept = open1.doc.rootChildren[0].name === 'Lines' && open1.doc.rootChildren[0].locked === true
          && open1.doc.rootChildren[0].unknownType && bytesEqual(open1.doc.rootChildren[0].unknownType.files.data.bytes, vecData);
        const copyAboveHidden = open1.doc.rootChildren[1].visible === false
          && open1.doc.rootChildren[1].pixels[(10 * 40 + 10) * 4 + 1] === 210;
        const warnedOnce = open1.warnings.some(w => w.includes('painted on in another app'));

        // Re-save -> brings pw:src-crc up to date -> re-opening does NOT report the same edit again!
        const resavedOr9 = await Ora.writeOra(open1.doc);
        const open2 = await Ora.readOra(resavedOr9.bytes);
        const notReportedAgain = !open2.warnings.some(w => w.includes('painted on in another app')) && open2.doc.rootChildren.length === 2;

        const ok = noPixelsXY && sameCropBox && boxExact && disabledMaskNotApplied
          && hasTwoLayers && vecKept && copyAboveHidden && warnedOnce && notReportedAgain;
        check('OR9', 'PR #101: one crop box (no pw:pixels-x/y), disabled mask ignored in fallback, OR9 unknown layer edited externally keeps both & reports once',
          ok, `oneBox=${noPixelsXY}/${sameCropBox}/${boxExact}, disMask=${disabledMaskNotApplied}, or9(2L=${hasTwoLayers},vec=${vecKept},copy=${copyAboveHidden},warn=${warnedOnce},noRepeat=${notReportedAgain})`);
      }
    } catch (err) {
      check('ERR', 'Uncaught exception during format selftest', false, String(err && err.stack || err));
    }

    const passed = results.filter(r => r.pass).length;
    global.__selftest = { done: true, stage: 'stage-4b-format', passed, total: results.length, results };
    const ov = document.getElementById('selftest-overlay');
    if (ov) {
      ov.textContent = '';
      for (const r of results) {
        const div = document.createElement('div');
        div.className = r.pass ? 'pass' : 'fail';
        div.textContent = `[${r.pass ? 'PASS' : 'FAIL'}] ${r.id}: ${r.name} — ${r.detail}`;
        ov.appendChild(div);
      }
    }
  }

  runAll();
})(window);

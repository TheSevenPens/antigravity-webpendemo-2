(function (global) {
  'use strict';

  const ns = (global.PenKernel = global.PenKernel || {});

  function toCsv(samples, meta) {
    const lines = [];
    const m = meta || {};
    if (m.recorded) lines.push('# Recorded ' + m.recorded);
    for (const k of Object.keys(m)) {
      if (k === 'recorded') continue;
      lines.push('# ' + k + ': ' + m[k]);
    }
    if (m.MaxPressure === undefined) lines.push('# MaxPressure: 1');
    lines.push('x,y,pressure,timeUs,tiltX,tiltY,twist,buttons,phase,pointerType');
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      // Write every number with full JavaScript precision (never rounded — Layer 4, R1, M21)
      const row = [
        String(s.x),
        String(s.y),
        String(s.pressure),
        String(s.timeUs),
        String(s.tiltX === undefined ? 0 : s.tiltX),
        String(s.tiltY === undefined ? 0 : s.tiltY),
        String(s.twist === undefined ? 0 : s.twist),
        String(s.buttons === undefined ? 1 : s.buttons),
        s.phase || (i === 0 ? 'd' : i === samples.length - 1 ? 'u' : 'm'),
        s.pointerType || 'pen'
      ];
      lines.push(row.join(','));
    }
    return lines.join('\n') + '\n';
  }

  function fromCsv(text, options) {
    const opts = options || {};
    const lines = text.split(/\r?\n/);
    const meta = {};
    let header = null;
    const rawRows = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      if (line.startsWith('#')) {
        const body = line.slice(1).trim();
        const colon = body.indexOf(':');
        if (colon > 0) {
          const key = body.slice(0, colon).trim();
          const val = body.slice(colon + 1).trim();
          meta[key] = val;
        }
        continue;
      }
      if (!header) {
        header = line.split(',').map(s => s.trim());
        continue;
      }
      rawRows.push(line.split(',').map(s => s.trim()));
    }

    if (!header) return { meta, samples: [] };
    const idx = {};
    for (let i = 0; i < header.length; i++) idx[header[i]] = i;

    const xCol = idx.x !== undefined ? idx.x : idx.desktopX;
    const yCol = idx.y !== undefined ? idx.y : idx.desktopY;
    const isDesktop = idx.x === undefined && idx.desktopX !== undefined;
    const maxPressure = meta.MaxPressure ? parseFloat(meta.MaxPressure) : 1;
    const invMaxP = maxPressure > 0 ? 1 / maxPressure : 1;

    const samples = [];
    for (let i = 0; i < rawRows.length; i++) {
      const r = rawRows[i];
      const x = parseFloat(r[xCol]);
      const y = parseFloat(r[yCol]);
      const rawP = parseFloat(r[idx.pressure]);
      const pressure = rawP * invMaxP;
      const timeUs = idx.timeUs !== undefined ? parseFloat(r[idx.timeUs]) : i * 5000;
      const tiltX = idx.tiltX !== undefined ? parseFloat(r[idx.tiltX]) : 0;
      const tiltY = idx.tiltY !== undefined ? parseFloat(r[idx.tiltY]) : 0;
      const twist = idx.twist !== undefined ? parseFloat(r[idx.twist]) : 0;
      const buttons = idx.buttons !== undefined ? parseInt(r[idx.buttons], 10) : 1;
      const phase = idx.phase !== undefined && r[idx.phase]
        ? r[idx.phase]
        : (i === 0 ? 'd' : i === rawRows.length - 1 ? 'u' : 'm');
      const pointerType = idx.pointerType !== undefined && r[idx.pointerType] ? r[idx.pointerType] : 'pen';
      samples.push({ x, y, pressure, timeUs, tiltX, tiltY, twist, buttons, phase, pointerType });
    }

    // WinPenKit desktop recordings start at arbitrary desktop coordinates; shift near document origin
    if (isDesktop && samples.length > 0 && opts.normalizeDesktopOrigin !== false) {
      let minX = Infinity, minY = Infinity;
      for (const s of samples) {
        if (s.x < minX) minX = s.x;
        if (s.y < minY) minY = s.y;
      }
      const pad = opts.originPad !== undefined ? opts.originPad : 20;
      for (const s of samples) {
        s.x = s.x - minX + pad;
        s.y = s.y - minY + pad;
      }
    }

    return { meta, samples };
  }

  // Load Stroke Corpus JSON (formatVersion 1..8) preserving unmeasured channels as null
  function fromStrokeCorpus(take, options) {
    const opts = options || {};
    if (!take || !Array.isArray(take.columns)) {
      throw new Error('Invalid Stroke Corpus take JSON');
    }
    const cols = {};
    for (let i = 0; i < take.columns.length; i++) cols[take.columns[i]] = i;

    const fullScale = (take.device && take.device.fullScalePressure) || 1;
    const invFullScale = fullScale > 0 ? 1 / fullScale : 1;
    const rawStrokes = take.formatVersion === 1
      ? [{ readings: take.readings || [] }]
      : (take.strokes || []);

    const strokeIndex = opts.strokeIndex !== undefined ? opts.strokeIndex : 0;
    const selected = opts.allStrokes ? rawStrokes : (rawStrokes[strokeIndex] ? [rawStrokes[strokeIndex]] : []);

    const space = (take.coordinates && take.coordinates.space) || 'desktop';
    const maxX = take.coordinates && take.coordinates.maxX;
    const maxY = take.coordinates && take.coordinates.maxY;

    // Collect raw samples first so we can map to target box if requested
    const outStrokes = [];
    let minX = Infinity, minY = Infinity, maxPosX = -Infinity, maxPosY = -Infinity;

    for (const st of selected) {
      const readings = st.readings || [];
      if (readings.length === 0) continue;
      let baseTime = null;
      const samples = [];
      for (let i = 0; i < readings.length; i++) {
        const row = readings[i];
        let x = row[cols.x];
        let y = row[cols.y];
        if (space === 'tablet' && maxX > 0 && maxY > 0) {
          x = (x / maxX) * (opts.tabletTargetWidth || 800);
          y = (y / maxY) * (opts.tabletTargetHeight || 500);
        }
        const rawP = row[cols.pressure];
        const pressure = Math.max(0, Math.min(1, rawP * invFullScale));

        // Timing comes from host monotonic `arrived` (never `at` packet counter!)
        let timeUs = 0;
        if (cols.arrived !== undefined && row[cols.arrived] !== null && row[cols.arrived] !== undefined) {
          const arr = row[cols.arrived];
          if (baseTime === null) baseTime = arr;
          timeUs = arr - baseTime;
        } else {
          timeUs = i * 5000;
        }

        const lean = cols.lean !== undefined ? row[cols.lean] : null;
        const azDeg = cols.azimuth !== undefined ? row[cols.azimuth] : null;
        const twist = cols.twist !== undefined ? row[cols.twist] : null;

        let altitude = null;
        let azimuth = null;
        let tiltX = 0;
        let tiltY = 0;
        if (lean !== null && azDeg !== null) {
          altitude = (90 - lean) * (Math.PI / 180);
          azimuth = azDeg * (Math.PI / 180);
          const tanLean = Math.tan(lean * Math.PI / 180);
          tiltX = Math.atan(tanLean * Math.cos(azimuth)) * (180 / Math.PI);
          tiltY = Math.atan(tanLean * Math.sin(azimuth)) * (180 / Math.PI);
        }

        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxPosX) maxPosX = x;
        if (y > maxPosY) maxPosY = y;

        samples.push({
          x, y, pressure, timeUs,
          tiltX, tiltY,
          azimuth, altitude,
          twist: twist !== null ? twist : 0,
          hasTwist: twist !== null,
          hasTilt: lean !== null && azDeg !== null,
          buttons: 1,
          phase: i === 0 ? 'd' : 'm',
          pointerType: 'pen'
        });
      }
      outStrokes.push(samples);
    }

    // Optional fit into a target rectangle (e.g. canvas or brush preview box)
    if (opts.fitRect && outStrokes.length > 0 && Number.isFinite(minX)) {
      const r = opts.fitRect;
      const spanX = Math.max(1e-6, maxPosX - minX);
      const spanY = Math.max(1e-6, maxPosY - minY);
      const scale = opts.preserveAspect !== false
        ? Math.min(r.w / spanX, r.h / spanY)
        : 1;
      const sx = opts.preserveAspect !== false ? scale : r.w / spanX;
      const sy = opts.preserveAspect !== false ? scale : r.h / spanY;
      const ox = r.x + (r.w - spanX * sx) * 0.5;
      const oy = r.y + (r.h - spanY * sy) * 0.5;
      for (const st of outStrokes) {
        for (const s of st) {
          s.x = ox + (s.x - minX) * sx;
          s.y = oy + (s.y - minY) * sy;
        }
      }
    } else if (opts.originPad !== undefined && outStrokes.length > 0 && Number.isFinite(minX)) {
      const pad = opts.originPad;
      for (const st of outStrokes) {
        for (const s of st) {
          s.x = s.x - minX + pad;
          s.y = s.y - minY + pad;
        }
      }
    }

    return {
      meta: {
        id: take.id,
        name: take.name,
        formatVersion: take.formatVersion,
        tablet: take.device && take.device.tablet,
        pen: take.device && take.device.pen,
        space
      },
      strokes: outStrokes,
      samples: outStrokes[0] || []
    };
  }

  // Deterministic PRNG for synthetic low-pressure noise
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const synthetic = {
    straightLine: function (x0, y0, x1, y1, segments, pressure, stepUs) {
      const n = Math.max(1, segments | 0);
      const p = pressure === undefined ? 0.5 : pressure;
      const dt = stepUs === undefined ? 5000 : stepUs;
      const out = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        out.push({
          x: x0 + (x1 - x0) * t,
          y: y0 + (y1 - y0) * t,
          pressure: p,
          timeUs: i * dt,
          tiltX: 0, tiltY: 0, twist: 0, buttons: 1,
          phase: i === 0 ? 'd' : 'm',
          pointerType: 'pen'
        });
      }
      return out;
    },

    pressureRamp: function (x0, y0, x1, y1, segments) {
      const n = Math.max(2, segments | 0);
      const out = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const p = t <= 0.5 ? t * 2 : (1 - t) * 2;
        out.push({
          x: x0 + (x1 - x0) * t,
          y: y0 + (y1 - y0) * t,
          pressure: p,
          timeUs: i * 5000,
          tiltX: 0, tiltY: 0, twist: 0, buttons: 1,
          phase: i === 0 ? 'd' : 'm',
          pointerType: 'pen'
        });
      }
      return out;
    },

    slowSecondPoint: function (x0, y0, x1, y1, segments, firstGapUs, otherGapUs) {
      const n = Math.max(2, segments | 0);
      const g1 = firstGapUs === undefined ? 30000 : firstGapUs;
      const gn = otherGapUs === undefined ? 5000 : otherGapUs;
      const out = [];
      let tUs = 0;
      for (let i = 0; i <= n; i++) {
        const f = i / n;
        if (i === 1) tUs += g1;
        else if (i > 1) tUs += gn;
        out.push({
          x: x0 + (x1 - x0) * f,
          y: y0 + (y1 - y0) * f,
          pressure: 0.25 + 0.5 * Math.sin(f * Math.PI),
          timeUs: tUs,
          tiltX: 0, tiltY: 0, twist: 0, buttons: 1,
          phase: i === 0 ? 'd' : 'm',
          pointerType: 'pen'
        });
      }
      return out;
    },

    lowPressureNoise: function (x0, y0, x1, y1, steps, seed) {
      const n = Math.max(4, steps | 0);
      const rnd = mulberry32(seed || 1337);
      const out = [];
      for (let i = 0; i <= n; i++) {
        const f = i / n;
        const p = Math.max(0.001, 0.03 + (rnd() * 2 - 1) * 0.025);
        out.push({
          x: x0 + (x1 - x0) * f,
          y: y0 + (y1 - y0) * f,
          pressure: p,
          timeUs: i * 5000,
          tiltX: 0, tiltY: 0, twist: 0, buttons: 1,
          phase: i === 0 ? 'd' : 'm',
          pointerType: 'pen'
        });
      }
      return out;
    },

    winPenKitSampleCsv: function () {
      return [
        '# WinPenKit synthetic hardware-format sample',
        '# MaxPressure: 8191',
        'desktopX,desktopY,pressure,timeUs',
        '1420.5,680.25,1024,0',
        '1432.5,684.75,4095.5,5000',
        '1448.0,690.0,8191,10000'
      ].join('\n') + '\n';
    }
  };

  const api = { toCsv, fromCsv, fromStrokeCorpus, synthetic };
  ns.replay = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

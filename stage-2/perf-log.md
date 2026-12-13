# Stage 2 Performance Log

Measured on real hardware in **visible Chrome with GPU** (`Chrome/159.0.8154.59`, `ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x000024C7) Direct3D11 vs_5_0 ps_5_0, D3D11)`, Windows) at **2.25× display scale** (`window.devicePixelRatio = 2.25`, view canvas `2210 × 1440` device px) on a **`4000 × 3000`** 3-layer document.

Display canvas context attributes verified live: `willReadFrequently = false`, `desynchronized = true`, `alpha = false`.

## Visible-Chrome GPU Frame Timings (`4000 × 3000`, `2.25×` scale)

Each scenario ran 3 long curved/diagonal strokes across the viewport (35 animation frames each, 108 frame intervals total) after 1 warmup stroke, measuring per-frame input+raster+composite+view-blit work time, pen-up commit+tile-undo+thumbnail time separately, and dropped frames (`rAF` gap > 25 ms).

| Scenario (`4000 × 3000`, `2.25×`) | Work p50 | Work p95 | Work p99 | Pen-up avg | Pen-up max | Dropped (>25 ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Round @ Fit** (thumbnails ON) | 0.70 ms | 1.90 ms | 2.40 ms | 7.03 ms | 14.90 ms | 0 / 108 |
| **Airbrush @ Fit** (thumbnails ON) | 0.80 ms | 3.40 ms | 3.80 ms | 8.90 ms | 14.50 ms | 0 / 108 |
| **Pencil @ Fit** (thumbnails ON) | 1.20 ms | 2.40 ms | 3.30 ms | 6.27 ms | 11.90 ms | 0 / 108 |
| **Eraser @ Fit** (thumbnails ON) | 1.10 ms | 2.60 ms | 4.30 ms | 12.03 ms | 13.30 ms | 0 / 108 |
| **Round @ 200%** (thumbnails ON) | 0.20 ms | 0.80 ms | 0.90 ms | 2.73 ms | 3.10 ms | 0 / 108 |
| **Airbrush @ 200%** (thumbnails ON) | 0.30 ms | 0.40 ms | 0.80 ms | 1.27 ms | 1.60 ms | 0 / 108 |
| **Pencil @ 200%** (thumbnails ON) | 0.50 ms | 0.80 ms | 0.90 ms | 3.70 ms | 3.90 ms | 0 / 108 |
| **Eraser @ 200%** (thumbnails ON) | 0.40 ms | 0.80 ms | 0.90 ms | 4.03 ms | 6.10 ms | 0 / 108 |
| **Round @ Fit** (thumbnails OFF) | 0.50 ms | 1.80 ms | 2.20 ms | 4.10 ms | 6.20 ms | 0 / 108 |
| **Pencil @ Fit** (thumbnails OFF) | 1.10 ms | 2.50 ms | 2.90 ms | 9.80 ms | 11.60 ms | 0 / 108 |
| **Round @ Fit** (+ `3000 × 2200` imported layer) | 0.90 ms | 2.50 ms | 2.90 ms | 11.70 ms | 15.30 ms | 0 / 108 |
| **Round @ 200%** (+ `3000 × 2200` imported layer) | 0.50 ms | 0.70 ms | 0.80 ms | 2.27 ms | 3.00 ms | 0 / 108 |
| **Round 200 px @ Fit** (max brush size, 45° tilt) | 2.60 ms | 7.30 ms | 8.40 ms | 14.23 ms | 17.90 ms | 0 / 108 |
| **Pencil 200 px 65° @ Fit** (max brush size, 600×200 dabs) | 4.10 ms | 10.40 ms | 19.40 ms | 37.73 ms | 59.70 ms | 2 / 108 |

### Max-Size (`200 px`) 4-Second Continuous Stress Test (Before vs After Optimization)

Triggered by real-pen testing finding a severe Pencil slowdown at max brush size (`200 px`) after 2–3 seconds of continuous drawing:

| Brush (`size = 200 px`, 10 dabs/frame, 4 s continuous) | Before FPS | After FPS | Before Frame Avg | After Frame Avg | Before `stamp` | After `stamp` | Before `sync` | After `sync` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Round (45°)** | 60 | **60** | 6.0 ms | **4.4 ms** | 1.1 ms | 1.2 ms | 4.7 ms | **3.1 ms** |
| **Airbrush (45°)** | 60 | **60** | 6.5 ms | **5.0 ms** | 1.3 ms | 1.5 ms | 5.1 ms | **3.2 ms** |
| **Eraser (45°)** | 60 | **60** | 6.2 ms | **5.2 ms** | 1.2 ms | 1.8 ms | 4.8 ms | **3.2 ms** |
| **Pencil (0° upright)** | 32 | **60** | 31.0 ms | **6.4 ms** | 25.0 ms | **3.3 ms** | 6.0 ms | **3.0 ms** |
| **Pencil (45° tilt)** | 17 | **60** | 58.5 ms | **10.0 ms** | 48.0 ms | **5.4 ms** | 10.2 ms | **4.4 ms** |
| **Pencil (65° tilt, 600×200 dabs)** | 14 | **60** | 70.8 ms | **11.2 ms** | 58.3 ms | **6.0 ms** | 12.1 ms | **5.0 ms** |

**Optimizations applied:**
1. Replaced per-pixel `Math.sin`/`Math.cos`/hash in `sampleDocGrain` with a precomputed seamless `256×256` document-fixed `Float32Array` LUT.
2. Added exact per-row quadratic X-span clamping, interior fast path (`cov = 1` without `sqrt`/`hypot`), incremental `u`/`v` stepping, and `Math.sqrt` (instead of `Math.hypot`) on the 1–2 px boundary rim in `stampMaskEllipse`.
3. Added transparent-pixel fast path in `composeToImageData` (skipping zero-alpha layers before float multiplies) and coalesced live `flushDirtyDocument()` / overlay cursor updates to once per `requestAnimationFrame` (preventing 200 Hz `syncToCanvas` backlog).

## Separate Readback-Synchronised Microbenchmarks (`PF6`, `PF7`)

Reported apart from the live frame timings above (as required by `4-brushes-and-tools.md` — `PF7` uses a 1-pixel `getImageData` readback to force synchronous GPU completion, which the app never does while drawing):

| Check | What it measures | Headless Chrome `159.0.8154.59` (`1×`) |
| --- | --- | --- |
| **PF6** | 3-layer `256 × 256` compose + `2048 × 2048` long diagonal commit & tile undo | `compose256 = 2.30 ms`, `diagCommit+Undo = 2.10 ms` (85 touched tiles, `1,360 KB`) |
| **PF7** | Clipped `128 × 128` dirty view redraw vs full view redraw (with 1 px sync readback) | `smallDirty = 0.77 ms` vs `fullView = 1.10 ms` |

## Long-Session Undo Memory & Runtime (`4000 × 3000`, 3 visible layers, 204 edits)

Workload: 50 varied Stroke Corpus `smooth-pressure-change` strokes (including `2600 × 1900` long diagonals) replayed 4 times across all 3 layers (200 strokes) + 4 layer opacity/visibility edits between rounds = **204 edits**. Verified bit-for-bit across all 3 layers (`144 MB` pixel data + layer properties) after undoing 50 edits and redoing 50 edits.

| Run | Budget | Peak bytes | End bytes | Kept | Dropped | Undo 50 exact | Redo 50 exact | Total time |
| --- | ---: | ---: | ---: | ---: | ---: | :---: | :---: | ---: |
| **Default** | 512 MB | 124.81 MB | 124.81 MB | 204 | 0 | PASS | PASS | 715 ms |
| **Tight (forced drop)** | 69 MB | 68.98 MB | 68.63 MB | 113 | 91 | PASS | PASS | 663 ms |

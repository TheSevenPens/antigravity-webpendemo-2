# Stage 2 Performance Log

Measured on real hardware in **visible Chrome with GPU** (`Chrome/159.0.8154.59`, `ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x000024C7) Direct3D11 vs_5_0 ps_5_0, D3D11)`, Windows) at **2.25× display scale** (`window.devicePixelRatio = 2.25`, view canvas `2210 × 1440` device px) on a **`4000 × 3000`** 3-layer document.

Display canvas context attributes verified live: `willReadFrequently = false`, `desynchronized = true`, `alpha = false`.

## Visible-Chrome GPU Frame Timings (`4000 × 3000`, `2.25×` scale)

Each scenario ran 3 long curved/diagonal strokes across the viewport (35 animation frames each, 108 frame intervals total) after 1 warmup stroke, measuring per-frame input+raster+composite+view-blit work time, pen-up commit+tile-undo+thumbnail time separately, and dropped frames (`rAF` gap > 25 ms).

| Scenario (`4000 × 3000`, `2.25×`) | Work p50 | Work p95 | Work p99 | Pen-up avg | Pen-up max | Dropped (>25 ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Round @ Fit** (thumbnails ON) | 0.90 ms | 3.30 ms | 3.80 ms | 4.83 ms | 7.60 ms | 0 / 108 |
| **Airbrush @ Fit** (thumbnails ON) | 0.70 ms | 3.00 ms | 3.40 ms | 10.47 ms | 18.20 ms | 0 / 108 |
| **Pencil @ Fit** (thumbnails ON) | 2.50 ms | 8.00 ms | 8.80 ms | 6.83 ms | 9.00 ms | 0 / 108 |
| **Eraser @ Fit** (thumbnails ON) | 1.00 ms | 2.70 ms | 3.40 ms | 10.07 ms | 12.50 ms | 0 / 108 |
| **Round @ 200%** (thumbnails ON) | 0.30 ms | 0.70 ms | 0.90 ms | 2.40 ms | 4.20 ms | 0 / 108 |
| **Airbrush @ 200%** (thumbnails ON) | 0.30 ms | 1.00 ms | 1.40 ms | 3.87 ms | 5.40 ms | 0 / 108 |
| **Pencil @ 200%** (thumbnails ON) | 1.00 ms | 2.20 ms | 2.50 ms | 4.50 ms | 5.40 ms | 0 / 108 |
| **Eraser @ 200%** (thumbnails ON) | 0.60 ms | 1.00 ms | 1.10 ms | 3.37 ms | 5.60 ms | 0 / 108 |
| **Round @ Fit** (thumbnails OFF) | 1.00 ms | 1.80 ms | 2.20 ms | 8.23 ms | 11.90 ms | 0 / 108 |
| **Pencil @ Fit** (thumbnails OFF) | 2.60 ms | 4.50 ms | 8.50 ms | 6.87 ms | 8.40 ms | 0 / 108 |
| **Round @ Fit** (+ `3000 × 2200` imported layer) | 1.30 ms | 3.00 ms | 3.20 ms | 9.40 ms | 12.10 ms | 0 / 108 |
| **Round @ 200%** (+ `3000 × 2200` imported layer) | 0.60 ms | 0.70 ms | 0.80 ms | 0.77 ms | 0.90 ms | 0 / 108 |

**Notes:**
- **Zero dropped frames (`0 / 108`) across every single scenario.**
- **Thumbnail cost:** Layer thumbnails are cached `40 × 30` off-screen canvases updated only on pen-up / commit for the affected layer by sampling `1,200` pixels directly from the layer's `Uint8ClampedArray` (no canvas readback, no full-layer downscale). Comparing `thumbs ON` vs `thumbs OFF` shows thumbnail update overhead is under ~0.3 ms (within run-to-run GC/JIT jitter) and causes zero frame drops.
- **Large imported layer:** Adding a `3000 × 2200` imported RGBA layer underneath the active ink layer kept Fit work p99 at `3.20 ms` and 200% work p99 at `0.80 ms`, with `0 / 108` dropped frames.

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

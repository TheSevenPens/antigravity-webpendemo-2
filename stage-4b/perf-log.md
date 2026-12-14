# Stage 4B Performance Log

- **Hardware / Browser:** Windows headless Chromium (`Chrome/159.0.8154.59`)
- **Guide commit:** `984b0ccc6ebeec5055b6881137e1f2241a5a3b40`
- **Target (Spec 4B):** Saving a `4000 × 3000` 10-layer document must not freeze live painting (smooth `< 16.7 ms` frame times during save), and re-saving after painting 1 stroke on 1 layer must encode only 1 layer and take a fraction of the first save's time.

## 4000 × 3000 10-Layer Save & Live Painting During Save

| Display Scale | First Save (10 layers, 4 painted) | 1-Stroke Re-Save (1 changed layer) | Speedup | Live Paint Frames During 1st Save | Median Frame | Max Frame | Result |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `1×` | 1,222 ms | 531 ms | **2.3× faster** | 49 frames | **0.30 ms** | 2.00 ms | **PASS** |
| `2×` | 1,446 ms | 537 ms | **2.7× faster** | 52 frames | **0.40 ms** | 2.10 ms | **PASS** |
| `3×` | 1,535 ms | 513 ms | **3.0× faster** | 46 frames | **0.30 ms** | 1.80 ms | **PASS** |

## Architecture Notes
- Layer buffers are snapshot-copied at save start and transferred via transferable `ArrayBuffer`s to `shared/file/ora-worker.js`, so PNG Sub filtering and `CompressionStream('deflate')` run completely off the main thread while strokes continue at ~0.3–0.4 ms/frame.
- `session.encodeCache` caches encoded layer PNGs, mask PNGs, and clipping/mask fallback PNGs keyed by `pixelRev` / `mask.rev` / clipping-base revision. On a 1-stroke re-save, only the single edited layer (plus `mergedimage.png` and `thumbnail.png`) is re-encoded.
- Autosave reuses the exact same `session.encodeCache` and Worker client.

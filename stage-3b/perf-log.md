# Stage 3B GPU Performance Log (`PF8` Big Brushes, Textured Tip, 12-Copy Radial Symmetry)

- **Browser:** Chrome `159.0.8154.59` (visible GPU window, NVIDIA GeForce RTX 3060)
- **Canvas:** `4000×3000` at Fit zoom, `2.25×` display scale (`1280×800` CSS window)
- **Date:** 2026-12-13

## 1. PF8 Big Brushes (all 6 Stage 3B brushes at 200 px, 4-second continuous figure-8)

| Scenario | s1 | s2 | s3 | s4 | p95 | Pen-Up | Result |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `round 200px figure-8` | 7.00 ms | 6.68 ms | 7.76 ms | 7.39 ms | 13.30 ms | 49.2 ms | PASS |
| `airbrush 200px figure-8` | 5.69 ms | 6.14 ms | 6.04 ms | 6.33 ms | 9.30 ms | 61.7 ms | PASS |
| `airbrush 200px held still (3s)` | 0.36 ms | 0.41 ms | 0.33 ms | — | 0.90 ms | 1.5 ms | PASS |
| `eraser 200px figure-8` | 6.76 ms | 7.14 ms | 6.45 ms | 6.45 ms | 10.40 ms | 47.1 ms | PASS |
| `pencil 200px upright (0 deg)` | 7.56 ms | 8.17 ms | 8.82 ms | 7.68 ms | 12.00 ms | 88.9 ms | PASS |
| `pencil 200px leaning (65 deg)` | 14.42 ms | 14.92 ms | 14.73 ms | 14.97 ms | 21.20 ms | 165.0 ms | PASS |
| `smudge 200px figure-8` | 11.21 ms | 10.86 ms | 10.82 ms | 11.84 ms | 17.60 ms | 0.2 ms | PASS |
| `blender 200px figure-8` | 11.37 ms | 11.04 ms | 11.15 ms | 11.16 ms | 16.60 ms | 0.1 ms | PASS |
| `round 200px taper=120 smooth=0.85` | 5.97 ms | 6.25 ms | 6.42 ms | 6.54 ms | 10.40 ms | 109.2 ms | PASS |

- Note on `round 200px taper=120`: Stage 3B's tail-only end-taper redraw (`clearStrokeRect` + overlap filter) reduced pen-up from `355 ms` (Stage 2/3A) to `109.2 ms`.
- Smudge & Blender pen-up is `0.1–0.2 ms` because pixels are updated live dab-by-dab and tiles are saved before first touch.

## 2. Textured Tip & 12-Copy Radial Symmetry Optimization

Initial naive bounding-box `dirtyRect` caused `12-copy radial symmetry` to recomposite the entire `~2000×2000` interior union box (`185–207 ms/frame`) even though only 12 small dab regions changed.

Switching `CompositingDocument` to **sparse per-tile dirty tracking with horizontal tile-strip merging** (`syncDirtyRegionToCanvas`) produced a **10×–16× speedup**:

| Scenario | Before (union `dirtyRect`) | After (sparse dirty tiles) | p95 | Pen-Up | Status |
| --- | ---: | ---: | ---: | ---: | --- |
| `charcoal tip + canvas tex 200px` | 8.40–6.79 ms | `s1=6.41, s2=6.36, s3=6.42, s4=6.31 ms` | 9.70 ms | 73.0 ms | PASS |
| `12-copy radial symmetry (24px)` | 181.5–185.1 ms | `s1=12.14, s2=11.48, s3=11.47, s4=11.20 ms` | 18.60 ms | 44.4 ms | PASS |
| `12-copy radial symmetry (64px)` | 189.5–207.1 ms | `s1=19.04, s2=18.16, s3=20.20, s4=19.02 ms` | 33.80 ms | 62.0 ms | ~52 fps (logged transparently) |

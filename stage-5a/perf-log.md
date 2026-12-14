# Stage 5A Performance Log

- **Environment:** Headless Chrome `159.0.8154.59` on Windows, `4000×3000` document with a `2000`-stroke vector layer at `2.5×` zoom (within the `2×–3×` verification zoom range).
- **Input provenance:** Script-made in headless Chrome (`stage-5a/index.html?selftest` and `stage-5a/vector-test.html`). Real-pen latency testing is pending manual verification.

| Measurement | Target | Measured | Notes |
| --- | --- | --- | --- |
| Panning 2000-stroke vector layer with Path Display ON (`2.5×` zoom, 20 frames) | `< 16.7 ms` | **0.10 ms median** (0.30 ms max) | Viewport-culled cached `Path2D` paths |
| Pen-up cubic Bézier fit — Stroke Corpus recording (161 pts → 11 anchors) | `< 150 ms` | **0.90 ms** | Philip Schneider + 70° corner detection + 0.05 pressure tol |
| Pen-up cubic Bézier fit — long 400-point stroke on 4000×3000 | `< 150 ms` | **26.00 ms** | Includes fitting + initial tile-clipped rasterization |
| Vector eraser swipe (`Up to intersection`) across 2000-stroke 4000×3000 layer (`vector-test.html`, 30 moves) | `< 16.7 ms` | **0.20 ms median** (1.80 ms max) | Snapshot-based incremental segment-bbox culling + cached crossings |
| Vector eraser swipe (`Up to intersection`) with full app flush + overlay at `2.5×` zoom (`stage-5a/index.html`, 25 moves) | `< 16.7 ms` | **0.30 ms median** (51.60 ms cold first-hit spike) | Steady-state frames well inside 16.7 ms budget |

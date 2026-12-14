# Stage 3C GPU Performance Log (4000×3000 Fill, Magic Wand, Transform Drag, Marching Ants)

- **Browser:** Chrome `159.0.8154.59` (visible GPU window, NVIDIA GeForce RTX 3060)
- **Canvas:** `4000×3000` at Fit zoom, `2.25×` display scale (`1280×800` CSS window)
- **Date:** 2026-12-13

## Measurements (`perf-stage3c --visible --scale 2.25`)

| Workload | Result | Notes |
| --- | ---: | --- |
| Magic Wand (`4000×3000`, 12,000,000 px) | **126.7 ms** | Non-recursive Int32-stack scanline flood fill (`PASS < 1000 ms`) |
| Fill Bucket (`4000×3000`, 12,000,000 px + undo tiles) | **491.3 ms** | Non-recursive scanline fill + tile snapshot for undo (`PASS < 1000 ms`) |
| Paint 200 px Round inside selection w/ Marching Ants | **p50 = 5.50 ms, p95 = 8.40 ms** | Cached merged-segment outline (`4` segments); zero recomputation while painting (`PASS < 16.7 ms`) |
| Transform `800×600` (480k px) live bilinear rotated drag @ Fit | **p50 = 50.90 ms, p95 = 56.60 ms** | Exact CPU premultiplied bilinear preview from original copy (~19–20 fps on 480k px; logged transparently — an offscreen GPU-blitted preview layer during drag is a natural follow-up optimization) |

# Stage 1 Performance Log

- **Machine:** Windows 11, NVIDIA GPU
- **Browser:** Chrome `159.0.8154.59` (visible window with GPU acceleration, `--force-device-scale-factor`)
- **Canvas context:** `{ alpha: false, desynchronized: true }` (`desynchronized=true`, `willReadFrequently=false`)
- **Scales measured:** `1×`, `2.25×` (`2199×1489`), `3×` (`2931×1983`)

| Layer | Date | Scale | App work per frame (median / p95) | Dropped frames | Pen to pixel (median / p95) | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| 3: Display (PF1, PF2, PF3) | 2026-12-13 | 1× / 2.25× / 3× | PF3 64×64 present: `0.30 / 0.30 ms` (1×), `0.10 / 0.40 ms` (2.25×), `0.10 / 0.40 ms` (3×) | `0 / 34` at all 3 scales | N/A (no live stroke yet) | PF1: round 50px `0.012 ms/dab`, ellipse 70×20px `0.035 ms/dab`. PF2: 2048×1536 diagonal commit (140 tiles) `0.80 ms`, `dirtyAfter=null`. |

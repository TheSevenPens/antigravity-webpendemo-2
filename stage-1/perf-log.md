# Stage 1 Performance Log

- **Machine:** Windows 11, NVIDIA GPU
- **Browser:** Chrome `159.0.8154.59` (visible window with GPU acceleration, `--force-device-scale-factor`)
- **Canvas context:** `{ alpha: false, desynchronized: true }` (`desynchronized=true`, `willReadFrequently=false`)
- **Scales measured:** `1×`, `2.25×` (`2199×1489`), `3×` (`2931×1983`)

| Layer | Date | Scale | App work per frame (median / p95) | Dropped frames | Pen to pixel (median / p95) | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| 3: Display (PF1, PF2, PF3) | 2026-12-13 | 1× / 2.25× / 3× | PF3 64×64 present: `0.30 / 0.30 ms` (1×), `0.10 / 0.40 ms` (2.25×), `0.10 / 0.40 ms` (3×) | `0 / 34` at all 3 scales | N/A (no live stroke yet) | PF1: round 50px `0.012 ms/dab`, ellipse 70×20px `0.035 ms/dab`. PF2: 2048×1536 diagonal commit (140 tiles) `0.80 ms`, `dirtyAfter=null`. |
| 4–6: Recordings, Brush & Live Input (Step 3, before M28/tile fix) | 2026-12-13 | 2.25× / 3× | Width: `0.10 / 0.40 ms` (2.25×), `0.20 / 0.60 ms` (3×); Opacity: `0.20 / 0.60 ms` (2.25×), `0.20 / 0.80 ms` (3×) | Width: `1/87` (2.25×), `2/86` (3×); Opacity: `1/87` (2.25×), `1/88` (3×) | Width: `0.40 / 5.30 ms` (2.25×), `0.60 / 5.70 ms` (3×) | penUp stall `7.30 ms` (2.25×) / `5.30 ms` (3×); traced to `area.getBoundingClientRect()` inside `setMarkerFromSample` (M28 layout thrash) + 32×32 tile granularity. |
| 4–6: Recordings, Brush & Live Input (Step 3, after M28 fix + 16×16 tiles) | 2026-12-13 | 1× / 2.25× / 3× | Width: `0.10/0.30` (1×), `0.10/0.20` (2.25×), `0.10/0.20` (3×); Opacity: `0.10/0.30` (1×), `0.10/0.20` (2.25×), `0.20/0.30` (3×); Hover: `0.00/0.10 ms` | Width: `0/86` (1×), `1/87` (2.25×), `1/86` (3×); Opacity: `0/85` (1×), `0/87` (2.25×), `1/87` (3×) | Width: `0.30/2.80` (1×), `0.30/1.40` (2.25×), `0.40/1.50` (3×); Opacity: `0.40/4.50` (1×), `0.30/1.10` (2.25×), `0.40/1.60` (3×) | penUp: `1.30 ms` (1×), `2.30 ms` (2.25×), `3.40 ms` (3× Width) / `4.70 ms` (3× Opacity). Max work = penUp. PF2: `0.70 ms` (353 16×16 tiles). |

# Stage 2 Performance Log

- **Machine:** Windows 11, NVIDIA GPU
- **Browser:** Chrome `159.0.8154.59` (`--force-device-scale-factor`)
- **Document:** `4000 × 3000` (3 visible 8-bit premultiplied RGBA layers + 1 float stroke coverage mask)

| Step | Date | Scale / View | Metric | Result | Notes |
| --- | --- | --- | --- | --- | --- |
| 5: The view | 2026-12-13 | `2.25×` (`2241×1440`, visible Chrome + GPU) | PF7 clipped dirty (`128×128` doc) vs full view (with 1px sync readback) | `smallDirty=2.25 ms` vs `fullView=0.64 ms` | On NVIDIA GPU, unclipped full-quad `drawImage` was `0.64 ms`; headless 1× (`980×631`) was `0.67 ms` vs `0.62 ms`. |
| 6: Layers & undo | 2026-12-13 | `2048×2048` 3 layers (PF6) | 3-layer `256×256` compose; diagonal commit + tile undo capture | `compose256=2.32 ms`; `diagCommit+Undo=2.00 ms` (85 tiles, `1360 KB`) | 60-px stroke undo uses `2` tiles (`32 KB`); thumbnails cached per `layer.id` and updated only on changed layers after commit. |

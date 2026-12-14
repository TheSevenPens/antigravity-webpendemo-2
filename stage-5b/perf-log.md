# Stage 5B Performance Log

- **Environment:** Headless Chrome `159.0.8154.59` on Windows, `4000×3000` document with a `2000`-stroke vector layer at `2.5×` zoom (within the `2×–3×` verification zoom range).
- **Input provenance:** Script-made in headless Chrome (`stage-5b/index.html?selftest` and `stage-5b/editor-test.html`). Real-pen latency testing is pending manual verification.

| Measurement | Target | Measured | Notes |
| --- | --- | --- | --- |
| Dragging an anchor on a 12-segment scattered stroke inside a 2000-stroke 4000×3000 layer (`2.5×` zoom, Path Display ON, 20 frames) | `< 16.7 ms` | **6.00 ms median** (7.10 ms max) | Re-renders only tiles overlapping the 2 adjacent segments |
| Restyling 500 selected strokes + re-render (`stage-5b/index.html`, 4000×3000 doc) | `< 1000 ms` | **34.5 ms** | Preserves every stroke's seed and dab distances |
| Restyling 500 scattered textured strokes + re-render (`stage-5b/editor-test.html`, 1200×900 doc) | `< 1000 ms` | **20.7 ms** | 48× inside budget |
| Hotkey registry conflict check (all Stage 1–5B shortcuts) | `0 conflicts` | **0 conflicts** | `U` Shape, `O` Object, `A` Points, `J` Connect, `Shift+V` Vector Paths |

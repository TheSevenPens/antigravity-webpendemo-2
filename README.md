# antigravity-webpendemo-2

Stages 1, 2, 3A, 3B, 3C, 4A, and 4B built from scratch from the [*Build a pen web app*](https://github.com/TheSevenPens/devnotes/blob/984b0ccc6ebeec5055b6881137e1f2241a5a3b40/docs/build-a-pen-web-app/README.md) guide and stage specs ([Stage 1–2: devnotes#88](https://github.com/TheSevenPens/devnotes/issues/88), [Stage 3: devnotes#95](https://github.com/TheSevenPens/devnotes/issues/95), [Stage 4: devnotes#99](https://github.com/TheSevenPens/devnotes/issues/99)).

Built with zero runtime build step and zero npm dependencies: classic static HTML/CSS/JS scripts that run identically from disk (`file://`), through a local dev server with live-reload injection, and from a GitHub Pages subpath (`/antigravity-webpendemo-2/`).

## Stages & Tags

- **`stage-1/`** (`stage-1-done`) — **Stage 1: Pen tester** (real-pen tested by Seven).
- **`stage-2/`** (`stage-2-done`) — **Stage 2: Painter** (real-pen tested by Seven).
- **`stage-3a/`** (`stage-3a-done`) — **Stage 3A: Compositing** (17 W3C+Add blend modes, isolated & pass-through groups, clipping runs, layer/group/adjustment masks, Invert/HSL/Levels adjustments, live stroke in tree, lazy per-tile below-layer cache; *real-pen test pending*).
- **`stage-3b/`** (`stage-3b-done`) — **Stage 3B: Brushes that move paint** (premultiplied Smudge & Blender, 6-input × 6-setting Dynamics with per-pairing curves, backward-sampled Tips, document-fixed Texture LUTs, screen-pixel Pulled-String Stabiliser, document-space Symmetry, 7-category Brush Settings panel; *real-pen test pending*).
- **`stage-3c/`** (`stage-3c-done`, `stage-3-final`) — **Stage 3C: Selections, transforms & fill** (mask-backed Rect/Ellipse/non-zero Lasso/Polygon/Magic Wand, pen mode buttons, cached marching ants, cut/copy/paste, floating premultiplied Nearest/Bilinear/Bicubic Transforms with edge-clipping warning, non-recursive Fill Bucket with gap closing ON by default & expand, main menu bar, central hotkey registry, collapsible sidebar panels; *real-pen test pending*).
- **`stage-4a/`** (`stage-4a-done`) — **Stage 4A: Documents & tabs** (multi-document tab strip with overflow menu, revision-based unsaved tracking including two-half save-while-painting, pixel-only New Document dialog with presets & shared app-wide memory/undo budget, Open Image as reference doc + drag-and-drop, cross-document Eyedropper & Copy/Paste as floating transform, empty-window state; real-pen tested by Seven).
- **`stage-4b/`** (`stage-4b-done`) — **Stage 4B: Saving, opening & autosave** (deterministic OpenRaster `.ora` + `pw:` namespace extensions + pre-baked fallbacks, zero-DOM ZIP & exact-alpha PNG encoder/decoder, off-thread Web Worker encoding with per-layer encode caching, FSAA `Save`/`Save as…`/`Open…`/`Open recent` + byte-identical download fallback, atomic IndexedDB autosave with Web Locks multi-tab isolation & crash recovery, `Help → Storage & Autosave…`; real-pen tested by Seven).

## Shared UI-Free Engine (`shared/`)

- `shared/input/` — Pointer filtering, contact/eraser rules, coalesced event extraction, angle conversion.
- `shared/display/` — Sharp device-pixel canvas sizing via `ResizeObserver` (`device-pixel-content-box`) and exact pointer mapping.
- `shared/view/` — `ViewTransform` (zoom ladder, rotation, H/V flips, exact 100% snapping, tilt azimuth & twist conversion).
- `shared/pressure/` — Pressure curve (`low`, `high`, `bend`), separate pressure & position EMAs, catch-up, taper, minimum width.
- `shared/colour/` — Exact `RGB ↔ HSV`, hex parser, OKLCH lightness, fg/bg swap, recent colours.
- `shared/mask/` — `GrayMask` with `64×64` swap-in-place tile undo.
- `shared/compositing/` — `blend.js` (all 17 blend modes & Invert/HSL/Levels) and `tree-document.js` (`CompositingDocument` + `CompositingHistory`, flat compiled op list, lazy below-layer tile cache, sparse dirty-tile syncing).
- `shared/brush/` — `brush.js` (Stage 1), `painter-brush.js` (Stage 2/3A), `smudge.js`, `dynamics.js`, `stroke-mods.js`, `brush-engine-3b.js` (Stage 3B/3C).
- `shared/selection/` — `selection.js` (`SelectionMask`, shapes, non-zero lasso, feather/grow/shrink, Magic Wand, cached marching ants) and `fill.js` (non-recursive scanline Fill Bucket with gap closing & expand).
- `shared/transform/` — `transform.js` (`TransformSession`, exact quarter turns, premultiplied Nearest/Bilinear/Bicubic resampling, outside-canvas warning, cut/copy/paste).
- `shared/documents/` — `document-manager.js` (`DocumentSession`, `DocumentManager`, presets, shared memory & undo budgets, `isSameEntry()` deduplication, right-then-left tab close rules).
- `shared/file/` — Zero-DOM OpenRaster stack: `crc32.js`, deterministic `zip.js`, exact-alpha `png.js`, namespace-aware `openraster.js`, off-thread `ora-worker.js` + `worker-client.js`, IndexedDB `recent-store.js`, and `save-controller.js`.
- `shared/autosave/` — `autosave.js` (atomic new-key → pointer → delete-old IndexedDB & memory stores, pause + 60s scheduler, Web Locks live-instance isolation & crash recovery).
- `shared/replay/` — Stroke recording JSON serializer, synthetic generators, and bundled Stroke Corpus v8 recording.

## How to run

1. **Direct from disk (`file://`):** Open `index.html` or any `stage-*/index.html` directly in Chrome or Edge.
2. **Local dev server (with live-reload injection):**
   ```powershell
   dotnet run --project test\PenHarness.csproj -- serve --port 8080
   ```
3. **GitHub Pages subpath simulation:**
   ```powershell
   dotnet run --project test\PenHarness.csproj -- serve --port 8080 --pages
   ```
4. **In-browser self-test:** Append `?selftest` to any stage's `index.html`.

## How to run the automated verification suite

Build the `.NET 10` CDP harness once:

```powershell
dotnet build test\PenHarness.csproj
```

Then run checks across all 6 display scales (`1, 1.25, 1.5, 2, 2.25, 3`):

```powershell
# Startup & launcher link checks (E1-E4)
dotnet run --project test\PenHarness.csproj --no-build -- check-startup stage-3c/index.html --stage 2
dotnet run --project test\PenHarness.csproj --no-build -- check-links

# Stage 1, 2, 3A, 3B, 3C selftests & trusted CDP pen checks
dotnet run --project test\PenHarness.csproj --no-build -- selftest stage-1/index.html --scales 1,1.25,1.5,2,2.25,3 --check-d4
dotnet run --project test\PenHarness.csproj --no-build -- cdp-stage1 --scales 1,1.25,1.5,2,2.25,3
dotnet run --project test\PenHarness.csproj --no-build -- selftest stage-2/index.html --scales 1,1.25,1.5,2,2.25,3
dotnet run --project test\PenHarness.csproj --no-build -- cdp-stage2 --scales 1,1.25,1.5,2,2.25,3
dotnet run --project test\PenHarness.csproj --no-build -- selftest stage-3a/index.html --scales 1,1.25,1.5,2,2.25,3
dotnet run --project test\PenHarness.csproj --no-build -- cdp-stage3a --scales 1,1.25,1.5,2,2.25,3
dotnet run --project test\PenHarness.csproj --no-build -- selftest stage-3b/index.html --scales 1,1.25,1.5,2,2.25,3
dotnet run --project test\PenHarness.csproj --no-build -- cdp-stage3b --scales 1,1.25,1.5,2,2.25,3
dotnet run --project test\PenHarness.csproj --no-build -- selftest stage-3c/index.html --scales 1,1.25,1.5,2,2.25,3
dotnet run --project test\PenHarness.csproj --no-build -- cdp-stage3c --scales 1,1.25,1.5,2,2.25,3
dotnet run --project test\PenHarness.csproj --no-build -- selftest stage-4a/index.html --scales 1,1.25,1.5,2,2.25,3
dotnet run --project test\PenHarness.csproj --no-build -- cdp-stage4a --scales 1,1.25,1.5,2,2.25,3
dotnet run --project test\PenHarness.csproj --no-build -- selftest stage-4b/format-test.html --scales 1
dotnet run --project test\PenHarness.csproj --no-build -- selftest stage-4b/index.html --scales 1,1.25,1.5,2,2.25,3
dotnet run --project test\PenHarness.csproj --no-build -- cdp-stage4b --scales 1,2,3

# Visible-GPU speed benchmarks (4000x3000 @ 2.25x scale)
dotnet run --project test\PenHarness.csproj --no-build -- pf8 stage-3c/index.html --visible --scale 2.25 --brushes round,airbrush,eraser,pencil,smudge,blender
dotnet run --project test\PenHarness.csproj --no-build -- perf-stage3a --visible --scale 2.25
dotnet run --project test\PenHarness.csproj --no-build -- perf-stage3b --visible --scale 2.25
dotnet run --project test\PenHarness.csproj --no-build -- perf-stage3c --visible --scale 2.25
```

## Real-pen testing status

- **Stage 1, Stage 2, Stage 4A, Stage 4B:** real-pen tested by Seven (passed — Stage 4A/4B verified with real pen hardware and real file save/load).
- **Stage 3A, 3B, 3C:** automated checks complete; **real-pen testing is `pending`** for standalone Stage 3A–3C builds (Stage 4B includes all Stage 3 features).

## Attribution

- Bundled pen stroke recording `shared/replay/strokes/smooth-pressure-change.json` (and its `file://` wrapper `shared/replay/strokes-data.js`) is from [Stroke Corpus](https://github.com/TheSevenPens/StrokeCorpus) by TheSevenPens, licensed under **CC BY 4.0**. See `shared/replay/strokes/ATTRIBUTION.md`.

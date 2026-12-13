# antigravity-webpendemo-2

Stage 1 (pen tester) and Stage 2 (painter) built from scratch from the [*Build a pen web app*](https://github.com/TheSevenPens/devnotes/blob/af608546610b278f7682a4c23baa09e0059ceb7d/docs/build-a-pen-web-app/README.md) guide, *Pressure curves*, *Painting app UI*, and stage specs ([TheSevenPens/devnotes#88](https://github.com/TheSevenPens/devnotes/issues/88)).

Built with zero runtime build step and zero npm dependencies: classic static HTML/CSS/JS scripts that run identically from disk (`file://`), through a local dev server with live-reload injection, and from a GitHub Pages subpath (`/antigravity-webpendemo-2/`).

## Layout

- `index.html` — Root launcher with links to both stages, check reports, and pinned guide commit (`af608546610b278f7682a4c23baa09e0059ceb7d`).
- `stage-1/` — **Stage 1: Pen tester** (`index.html`, `app.js`, `selftest.js`, `checks-report.html`, `perf-log.md`).
- `stage-2/` — **Stage 2: Painter** (`index.html`, `app.js`, `selftest.js`, `checks-report.html`, `perf-log.md`).
- `shared/` — Reusable UI-free kernel modules:
  - `shared/input/` — Pointer filtering, contact/eraser rules, coalesced event extraction, angle conversion.
  - `shared/surface/` — Stage 1 float surface & layer stack; Stage 2 multi-layer `PainterDocument` (`Uint8ClampedArray` premultiplied RGBA + `64×64` tile tracking) and `HistoryManager` (swap-in-place tile undo with 512 MB budget).
  - `shared/display/` — Sharp device-pixel canvas sizing via `ResizeObserver` (`device-pixel-content-box`) and exact pointer mapping.
  - `shared/view/` — Single `ViewTransform` object (zoom ladder, rotation, H/V flips, exact 100% snapping, tilt azimuth conversion).
  - `shared/pressure/` — Pressure curve (`low`, `high`, `bend`), separate pressure & position EMAs, straight-line catch-up, taper & minimum width.
  - `shared/colour/` — Exact `RGB ↔ HSV` (preserving hue through grey), `#rgb`/`#rrggbb` parser, OKLCH lightness, fg/bg swap, recent colours on stroke use.
  - `shared/brush/` — Stage 1 brush engine (`brush.js`) and Stage 2 `PainterBrushEngine` (`painter-brush.js`).
  - `shared/replay/` — Stroke recording JSON serializer, synthetic generators, and bundled Stroke Corpus v8 recording.
- `test/` — Zero-dependency `.NET 10` Chrome DevTools Protocol (CDP) test harness (`PenHarness.csproj`) driving real Chrome (`--force-device-scale-factor`) for startup checks, multi-scale selftests, device-pixel screenshots (`D4`, `V9`), trusted CDP pen input, long-session undo, and visible-GPU speed benchmarks.

## How to run

1. **Direct from disk (`file://`):** Open `index.html`, `stage-1/index.html`, or `stage-2/index.html` directly in Chrome or Edge.
2. **Local dev server (with live-reload script injection):**
   ```powershell
   dotnet run --project test\PenHarness.csproj -- serve --port 8080
   ```
   Then open `http://127.0.0.1:8080/`.
3. **GitHub Pages subpath simulation:**
   ```powershell
   dotnet run --project test\PenHarness.csproj -- serve --port 8080 --pages
   ```
   Then open `http://127.0.0.1:8080/antigravity-webpendemo-2/`.
4. **In-browser self-test:** Append `?selftest` to `stage-1/index.html` or `stage-2/index.html`.

## How to run the automated verification suite

Build the test harness once:

```powershell
dotnet build test\PenHarness.csproj
```

Then run any check:

```powershell
# Startup checks (E1-E4: disk file://, dev server with live-reload injection, GitHub Pages subpath)
dotnet run --project test\PenHarness.csproj --no-build -- check-startup index.html
dotnet run --project test\PenHarness.csproj --no-build -- check-startup stage-1/index.html
dotnet run --project test\PenHarness.csproj --no-build -- check-startup stage-2/index.html
dotnet run --project test\PenHarness.csproj --no-build -- check-links

# Stage 1 checks (53 in-page + D4 device-pixel screenshots + trusted CDP T1-T6 + visible-GPU perf)
dotnet run --project test\PenHarness.csproj --no-build -- selftest stage-1/index.html --scales 1,1.25,1.5,2,2.25,3 --check-d4
dotnet run --project test\PenHarness.csproj --no-build -- selftest stage-1/index.html --scales 1.25,1.5 --offset 0.37 --check-d4
dotnet run --project test\PenHarness.csproj --no-build -- cdp-stage1 --scales 1,1.25,1.5,2,2.25,3
dotnet run --project test\PenHarness.csproj --no-build -- pf3 stage-1/index.html --visible
dotnet run --project test\PenHarness.csproj --no-build -- perf-stage1 --visible --scales 2.25,3 --ten-sec

# Stage 2 checks (52 in-page incl. CF1-CF5 + V9 screenshots + trusted CDP V7 + 4000x3000 long undo + visible-GPU perf)
dotnet run --project test\PenHarness.csproj --no-build -- selftest stage-2/index.html --scales 1,1.25,1.5,2,2.25,3
dotnet run --project test\PenHarness.csproj --no-build -- v9-stage2 --scales 1,1.25,1.5,2,2.25,3
dotnet run --project test\PenHarness.csproj --no-build -- cdp-stage2 --scales 1,1.25,1.5,2,2.25,3
dotnet run --project test\PenHarness.csproj --no-build -- long-undo-stage2
dotnet run --project test\PenHarness.csproj --no-build -- perf-stage2 --visible --scale 2.25
```

## Real-pen testing status

Both Stage 1 (`P1–P14`) and Stage 2 (`RP1–RP10`, sketch-to-ink workflow, and pen eraser end) remain **`pending`** for human testing with real drawing-tablet hardware. Neither stage is claimed finished until physical-pen acceptance testing passes.

## Attribution

- Bundled pen stroke recording `shared/replay/strokes/smooth-pressure-change.json` (and its `file://` wrapper `shared/replay/strokes-data.js`) is from [Stroke Corpus](https://github.com/TheSevenPens/StrokeCorpus) by TheSevenPens, licensed under **CC BY 4.0**. See `shared/replay/strokes/ATTRIBUTION.md`.

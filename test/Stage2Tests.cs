using System.Globalization;
using System.Text.Json;

namespace PenHarness;

internal static class Stage2Tests
{
    // V9: On the real screen (device-pixel screenshot), a 300x200 picture at 100% covers exact 300x200 device pixels unchanged.
    public static async Task<int> RunV9Stage2Async(string repoRoot, string[] args)
    {
        double[] scales = [1.0, 1.25, 1.5, 2.0, 2.25, 3.0];
        for (int i = 0; i < args.Length; i++)
        {
            if (args[i] == "--scales" && i + 1 < args.Length)
                scales = args[++i].Split(',').Select(s => double.Parse(s, CultureInfo.InvariantCulture)).ToArray();
        }

        await using var srv = new LocalHttpServer(repoRoot, ServerMode.DevReload);
        bool allPass = true;

        foreach (var scale in scales)
        {
            await using var cdp = await CdpSession.LaunchAsync(scale: scale, visible: false, width: 1280, height: 800);
            await cdp.NavigateAndWaitAsync($"{srv.BaseUrl}/stage-2/index.html?doc=600x400", settleMs: 300);
            await cdp.EvalAsync("window.__stage2App.display.readyPromise");
            await Task.Delay(120);

            var info = await cdp.EvalAsync("window.__prepareV9Patch()");
            await Task.Delay(150);
            byte[] png = await cdp.CaptureScreenshotAsync();
            var img = PngDecoder.Decode(png);

            int pw = info.GetProperty("patchW").GetInt32();
            int ph = info.GetProperty("patchH").GetInt32();
            byte[] expected = Convert.FromBase64String(info.GetProperty("expectedRgbaBase64").GetString() ?? "");

            // Locate the exact top-left of the 1px magenta (255,0,255) framed 300x200 patch in the screenshot
            int foundX = -1, foundY = -1;
            for (int y = 0; y <= img.Height - ph && foundX < 0; y++)
            {
                for (int x = 0; x <= img.Width - pw; x++)
                {
                    int idx = (y * img.Width + x) * 4;
                    if (img.Rgba[idx] == 255 && img.Rgba[idx + 1] == 0 && img.Rgba[idx + 2] == 255)
                    {
                        int br = ((y + ph - 1) * img.Width + (x + pw - 1)) * 4;
                        int tr = (y * img.Width + (x + pw - 1)) * 4;
                        int bl = ((y + ph - 1) * img.Width + x) * 4;
                        if (img.Rgba[br] == 255 && img.Rgba[br + 1] == 0 && img.Rgba[br + 2] == 255 &&
                            img.Rgba[tr] == 255 && img.Rgba[tr + 1] == 0 && img.Rgba[tr + 2] == 255 &&
                            img.Rgba[bl] == 255 && img.Rgba[bl + 1] == 0 && img.Rgba[bl + 2] == 255)
                        {
                            foundX = x; foundY = y; break;
                        }
                    }
                }
            }

            if (foundX < 0)
            {
                Console.WriteLine($"[FAIL] V9 (scale={scale}): 300x200 magenta-framed patch not found in screenshot {img.Width}x{img.Height}");
                allPass = false;
                continue;
            }

            long mismatches = 0;
            for (int y = 0; y < ph; y++)
            {
                for (int x = 0; x < pw; x++)
                {
                    int sIdx = ((foundY + y) * img.Width + (foundX + x)) * 4;
                    int eIdx = (y * pw + x) * 4;
                    if (img.Rgba[sIdx] != expected[eIdx] ||
                        img.Rgba[sIdx + 1] != expected[eIdx + 1] ||
                        img.Rgba[sIdx + 2] != expected[eIdx + 2])
                    {
                        mismatches++;
                    }
                }
            }

            bool ok = mismatches == 0;
            Console.WriteLine($"[{(ok ? "PASS" : "FAIL")}] V9 (scale={scale}): screenshot {img.Width}x{img.Height}, patch at ({foundX},{foundY}), checked {pw * ph:N0} px, mismatches={mismatches}");
            if (!ok) allPass = false;
        }
        return allPass ? 0 : 1;
    }

    // Trusted CDP pen stroke through a zoomed (250%), rotated (33 deg), flipped-H view + leaving over toolbar with pointer capture
    public static async Task<int> RunCdpStage2Async(string repoRoot, string[] args)
    {
        double[] scales = [1.0, 1.25, 1.5, 2.0, 2.25, 3.0];
        for (int i = 0; i < args.Length; i++)
        {
            if (args[i] == "--scales" && i + 1 < args.Length)
                scales = args[++i].Split(',').Select(s => double.Parse(s, CultureInfo.InvariantCulture)).ToArray();
        }

        await using var srv = new LocalHttpServer(repoRoot, ServerMode.DevReload);
        bool allPass = true;

        foreach (var scale in scales)
        {
            await using var cdp = await CdpSession.LaunchAsync(scale: scale, visible: false, width: 1280, height: 800);
            await cdp.NavigateAndWaitAsync($"{srv.BaseUrl}/stage-2/index.html?doc=400x400", settleMs: 300);
            await cdp.EvalAsync("window.__stage2App.display.readyPromise");
            await Task.Delay(120);

            var pts = await cdp.EvalAsync(@"(() => {
                const app = window.__stage2App;
                app.setBrush('round');
                app.setBrushSize(12);
                app.view.zoom = 2.5;
                app.view.angleDeg = 33;
                app.view.flipH = true;
                app.view.flipV = false;
                app.view.panX = app.viewCanvas.width * 0.65;
                app.view.panY = app.viewCanvas.height * 0.15;
                app.renderViewFull();
                const vA = app.view.docToView(150, 160);
                const vB = app.view.docToView(230, 200);
                const cA = app.display.docToClient(vA.x, vA.y);
                const cB = app.display.docToClient(vB.x, vB.y);
                return { ax: cA.x, ay: cA.y, bx: cB.x, by: cB.y };
            })()");

            double ax = pts.GetProperty("ax").GetDouble();
            double ay = pts.GetProperty("ay").GetDouble();
            double bx = pts.GetProperty("bx").GetDouble();
            double by = pts.GetProperty("by").GetDouble();

            await cdp.DispatchPenAsync("mouseMoved", ax, ay, pointerType: "pen");
            await cdp.DispatchPenAsync("mousePressed", ax, ay, button: "left", buttons: 1, clickCount: 1, force: 0.7, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", bx, by, button: "left", buttons: 1, force: 0.7, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", bx, by, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(60);

            var check = await cdp.EvalAsync(@"(() => {
                const lay = window.__stage2App.getDoc().getActiveLayer();
                const midA = lay.pixels[(180 * 400 + 190) * 4 + 3];
                const farA = lay.pixels[(40 * 400 + 40) * 4 + 3];
                return { midA, farA };
            })()");
            int midA = check.GetProperty("midA").GetInt32();
            int farA = check.GetProperty("farA").GetInt32();
            bool ok = midA > 200 && farA == 0 && cdp.UncaughtExceptions.Count == 0;
            Console.WriteLine($"[{(ok ? "PASS" : "FAIL")}] CDP-Stage2-V7 (scale={scale}): midAlpha={midA}, farAlpha={farA}, chrome={cdp.ChromeVersion}");
            if (!ok) allPass = false;
        }
        return allPass ? 0 : 1;
    }

    // Long-session undo test (Part 2, 2-layers-and-undo.md):
    // 4000x3000 3 visible layers, 200 Stroke Corpus strokes (50 x 4 rounds, incl. long diagonals) + layer prop edits,
    // verify >=50 edit undo/redo bit-for-bit across all 3 layers (144 MB) under default 512 MB budget AND tight forced-drop budget!
    public static async Task<int> RunLongUndoStage2Async(string repoRoot, string[] args)
    {
        await using var srv = new LocalHttpServer(repoRoot, ServerMode.DevReload);
        await using var cdp = await CdpSession.LaunchAsync(scale: 1.0, visible: false, width: 1280, height: 800);
        await cdp.NavigateAndWaitAsync($"{srv.BaseUrl}/stage-2/index.html?doc=4000x3000", settleMs: 400);
        await cdp.EvalAsync("window.__stage2App.display.readyPromise");

        const string js = @"((budgetBytes) => {
            const t0 = performance.now();
            const Doc = window.PenKernel.document;
            const H = window.PenKernel.history;
            const R = window.PenKernel.replay;
            const PB = window.PenKernel.painterBrush;

            const doc = new Doc.PainterDocument(4000, 3000, { initialLayers: 3 });
            const hist = new H.HistoryManager(doc, { budgetBytes });
            const eng = new PB.PainterBrushEngine(doc);
            const scTake = window.PenKernel.strokeCorpusData.smoothPressureChange;
            const baseCfg = PB.createDefaultBrushConfigs().round;
            baseCfg.size = 18;
            baseCfg.taper = 0;

            // Build 50 varied strokes across the 4000x3000 canvas (including long diagonals!)
            const templates = [];
            for (let k = 0; k < 50; k++) {
                let rect;
                if (k % 10 === 0) {
                    // Long diagonal spanning ~2600x1900 px!
                    const ox = (k * 37) % 500;
                    const oy = (k * 29) % 400;
                    rect = { x: 200 + ox, y: 200 + oy, w: 2600, h: 1900 };
                } else {
                    const gx = (k % 7) * 520 + 160;
                    const gy = Math.floor((k % 35) / 7) * 520 + 180;
                    rect = { x: gx, y: gy, w: 380 + (k % 4) * 80, h: 240 + (k % 3) * 90 };
                }
                templates.push(R.fromStrokeCorpus(scTake, { fitRect: rect, preserveAspect: false }).samples);
            }

            // Total edits = 4 rounds * (50 strokes + 1 layer edit) = 204 edits.
            // Checkpoint 50 edits before the end = after edit #154!
            const TOTAL_EDITS = 204;
            const PROMISED_DEPTH = 50;
            const CHECKPOINT_AT = TOTAL_EDITS - PROMISED_DEPTH;

            function snapAll() {
                return {
                    activeId: doc.activeLayerId,
                    layers: doc.layers.map(l => ({
                        id: l.id, name: l.name, visible: l.visible, opacity: l.opacity,
                        pixels: new Uint8ClampedArray(l.pixels)
                    }))
                };
            }
            function compareAll(snap) {
                if (doc.layers.length !== snap.layers.length) return false;
                for (let i = 0; i < doc.layers.length; i++) {
                    const a = doc.layers[i], b = snap.layers[i];
                    if (a.id !== b.id || a.name !== b.name || a.visible !== b.visible || a.opacity !== b.opacity) return false;
                    const pa = a.pixels, pb = b.pixels;
                    if (pa.length !== pb.length) return false;
                    // Fast 32-bit view compare over 48 MB per layer (144 MB total across 3 layers)
                    const a32 = new Uint32Array(pa.buffer, pa.byteOffset, pa.byteLength >> 2);
                    const b32 = new Uint32Array(pb.buffer, pb.byteOffset, pb.byteLength >> 2);
                    for (let j = 0; j < a32.length; j++) if (a32[j] !== b32[j]) return false;
                }
                return true;
            }

            let editNum = 0;
            let peakBytes = 0;
            let checkpointSnap = null;

            for (let round = 0; round < 4; round++) {
                for (let k = 0; k < 50; k++) {
                    doc.activeLayerId = doc.layers[(round + k) % 3].id;
                    const samples = templates[k];
                    const color = { r: ((k * 31) % 255) / 255, g: ((round * 70 + k * 7) % 255) / 255, b: ((200 - k * 3) % 255) / 255 };
                    eng.begin(samples[0], baseCfg, { color, erase: false });
                    for (let i = 1; i < samples.length; i++) {
                        if (samples[i].phase === 'u') break;
                        eng.move(samples[i]);
                    }
                    eng.end(null, () => hist.commitActiveStroke());
                    editNum++;
                    if (hist.totalBytes > peakBytes) peakBytes = hist.totalBytes;
                    if (editNum === CHECKPOINT_AT) checkpointSnap = snapAll();
                }
                // Layer opacity or visibility edit between rounds
                const targetLay = doc.layers[round % 3];
                if (round % 2 === 0) {
                    hist.setLayerProp(targetLay.id, 'opacity', 0.75 - round * 0.05, targetLay.opacity);
                } else {
                    hist.setLayerProp(targetLay.id, 'visible', !targetLay.visible, targetLay.visible);
                }
                editNum++;
                if (hist.totalBytes > peakBytes) peakBytes = hist.totalBytes;
                if (editNum === CHECKPOINT_AT) checkpointSnap = snapAll();
            }

            const finalSnap = snapAll();
            const keptAfter = hist.undoStack.length;
            const droppedAfter = hist.droppedCount;
            const endBytes = hist.totalBytes;

            let canUndo50 = keptAfter >= PROMISED_DEPTH;
            for (let i = 0; i < PROMISED_DEPTH; i++) {
                if (!hist.undo()) canUndo50 = false;
            }
            const undoMatch = canUndo50 && compareAll(checkpointSnap);

            let canRedo50 = true;
            for (let i = 0; i < PROMISED_DEPTH; i++) {
                if (!hist.redo()) canRedo50 = false;
            }
            const redoMatch = canRedo50 && compareAll(finalSnap);

            return {
                budgetBytes,
                edits: editNum,
                peakBytes,
                endBytes,
                kept: keptAfter,
                dropped: droppedAfter,
                undoMatch,
                redoMatch,
                elapsedMs: Math.round(performance.now() - t0)
            };
        })";

        var runA = await cdp.EvalAsync($"{js}(512 * 1024 * 1024)");
        long peakA = runA.GetProperty("peakBytes").GetInt64();
        int keptA = runA.GetProperty("kept").GetInt32();
        int droppedA = runA.GetProperty("dropped").GetInt32();
        bool okA = runA.GetProperty("undoMatch").GetBoolean() && runA.GetProperty("redoMatch").GetBoolean() && keptA >= 50 && peakA <= 512L * 1024 * 1024;
        Console.WriteLine($"[{(okA ? "PASS" : "FAIL")}] LongUndo-Default (512 MB): edits={runA.GetProperty("edits").GetInt32()}, peak={peakA / (1024.0 * 1024.0):F2} MB, end={runA.GetProperty("endBytes").GetInt64() / (1024.0 * 1024.0):F2} MB, kept={keptA}, dropped={droppedA}, undo50Exact={runA.GetProperty("undoMatch").GetBoolean()}, redo50Exact={runA.GetProperty("redoMatch").GetBoolean()}, time={runA.GetProperty("elapsedMs").GetInt32()}ms");

        // Tight budget: ~55% of Run A's peak bytes -> forces substantial dropping while still keeping >= 50 edits!
        long tightBudget = Math.Max(48L * 1024 * 1024, (long)(peakA * 0.55));
        // Round to whole MB for clean reporting
        tightBudget = ((tightBudget / (1024 * 1024)) + 1) * 1024L * 1024L;
        var runB = await cdp.EvalAsync($"{js}({tightBudget})");
        long peakB = runB.GetProperty("peakBytes").GetInt64();
        long endB = runB.GetProperty("endBytes").GetInt64();
        int keptB = runB.GetProperty("kept").GetInt32();
        int droppedB = runB.GetProperty("dropped").GetInt32();
        bool okB = runB.GetProperty("undoMatch").GetBoolean() && runB.GetProperty("redoMatch").GetBoolean() && keptB >= 50 && droppedB > 0 && endB <= tightBudget;
        Console.WriteLine($"[{(okB ? "PASS" : "FAIL")}] LongUndo-Tight ({tightBudget / (1024 * 1024)} MB): edits={runB.GetProperty("edits").GetInt32()}, peak={peakB / (1024.0 * 1024.0):F2} MB, end={endB / (1024.0 * 1024.0):F2} MB, kept={keptB}, dropped={droppedB}, undo50Exact={runB.GetProperty("undoMatch").GetBoolean()}, redo50Exact={runB.GetProperty("redoMatch").GetBoolean()}, time={runB.GetProperty("elapsedMs").GetInt32()}ms");

        return (okA && okB) ? 0 : 1;
    }

    // Visible-Chrome GPU speed benchmark on 4000x3000 at 2.25x display scale:
    // Fit & 200% for all 4 brushes, plus Thumbnails OFF comparison, plus Large Imported Layer present!
    public static async Task<int> RunPerfStage2Async(string repoRoot, string[] args)
    {
        bool visible = true;
        double scale = 2.25;
        for (int i = 0; i < args.Length; i++)
        {
            if (args[i] == "--headless") visible = false;
            else if (args[i] == "--visible") visible = true;
            else if (args[i] == "--scale" && i + 1 < args.Length) scale = double.Parse(args[++i], CultureInfo.InvariantCulture);
        }

        await using var srv = new LocalHttpServer(repoRoot, ServerMode.DevReload);
        await using var cdp = await CdpSession.LaunchAsync(scale: scale, visible: visible, width: 1280, height: 800);
        await cdp.NavigateAndWaitAsync($"{srv.BaseUrl}/stage-2/index.html?doc=4000x3000", settleMs: 500);
        await cdp.EvalAsync("window.__stage2App.display.readyPromise");
        await Task.Delay(200);

        var envInfo = await cdp.EvalAsync(@"(() => {
            const app = window.__stage2App;
            const glC = document.createElement('canvas');
            const gl = glC.getContext('webgl');
            let renderer = 'unknown';
            if (gl) {
                const ext = gl.getExtension('WEBGL_debug_renderer_info');
                renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
            }
            return {
                dpr: window.devicePixelRatio,
                viewW: app.viewCanvas.width,
                viewH: app.viewCanvas.height,
                willReadFrequently: app.display.ctx.getContextAttributes().willReadFrequently,
                renderer
            };
        })()");
        Console.WriteLine($"=== Stage 2 GPU Perf (4000x3000, visible={visible}, scale={scale}, dpr={envInfo.GetProperty("dpr").GetDouble()}, view={envInfo.GetProperty("viewW").GetInt32()}x{envInfo.GetProperty("viewH").GetInt32()}, willReadFrequently={envInfo.GetProperty("willReadFrequently").GetBoolean()}, GPU='{envInfo.GetProperty("renderer").GetString()}', chrome={cdp.ChromeVersion}) ===");

        async Task RunScenario(string label, string brushId, string zoomMode, bool thumbsOn, bool withImportedLayer, int? sizeOverride = null, int tiltDeg = 35)
        {
            var res = await cdp.EvalAsync($@"(async () => {{
                const app = window.__stage2App;
                const Doc = window.PenKernel.document;
                const H = window.PenKernel.history;

                const d = new Doc.PainterDocument(4000, 3000, {{ initialLayers: 3 }});
                const h = new H.HistoryManager(d);
                if ({(withImportedLayer ? "true" : "false")}) {{
                    const ic = document.createElement('canvas');
                    ic.width = 3000; ic.height = 2200;
                    const ix = ic.getContext('2d');
                    const gr = ix.createLinearGradient(0, 0, 3000, 2200);
                    gr.addColorStop(0, '#c8d6e5'); gr.addColorStop(1, '#576574');
                    ix.fillStyle = gr; ix.fillRect(0, 0, 3000, 2200);
                    const imp = h.importImageAsLayer(ic, 'ImportedSketch');
                    imp.opacity = 0.6;
                    h.addLayerAboveActive('Ink');
                }}
                // For eraser benchmark, paint a base coat on active layer so erasing does real pixel work
                if ('{brushId}' === 'eraser') {{
                    const p = d.getActiveLayer().pixels;
                    for (let y = 400; y < 2600; y++) {{
                        let o = (y * 4000 + 400) * 4;
                        for (let x = 400; x < 3600; x++, o += 4) {{ p[o] = 60; p[o + 1] = 90; p[o + 2] = 140; p[o + 3] = 255; }}
                    }}
                }}
                app.setThumbnailsEnabled({(thumbsOn ? "true" : "false")});
                app.replaceDocument(d, h);
                app.setBrush('{brushId}');
                {(sizeOverride.HasValue ? $"app.setBrushSize({sizeOverride.Value});" : "")}
                app.setEraseMode(false);
                if ('{zoomMode}' === 'fit') {{
                    app.view.fitDocument(4000, 3000, app.viewCanvas.width, app.viewCanvas.height);
                }} else {{
                    app.view.zoom = 2.0;
                    app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = false;
                    app.view.panX = -1500; app.view.panY = -1000;
                }}
                app.renderViewFull();

                const rect = app.viewCanvas.getBoundingClientRect();
                const workMs = [];
                const penToDrawnMs = [];
                const penUpMs = [];
                const rafGaps = [];
                let lastRaf = performance.now();

                // Warmup 1 short stroke
                const wx0 = rect.left + rect.width * 0.25, wy0 = rect.top + rect.height * 0.35;
                app.viewCanvas.dispatchEvent(new PointerEvent('pointerdown', {{ bubbles: true, pointerId: 700, pointerType: 'pen', isPrimary: true, clientX: wx0, clientY: wy0, buttons: 1, pressure: 0.7 }}));
                app.viewCanvas.dispatchEvent(new PointerEvent('pointermove', {{ bubbles: true, pointerId: 700, pointerType: 'pen', isPrimary: true, clientX: wx0 + 80, clientY: wy0 + 40, buttons: 1, pressure: 0.7 }}));
                app.viewCanvas.dispatchEvent(new PointerEvent('pointerup', {{ bubbles: true, pointerId: 700, pointerType: 'pen', isPrimary: true, clientX: wx0 + 80, clientY: wy0 + 40, buttons: 0, pressure: 0 }}));
                await new Promise(r => requestAnimationFrame(r));
                await new Promise(r => requestAnimationFrame(r));
                lastRaf = performance.now();

                // 3 long fast strokes, 35 animation frames each (~1.75s total per scenario)
                for (let stroke = 0; stroke < 3; stroke++) {{
                    const pid = 710 + stroke;
                    const sx0 = rect.left + rect.width * (0.15 + stroke * 0.05);
                    const sy0 = rect.top + rect.height * (0.20 + stroke * 0.12);
                    const sx1 = rect.left + rect.width * 0.85;
                    const sy1 = rect.top + rect.height * (0.75 - stroke * 0.08);
                    let first = true;
                    for (let f = 0; f < 35; f++) {{
                        await new Promise(r => requestAnimationFrame(r));
                        const rafNow = performance.now();
                        rafGaps.push(rafNow - lastRaf);
                        lastRaf = rafNow;
                        const t = f / 34;
                        const cx = sx0 + (sx1 - sx0) * t;
                        const cy = sy0 + (sy1 - sy0) * t + Math.sin(t * Math.PI * 3) * 28;
                        const pr = 0.25 + 0.65 * Math.sin(t * Math.PI);
                        const tStart = performance.now();
                        if (first) {{
                            app.viewCanvas.dispatchEvent(new PointerEvent('pointerdown', {{ bubbles: true, pointerId: pid, pointerType: 'pen', isPrimary: true, clientX: cx, clientY: cy, buttons: 1, pressure: pr, tiltX: {tiltDeg}, tiltY: 15 }}));
                            first = false;
                        }} else {{
                            app.viewCanvas.dispatchEvent(new PointerEvent('pointermove', {{ bubbles: true, pointerId: pid, pointerType: 'pen', isPrimary: true, clientX: cx, clientY: cy, buttons: 1, pressure: pr, tiltX: {tiltDeg}, tiltY: 15 }}));
                        }}
                        app.flushDirtyDocument();
                        const tEnd = performance.now();
                        workMs.push(tEnd - tStart);
                        penToDrawnMs.push(tEnd - tStart);
                    }}
                    // Pen-up frame measured separately (commit + tile undo + optional thumbnail update!)
                    await new Promise(r => requestAnimationFrame(r));
                    const rafUp = performance.now();
                    rafGaps.push(rafUp - lastRaf);
                    lastRaf = rafUp;
                    const u0 = performance.now();
                    app.viewCanvas.dispatchEvent(new PointerEvent('pointerup', {{ bubbles: true, pointerId: pid, pointerType: 'pen', isPrimary: true, clientX: sx1, clientY: sy1, buttons: 0, pressure: 0 }}));
                    penUpMs.push(performance.now() - u0);
                }}

                function pct(arr, q) {{
                    const s = arr.slice().sort((a, b) => a - b);
                    return s[Math.min(s.length - 1, Math.floor(s.length * q))];
                }}
                const dropped = rafGaps.filter(g => g > 25).length;
                return {{
                    frames: workMs.length,
                    workP50: pct(workMs, 0.50),
                    workP95: pct(workMs, 0.95),
                    workP99: pct(workMs, 0.99),
                    penUpMax: Math.max(...penUpMs),
                    penUpAvg: penUpMs.reduce((a, b) => a + b, 0) / penUpMs.length,
                    dropped,
                    totalGaps: rafGaps.length
                }};
            }})()");

            Console.WriteLine($"  {label,-32} | work p50={res.GetProperty("workP50").GetDouble():F2}ms p95={res.GetProperty("workP95").GetDouble():F2}ms p99={res.GetProperty("workP99").GetDouble():F2}ms | penUp avg={res.GetProperty("penUpAvg").GetDouble():F2}ms max={res.GetProperty("penUpMax").GetDouble():F2}ms | dropped(>25ms)={res.GetProperty("dropped").GetInt32()}/{res.GetProperty("totalGaps").GetInt32()}");
        }

        foreach (var zoom in new[] { "fit", "200" })
        {
            foreach (var brush in new[] { "round", "airbrush", "pencil", "eraser" })
            {
                await RunScenario($"{brush} @ {zoom} (thumbs ON)", brush, zoom, thumbsOn: true, withImportedLayer: false);
            }
        }
        await RunScenario("round @ fit (thumbs OFF)", "round", "fit", thumbsOn: false, withImportedLayer: false);
        await RunScenario("pencil @ fit (thumbs OFF)", "pencil", "fit", thumbsOn: false, withImportedLayer: false);
        await RunScenario("round @ fit (+3000x2200 import)", "round", "fit", thumbsOn: true, withImportedLayer: true);
        await RunScenario("round @ 200 (+3000x2200 import)", "round", "200", thumbsOn: true, withImportedLayer: true);
        await RunScenario("round 200px @ fit (max size)", "round", "fit", thumbsOn: true, withImportedLayer: false, sizeOverride: 200, tiltDeg: 45);
        await RunScenario("pencil 200px 65deg @ fit (max)", "pencil", "fit", thumbsOn: true, withImportedLayer: false, sizeOverride: 200, tiltDeg: 65);

        return 0;
    }

    // PF8 ("Big brushes", performance.md):
    // Every brush at its largest size (200px) on 4000x3000 at Fit (2.25x scale):
    // - Fast figure-8 for 4 seconds (pencil upright AND leaning 65 deg)
    // - Long end taper (120px) + strong smoothing (0.85) at max size
    // - Airbrush held still for 3 seconds at max size
    // Pass criterion: each second's average frame work < 16.7 ms! Reports each second, p95, and pen-up frame.
    public static async Task<int> RunPf8Async(string repoRoot, string[] args)
    {
        string relPath = args.Length > 0 && !args[0].StartsWith("--") ? args[0] : "stage-2/index.html";
        bool visible = true;
        double scale = 2.25;
        string[]? customBrushes = null;
        for (int i = 0; i < args.Length; i++)
        {
            if (args[i] == "--headless") visible = false;
            else if (args[i] == "--visible") visible = true;
            else if (args[i] == "--scale" && i + 1 < args.Length) scale = double.Parse(args[++i], CultureInfo.InvariantCulture);
            else if (args[i] == "--brushes" && i + 1 < args.Length) customBrushes = args[++i].Split(',', StringSplitOptions.RemoveEmptyEntries);
        }

        await using var srv = new LocalHttpServer(repoRoot, ServerMode.DevReload);
        await using var cdp = await CdpSession.LaunchAsync(scale: scale, visible: visible, width: 1280, height: 800);
        await cdp.NavigateAndWaitAsync($"{srv.BaseUrl}/{relPath.TrimStart('/')}?doc=4000x3000", settleMs: 500);
        await cdp.EvalAsync("(window.__stage3App || window.__stage2App).display.readyPromise");
        await Task.Delay(200);

        Console.WriteLine($"=== PF8 Big Brushes ({relPath}, 4000x3000 @ Fit, visible={visible}, scale={scale}, chrome={cdp.ChromeVersion}) ===");
        bool allPass = true;

        async Task RunFigure8(string label, string brushId, int size, int tiltDeg, int taperPx, double posSmooth, bool stillMode, int durationMs)
        {
            var r = await cdp.EvalAsync($@"(async () => {{
                const app = window.__stage3App || window.__stage2App;
                const doc = app.getDoc();
                // Fresh clean layer pixels so each scenario starts identically
                for (const l of doc.layers) {{ if (l.pixels) l.pixels.fill(0); }}
                if ('{brushId}' === 'eraser' || '{brushId}' === 'smudge' || '{brushId}' === 'blender') {{
                    const al = doc.getActiveLayer();
                    if (al && al.pixels) {{
                        for (let y = 300; y < 2700; y++) {{
                            let o = (y * doc.width + 300) * 4;
                            for (let x = 300; x < 3700; x++, o += 4) {{
                                al.pixels[o] = (x & 255); al.pixels[o + 1] = (y & 255); al.pixels[o + 2] = 160; al.pixels[o + 3] = 255;
                            }}
                        }}
                    }}
                }}
                doc.markDirty({{ x: 0, y: 0, w: doc.width, h: doc.height }});
                app.flushDirtyDocument();
                app.setBrush('{brushId}');
                app.setEraseMode(false);
                const cfg = app.activeBrushConfig();
                const saveSize = cfg.size, saveTaper = cfg.taper, saveSmooth = cfg.positionSmoothing;
                cfg.size = {size};
                cfg.taper = {taperPx};
                cfg.positionSmoothing = {posSmooth.ToString(CultureInfo.InvariantCulture)};
                app.syncBrushControls();
                app.view.fitDocument(doc.width, doc.height, app.viewCanvas.width, app.viewCanvas.height);
                app.renderViewFull();

                const rect = app.viewCanvas.getBoundingClientRect();
                const cx0 = rect.left + rect.width * 0.5, cy0 = rect.top + rect.height * 0.5;
                const rxCss = rect.width * 0.34, ryCss = rect.height * 0.34;
                const secCount = Math.max(1, Math.round({durationMs} / 1000));
                const buckets = Array.from({{ length: secCount }}, () => ({{ sum: 0, n: 0 }}));
                const allWork = [];
                let drawsInFrame = 0, maxDrawsPerFrame = 0;

                // Warmup 1 short stroke
                app.viewCanvas.dispatchEvent(new PointerEvent('pointerdown', {{ bubbles: true, pointerId: 850, pointerType: 'pen', isPrimary: true, clientX: cx0, clientY: cy0, buttons: 1, pressure: 0.8, tiltX: {tiltDeg}, tiltY: 0 }}));
                app.viewCanvas.dispatchEvent(new PointerEvent('pointerup', {{ bubbles: true, pointerId: 850, pointerType: 'pen', isPrimary: true, clientX: cx0, clientY: cy0, buttons: 0, pressure: 0 }}));
                await new Promise(r => requestAnimationFrame(r));

                const startAll = performance.now();
                app.viewCanvas.dispatchEvent(new PointerEvent('pointerdown', {{ bubbles: true, pointerId: 851, pointerType: 'pen', isPrimary: true, clientX: {(stillMode ? "cx0" : "cx0 + rxCss")}, clientY: cy0, buttons: 1, pressure: 0.9, tiltX: {tiltDeg}, tiltY: 0 }}));

                let frame = 0;
                let stillClockWork = 0;
                const origAdv = app.engine && app.engine.advanceAirbrushClock ? app.engine.advanceAirbrushClock.bind(app.engine) : null;
                if ({(stillMode ? "true" : "false")} && origAdv) {{
                    app.engine.advanceAirbrushClock = function(nowMs, ov) {{
                        const t0 = performance.now();
                        const res = origAdv(nowMs, ov);
                        stillClockWork += performance.now() - t0;
                        return res;
                    }};
                }}
                while (performance.now() - startAll < {durationMs}) {{
                    await new Promise(r => requestAnimationFrame(r));
                    const elapsed = performance.now() - startAll;
                    const b = Math.min(secCount - 1, Math.floor(elapsed / 1000));
                    const f0 = performance.now();
                    if ({(stillMode ? "true" : "false")}) {{
                        app.flushDirtyDocument();
                        const dt = (performance.now() - f0) + stillClockWork;
                        stillClockWork = 0;
                        buckets[b].sum += dt; buckets[b].n++;
                        allWork.push(dt);
                        frame++;
                        continue;
                    }} else {{
                        for (let k = 0; k < 3; k++) {{
                            const ang = (frame * 2 + k * 0.67) * 0.08;
                            const x = cx0 + Math.cos(ang) * rxCss;
                            const y = cy0 + Math.sin(ang * 2) * ryCss;
                            app.viewCanvas.dispatchEvent(new PointerEvent('pointermove', {{ bubbles: true, pointerId: 851, pointerType: 'pen', isPrimary: true, clientX: x, clientY: y, buttons: 1, pressure: 0.95, tiltX: {tiltDeg}, tiltY: 0 }}));
                        }}
                    }}
                    app.flushDirtyDocument();
                    const dt = performance.now() - f0;
                    buckets[b].sum += dt; buckets[b].n++;
                    allWork.push(dt);
                    frame++;
                }}
                if (origAdv) app.engine.advanceAirbrushClock = origAdv;
                const u0 = performance.now();
                app.viewCanvas.dispatchEvent(new PointerEvent('pointerup', {{ bubbles: true, pointerId: 851, pointerType: 'pen', isPrimary: true, clientX: cx0, clientY: cy0, buttons: 0, pressure: 0 }}));
                const penUpMs = performance.now() - u0;

                cfg.size = saveSize; cfg.taper = saveTaper; cfg.positionSmoothing = saveSmooth;
                app.syncBrushControls();

                const sorted = allWork.slice().sort((a, b) => a - b);
                const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] || 0;
                const secAvgs = buckets.map(x => x.n ? x.sum / x.n : 0);
                return {{ frames: frame, secAvgs, p95, penUpMs }};
            }})()");

            var secAvgs = r.GetProperty("secAvgs").EnumerateArray().Select(e => e.GetDouble()).ToArray();
            double p95 = r.GetProperty("p95").GetDouble();
            double penUpMs = r.GetProperty("penUpMs").GetDouble();
            bool pass = secAvgs.All(s => s < 16.7);
            if (!pass) allPass = false;
            string secStr = string.Join(", ", secAvgs.Select((v, idx) => $"s{idx + 1}={v:F2}ms"));
            Console.WriteLine($"  [{(pass ? "PASS" : "FAIL")}] {label,-34} | {secStr} | p95={p95:F2}ms | penUp={penUpMs:F1}ms");
        }

        string[] brushes = customBrushes ?? ["round", "airbrush", "eraser", "pencil"];
        foreach (var b in brushes)
        {
            if (b == "pencil")
            {
                await RunFigure8("pencil 200px upright (0 deg)", "pencil", 200, 0, 0, 0, false, 4000);
                await RunFigure8("pencil 200px leaning (65 deg)", "pencil", 200, 65, 0, 0, false, 4000);
            }
            else if (b == "airbrush")
            {
                await RunFigure8("airbrush 200px figure-8", "airbrush", 200, 0, 0, 0, false, 4000);
                await RunFigure8("airbrush 200px held still (3s)", "airbrush", 200, 0, 0, 0, true, 3000);
            }
            else
            {
                await RunFigure8($"{b} 200px figure-8", b, 200, 45, 0, 0, false, 4000);
            }
        }
        await RunFigure8("round 200px taper=120 smooth=0.85", "round", 200, 0, 120, 0.85, false, 4000);

        return allPass ? 0 : 1;
    }
}

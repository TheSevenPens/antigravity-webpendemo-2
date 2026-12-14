using System.Globalization;
using System.Text.Json;

namespace PenHarness;

internal static class Stage3Tests
{
    // Trusted CDP pen stroke on a clipped Multiply layer inside an isolated group (Stage 3A) across display scales
    public static async Task<int> RunCdpStage3AAsync(string repoRoot, string[] args)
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
            await cdp.NavigateAndWaitAsync($"{srv.BaseUrl}/stage-3a/index.html?doc=300x300", settleMs: 350);
            await cdp.EvalAsync("window.__stage3App.display.readyPromise");
            await Task.Delay(120);

            var pts = await cdp.EvalAsync(@"(() => {
                const app = window.__stage3App;
                const C = window.PenKernel.compositing;
                const d = new C.CompositingDocument(300, 300, { initialLayers: 0, paperVisible: true });
                const grp = C.createGroupNode('IsoG', true);
                const base = C.createLayerNode(300, 300, 'Flats'); base.parentId = grp.id;
                for (let y = 100; y < 200; y++) for (let x = 100; x < 200; x++) {
                    const o = (y * 300 + x) * 4;
                    base.pixels[o] = 200; base.pixels[o+1] = 180; base.pixels[o+2] = 160; base.pixels[o+3] = 255;
                }
                const shadow = C.createLayerNode(300, 300, 'Shadow'); shadow.parentId = grp.id;
                shadow.blendMode = 'multiply'; shadow.clipped = true;
                grp.children.push(base, shadow);
                d.rootChildren.push(grp);
                d.activeLayerId = shadow.id;
                d.paintTarget = 'layer';
                app.replaceDocument(d, new C.CompositingHistory(d));
                app.setBrush('round'); app.setBrushSize(20);
                app.colourState.setFgRgb(100, 100, 100); app.syncColourUI();
                app.view.zoom = 2.0; app.view.angleDeg = 25; app.view.flipH = true; app.view.flipV = false;
                app.view.panX = app.viewCanvas.width * 0.6; app.view.panY = app.viewCanvas.height * 0.15;
                app.renderViewFull();
                const cA = app.display.docToClient(app.view.docToView(80, 150).x, app.view.docToView(80, 150).y);
                const cB = app.display.docToClient(app.view.docToView(160, 150).x, app.view.docToView(160, 150).y);
                return { ax: cA.x, ay: cA.y, bx: cB.x, by: cB.y };
            })()");

            double ax = pts.GetProperty("ax").GetDouble(), ay = pts.GetProperty("ay").GetDouble();
            double bx = pts.GetProperty("bx").GetDouble(), by = pts.GetProperty("by").GetDouble();

            await cdp.DispatchPenAsync("mouseMoved", ax, ay, pointerType: "pen");
            await cdp.DispatchPenAsync("mousePressed", ax, ay, button: "left", buttons: 1, clickCount: 1, force: 0.85, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", bx, by, button: "left", buttons: 1, force: 0.85, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", bx, by, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(60);

            var chk = await cdp.EvalAsync(@"(() => {
                const d = window.__stage3App.getDoc();
                const outside = d.sampleCompositePixel(85, 150, true); // outside base -> stays white 255
                const inside = d.sampleCompositePixel(140, 150, true); // inside base -> multiplied (~200*100/255 = 78)
                return { outR: outside[0], inR: inside[0] };
            })()");
            int outR = chk.GetProperty("outR").GetInt32();
            int inR = chk.GetProperty("inR").GetInt32();
            bool ok = outR == 255 && inR > 40 && inR < 110 && cdp.UncaughtExceptions.Count == 0;
            Console.WriteLine($"[{(ok ? "PASS" : "FAIL")}] CDP-Stage3A (scale={scale}): outsideR={outR} (expect 255), clippedMulR={inR} (expect ~78), chrome={cdp.ChromeVersion}");
            if (!ok) allPass = false;
        }
        return allPass ? 0 : 1;
    }

    // Stage 3A 12-layer GPU speed benchmark (4000x3000, 2 groups, mask, HSL adjustment above active, Fit & 200%, 2.25x scale)
    public static async Task<int> RunPerfStage3AAsync(string repoRoot, string[] args)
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
        await cdp.NavigateAndWaitAsync($"{srv.BaseUrl}/stage-3a/index.html?doc=4000x3000", settleMs: 500);
        await cdp.EvalAsync("window.__stage3App.display.readyPromise");
        await Task.Delay(200);

        Console.WriteLine($"=== Stage 3A 12-Layer GPU Perf (4000x3000, 2 groups, mask, HSL adj above, visible={visible}, scale={scale}, chrome={cdp.ChromeVersion}) ===");

        foreach (var (label, zoomMode, brushSize, withAdjAbove) in new[] {
            ("12-layer + adj above @ Fit (16px)", "fit", 16, true),
            ("12-layer + adj above @ 200% (16px)", "200", 16, true),
            ("12-layer top (no adj) @ Fit (16px)", "fit", 16, false),
            ("12-layer + adj above @ Fit (200px)", "fit", 200, true)
        })
        {
            var r = await cdp.EvalAsync($@"(async () => {{
                const app = window.__stage3App;
                const C = window.PenKernel.compositing;
                const M = window.PenKernel.mask;
                const d = new C.CompositingDocument(4000, 3000, {{ initialLayers: 0, paperVisible: true }});
                // 6 base layers
                for (let i = 0; i < 6; i++) {{
                    const l = C.createLayerNode(4000, 3000, 'Base' + i);
                    // Put some paint in center band
                    for (let y = 800; y < 2200; y++) {{
                        let o = (y * 4000 + 800) * 4;
                        for (let x = 800; x < 3200; x += 4, o += 16) {{ l.pixels[o] = 50 + i * 20; l.pixels[o+1] = 90; l.pixels[o+2] = 130; l.pixels[o+3] = 180; }}
                    }}
                    d.rootChildren.push(l);
                }}
                // Group 1 (isolated with mask, 3 layers)
                const g1 = C.createGroupNode('IsoGroup', true);
                g1.mask = new M.GrayMask(4000, 3000, 220);
                for (let i = 0; i < 3; i++) {{ const l = C.createLayerNode(4000, 3000, 'G1_' + i); l.parentId = g1.id; g1.children.push(l); }}
                // Group 2 (pass-through, 2 layers)
                const g2 = C.createGroupNode('PTGroup', false);
                for (let i = 0; i < 2; i++) {{ const l = C.createLayerNode(4000, 3000, 'G2_' + i); l.parentId = g2.id; g2.children.push(l); }}
                // Active painted layer (#12)
                const active = C.createLayerNode(4000, 3000, 'PaintLayer');
                d.rootChildren.push(g1, g2, active);
                if ({(withAdjAbove ? "true" : "false")}) {{
                    d.rootChildren.push(C.createAdjustmentNode('hsl', {{ hue: 20, saturation: 0.1, lightness: 0 }}, 'TopHSL'));
                }}
                d.activeLayerId = active.id; d.paintTarget = 'layer';
                app.replaceDocument(d, new C.CompositingHistory(d));
                app.setBrush('round'); app.setBrushSize({brushSize});
                if ('{zoomMode}' === 'fit') app.view.fitDocument(4000, 3000, app.viewCanvas.width, app.viewCanvas.height);
                else {{ app.view.zoom = 2.0; app.view.angleDeg = 0; app.view.flipH = false; app.view.flipV = false; app.view.panX = -1500; app.view.panY = -1000; }}
                app.renderViewFull();

                const rect = app.viewCanvas.getBoundingClientRect();
                const sx0 = rect.left + rect.width * 0.2, sy0 = rect.top + rect.height * 0.25;
                const sx1 = rect.left + rect.width * 0.8, sy1 = rect.top + rect.height * 0.75;
                // Warmup stroke (populates tile cache along stroke band)
                for (let f = 0; f < 25; f++) {{
                    const t = f / 24;
                    const x = sx0 + (sx1 - sx0) * t, y = sy0 + (sy1 - sy0) * t;
                    app.viewCanvas.dispatchEvent(new PointerEvent(f === 0 ? 'pointerdown' : 'pointermove', {{ bubbles: true, pointerId: 880, pointerType: 'pen', isPrimary: true, clientX: x, clientY: y, buttons: 1, pressure: 0.8 }}));
                }}
                app.viewCanvas.dispatchEvent(new PointerEvent('pointerup', {{ bubbles: true, pointerId: 880, pointerType: 'pen', isPrimary: true, clientX: sx1, clientY: sy1, buttons: 0, pressure: 0 }}));
                app.flushDirtyDocument();
                await new Promise(r => requestAnimationFrame(r));

                const work = [], rafGaps = [];
                let lastRaf = performance.now(), opsRun = 0, totalOps = 0;
                for (let f = 0; f < 50; f++) {{
                    await new Promise(r => requestAnimationFrame(r));
                    const now = performance.now(); rafGaps.push(now - lastRaf); lastRaf = now;
                    const t = f / 49;
                    const x = sx0 + (sx1 - sx0) * t, y = sy0 + (sy1 - sy0) * t + Math.sin(t * Math.PI * 3) * 20;
                    const f0 = performance.now();
                    app.viewCanvas.dispatchEvent(new PointerEvent(f === 0 ? 'pointerdown' : 'pointermove', {{ bubbles: true, pointerId: 881, pointerType: 'pen', isPrimary: true, clientX: x, clientY: y, buttons: 1, pressure: 0.85 }}));
                    app.flushDirtyDocument();
                    work.push(performance.now() - f0);
                    opsRun = d.lastComposeStats.opsRun;
                    totalOps = d.lastComposeStats.totalOps;
                }}
                const u0 = performance.now();
                app.viewCanvas.dispatchEvent(new PointerEvent('pointerup', {{ bubbles: true, pointerId: 881, pointerType: 'pen', isPrimary: true, clientX: sx1, clientY: sy1, buttons: 0, pressure: 0 }}));
                const penUp = performance.now() - u0;

                const s = work.slice().sort((a, b) => a - b);
                return {{
                    p50: s[Math.floor(s.length * 0.5)],
                    p95: s[Math.floor(s.length * 0.95)],
                    penUp,
                    dropped: rafGaps.filter(g => g > 25).length,
                    totalGaps: rafGaps.length,
                    opsRun,
                    totalOps
                }};
            }})()");

            Console.WriteLine($"  {label,-36} | p50={r.GetProperty("p50").GetDouble():F2}ms p95={r.GetProperty("p95").GetDouble():F2}ms | penUp={r.GetProperty("penUp").GetDouble():F1}ms | opsRun={r.GetProperty("opsRun").GetInt32()}/{r.GetProperty("totalOps").GetInt32()} | dropped={r.GetProperty("dropped").GetInt32()}/{r.GetProperty("totalGaps").GetInt32()}");
        }
        return 0;
    }
}

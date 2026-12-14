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

    // Trusted CDP pen test for Stage 3B: smudge across red->blue AND mirrored symmetry through 90° rotated + flipped view across all 6 scales
    public static async Task<int> RunCdpStage3BAsync(string repoRoot, string[] args)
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
            await cdp.NavigateAndWaitAsync($"{srv.BaseUrl}/stage-3b/index.html?doc=240x240", settleMs: 350);
            await cdp.EvalAsync("window.__stage3BApp.display.readyPromise");
            await Task.Delay(120);

            // Part A: Trusted CDP Smudge stroke from red left (x=70) across boundary (x=120) into blue right (x=160)
            var ptsA = await cdp.EvalAsync(@"(() => {
                const app = window.__stage3BApp;
                const C = window.PenKernel.compositing;
                const d = new C.CompositingDocument(240, 240, { initialLayers: 1, paperVisible: true });
                const lay = d.rootChildren[0];
                for (let y = 0; y < 240; y++) for (let x = 0; x < 240; x++) {
                    const o = (y * 240 + x) * 4;
                    if (x < 120) { lay.pixels[o] = 255; lay.pixels[o+1] = 0; lay.pixels[o+2] = 0; lay.pixels[o+3] = 255; }
                    else { lay.pixels[o] = 0; lay.pixels[o+1] = 0; lay.pixels[o+2] = 255; lay.pixels[o+3] = 255; }
                }
                app.replaceDocument(d, new C.CompositingHistory(d));
                app.setBrush('smudge'); app.setBrushSize(24);
                app.activeBrushConfig().strength = 0.8; app.activeBrushConfig().length = 0.85;
                app.setSymmetry({ mode: 'off' });
                app.view.fitDocument(240, 240, app.viewCanvas.width, app.viewCanvas.height);
                app.renderViewFull();
                const steps = [];
                for (let i = 0; i <= 10; i++) {
                    const dx = 80 + i * 8;
                    const vp = app.view.docToView(dx, 120);
                    const cp = app.display.docToClient(vp.x, vp.y);
                    steps.push({ x: cp.x, y: cp.y });
                }
                return steps;
            })()");

            var arrA = ptsA.EnumerateArray().ToArray();
            await cdp.DispatchPenAsync("mouseMoved", arrA[0].GetProperty("x").GetDouble(), arrA[0].GetProperty("y").GetDouble(), pointerType: "pen");
            await cdp.DispatchPenAsync("mousePressed", arrA[0].GetProperty("x").GetDouble(), arrA[0].GetProperty("y").GetDouble(), button: "left", buttons: 1, clickCount: 1, force: 0.9, pointerType: "pen");
            for (int i = 1; i < arrA.Length; i++)
                await cdp.DispatchPenAsync("mouseMoved", arrA[i].GetProperty("x").GetDouble(), arrA[i].GetProperty("y").GetDouble(), button: "left", buttons: 1, force: 0.9, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", arrA[^1].GetProperty("x").GetDouble(), arrA[^1].GetProperty("y").GetDouble(), button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(50);

            var resA = await cdp.EvalAsync(@"(() => {
                const px = window.__stage3BApp.getDoc().rootChildren[0].pixels;
                const o = (120 * 240 + 132) * 4;
                return { r: px[o], g: px[o+1], b: px[o+2] };
            })()");

            // Part B: Trusted CDP mirrored stroke through 90° rotated + flipped view
            var ptsB = await cdp.EvalAsync(@"(() => {
                const app = window.__stage3BApp;
                const C = window.PenKernel.compositing;
                const d = new C.CompositingDocument(240, 240, { initialLayers: 1, paperVisible: true });
                app.replaceDocument(d, new C.CompositingHistory(d));
                app.setBrush('round'); app.setBrushSize(18);
                app.colourState.setFgRgb(20, 40, 200); app.syncColourUI();
                app.setSymmetry({ mode: 'mirror-h', axisX: 120, axisY: 120 });
                app.view.zoom = 1.5; app.view.angleDeg = 90; app.view.flipH = true; app.view.flipV = false;
                app.view.panX = app.viewCanvas.width * 0.55; app.view.panY = app.viewCanvas.height * 0.25;
                app.renderViewFull();
                const c0 = app.display.docToClient(app.view.docToView(60, 80).x, app.view.docToView(60, 80).y);
                const c1 = app.display.docToClient(app.view.docToView(60, 160).x, app.view.docToView(60, 160).y);
                return { x0: c0.x, y0: c0.y, x1: c1.x, y1: c1.y };
            })()");

            await cdp.DispatchPenAsync("mouseMoved", ptsB.GetProperty("x0").GetDouble(), ptsB.GetProperty("y0").GetDouble(), pointerType: "pen");
            await cdp.DispatchPenAsync("mousePressed", ptsB.GetProperty("x0").GetDouble(), ptsB.GetProperty("y0").GetDouble(), button: "left", buttons: 1, clickCount: 1, force: 0.9, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", ptsB.GetProperty("x1").GetDouble(), ptsB.GetProperty("y1").GetDouble(), button: "left", buttons: 1, force: 0.9, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", ptsB.GetProperty("x1").GetDouble(), ptsB.GetProperty("y1").GetDouble(), button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(50);

            var resB = await cdp.EvalAsync(@"(() => {
                const px = window.__stage3BApp.getDoc().rootChildren[0].pixels;
                const aL = px[(120 * 240 + 60) * 4 + 3];
                const aR = px[(120 * 240 + 179) * 4 + 3];
                return { aL, aR };
            })()");

            int smR = resA.GetProperty("r").GetInt32(), smG = resA.GetProperty("g").GetInt32(), smB = resA.GetProperty("b").GetInt32();
            int aL = resB.GetProperty("aL").GetInt32(), aR = resB.GetProperty("aR").GetInt32();
            bool ok = smR > 60 && smG == 0 && smB > 20 && aL > 200 && aR > 200 && Math.Abs(aL - aR) <= 5 && cdp.UncaughtExceptions.Count == 0;
            Console.WriteLine($"[{(ok ? "PASS" : "FAIL")}] CDP-Stage3B (scale={scale}): smudge@132=(R{smR},G{smG},B{smB}), symRot90FlipH=(aL={aL},aR={aR}), chrome={cdp.ChromeVersion}");
            if (!ok) allPass = false;
        }
        return allPass ? 0 : 1;
    }

    // Stage 3B GPU speed checks: 200px charcoal tip + canvas texture AND 12-copy radial symmetry on 4000x3000 @ 2.25x
    public static async Task<int> RunPerfStage3BAsync(string repoRoot, string[] args)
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
        await cdp.NavigateAndWaitAsync($"{srv.BaseUrl}/stage-3b/index.html?doc=4000x3000", settleMs: 500);
        await cdp.EvalAsync("window.__stage3BApp.display.readyPromise");
        await Task.Delay(200);

        Console.WriteLine($"=== Stage 3B Extra GPU Speed (4000x3000 @ Fit, visible={visible}, scale={scale}, chrome={cdp.ChromeVersion}) ===");
        bool allPass = true;

        foreach (var (label, tip, tex, symMode, radialN, size) in new[] {
            ("charcoal tip + canvas tex 200px", "charcoal", "canvas", "off", 6, 200),
            ("12-copy radial symmetry (24px)", "round", "none", "radial", 12, 24),
            ("12-copy radial symmetry (64px)", "round", "none", "radial", 12, 64)
        })
        {
            var r = await cdp.EvalAsync($@"(async () => {{
                const app = window.__stage3BApp;
                const doc = app.getDoc();
                for (const l of doc.layers) {{ if (l.pixels) l.pixels.fill(0); }}
                doc.markDirty({{ x: 0, y: 0, w: doc.width, h: doc.height }});
                app.flushDirtyDocument();
                app.setBrush('round');
                const cfg = app.activeBrushConfig();
                cfg.size = {size}; cfg.tip = '{tip}'; cfg.texture = '{tex}'; cfg.textureStrength = '{tex}' === 'none' ? 0 : 0.6;
                cfg.spacing = '{tip}' === 'charcoal' ? 0.25 : 0.2;
                app.setSymmetry({{ mode: '{symMode}', axisX: 2000, axisY: 1500, radialCount: {radialN} }});
                app.view.fitDocument(doc.width, doc.height, app.viewCanvas.width, app.viewCanvas.height);
                app.renderViewFull();

                const rect = app.viewCanvas.getBoundingClientRect();
                const cx0 = rect.left + rect.width * 0.5, cy0 = rect.top + rect.height * 0.5;
                const rx = rect.width * 0.28, ry = rect.height * 0.28;

                const startAll = performance.now();
                app.viewCanvas.dispatchEvent(new PointerEvent('pointerdown', {{ bubbles: true, pointerId: 860, pointerType: 'pen', isPrimary: true, clientX: cx0 + rx, clientY: cy0, buttons: 1, pressure: 0.9 }}));
                const buckets = [{{sum:0,n:0}},{{sum:0,n:0}},{{sum:0,n:0}},{{sum:0,n:0}}];
                const work = [];
                let frame = 0;
                while (performance.now() - startAll < 4000) {{
                    await new Promise(r => requestAnimationFrame(r));
                    const b = Math.min(3, Math.floor((performance.now() - startAll) / 1000));
                    const f0 = performance.now();
                    for (let k = 0; k < 3; k++) {{
                        const ang = (frame * 2 + k * 0.67) * 0.08;
                        const x = cx0 + Math.cos(ang) * rx;
                        const y = cy0 + Math.sin(ang * 2) * ry;
                        app.viewCanvas.dispatchEvent(new PointerEvent('pointermove', {{ bubbles: true, pointerId: 860, pointerType: 'pen', isPrimary: true, clientX: x, clientY: y, buttons: 1, pressure: 0.9 }}));
                    }}
                    app.flushDirtyDocument();
                    const dt = performance.now() - f0;
                    buckets[b].sum += dt; buckets[b].n++;
                    work.push(dt);
                    frame++;
                }}
                const u0 = performance.now();
                app.viewCanvas.dispatchEvent(new PointerEvent('pointerup', {{ bubbles: true, pointerId: 860, pointerType: 'pen', isPrimary: true, clientX: cx0, clientY: cy0, buttons: 0, pressure: 0 }}));
                const penUpMs = performance.now() - u0;
                const s = work.slice().sort((a, b) => a - b);
                return {{ secAvgs: buckets.map(x => x.n ? x.sum / x.n : 0), p95: s[Math.floor(s.length * 0.95)] || 0, penUpMs }};
            }})()");

            var secAvgs = r.GetProperty("secAvgs").EnumerateArray().Select(e => e.GetDouble()).ToArray();
            double p95 = r.GetProperty("p95").GetDouble();
            double penUpMs = r.GetProperty("penUpMs").GetDouble();
            bool pass = secAvgs.All(s => s < 16.7);
            if (!pass) allPass = false;
            string secStr = string.Join(", ", secAvgs.Select((v, idx) => $"s{idx + 1}={v:F2}ms"));
            Console.WriteLine($"  [{(pass ? "PASS" : "FAIL")}] {label,-34} | {secStr} | p95={p95:F2}ms | penUp={penUpMs:F1}ms");
        }
        return allPass ? 0 : 1;
    }

    // Trusted CDP pen test for Stage 3C: lasso through 90° rotated + flipped view, paint inside, and Fill Bucket under lineart across 6 scales
    public static async Task<int> RunCdpStage3CAsync(string repoRoot, string[] args)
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
            await cdp.NavigateAndWaitAsync($"{srv.BaseUrl}/stage-3c/index.html?doc=240x240", settleMs: 350);
            await cdp.EvalAsync("window.__stage3CApp.display.readyPromise");
            await Task.Delay(120);

            // Set rotated 90° + flipped view, select Lasso tool, draw square lasso around doc (80..160, 80..160) using trusted CDP pen!
            var lassoPts = await cdp.EvalAsync(@"(() => {
                const app = window.__stage3CApp;
                const C = window.PenKernel.compositing;
                const d = new C.CompositingDocument(240, 240, { initialLayers: 2, paperVisible: true });
                app.replaceDocument(d, new C.CompositingHistory(d));
                app.setTool('lasso');
                app.view.fitDocument(240, 240, app.viewCanvas.width, app.viewCanvas.height);
                app.view.setAngleAbout(90, app.viewCanvas.width * 0.5, app.viewCanvas.height * 0.5);
                app.view.toggleFlipHAbout(app.viewCanvas.width * 0.5, app.viewCanvas.height * 0.5);
                app.renderViewFull();
                const docCorners = [[80,80],[160,80],[160,160],[80,160],[80,80]];
                const out = [];
                for (let i = 0; i < docCorners.length - 1; i++) {
                    const [x0,y0] = docCorners[i], [x1,y1] = docCorners[i+1];
                    for (let k = 0; k < 5; k++) {
                        const t = k / 5;
                        const vp = app.view.docToView(x0 + (x1-x0)*t, y0 + (y1-y0)*t);
                        const cp = app.display.docToClient(vp.x, vp.y);
                        out.push({ x: cp.x, y: cp.y });
                    }
                }
                const cIn = app.display.docToClient(app.view.docToView(120, 120).x, app.view.docToView(120, 120).y);
                const cOut = app.display.docToClient(app.view.docToView(40, 120).x, app.view.docToView(40, 120).y);
                return { pts: out, cIn, cOut };
            })()");

            var pts = lassoPts.GetProperty("pts").EnumerateArray().ToArray();
            await cdp.DispatchPenAsync("mouseMoved", pts[0].GetProperty("x").GetDouble(), pts[0].GetProperty("y").GetDouble(), pointerType: "pen");
            await cdp.DispatchPenAsync("mousePressed", pts[0].GetProperty("x").GetDouble(), pts[0].GetProperty("y").GetDouble(), button: "left", buttons: 1, clickCount: 1, force: 0.7, pointerType: "pen");
            for (int i = 1; i < pts.Length; i++)
                await cdp.DispatchPenAsync("mouseMoved", pts[i].GetProperty("x").GetDouble(), pts[i].GetProperty("y").GetDouble(), button: "left", buttons: 1, force: 0.7, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", pts[^1].GetProperty("x").GetDouble(), pts[^1].GetProperty("y").GetDouble(), button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(50);

            // Switch to Brush and paint a stroke from outside (40,120) through inside (120,120) using trusted CDP pen!
            await cdp.EvalAsync("window.__stage3CApp.setTool('brush'); window.__stage3CApp.setBrush('round'); window.__stage3CApp.setBrushSize(24); window.__stage3CApp.colourState.setFgRgb(220, 30, 30);");
            var cOut = lassoPts.GetProperty("cOut");
            var cIn = lassoPts.GetProperty("cIn");
            await cdp.DispatchPenAsync("mouseMoved", cOut.GetProperty("x").GetDouble(), cOut.GetProperty("y").GetDouble(), pointerType: "pen");
            await cdp.DispatchPenAsync("mousePressed", cOut.GetProperty("x").GetDouble(), cOut.GetProperty("y").GetDouble(), button: "left", buttons: 1, clickCount: 1, force: 0.9, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", cIn.GetProperty("x").GetDouble(), cIn.GetProperty("y").GetDouble(), button: "left", buttons: 1, force: 0.9, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", cIn.GetProperty("x").GetDouble(), cIn.GetProperty("y").GetDouble(), button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(50);

            var chk = await cdp.EvalAsync(@"(() => {
                const app = window.__stage3CApp;
                const s = app.getSelection();
                const d = app.getDoc();
                const lay = d.getActiveLayer();
                return {
                    selIn: s.mask.data[120 * 240 + 120],
                    selOut: s.mask.data[120 * 240 + 40],
                    inkIn: lay.pixels[(120 * 240 + 120) * 4 + 3],
                    inkOut: lay.pixels[(120 * 240 + 40) * 4 + 3]
                };
            })()");
            int selIn = chk.GetProperty("selIn").GetInt32(), selOut = chk.GetProperty("selOut").GetInt32();
            int inkIn = chk.GetProperty("inkIn").GetInt32(), inkOut = chk.GetProperty("inkOut").GetInt32();
            bool ok = selIn == 255 && selOut == 0 && inkIn > 200 && inkOut == 0 && cdp.UncaughtExceptions.Count == 0;
            Console.WriteLine($"[{(ok ? "PASS" : "FAIL")}] CDP-Stage3C (scale={scale}): rot90+flipH lasso sel(in={selIn},out={selOut}), paint(in={inkIn},out={inkOut}), chrome={cdp.ChromeVersion}");
            if (!ok) allPass = false;
        }
        return allPass ? 0 : 1;
    }

    // Stage 3C GPU Speed: 4000x3000 Fill & Magic Wand, large floating transform drag @ Fit, marching ants while painting
    public static async Task<int> RunPerfStage3CAsync(string repoRoot, string[] args)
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
        await cdp.NavigateAndWaitAsync($"{srv.BaseUrl}/stage-3c/index.html?doc=4000x3000", settleMs: 500);
        await cdp.EvalAsync("window.__stage3CApp.display.readyPromise");
        await Task.Delay(200);

        Console.WriteLine($"=== Stage 3C GPU Speed (4000x3000 @ Fit, visible={visible}, scale={scale}, chrome={cdp.ChromeVersion}) ===");

        var r = await cdp.EvalAsync(@"(async () => {
            const app = window.__stage3CApp;
            const doc = app.getDoc();
            const sel = app.getSelection();
            const Fl = window.PenKernel.fill;
            const hist = app.getHistory();

            // 1. Magic Wand on full 4000x3000 document
            const mw0 = performance.now();
            const mwCount = sel.selectMagicWand(doc, 2000, 1500, { tolerance: 16, contiguous: true, sampleAll: false });
            const mwMs = performance.now() - mw0;

            // 2. Fill Bucket on full 4000x3000 document (current layer & sampleAll)
            sel.selectNone();
            const fl0 = performance.now();
            const flRes = Fl.bucketFill(doc, hist, 2000, 1500, { color: { r: 0.2, g: 0.5, b: 0.85 }, tolerance: 16, sampleAll: false, closeGapsPx: 4, expandPx: 1 });
            const flCurMs = performance.now() - fl0;

            // 3. Large floating selection (800x600) transform preview drag @ Fit
            const lay = doc.getActiveLayer();
            lay.pixels.fill(0);
            for (let y = 1100; y < 1700; y++) {
                let o = (y * 4000 + 1600) * 4;
                for (let x = 1600; x < 2400; x++, o += 4) { lay.pixels[o] = 200; lay.pixels[o+1] = 80; lay.pixels[o+2] = 60; lay.pixels[o+3] = 255; }
            }
            doc.markDirty({ x: 0, y: 0, w: 4000, h: 3000 });
            app.flushDirtyDocument();
            app.startTransform();
            const trWork = [];
            for (let f = 0; f < 30; f++) {
                await new Promise(r => requestAnimationFrame(r));
                const t0 = performance.now();
                app.transform.setTransform({ tx: f * 8, ty: f * 4, angleDeg: f * 1.2, resampling: 'bilinear' });
                app.flushDirtyDocument();
                app.drawPersistentOverlay();
                trWork.push(performance.now() - t0);
            }
            app.cancelTransform();
            trWork.sort((a,b) => a - b);

            // 4. Painting 200px round brush INSIDE a selection with marching ants active
            sel.selectRect(600, 400, 2800, 2200, { antiAlias: true });
            app.setTool('brush'); app.setBrush('round'); app.setBrushSize(200);
            const rect = app.viewCanvas.getBoundingClientRect();
            const cx0 = rect.left + rect.width * 0.5, cy0 = rect.top + rect.height * 0.5;
            const rx = rect.width * 0.25, ry = rect.height * 0.25;
            app.viewCanvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 890, pointerType: 'pen', isPrimary: true, clientX: cx0 + rx, clientY: cy0, buttons: 1, pressure: 0.9 }));
            const antWork = [];
            for (let f = 0; f < 45; f++) {
                await new Promise(r => requestAnimationFrame(r));
                const t0 = performance.now();
                for (let k = 0; k < 3; k++) {
                    const ang = (f * 2 + k * 0.67) * 0.08;
                    app.viewCanvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 890, pointerType: 'pen', isPrimary: true, clientX: cx0 + Math.cos(ang)*rx, clientY: cy0 + Math.sin(ang*2)*ry, buttons: 1, pressure: 0.9 }));
                }
                app.flushDirtyDocument();
                antWork.push(performance.now() - t0);
            }
            app.viewCanvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 890, pointerType: 'pen', isPrimary: true, clientX: cx0, clientY: cy0, buttons: 0, pressure: 0 }));
            antWork.sort((a,b) => a - b);

            return {
                mwMs, mwCount,
                flCurMs, flPixels: flRes.filledPixels,
                trP50: trWork[Math.floor(trWork.length * 0.5)],
                trP95: trWork[Math.floor(trWork.length * 0.95)],
                antP50: antWork[Math.floor(antWork.length * 0.5)],
                antP95: antWork[Math.floor(antWork.length * 0.95)]
            };
        })()");

        double mwMs = r.GetProperty("mwMs").GetDouble();
        double flCurMs = r.GetProperty("flCurMs").GetDouble();
        double trP50 = r.GetProperty("trP50").GetDouble(), trP95 = r.GetProperty("trP95").GetDouble();
        double antP50 = r.GetProperty("antP50").GetDouble(), antP95 = r.GetProperty("antP95").GetDouble();
        bool ok = mwMs < 1000 && flCurMs < 1000 && antP50 < 16.7;
        Console.WriteLine($"  Magic Wand 4000x3000           : {mwMs:F1}ms ({r.GetProperty("mwCount").GetInt32():N0} px)");
        Console.WriteLine($"  Fill Bucket 4000x3000          : {flCurMs:F1}ms ({r.GetProperty("flPixels").GetInt32():N0} px)");
        Console.WriteLine($"  Transform 800x600 live drag    : p50={trP50:F2}ms, p95={trP95:F2}ms");
        Console.WriteLine($"  Paint 200px w/ marching ants   : p50={antP50:F2}ms, p95={antP95:F2}ms");
        Console.WriteLine($"[{(ok ? "PASS" : "FAIL")}] Stage 3C GPU Speed");
        return ok ? 0 : 1;
    }
}

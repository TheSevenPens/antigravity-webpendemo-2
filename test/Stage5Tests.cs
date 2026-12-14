using System.Globalization;
using System.Text.Json;

namespace PenHarness;

internal static class Stage5Tests
{
    // Trusted CDP pen test for Stage 5A:
    // 1. Add a vector layer via 'V+' button (trusted pen tap), turn on Path Display.
    // 2. Rotate view 33 deg, flip horizontally, zoom 1.8x.
    // 3. Draw two crossing vector strokes (horizontal + vertical) via trusted CDP pen input through the rotated/flipped/zoomed view.
    // 4. Switch to Eraser (Up to intersection mode) and swipe trusted pen across the overshoot -> trims cleanly back to crossing!
    // 5. Undo restores the overshoot; verify across all 6 display scales!
    public static async Task<int> RunCdpStage5AAsync(string repoRoot, string[] args)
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
            await cdp.NavigateAndWaitAsync($"{srv.BaseUrl}/stage-5a/index.html?doc=400x300", settleMs: 350);
            await cdp.EvalAsync("window.__stage5AApp.display.readyPromise");
            await Task.Delay(100);

            // 1. Tap 'V+' button with trusted pen to add a vector layer!
            var vBtn = await cdp.EvalAsync(@"(() => {
                const el = document.getElementById('layer-add-vec-btn');
                el.scrollIntoView({ block: 'center' });
                const r = el.getBoundingClientRect();
                return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
            })()");
            await cdp.DispatchPenAsync("mousePressed", vBtn.GetProperty("x").GetDouble(), vBtn.GetProperty("y").GetDouble(), button: "left", buttons: 1, clickCount: 1, force: 0.6, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", vBtn.GetProperty("x").GetDouble(), vBtn.GetProperty("y").GetDouble(), button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(80);

            // 2. Rotate 33 deg, flip H, zoom 1.8x, enable Path Display, and compute client coords for crossing strokes!
            var geom = await cdp.EvalAsync(@"(() => {
                const app = window.__stage5AApp;
                const d = app.getDoc();
                const lay = d.getActiveLayer();
                app.setVectorPaths({ show: true, color: '#ff5a1f', scope: 'current' });
                app.setTool('brush');
                app.setBrush('round');
                app.setBrushSize(12);
                app.setBrushColor({ r: 0.08, g: 0.08, b: 0.12 });
                const v = app.getView();
                const cx = app.viewCanvas.width * 0.5, cy = app.viewCanvas.height * 0.5;
                v.fitDocument(d.width, d.height, app.viewCanvas.width, app.viewCanvas.height);
                v.setZoomAbout(1.8 * (window.devicePixelRatio || 1), cx, cy);
                v.setAngleAbout(33, cx, cy);
                v.toggleFlipHAbout(cx, cy);
                app.renderViewFull();
                function mapDoc(x, y) {
                    const vp = v.docToView(x, y);
                    return app.display.docToClient(vp.x, vp.y);
                }
                return {
                    isVec: Boolean(lay && lay.isVector),
                    h0: mapDoc(80, 150), h1: mapDoc(320, 150),
                    v0: mapDoc(200, 60), v1: mapDoc(200, 240),
                    e0: mapDoc(110, 130), e1: mapDoc(110, 170)
                };
            })()");
            bool isVec = geom.GetProperty("isVec").GetBoolean();

            async Task DrawPenLine(JsonElement p0, JsonElement p1, int steps)
            {
                double x0 = p0.GetProperty("x").GetDouble(), y0 = p0.GetProperty("y").GetDouble();
                double x1 = p1.GetProperty("x").GetDouble(), y1 = p1.GetProperty("y").GetDouble();
                await cdp.DispatchPenAsync("mousePressed", x0, y0, button: "left", buttons: 1, clickCount: 1, force: 0.75, pointerType: "pen");
                for (int s = 1; s <= steps; s++)
                {
                    double t = s / (double)steps;
                    await cdp.DispatchPenAsync("mouseMoved", x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, button: "left", buttons: 1, force: 0.75, pointerType: "pen");
                }
                await cdp.DispatchPenAsync("mouseReleased", x1, y1, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
                await Task.Delay(70);
            }

            // 3. Draw horizontal & vertical crossing strokes with trusted pen through rotated/flipped/zoomed view!
            await DrawPenLine(geom.GetProperty("h0"), geom.GetProperty("h1"), 12);
            await DrawPenLine(geom.GetProperty("v0"), geom.GetProperty("v1"), 12);

            var afterInk = await cdp.EvalAsync(@"(() => {
                const app = window.__stage5AApp;
                const lay = app.getDoc().getActiveLayer();
                const leftPx = lay.pixels[(150 * lay.width + 110) * 4 + 3];
                const rightPx = lay.pixels[(150 * lay.width + 260) * 4 + 3];
                app.setBrush('eraser');
                app.setBrushSize(20);
                app.setVectorEraser({ mode: 'intersection', scope: 'current' });
                return { strokeCount: lay.strokes.length, leftPx, rightPx };
            })()");
            int inkStrokes = afterInk.GetProperty("strokeCount").GetInt32();
            int leftBefore = afterInk.GetProperty("leftPx").GetInt32();
            int rightBefore = afterInk.GetProperty("rightPx").GetInt32();

            // 4. Swipe trusted pen eraser across left overshoot (110, 130 -> 110, 170) through rotated/flipped/zoomed view!
            await DrawPenLine(geom.GetProperty("e0"), geom.GetProperty("e1"), 8);

            var afterErase = await cdp.EvalAsync(@"(() => {
                const app = window.__stage5AApp;
                const lay = app.getDoc().getActiveLayer();
                const leftPx = lay.pixels[(150 * lay.width + 110) * 4 + 3];
                const rightPx = lay.pixels[(150 * lay.width + 260) * 4 + 3];
                const hStart = lay.strokes[0] ? lay.strokes[0].anchors[0].x : -1;
                app.doUndo();
                const leftAfterUndo = lay.pixels[(150 * lay.width + 110) * 4 + 3];
                return { strokeCount: lay.strokes.length, leftPx, rightPx, hStart, leftAfterUndo };
            })()");
            int leftAfter = afterErase.GetProperty("leftPx").GetInt32();
            int rightAfter = afterErase.GetProperty("rightPx").GetInt32();
            double hStart = afterErase.GetProperty("hStart").GetDouble();
            int leftUndo = afterErase.GetProperty("leftAfterUndo").GetInt32();

            bool ok = isVec && inkStrokes == 2 && leftBefore > 120 && rightBefore > 120
                      && leftAfter == 0 && rightAfter > 120 && Math.Abs(hStart - 200) < 3.0
                      && leftUndo > 120
                      && cdp.UncaughtExceptions.Count == 0 && cdp.ConsoleErrors.Count == 0;
            if (!ok) allPass = false;
            Console.WriteLine($"[{(ok ? "PASS" : "FAIL")}] CDP Stage 5A (scale={scale}): isVec={isVec}, ink={inkStrokes}, left({leftBefore}->{leftAfter}->undo:{leftUndo}), right({rightBefore}->{rightAfter}), trimX={hStart:F1}, errs={cdp.UncaughtExceptions.Count + cdp.ConsoleErrors.Count}");
        }
        return allPass ? 0 : 1;
    }

    // Trusted CDP pen test for Stage 5B across all 6 display scales:
    // 1. Add vector layer, switch to Shape tool (Rectangle), drag a rectangle with trusted pen.
    // 2. Switch to Object tool, tap rectangle's top centre line with trusted pen -> selected!
    // 3. Switch to Control Point tool, drag top-right corner anchor (+40, -25) with trusted pen at scale (including 3x!).
    // 4. Switch to Fill Bucket on pixel layer below with Fill up to vector path -> tap inside rectangle -> fills inside without leaking!
    public static async Task<int> RunCdpStage5BAsync(string repoRoot, string[] args)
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
            await cdp.NavigateAndWaitAsync($"{srv.BaseUrl}/stage-5b/index.html?doc=400x300", settleMs: 350);
            await cdp.EvalAsync("window.__stage5BApp.display.readyPromise");
            await Task.Delay(100);

            var setup = await cdp.EvalAsync(@"(() => {
                const app = window.__stage5BApp;
                const d = app.getDoc();
                const vl = app.addVectorLayer('Vec5B');
                app.getHistory().setNodeProp(vl.id, 'reference', true);
                app.setTool('shape');
                app.setShapeKind('rect');
                app.setBrushSize(10);
                app.setBrushColor({ r: 0.08, g: 0.08, b: 0.12 });
                const v = app.getView();
                v.fitDocument(d.width, d.height, app.viewCanvas.width, app.viewCanvas.height);
                app.renderViewFull();
                function mapDoc(x, y) {
                    const vp = v.docToView(x, y);
                    return app.display.docToClient(vp.x, vp.y);
                }
                return {
                    r0: mapDoc(100, 90), r1: mapDoc(260, 210),
                    topEdge: mapDoc(180, 90),
                    trAnchor: mapDoc(260, 90), trMoved: mapDoc(300, 65),
                    fillInside: mapDoc(180, 150)
                };
            })()");

            async Task PenDrag(JsonElement a, JsonElement b, int steps)
            {
                double x0 = a.GetProperty("x").GetDouble(), y0 = a.GetProperty("y").GetDouble();
                double x1 = b.GetProperty("x").GetDouble(), y1 = b.GetProperty("y").GetDouble();
                await cdp.DispatchPenAsync("mousePressed", x0, y0, button: "left", buttons: 1, clickCount: 1, force: 0.7, pointerType: "pen");
                for (int s = 1; s <= steps; s++)
                {
                    double t = s / (double)steps;
                    await cdp.DispatchPenAsync("mouseMoved", x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, button: "left", buttons: 1, force: 0.7, pointerType: "pen");
                }
                await cdp.DispatchPenAsync("mouseReleased", x1, y1, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
                await Task.Delay(70);
            }

            async Task PenTap(JsonElement p)
            {
                double x = p.GetProperty("x").GetDouble(), y = p.GetProperty("y").GetDouble();
                await cdp.DispatchPenAsync("mousePressed", x, y, button: "left", buttons: 1, clickCount: 1, force: 0.7, pointerType: "pen");
                await cdp.DispatchPenAsync("mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
                await Task.Delay(70);
            }

            // 1. Draw Rectangle with trusted pen!
            await PenDrag(setup.GetProperty("r0"), setup.GetProperty("r1"), 10);

            // 2. Switch to Object tool and pick the rectangle by tapping its top edge!
            await cdp.EvalAsync("window.__stage5BApp.setTool('object')");
            await PenTap(setup.GetProperty("topEdge"));
            var pickedCount = (await cdp.EvalAsync("window.__stage5BApp.getObjectSelectedIds().length")).GetInt32();

            // 3. Switch to Control Point tool and drag the top-right corner anchor (+40, -25)!
            await cdp.EvalAsync("(() => { window.__stage5BApp.setTool('points'); window.__stage5BApp.setControlPointMode('move'); })()");
            await PenDrag(setup.GetProperty("trAnchor"), setup.GetProperty("trMoved"), 10);

            // 4. Switch to pixel layer below, select Fill Bucket (Fill up to vector path ON), and tap inside!
            await cdp.EvalAsync(@"(() => {
                const app = window.__stage5BApp;
                const d = app.getDoc();
                d.activeLayerId = d.rootChildren[0].id;
                app.setTool('fill');
                app.setBrushColor({ r: 0.2, g: 0.75, b: 0.35 });
                document.getElementById('fill-sample-sel').value = 'reference';
                document.getElementById('fill-vecpath-cb').checked = true;
            })()");
            await PenTap(setup.GetProperty("fillInside"));

            var verify = await cdp.EvalAsync(@"(() => {
                const app = window.__stage5BApp;
                const d = app.getDoc();
                const flat = d.rootChildren[0];
                const vec = d.rootChildren.find(n => n.isVector);
                const rect = vec && vec.strokes[0];
                const tr = rect ? rect.anchors[1] : null;
                const inG = flat.pixels[(150 * d.width + 180) * 4 + 1];
                const outA = flat.pixels[(10 * d.width + 10) * 4 + 3];
                return {
                    strokeCount: vec ? vec.strokes.length : 0,
                    closed: Boolean(rect && rect.closed),
                    trX: tr ? tr.x : -1, trY: tr ? tr.y : -1,
                    inG, outA
                };
            })()");

            int sc = verify.GetProperty("strokeCount").GetInt32();
            bool closed = verify.GetProperty("closed").GetBoolean();
            double trX = verify.GetProperty("trX").GetDouble(), trY = verify.GetProperty("trY").GetDouble();
            int inG = verify.GetProperty("inG").GetInt32(), outA = verify.GetProperty("outA").GetInt32();

            // 5. Verify layer right-click context menu opens with zero errors and Merge Down + Undo work
            var ctxVerify = await cdp.EvalAsync(@"(() => {
                const app = window.__stage5BApp;
                const d = app.getDoc();
                const beforeCount = d.rootChildren.length;
                const topRow = document.querySelector('#layers-list .layer-row[data-layer-id]');
                const r = topRow.getBoundingClientRect();
                topRow.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 10, button: 2 }));
                const menu = document.getElementById('layer-ctx-menu');
                const menuOpen = menu.classList.contains('open');
                const items = Array.from(menu.querySelectorAll('button[role=menuitem]'));
                const mergeBtn = items.find(b => b.textContent.includes('Merge Down'));
                const mergeEnabled = Boolean(mergeBtn && !mergeBtn.disabled);
                if (mergeBtn) mergeBtn.click();
                const afterMergeCount = d.rootChildren.length;
                app.doUndo();
                const afterUndoCount = d.rootChildren.length;
                return { menuOpen, itemCount: items.length, mergeEnabled, beforeCount, afterMergeCount, afterUndoCount };
            })()");
            int beforeCount = ctxVerify.GetProperty("beforeCount").GetInt32();
            bool ctxOk = ctxVerify.GetProperty("menuOpen").GetBoolean()
                         && ctxVerify.GetProperty("itemCount").GetInt32() >= 8
                         && ctxVerify.GetProperty("mergeEnabled").GetBoolean()
                         && beforeCount >= 2
                         && ctxVerify.GetProperty("afterMergeCount").GetInt32() == beforeCount - 1
                         && ctxVerify.GetProperty("afterUndoCount").GetInt32() == beforeCount;

            bool ok = sc == 1 && closed && pickedCount == 1
                      && Math.Abs(trX - 300) < 4.0 && Math.Abs(trY - 65) < 4.0
                      && inG > 160 && outA == 0 && ctxOk
                      && cdp.UncaughtExceptions.Count == 0 && cdp.ConsoleErrors.Count == 0;
            if (!ok) allPass = false;
            Console.WriteLine($"[{(ok ? "PASS" : "FAIL")}] CDP Stage 5B (scale={scale}): rect={sc}(closed={closed}), picked={pickedCount}, tr=({trX:F1},{trY:F1}), fill(inG={inG},outA={outA}), ctxOk={ctxOk}, errs={cdp.UncaughtExceptions.Count + cdp.ConsoleErrors.Count}");
        }
        return allPass ? 0 : 1;
    }
}

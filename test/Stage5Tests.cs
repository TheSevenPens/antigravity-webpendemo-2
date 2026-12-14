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
}

using System.Diagnostics;
using System.Globalization;
using System.Text.Json;

namespace PenHarness;

internal static class Stage1Tests
{
    public static async Task<int> RunCdpStage1Async(string repoRoot, string[] args)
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
            await cdp.NavigateAndWaitAsync($"{srv.BaseUrl}/stage-1/index.html", settleMs: 300);
            await cdp.EvalAsync("window.__stage1App.display.readyPromise");
            await Task.Delay(100);

            var rect = await cdp.EvalAsync(@"(() => {
                const r = document.getElementById('draw-canvas').getBoundingClientRect();
                return { left: r.left, top: r.top, width: r.width, height: r.height };
            })()");
            double left = rect.GetProperty("left").GetDouble();
            double top = rect.GetProperty("top").GetDouble();
            double w = rect.GetProperty("width").GetDouble();
            double h = rect.GetProperty("height").GetDouble();

            var scaleChecks = new List<(string Id, string Name, bool Pass, string Detail)>();

            async Task<double> AlphaAtCssAsync(double cx, double cy)
            {
                var v = await cdp.EvalAsync($@"(() => {{
                    const app = window.__stage1App;
                    const d = app.display.clientToDoc({cx.ToString(CultureInfo.InvariantCulture)}, {cy.ToString(CultureInfo.InvariantCulture)});
                    const layers = app.getLayers();
                    return layers.paint.getPixel(Math.floor(d.x), Math.floor(d.y))[3];
                }})()");
                return v.GetDouble();
            }

            async Task<int> CountInkInColumnCssAsync(double cx, double y0Css, double y1Css)
            {
                var v = await cdp.EvalAsync($@"(() => {{
                    const app = window.__stage1App;
                    const p0 = app.display.clientToDoc({cx.ToString(CultureInfo.InvariantCulture)}, {y0Css.ToString(CultureInfo.InvariantCulture)});
                    const p1 = app.display.clientToDoc({cx.ToString(CultureInfo.InvariantCulture)}, {y1Css.ToString(CultureInfo.InvariantCulture)});
                    const layers = app.getLayers();
                    const x = Math.floor(p0.x);
                    let cnt = 0;
                    for (let y = Math.floor(p0.y); y <= Math.floor(p1.y); y++) {{
                        if (layers.paint.getPixel(x, y)[3] > 0.3) cnt++;
                    }}
                    return cnt;
                }})()");
                return v.GetInt32();
            }

            // T1: Trusted pen events draw a stroke from its first sample
            await cdp.EvalAsync("window.__stage1App.clear(); window.__stage1App.setBrushMode('width');");
            double t1x = left + 80, t1y = top + 100;
            await cdp.DispatchPenAsync("mouseMoved", t1x, t1y, pointerType: "pen");
            await cdp.DispatchPenAsync("mousePressed", t1x, t1y, button: "left", buttons: 1, clickCount: 1, force: 0.5, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", t1x + 80, t1y, button: "left", buttons: 1, force: 0.5, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", t1x + 80, t1y, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(60);
            double aStart = await AlphaAtCssAsync(t1x, t1y);
            double aMid = await AlphaAtCssAsync(t1x + 40, t1y);
            scaleChecks.Add(("T1", "Trusted pen stroke draws from first sample", aStart > 0.5 && aMid > 0.5, $"aStart={aStart:F2}, aMid={aMid:F2}"));

            // T2: Higher pressure draws a wider stroke
            await cdp.EvalAsync("window.__stage1App.clear();");
            double t2y1 = top + 120, t2y2 = top + 200;
            await cdp.DispatchPenAsync("mousePressed", left + 80, t2y1, button: "left", buttons: 1, clickCount: 1, force: 0.15, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", left + 180, t2y1, button: "left", buttons: 1, force: 0.15, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", left + 180, t2y1, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await cdp.DispatchPenAsync("mousePressed", left + 80, t2y2, button: "left", buttons: 1, clickCount: 1, force: 0.9, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", left + 180, t2y2, button: "left", buttons: 1, force: 0.9, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", left + 180, t2y2, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(60);
            int lightW = await CountInkInColumnCssAsync(left + 130, t2y1 - 30, t2y1 + 30);
            int heavyW = await CountInkInColumnCssAsync(left + 130, t2y2 - 30, t2y2 + 30);
            scaleChecks.Add(("T2", "Higher pressure draws a wider stroke", lightW > 0 && heavyW > lightW * 2, $"lightPx={lightW}, heavyPx={heavyW}"));

            // T3 & T6: Barrel held (buttons=2, no tip bit): hover=no ink, pressure=ink, lift=no ink, touch again=new stroke
            await cdp.EvalAsync("window.__stage1App.clear(); window.__stage1App.setBrushSizePx(Math.max(4, Math.round(4 * window.devicePixelRatio)));");
            double by = top + 140;
            await cdp.DispatchPenAsync("mousePressed", left + 40, by, button: "right", buttons: 2, clickCount: 1, force: 0, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", left + 60, by, button: "none", buttons: 2, force: 0, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", left + 90, by, button: "none", buttons: 2, force: 0.5, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", left + 130, by, button: "none", buttons: 2, force: 0.5, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", left + 160, by, button: "none", buttons: 2, force: 0, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", left + 190, by, button: "none", buttons: 2, force: 0.5, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", left + 230, by, button: "none", buttons: 2, force: 0.5, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", left + 230, by, button: "right", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(60);
            double aHover = await AlphaAtCssAsync(left + 50, by);
            double aStroke1 = await AlphaAtCssAsync(left + 110, by);
            double aGap = await AlphaAtCssAsync(left + 160, by);
            double aStroke2 = await AlphaAtCssAsync(left + 210, by);
            scaleChecks.Add(("T3", "Barrel held: no ink hovering, ink once pressure arrives", aHover == 0 && aStroke1 > 0.5, $"hover={aHover:F2}, stroke1={aStroke1:F2}"));
            scaleChecks.Add(("T6", "Barrel held: lifting leaves gap, touching starts second stroke", aGap == 0 && aStroke2 > 0.5, $"gap={aGap:F2}, stroke2={aStroke2:F2}"));

            // T4: Pointer capture: stroke leaves over toolbar (above canvas top) and returns -> ink MUST reach canvas top edge!
            await cdp.EvalAsync("window.__stage1App.clear(); window.__stage1App.setBrushSizePx(null);");
            double ex1 = left + 140, ex2 = left + 260;
            await cdp.DispatchPenAsync("mousePressed", ex1, top + 40, button: "left", buttons: 1, clickCount: 1, force: 0.6, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", ex1 + 30, top - 25, button: "left", buttons: 1, force: 0.6, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", ex2 - 30, top - 25, button: "left", buttons: 1, force: 0.6, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", ex2, top + 40, button: "left", buttons: 1, force: 0.6, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", ex2, top + 40, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(60);
            // Check ink reaches near y=2px from canvas top edge (without capture, line skips straight across at y=40!)
            var edgeCheck = await cdp.EvalAsync($@"(() => {{
                const app = window.__stage1App;
                const layers = app.getLayers();
                const d1 = app.display.clientToDoc({(ex1).ToString(CultureInfo.InvariantCulture)}, {(top + 2).ToString(CultureInfo.InvariantCulture)});
                const d2 = app.display.clientToDoc({(ex2).ToString(CultureInfo.InvariantCulture)}, {(top + 2).ToString(CultureInfo.InvariantCulture)});
                const x0 = Math.floor(d1.x), x1 = Math.ceil(d2.x);
                let topEdgeInk = 0;
                for (let y = 0; y < Math.min(8, layers.height); y++) {{
                    for (let x = x0; x <= x1; x++) {{
                        if (layers.paint.getPixel(x, y)[3] > 0.3) topEdgeInk++;
                    }}
                }}
                const dRet = app.display.clientToDoc({(ex2).ToString(CultureInfo.InvariantCulture)}, {(top + 40).ToString(CultureInfo.InvariantCulture)});
                const retAlpha = layers.paint.getPixel(Math.floor(dRet.x), Math.floor(dRet.y))[3];
                return {{ topEdgeInk, retAlpha }};
            }})()");
            int topEdgeInk = edgeCheck.GetProperty("topEdgeInk").GetInt32();
            double retAlpha = edgeCheck.GetProperty("retAlpha").GetDouble();
            scaleChecks.Add(("T4", "Pointer capture: stroke leaving over toolbar reaches canvas edge & returns",
                topEdgeInk > 0 && retAlpha > 0.5, $"topEdgeInkPx={topEdgeInk}, retAlpha={retAlpha:F2}"));

            // T5: Resting mouse over canvas does not block pen
            await cdp.EvalAsync("window.__stage1App.clear();");
            await cdp.DispatchPenAsync("mouseMoved", left + 100, top + 100, pointerType: "mouse");
            await cdp.DispatchPenAsync("mousePressed", left + 200, top + 150, button: "left", buttons: 1, clickCount: 1, force: 0.7, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", left + 260, top + 150, button: "left", buttons: 1, force: 0.7, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", left + 260, top + 150, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(60);
            double aT5 = await AlphaAtCssAsync(left + 230, top + 150);
            scaleChecks.Add(("T5", "Resting mouse over canvas does not block pen", aT5 > 0.5, $"penInkA={aT5:F2}"));

            int passCnt = scaleChecks.Count(c => c.Pass);
            bool scaleOk = passCnt == scaleChecks.Count && cdp.UncaughtExceptions.Count == 0;
            Console.WriteLine($"[{(scaleOk ? "PASS" : "FAIL")}] CDP scale={scale}: {passCnt}/{scaleChecks.Count} (chrome={cdp.ChromeVersion})");
            foreach (var c in scaleChecks)
            {
                if (!c.Pass || scales.Length == 1)
                    Console.WriteLine($"  [{(c.Pass ? "PASS" : "FAIL")}] {c.Id}: {c.Name} -- {c.Detail}");
            }
            if (!scaleOk) allPass = false;
        }

        return allPass ? 0 : 1;
    }

    public static async Task<int> RunPerfStage1Async(string repoRoot, string[] args)
    {
        bool visible = args.Contains("--visible");
        bool tenSec = args.Contains("--ten-sec");
        double[] scales = [1.0, 2.25, 3.0];
        string[] modes = ["hover", "width", "opacity"];
        for (int i = 0; i < args.Length; i++)
        {
            if (args[i] == "--scales" && i + 1 < args.Length)
                scales = args[++i].Split(',').Select(s => double.Parse(s, CultureInfo.InvariantCulture)).ToArray();
            else if (args[i] == "--modes" && i + 1 < args.Length)
                modes = args[++i].Split(',');
        }

        await using var srv = new LocalHttpServer(repoRoot, ServerMode.DevReload);
        bool allPass = true;

        foreach (var scale in scales)
        {
            await using var cdp = await CdpSession.LaunchAsync(scale: scale, visible: visible, width: 1280, height: 800);
            await cdp.NavigateAndWaitAsync($"{srv.BaseUrl}/stage-1/index.html", settleMs: 400);
            await cdp.EvalAsync("window.__stage1App.display.readyPromise");
            await Task.Delay(200);

            var rect = await cdp.EvalAsync(@"(() => {
                const r = document.getElementById('draw-canvas').getBoundingClientRect();
                return { left: r.left, top: r.top, width: r.width, height: r.height };
            })()");
            double left = rect.GetProperty("left").GetDouble();
            double top = rect.GetProperty("top").GetDouble();
            double w = rect.GetProperty("width").GetDouble();
            double h = rect.GetProperty("height").GetDouble();

            foreach (var mode in modes)
            {
                bool isHover = mode == "hover";
                string brushMode = isHover ? "width" : mode;
                await cdp.EvalAsync($"window.__perfControl.start('{brushMode}')");

                // Fast stroke (180 Hz in bursts of 3 every 16ms across >= 60% of canvas width & height, ~1.4s = ~85 frames)
                // Or 10-second run (~625 frames = ~1875 samples)
                int bursts = tenSec ? 625 : 85;
                int totalSamples = bursts * 3;
                var sw = Stopwatch.StartNew();

                double xStart = left + w * 0.12;
                double yStart = top + h * 0.12;
                double spanX = w * 0.76;
                double spanY = h * 0.76;

                int sampleIdx = 0;
                for (int b = 0; b < bursts; b++)
                {
                    double targetMs = b * 16.0;
                    int wait = (int)(targetMs - sw.Elapsed.TotalMilliseconds);
                    if (wait > 0) await Task.Delay(wait);

                    for (int k = 0; k < 3; k++, sampleIdx++)
                    {
                        double t = (double)sampleIdx / (totalSamples - 1);
                        double cycles = tenSec ? 16.0 : 2.5;
                        double x = xStart + spanX * (tenSec ? (0.5 + 0.45 * Math.Sin(t * Math.PI * cycles)) : t);
                        double y = yStart + spanY * (tenSec ? (0.5 + 0.45 * Math.Cos(t * Math.PI * cycles * 0.7)) : (t * 0.8 + 0.2 * Math.Sin(t * Math.PI * 4)));
                        double force = isHover ? 0.0 : (0.15 + 0.75 * (0.5 + 0.5 * Math.Sin(t * Math.PI * 6)));
                        double tiltX = 25 * Math.Cos(t * Math.PI * 4);
                        double tiltY = 25 * Math.Sin(t * Math.PI * 4);
                        int twist = ((int)(t * 720)) % 360;

                        if (isHover)
                        {
                            await cdp.DispatchPenAsync("mouseMoved", x, y, pointerType: "pen", buttons: 0, force: 0, tiltX: tiltX, tiltY: tiltY, twist: twist);
                        }
                        else if (sampleIdx == 0)
                        {
                            await cdp.DispatchPenAsync("mousePressed", x, y, button: "left", buttons: 1, clickCount: 1, force: force, tiltX: tiltX, tiltY: tiltY, twist: twist, pointerType: "pen");
                        }
                        else
                        {
                            await cdp.DispatchPenAsync("mouseMoved", x, y, button: "left", buttons: 1, force: force, tiltX: tiltX, tiltY: tiltY, twist: twist, pointerType: "pen");
                        }
                    }
                }

                if (!isHover)
                {
                    await cdp.DispatchPenAsync("mouseReleased", xStart + spanX, yStart + spanY * 0.8, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
                }
                await Task.Delay(80);

                var res = await cdp.EvalAsync("window.__perfControl.stop()");
                double workMed = res.GetProperty("workMedianMs").GetDouble();
                double workP95 = res.GetProperty("workP95Ms").GetDouble();
                double workP99 = res.GetProperty("workP99Ms").GetDouble();
                double workMax = res.GetProperty("workMaxMs").GetDouble();
                double p2dMed = res.GetProperty("penToDrawnMedianMs").GetDouble();
                double p2dP95 = res.GetProperty("penToDrawnP95Ms").GetDouble();
                double p2dP99 = res.GetProperty("penToDrawnP99Ms").GetDouble();
                double penUpMs = res.GetProperty("penUpWorkMs").GetDouble();
                int dropped = res.GetProperty("droppedFrames").GetInt32();
                int frames = res.GetProperty("frameCount").GetInt32();
                int cw = res.GetProperty("canvasWidth").GetInt32();
                int ch = res.GetProperty("canvasHeight").GetInt32();

                bool isRound = mode is "hover" or "width" or "opacity";
                bool pass = workP95 < 5.0 && p2dP95 < 8.0 && (!isRound || dropped <= 1) && penUpMs < 4.0;
                if (!pass && scale >= 2.0) allPass = false;

                string p99Str = tenSec ? $" / p99={workP99:F2}ms (p2d p99={p2dP99:F2}ms)" : "";
                Console.WriteLine($"[{(pass ? "PASS" : "WARN")}] PF5 scale={scale,4} ({cw}x{ch}) mode={mode,-14}: work med/p95={workMed:F2}/{workP95:F2}ms (max {workMax:F2}ms), penToDrawn med/p95={p2dMed:F2}/{p2dP95:F2}ms{p99Str}, penUp={penUpMs:F2}ms, dropped={dropped}/{frames}");
            }
        }

        return allPass ? 0 : 1;
    }
}

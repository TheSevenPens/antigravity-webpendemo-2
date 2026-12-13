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
}

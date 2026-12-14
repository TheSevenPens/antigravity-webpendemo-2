using System.Globalization;
using System.Net.Http;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace PenHarness;

internal static class Program
{
    public static async Task<int> Main(string[] args)
    {
        if (args.Length == 0)
        {
            PrintUsage();
            return 1;
        }

        string repoRoot = FindRepoRoot();
        string cmd = args[0].ToLowerInvariant();
        try
        {
            return cmd switch
            {
                "serve" => await RunServeAsync(repoRoot, args.Skip(1).ToArray()),
                "check-startup" => await RunCheckStartupAsync(repoRoot, args.Skip(1).ToArray()),
                "selftest" => await RunSelfTestAsync(repoRoot, args.Skip(1).ToArray()),
                "pf3" => await RunPF3Async(repoRoot, args.Skip(1).ToArray()),
                "cdp-stage1" => await Stage1Tests.RunCdpStage1Async(repoRoot, args.Skip(1).ToArray()),
                "perf-stage1" => await Stage1Tests.RunPerfStage1Async(repoRoot, args.Skip(1).ToArray()),
                "v9-stage2" => await Stage2Tests.RunV9Stage2Async(repoRoot, args.Skip(1).ToArray()),
                "cdp-stage2" => await Stage2Tests.RunCdpStage2Async(repoRoot, args.Skip(1).ToArray()),
                "long-undo-stage2" => await Stage2Tests.RunLongUndoStage2Async(repoRoot, args.Skip(1).ToArray()),
                "perf-stage2" => await Stage2Tests.RunPerfStage2Async(repoRoot, args.Skip(1).ToArray()),
                "pf8" => await Stage2Tests.RunPf8Async(repoRoot, args.Skip(1).ToArray()),
                "cdp-stage3a" => await Stage3Tests.RunCdpStage3AAsync(repoRoot, args.Skip(1).ToArray()),
                "perf-stage3a" => await Stage3Tests.RunPerfStage3AAsync(repoRoot, args.Skip(1).ToArray()),
                "cdp-stage3b" => await Stage3Tests.RunCdpStage3BAsync(repoRoot, args.Skip(1).ToArray()),
                "perf-stage3b" => await Stage3Tests.RunPerfStage3BAsync(repoRoot, args.Skip(1).ToArray()),
                "cdp-stage3c" => await Stage3Tests.RunCdpStage3CAsync(repoRoot, args.Skip(1).ToArray()),
                "perf-stage3c" => await Stage3Tests.RunPerfStage3CAsync(repoRoot, args.Skip(1).ToArray()),
                "cdp-stage4a" => await Stage4Tests.RunCdpStage4AAsync(repoRoot, args.Skip(1).ToArray()),
                "cdp-stage4b" => await Stage4Tests.RunCdpStage4BAsync(repoRoot, args.Skip(1).ToArray()),
                "cdp-stage5a" => await Stage5Tests.RunCdpStage5AAsync(repoRoot, args.Skip(1).ToArray()),
                "cdp-stage5b" => await Stage5Tests.RunCdpStage5BAsync(repoRoot, args.Skip(1).ToArray()),
                "check-links" => await RunCheckLinksAsync(repoRoot),
                _ => UnknownCommand(cmd)
            };
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine($"ERROR: {ex.Message}");
            Console.Error.WriteLine(ex.StackTrace);
            return 2;
        }
    }

    private static int UnknownCommand(string cmd)
    {
        Console.Error.WriteLine($"Unknown command: {cmd}");
        PrintUsage();
        return 1;
    }

    private static void PrintUsage()
    {
        Console.WriteLine("PenHarness commands:");
        Console.WriteLine("  serve [--port 8080] [--pages]");
        Console.WriteLine("  check-startup <relHtmlPath> [--stage 1|2]");
        Console.WriteLine("  selftest <relHtmlPath> [--scales 1,1.25,1.5,2,2.25,3] [--offset 0] [--check-d4] [--visible]");
        Console.WriteLine("  pf3 <relHtmlPath> [--visible]");
        Console.WriteLine("  cdp-stage1 [--scales 1,1.25,1.5,2,2.25,3]");
        Console.WriteLine("  perf-stage1 [--visible] [--scales 1,2.25,3] [--modes hover,width,opacity] [--ten-sec]");
        Console.WriteLine("  v9-stage2 [--scales 1,1.25,1.5,2,2.25,3]");
        Console.WriteLine("  cdp-stage2 [--scales 1,1.25,1.5,2,2.25,3]");
        Console.WriteLine("  long-undo-stage2");
        Console.WriteLine("  perf-stage2 [--visible] [--scale 2.25]");
        Console.WriteLine("  pf8 <relHtmlPath> [--visible] [--scale 2.25] [--brushes round,airbrush,eraser,pencil]");
        Console.WriteLine("  check-links");
    }

    private static string FindRepoRoot()
    {
        var dir = Directory.GetCurrentDirectory();
        while (!string.IsNullOrEmpty(dir))
        {
            if (File.Exists(Path.Combine(dir, "index.html")) && Directory.Exists(Path.Combine(dir, "stage-1")))
                return dir;
            dir = Directory.GetParent(dir)?.FullName ?? "";
        }
        return Directory.GetCurrentDirectory();
    }

    private static async Task<int> RunServeAsync(string repoRoot, string[] args)
    {
        int port = 8080;
        bool pages = false;
        for (int i = 0; i < args.Length; i++)
        {
            if (args[i] == "--port" && i + 1 < args.Length) port = int.Parse(args[++i]);
            if (args[i] == "--pages") pages = true;
        }
        await using var srv = new LocalHttpServer(
            repoRoot,
            pages ? ServerMode.StaticPages : ServerMode.DevReload,
            pages ? "/antigravity-webpendemo-2" : "",
            port);
        Console.WriteLine($"Serving {repoRoot}");
        Console.WriteLine($"Server: {srv.ServerBanner}");
        Console.WriteLine($"URL:    {srv.BaseUrl}/");
        Console.WriteLine("Press Ctrl+C to stop.");
        var tcs = new TaskCompletionSource();
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; tcs.TrySetResult(); };
        await tcs.Task;
        return 0;
    }

    // Checks E1 (file://), E2 (DevServer with injection), E3 (same behavior across all 3 including GitHub Pages subpath),
    // and E4 (diagnostics, raw HTTP vs disk comparison, explicit HTML skeleton).
    private static async Task<int> RunCheckStartupAsync(string repoRoot, string[] args)
    {
        if (args.Length == 0)
        {
            Console.Error.WriteLine("Usage: check-startup <relHtmlPath>");
            return 1;
        }
        string relPath = args[0].Replace('\\', '/').TrimStart('/');
        string fullPath = Path.Combine(repoRoot, relPath.Replace('/', Path.DirectorySeparatorChar));
        if (!File.Exists(fullPath))
        {
            Console.Error.WriteLine($"File not found: {fullPath}");
            return 1;
        }

        bool allOk = true;
        Console.WriteLine($"=== E1-E4 Startup Checks for {relPath} ===");

        // Source skeleton check (raw text on disk, not DOM)
        string diskHtml = await File.ReadAllTextAsync(fullPath);
        bool hasSkeleton =
            Regex.IsMatch(diskHtml, @"<!doctype\s+html>", RegexOptions.IgnoreCase) &&
            Regex.IsMatch(diskHtml, @"<html\b", RegexOptions.IgnoreCase) &&
            Regex.IsMatch(diskHtml, @"</html>", RegexOptions.IgnoreCase) &&
            Regex.IsMatch(diskHtml, @"<head\b", RegexOptions.IgnoreCase) &&
            Regex.IsMatch(diskHtml, @"</head>", RegexOptions.IgnoreCase) &&
            Regex.IsMatch(diskHtml, @"<body\b", RegexOptions.IgnoreCase) &&
            Regex.IsMatch(diskHtml, @"</body>", RegexOptions.IgnoreCase);
        Console.WriteLine($"[{(hasSkeleton ? "PASS" : "FAIL")}] Raw HTML skeleton: doctype, html, head, body open & close tags present on disk ({diskHtml.Length} chars)");
        if (!hasSkeleton) allOk = false;

        await using var devSrv = new LocalHttpServer(repoRoot, ServerMode.DevReload);
        await using var pagesSrv = new LocalHttpServer(repoRoot, ServerMode.StaticPages, "/antigravity-webpendemo-2");

        // E4 raw HTTP comparison for DevServer and StaticPages
        using var http = new HttpClient();
        string devUrl = $"{devSrv.BaseUrl}/{relPath}";
        string pagesUrl = $"{pagesSrv.BaseUrl}/{relPath}";
        string fileUrl = new Uri(fullPath).AbsoluteUri;

        string devRaw = await http.GetStringAsync(devUrl);
        string pagesRaw = await http.GetStringAsync(pagesUrl);

        bool devReachesEnd = devRaw.TrimEnd().EndsWith("</html>", StringComparison.OrdinalIgnoreCase);
        bool devInjected = devRaw.Contains("window.__devServerInjected", StringComparison.Ordinal);
        bool pagesExact = pagesRaw == diskHtml;
        Console.WriteLine($"[{(devReachesEnd && devInjected ? "PASS" : "FAIL")}] E4 (DevServer raw HTTP): server={devSrv.ServerBanner}, url={devUrl}, disk={diskHtml.Length}B, http={devRaw.Length}B, injected={devInjected}, endsWithHtml={devReachesEnd}");
        Console.WriteLine($"[{(pagesExact ? "PASS" : "FAIL")}] E4 (GitHub Pages subpath raw HTTP): server={pagesSrv.ServerBanner}, url={pagesUrl}, exactMatch={pagesExact} ({pagesRaw.Length}B)");
        if (!devReachesEnd || !devInjected || !pagesExact) allOk = false;

        var modes = new (string Id, string Label, string Url)[]
        {
            ("E1", "Disk (file://)", fileUrl),
            ("E2", $"DevServer ({devSrv.ServerBanner})", devUrl),
            ("E3-Pages", $"GitHub Pages subpath ({pagesSrv.ServerBanner})", pagesUrl)
        };

        var results = new List<(string Label, bool Booted, bool PenReadoutChanged, bool HasCoalesced, int Errors)>();

        foreach (var m in modes)
        {
            await using var cdp = await CdpSession.LaunchAsync(scale: 1.0, visible: false);
            await cdp.NavigateAndWaitAsync(m.Url, settleMs: 400);

            // Check that app scripts initialized and populated app-controlled readout/status
            var bootJson = await cdp.EvalAsync(@"(() => {
                const statusEl = document.querySelector('[data-testid=""status-line""]') || document.getElementById('status-line');
                const envEl = document.querySelector('[data-testid=""app-ready""]');
                return {
                    ready: Boolean(window.__penAppReady),
                    statusText: statusEl ? statusEl.textContent.trim() : '',
                    devInjected: window.__devServerInjected || null,
                    secureContext: window.isSecureContext,
                    hasCoalesced: typeof PointerEvent !== 'undefined' && typeof PointerEvent.prototype.getCoalescedEvents === 'function'
                };
            })()");

            bool booted = bootJson.GetProperty("ready").GetBoolean();
            string statusBefore = bootJson.GetProperty("statusText").GetString() ?? "";
            bool hasCoalesced = bootJson.GetProperty("hasCoalesced").GetBoolean();

            // E3 behavior check: dispatch a trusted pen move via CDP over the interactive area and verify readout changes
            var targetRect = await cdp.EvalAsync(@"(() => {
                const el = document.querySelector('[data-testid=""pen-area""]') || document.querySelector('canvas') || document.body;
                const r = el.getBoundingClientRect();
                return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
            })()");
            double tx = targetRect.GetProperty("x").GetDouble();
            double ty = targetRect.GetProperty("y").GetDouble();

            await cdp.DispatchPenAsync("mouseMoved", tx, ty, pointerType: "pen", buttons: 0, force: 0, tiltX: 12, tiltY: -18, twist: 45);
            await cdp.DispatchPenAsync("mousePressed", tx, ty, button: "left", buttons: 1, clickCount: 1, force: 0.45, tiltX: 12, tiltY: -18, twist: 45, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseMoved", tx + 30, ty + 15, button: "left", buttons: 1, force: 0.62, tiltX: 15, tiltY: -20, twist: 90, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", tx + 30, ty + 15, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(120);

            var afterJson = await cdp.EvalAsync(@"(() => {
                const pt = document.getElementById('ro-pointer-type')?.textContent?.trim() || '';
                const pr = document.getElementById('ro-pressure')?.textContent?.trim() || '';
                const status = document.getElementById('status-line')?.textContent?.trim() || '';
                const hasInk = typeof window.__penAppHasInk === 'function' ? Boolean(window.__penAppHasInk()) : null;
                return { pointerType: pt, pressure: pr, status, hasInk };
            })()");

            string pt = afterJson.GetProperty("pointerType").GetString() ?? "";
            string statusAfter = afterJson.GetProperty("status").GetString() ?? "";
            bool hasInk = afterJson.TryGetProperty("hasInk", out var hi) && hi.ValueKind == JsonValueKind.True;
            bool readoutChanged = pt == "pen" || statusAfter.Contains("Pen", StringComparison.OrdinalIgnoreCase) || hasInk;

            int errCount = cdp.UncaughtExceptions.Count + cdp.ConsoleErrors.Count + cdp.NetworkFailures.Count;
            bool ok = booted && readoutChanged && hasCoalesced && errCount == 0;
            if (!ok) allOk = false;

            results.Add((m.Label, booted, readoutChanged, hasCoalesced, errCount));
            Console.WriteLine($"[{(ok ? "PASS" : "FAIL")}] {m.Id} ({m.Label}): booted={booted}, statusBefore='{statusBefore}', pointerType='{pt}', statusAfter='{statusAfter}', coalescedApi={hasCoalesced}, errors={errCount}, chrome={cdp.ChromeVersion}");
            foreach (var e in cdp.UncaughtExceptions) Console.WriteLine($"    EXCEPTION: {e}");
            foreach (var e in cdp.ConsoleErrors) Console.WriteLine($"    CONSOLE_ERR: {e}");
            foreach (var e in cdp.NetworkFailures) Console.WriteLine($"    NET_FAIL: {e}");
        }

        bool sameBehavior = results.All(r => r.Booted && r.PenReadoutChanged && r.HasCoalesced && r.Errors == 0);
        Console.WriteLine($"[{(sameBehavior ? "PASS" : "FAIL")}] E3 (Identical behaviour across disk, DevServer, and GitHub Pages subpath)");
        return allOk && sameBehavior ? 0 : 1;
    }

    private static async Task<int> RunSelfTestAsync(string repoRoot, string[] args)
    {
        if (args.Length == 0)
        {
            Console.Error.WriteLine("Usage: selftest <relHtmlPath> [--scales 1,1.25,1.5,2,2.25,3] [--offset 0] [--check-d4] [--visible]");
            return 1;
        }
        string relPath = args[0].Replace('\\', '/').TrimStart('/');
        double[] scales = [1.0, 1.25, 1.5, 2.0, 2.25, 3.0];
        double offset = 0;
        bool checkD4 = false;
        bool visible = false;

        for (int i = 1; i < args.Length; i++)
        {
            if (args[i] == "--scales" && i + 1 < args.Length)
                scales = args[++i].Split(',').Select(s => double.Parse(s, CultureInfo.InvariantCulture)).ToArray();
            else if (args[i] == "--offset" && i + 1 < args.Length)
                offset = double.Parse(args[++i], CultureInfo.InvariantCulture);
            else if (args[i] == "--check-d4")
                checkD4 = true;
            else if (args[i] == "--visible")
                visible = true;
        }

        await using var srv = new LocalHttpServer(repoRoot, ServerMode.DevReload);
        bool allPassed = true;

        foreach (var scale in scales)
        {
            await using var cdp = await CdpSession.LaunchAsync(scale: scale, visible: visible);
            string query = "?selftest";
            if (offset != 0) query += $"&offset={offset.ToString(CultureInfo.InvariantCulture)}";
            string url = $"{srv.BaseUrl}/{relPath}{query}";
            await cdp.NavigateAndWaitAsync(url, settleMs: 250);

            // Wait for window.__selftest to finish
            var deadline = DateTime.UtcNow.AddSeconds(30);
            JsonElement report = default;
            while (DateTime.UtcNow < deadline)
            {
                var done = await cdp.EvalAsync("Boolean(window.__selftest && window.__selftest.done)");
                if (done.ValueKind == JsonValueKind.True)
                {
                    report = await cdp.EvalAsync("window.__selftest");
                    break;
                }
                await Task.Delay(80);
            }

            if (report.ValueKind != JsonValueKind.Object)
            {
                Console.WriteLine($"[FAIL] scale={scale}: window.__selftest did not complete.");
                foreach (var ex in cdp.UncaughtExceptions) Console.WriteLine($"  EX: {ex}");
                allPassed = false;
                continue;
            }

            int passed = report.GetProperty("passed").GetInt32();
            int total = report.GetProperty("total").GetInt32();
            bool ok = passed == total && cdp.UncaughtExceptions.Count == 0 && cdp.NetworkFailures.Count == 0;
            Console.WriteLine($"[{(ok ? "PASS" : "FAIL")}] scale={scale} (offset={offset}): {passed}/{total} in-page checks (chrome={cdp.ChromeVersion})");

            foreach (var item in report.GetProperty("results").EnumerateArray())
            {
                bool itemOk = item.GetProperty("pass").GetBoolean();
                string id = item.GetProperty("id").GetString() ?? "";
                string name = item.GetProperty("name").GetString() ?? "";
                string detail = item.GetProperty("detail").GetString() ?? "";
                if (!itemOk || scales.Length == 1)
                    Console.WriteLine($"  [{(itemOk ? "PASS" : "FAIL")}] {id}: {name} -- {detail}");
            }

            if (checkD4)
            {
                var d4Ok = await VerifyD4CheckerboardScreenshotAsync(cdp, scale);
                if (!d4Ok) ok = false;
            }

            if (!ok) allPassed = false;
        }

        return allPassed ? 0 : 1;
    }

    private static async Task<bool> VerifyD4CheckerboardScreenshotAsync(CdpSession cdp, double scale)
    {
        // Ask page to paint 1-device-pixel checkerboard and return canvas bounds
        var info = await cdp.EvalAsync(@"(() => {
            if (typeof window.__prepareD4Checkerboard !== 'function') return null;
            return window.__prepareD4Checkerboard();
        })()");
        if (info.ValueKind != JsonValueKind.Object)
        {
            Console.WriteLine($"  [FAIL] D4 (scale={scale}): window.__prepareD4Checkerboard not found");
            return false;
        }

        await Task.Delay(150);
        byte[] png = await cdp.CaptureScreenshotAsync();
        var img = PngDecoder.Decode(png);

        double left = info.GetProperty("left").GetDouble();
        double top = info.GetProperty("top").GetDouble();
        int cw = info.GetProperty("canvasWidth").GetInt32();
        int ch = info.GetProperty("canvasHeight").GetInt32();

        int x0 = (int)Math.Round(left * scale) + 4;
        int y0 = (int)Math.Round(top * scale) + 4;
        int x1 = Math.Min(img.Width - 4, (int)Math.Round(left * scale) + cw - 4);
        int y1 = Math.Min(img.Height - 4, (int)Math.Round(top * scale) + ch - 4);

        if (x1 <= x0 + 10 || y1 <= y0 + 10)
        {
            Console.WriteLine($"  [FAIL] D4 (scale={scale}): invalid checkerboard ROI ({x0},{y0})..({x1},{y1}) in screenshot {img.Width}x{img.Height}");
            return false;
        }

        long checkedPx = 0;
        long badColor = 0;
        long badNeighbor = 0;
        for (int y = y0; y < y1; y++)
        {
            for (int x = x0; x < x1; x++)
            {
                int idx = (y * img.Width + x) * 4;
                byte r = img.Rgba[idx];
                byte g = img.Rgba[idx + 1];
                byte b = img.Rgba[idx + 2];
                bool isBlack = r == 0 && g == 0 && b == 0;
                bool isWhite = r == 255 && g == 255 && b == 255;
                if (!isBlack && !isWhite) badColor++;
                if (x + 1 < x1)
                {
                    int nIdx = (y * img.Width + (x + 1)) * 4;
                    if (img.Rgba[nIdx] == r) badNeighbor++;
                }
                if (y + 1 < y1)
                {
                    int nIdx = ((y + 1) * img.Width + x) * 4;
                    if (img.Rgba[nIdx] == r) badNeighbor++;
                }
                checkedPx++;
            }
        }

        bool pass = checkedPx > 1000 && badColor == 0 && badNeighbor == 0;
        Console.WriteLine($"  [{(pass ? "PASS" : "FAIL")}] D4 (scale={scale}): screenshot {img.Width}x{img.Height}, checked {checkedPx:N0} device px, non-BW={badColor}, same-neighbor={badNeighbor}");
        return pass;
    }

    private static async Task<int> RunPF3Async(string repoRoot, string[] args)
    {
        if (args.Length == 0)
        {
            Console.Error.WriteLine("Usage: pf3 <relHtmlPath> [--visible]");
            return 1;
        }
        string relPath = args[0].Replace('\\', '/').TrimStart('/');
        bool visible = args.Contains("--visible");
        await using var srv = new LocalHttpServer(repoRoot, ServerMode.DevReload);

        var results = new Dictionary<double, (double Median, double P95, int Dropped, int Frames, int W, int H, bool Desync, bool Wrf, string Ver)>();
        foreach (double scale in new[] { 1.0, 2.25, 3.0 })
        {
            await using var cdp = await CdpSession.LaunchAsync(scale: scale, visible: visible, width: 1280, height: 800);
            await cdp.NavigateAndWaitAsync($"{srv.BaseUrl}/{relPath}", settleMs: 400);
            await cdp.EvalAsync("window.__stage1App.display.readyPromise");
            await Task.Delay(150);
            var res = await cdp.EvalAsync("window.__measurePF3(35)", awaitPromise: true);
            double med = res.GetProperty("medianMs").GetDouble();
            double p95 = res.GetProperty("p95Ms").GetDouble();
            int dropped = res.GetProperty("droppedFrames").GetInt32();
            int frames = res.GetProperty("totalFrames").GetInt32();
            int cw = res.GetProperty("canvasWidth").GetInt32();
            int ch = res.GetProperty("canvasHeight").GetInt32();
            bool desync = res.GetProperty("desynchronized").GetBoolean();
            bool wrf = res.GetProperty("willReadFrequently").GetBoolean();
            results[scale] = (med, p95, dropped, frames, cw, ch, desync, wrf, cdp.ChromeVersion);
            Console.WriteLine($"  scale={scale,4}: canvas={cw}x{ch}, median={med:F4}ms, p95={p95:F4}ms, dropped={dropped}/{frames}, desync={desync}, willReadFreq={wrf}, mode={(visible ? "visible-GPU" : "headless")}, chrome={cdp.ChromeVersion}");
        }

        double t1 = results[1.0].Median;
        double t3 = results[3.0].Median;
        int drop3 = results[3.0].Dropped;
        double ratio = t3 / Math.Max(0.05, t1);
        bool pass = t3 < 0.5 && ratio < 2.5 && drop3 <= 1 && !results[3.0].Wrf;
        Console.WriteLine($"[{(pass ? "PASS" : "FAIL")}] PF3: 3x median={t3:F4}ms (<0.5ms), 1x median={t1:F4}ms, ratio={ratio:F2}x (<2.5x), 3x dropped={drop3}, willReadFreq={results[3.0].Wrf}");
        return pass ? 0 : 1;
    }

    private static async Task<int> RunCheckLinksAsync(string repoRoot)
    {
        string indexPath = Path.Combine(repoRoot, "index.html");
        string html = await File.ReadAllTextAsync(indexPath);
        var matches = Regex.Matches(html, @"href=""([^""]+)""");
        bool ok = true;
        foreach (Match m in matches)
        {
            string href = m.Groups[1].Value;
            if (href.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
                href.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
                href.StartsWith("data:", StringComparison.OrdinalIgnoreCase) ||
                href.StartsWith("#"))
            {
                if (!href.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
                    Console.WriteLine($"  [EXT ] {href}");
                continue;
            }
            string clean = href.Split('?')[0].Split('#')[0];
            string target = Path.Combine(repoRoot, clean.Replace('/', Path.DirectorySeparatorChar));
            bool exists = File.Exists(target);
            Console.WriteLine($"  [{(exists ? "PASS" : "FAIL")}] local link: {href}");
            if (!exists) ok = false;
        }
        return ok ? 0 : 1;
    }
}

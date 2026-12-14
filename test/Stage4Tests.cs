using System.Globalization;
using System.Text.Json;

namespace PenHarness;

internal static class Stage4Tests
{
    // Trusted CDP pen test for Stage 4A:
    // Create a second doc via '+' & New Document dialog, tap Eyedropper with trusted pen in reference doc,
    // click tab strip to switch back, paint trusted pen stroke in target doc, verify pixels & independence across 6 scales.
    public static async Task<int> RunCdpStage4AAsync(string repoRoot, string[] args)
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
            await cdp.NavigateAndWaitAsync($"{srv.BaseUrl}/stage-4a/index.html?doc=300x300", settleMs: 350);
            await cdp.EvalAsync("window.__stage4AApp.display.readyPromise");
            await Task.Delay(120);

            // 1. Trusted CDP pen tap on '+' button -> opens New Document dialog -> click Create to make Doc 2
            var plusPos = await cdp.EvalAsync(@"(() => {
                const r = document.getElementById('tab-new-btn').getBoundingClientRect();
                return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
            })()");
            double px = plusPos.GetProperty("x").GetDouble(), py = plusPos.GetProperty("y").GetDouble();
            await cdp.DispatchPenAsync("mousePressed", px, py, button: "left", buttons: 1, clickCount: 1, force: 0.6, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", px, py, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(80);

            // Set 200x200 in dialog and click Create via trusted pen
            var createPos = await cdp.EvalAsync(@"(() => {
                const w = document.getElementById('nd-width'), h = document.getElementById('nd-height');
                w.value = '200'; h.value = '200';
                w.dispatchEvent(new Event('input', { bubbles: true }));
                const r = document.getElementById('nd-create-btn').getBoundingClientRect();
                return { open: document.getElementById('new-doc-backdrop').classList.contains('open'), x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
            })()");
            bool dialogOpened = createPos.GetProperty("open").GetBoolean();
            double cx = createPos.GetProperty("x").GetDouble(), cy = createPos.GetProperty("y").GetDouble();
            await cdp.DispatchPenAsync("mousePressed", cx, cy, button: "left", buttons: 1, clickCount: 1, force: 0.6, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", cx, cy, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(100);

            // Paint solid magenta on Doc 2 as a reference image, switch tool to Eyedropper, and get tap point
            var refSetup = await cdp.EvalAsync(@"(() => {
                const app = window.__stage4AApp;
                const d = app.getDoc();
                const lay = d.rootChildren[0];
                for (let i = 0; i < lay.pixels.length; i += 4) {
                    lay.pixels[i] = 210; lay.pixels[i+1] = 35; lay.pixels[i+2] = 175; lay.pixels[i+3] = 255;
                }
                d.markDirty({ x: 0, y: 0, w: d.width, h: d.height });
                app.flushDirtyDocument();
                app.setTool('eyedropper');
                app.setBrushColor({ r: 0, g: 0, b: 0 });
                const vp = app.view.docToView(100, 100);
                const cp = app.display.docToClient(vp.x, vp.y);
                const tab0 = document.querySelectorAll('#tab-list .doc-tab')[0].getBoundingClientRect();
                return { count: app.docManager.sessions.length, pickX: cp.x, pickY: cp.y, tab0X: tab0.left + tab0.width * 0.4, tab0Y: tab0.top + tab0.height * 0.5 };
            })()");
            int docCount = refSetup.GetProperty("count").GetInt32();
            double pickX = refSetup.GetProperty("pickX").GetDouble(), pickY = refSetup.GetProperty("pickY").GetDouble();
            double tab0X = refSetup.GetProperty("tab0X").GetDouble(), tab0Y = refSetup.GetProperty("tab0Y").GetDouble();

            // 2. Trusted CDP pen tap on Doc 2 canvas -> picks magenta!
            await cdp.DispatchPenAsync("mousePressed", pickX, pickY, button: "left", buttons: 1, clickCount: 1, force: 0.5, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", pickX, pickY, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(80);

            // 3. Trusted CDP pen tap on Tab 0 -> switches back to Doc 1!
            await cdp.DispatchPenAsync("mousePressed", tab0X, tab0Y, button: "left", buttons: 1, clickCount: 1, force: 0.5, pointerType: "pen");
            await cdp.DispatchPenAsync("mouseReleased", tab0X, tab0Y, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(120);

            // 4. Switch to Brush tool and draw trusted CDP pen stroke across center of Doc 1!
            var strokeGeom = await cdp.EvalAsync(@"(() => {
                const app = window.__stage4AApp;
                app.setTool('brush');
                app.setBrush('round');
                app.setBrushSize(26);
                const p0 = app.display.docToClient(app.view.docToView(100, 150).x, app.view.docToView(100, 150).y);
                const p1 = app.display.docToClient(app.view.docToView(200, 150).x, app.view.docToView(200, 150).y);
                return { x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y, activeId: app.getActiveSession().id, tab0Id: app.docManager.sessions[0].id };
            })()");
            double x0 = strokeGeom.GetProperty("x0").GetDouble(), y0 = strokeGeom.GetProperty("y0").GetDouble();
            double x1 = strokeGeom.GetProperty("x1").GetDouble(), y1 = strokeGeom.GetProperty("y1").GetDouble();

            await cdp.DispatchPenAsync("mousePressed", x0, y0, button: "left", buttons: 1, clickCount: 1, force: 0.85, pointerType: "pen");
            for (int step = 1; step <= 8; step++)
            {
                double t = step / 8.0;
                await cdp.DispatchPenAsync("mouseMoved", x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, button: "left", buttons: 1, force: 0.85, pointerType: "pen");
            }
            await cdp.DispatchPenAsync("mouseReleased", x1, y1, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(120);

            var verify = await cdp.EvalAsync(@"(() => {
                const app = window.__stage4AApp;
                const s0 = app.docManager.sessions[0];
                const s1 = app.docManager.sessions[1];
                const px = s0.doc.sampleCompositePixel(150, 150, true);
                const fg = app.colourState.getFgRgb();
                return {
                    isTab0Active: app.getActiveSession().id === s0.id,
                    s0Unsaved: s0.isUnsaved(),
                    s1Clean: !s1.isUnsaved(),
                    fgR: fg.r, fgG: fg.g, fgB: fg.b,
                    pxR: px ? px[0] : -1, pxG: px ? px[1] : -1, pxB: px ? px[2] : -1
                };
            })()");

            bool isTab0 = verify.GetProperty("isTab0Active").GetBoolean();
            bool s0Unsaved = verify.GetProperty("s0Unsaved").GetBoolean();
            bool s1Clean = verify.GetProperty("s1Clean").GetBoolean();
            int pxR = verify.GetProperty("pxR").GetInt32(), pxG = verify.GetProperty("pxG").GetInt32(), pxB = verify.GetProperty("pxB").GetInt32();
            bool paintedMagenta = Math.Abs(pxR - 210) <= 10 && Math.Abs(pxG - 35) <= 10 && Math.Abs(pxB - 175) <= 10;
            bool ok = dialogOpened && docCount == 2 && isTab0 && s0Unsaved && s1Clean && paintedMagenta
                      && cdp.UncaughtExceptions.Count == 0 && cdp.ConsoleErrors.Count == 0;
            if (!ok) allPass = false;
            Console.WriteLine($"[{(ok ? "PASS" : "FAIL")}] CDP Stage 4A (scale={scale}): dlg={dialogOpened}, docs={docCount}, tab0={isTab0}, unsaved={s0Unsaved}/cleanRef={s1Clean}, paintedRgb=({pxR},{pxG},{pxB}), errs={cdp.UncaughtExceptions.Count + cdp.ConsoleErrors.Count}");
        }

        return allPass ? 0 : 1;
    }

    // Trusted CDP Stage 4B crash-recovery test with REAL IndexedDB + REAL page reload mid-snapshot!
    public static async Task<int> RunCdpStage4BAsync(string repoRoot, string[] args)
    {
        double[] scales = [1.0, 2.0, 3.0];
        for (int i = 0; i < args.Length; i++)
        {
            if (args[i] == "--scales" && i + 1 < args.Length)
                scales = args[++i].Split(',').Select(s => double.Parse(s, CultureInfo.InvariantCulture)).ToArray();
        }

        await using var srv = new LocalHttpServer(repoRoot, ServerMode.DevReload);
        bool allPass = true;

        foreach (var scale in scales)
        {
            string profileDir = Path.Combine(Path.GetTempPath(), "penharness-crash4b-" + Guid.NewGuid().ToString("N")[..10]);
            Directory.CreateDirectory(profileDir);
            string url = $"{srv.BaseUrl}/stage-4b/index.html?doc=200x200";
            bool snap1Ok;
            int blobsMidWrite;

            // Phase 1: Launch Chrome #1, paint RED via trusted pen, snapshot #1, start snapshot #2, then KILL CHROME MID-SNAPSHOT!
            await using (var cdp1 = await CdpSession.LaunchAsync(scale: scale, visible: false, width: 1280, height: 800, existingUserDataDir: profileDir, keepUserDataDir: true))
            {
                await cdp1.NavigateAndWaitAsync(url, settleMs: 350);
                await cdp1.EvalAsync("window.__stage4BApp.display.readyPromise");

                var pt1 = await cdp1.EvalAsync(@"(async () => {
                    const app = window.__stage4BApp;
                    await app.autosaveManager.store.clearAll();
                    app.setTool('brush'); app.setBrush('round'); app.setBrushSize(28);
                    app.setBrushColor({ r: 0.9, g: 0.1, b: 0.1 });
                    app.view.fitDocument(200, 200, app.viewCanvas.width, app.viewCanvas.height);
                    app.renderViewFull();
                    const a = app.display.docToClient(app.view.docToView(50, 100).x, app.view.docToView(50, 100).y);
                    const b = app.display.docToClient(app.view.docToView(150, 100).x, app.view.docToView(150, 100).y);
                    return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
                })()", awaitPromise: true);

                double x0 = pt1.GetProperty("x0").GetDouble(), y0 = pt1.GetProperty("y0").GetDouble();
                double x1 = pt1.GetProperty("x1").GetDouble(), y1 = pt1.GetProperty("y1").GetDouble();
                await cdp1.DispatchPenAsync("mousePressed", x0, y0, button: "left", buttons: 1, clickCount: 1, force: 0.9, pointerType: "pen");
                for (int k = 1; k <= 6; k++)
                {
                    double t = k / 6.0;
                    await cdp1.DispatchPenAsync("mouseMoved", x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, button: "left", buttons: 1, force: 0.9, pointerType: "pen");
                }
                await cdp1.DispatchPenAsync("mouseReleased", x1, y1, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
                await Task.Delay(80);

                var snapState = await cdp1.EvalAsync(@"(async () => {
                    const app = window.__stage4BApp;
                    const s = app.getActiveSession();
                    const r1 = await app.autosaveManager.snapshotNow(s, { force: true });
                    // Paint green stroke and stall Snapshot #2 right AFTER putBlob (before putPointer!)
                    const eng = new window.PenKernel.brush3B.BrushEngine3B(s.doc, s.history);
                    const cfg = window.PenKernel.brush3B.createDefaultBrushConfigs3B().round; cfg.size = 24;
                    eng.playStroke([{x:50,y:40,screenX:50,screenY:40,pressure:1,timeMs:0},{x:150,y:40,screenX:150,screenY:40,pressure:1,timeMs:16}], cfg, { color: { r: 0.1, g: 0.85, b: 0.2 } });
                    let blobWrittenResolve;
                    const blobWrittenP = new Promise(res => { blobWrittenResolve = res; });
                    app.autosaveManager.snapshotNow(s, {
                        force: true,
                        afterBlobWritten: () => {
                            blobWrittenResolve(true);
                            return new Promise(() => {}); // stall right before pointer commit!
                        }
                    });
                    await blobWrittenP;
                    const blobKeysBeforeKill = await app.autosaveManager.store.listBlobKeys();
                    return { r1Ok: r1.ok, blobCountMidWrite: blobKeysBeforeKill.length };
                })()", awaitPromise: true);

                snap1Ok = snapState.GetProperty("r1Ok").GetBoolean();
                blobsMidWrite = snapState.GetProperty("blobCountMidWrite").GetInt32();
                // Exiting `await using` kills Chrome #1's entire process tree mid-snapshot while keeping profileDir!
            }

            // Phase 2: Launch fresh Chrome #2 on the SAME profileDir -> Recovery dialog must appear automatically!
            await using var cdp2 = await CdpSession.LaunchAsync(scale: scale, visible: false, width: 1280, height: 800, existingUserDataDir: profileDir, keepUserDataDir: false);
            await cdp2.NavigateAndWaitAsync(url, settleMs: 450);
            await cdp2.EvalAsync("window.__stage4BApp.display.readyPromise");
            await Task.Delay(250);

            var recInfo = await cdp2.EvalAsync(@"(() => {
                const open = document.getElementById('recovery-backdrop').classList.contains('open');
                const rows = document.querySelectorAll('#rec-list .recovery-row').length;
                const r = document.getElementById('rec-recover-btn').getBoundingClientRect();
                return { open, rows, x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
            })()");
            bool recOpen = recInfo.GetProperty("open").GetBoolean();
            int recRows = recInfo.GetProperty("rows").GetInt32();

            double rx = recInfo.GetProperty("x").GetDouble(), ry = recInfo.GetProperty("y").GetDouble();
            await cdp2.DispatchPenAsync("mousePressed", rx, ry, button: "left", buttons: 1, clickCount: 1, force: 0.6, pointerType: "pen");
            await cdp2.DispatchPenAsync("mouseReleased", rx, ry, button: "left", buttons: 0, clickCount: 1, force: 0, pointerType: "pen");
            await Task.Delay(250);

            var afterRec = await cdp2.EvalAsync(@"(async () => {
                const app = window.__stage4BApp;
                const s = app.getActiveSession();
                const pxRed = s.doc.sampleCompositePixel(100, 100, true);
                const pxGreen = s.doc.sampleCompositePixel(100, 40, true);
                const blobsLeft = (await app.autosaveManager.store.listBlobKeys()).length;
                await app.autosaveManager.store.clearAll();
                return {
                    unsaved: s.isUnsaved(),
                    redR: pxRed ? pxRed[0] : -1, redG: pxRed ? pxRed[1] : -1,
                    greenR: pxGreen ? pxGreen[0] : -1, greenG: pxGreen ? pxGreen[1] : -1,
                    blobsLeft
                };
            })()", awaitPromise: true);

            bool recUnsaved = afterRec.GetProperty("unsaved").GetBoolean();
            int redR = afterRec.GetProperty("redR").GetInt32(), redG = afterRec.GetProperty("redG").GetInt32();
            int greenR = afterRec.GetProperty("greenR").GetInt32(), greenG = afterRec.GetProperty("greenG").GetInt32();
            bool hasRed = redR > 190 && redG < 60;
            bool noHalfGreen = greenR > 240 && greenG > 240;
            bool ok = snap1Ok && blobsMidWrite == 2 && recOpen && recRows == 1 && recUnsaved && hasRed && noHalfGreen
                      && cdp2.UncaughtExceptions.Count == 0 && cdp2.ConsoleErrors.Count == 0;
            if (!ok) allPass = false;
            Console.WriteLine($"[{(ok ? "PASS" : "FAIL")}] CDP Stage 4B Kill-Process Crash Recovery (scale={scale}): snap1={snap1Ok}, midBlobs={blobsMidWrite}, recOpen={recOpen}(rows={recRows}), unsaved={recUnsaved}, red=({redR},{redG}), paperClean={noHalfGreen}, errs={cdp2.UncaughtExceptions.Count + cdp2.ConsoleErrors.Count}");
        }

        return allPass ? 0 : 1;
    }
}

using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net.Http;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace PenHarness;

public sealed class CdpSession : IAsyncDisposable
{
    private readonly Process _chrome;
    private readonly string _userDataDir;
    private readonly bool _keepUserDataDir;
    private readonly ClientWebSocket _ws = new();
    private readonly ConcurrentDictionary<int, TaskCompletionSource<JsonElement>> _pending = new();
    private readonly CancellationTokenSource _cts = new();
    private Task? _recvLoop;
    private int _nextId;

    public List<string> ConsoleErrors { get; } = new();
    public List<string> ConsoleMessages { get; } = new();
    public List<string> UncaughtExceptions { get; } = new();
    public List<string> NetworkFailures { get; } = new();
    public string ChromeVersion { get; private set; } = "";

    private CdpSession(Process chrome, string userDataDir, bool keepUserDataDir)
    {
        _chrome = chrome;
        _userDataDir = userDataDir;
        _keepUserDataDir = keepUserDataDir;
    }

    public static async Task<CdpSession> LaunchAsync(double scale = 1.0, bool visible = false, int width = 1280, int height = 800, string? existingUserDataDir = null, bool keepUserDataDir = false)
    {
        const string chromePath = @"C:\Program Files\Google\Chrome\Application\chrome.exe";
        if (!File.Exists(chromePath))
            throw new FileNotFoundException("Chrome not found", chromePath);

        var userDataDir = existingUserDataDir ?? Path.Combine(Path.GetTempPath(), "penharness-chrome-" + Guid.NewGuid().ToString("N")[..10]);
        Directory.CreateDirectory(userDataDir);

        var args = new List<string>
        {
            "--remote-debugging-port=0",
            $"--user-data-dir=\"{userDataDir}\"",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-background-networking",
            "--disable-sync",
            "--disable-popup-blocking",
            "--disable-renderer-backgrounding",
            "--disable-background-timer-throttling",
            "--disable-backgrounding-occluded-windows",
            $"--force-device-scale-factor={scale.ToString(System.Globalization.CultureInfo.InvariantCulture)}",
            $"--window-size={width},{height}"
        };
        if (!visible)
        {
            args.Add("--headless=new");
        }
        args.Add("about:blank");

        var psi = new ProcessStartInfo
        {
            FileName = chromePath,
            Arguments = string.Join(" ", args),
            UseShellExecute = false,
            RedirectStandardError = true,
            RedirectStandardOutput = true,
            CreateNoWindow = !visible
        };

        var proc = Process.Start(psi) ?? throw new InvalidOperationException("Failed to start Chrome");
        var session = new CdpSession(proc, userDataDir, keepUserDataDir);

        int debugPort = 0;
        var wsReady = new TaskCompletionSource<int>();
        _ = Task.Run(async () =>
        {
            while (!proc.HasExited)
            {
                var line = await proc.StandardError.ReadLineAsync();
                if (line == null) break;
                var m = Regex.Match(line, @"DevTools listening on ws://127\.0\.0\.1:(\d+)/");
                if (m.Success)
                {
                    wsReady.TrySetResult(int.Parse(m.Groups[1].Value));
                }
            }
            wsReady.TrySetException(new Exception("Chrome exited before DevTools port opened."));
        });

        using var timeoutCts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        using (timeoutCts.Token.Register(() => wsReady.TrySetCanceled()))
        {
            debugPort = await wsReady.Task;
        }

        using var http = new HttpClient();
        var verJson = await http.GetStringAsync($"http://127.0.0.1:{debugPort}/json/version");
        using (var doc = JsonDocument.Parse(verJson))
        {
            if (doc.RootElement.TryGetProperty("Browser", out var b))
                session.ChromeVersion = b.GetString() ?? "";
        }

        string? pageWsUrl = null;
        for (int attempt = 0; attempt < 30; attempt++)
        {
            var listJson = await http.GetStringAsync($"http://127.0.0.1:{debugPort}/json/list");
            using var doc = JsonDocument.Parse(listJson);
            foreach (var item in doc.RootElement.EnumerateArray())
            {
                if (item.TryGetProperty("type", out var t) && t.GetString() == "page" &&
                    item.TryGetProperty("webSocketDebuggerUrl", out var u))
                {
                    pageWsUrl = u.GetString();
                    break;
                }
            }
            if (pageWsUrl != null) break;
            await Task.Delay(100);
        }

        if (pageWsUrl == null)
            throw new InvalidOperationException("No page target found in Chrome.");

        await session._ws.ConnectAsync(new Uri(pageWsUrl), CancellationToken.None);
        session._recvLoop = Task.Run(() => session.ReceiveLoopAsync(session._cts.Token));

        await session.SendAsync("Page.enable");
        await session.SendAsync("Runtime.enable");
        await session.SendAsync("Log.enable");
        await session.SendAsync("Network.enable");

        return session;
    }

    public void ClearDiagnostics()
    {
        ConsoleErrors.Clear();
        ConsoleMessages.Clear();
        UncaughtExceptions.Clear();
        NetworkFailures.Clear();
    }

    private async Task ReceiveLoopAsync(CancellationToken ct)
    {
        var buffer = new byte[64 * 1024];
        using var ms = new MemoryStream();
        try
        {
            while (!ct.IsCancellationRequested && _ws.State == WebSocketState.Open)
            {
                ms.SetLength(0);
                WebSocketReceiveResult res;
                do
                {
                    res = await _ws.ReceiveAsync(buffer, ct);
                    if (res.MessageType == WebSocketMessageType.Close) return;
                    ms.Write(buffer, 0, res.Count);
                } while (!res.EndOfMessage);

                using var doc = JsonDocument.Parse(ms.ToArray());
                var root = doc.RootElement;
                if (root.TryGetProperty("id", out var idEl))
                {
                    int id = idEl.GetInt32();
                    if (_pending.TryRemove(id, out var tcs))
                    {
                        if (root.TryGetProperty("error", out var err))
                            tcs.TrySetException(new Exception($"CDP error: {err.GetRawText()}"));
                        else if (root.TryGetProperty("result", out var result))
                            tcs.TrySetResult(result.Clone());
                        else
                            tcs.TrySetResult(default);
                    }
                }
                else if (root.TryGetProperty("method", out var methodEl))
                {
                    HandleEvent(methodEl.GetString() ?? "", root.TryGetProperty("params", out var p) ? p : default);
                }
            }
        }
        catch (OperationCanceledException) { }
        catch (WebSocketException) { }
    }

    private void HandleEvent(string method, JsonElement p)
    {
        switch (method)
        {
            case "Runtime.exceptionThrown":
                if (p.TryGetProperty("exceptionDetails", out var ex))
                {
                    var text = ex.TryGetProperty("text", out var t) ? t.GetString() : "exception";
                    var desc = ex.TryGetProperty("exception", out var e) && e.TryGetProperty("description", out var d)
                        ? d.GetString() : "";
                    UncaughtExceptions.Add($"{text}: {desc}");
                }
                break;
            case "Runtime.consoleAPICalled":
                var type = p.TryGetProperty("type", out var ct) ? ct.GetString() : "";
                var parts = new List<string>();
                if (p.TryGetProperty("args", out var args))
                {
                    foreach (var a in args.EnumerateArray())
                    {
                        if (a.TryGetProperty("value", out var v)) parts.Add(v.ToString());
                        else if (a.TryGetProperty("description", out var d)) parts.Add(d.GetString() ?? "");
                    }
                }
                var msg = string.Join(" ", parts);
                ConsoleMessages.Add($"[{type}] {msg}");
                if (type == "error") ConsoleErrors.Add(msg);
                break;
            case "Network.loadingFailed":
                var errText = p.TryGetProperty("errorText", out var et) ? et.GetString() : "failed";
                NetworkFailures.Add($"loadingFailed: {errText}");
                break;
            case "Network.responseReceived":
                if (p.TryGetProperty("response", out var resp) && resp.TryGetProperty("status", out var st))
                {
                    int code = st.GetInt32();
                    if (code >= 400)
                    {
                        var url = resp.TryGetProperty("url", out var u) ? u.GetString() : "";
                        NetworkFailures.Add($"HTTP {code}: {url}");
                    }
                }
                break;
        }
    }

    public async Task<JsonElement> SendAsync(string method, object? parameters = null)
    {
        int id = Interlocked.Increment(ref _nextId);
        var payload = parameters == null
            ? JsonSerializer.Serialize(new { id, method })
            : JsonSerializer.Serialize(new { id, method, @params = parameters });

        var tcs = new TaskCompletionSource<JsonElement>(TaskCreationOptions.RunContinuationsAsynchronously);
        _pending[id] = tcs;

        var bytes = Encoding.UTF8.GetBytes(payload);
        await _ws.SendAsync(bytes, WebSocketMessageType.Text, true, _cts.Token);

        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        using (timeout.Token.Register(() => tcs.TrySetException(new TimeoutException($"CDP call {method} timed out"))))
        {
            return await tcs.Task;
        }
    }

    public async Task NavigateAndWaitAsync(string url, int settleMs = 300)
    {
        ClearDiagnostics();
        await SendAsync("Page.navigate", new { url });
        // Wait for document.readyState === 'complete'
        var deadline = DateTime.UtcNow.AddSeconds(15);
        while (DateTime.UtcNow < deadline)
        {
            var state = await EvalStringAsync("document.readyState");
            if (state == "complete") break;
            await Task.Delay(50);
        }
        if (settleMs > 0) await Task.Delay(settleMs);
    }

    public async Task<JsonElement> EvalAsync(string expression, bool awaitPromise = true)
    {
        var res = await SendAsync("Runtime.evaluate", new
        {
            expression,
            returnByValue = true,
            awaitPromise
        });
        if (res.TryGetProperty("exceptionDetails", out var ex))
            throw new Exception($"JS eval exception: {ex.GetRawText()}");
        if (res.TryGetProperty("result", out var r) && r.TryGetProperty("value", out var v))
            return v.Clone();
        return default;
    }

    public async Task<string> EvalStringAsync(string expression)
    {
        var v = await EvalAsync(expression);
        return v.ValueKind == JsonValueKind.String ? (v.GetString() ?? "") : v.ToString();
    }

    public Task DispatchPenAsync(
        string type, double x, double y,
        string button = "none", int buttons = 0, int clickCount = 0,
        double force = 0, double tiltX = 0, double tiltY = 0, int twist = 0,
        string pointerType = "pen", int modifiers = 0)
    {
        var p = new Dictionary<string, object>
        {
            ["type"] = type,
            ["x"] = x,
            ["y"] = y,
            ["pointerType"] = pointerType,
            ["button"] = button,
            ["buttons"] = buttons,
            ["clickCount"] = clickCount,
            ["force"] = force,
            ["tiltX"] = tiltX,
            ["tiltY"] = tiltY,
            ["twist"] = twist,
            ["modifiers"] = modifiers
        };
        return SendAsync("Input.dispatchMouseEvent", p);
    }

    public async Task<byte[]> CaptureScreenshotAsync()
    {
        var res = await SendAsync("Page.captureScreenshot", new { format = "png" });
        var b64 = res.GetProperty("data").GetString() ?? "";
        return Convert.FromBase64String(b64);
    }

    public async ValueTask DisposeAsync()
    {
        _cts.Cancel();
        try
        {
            if (_ws.State == WebSocketState.Open)
                await _ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "done", CancellationToken.None);
        }
        catch { }
        if (_recvLoop != null)
        {
            try { await _recvLoop; } catch { }
        }
        _ws.Dispose();
        try
        {
            if (!_chrome.HasExited)
            {
                _chrome.Kill(entireProcessTree: true);
                await _chrome.WaitForExitAsync();
            }
        }
        catch { }
        _chrome.Dispose();
        if (!_keepUserDataDir)
        {
            for (int i = 0; i < 5; i++)
            {
                try
                {
                    if (Directory.Exists(_userDataDir))
                        Directory.Delete(_userDataDir, true);
                    break;
                }
                catch { await Task.Delay(150); }
            }
        }
        _cts.Dispose();
    }
}

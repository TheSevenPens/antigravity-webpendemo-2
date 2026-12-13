using System.Net;
using System.Net.Sockets;
using System.Text;

namespace PenHarness;

public enum ServerMode
{
    DevReload,
    StaticPages
}

public sealed class LocalHttpServer : IAsyncDisposable
{
    public const string DevServerVersion = "PenHarness-DevServer/1.0 (live-reload injection before </body>)";
    public const string StaticServerVersion = "PenHarness-StaticPages/1.0 (GitHub Pages subpath simulator)";

    private readonly string _rootDir;
    private readonly ServerMode _mode;
    private readonly string _basePrefix;
    private readonly TcpListener _listener;
    private readonly CancellationTokenSource _cts = new();
    private Task? _acceptLoop;

    public int Port { get; }
    public string BaseUrl => $"http://127.0.0.1:{Port}{_basePrefix}";
    public string ServerBanner => _mode == ServerMode.DevReload ? DevServerVersion : StaticServerVersion;

    public LocalHttpServer(string rootDir, ServerMode mode, string basePrefix = "", int port = 0)
    {
        _rootDir = Path.GetFullPath(rootDir);
        _mode = mode;
        _basePrefix = string.IsNullOrEmpty(basePrefix)
            ? ""
            : "/" + basePrefix.Trim('/');
        _listener = new TcpListener(IPAddress.Loopback, port);
        _listener.Start();
        Port = ((IPEndPoint)_listener.LocalEndpoint).Port;
        _acceptLoop = Task.Run(() => AcceptLoopAsync(_cts.Token));
    }

    private async Task AcceptLoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                var client = await _listener.AcceptTcpClientAsync(ct);
                _ = Task.Run(() => HandleClientAsync(client, ct), ct);
            }
            catch (OperationCanceledException) { break; }
            catch (ObjectDisposedException) { break; }
            catch { /* ignore transient accept errors */ }
        }
    }

    private async Task HandleClientAsync(TcpClient client, CancellationToken ct)
    {
        using (client)
        {
            client.ReceiveTimeout = 5000;
            client.SendTimeout = 10000;
            using var stream = client.GetStream();
            using var reader = new StreamReader(stream, Encoding.ASCII, false, 4096, leaveOpen: true);

            var requestLine = await reader.ReadLineAsync(ct);
            if (string.IsNullOrWhiteSpace(requestLine)) return;

            // Drain headers
            while (true)
            {
                var line = await reader.ReadLineAsync(ct);
                if (string.IsNullOrEmpty(line)) break;
            }

            var parts = requestLine.Split(' ');
            if (parts.Length < 2)
            {
                await WriteResponseAsync(stream, 400, "Bad Request", "text/plain", Encoding.UTF8.GetBytes("Bad Request"), ct);
                return;
            }

            var method = parts[0];
            var rawTarget = parts[1];
            var qIdx = rawTarget.IndexOf('?');
            var rawPath = qIdx >= 0 ? rawTarget[..qIdx] : rawTarget;
            var decodedPath = Uri.UnescapeDataString(rawPath);

            // Virtual live-reload ping endpoint for DevReload mode
            if (_mode == ServerMode.DevReload && decodedPath == "/__dev_reload_ping")
            {
                await WriteResponseAsync(stream, 200, "OK", "application/json", Encoding.UTF8.GetBytes("{\"ok\":true}"), ct);
                return;
            }

            string relPath;
            if (!string.IsNullOrEmpty(_basePrefix))
            {
                if (decodedPath == _basePrefix)
                    decodedPath = _basePrefix + "/";
                if (!decodedPath.StartsWith(_basePrefix + "/", StringComparison.Ordinal))
                {
                    await WriteResponseAsync(stream, 404, "Not Found", "text/plain", Encoding.UTF8.GetBytes("Not Found (outside base prefix)"), ct);
                    return;
                }
                relPath = decodedPath[(_basePrefix.Length + 1)..];
            }
            else
            {
                relPath = decodedPath.TrimStart('/');
            }

            if (string.IsNullOrEmpty(relPath) || relPath.EndsWith('/'))
                relPath += "index.html";

            var fullPath = Path.GetFullPath(Path.Combine(_rootDir, relPath.Replace('/', Path.DirectorySeparatorChar)));
            if (!fullPath.StartsWith(_rootDir, StringComparison.OrdinalIgnoreCase) || !File.Exists(fullPath))
            {
                await WriteResponseAsync(stream, 404, "Not Found", "text/plain", Encoding.UTF8.GetBytes("Not Found"), ct);
                return;
            }

            var contentType = GetMimeType(fullPath);
            byte[] body = await File.ReadAllBytesAsync(fullPath, ct);

            if (_mode == ServerMode.DevReload && contentType.StartsWith("text/html", StringComparison.Ordinal))
            {
                var html = Encoding.UTF8.GetString(body);
                const string injectScript = "\n<!-- Code injected by PenHarness-DevServer/1.0 -->\n<script>window.__devServerInjected = 'PenHarness-DevServer/1.0';</script>\n";
                var bodyCloseIdx = html.LastIndexOf("</body>", StringComparison.OrdinalIgnoreCase);
                if (bodyCloseIdx >= 0)
                {
                    html = html.Insert(bodyCloseIdx, injectScript);
                }
                else
                {
                    // Simulate Live Server behavior when </body> is missing: inject into an inline tag or corrupt end
                    var svgIdx = html.IndexOf("</svg>", StringComparison.OrdinalIgnoreCase);
                    if (svgIdx >= 0)
                        html = html[..svgIdx] + injectScript;
                    else
                        html += injectScript;
                }
                body = Encoding.UTF8.GetBytes(html);
            }

            if (method.Equals("HEAD", StringComparison.OrdinalIgnoreCase))
                body = Array.Empty<byte>();

            await WriteResponseAsync(stream, 200, "OK", contentType, body, ct);
        }
    }

    private static async Task WriteResponseAsync(NetworkStream stream, int status, string reason, string contentType, byte[] body, CancellationToken ct)
    {
        var headers = $"HTTP/1.1 {status} {reason}\r\n" +
                      $"Content-Type: {contentType}\r\n" +
                      $"Content-Length: {body.Length}\r\n" +
                      $"Cache-Control: no-store\r\n" +
                      $"Connection: close\r\n\r\n";
        var headerBytes = Encoding.ASCII.GetBytes(headers);
        await stream.WriteAsync(headerBytes, ct);
        if (body.Length > 0)
            await stream.WriteAsync(body, ct);
        await stream.FlushAsync(ct);
    }

    private static string GetMimeType(string path) => Path.GetExtension(path).ToLowerInvariant() switch
    {
        ".html" or ".htm" => "text/html; charset=utf-8",
        ".js" or ".mjs" => "application/javascript; charset=utf-8",
        ".css" => "text/css; charset=utf-8",
        ".json" => "application/json; charset=utf-8",
        ".csv" => "text/csv; charset=utf-8",
        ".svg" => "image/svg+xml",
        ".png" => "image/png",
        ".jpg" or ".jpeg" => "image/jpeg",
        ".md" => "text/markdown; charset=utf-8",
        _ => "application/octet-stream"
    };

    public async ValueTask DisposeAsync()
    {
        _cts.Cancel();
        _listener.Stop();
        if (_acceptLoop != null)
        {
            try { await _acceptLoop; } catch { }
        }
        _cts.Dispose();
    }
}

using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace Yomu;

internal sealed class Reader : Window
{
    [STAThread]
    public static void Main()
    {
        // Multiple desktop instances would compete for the same hotkeys,
        // approved sources, on-device worker and browser profile.
        using var instance = new System.Threading.Mutex(false, @"Local\Yomu.Desktop", out var first);
        if (!first)
        {
            MessageBox.Show("Yomu is already running. Switch to its reader window.", "Yomu desktop");
            return;
        }
        var app = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
        var reader = new Reader();
        app.Run(reader);
    }

    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    const string Host = "yomu.local", Url = "https://yomu.local/index.html";
    const int SelectionKey = 0x1111, PauseKey = 0x1112, FocusKey = 0x1113;
    readonly WebView2 browser = new();
    readonly TextBlock status = new() { VerticalAlignment = VerticalAlignment.Center, Text = "Opening offline reader…", Foreground = Ui.Ink };
    readonly Button pause = Ui.Button("Pause desktop");
    readonly Button setup = Ui.Button("Desktop access", true);
    readonly TextBlock inference = new() { VerticalAlignment = VerticalAlignment.Center, Foreground = Ui.Hint, Margin = new Thickness(4, 0, 8, 0) };
    readonly Dictionary<int, Grant> allowed = new();
    readonly Dictionary<int, TaskCompletionSource<Response>> waiting = new();
    readonly DispatcherTimer timer = new() { Interval = TimeSpan.FromMilliseconds(60) };
    readonly Layer layer;
    bool ready, paused, pausedGlobally = true, picking, busy, selecting, closing;
    bool selectionHotkey, pauseHotkey, focusHotkey, focusRequested;
    bool reconsider;
    int viewport;
    string? model;
    long epoch;
    volatile int revision;
    int counter, shortcut = 0x12;
    nint main, tracked, keyWindow;
    Native.Bounds bounds;
    long lastCheck, began, scanStarted, lastPrune;
    string lastTag = "", observedTag = "", battery = "auto";

    public Reader()
    {
        Title = "Yomu  ·  Japanese reader";
        Width = 1220; Height = 850; MinWidth = 720; MinHeight = 550;
        MaxWidth = SystemParameters.WorkArea.Width; MaxHeight = SystemParameters.WorkArea.Height;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Background = Ui.Paper;
        FontFamily = new FontFamily("Segoe UI");
        var dock = new DockPanel();
        Content = dock;
        var bar = new DockPanel { Background = Ui.Tint, LastChildFill = true };
        bar.Children.Add(Ui.Right(setup));
        bar.Children.Add(Ui.Right(pause));
        DockPanel.SetDock(inference, Dock.Right);
        bar.Children.Add(inference);
        status.Margin = new Thickness(16, 0, 8, 0); status.TextTrimming = TextTrimming.CharacterEllipsis;
        bar.Children.Add(status);
        DockPanel.SetDock(bar, Dock.Top);
        dock.Children.Add(bar);
        dock.Children.Add(browser);
        setup.IsEnabled = pause.IsEnabled = false;
        layer = new Layer(Act, () => { if (allowed.TryGetValue(Native.ProcessId(tracked), out var grant)) grant.Paused = true; Reset(); Summary(); },
            () => Post(new { type = "silence" }));
        pause.Click += (_, _) => Pause();
        setup.Click += (_, _) => Configure();
        SourceInitialized += (_, _) =>
        {
            main = new WindowInteropHelper(this).Handle;
            HwndSource.FromHwnd(main).AddHook(Events);
            // Only register these while a process has an active user grant.
        };
        Loaded += async (_, _) => await Start();
        StateChanged += (_, _) => UpdateMemoryTarget();
        Closed += (_, _) =>
        {
            closing = true; timer.Stop(); Reset(); ClearKeys();
            foreach (var pending in waiting.Values) pending.TrySetCanceled();
            browser.Dispose();
        };
        timer.Tick += (_, _) => Tick();
    }
    // Detect missing, mixed-version or damaged assets before the trusted
    // WebView gets access to a process grant. This is not a publisher signature.
    static bool VerifyReader(string folder)
    {
        try
        {
            using var manifest = JsonDocument.Parse(File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "reader.sha256.json")));
            var root = manifest.RootElement;
            if (root.GetProperty("version").GetString() != typeof(Reader).Assembly.GetName().Version?.ToString(3)) return false;
            var files = root.GetProperty("files");
            // Keep a fixed file list independent of the packaged manifest.
            foreach (string name in new[] {
                "index.html", "bridge.js", "yomu-extension.zip",
                "ocr/pdf.js", "ocr/pdf.worker.js", "ocr/read.js",
                "ocr/eng.bin", "ocr/chi_tra.bin", "wasm/wllama.wasm"
            })
            {
                using var contents = File.OpenRead(Path.Combine(folder, name));
                var digest = Convert.ToHexString(SHA256.HashData(contents));
                if (!digest.Equals(files.GetProperty(name).GetString(), StringComparison.OrdinalIgnoreCase)) return false;
            }
            return true;
        }
        catch { return false; }
    }
    async Task Start()
    {
        try
        {
            var folder = Path.Combine(AppContext.BaseDirectory, "reader");
            if (!await Task.Run(() => VerifyReader(folder)))
            {
                if (closing) return;
                MessageBox.Show(this, "The desktop reader files are missing, damaged or from another release. Extract the full archive into a new folder and try again.", "Yomu desktop");
                Close();
                return;
            }
            if (closing) return;
            var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Yomu", "WebView");
            var env = await CoreWebView2Environment.CreateAsync(null, data);
            await browser.EnsureCoreWebView2Async(env);
            var web = browser.CoreWebView2;
            web.Settings.AreHostObjectsAllowed = false;
            web.Settings.IsWebMessageEnabled = true;
            web.Settings.AreDevToolsEnabled = false;
            web.Settings.AreBrowserAcceleratorKeysEnabled = false;
            web.Settings.IsStatusBarEnabled = false;
            web.Settings.IsPasswordAutosaveEnabled = false;
            web.Settings.IsGeneralAutofillEnabled = false;
            web.FrameNavigationStarting += (_, e) => e.Cancel = true;
            web.SetVirtualHostNameToFolderMapping(Host, folder, CoreWebView2HostResourceAccessKind.DenyCors);
            web.NavigationStarting += (_, e) =>
            {
                if (e.Uri != Url) { e.Cancel = true; return; }
                ready = false; timer.Stop(); ClearKeys(); Reset();
            };
            web.NavigationCompleted += (_, e) => { if (!e.IsSuccess) status.Text = "Reader unavailable. Restart Yomu or open the portable reader."; };
            web.NewWindowRequested += (_, e) =>
            {
                e.Handled = true;
                if (e.IsUserInitiated && Uri.TryCreate(e.Uri, UriKind.Absolute, out var uri) &&
                    uri.Scheme == "https" && uri.Host == "huggingface.co" && uri.IsDefaultPort && uri.UserInfo.Length == 0)
                {
                    try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); }
                    catch { status.Text = "Open huggingface.co in your browser to review model terms."; }
                }
            };
            web.PermissionRequested += (_, e) =>
            {
                // Leave newer WebView permission types (e.g. local network
                // prompts for a user-enabled AI connector) at the browser default.
                if (e.PermissionKind != CoreWebView2PermissionKind.UnknownPermission)
                    e.State = CoreWebView2PermissionState.Deny;
            };
            web.WebMessageReceived += OnMessage;
            web.ProcessFailed += (_, e) =>
            {
                if (closing) return;
                ready = false; timer.Stop(); ClearKeys(); Reset();
                allowed.Clear(); layer.Forget("");
                setup.IsEnabled = pause.IsEnabled = false;
                if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
                {
                    status.Text = "Reader stopped. Reopening with app permissions off…";
                    Dispatcher.BeginInvoke(new Action(() =>
                    {
                        if (closing) return;
                        try { web.Reload(); }
                        catch { status.Text = "Browser stopped. Restart Yomu."; }
                    }));
                }
                else status.Text = "Browser stopped. Restart Yomu.";
            };
            web.Navigate(Url);
        }
        catch
        {
            status.Text = "Could not start the desktop reader.";
            MessageBox.Show(this, "Yomu needs the Microsoft Edge WebView2 Runtime and its bundled reader files. You can also open the separate portable reader in Chrome or Edge.", "Yomu");
            Close();
        }
    }
    void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (args.Source != Url || closing) return;
        try
        {
            using var data = JsonDocument.Parse(args.WebMessageAsJson);
            var e = data.RootElement;
            switch (e.GetProperty("type").GetString())
            {
                case "configure":
                    // A modal Win32 message loop must never nest inside a WebView2 callback.
                    Dispatcher.BeginInvoke(new Action(Configure)); break;
                case "status":
                    pausedGlobally = e.GetProperty("paused").GetBoolean();
                    model = e.TryGetProperty("model", out var local) ? local.GetString() switch
                    {
                        "qwen" => "Qwen",
                        "plamo" => "PLaMo 0.8B",
                        "plamo2" => "PLaMo 2B",
                        "hymt3" => "Hy-MT3 1.8B",
                        _ => null
                    } : null;
                    battery = e.TryGetProperty("battery", out var b) ? b.GetString() ?? "auto" : "auto";
                    shortcut = e.TryGetProperty("shortcut", out var k) ? k.GetString() switch { "Control" => 0x11, "Shift" => 0x10, _ => 0x12 } : 0x12;
                    layer.Dark = e.TryGetProperty("theme", out var t) && t.GetString() == "dark";
                    layer.Size = e.TryGetProperty("size", out var size) && size.TryGetInt32(out int pixels) ? Math.Clamp(pixels, 14, 36) : 19;
                    long erase = e.TryGetProperty("epoch", out var at) && at.TryGetInt64(out long n) ? n : 0;
                    if (epoch != erase) { epoch = erase; Reset(); layer.Forget(""); }
                    ready = true; setup.IsEnabled = pause.IsEnabled = true;
                    if (pausedGlobally) Reset(); else if (!layer.KeyboardOpen) Refresh();
                    Summary(); break;
                case "voice-error":
                    if (e.GetProperty("page").GetInt32() == viewport)
                        layer.VoiceError(e.GetProperty("unit").GetString(), e.GetProperty("key").GetString());
                    break;
                case "checks":
                    // A worker result can only request a fresh foreground UIA
                    // scan of the same viewport. It cannot create a marker.
                    if (e.GetProperty("page").GetInt32() == viewport && tracked != 0 &&
                        ready && !pausedGlobally && !paused && !layer.KeyboardOpen)
                    {
                        reconsider = true;
                        Progress(e.GetProperty("pending").GetInt32());
                    }
                    break;
                case "response":
                    var result = e.Deserialize<Response>(Json);
                    if (result != null && waiting.Remove(result.Request, out var tcs)) tcs.TrySetResult(result);
                    break;
            }
        }
        catch (JsonException) { Reset(); }
    }

    void Post(object message)
    {
        if (ready && !closing) browser.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(message, Json));
    }
    async Task<Response> Ask(string type, string unit, string text = "", bool lowPower = false, string key = "", string command = "", Profile? profile = null, Placement[]? placements = null)
    {
        var id = ++counter;
        var response = new TaskCompletionSource<Response>(TaskCreationOptions.RunContinuationsAsynchronously);
        waiting.Add(id, response);
        try
        {
            Post(new { type, request = id, page = viewport, unit, text, battery = lowPower, key, command, profile, placements });
            return await response.Task.WaitAsync(TimeSpan.FromSeconds(2));
        }
        finally { waiting.Remove(id); }
    }
    async Task<Response> Act(Anchor item, string action)
    {
        try
        {
            bool keyboard = layer.KeyboardOpen;
            if (!ready || pausedGlobally || paused || tracked == 0 || !allowed.TryGetValue(Native.ProcessId(tracked), out var app)
                || !app.Automatic || !item.Unit.StartsWith(app.Scope, StringComparison.Ordinal)
                || (keyboard ? !layer.CanActOn(item) || !app.Owns(tracked) : !app.Current(tracked)))
                return new Response(0, Error: "Passage no longer active.");
            var reply = await Ask("action", item.Unit, text: action == "reject" ? item.Paragraph : "", key: item.Word.Key, command: action);
            if (!keyboard && tracked != 0 && action == "explain") Progress(reply.Pending);
            if (!keyboard && reply.Error == null && action is "master" or "reject" or "undo") Refresh();
            return reply;
        }
        catch { return new Response(0, Error: "Could not update this item. Try again."); }
    }

    void ClearKeys()
    {
        if (selectionHotkey) Native.UnregisterHotKey(main, SelectionKey);
        if (pauseHotkey) Native.UnregisterHotKey(main, PauseKey);
        if (focusHotkey) Native.UnregisterHotKey(main, FocusKey);
        selectionHotkey = pauseHotkey = focusHotkey = focusRequested = false;
        keyWindow = 0;
    }

    // Register shortcuts only while an explicitly approved process is active.
    // This leaves Ctrl+Shift+J and Ctrl+Shift+P available in browsers and IDEs.
    void SyncKeys(nint hwnd, Grant? grant)
    {
        bool focusAllowed = !paused && tracked == hwnd && grant?.Automatic == true && layer.HasMarkers;
        if (keyWindow == hwnd && focusAllowed == focusRequested && grant?.Current(hwnd) == true) return;
        ClearKeys();
        if (grant == null || !grant.Current(hwnd) || pausedGlobally || picking) return;
        keyWindow = hwnd;
        focusRequested = focusAllowed;
        if (!paused) selectionHotkey = Native.RegisterHotKey(main, SelectionKey, 0x4006, 0x4A);
        pauseHotkey = Native.RegisterHotKey(main, PauseKey, 0x4006, 0x50);
        if (focusAllowed) focusHotkey = Native.RegisterHotKey(main, FocusKey, 0x4006, 0x4B);
        if (!pauseHotkey || (!paused && (!selectionHotkey || (focusAllowed && !focusHotkey)))) status.Text = "One or more shortcuts are in use. Check other apps.";
    }
    void UpdateMemoryTarget()
    {
        if (!ready || closing) return;
        // Minimized windows can still be serving overlays and hotkeys.
        // Avoid paging out the engine while another app is reading.
        bool idle = WindowState == WindowState.Minimized &&
            (paused || pausedGlobally || !allowed.Values.Any(app => !app.Paused));
        try
        {
            browser.CoreWebView2.MemoryUsageTargetLevel = idle
                ? CoreWebView2MemoryUsageTargetLevel.Low : CoreWebView2MemoryUsageTargetLevel.Normal;
        }
        catch (NotImplementedException) { } // Older WebView2 runtimes
        catch (InvalidOperationException) { } // Renderer shutting down
        catch (System.Runtime.InteropServices.COMException) { }
    }
    void Summary()
    {
        ClearKeys();
        pause.Content = paused ? "Resume desktop" : "Pause desktop";
        pause.IsEnabled = ready && !pausedGlobally;
        int count = allowed.Values.Count(a => !a.Paused);
        // With no grants there is no foreground window or shortcut to check.
        // Paused processes still need occasional expiry checks.
        timer.Interval = TimeSpan.FromMilliseconds(pausedGlobally || count == 0 ? 2000 : 60);
        timer.IsEnabled = ready && !closing && allowed.Count != 0;
        UpdateMemoryTarget();
        status.Text = pausedGlobally ? "Paused everywhere. Resume in Settings → Apps & sites." :
            paused ? "Desktop access paused" : count == 0 ? "Desktop access off  ·  Add a trusted reading app to begin." :
            $"{count} enabled  ·  Ctrl+Shift+J  Selection  ·  Ctrl+Shift+K  Highlights  ·  Ctrl+Shift+P  Pause";
        status.ToolTip = status.Text;
    }
    void Pause() { paused = !paused; Reset(); Summary(); }
    nint Events(nint hwnd, int msg, nint key, nint flags, ref bool handled)
    {
        if (msg != 0x0312) return 0;
        if (keyWindow != Native.GetForegroundWindow()) return 0;
        if (key == PauseKey) { handled = true; Pause(); }
        if (key == SelectionKey) { handled = true; ReadSelection(); }
        if (key == FocusKey && focusHotkey && ready && !paused && !pausedGlobally && layer.HasMarkers &&
            keyWindow == tracked && allowed.TryGetValue(Native.ProcessId(tracked), out var app) && app.Current(tracked) && app.Automatic)
        {
            handled = true;
            // Discard any pending UIA scan and stop all host shortcuts before
            // activating a focusable keyboard surface for the existing markers.
            revision++;
            InvalidateViewport();
            ClearKeys();
            try { layer.FocusMarkers(Reset); } catch { Reset(); }
        }
        return 0;
    }
    async void ReadSelection()
    {
        if (!ready || paused || pausedGlobally || picking || selecting) return;
        var hwnd = Native.GetForegroundWindow();
        if (!allowed.TryGetValue(Native.ProcessId(hwnd), out var grant) || !grant.Current(hwnd)) return;
        selecting = true; Reset(); int ticket = revision;
        try
        {
            var text = await Task.Run(() => Surface.Selection(grant, hwnd, () => revision != ticket)).WaitAsync(TimeSpan.FromSeconds(2));
            if (ticket != revision || !grant.Current(hwnd) || closing || paused || pausedGlobally) return;
            if (text == null)
            {
                layer.Notice("No safe read-only selection found. Use New text in Yomu.");
                return;
            }
            Post(new { type = "selection", text });
            WindowState = WindowState.Normal; Show(); Activate();
        }
        catch { if (grant.Current(hwnd)) layer.Notice("Selection unavailable. Paste ordinary text in Yomu."); }
        finally { if (revision == ticket) revision++; selecting = false; }
    }

    async void Configure()
    {
        if (picking || !ready || closing) return;
        picking = true; Reset(); ClearKeys();
        var before = allowed.Values.Select(g => g.Scope).ToHashSet();
        try
        {
            while (!closing)
            {
                var panel = new AccessDialog(this, allowed);
                panel.ShowDialog();
                if (!panel.Pick) break;
                for (int seconds = 5; seconds > 0; seconds--)
                {
                    status.Text = $"Switch to a trusted reading app now  ·  {seconds} s";
                    await Task.Delay(1000);
                    if (closing) return;
                }
                Grant? app = null;
                try { app = Surface.Identify(Native.GetForegroundWindow()); } catch { }
                Activate();
                if (app == null)
                {
                    MessageBox.Show(this, "That app is unavailable, protected or a browser. For web pages, use the Yomu browser extension.", "Choose another app");
                    continue;
                }
                var dialog = new Consent(this, app);
                if (dialog.ShowDialog() == true) allowed[app.Pid] = app;
            }
            // App permissions only last for this Yomu session. Revoke cached
            // paragraph IDs when permissions change, never erase learning history.
            before.ExceptWith(allowed.Values.Select(g => g.Scope));
            Forget(before.ToArray());
        }
        finally { picking = false; if (!closing) Summary(); }
    }

    void Forget(string[] revoked)
    {
        if (revoked.Length == 0) return;
        foreach (var scope in revoked) layer.Forget(scope);
        Post(new { type = "discard", revoked });
    }
    void Reset()
    {
        tracked = 0; Refresh(); layer.DismissNotice();
    }
    void Progress(int pending)
    {
        inference.Text = model == null || pausedGlobally || paused ? "" :
            battery == "on" || (battery == "auto" && Native.SavingPower()) ? "Battery saver · Dictionary" :
            pending > 0 ? $"{model} · Checking {pending} locally" : $"{model} · Local checks enabled";
    }
    void InvalidateViewport()
    {
        reconsider = false;
        Progress(0);
        Post(new { type = "viewport", page = ++viewport, units = Array.Empty<string>() });
    }
    void Refresh() { revision++; InvalidateViewport(); lastTag = observedTag = ""; lastCheck = 0; layer.Clear(); }
    void Tick()
    {
        if (!ready || selecting || picking || closing || allowed.Count == 0) return;
        if (Environment.TickCount64 - lastPrune > 2000)
        {
            lastPrune = Environment.TickCount64;
            var expired = allowed.Values.Where(g => !g.Alive()).ToArray();
            if (expired.Length > 0)
            {
                foreach (var app in expired) allowed.Remove(app.Pid);
                if (!allowed.ContainsKey(Native.ProcessId(tracked))) Reset();
                Forget(expired.Select(g => g.Scope).ToArray());
                Summary();
            }
        }
        if (pausedGlobally || allowed.Count == 0) return;
        if (layer.KeyboardOpen)
        {
            // The keyboard window owns focus. Check only process identity and
            // window bounds until the user leaves it, never read background text.
            if (!layer.KeyboardActive || paused || !allowed.TryGetValue(Native.ProcessId(tracked), out var source)
                || !source.Owns(tracked) || !Native.GetWindowRect(tracked, out var box) || !box.Equals(bounds)) Reset();
            return;
        }
        var hwnd = Native.GetForegroundWindow();
        allowed.TryGetValue(Native.ProcessId(hwnd), out var grant);
        SyncKeys(hwnd, grant);
        if (paused || grant == null || !grant.Automatic || !grant.Current(hwnd))
        {
            if (tracked != 0) Reset();
            return;
        }
        if (!Native.GetWindowRect(hwnd, out var now)) { Reset(); return; }
        long time = Environment.TickCount64;
        if (hwnd != tracked || !now.Equals(bounds))
        {
            Reset(); tracked = hwnd; bounds = now; began = time;
            return;
        }
        bool reveal = Native.GetAsyncKeyState(shortcut) < 0;
        if (reveal != layer.Held)
        {
            // The user can scroll or select underneath a held reveal. Stop
            // inference now and verify the visible ranges again on release.
            if (reveal) { revision++; InvalidateViewport(); }
            else { layer.Clear(); lastTag = ""; lastCheck = 0; }
            layer.Hold(reveal);
        }
        if (layer.Open && Native.GetAsyncKeyState(0x1B) < 0) layer.CloseCard();
        bool saver = battery == "on" || (battery == "auto" && Native.SavingPower());
        if (busy && time - scanStarted > 1000 && layer.HasMarkers) Refresh();
        if (!busy && !layer.Held && time - began > 220 && time - lastCheck >= (saver ? 600 : 250))
        {
            lastCheck = scanStarted = time;
            Scan(grant, hwnd, revision, saver);
        }
    }
    bool Current(Grant grant, nint hwnd, int ticket) => ticket == revision && !paused && !pausedGlobally && !closing
        && tracked == hwnd && grant.Current(hwnd) && Native.GetWindowRect(hwnd, out var rect) && rect.Equals(bounds);

    // UI Automation is queried on a background MTA, never on the WPF dispatcher.
    // At most one scan is in flight. A slow UIA provider cannot pile up tasks.
    async void Scan(Grant grant, nint hwnd, int ticket, bool saver)
    {
        busy = true;
        try
        {
            var page = await Task.Run(() => Surface.Inspect(grant, hwnd, () => revision != ticket));
            if (!Current(grant, hwnd, ticket)) return;
            if (page == null) { if (observedTag != "") Refresh(); return; }
            string tag = page.Tag + ":" + saver;
            if (lastTag == tag && (!reconsider || layer.Interacting)) return;
            // Require two consecutive snapshots at the same text and coordinates.
            // Clear previous markers immediately, including pending hover counts.
            if (observedTag != tag)
            {
                InvalidateViewport();
                observedTag = tag; lastTag = ""; layer.Clear();
                return;
            }
            // Recheck the user grant and source coordinates on completion.
            // Existing windows would otherwise intercept UIA hit testing.
            if (lastTag == tag) { lastTag = ""; layer.Clear(); }
            reconsider = false;
            Post(new { type = "viewport", page = viewport, units = page.Slices.Select(s => s.Unit).ToArray() });
            var parts = new List<(Slice, Word[])>();
            var analyses = new Dictionary<string, int>();
            var needsCheck = new HashSet<string>();
            foreach (var slice in page.Slices)
            {
                if (!Current(grant, hwnd, ticket)) return;
                var response = await Ask("analyze", slice.Unit, slice.Text, saver, profile: grant.Profile);
                if (!Current(grant, hwnd, ticket)) return;
                Progress(response.Pending);
                analyses[slice.Unit] = response.Request;
                if (response.Candidates != null)
                {
                    needsCheck.Add(slice.Unit);
                    if (response.Candidates.Length > 0) parts.Add((slice, response.Candidates));
                }
                else if (response.Words?.Length > 0) parts.Add((slice, response.Words));
            }
            if (!Current(grant, hwnd, ticket)) return;
            var anchors = await Task.Run(() => Surface.Place(page, parts, () => revision != ticket));
            if (!Current(grant, hwnd, ticket) || Environment.TickCount64 - scanStarted > 1200) return;
            if (layer.Held) return;
            if (needsCheck.Count != 0)
            {
                // Send one batch of hit-tested occurrences, including empty
                // lists to cancel jobs for previously visible, now clipped spans.
                var placements = needsCheck.Select(unit => new Placement(unit, analyses[unit],
                    anchors.Where(a => a.Unit == unit).Select(a => a.Word.Key).ToArray())).ToArray();
                var verified = await Ask("placeable", "", placements: placements);
                if (!Current(grant, hwnd, ticket) || layer.Held || Environment.TickCount64 - scanStarted > 1200) return;
                Progress(verified.Pending);
                var allowed = (verified.Approved ?? []).ToHashSet();
                anchors.RemoveAll(a => needsCheck.Contains(a.Unit) && !allowed.Contains(new Approval(a.Unit, a.Word.Key)));
            }
            var visible = layer.Draw(anchors).Select(a => new { unit = a.Unit, key = a.Word.Key, analysis = analyses[a.Unit] }).ToArray();
            if (!Current(grant, hwnd, ticket)) { layer.Clear(); return; }
            if (visible.Length > 0) Post(new { type = "shown", page = viewport, visible });
            lastTag = tag;
        }
        catch { if (ticket == revision) Refresh(); }
        finally { busy = false; }
    }
}

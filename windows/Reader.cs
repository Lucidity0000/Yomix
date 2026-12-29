using System.Diagnostics;
using System.IO;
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
        var app = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
        var reader = new Reader();
        app.Run(reader);
    }

    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    const string Host = "yomu.local", Url = "https://yomu.local/index.html";
    const int SelectionKey = 0x1111, PauseKey = 0x1112;
    readonly WebView2 browser = new();
    readonly TextBlock status = new() { VerticalAlignment = VerticalAlignment.Center, Text = "Opening offline reader…", Foreground = Ui.Ink };
    readonly Button pause = Ui.Button("Pause desktop");
    readonly Button setup = Ui.Button("Desktop access", true);
    readonly Dictionary<int, Grant> allowed = new();
    readonly Dictionary<int, TaskCompletionSource<Response>> waiting = new();
    readonly DispatcherTimer timer = new() { Interval = TimeSpan.FromMilliseconds(60) };
    readonly Layer layer;
    bool ready, paused, pausedGlobally = true, picking, busy, selecting, closing;
    bool selectionHotkey, pauseHotkey;
    volatile int revision;
    int counter, shortcut = 0x12;
    nint main, tracked, keyWindow;
    Native.Bounds bounds;
    long lastCheck, began, scanStarted;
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
        status.Margin = new Thickness(16, 0, 8, 0); status.TextTrimming = TextTrimming.CharacterEllipsis;
        bar.Children.Add(status);
        DockPanel.SetDock(bar, Dock.Top);
        dock.Children.Add(bar);
        dock.Children.Add(browser);
        setup.IsEnabled = pause.IsEnabled = false;
        layer = new Layer(Act, () => { if (allowed.TryGetValue(Native.ProcessId(tracked), out var grant)) grant.Paused = true; Reset(); Summary(); });
        pause.Click += (_, _) => Pause();
        setup.Click += (_, _) => Configure();
        SourceInitialized += (_, _) =>
        {
            main = new WindowInteropHelper(this).Handle;
            HwndSource.FromHwnd(main).AddHook(Events);
            // Only register these while a process has an active user grant.
        };
        Loaded += async (_, _) => await Start();
        Closed += (_, _) =>
        {
            closing = true; timer.Stop(); Reset(); ClearKeys();
            foreach (var pending in waiting.Values) pending.TrySetCanceled();
            browser.Dispose();
        };
        timer.Tick += (_, _) => Tick();
    }
    async Task Start()
    {
        try
        {
            var folder = Path.Combine(AppContext.BaseDirectory, "reader");
            if (!File.Exists(Path.Combine(folder, "index.html"))) throw new FileNotFoundException();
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
            web.SetVirtualHostNameToFolderMapping(Host, folder, CoreWebView2HostResourceAccessKind.DenyCors);
            web.NavigationStarting += (_, e) =>
            {
                if (e.Uri != Url) { e.Cancel = true; return; }
                ready = false; ClearKeys(); Reset();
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
            web.ProcessFailed += (_, _) => { ready = false; ClearKeys(); Reset(); status.Text = "Browser stopped. Restart Yomu."; };
            web.Navigate(Url);
            timer.Start();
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
                    battery = e.TryGetProperty("battery", out var b) ? b.GetString() ?? "auto" : "auto";
                    shortcut = e.TryGetProperty("shortcut", out var k) ? k.GetString() switch { "Control" => 0x11, "Shift" => 0x10, _ => 0x12 } : 0x12;
                    layer.Dark = e.TryGetProperty("theme", out var t) && t.GetString() == "dark";
                    ready = true; setup.IsEnabled = pause.IsEnabled = true;
                    if (pausedGlobally) Reset(); else Refresh(); Summary(); break;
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
    async Task<Response> Ask(string type, string unit, string text = "", bool lowPower = false, string key = "", string command = "", Profile? profile = null)
    {
        var id = ++counter;
        var response = new TaskCompletionSource<Response>(TaskCreationOptions.RunContinuationsAsynchronously);
        waiting.Add(id, response);
        try
        {
            Post(new { type, request = id, unit, text, battery = lowPower, key, command, profile });
            return await response.Task.WaitAsync(TimeSpan.FromSeconds(2));
        }
        finally { waiting.Remove(id); }
    }
    async Task<Response> Act(Anchor item, string action)
    {
        try
        {
            if (!ready || pausedGlobally || paused || tracked == 0 || !allowed.TryGetValue(Native.ProcessId(tracked), out var app) || !app.Current(tracked))
                return new Response(0, Error: "Passage no longer active.");
            var reply = await Ask("action", item.Unit, text: action == "reject" ? item.Paragraph : "", key: item.Word.Key, command: action);
            if (reply.Error == null && action != "explain") Refresh();
            return reply;
        }
        catch { return new Response(0, Error: "Could not update this item. Try again."); }
    }

    void ClearKeys()
    {
        if (selectionHotkey) Native.UnregisterHotKey(main, SelectionKey);
        if (pauseHotkey) Native.UnregisterHotKey(main, PauseKey);
        selectionHotkey = pauseHotkey = false;
        keyWindow = 0;
    }

    // Register shortcuts only while an explicitly approved process is active.
    // This leaves Ctrl+Shift+J and Ctrl+Shift+P available in browsers and IDEs.
    void SyncKeys(nint hwnd, Grant? grant)
    {
        if (keyWindow == hwnd) return;
        ClearKeys();
        if (grant == null || !grant.Current(hwnd) || pausedGlobally || picking) return;
        keyWindow = hwnd;
        if (!paused) selectionHotkey = Native.RegisterHotKey(main, SelectionKey, 0x4006, 0x4A);
        pauseHotkey = Native.RegisterHotKey(main, PauseKey, 0x4006, 0x50);
        if (!paused && (!selectionHotkey || !pauseHotkey)) status.Text = "One or more shortcuts are in use. Check other apps.";
    }
    void Summary()
    {
        ClearKeys();
        pause.Content = paused ? "Resume desktop" : "Pause desktop";
        int count = allowed.Values.Count(a => !a.Paused);
        status.Text = pausedGlobally ? "Paused everywhere. Resume in Settings → Apps & sites." :
            paused ? "Desktop access paused" : count == 0 ? "Desktop access off  ·  Add a trusted reading app to begin." :
            $"{count} enabled  ·  Ctrl+Shift+J  Read selection  ·  Ctrl+Shift+P  Pause";
        status.ToolTip = status.Text;
    }
    void Pause() { paused = !paused; Reset(); Summary(); }
    nint Events(nint hwnd, int msg, nint key, nint flags, ref bool handled)
    {
        if (msg != 0x0312) return 0;
        if (keyWindow != Native.GetForegroundWindow()) return 0;
        if (key == PauseKey) { handled = true; Pause(); }
        if (key == SelectionKey) { handled = true; ReadSelection(); }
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
            Post(new { type = "discard" });
        }
        finally { picking = false; if (!closing) Summary(); }
    }

    void Reset()
    {
        tracked = 0; Refresh(); layer.DismissNotice();
    }
    void Refresh() { revision++; lastTag = observedTag = ""; lastCheck = 0; layer.Clear(); }
    void Tick()
    {
        if (!ready || pausedGlobally || selecting || picking || closing || allowed.Count == 0) return;
        var hwnd = Native.GetForegroundWindow();
        allowed.TryGetValue(Native.ProcessId(hwnd), out var grant);
        SyncKeys(hwnd, grant);
        if (paused || grant == null || grant.Paused || !grant.Automatic || hwnd == 0)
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
        layer.Hold(Native.GetAsyncKeyState(shortcut) < 0);
        if (layer.Open && Native.GetAsyncKeyState(0x1B) < 0) layer.CloseCard();
        bool saver = battery == "on" || (battery == "auto" && Native.SavingPower());
        if (busy && time - scanStarted > 1000 && layer.HasMarkers) Refresh();
        if (!busy && time - began > 220 && time - lastCheck >= (saver ? 600 : 250))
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
            if (lastTag == tag) return;
            // Require two consecutive snapshots at the same text and coordinates.
            // Clear previous markers immediately, including pending hover counts.
            if (observedTag != tag)
            {
                observedTag = tag; lastTag = ""; layer.Clear();
                return;
            }
            var parts = new List<(Slice, Word[])>();
            foreach (var slice in page.Slices)
            {
                if (!Current(grant, hwnd, ticket)) return;
                var response = await Ask("analyze", slice.Unit, slice.Text, saver, profile: grant.Profile);
                if (response.Words?.Length > 0) parts.Add((slice, response.Words));
            }
            if (!Current(grant, hwnd, ticket)) return;
            var anchors = await Task.Run(() => Surface.Place(page, parts, () => revision != ticket));
            if (!Current(grant, hwnd, ticket) || Environment.TickCount64 - scanStarted > 1200) return;
            lastTag = tag;
            layer.Draw(anchors);
        }
        catch { if (ticket == revision) Refresh(); }
        finally { busy = false; }
    }
}

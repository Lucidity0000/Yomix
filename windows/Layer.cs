using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;

namespace Yomu;

// Each replacement occupies only its own verified screen rectangle. Never
// intercept a whole desktop, activate the target, or send input to the source.
internal sealed class Float : Window
{
    [StructLayout(LayoutKind.Sequential)]
    struct PointPx { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)]
    struct Screen { public int Size; public Native.Bounds Monitor, Work; public int Flags; }
    [DllImport("user32.dll")] static extern nint MonitorFromPoint(PointPx point, uint flags);
    [DllImport("user32.dll", EntryPoint = "GetMonitorInfoW")] static extern bool GetMonitorInfo(nint monitor, ref Screen screen);

    internal Float(UIElement content, bool keyboard = false)
    {
        Title = "Yomu";
        Content = content; WindowStyle = WindowStyle.None; ResizeMode = ResizeMode.NoResize;
        FontFamily = new FontFamily("Segoe UI");
        ShowActivated = keyboard; Topmost = true; ShowInTaskbar = false; AllowsTransparency = true;
        Background = Brushes.Transparent; WindowStartupLocation = WindowStartupLocation.Manual;
        Focusable = keyboard; SizeToContent = SizeToContent.WidthAndHeight;
        SourceInitialized += (_, _) =>
        {
            var handle = new WindowInteropHelper(this).Handle;
            Native.SetStyle(handle, -20, Native.GetStyle(handle, -20) | (keyboard ? 0x80 : 0x08000080)); // tool window, no focus unless explicitly requested
        };
    }
    // UIA returns physical screen pixels. Place before revealing the window
    // so WPF resolves the target monitor's scale, including negative origins.
    internal void Place(Rect anchor, bool marker = false)
    {
        Opacity = 0; Show();
        var handle = new WindowInteropHelper(this).Handle;
        int x = (int)Math.Round(anchor.X), y = (int)Math.Round(anchor.Y);
        Native.SetWindowPos(handle, -1, x, y, 0, 0, 0x11);
        if (marker)
        {
            SizeToContent = SizeToContent.Manual;
            Native.SetWindowPos(handle, -1, x, y, (int)Math.Ceiling(anchor.Width), (int)Math.Ceiling(anchor.Height), 0x10);
        }
        else
        {
            UpdateLayout();
            var dpi = VisualTreeHelper.GetDpi(this);
            int w = (int)Math.Ceiling(ActualWidth * dpi.DpiScaleX), h = (int)Math.Ceiling(ActualHeight * dpi.DpiScaleY);
            var info = new Screen { Size = Marshal.SizeOf<Screen>() };
            var monitor = MonitorFromPoint(new PointPx { X = x, Y = y }, 2);
            if (GetMonitorInfo(monitor, ref info))
            {
                x = (int)(anchor.X + anchor.Width / 2 - w / 2);
                x = Math.Max(info.Work.Left + 8, Math.Min(x, info.Work.Right - w - 8));
                y = (int)anchor.Bottom + 7 + h > info.Work.Bottom - 8 ? (int)anchor.Top - 7 - h : (int)anchor.Bottom + 7;
                y = Math.Max(info.Work.Top + 8, y);
            }
            Native.SetWindowPos(handle, -1, x, y, w, h, 0x10);
        }
        Opacity = 1;
    }
}

internal sealed partial class Layer(Func<Anchor, string, Task<Response>> act, Action pause, Action silence)
{
    sealed class Marker(Anchor data, Float window, Border panel)
    {
        internal readonly Anchor Data = data;
        internal bool Saved = data.Word.Saved;
        internal double Speed = data.Word.Speed;
        internal readonly Float Window = window;
        internal readonly Border Panel = panel;
    }
    readonly List<Marker> markers = [];
    readonly HashSet<string> flipped = [];
    readonly DispatcherTimer preview = new() { Interval = TimeSpan.FromMilliseconds(220) };
    readonly DispatcherTimer dwell = new() { Interval = TimeSpan.FromSeconds(1) };
    readonly DispatcherTimer leaving = new() { Interval = TimeSpan.FromMilliseconds(130) };
    readonly DispatcherTimer expiry = new() { Interval = TimeSpan.FromSeconds(7) };
    Marker? active;
    Float? card, notice;
    bool pinned, held, counted, initialized;
    internal bool Dark;
    internal int Size = 19;
    internal bool Held => held;
    internal void Forget(string prefix) => flipped.RemoveWhere(v => v.StartsWith(prefix, StringComparison.Ordinal));
    internal bool HasMarkers => markers.Count > 0;
    internal bool Interacting => active != null || held || KeyboardOpen || markers.Any(m => m.Window.IsMouseOver);
    internal bool Open => card != null;
    Brush Paper => Dark ? Ui.Night : Ui.Paper;
    Brush Ink => Dark ? Ui.Paper : Ui.Ink;
    Brush Accent => Dark ? Ui.Color(0xa1c2ff) : Ui.Blue;
    static string Key(Marker m) => m.Data.Unit + "~" + m.Data.Word.Key;
    static bool Inside(Marker? m, Float? popup) => m?.Window.IsMouseOver == true || popup?.IsMouseOver == true;

    void Setup()
    {
        initialized = true;
        preview.Tick += (_, _) =>
        {
            preview.Stop();
            if (active != null && active.Window.IsMouseOver && !held && !pinned)
            {
                ShowCard(active, true); dwell.Start();
            }
        };
        dwell.Tick += async (_, _) =>
        {
            dwell.Stop();
            if (active != null && !pinned && !held && !counted && Inside(active, card)) await Count(active);
        };
        leaving.Tick += (_, _) =>
        {
            leaving.Stop();
            if (!pinned && !Inside(active, card)) CloseCard();
        };
        expiry.Tick += (_, _) => DismissNotice();
    }
    internal void Clear()
    {
        StopKeyboard(); CloseCard();
        foreach (var m in markers) m.Window.Close();
        markers.Clear();
    }
    internal void CloseCard()
    {
        preview.Stop(); dwell.Stop(); leaving.Stop();
        EndTools();
        active = null; pinned = counted = false;
        var old = card; card = null; old?.Close();
    }
    internal void DismissNotice()
    {
        expiry.Stop(); notice?.Close(); notice = null;
    }
    void Paint(Marker m)
    {
        // Nearly transparent background keeps the exact host text visible
        // while retaining a second click target for this same occurrence.
        bool original = held || (m.Data.Word.Original != flipped.Contains(Key(m)));
        m.Panel.Background = original ? new SolidColorBrush(System.Windows.Media.Color.FromArgb(1, 0, 0, 0)) : Dark ? Ui.Night : Ui.Tint;
        m.Panel.BorderBrush = held ? Brushes.Transparent : Accent;
        m.Panel.Child.Visibility = original ? Visibility.Hidden : Visibility.Visible;
        AutomationProperties.SetName(m.Panel, original ? m.Data.Original : m.Data.Word.Ja);
    }
    internal void Hold(bool value)
    {
        if (value == held) return;
        held = value;
        if (value) CloseCard();
        foreach (var m in markers)
        {
            Paint(m);
            // Remove the entire hit target while revealing. This also permits
            // native selection and copying from underneath a replacement.
            if (held) m.Window.Hide(); else m.Window.Show();
        }
    }
    internal IEnumerable<Anchor> Draw(IEnumerable<Anchor> items)
    {
        if (!initialized) Setup();
        var visible = new List<Anchor>();
        foreach (var item in items)
        {
            var label = new TextBlock { Text = item.Word.Ja, FontSize = Size, Foreground = Accent, FontWeight = FontWeights.SemiBold };
            var panel = new Border
            {
                BorderThickness = new Thickness(0, 0, 0, 1.5),
                Cursor = Cursors.Hand,
                Child = new Viewbox { Child = label, Stretch = Stretch.Uniform, StretchDirection = StretchDirection.DownOnly }
            };
            var window = new Float(panel);
            var m = new Marker(item, window, panel);
            panel.MouseEnter += (_, _) =>
            {
                if (pinned || held || keyboard != null || m.Data.Word.Original && !flipped.Contains(Key(m))) return;
                leaving.Stop();
                if (active == m && card != null) return;
                CloseCard(); active = m; preview.Start();
            };
            panel.MouseLeave += (_, _) =>
            {
                if (active != m || pinned) return;
                preview.Stop();
                if (card == null) CloseCard(); else leaving.Start();
            };
            panel.MouseLeftButtonUp += (_, e) =>
            {
                e.Handled = true;
                if (held) return;
                bool previewCounted = active == m && counted;
                CloseCard(); active = m; pinned = true; counted = previewCounted;
                if (!flipped.Add(Key(m))) flipped.Remove(Key(m));
                Paint(m); ShowCard(m, false);
            };
            markers.Add(m);
            Paint(m);
            window.Place(item.Bounds, true);
            var box = item.Bounds;
            if (held || !window.IsVisible || !Native.GetWindowRect(new WindowInteropHelper(window).Handle, out var placed)
                || Math.Abs(placed.Left - box.Left) > 1 || Math.Abs(placed.Top - box.Top) > 1
                || Math.Abs(placed.Right - box.Right) > 1.5 || Math.Abs(placed.Bottom - box.Bottom) > 1.5)
            {
                markers.Remove(m); window.Close();
                continue;
            }
            visible.Add(item);
        }
        return visible;
    }

    async Task Count(Marker m)
    {
        if (counted) return;
        counted = true;
        var result = await act(m.Data, "explain");
        if (result.Error != null && active == m) { counted = false; Notice(result.Error, m.Data); }
    }

    Button Command(string label, Action? action = null, bool primary = false)
    {
        var button = Ui.Button(label, primary);
        button.Padding = new Thickness(9, 5, 9, 5); button.Margin = new Thickness(2, 3, 4, 3); button.Focusable = false;
        if (action != null) button.Click += (_, _) => action();
        return button;
    }
    Float Panel(UIElement body)
    {
        var panel = new Border
        {
            Background = Paper,
            BorderBrush = Ui.Color(0xb9c7df),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(10),
            Padding = new Thickness(12, 9, 12, 9),
            Child = body
        };
        return new Float(panel);
    }
    void ShowCard(Marker m, bool full)
    {
        preview.Stop(); dwell.Stop(); leaving.Stop();
        EndTools();
        card?.Close();
        var body = new StackPanel();
        if (full)
        {
            body.Width = Math.Clamp(SystemParameters.WorkArea.Width - 70, 240, 350);
            Explanation(body, m);
        }
        var buttons = new WrapPanel { Width = full ? body.Width : Math.Clamp(SystemParameters.WorkArea.Width - 70, 240, 310) };
        if (!full || !pinned) buttons.Children.Add(Command("Explain", async () =>
        {
            pinned = true; ShowCard(m, true); await Count(m);
        }, true));
        buttons.Children.Add(SaveButton(m));
        buttons.Children.Add(Command("Too easy", () => _ = Modify(m, "master")));
        buttons.Children.Add(Command("Doesn’t fit here", () => _ = Modify(m, "reject")));
        buttons.Children.Add(Command("Pause app", pause));
        buttons.Children.Add(Command("Close", CloseCard));
        body.Children.Add(buttons);
        card = Panel(new ScrollViewer {
            Content = body, MaxHeight = Math.Max(180, SystemParameters.WorkArea.Height - 85),
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto
        });
        card.MouseEnter += (_, _) => leaving.Stop();
        card.MouseLeave += (_, _) => { if (!pinned) leaving.Start(); };
        card.Place(m.Data.Bounds);
    }
    async Task Modify(Marker m, string command)
    {
        var reply = await act(m.Data, command);
        if (reply.Error != null) { if (active == m) Notice(reply.Error, m.Data); return; }
        if (reply.Notice != null) Notice(reply.Notice, m.Data, reply.Undo);
    }
    internal void Notice(string message, Anchor? anchor = null, bool undo = false)
    {
        if (!initialized) Setup();
        DismissNotice();
        var body = new StackPanel { Orientation = Orientation.Horizontal };
        var text = Ui.Text(message, 14, true, Ink);
        text.VerticalAlignment = VerticalAlignment.Center; text.MaxWidth = 275;
        body.Children.Add(text);
        if (undo && anchor != null) body.Children.Add(Command("Undo", async () =>
        {
            var result = await act(anchor, "undo");
            if (result.Error != null) Notice(result.Error, anchor, true); else DismissNotice();
        }, true));
        notice = Panel(body);
        var area = SystemParameters.WorkArea;
        notice.Place(anchor?.Bounds ?? new Rect(area.Width / 2, area.Height - 110, 1, 1));
        expiry.Start();
    }
}

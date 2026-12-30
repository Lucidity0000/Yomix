using System.Windows;
using System.Windows.Automation;
using System.Windows.Automation.Peers;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Threading;

namespace Yomu;

// Ctrl+Shift+K moves keyboard focus into a Yomu-owned floating window. The
// source app receives no key events from Yomu. All actions refer to an existing
// on-screen marker. No host document is queried while Yomu has keyboard focus.
internal sealed partial class Layer
{
    Float? keyboard;
    Marker? keyboardTarget;
    readonly DispatcherTimer undoTimeout = new() { Interval = TimeSpan.FromSeconds(7) };

    internal bool KeyboardOpen => keyboard != null;
    internal bool KeyboardActive => keyboard is { IsActive: true } && new WindowInteropHelper(keyboard).Handle == Native.GetForegroundWindow();
    internal bool CanActOn(Anchor data) => KeyboardActive && ReferenceEquals(keyboardTarget?.Data, data);

    void StopKeyboard()
    {
        undoTimeout.Stop();
        var old = keyboard;
        keyboardTarget = null;
        keyboard = null;
        old?.Close();
    }

    internal void FocusMarkers(Action finish)
    {
        if (markers.Count == 0 || keyboard != null) return;
        // Release a temporary Ctrl or Shift reveal used in the hotkey chord.
        Hold(false);
        CloseCard(); DismissNotice();
        foreach (var marker in markers) marker.Window.Hide();
        int position = 0;
        bool operation = false, awaitingUndo = false, expanded = false;
        var body = new StackPanel { Width = 330 };
        var scroll = new ScrollViewer { Content = body, MaxHeight = Math.Max(140, SystemParameters.WorkArea.Height - 110),
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        var panel = new Border { Background = Paper, BorderBrush = Accent, BorderThickness = new Thickness(2),
            CornerRadius = new CornerRadius(10), Padding = new Thickness(12), Child = scroll };
        var window = keyboard = new Float(panel, keyboard:true) { Title = "Yomu · Visible highlights" };
        KeyboardNavigation.SetTabNavigation(panel, KeyboardNavigationMode.Cycle);
        var live = Ui.Text("", 14, true, Ink);
        AutomationProperties.SetLiveSetting(live, AutomationLiveSetting.Polite);

        void End()
        {
            if (keyboard == window) finish();
        }
        void Expire(object? sender, EventArgs e) => End();
        undoTimeout.Tick += Expire;
        window.Closed += (_,_) => undoTimeout.Tick -= Expire;
        // Closing on focus loss prevents a floating card following the user into
        // another document. Defer to avoid re-entering WPF during activation.
        window.Deactivated += (_,_) => window.Dispatcher.BeginInvoke(new Action(End));

        Button Control(string caption, Action action, bool main = false)
        {
            var control = Command(caption, action, main);
            control.Focusable = true;
            AutomationProperties.SetName(control, caption);
            return control;
        }

        void Move(int delta)
        {
            if (operation || awaitingUndo) return;
            position = (position + markers.Count + delta) % markers.Count;
            expanded = false;
            DrawFocus();
        }
        async Task Run(string command)
        {
            if (operation || keyboardTarget == null || !KeyboardActive) return;
            operation = true;
            var target = keyboardTarget;
            var response = await act(target.Data, command);
            operation = false;
            if (keyboard != window || !KeyboardActive) return;
            if (response.Error != null) { DrawFocus(response.Error); return; }
            if (command == "reject") { End(); return; }
            awaitingUndo = command == "master";
            expanded = command == "explain";
            if (awaitingUndo) undoTimeout.Start(); else undoTimeout.Stop();
            DrawFocus(response.Notice);
        }
        void DrawFocus(string? message = null)
        {
            if (keyboard != window) return;
            var m = keyboardTarget = markers[position];
            var word = m.Data.Word;
            var original = word.Original != flipped.Contains(Key(m));
            body.Children.Clear();
            live.Text = message ?? $"Highlight {position+1} of {markers.Count}";
            body.Children.Add(live);
            TextBlock announcement = live;
            Button first;
            if (awaitingUndo)
            {
                first = Control("Undo", () => _ = Run("undo"), true);
                body.Children.Add(first);
            }
            else
            {
                var value = original ? m.Data.Original : word.Ja;
                first = Control(value, () => {
                    if (operation) return;
                    if (!flipped.Add(Key(m))) flipped.Remove(Key(m));
                    DrawFocus();
                }, true);
                first.Content = new TextBlock { Text = value, TextWrapping = TextWrapping.Wrap };
                first.FontSize = Size;
                AutomationProperties.SetHelpText(first, "Press Enter to toggle the original and Japanese. Left and right change highlights. Tab moves to actions.");
                body.Children.Add(first);
                body.Children.Add(Ui.Text("Enter toggles · ← / → change highlight · Tab for actions", 12, false, Ink));
                if (expanded)
                {
                    var explanation = Ui.Text($"{word.Ja}  {word.Kana}\n{word.Meaning}  ·  {word.Level}\n{word.Note}\n{word.Example}", Math.Max(14,Size-3), false, Ink);
                    AutomationProperties.SetName(explanation,explanation.Text);
                    AutomationProperties.SetLiveSetting(explanation,AutomationLiveSetting.Polite);
                    announcement = explanation;
                    body.Children.Add(explanation);
                    if (!string.IsNullOrEmpty(word.Credit)) body.Children.Add(Ui.Text(word.Credit, 12, false, Ink));
                }
                var actions = new WrapPanel();
                if (!expanded) actions.Children.Add(Control("Explain", () => _ = Run("explain")));
                actions.Children.Add(Control("Too easy", () => _ = Run("master")));
                actions.Children.Add(Control("Doesn’t fit here", () => _ = Run("reject")));
                actions.Children.Add(Control("Previous", () => Move(-1)));
                actions.Children.Add(Control("Next", () => Move(1)));
                actions.Children.Add(Control("Pause app", pause));
                body.Children.Add(actions);
            }
            body.Children.Add(Control("Close", End));
            window.Place(m.Data.Bounds);
            window.Activate();
            first.Focus();
            scroll.ScrollToTop();
            if (AutomationPeer.ListenerExists(AutomationEvents.LiveRegionChanged))
                UIElementAutomationPeer.CreatePeerForElement(announcement)?.RaiseAutomationEvent(AutomationEvents.LiveRegionChanged);
        }
        window.PreviewKeyDown += (_,e) =>
        {
            if (e.Key == System.Windows.Input.Key.Escape) { e.Handled=true; End(); }
            else if (e.Key == System.Windows.Input.Key.Left || e.Key == System.Windows.Input.Key.Right) { e.Handled=true; Move(e.Key == System.Windows.Input.Key.Left ? -1 : 1); }
        };
        DrawFocus();
    }
}

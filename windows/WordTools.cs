using System.Windows;
using System.Windows.Automation;
using System.Windows.Automation.Peers;
using System.Windows.Controls;

namespace Yomu;

// Both pointer and keyboard cards use the same dictionary data. The bridge
// accepts only command names and the identity of an acknowledged marker.
internal sealed partial class Layer
{
    TextBlock? playbackStatus;

    void EndTools()
    {
        if (playbackStatus == null) return;
        playbackStatus = null;
        silence();
    }

    void Report(string message)
    {
        if (playbackStatus is not { } status) return;
        status.Text = message;
        status.Visibility = Visibility.Visible;
        if (AutomationPeer.ListenerExists(AutomationEvents.LiveRegionChanged))
            UIElementAutomationPeer.CreatePeerForElement(status)?.RaiseAutomationEvent(AutomationEvents.LiveRegionChanged);
        if ((keyboardTarget ?? active) is { } m) Reposition(m);
    }

    internal void VoiceError(string? unit, string? key)
    {
        var target = keyboardTarget ?? active;
        if (target != null && target.Data.Unit == unit && target.Data.Word.Key == key)
            Report("Check the installed Japanese voice in Windows Settings → Time & language → Speech.");
    }

    void Reposition(Marker marker)
    {
        var window = keyboard ?? card;
        if (window != null && window.IsVisible && (keyboardTarget ?? active) == marker)
            window.Place(marker.Data.Bounds);
    }

    Button SaveButton(Marker marker, bool focusable = false)
    {
        var button = Command(marker.Saved ? "Saved" : "Save");
        button.Focusable = focusable;
        button.IsEnabled = !marker.Saved;
        button.Click += async (_, _) =>
        {
            var response = await act(marker.Data, "save");
            if ((keyboardTarget ?? active) != marker) return;
            if (response.Error != null)
            {
                if (playbackStatus != null) Report(response.Error);
                else Notice(response.Error, marker.Data);
                return;
            }
            marker.Saved = true;
            button.Content = "Saved";
            button.IsEnabled = false;
        };
        return button;
    }

    TextBlock BeginTools()
    {
        var status = playbackStatus = Ui.Text("", 13, false, Accent);
        AutomationProperties.SetLiveSetting(status, AutomationLiveSetting.Polite);
        status.Visibility = Visibility.Collapsed;
        return status;
    }

    async Task PlayItem(Marker marker, TextBlock status, string command)
    {
        if (status != playbackStatus) return;
        status.Visibility = Visibility.Collapsed;
        var result = await act(marker.Data, command);
        if (status == playbackStatus && result.Error != null) Report(result.Error);
    }

    Button PronounceButton(StackPanel body, Marker marker, bool focusable = false)
    {
        var status = BeginTools();
        body.Children.Add(status);
        var control = Command("Pronounce", () => _ = PlayItem(marker, status, "listen"));
        control.Focusable = focusable;
        AutomationProperties.SetHelpText(control, "Play the Japanese reading " + marker.Data.Word.Kana);
        return control;
    }

    TextBlock Explanation(StackPanel body, Marker marker, bool focusable = false)
    {
        var word = marker.Data.Word;
        var status = BeginTools();
        var header = Ui.Text(word.Ja + "  " + word.Kana, Size, true, Ink);
        AutomationProperties.SetName(header, $"{header.Text}\n{word.Meaning}  ·  {word.Level}\n{word.Note}\n{word.Example}");
        AutomationProperties.SetLiveSetting(header, AutomationLiveSetting.Polite);

        Button Tool(string label, Action? action = null)
        {
            var control = Command(label, action);
            control.Focusable = focusable;
            return control;
        }
        string last = "listen";
        Task Play(string which) => PlayItem(marker, status, last = which);

        var term = new DockPanel();
        term.Children.Add(Ui.Right(Tool("Listen", () => _ = Play("listen"))));
        term.Children.Add(header);
        body.Children.Add(term);
        body.Children.Add(Ui.Text(word.Level + "   ·   " + word.Meaning, 14, true, Accent));
        body.Children.Add(Ui.Text(word.Note, Math.Max(14, Size - 4), false, Ink));
        var example = new DockPanel();
        example.Children.Add(Ui.Right(Tool("Play example", () => _ = Play("example"))));
        example.Children.Add(Ui.Text(word.Example, Math.Max(15, Size - 3), false, Ink));
        body.Children.Add(example);
        if (!string.IsNullOrEmpty(word.Credit)) body.Children.Add(Ui.Text(word.Credit, 11, false, Ink));

        var audio = new WrapPanel();
        audio.Children.Add(Tool("Replay", () => _ = Play(last)));
        audio.Children.Add(Tool("Stop", silence));
        var controls = new List<(Button Button, double Value)>();
        void ShowSpeed()
        {
            foreach (var (control, value) in controls)
            {
                bool selected = marker.Speed == value;
                control.Background = selected ? Ui.Blue : Ui.Paper;
                control.Foreground = selected ? Ui.Paper : Ui.Ink;
                AutomationProperties.SetName(control, $"Playback speed {value}×" + (selected ? ", selected" : ""));
            }
        }
        foreach (var (command, speed) in new[] { ("slow", .75), ("normal", 1d), ("fast", 1.25) })
        {
            var button = Tool($"{speed}×", async () =>
            {
                var result = await act(marker.Data, command);
                if (result.Speed is double value)
                    foreach (var item in markers) item.Speed = value;
                if (status != playbackStatus) return;
                if (result.Error != null) Report(result.Error); else ShowSpeed();
            });
            controls.Add((button, speed));
            audio.Children.Add(button);
        }
        ShowSpeed();
        body.Children.Add(audio);
        body.Children.Add(status);
        if (word.Contrast is { } comparison)
        {
            var details = new StackPanel { Visibility = Visibility.Collapsed };
            details.Children.Add(Ui.Text(comparison.Clue, 14, true, Ink));
            foreach (var form in comparison.Forms)
            {
                details.Children.Add(Ui.Text($"{form.Ja}   {form.Kana}", Math.Max(14, Size - 3), true, Accent));
                details.Children.Add(Ui.Text($"{form.Meaning}\n{form.Example}", Math.Max(14, Size - 4), false, Ink));
            }
            var toggle = Tool("Why this word?");
            toggle.HorizontalAlignment = HorizontalAlignment.Left;
            toggle.Click += (_, _) =>
            {
                var expand = details.Visibility == Visibility.Collapsed;
                details.Visibility = expand ? Visibility.Visible : Visibility.Collapsed;
                toggle.Content = expand ? "Hide comparison" : "Why this word?";
                Reposition(marker);
            };
            body.Children.Add(toggle);
            body.Children.Add(details);
        }
        return header;
    }
}

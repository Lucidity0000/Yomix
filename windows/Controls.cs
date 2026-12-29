using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;

namespace Yomu;

internal static class Ui
{
    internal static readonly SolidColorBrush Blue = Color(0x2c60dc), Ink = Color(0x19243a), Hint = Color(0x536278),
        Paper = Color(0xffffff), Tint = Color(0xedf3ff), Line = Color(0xdfe5ed), Night = Color(0x1b2433);
    internal static SolidColorBrush Color(int rgb) => new(System.Windows.Media.Color.FromRgb((byte)(rgb >> 16), (byte)(rgb >> 8), (byte)rgb));
    internal static Button Button(string title, bool primary = false)
    {
        return new Button
        {
            Content = title,
            Margin = new Thickness(4, 6, 7, 6),
            Padding = new Thickness(12, 6, 12, 6),
            Background = primary ? Blue : Paper,
            Foreground = primary ? Paper : Ink,
            BorderBrush = primary ? Blue : Line,
            FontFamily = new FontFamily("Segoe UI"),
            FontSize = 13,
            Cursor = System.Windows.Input.Cursors.Hand,
            MinHeight = 30
        };
    }
    internal static Button Right(Button control) { DockPanel.SetDock(control, Dock.Right); return control; }
    internal static TextBlock Text(string value, double size = 14, bool bold = false, Brush? color = null)
    {
        return new TextBlock
        {
            Text = value,
            TextWrapping = TextWrapping.Wrap,
            FontSize = size,
            FontWeight = bold ? FontWeights.SemiBold : FontWeights.Normal,
            Foreground = color ?? Ink,
            Margin = new Thickness(0, 2, 0, 7)
        };
    }
}

internal class Dialog : Window
{
    protected readonly StackPanel Body = new() { Margin = new Thickness(25) };
    internal Dialog(Window owner, string title)
    {
        Owner = owner;
        Width = 510; SizeToContent = SizeToContent.Height;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        ResizeMode = ResizeMode.NoResize;
        Background = Ui.Paper; FontFamily = new FontFamily("Segoe UI"); Title = "Yomu  ·  " + title;
        Body.Children.Add(Ui.Text(title, 21, true));
        Content = Body;
    }
}

internal sealed class AccessDialog : Dialog
{
    public bool Pick { get; private set; }
    public AccessDialog(Window owner, Dictionary<int, Grant> grants) : base(owner, "Desktop access")
    {
        Body.Children.Add(Ui.Text("Only approve trusted public reading apps. Access expires when the app process exits or you close Yomu. Use the extension in your browser.", color: Ui.Hint));
        var list = new StackPanel();
        var scroll = new ScrollViewer { Content = list, MaxHeight = 275, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        Body.Children.Add(scroll);
        void Draw()
        {
            list.Children.Clear();
            foreach (var grant in grants.Values.ToArray())
            {
                var row = new DockPanel { Margin = new Thickness(0, 6, 0, 8) };
                var remove = Ui.Button("Remove");
                remove.Click += (_, _) => { grant.Paused = true; grants.Remove(grant.Pid); Draw(); };
                var pause = Ui.Button(grant.Paused ? "Resume" : "Pause");
                pause.Click += (_, _) => { grant.Paused = !grant.Paused; Draw(); };
                row.Children.Add(Ui.Right(remove));
                row.Children.Add(Ui.Right(pause));
                if (grant.Automatic)
                {
                    var prefs = Ui.Button("Profile");
                    prefs.Click += (_, _) => new ProfileDialog(this, grant).ShowDialog();
                    row.Children.Add(Ui.Right(prefs));
                }
                var label = new StackPanel();
                label.Children.Add(Ui.Text(grant.Name, 14, true));
                string mode = grant.Paused ? "Paused" : grant.Automatic ? "Visible text + selection" : "Selection only";
                label.Children.Add(Ui.Text(mode + " · " + grant.Pid, 12, false, Ui.Hint));
                label.ToolTip = grant.Path;
                row.Children.Add(label);
                list.Children.Add(row);
            }
            if (list.Children.Count == 0) list.Children.Add(Ui.Text("No apps enabled.", 14, true));
        }
        Draw();
        Body.Children.Add(Ui.Text("After selecting Add app, switch to a reading app within five seconds. Yomu identifies the process and asks for confirmation before inspecting any text."));
        Body.Children.Add(Ui.Text("Ctrl+Shift+J   Read selected text in an approved app\nCtrl+Shift+P   Pause or resume desktop access", 13, false, Ui.Hint));
        var actions = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right };
        var done = Ui.Button("Done"); done.IsCancel = true;
        var add = Ui.Button("Add app", true);
        add.Click += (_, _) => { Pick = true; Close(); };
        actions.Children.Add(done); actions.Children.Add(add);
        Body.Children.Add(actions);
    }
}
internal sealed class Consent : Dialog
{
    internal Consent(Window owner, Grant grant) : base(owner, "Allow " + grant.Name + "?")
    {
        Body.Children.Add(Ui.Text(grant.Path + "  ·  PID " + grant.Pid, 13, true, Ui.Hint));
        Body.Children.Add(Ui.Text("Selection only reads your highlighted passage when you press Ctrl+Shift+J. Automatic mode also reads eligible visible paragraphs from the active, read-only document and overlays Japanese words."));
        Body.Children.Add(Ui.Text("This applies to every window of this running process. Avoid banking, private conversations and confidential documents. Sensitive content checks cannot recognize every private screen.", 14, true));
        Body.Children.Add(Ui.Text("Overlay matching stays on this computer. Learning history is shared with your Yomu desktop reader. You can pause or revoke access from Desktop access.", 13, false, Ui.Hint));
        var actions = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right };
        var cancel = Ui.Button("Cancel"); cancel.IsCancel = true;
        var selection = Ui.Button("Selection only", true);
        var automatic = Ui.Button("Automatic");
        selection.Click += (_, _) => { grant.Automatic = false; DialogResult = true; };
        automatic.Click += (_, _) => { grant.Automatic = true; DialogResult = true; };
        actions.Children.Add(cancel); actions.Children.Add(automatic); actions.Children.Add(selection);
        Body.Children.Add(actions);
    }
}

internal sealed class PreferencesPanel : StackPanel
{
    readonly ComboBox language, register, density, length, topic;
    static readonly string[] Topics = ["Travel", "Daily life", "Food", "Nature", "Work", "Conversation", "Culture"];
    ComboBox Field(string label, params string[] values)
    {
        var row = new DockPanel { Margin = new Thickness(0, 2, 0, 4) };
        var caption = Ui.Text(label, 13); caption.Width = 170;
        row.Children.Add(caption);
        var box = new ComboBox { MinWidth = 165, Padding = new Thickness(5), FontSize = 13 };
        box.Items.Add("Use reader preference");
        foreach (string value in values) box.Items.Add(value);
        box.SelectedIndex = 0;
        row.Children.Add(box);
        Children.Add(row);
        return box;
    }
    internal PreferencesPanel(Profile? current)
    {
        Margin = new Thickness(6, 5, 8, 4);
        language = Field("Language", "English", "Traditional Chinese");
        register = Field("Register", "Neutral", "Casual", "Polite", "Formal");
        density = Field("Replacement density", Enumerable.Range(5, 26).Select(n => n + "%").ToArray());
        length = Field("Replacement length", "Words", "Expressions", "All including clauses");
        topic = Field("Preferred topic", Topics);
        if (current != null)
        {
            language.SelectedIndex = current.Language switch { "en" => 1, "zh" => 2, _ => 0 };
            register.SelectedIndex = current.Register switch { "neutral" => 1, "casual" => 2, "polite" => 3, "formal" => 4, _ => 0 };
            density.SelectedIndex = current.Density is int value ? value - 4 : 0;
            length.SelectedIndex = current.Length switch { "words" => 1, "expressions" => 2, "all" => 3, _ => 0 };
            topic.SelectedIndex = Array.IndexOf(Topics, current.Topic) + 1;
        }
    }
    internal Profile Value => new(
        language.SelectedIndex switch { 1 => "en", 2 => "zh", _ => null },
        register.SelectedIndex > 0 ? register.SelectedItem.ToString()!.ToLowerInvariant() : null,
        density.SelectedIndex > 0 ? density.SelectedIndex + 4 : null,
        length.SelectedIndex switch { 1 => "words", 2 => "expressions", 3 => "all", _ => null },
        topic.SelectedIndex > 0 ? topic.SelectedItem.ToString() : null);
}

internal sealed class ProfileDialog : Dialog
{
    internal ProfileDialog(Window owner, Grant grant) : base(owner, "Automatic reading preferences")
    {
        Body.Children.Add(Ui.Text(grant.Name + "  ·  " + grant.Pid, 14, true, Ui.Hint));
        var preferences = new PreferencesPanel(grant.Profile);
        Body.Children.Add(preferences);
        var actions = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right };
        var cancel = Ui.Button("Cancel"); cancel.IsCancel = true;
        var save = Ui.Button("Save", true); save.Click += (_, _) => { grant.Profile = preferences.Value; DialogResult = true; };
        actions.Children.Add(cancel); actions.Children.Add(save);
        Body.Children.Add(actions);
    }
}

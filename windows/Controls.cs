using System.Windows;
using System.Windows.Automation;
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
        Body.Children.Add(Ui.Text("Ctrl+Shift+J   Read selected text in an approved app\nCtrl+Shift+K   Focus automatic highlights\nCtrl+Shift+P   Pause or resume desktop access", 13, false, Ui.Hint));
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
    readonly ComboBox language, register, density, minimum, maximum, limit;
    readonly TextBox count = new() { Width = 115, Padding = new Thickness(5), HorizontalAlignment = HorizontalAlignment.Left, Margin = new Thickness(170,0,0,5) };
    readonly Func<string[]?> kinds, topics;
    readonly long? lastFinite;
    static readonly string[] Levels = ["N5", "N4", "N3", "N2", "N1"];
    static readonly string[] Topics = ["Travel", "Daily life", "Food", "Nature", "Work", "Conversation", "Culture"];
    ComboBox Field(string label, params string[] values)
    {
        var row = new DockPanel { Margin = new Thickness(0, 2, 0, 4) };
        var caption = Ui.Text(label, 13); caption.Width = 170;
        row.Children.Add(caption);
        var box = new ComboBox { MinWidth = 165, Padding = new Thickness(5), FontSize = 13 };
        AutomationProperties.SetName(box, label);
        box.Items.Add("Use reader preference");
        foreach (string value in values) box.Items.Add(value);
        box.SelectedIndex = 0;
        row.Children.Add(box);
        Children.Add(row);
        return box;
    }
    Func<string[]?> Choices(string title, string[] labels, string[] keys, string[]? chosen)
    {
        var own = new CheckBox { Content = title, IsChecked = chosen != null, Margin = new Thickness(0, 7, 0, 4) };
        var options = new WrapPanel { Margin = new Thickness(12, 0, 0, 5), IsEnabled = chosen != null };
        var boxes = new List<CheckBox>();
        for (int i=0; i<keys.Length; i++) {
            var check = new CheckBox { Content=labels[i], Margin=new Thickness(6,4,8,3), IsChecked = chosen?.Contains(keys[i]) ?? false };
            boxes.Add(check); options.Children.Add(check);
        }
        own.Click += (_,_) => options.IsEnabled = own.IsChecked == true;
        Children.Add(own); Children.Add(options);
        return () => own.IsChecked == true ? keys.Where((_,i) => boxes[i].IsChecked == true).ToArray() : null;
    }
    internal PreferencesPanel(Profile? current)
    {
        Margin = new Thickness(6, 5, 8, 4);
        language = Field("Language", "English", "Traditional Chinese");
        register = Field("Register", "Neutral", "Casual", "Polite", "Formal");
        density = Field("Replacement density", Enumerable.Range(5, 26).Select(n => n + "%").ToArray());
        minimum = Field("Minimum JLPT", Levels);
        maximum = Field("Maximum JLPT", Levels);
        minimum.SelectionChanged += (_,_) => {
            if (minimum.SelectedIndex == 0) maximum.SelectedIndex = 0;
            else if (maximum.SelectedIndex == 0) maximum.SelectedIndex = Levels.Length;
            else if (minimum.SelectedIndex > maximum.SelectedIndex) maximum.SelectedIndex = minimum.SelectedIndex;
        };
        maximum.SelectionChanged += (_,_) => {
            if (maximum.SelectedIndex == 0) minimum.SelectedIndex = 0;
            else if (minimum.SelectedIndex == 0) minimum.SelectedIndex = 1;
            else if (maximum.SelectedIndex < minimum.SelectedIndex) minimum.SelectedIndex = maximum.SelectedIndex;
        };
        limit = Field("Sentence limit", "No limit", "Custom");
        lastFinite = current?.Finite;
        count.Text = lastFinite?.ToString(System.Globalization.CultureInfo.InvariantCulture) ?? "2";
        count.Visibility = Visibility.Collapsed;
        AutomationProperties.SetName(count, "Maximum unfamiliar sentences per paragraph");
        limit.SelectionChanged += (_,_)=>count.Visibility = limit.SelectedIndex==2 ? Visibility.Visible : Visibility.Collapsed;
        Children.Add(count);
        kinds = Choices("Override replacement lengths", ["Words","Expressions","Short clauses"], ["word","expression","clause"], current?.Kinds);
        topics = Choices("Override interests", Topics, Topics, current?.Topics);
        if (current != null)
        {
            language.SelectedIndex = current.Language switch { "en" => 1, "zh" => 2, _ => 0 };
            register.SelectedIndex = current.Register switch { "neutral" => 1, "casual" => 2, "polite" => 3, "formal" => 4, _ => 0 };
            density.SelectedIndex = current.Density is int value ? value - 4 : 0;
            minimum.SelectedIndex = Array.IndexOf(Levels, current.Min)+1;
            maximum.SelectedIndex = Array.IndexOf(Levels, current.Max)+1;
            limit.SelectedIndex = current.Limit switch { null => 0, 0 => 1, _ => 2 };
        }
    }
    internal Profile? TryRead()
    {
        long? cap = null;
        if(limit.SelectedIndex==1) cap = 0;
        if(limit.SelectedIndex==2) {
            if(!long.TryParse(count.Text.Trim(),System.Globalization.NumberStyles.None,System.Globalization.CultureInfo.InvariantCulture,out var value) || value<=0 || value>9007199254740991L) {
                MessageBox.Show(Window.GetWindow(this),"Enter a positive whole number or choose No limit.","Sentence limit");
                count.Focus(); count.SelectAll();
                return null;
            }
            cap=value;
        }
        var lengths=kinds();
        if(lengths?.Length==0) {
            MessageBox.Show(Window.GetWindow(this),"Select at least one length or use the reader preference.","Replacement lengths");
            return null;
        }
        return new Profile(language.SelectedIndex switch { 1 => "en", 2 => "zh", _ => null },
            register.SelectedIndex > 0 ? register.SelectedItem.ToString()!.ToLowerInvariant() : null,
            density.SelectedIndex > 0 ? density.SelectedIndex + 4 : null,
            lengths, topics(), minimum.SelectedIndex>0 ? Levels[minimum.SelectedIndex-1] : null,
            maximum.SelectedIndex>0 ? Levels[maximum.SelectedIndex-1] : null, cap, cap > 0 ? cap : lastFinite);
    }
}

internal sealed class ProfileDialog : Dialog
{
    internal ProfileDialog(Window owner, Grant grant) : base(owner, "Automatic reading preferences")
    {
        Body.Children.Add(Ui.Text(grant.Name + "  ·  " + grant.Pid, 14, true, Ui.Hint));
        var preferences = new PreferencesPanel(grant.Profile);
        Body.Children.Add(new ScrollViewer{Content=preferences,VerticalScrollBarVisibility=ScrollBarVisibility.Auto, MaxHeight=Math.Max(100,SystemParameters.WorkArea.Height-265)});
        var actions = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right };
        var cancel = Ui.Button("Cancel"); cancel.IsCancel = true;
        var reset = Ui.Button("Use reader settings"); reset.Click += (_,_)=>{grant.Profile=null; DialogResult=true;};
        var save = Ui.Button("Save", true); save.Click += (_, _) => {
            if(preferences.TryRead() is not {} profile)return;
            grant.Profile=profile; DialogResult=true;
        };
        actions.Children.Add(reset); actions.Children.Add(cancel); actions.Children.Add(save);
        Body.Children.Add(actions);
    }
}

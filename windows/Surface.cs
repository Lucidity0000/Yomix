using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Automation.Text;

namespace Yomu;

internal static class Native
{
    [DllImport("user32.dll")] internal static extern nint GetForegroundWindow();
    [DllImport("user32.dll")] internal static extern uint GetWindowThreadProcessId(nint window, out int process);
    [DllImport("user32.dll")] internal static extern bool GetWindowDisplayAffinity(nint window, out uint affinity);
    [DllImport("user32.dll")] internal static extern bool GetWindowRect(nint window, out Bounds rect);
    [DllImport("user32.dll")] internal static extern bool RegisterHotKey(nint window, int id, uint modifiers, uint key);
    [DllImport("user32.dll")] internal static extern bool UnregisterHotKey(nint window, int id);
    [DllImport("user32.dll")] internal static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] internal static extern bool SetWindowPos(nint window, nint after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] internal static extern nint GetStyle(nint window, int code);
    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")] internal static extern nint SetStyle(nint window, int code, nint flags);
    [DllImport("kernel32.dll")] internal static extern bool GetSystemPowerStatus(out Power status);

    [StructLayout(LayoutKind.Sequential)]
    internal struct Bounds { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)]
    internal struct Power { public byte OnAC, Flags, Percent, EnergySaver; public int Life, FullLife; }
    internal static bool SavingPower() =>
        GetSystemPowerStatus(out var power) && (power.EnergySaver != 0 || (power.OnAC == 0 && power.Percent <= 20));

    internal static int ProcessId(nint hwnd)
    {
        GetWindowThreadProcessId(hwnd, out var id);
        return id;
    }
}

internal sealed record Profile(string? Language, string? Register, int? Density, string[]? Kinds, string[]? Topics, string? Min, string? Max, long? Limit, long? Finite);
internal sealed record Grant(int Pid, long Started, string Path)
{
    internal Profile? Profile;
    internal bool Automatic;
    internal bool Paused;
    internal string Name => System.IO.Path.GetFileName(Path);
    internal string Scope => $"{Pid}:{Started}:";
    public bool Current(nint hwnd) => hwnd == Native.GetForegroundWindow() && Owns(hwnd);
    // Metadata only. A keyboard panel can display already acknowledged terms while
    // Yomu owns focus. Only Current() authorizes reading any document content.
    public bool Owns(nint hwnd) => hwnd != 0 && Native.ProcessId(hwnd) == Pid && !Paused && Alive();
    public bool Alive()
    {
        try
        {
            using var process = Process.GetProcessById(Pid);
            return process.StartTime.ToFileTimeUtc() == Started && !process.HasExited;
        }
        catch { return false; }
    }
}

internal sealed record Slice(TextPatternRange Range, string Unit, string Text, Rect[] Lines);
internal sealed record Page(nint Window, Grant App, string Tag, List<Slice> Slices, Rect Visible);
internal sealed record Anchor(string Unit, Word Word, Rect Bounds, string Original, string Paragraph);
internal sealed record Alternative(string Ja, string Kana, string Meaning, string Example);
internal sealed record Comparison(string Clue, Alternative[] Forms);
internal sealed record Word(string Key, int Start, int End, string Ja, string Kana, string Level, string Meaning, string Note, string Example, bool Original, string? Credit, Comparison? Contrast, double Speed, bool Saved);
internal sealed record Placement(string Unit, int Analysis, string[] Keys);
internal sealed record Approval(string Unit, string Key);
internal sealed record Response(int Request, Word[]? Words = null, string? Notice = null, bool Undo = false, string? Error = null, int Pending = 0, Word[]? Candidates = null, Approval[]? Approved = null, double? Speed = null);

// Only a user-confirmed process instance is ever inspected. There is no
// clipboard access, keyboard injection, OCR, focus change or app text mutation.
internal static class Surface
{
    static readonly Regex PrivateProcess = new(
        @"(?:chrome|msedge|firefox|vivaldi|brave|opera|torbrowser|iexplore|webview|browser|outlook|mail|slack|teams|discord|wechat|telegram|messag|signal|whatsapp|line\.exe|password|auth|vault|wallet|bank|pay|keepass|bitwarden|logon|credential|terminal|mstsc|cmd\.exe|powershell|pwsh|remote|explorer\.exe|applicationframehost)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly Regex PrivateTitle = new(
        @"(?:\b(?:private|incognito|inbox|messages?|e-?mail|chat|payment|checking|account|security|password|checkout|verification|bank\w*|card number|sign[ -]?in|log[ -]?in|authentication|credentials|wallet)\b|密碼|登入|付款|帳戶|銀行|信用卡|驗證碼|私訊|私人|聊天|口座|パスワード|ログイン)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly Regex Secret = new(@"\b(?:OTP|PIN|CVV|2FA|MFA|passcode|confidential|secret code)\b",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    // As in the extension, only an isolated year in prose can pass. Keep
    // bare PINs, grouped numbers and anything with a code label private.
    static readonly Regex Numbers = new(@"\d(?:[ -]?\d){3,}");
    static readonly Regex Year = new(@"^(?:18|19|20)[0-9]{2}$");
    static readonly Regex YearPrefix = new(
        @"\b(?:in|during|since|until|before|after|from|through|by|year|January|February|March|April|May|June|July|August|September|October|November|December)[ \t]+$",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    static readonly Regex CodeContext = new(@"\bcode\b|認證碼|安全碼", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    internal static Grant? Identify(nint hwnd)
    {
        if (hwnd == 0) return null;
        int pid = Native.ProcessId(hwnd);
        if (pid <= 0 || pid == Environment.ProcessId) return null;
        using var process = Process.GetProcessById(pid);
        var path = process.MainModule?.FileName;
        if (path == null || PrivateProcess.IsMatch(Path.GetFileName(path))) return null;
        return new Grant(pid, process.StartTime.ToFileTimeUtc(), path);
    }

    static bool Safe(Grant grant, nint hwnd)
    {
        if (!grant.Current(hwnd)) return false;
        if (Native.GetWindowDisplayAffinity(hwnd, out var flags) && flags != 0) return false;
        var window = AutomationElement.FromHandle(hwnd);
        if (window == null || window.Current.IsOffscreen || window.Current.IsPassword) return false;
        var title = window.Current.Name;
        return !string.IsNullOrWhiteSpace(title) && !PrivateTitle.IsMatch(title);
    }

    // Require an explicit read-only TextPattern on the focused element or a
    // document immediately enclosing it. Never guess offsets or read a fallback
    // accessible name from an unknown field.
    static (AutomationElement, TextPattern)? Document(Grant grant)
    {
        var element = AutomationElement.FocusedElement;
        for (var depth = 0; element != null && depth < 4; depth++)
        {
            var info = element.Current;
            var kind = info.ControlType;
            if (info.ProcessId != grant.Pid || info.IsOffscreen || info.IsPassword || !info.IsEnabled
                || kind == ControlType.Edit || kind == ControlType.ComboBox || kind == ControlType.Hyperlink ||
                kind == ControlType.Button || kind == ControlType.Menu || kind == ControlType.MenuItem ||
                kind == ControlType.Custom || kind == ControlType.Window) return null;
            if (element.TryGetCurrentPattern(ValuePattern.Pattern, out var value) &&
                !((ValuePattern)value).Current.IsReadOnly) return null;
            if ((kind == ControlType.Text || kind == ControlType.Document) &&
                element.TryGetCurrentPattern(TextPattern.Pattern, out var pattern))
                return (element, (TextPattern)pattern);
            element = TreeWalker.ControlViewWalker.GetParent(element);
        }
        return null;
    }

    static bool ReadOnly(TextPatternRange range)
    {
        if (range.GetAttributeValue(TextPattern.IsReadOnlyAttribute) is not true) return false;
        // Embedded links and controls need to retain their own input, focus and rendering.
        return range.GetChildren().Length == 0;
    }

    static bool Matches(string text)
    {
        if (string.IsNullOrWhiteSpace(text) || PrivateTitle.IsMatch(text) || Secret.IsMatch(text)) return false;
        bool year = false;
        foreach (Match match in Numbers.Matches(text))
        {
            if (!Year.IsMatch(match.Value)) return false;
            string before = text[Math.Max(0, match.Index - 32)..match.Index];
            string after = text[(match.Index + 4)..];
            bool chineseYear = !Regex.IsMatch(before, @"[a-zA-Z0-9_]$") && Regex.IsMatch(after, @"^[ \t]*年");
            bool englishYear = YearPrefix.IsMatch(before) && !Regex.IsMatch(after, @"^[a-zA-Z0-9_]");
            if (!chineseYear && !englishYear) return false;
            year = true;
        }
        return !year || !CodeContext.IsMatch(text);
    }

    internal static string? Selection(Grant grant, nint hwnd, Func<bool> stale)
    {
        if (stale() || !Safe(grant, hwnd) || Document(grant) is not { } doc) return null;
        var ranges = doc.Item2.GetSelection();
        if (ranges.Length != 1 || !ReadOnly(ranges[0]) || stale() || !grant.Current(hwnd)) return null;
        var selected = ranges[0].GetText(30001);
        return selected.Length <= 30000 && Matches(selected) && Safe(grant, hwnd) ? selected : null;
    }

    internal static Page? Inspect(Grant grant, nint hwnd, Func<bool> stale)
    {
        if (stale() || !grant.Automatic || !Safe(grant, hwnd) || Document(grant) is not { } doc) return null;
        var (element, pattern) = doc;
        var visible = element.Current.BoundingRectangle;
        if (visible.IsEmpty || pattern.GetSelection().Any(r => r.CompareEndpoints(TextPatternRangeEndpoint.Start, r, TextPatternRangeEndpoint.End) != 0))
            return null;
        var id = string.Join("-", element.GetRuntimeId());
        var document = pattern.DocumentRange;
        int title = AutomationElement.FromHandle(hwnd).Current.Name.GetHashCode();
        var items = new List<Slice>();
        var tag = new HashCode();
        var seen = new HashSet<string>();
        int remaining = 8192;
        foreach (var view in pattern.GetVisibleRanges().Take(20))
        {
            if (stale() || items.Count >= 16 || remaining < 1 || !grant.Current(hwnd)) break;
            const TextPatternRangeEndpoint start = TextPatternRangeEndpoint.Start, end = TextPatternRangeEndpoint.End;
            var paragraph = view.Clone();
            paragraph.MoveEndpointByRange(end, paragraph, start);
            paragraph.ExpandToEnclosingUnit(TextUnit.Paragraph);
            // Ask UIA for a structural position without accessing off-screen text.
            // A content hash alone merges repeated paragraphs in the same document.
            // Providers without reliable paragraph coordinates use the selection reader.
            var origin = paragraph.Clone();
            int ordinal = -origin.MoveEndpointByUnit(start, TextUnit.Paragraph, -1000000);
            if (ordinal < 0 || origin.CompareEndpoints(start, document, start) != 0) continue;
            for (int line = 0; line < 36 && items.Count < 16 && remaining > 0; line++)
            {
                if (stale() || paragraph.CompareEndpoints(start, view, end) >= 0) break;
                if (paragraph.CompareEndpoints(start, view, start) >= 0 && paragraph.CompareEndpoints(end, view, end) <= 0
                    && ReadOnly(paragraph) && grant.Current(hwnd))
                {
                    var area = paragraph.GetBoundingRectangles();
                    var box = area.Length > 0 ? area[0] : Rect.Empty;
                    if (!box.IsEmpty && area.All(visible.Contains) && !stale() && grant.Current(hwnd))
                    {
                        string text = paragraph.GetText(remaining + 1);
                        if (text.Length <= remaining && Matches(text))
                        {
                            // Revision identifiers last only for this process and are never saved.
                            string unit = $"{grant.Scope}{hwnd}:{id}:{title:X}:{ordinal}:{text.Length}:{text.GetHashCode():X}";
                            if (seen.Add(unit))
                            {
                                tag.Add(unit);
                                foreach (var rect in area) tag.Add(rect);
                                items.Add(new Slice(paragraph.Clone(), unit, text, area));
                                remaining -= text.Length;
                            }
                        }
                    }
                }
                var old = paragraph.Clone();
                if (paragraph.Move(TextUnit.Paragraph, 1) != 1 || paragraph.CompareEndpoints(start, old, start) <= 0) break;
                ordinal++;
            }
        }
        return items.Count > 0 && Safe(grant, hwnd) ? new Page(hwnd, grant, tag.ToHashCode().ToString(), items, visible) : null;
    }

    internal static List<Anchor> Place(Page page, List<(Slice Slice, Word[] Words)> candidates, Func<bool> stale)
    {
        var anchors = new List<Anchor>();
        const TextPatternRangeEndpoint start = TextPatternRangeEndpoint.Start, end = TextPatternRangeEndpoint.End;
        if (stale() || !Safe(page.App, page.Window)) return anchors;
        foreach (var (slice, words) in candidates)
        {
            if (stale() || !page.App.Current(page.Window)) return [];
            if (slice.Range.GetText(slice.Text.Length + 1) != slice.Text || !slice.Range.GetBoundingRectangles().SequenceEqual(slice.Lines)) continue;
            foreach (var word in words)
            {
                if (stale() || !page.App.Current(page.Window)) return [];
                if (word.Start < 0 || word.End <= word.Start || word.End > slice.Text.Length) continue;
                var range = slice.Range.Clone();
                range.MoveEndpointByRange(end, range, start);
                if (range.MoveEndpointByUnit(end, TextUnit.Character, word.End) != word.End) continue;
                if (range.GetText(word.End + 1) != slice.Text[..word.End]) continue; // UIA characters may span UTF-16 pairs.
                if (word.Start > 0 && range.MoveEndpointByUnit(start, TextUnit.Character, word.Start) != word.Start) continue;
                var source = slice.Text[word.Start..word.End];
                if (range.GetText(source.Length + 1) != source || !ReadOnly(range)) continue;
                var rects = range.GetBoundingRectangles();
                if (rects.Length != 1) continue;
                var rect = rects[0];
                if (rect.IsEmpty || !page.Visible.Contains(rect) || rect.Width < word.Ja.Length * 11 || rect.Height < 15 || rect.Height > 72 || rect.Width > 900) continue;
                var hit = AutomationElement.FromPoint(new Point(rect.Left + rect.Width / 2, rect.Top + rect.Height / 2));
                if (hit.Current.ProcessId != page.App.Pid || hit.Current.IsPassword ||
                    (hit.Current.ControlType != ControlType.Text && hit.Current.ControlType != ControlType.Document)) continue;
                if (anchors.Any(a => a.Bounds.IntersectsWith(rect))) continue;
                anchors.Add(new Anchor(slice.Unit, word, rect, source, slice.Text));
                if (anchors.Count >= 24) return anchors;
            }
        }
        return anchors;
    }
}

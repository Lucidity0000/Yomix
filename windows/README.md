# Yomu desktop for Windows x64

Extract the entire archive to a folder you control. Run Yomu.exe as a standard user on a current Windows 10 or Windows 11 x64 system with Microsoft Edge WebView2 Runtime installed. This development build is unsigned. It includes the .NET desktop runtime. The standalone HTML reader and the Chrome or Edge extension are also available separately.

## Approve a reading app

1. Choose Desktop access, then Add app. Switch to a trusted public reading app within five seconds. Yomu identifies that process and shows its name, path and process ID.
2. Check the process carefully. Grant Selection only or Automatic access. This covers all windows of that running process. Grants end when the target process exits or Yomu closes.
3. For an automatic source, choose Profile to override source language, register, density, JLPT range, individual lengths, interests or sentence limit for that process. Choose No limit or enter a positive whole number. Each field can inherit reader preferences. Use reader settings resets the whole profile. Profiles share the desktop reader's learning history.
4. For Selection only, highlight a passage in a focused, accessible, read-only document and press Ctrl+Shift+J. The selection opens in Yomu. For Automatic, focus a read-only document and stop scrolling. Only eligible visible paragraphs receive replacements.
5. Click a replacement to see its exact original. Click again to switch back. Hover to preview, choose Explain to pin, or press Escape to dismiss. Choose Doesn’t fit here directly after a click to restore the original without logging a lookup. Only a one-second explanation preview or an explicit Explain counts toward the sentence limit. Hold Alt (or the configured reveal shortcut) for all originals. Too easy offers Undo for seven seconds. Settings → Learning → Too easy manages future eligibility.

## Keyboard and screen readers

Press Ctrl+Shift+K while an approved automatic app has focus and highlights are visible. Yomu opens a floating panel for those highlights. It temporarily hides the individual markers and stops inspecting the document. Press Enter on the focused expression to toggle the original and Japanese. Left and Right move through highlights. Tab and Shift+Tab reach Explain, Too easy, Doesn’t fit here, navigation, Pause app and Close. The panel announces explanations through Windows UI Automation. Escape or switching away closes it. The markers return after the original document regains focus and passes the visibility checks.

Ctrl+Shift+P pauses or resumes desktop access while an approved app has focus. Desktop access also lets you pause, resume or remove one process. The toolbar reports hotkey conflicts. Leave Yomu running for the overlays to work. All grants start disabled each launch. On unsupported surfaces use New text or the web extension instead.

Hold the reveal shortcut to select and copy the original through a highlight. The optional VoxNexus connector is described in tools/VoxNexus.md and requires a compatible local CLI and authorized model file.

## Scope

This integration uses Windows UI Automation in the foreground app. It requires a focused, explicitly read-only TextPattern, valid character offsets and visible screen coordinates. It skips editable fields, links and embedded controls, recognized sensitive titles and processes, protected windows and spans without reliable placement. It does not inject input, change the document, monitor the clipboard or capture the screen. Only grant permission for public reading. Heuristics cannot recognize all private content. Never grant access to private messages, finance apps or documents containing confidential information.

Automatic matching uses the offline dictionary. Optional translation services are available in the reader. The battery saver uses the Windows power status. The desktop reader stores its learning history in its own WebView profile under %LOCALAPPDATA%\Yomu\WebView. It shares that history with desktop overlays, independently from the portable file, browser profiles and Android. No passages or per-process app grants are saved by the overlay.

Each fully visible paragraph has its own session counter. Windows must expose stable paragraph positions and reliable text rectangles. Yomu checks the visible text and screen position twice, then credits only markers placed at their expected coordinates. This keeps clipped matches out of the list of existing highlights when a sentence limit is reached. Opening Desktop access, pausing or scrolling away preserves the counter. Removing the grant, quitting the source app or erasing learning data clears the relevant counters. Changes to the document, title or UI Automation identity can start a fresh unit.

## Build from source

Use Node 24 and a .NET 10 SDK with NuGet access for the first restore. From the repository root run the following commands.

    npm ci
    npm run build
    dotnet restore windows/Yomu.Desktop.csproj --locked-mode
    dotnet publish windows/Yomu.Desktop.csproj -c Release --no-restore -o artifacts/windows
    node windows/package.mjs
    node windows/smoke.mjs

The last command uses Playwright Chromium. Set CHROMIUM_PATH if needed. The browser fixture simulates the WebView2 channel to test selection, the app picker signal, preferences, stale or missing placement acknowledgements, separate paragraph limits, correction, undo, grant removal, erasure, pause and storage failures. The generated archive is artifacts/Yomu-Desktop-x64.zip. After changing only web assets, repeat npm run build and node windows/package.mjs.

## Windows verification

The app was cross-compiled on Linux. The browser fixture cannot run the WPF shell or real UI Automation providers. Before deployment, check the following on Windows hardware.

- Run Narrator and check Ctrl+Shift+K, Enter twice, navigation, Explain, Undo and Escape on a read-only document. Switch apps with the panel open and confirm it closes.
- Test identical adjacent paragraphs and a limit of one. Scroll away, return, resize and change display scaling across monitors. Confirm existing highlights remain available, while clipped and ambiguous spans stay untouched.
- Test selection, original copying, pausing and resuming with Ctrl+Shift+P, per-app revocation and process restarts. Verify that shortcuts are released outside approved apps.
- Check larger text, high contrast, CPU and battery use. Support depends on each app's UI Automation implementation.

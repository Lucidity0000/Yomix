# Yomu desktop for Windows x64

Extract the entire archive to a folder you control. Run Yomu.exe as a standard user on a current Windows 10 or Windows 11 x64 system with Microsoft Edge WebView2 Runtime installed. This development build is unsigned. It includes the .NET desktop runtime. The standalone HTML reader and the Chrome or Edge extension are also available separately.

## Approve a reading app

1. Choose Desktop access, then Add app. Switch to a trusted public reading app within five seconds. Yomu identifies that process and shows its name, path and process ID.
2. Check the process carefully. Grant Selection only or Automatic access. This covers all windows of that running process. Grants end when the target process exits or Yomu closes.
3. For an automatic source, choose Profile to override language, register, density, length and preferred topic for that process. The reader's JLPT range and learning history still apply.
4. For Selection only, highlight a passage in a focused, accessible, read-only document and press Ctrl+Shift+J. The selection opens in Yomu. For Automatic, focus a read-only document and stop scrolling. Only eligible visible paragraphs receive replacements.
5. Click a replacement to see its exact original. Click again to switch back. Hover to preview, choose Explain to pin, or Escape to dismiss. Only a one-second explanation preview or an explicit Explain counts toward the sentence limit. Hold Alt (or the configured reveal shortcut) for all originals. Too easy offers Undo for seven seconds. Settings → Learning → Too easy manages future eligibility.

The shortcuts are active only while an approved app has focus. Ctrl+Shift+P pauses or resumes desktop access. For full keyboard and screen-reader interaction, use Ctrl+Shift+J to open the selection in the reader. The toolbar reports hotkey conflicts. Desktop access also lets you pause or remove one process. Leave Yomu running for the overlays to work. All grants start disabled each launch. On unsupported surfaces use New text or the web extension instead.

Hold the reveal shortcut to select and copy the original through a highlight. The optional VoxNexus connector is described in tools/VoxNexus.md and requires a compatible local CLI and authorized model file.

## Scope

This integration uses Windows UI Automation in the foreground app. It requires a focused, explicitly read-only TextPattern, valid character offsets and visible screen coordinates. It skips editable fields, links and embedded controls, recognized sensitive titles and processes, protected windows and spans without reliable placement. It does not inject input, change the document, monitor the clipboard or capture the screen. Only grant permission for public reading. Heuristics cannot recognize all private content. Never grant access to private messages, finance apps or documents containing confidential information.

Automatic matching stays local and follows the desktop reader's language, difficulty, density, sentence limit, history and preference changes. The battery saver uses the Windows power status. The desktop reader stores its learning history in its own WebView profile under %LOCALAPPDATA%\Yomu\WebView. It shares that history with desktop overlays, independently from the portable file, browser profiles and Android. No passages or per-process app grants are saved by the overlay.

## Build from source

Use Node 24 and a .NET 10 SDK with NuGet access for the first restore. From the repository root run the following commands.

    npm ci
    npm run build
    dotnet restore windows/Yomu.Desktop.csproj --locked-mode
    dotnet publish windows/Yomu.Desktop.csproj -c Release --no-restore -o artifacts/windows
    node windows/package.mjs
    node windows/smoke.mjs

The last command uses Playwright Chromium. Set CHROMIUM_PATH if needed. The browser fixture checks the bridge, learning state, consent controls and desktop selection event with a mock WebView2 channel. The generated archive is artifacts/Yomu-Desktop-x64.zip. After changing only web assets, repeat npm run build and node windows/package.mjs.

## Windows verification

The app was cross-compiled on Linux. Before deployment, test real UI Automation providers, hotkeys, focus and selection, pausing, revocation, app switching, display scaling on multiple monitors, high-contrast themes and processor and battery use on Windows hardware. No claim of support for any particular third-party app is made.

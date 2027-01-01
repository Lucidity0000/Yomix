# Yomu desktop 4.0.2 for Windows x64

Extract the entire archive to a folder you control. Run Yomu.exe as a standard user on a current Windows 10 or Windows 11 x64 system with Microsoft Edge WebView2 Runtime installed. This development build is unsigned. It includes the .NET desktop runtime. The standalone HTML reader and the Chrome or Edge extension are also available separately.

Close any previous instance before upgrading and extract the new version into a fresh folder. Only one copy runs per Windows session. At startup, Yomu checks the reader version and SHA-256 hashes against reader.sha256.json. If a file is damaged or missing, extract the full archive again. Checksums detect corruption. They cannot authenticate the publisher of an unsigned release.

## Approve a reading app

1. Choose Desktop access, then Add app. Switch to a trusted public reading app within five seconds. Yomu identifies that process and shows its name, path and process ID.
2. Check the process carefully. Grant Selection only or Automatic access. This covers all windows of that running process. Grants end when the target process exits or Yomu closes.
3. By default, Yomu detects English or Traditional Chinese for each visible paragraph. For an automatic source, choose Profile to override the reader’s source language setting, register, density, JLPT range, individual lengths, interests or sentence limit for that process. Choose No limit or enter a positive whole number. Each field can inherit reader preferences. Use reader settings resets the whole profile. Profiles share the desktop reader's learning history.
4. For Selection only, highlight a passage in a focused, accessible, read-only document and press Ctrl+Shift+J. The selection opens in Yomu. For Automatic, focus a read-only document and stop scrolling. Only eligible visible paragraphs receive replacements.
5. Click a replacement to see its exact original. Click again to switch back. Choose **Pronounce** on the first card to hear the Japanese reading offline without logging a lookup. Hover to preview, choose Explain to pin, or press Escape to dismiss. Choose Doesn’t fit here directly after a click to restore the original without logging a lookup. Only a one-second explanation preview or an explicit Explain counts toward the sentence limit. Hold Alt (or the configured reveal shortcut) for all originals. Too easy offers Undo for seven seconds. Settings → Learning → Too easy manages future eligibility.
6. Choose **Save** on a highlight or its explanation to keep the Japanese form in **Vocabulary → Saved**. Assign it to collections in the reader. **Why this word?** expands the comparison when a reviewed contrast exists.
7. In an explanation, choose **Listen** for the inflected reading or **Play example** for the complete Japanese example. Replay uses the last item on the card. The speed setting applies to subsequent plays and is shared with the desktop reader. If no local Japanese voice is available, install one in Windows Settings → Time & language → Speech. Closing the card or leaving its source cancels playback.
8. **Settings → Data & privacy → Sync** offers manual two-device sync. See [SYNC.md](../SYNC.md) for the HTTPS relay setup, pairing and erasure controls.

## Keyboard and screen readers

Press Ctrl+Shift+K while an approved automatic app has focus and highlights are visible. Yomu opens a floating panel for those highlights. It temporarily hides the individual markers and stops inspecting the document. Press Enter on the focused expression to toggle the original and Japanese. Left and Right move through highlights. Tab and Shift+Tab reach Explain, Pronounce, playback controls, Save, Too easy, Doesn’t fit here, navigation, Pause app and Close. The panel announces explanations through Windows UI Automation. Escape or switching away closes it. The markers return after the original document regains focus and passes the visibility checks.

Ctrl+Shift+P pauses or resumes desktop access while an approved app has focus. Desktop access also lets you pause, resume or remove one process. The toolbar reports hotkey conflicts. Leave Yomu running for the overlays to work. All grants start disabled each launch. On unsupported surfaces use New text or the web extension instead.

Hold the reveal shortcut to select and copy the original through a highlight. The optional VoxNexus connector is described in tools/VoxNexus.md and requires a compatible local CLI and authorized model file.

## Optional on-device checks

The desktop reader loads the PDF and OCR workers, recognition data and model runtime from the verified local folder when you use them. Keep the entire folder together. The separate portable edition embeds these files so it can still open as a single HTML file.

The dictionary works offline immediately. To ask a local model to verify visible phrases in approved automatic apps, open **Settings → Translation & tutor**. Review the model terms and import or download an authorized model. Under **Automatic overlays**, choose that installed model. This choice persists across restarts. App grants still expire when you quit. Choose **Dictionary only** to turn off checks. Removing the model also turns off its overlay checks.

The desktop toolbar reports pending local checks. Before queuing a check, Yomu verifies the exact source range and checks that the replacement fits its visible screen rectangle. Clipped, overlapping and too-narrow spans skip inference. A phrase stays in the original language while a check runs, when the model is unavailable or when the result fails dictionary alignment. Once a result arrives, Yomu checks the active app, text, position, reading preferences and sentence limit again before showing a replacement. Open explanation cards stay in place while you read them. Scrolling, switching apps, holding reveal, pausing or revoking a grant cancels obsolete requests. Battery saver uses the dictionary. **Settings → Data & privacy → Clear translation cache** discards cached decisions.

Automatic overlays use only the chosen on-device model. They never send passages to cloud translation, a local server or the VoxNexus connector. A separate engine selection in the reader applies to reader tools. See Translation guide.md for model sizes, terms and limitations.

The desktop overlay shares the reader’s dictionary and model runtime. Minimizing Yomu with desktop access paused or no active approvals asks WebView2 to use less memory where the runtime supports it. An active overlay can continue checking phrases while the reader is minimized.

## Scope

This integration uses Windows UI Automation in the foreground app. It requires a focused, explicitly read-only TextPattern, valid character offsets and visible screen coordinates. It skips editable fields, links and embedded controls, recognized sensitive titles and processes, protected windows and spans without reliable placement. It does not inject input, change the document, monitor the clipboard or capture the screen. Only grant permission for public reading. Heuristics cannot recognize all private content. Never grant access to private messages, finance apps or documents containing confidential information.

The battery saver uses the Windows power status. The desktop reader stores its learning history and installed models in its own WebView profile under %LOCALAPPDATA%\Yomu\WebView. It shares that history with desktop overlays, independently from the portable file, browser profiles and Android. No passages or per-process app grants are saved by the overlay. If the WebView renderer crashes, Yomu revokes app grants before attempting to reopen the reader.

Each fully visible paragraph has its own session counter. Windows must expose stable paragraph positions and reliable text rectangles. Yomu checks the visible text and screen position twice, then credits only markers placed at their expected coordinates. This keeps clipped matches out of the list of existing highlights when a sentence limit is reached. Opening Desktop access, pausing or scrolling away preserves the counter. Removing the grant, quitting the source app or erasing learning data clears the relevant counters. Changes to the document, title or UI Automation identity can start a fresh unit.

## Build from source

Use Node 24 and a .NET 10 SDK with NuGet access for the first restore. From the repository root run the following commands.

    npm ci
    npm run build
    dotnet restore windows/Yomu.Desktop.csproj --locked-mode
    dotnet publish windows/Yomu.Desktop.csproj -c Release --no-restore -o artifacts/windows
    node windows/package.mjs
    node windows/smoke.mjs

The last command uses Playwright Chromium. Set CHROMIUM_PATH if needed. The offline browser fixture simulates the WebView2 channel to test selection, the app picker signal, preferences, stale or missing placement acknowledgements, separate paragraph limits, offline voice selection, comparisons, saved inflections, correction, undo, grant removal, erasure, pause and storage failures. A controlled model fixture exercises aligned and rejected results, shared work and cancellation. To also test real inference, set YOMU_QWEN_FILE to the path of an authorized local Qwen 2.5 0.5B Instruct Q4_0 GGUF and rerun node windows/smoke.mjs. The optional test uses a temporary browser profile and leaves the original file untouched.

Run `node test/media.mjs --desktop` after packaging to verify PDF rendering and OCR from the local reader folder. The fixture blocks unexpected requests and checks that these tools load only when needed.

The packager creates artifacts/Yomu-Desktop-x64.zip and a companion .sha256 file. It accepts only the expected runtime files, guides, tools and reader assets. Use node windows/package.mjs --verify to refresh and check the package contents without writing a ZIP. After changing only web assets, repeat npm run build and node windows/package.mjs.

## Windows verification

The app was cross-compiled on Linux. The browser fixture cannot run the WPF shell or real UI Automation providers. Before deployment, check the following on Windows hardware.

- Run Narrator and check Ctrl+Shift+K, Enter twice, navigation, Explain, Undo and Escape on a read-only document. Switch apps with the panel open and confirm it closes.
- With an installed offline Japanese voice, play a term and its example at each speed. Check cancellation, keyboard access, high text scaling and missing-voice guidance after temporarily removing the voice.
- Test identical adjacent paragraphs and a limit of one. Scroll away, return, resize and change display scaling across monitors. Confirm existing highlights remain available, while clipped and ambiguous spans stay untouched.
- Test selection, original copying, pausing and resuming with Ctrl+Shift+P, per-app revocation and process restarts. Verify that shortcuts are released outside approved apps.
- Import a supported local model, enable Automatic overlays and disconnect from the network. While a check is pending, scroll or switch apps. Verify no stale marker appears. Enable battery saver and confirm dictionary-only behavior.
- Check larger text, high contrast, CPU and battery use. Support depends on each app's UI Automation implementation.

## Optional Windows measurements

From the source checkout, keep one Yomu desktop instance running and use Node 24 and Windows PowerShell to sample a fixed trial. Repeat with the same corpus and duration for each mode in [the device protocol](../test/DEVICES.md).

    node windows/test/measure.mjs --seconds 60 > trial.json

The read-only collector samples Yomu and its descendants, including WebView2, about once per second. The JSON contains relative times, process counts, summed working sets and observed CPU time. No identifiers, paths or reader content are reported. Record `peak_ram_mib` as a sampled working-set sum. Shared pages may count twice and brief spikes may be missed. One fully occupied logical core is 100%. CPU deltas include only processes present at both samples. Check `intervals_with_process_changes` for churn. Measure startup, GPU memory, latency, energy and temperature separately. Run `node windows/test/metrics.test.mjs` on any platform to verify the aggregation with synthetic data.

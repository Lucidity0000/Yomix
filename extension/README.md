# Yomu for Chromium

This Manifest V3 extension uses the same offline dictionary and learner settings as its bundled reader. Its local storage belongs to the extension profile. The web app and other browser profiles keep separate data.

## Install

1. If building from source, run `npm ci` and `npm run extension` from the project root. The finished extension is in `dist-extension/`. For a packaged ZIP, extract the entire archive first.
2. In Chrome, open `chrome://extensions`. In Edge, use `edge://extensions`. Enable Developer mode and choose **Load unpacked**. Select the folder containing `manifest.json`. Your organization may restrict loading unpacked extensions.
3. Pin **Yomu** to the browser toolbar. Select **Open reader** in its popup to change preferences or restore items under **Settings → Learning → Too easy**.

## Read

Switching tabs keeps your current word toggles. The hidden tab drops its copy of your learning profile and releases temporary dictionary lookups after a minute. On return, it reads the latest profile and checks site access before displaying highlights. Erasing learning data or withdrawing access clears the old reading session.

- **Selection** is the default. Select ordinary page text, click the toolbar icon and press **Read selection**. The panel uses the selected passage as one learning unit. For unavailable pages, paste a non-sensitive passage into the reader.
- A privacy warning can mean a selection contains a possible code or private number. Select just the public passage. A year in context such as “in 2024” or “2024 年” is allowed unless the passage also looks sensitive. A bare four-digit number stays blocked.
- **Read from → Auto-detect** identifies English and Traditional Chinese locally for each visible paragraph, selection or subtitle cue. Choose **English** or **繁體中文** to override detection. If you return to Auto-detect, the last manual language is the fallback for ambiguous input.
- **Automatic reading** requires a separate grant for each site. Open the popup on a public reading page, choose **Enable automatic reading**, then approve browser access to that site. Automatic mode applies to the current page and later visits on approved sites. Refresh other already-open tabs to activate the overlay there. Use the popup to pause, exclude or turn off access.
- Click an underlined item to toggle its original. Tab to a replacement and press Enter to toggle by keyboard. Press Tab again to reach **Explain**, then Tab to **Pronounce** or the other actions. Escape dismisses the card. Hold Alt or use **Hold for originals** to reveal everything temporarily.
- Leaving an explanation preview visible for a full second records a lookup. An explicit explanation records one immediately. The button for a poor contextual match restores that occurrence without adding a lookup.

## Learn from a word or sentence

- For a word or short expression, select up to 96 characters in a visible passage and choose **Translate** in the toolbar popup. Approved automatic sites also show **Translate** beside the selection. Pick the intended meaning when there are several. A manual result can include a mastered term or a term outside your level range. **Explain** counts in a separate unit for this selection. The original paragraph and reading profile stay intact.
- Choose **Pronounce** beside **Explain** to hear the Japanese form or a full immersion sentence immediately. The button changes to **Stop** during playback. This action uses your saved speed and adds no lookup.
- In an explanation, **Listen** plays the dictionary reading and **Play example** plays the Japanese example. Use **Stop**, **Replay**, and the speed menu to practice. Only installed Japanese voices are eligible. If the browser has none, install a Japanese speech pack in your operating system and reopen the page. The kana and examples work without audio.
- Open **Why this word?** where a reviewed comparison is available. **Save** bookmarks the displayed form. To organize it, pick an existing collection before saving. Manage collections in **Open reader → Vocabulary → Saved**.
- The **Read selection** panel starts in **Mixed** mode. For a reviewed sentence, open a word's actions and choose **Try this sentence**. Tap the Japanese sentence to reveal the complete source. Use the panel's **Immersion** menu to try 10%, 25% or 50% of eligible sentences in this passage. Frequency changes affect upcoming choices. **Return to mixed** restores the previous word choices. The page itself keeps its original text.

## Follow captions

Enable one caption or subtitle track on a visible HTML video, then choose **Read enabled captions** in the popup. The extension reads the current WebVTT cue into a separate panel. Opening word actions or an explanation pins that cue while the host keeps control of playback. Dismiss the card to catch up, or close the panel to stop following. Seeking clears the pinned cue and changing tracks closes the panel. Select the new track in the player before restarting.

The integration supports a single accessible video and showing track on the main page. Embedded frames, protected media, live camera streams, custom players without exposed text tracks and multiple active players are skipped. For a local file, use the bundled reader's video mode.

## Optional on-device checks

The default overlay uses the offline dictionary. To check automatic replacements with a model, open the extension’s **Open reader → Settings → Translation & tutor**. Import the exact supported GGUF file, wait until installation finishes, then choose the model under **Automatic overlays**. Choose **Dictionary only** there to disable these checks. The setting is separate from the reader’s session engine and survives restarts. Site access still requires approval for each site.

The extension sends only the candidate phrase and nearby sentence context to a private extension document on this device. Context is limited to 94 characters on either side. No site can access that document. The checker uses a packaged WebAssembly worker and an installed model. It never sends automatic reading text to an external translator. An unverified, ambiguous or failed check leaves the original text on screen. A model can disagree with a correct translation. Battery saver uses the dictionary, and manual selections always use the dictionary. Choose **Clear translation cache** to discard past decisions.

The private extension document loads inference code on the first model check. Speech playback works without loading that code. Background tabs release reusable dictionary lookups after about a minute and rebuild them when needed.

## Scope and privacy

The extension uses temporary active-tab access for a requested selection. Automatic mode requires both a browser host grant and an enabled site profile. Browser grants apply to a protocol and hostname across all ports. Settings are keyed by hostname. No page text, URLs, screenshots or source offsets are saved in learning records. The extension requires no network service.

Automatic replacements sit on a separate, non-editing layer. They leave the page’s source text, links and native copy behavior intact. Only ordinary, visible text with reliable single-line placement is eligible. A passage can have no replacements. Examples include a low sampling rate, uncommon vocabulary, narrow source spans, overlapping UI or complex backgrounds. The selection reader supports up to 30,000 characters at a time. Embedded frames, editable areas, incognito tabs and recognized sensitive pages are skipped. Detection of private or financial pages is heuristic. Enable automatic reading only on trusted public reading sites and exclude sensitive sites explicitly.

## Verify

After building, run `node extension/smoke.mjs` from the project root with a local Chromium browser available to Playwright. Set `CHROMIUM_PATH` if needed. This test runs the generated popup, content and worker bundles against a local fixture with simulated browser messaging, permissions and storage. It checks selection translation, comparisons, offline voice requests, collection saves, immersion, external caption pinning, reversible selection and in-place interactions, hover timing, keyboard controls, reveal, lookup counting, sentence limits, undo, stale text removal, exclusions and pause behavior. Run an additional manual check on your target browser for actual installation, site permission prompts, navigation and persistence after restart.

For a separate installation test, run `node extension/installed.mjs` with recent Chromium and unpacked extensions permitted. The test asks Chromium to install the unmodified build into a disposable Playwright profile. It checks settings after a reload, requests a grant for a synthetic loopback page at `127.0.0.1`, checks automatic reading and correction, then revokes access. Other HTTP requests are blocked. If Chromium requires a visible permission dialog, set `HEADED=1` on a desktop and approve the temporary loopback grant. The test explicitly reports a skip when browser policy blocks unpacked extensions or a grant requires interaction in headless mode.

Set `MODEL_FILE` to the path of the supported Qwen GGUF to include real offline inference in both the extension reader and the offscreen document. A separate CI option `TEST_LOOPBACK_HOST=1` creates a temporary copy of the package with an install-time host grant limited to `http://127.0.0.1/*`. This exercises actual browser injection, registration, feedback, exclusion and, with `MODEL_FILE`, verified replacements. It leaves the production manifest untouched and does not cover the interactive permission prompt.

The extension build assembles its static model worker from the locked Wllama package and matching Wasm glue. After upgrading Wllama or the bundler, run the installed test with a real model to verify that the packaged worker still matches the inference runtime.

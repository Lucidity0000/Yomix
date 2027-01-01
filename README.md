# Yomix

Learn Japanese while reading English and Taiwanese Traditional Chinese. Tap a highlight and choose **Pronounce** to hear that Japanese expression, or choose **Listen** above the title to hear all replacements in order. Neither action records a lookup. **Explain** opens the meaning, examples and playback speed controls.

**4.0.2 release candidate** · [Installation](#distribution) · [Build from source](#build-and-verify) · [Verification](VERIFICATION.md) · [Previous 3.0 release candidate](https://github.com/Lucidity0000/Yomix/releases/tag/v3.0.0-rc.1)

This build combines the three proposed milestones in the [feature specification](FEATURES.md) on top of the [3.0 reader](SPEC.md). Existing app IDs, package filenames and storage keys retain the **Yomu** name. The Android APKs are debug builds and the Windows desktop executable is unsigned. Back up study records before changing installations.

**Auto-detect** is on by default. It identifies the main source language in a passage or selection on your device. For short or mixed passages, you can choose a source in the language menu or **New text**. A manual choice stays active until you select **Auto-detect** again. Japanese remains the target. Playback requires an offline Japanese voice installed on your device.

For the lowest memory use, keep **Dictionary only** selected. The reader loads examples as needed, releases temporary lookups after a minute in the background and keeps the open passage and highlights. Optional [local models](MODELS.md) still need enough memory for their weights. See the [memory measurements](VERIFICATION.md#memory-and-reading-performance) for the reader, extension and model imports.

## Try the new features

1. Set the source to **Traditional Chinese**, open **Sample texts → 搭錯車了** and tap **間に合った**. Tap **Explain** to see **まにあった**. Choose **Listen**, change speed and use **Play example** or **Replay**. Install an offline Japanese voice in your OS if prompted. Expand **Why this word?** to compare making it in time with catching up to someone.
2. Inside the explanation choose **Collections → New collection** and create **Travel**. In **Vocabulary → Saved**, type **まにあった** or **趕上** to find **間に合う**. Saving a second form adds it to the same entry. In the reader, **Unsave** removes the displayed form. The entry stays in its collections while other forms remain. In the vocabulary list, **Unsave all forms** removes the entire entry. Both actions offer **Undo**. Deleting a collection keeps the saved words.
3. Switch back to **Auto-detect**. Select a short expression and choose **Translate**. Try **bank** in English for multiple senses or **開冷氣** in Traditional Chinese. Only an explicit **Explain** on the selection records a lookup in its own reading unit.
4. Paste **I made it in time for the train.** in English with the default profile. Tap the highlight and choose **Try this sentence**. Tap the Japanese sentence for the source. **Overlay settings → Immersion → Occasional sentences** lets you choose 10%, 25% or 50% for this passage. Choose **Mixed** to switch back. Only exact matches from the small bilingual set qualify.
5. Choose **Open file** for a local video with SRT or WebVTT captions, a manga image or an EPUB or PDF. See [Reading local files](MEDIA.md) for navigation, OCR, supported formats and local resume positions.
6. For optional two-device sync, see [Sync setup](SYNC.md). You need a private HTTPS relay. Confirm pairing on both devices and press **Sync now** to exchange encrypted study records. If one device removed a bookmark while the other changed its forms or collections, choose which edit to keep. After importing a backup from your paired device, sync the device that made the backup first. Choose **Paired device** when prompted on the receiving device to count the copied activity once.

## Start reading

1. Open a sample, or choose **New text** and paste a passage. To read just part of the passage, select it before choosing **Read selection**.
2. Click or tap an underlined word to see its exact source text. Tap again to switch back. The action strip stays attached. Tap its flag to correct a translation without logging a lookup. Use **Explain** for kana, a meaning, a grammar or usage note and an example. **Doesn’t fit here** restores the original and suppresses that mapping in the same sentence context for this session.
3. Hold **Alt** or the eye control to see every original temporarily. Tab and Enter toggle one occurrence. Press the down arrow on a word to open its explanation, or press Tab after toggling and choose **Explain**. Escape dismisses the card.
4. In **Overlay settings**, choose one level, then a second to span a range. Pasted articles use independent limits for headings or paragraphs. A selection stays one unit. **In this text** lists 40 terms at a time. Choose **Show more** for the next group. All highlights remain available in the passage and through **Listen**. The density slider samples words and phrases that match the dictionary and preferences. **Settings → Reading** also offers separate difficulty endpoints, replacement lengths, register, interests and the explanation language.
5. Open **Vocabulary** to see bookmarks and lookup history or prioritize a wishlist. Find a past **Too easy** mark in **Settings → Learning → Too easy**. Search by kana, Japanese, an inflection or the meaning. Restoration makes the item eligible for future matches under the current preferences.
6. For a screenshot, choose **New text → Scan image**. Auto-detect uses both offline language packs. Review the recognized text and choose **Insert text**. Use a cropped, horizontal image with clear contrast. No background capture runs.
7. Try **Vocabulary → Dictionary** for exact or partial search across 10,346 distinct learning items, including kana, inflections and both source languages. Search for **悪くない** to see the form, reading and meaning together. The dictionary form **悪い** appears separately. Save individual items or add them to your wishlist. Import UTF-8 TXT or CSV files in **Wishlist**. The import takes one term per field, shows an editable preview and removes duplicates when saved.
8. **Settings → Learning** controls reverse recall and suggestions. Due words get priority in new passages and the **Review** tab. A voluntary **Remembered** action reschedules a review without adding a lookup. Tapping an underlined recall prompt simply reveals the Japanese. When a matching longer expression occurs, known forms can increase its priority. Related forms, example sentences and grammar notes are available under **Study with tutor**.
9. To try model checks and follow-up questions, choose **Settings → Translation & tutor**. Read the [model and privacy guide](MODELS.md) for hardware and license requirements. The local dictionary is the default. Model downloads, on-device automatic checks and cloud requests are optional. Credentials and service selection expire on reload.
10. On Android, Windows or in the extension reader, **Automatic overlays** lets you choose a separate installed model for permitted sources. This choice persists. Cloud, local API and VoxNexus settings apply only to manual requests in the reader. **Test connection** sends a fixed sample only when pressed.
11. Under **Settings → Data & privacy**, use **Back up** to copy your vocabulary or save a file. On a different installation choose **Import backup**, review the totals, then merge. A backup contains private study records in plain text. Duplicate counters take the larger value. Reimporting an older backup can bring back removed bookmarks and Too easy marks. Raw passages, settings, provider keys, application permissions and models stay out of backups.
12. **Check device** compares original text, the dictionary or your selected local model on built-in examples. See [verification](VERIFICATION.md) for results and outstanding release checks.

## Distribution

| Build | How to use it |
| --- | --- |
| Web reader | Serve the contents of `dist/` at a dedicated HTTPS origin or localhost. Check the offline status at the bottom of the page. If only text reading is ready, use **Retry download** while online to get the missing files. The browser extension is a separate download. Install from a supported browser for an app window and Web Share Target support. |
| Windows x64 desktop | Extract the whole archive and run Yomu.exe. This unsigned development build requires the Edge WebView2 Runtime. Use **Desktop access → Add app** to authorize a running process. See [Windows instructions](windows/README.md). |
| Windows portable | Extract `artifacts/Yomu-Windows.zip` and open `Yomu.html` in a recent Edge or Chrome. It embeds the reader and assets. The ZIP includes the extension. File storage depends on the browser, its policies and the exact file path. |
| Chrome or Edge | Follow the [extension guide](extension/README.md). Select text and invoke Yomu from its toolbar icon. Automatic in-place replacements need explicit permission per site. For shared progress across those sites, use **Open reader** in the extension. Configure profiles in that reader’s **Settings → Apps & sites**. |
| Android | The [Android development build](android/README.md) accepts **Share → Yomu** and Android’s text selection action. The default APK has no Internet permission. The separate **Yomu online** APK offers optional HTTPS downloads and cloud setup. Each package has its own local history. To try overlays on compatible public reading apps, enable each app under **Settings → Apps & sites → Manage apps** and grant Android Accessibility access. Use an up-to-date System WebView. |

Automatic access is off by default. Windows uses UI Automation, Android uses a user-enabled accessibility service with 19 predefined candidates and manual registration for additional public reading apps, and the browser extension uses permitted DOM text. They draw on a separate layer and skip unreliable placements. Sensitive-surface detection is heuristic. Enable only trusted public reading surfaces. Protected sources and apps without usable character positions may display no overlays. Use selection, sharing or the reader as appropriate.

## What the app saves

- Settings, site rules, bookmarks, wishlist terms, normalized sense IDs, lookup counts, review dates and mastery overrides are local to the installation. The web origin, the portable file, each browser profile’s extension, Windows desktop and Android each have their own storage. No account is required. Sync stays off until you opt in. Vocabulary backups include collections and saved forms and still accept the 3.0 format. Book positions and voice speed stay on the device.
- Raw passages, offsets, occurrence toggles, corrections and sentence counters stay in memory. Learning records contain no post text or URLs. The browser decides how long site data and offline caches are retained.
- Each posted passage or selection tracks explained items by sentence. A deliberate explanation counts immediately. A hover begins after 220 ms and must remain open for another second to count. A reveal alone never counts. After the limit, previously displayed highlights stay usable.
- New contexts can prioritize eligible items after 1, 3 and 7 days. A **Too easy** override preserves history and excludes matching senses across both source languages within the installation. The undo action also restores the current sentence contribution. Clearing the translation cache leaves learning data intact. Erasing learning records requires confirmation.

## Build and verify

Use Node.js 24 and npm. No API keys or translation service are required.

```sh
npm ci
npm run build
npm test
npm run benchmark
npm run preview
```

With the preview listening on port 3000, run `npm run test:ui` in a second terminal. The browser tests use Playwright and Chromium. Set `CHROMIUM_PATH` to your local executable if needed. For the Android package, follow [the Linux build instructions](android/README.md). `npm run dev` is for source development and omits production packaging and precaching.

The web build generates `dist/`, `dist-extension/`, `dist/yomu-extension.zip`, `artifacts/Yomu.html` and `artifacts/Yomu-Windows.zip`. The [Windows build](windows/README.md) produces `artifacts/Yomu-Desktop-x64.zip`. The [Android build](android/README.md) produces `artifacts/Yomu-debug.apk` and `artifacts/Yomu-network-debug.apk`. Repackage both after changing the reader. Keep signing keys private. The source archive excludes generated binaries, keys and model weights.

For a local release candidate, build the Android fixture with `python3 android/build.py --device-fixture`, finish the desktop package and run `npm run review`. After testing all three outputs from a clean commit, `python3 scripts/release.py` creates the web and source ZIPs, validates the archives, compares the bundled readers and writes `artifacts/SHA256SUMS.txt`. It never publishes anything. The debug APKs and unsigned desktop build are for evaluation.

### Tests

- `npm test` covers all 15 ranges, sentence counters, inflection and sense scope, preferences, grammar, recall, scheduling, the lexicon, corrections, model prompts, request cancellation, alignment, backups and Windows measurement aggregation.
- `npm run test:ui` covers keyboard, mouse and touch interactions, counting, offline restart and recovery, sharing, lessons, tutor consent and follow-ups, OCR, responsive layout and the extension. Chat API replies and Chrome extension APIs are fixtures. The portable file is served as a single offline document. The suite includes backup and import, listening with simulated voices, phrasebook search, sentence trials, local media, two-profile sync, multi-tab write recovery, nested Back navigation, 22 automated accessibility scans, the benchmark dialog and the offline review kit. Run `node test/media.mjs --portable` separately to check media in the standalone file.
- For a second set of web checks, install Playwright’s matching engines with `npx playwright install webkit firefox`. With the production preview running, `node test/web-engines.mjs` exercises mobile WebKit and desktop Firefox, including the dictionary tutor, offline reload, saved words and EPUB navigation.
- `npm run test:relay` opens an ephemeral loopback listener and a temporary SQLite database. It tests origin checks, transfer, persistence through a restart and shared erasure. It needs no production credentials.
- `npm run test:model` runs a real Qwen install, offline reload, generation, automatic checking, pause, deletion and history test. Provide the exact Qwen release in `artifacts/models/qwen.gguf` or set `MODEL_FILE`. See [model instructions](MODELS.md).
- `node extension/installed.mjs` runs an isolated installation test if the browser allows unpacked extensions. A skip leaves installation unverified.
- `node test/local-model.mjs --portable` tests offline use, scrolling, worker cleanup and history in the portable reader. Run with `--offscreen` to include the extension engine, or use `--legacy` on the web build to exercise IndexedDB fallback and migration. For Hy-MT3 or authorized PLaMo weights see [offline translator tests](test/TRANSLATORS.md).
- `python3 tools/test_voxnexus.py` tests the [VoxNexus connector](tools/VoxNexus.md) with a synthetic CLI. It requires a local test socket.
- `npm run test:providers` checks the Chat Completions and VoxNexus adapters using fixtures. See [provider checks](test/PROVIDERS.md) before any live test.
- `npm run review` creates `artifacts/Yomu-language-review.html` for offline language assessment. Export the ratings before closing it.
- Run `node android/smoke.mjs` and `node windows/smoke.mjs` after creating the respective packages. These use the actual bundled web documents and simulated OS events.
- `npm run benchmark` measures local dictionary matching and sampling in Node. It excludes UI rendering, inference and power. Use the [device checklist](test/DEVICES.md) and [measurements template](test/devices.csv) for real app permissions, overlay geometry, native interactions, energy, latency and fluent-reader review. These still require target devices and reviewers.
- After `npm run build`, run `npm run benchmark:memory` for a 5,000-passage session in Node and three fresh Chromium profiles. It uses local build files and synthetic reading material. No preview server or model is required. See [measurements and limits](VERIFICATION.md#memory-and-reading-performance).
- On Linux, `node test/import-memory.mjs` measures peak process memory while importing a local Qwen file. Use `--legacy` to test the IndexedDB fallback or `--tabs` to check worker memory when switching between two readers. [Reproduction steps](VERIFICATION.md#reproducing-the-measurements) cover other models and comparisons between checkouts.

## Dictionary and assets

The bundled dictionary contains 368 curated forms and 10,020 [additional entries](lexicon/README.md) with credited examples. The extended data combines JMdict, CC-CEDICT, WordNets and Tatoeba. See [source notices and license terms](lexicon/NOTICE.txt). The automated mappings, topic assignments and JLPT estimates can be wrong. The 6,647 unrated entries only appear in the full N5–N1 range. The 3,854 Chinese mappings supported only by a single shared gloss are search-only for that language. Matching favors coherent phrases and skips uncertain contexts. It is possible for a passage to have no highlights.

Original assets include the sample stories, curated bilingual notes and coastal illustration. The build collects dictionary and third-party notices in `NOTICES.txt`. Japanese and Traditional Chinese use available system fonts.

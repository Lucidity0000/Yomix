# Yomu

Yomu is an offline Japanese reader for English and Taiwanese Traditional Chinese. It implements the dictionary-first release in [Language Overlay](SPEC.md), with an opt-in browser overlay, a portable reader and an Android share target.

## Start reading

1. Open a sample, or choose **New text** and paste a passage. To read just part of the passage, select it before choosing **Read selection**.
2. Click or tap an underlined word to see its exact source text. Tap again to switch back. The action strip stays attached. Use **Explain** for kana, a meaning, a grammar or usage note and an example. **Doesn’t fit here** removes a poor match from this passage.
3. Hold **Alt** or the eye control to see every original temporarily. Tab and Enter toggle one occurrence. Press the down arrow on a word to open its explanation, or press Tab after toggling and choose **Explain**. Escape dismisses the card.
4. In **Overlay settings**, choose one level, then a second to span a range. The density slider samples words and phrases that match the dictionary and preferences. **Settings → Reading** also offers separate difficulty endpoints, replacement lengths, register, interests and the explanation language.
5. Open **Vocabulary** to see bookmarks and lookup history or prioritize a wishlist. Find a past **Too easy** mark in **Settings → Learning → Too easy**. Search by kana, Japanese, an inflection or the meaning. Restoration makes the item eligible for future matches under the current preferences.

## Distribution

| Build | How to use it |
| --- | --- |
| Web reader | Serve the contents of `dist/` at a dedicated HTTPS origin or localhost. Allow the first production load to finish before going offline. Install from a supported browser for an app window and Web Share Target support. |
| Windows portable | Extract `artifacts/Yomu-Windows.zip` and open `Yomu.html` in a recent Edge or Chrome. It embeds the reader and assets. The ZIP includes the extension. File storage depends on the browser, its policies and the exact file path. |
| Chrome or Edge | Follow the [extension guide](extension/README.md). Select text and invoke Yomu from its toolbar icon. Automatic in-place replacements need explicit permission per site. For shared progress across those sites, use **Open reader** in the extension. Configure profiles in that reader’s **Settings → Apps & sites**. |
| Android | The [Android development build](android/README.md) accepts **Share → Yomu** and Android’s text selection action. It contains the reader and requests no Android permissions. Use an up-to-date System WebView. |

The extension leaves the original page text intact. It draws on a separate layer and skips spans that it cannot reliably place. Site and field checks for sensitive content are conservative heuristics. Only enable automatic access on trusted public reading sites. For other Windows apps and Android, use the separate reader with pasted, selected or shared text. This release has no system-wide screen capture or drawing service.

## What the app saves

- Settings, site rules, bookmarks, wishlist terms, normalized sense IDs, lookup counts, review dates and mastery overrides are local to the installation. The web origin, the portable file, each browser profile’s extension and Android each have their own storage. No account or cloud sync is involved.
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

The build generates `dist/`, `dist-extension/`, `dist/yomu-extension.zip`, `artifacts/Yomu.html` and `artifacts/Yomu-Windows.zip`. The Android build produces `artifacts/Yomu-debug.apk`. Keep signing keys private. The source archive excludes generated binaries and keys.

### Test coverage and remaining checks

- Engine tests exercise all 15 ranges, inflection and sense scope, density, context checks, length, review timing, register, wishlist priority and cache clearing.
- Reader tests cover mobile and desktop interactions, one-second hover qualification, copy, temporary reveal, selection, offline restart, saved learning history, filtered restore, failed writes, cross-language eligibility and large and small layouts. The portable HTML is tested as a single document in an offline browser fixture because this environment disallows local file navigation.
- The extension tests use local page fixtures and simulated Chrome permissions, messaging and storage. Managed Chromium here blocks loading an unpacked extension. The APK tests check its signatures, structure, permissions and embedded reader. Native install, real browser permission dialogs, Windows file handling, Android share intents, Back and rotation still need checks on target devices.
- The benchmark measures local dictionary matching and sampling in Node. It excludes display, power and device performance. The device comparisons and independent fluent-speaker review described in the spec remain release work.

## Scope and assets

The original dictionary includes 300 entries covering 288 senses, with usage notes in both source languages. JLPT levels are estimates. Unrecognized or ambiguous passages may yield few or no replacements. The optional model and cloud pilots, open-ended tutoring and OCR are outside this dictionary build.

The sample stories, bilingual glosses and Japanese examples were written for this project. The coastal banner is an original generated illustration. The build collects the notices for React, Lucide, DM Sans and Lora in `NOTICES.txt`. Japanese and Traditional Chinese text use available system fonts.

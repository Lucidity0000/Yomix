# Yomix 4.0.2 release candidate verification

This evaluation build combines the proposed 3.1, 3.2 and 4.0 milestones in [FEATURES.md](FEATURES.md). It builds on the 3.0 code at `ad9d0bf`. No production distribution or public sync service is part of this build.

## Release decision

**Ready for controlled evaluation. Public distribution remains on hold.** No physical Windows or Android device was attached to the Linux build environment. The signed production builds, native interactions, fluent-language review and production sync deployment below still need verification. Automated tests cover specific scenarios and cannot guarantee the absence of defects.

## Memory and reading performance

The comparison starts at [`fec6239`](https://github.com/Lucidity0000/Yomix/commit/fec623909f975653d1bf9f2c527025dfda3b0fa0), which already includes the daily reading fixes below. The updated reader measurements use [`22c4f55`](https://github.com/Lucidity0000/Yomix/commit/22c4f55f707da932b7ea8facc08d890d3222f6a4). Both builds used the same production settings, sample texts, Chromium 156.0.8078.79 and test script. Values are median MiB over three fresh Chromium profiles on Linux.

| Reading stage | Before | Updated | Reduction |
| --- | ---: | ---: | ---: |
| Extension without grant | 8.08 | 3.38 | 58% |
| Extension reading | 16.07 | 5.67 | 65% |
| Extension hidden 61 s | 16.07 | 4.38 | 73% |
| Extension with 5,000 saved words | 16.95 | 6.43 | 62% |
| Extension with 5,000 words hidden 61 s | 16.95 | 4.52 | 73% |
| Extension after withdrawing access | 17.03 | 4.61 | 73% |
| English reader | 19.10 | 7.43 | 61% |
| Both languages | 22.56 | 8.54 | 62% |
| Dictionary search | 24.86 | 10.97 | 56% |
| Back to reading | 24.89 | 8.73 | 65% |
| 5,000-cue track | 30.43 | 9.95 | 67% |
| After closing video | 25.22 | 9.18 | 64% |
| 900-paragraph article | 28.03 | 11.62 | 59% |
| After replacing article | 26.29 | 10.28 | 61% |
| Reader hidden 61 s | 26.32 | 8.54 | 68% |
| Reader with 5,000 saved words | 20.07 | 8.19 | 59% |
| 5,000 saved words | 20.45 | 9.23 | 55% |
| 5,000-word history search | 22.80 | 10.26 | 55% |
| History word card | 22.82 | 10.38 | 55% |
| After vocabulary | 22.97 | 9.35 | 59% |

`test/memory.mjs` measures the main JavaScript heap plus backing storage after two animation frames and forced garbage collection. The extension fixture runs the packaged content script with simulated Chrome permissions. The hidden-tab checks simulate 61 seconds in the background and verify that highlights return. These measurements exclude native memory, other processes, worker heaps and peak allocations. Device RAM and battery use need separate measurements.

The reader retains the current highlights when it releases reusable lookups. A hidden extension tab releases the learning profile right away and rereads it before showing highlights. Tests covered a pause, erasure and withdrawal of site access while hidden. A long scroll keeps visible checks running, cancels checks that leave the screen and delays replacements until scrolling stops. Long articles update in groups by source position. Their text remains selectable, including original wording across paragraph breaks.

In a separate Node 24.22.3 test, keeping 5,000 one-highlight passages added 11.42 MiB before and 1.92 MiB after the change (83% less). This is the median of three runs measuring heap and ArrayBuffer growth after garbage collection, with dictionary matching already warm.

In a separate 35-cycle test, each cycle opened a new 900-paragraph article, scrolled to its last highlight, revealed the originals, replaced it with a short passage and visited Dictionary. On returning to the short passage, Chromium reported 343 DOM nodes and 218 event listeners each time. Live JavaScript memory measured 9.03 MiB after the first cycle, 9.82 MiB after cycle 15 and 9.97 MiB after cycle 35. In a separate run, the test found a unique article marker in a heap snapshot while the article was open. It found no markers in the snapshot after replacing it or after eleven cycles.

### Packaged readers

A separate test compared the same two revisions in 24 fresh, offline Chromium profiles on Linux. Each edition ran three times per revision, alternating which revision went first. The test loaded the Android reader documents at 390 × 860 pixels and the Windows reader documents at 1,280 × 820. It checked 電車 in the English article, switched to 搭錯車了 in Traditional Chinese, then checked 間に合った. Neither step requested OCR or inference files separately.

For the baseline, the test used Android assets, the portable reader and the desktop bridge built from `fec6239`. For the update, it extracted the reader files from both APKs and both Windows archives. The desktop fixture simulated the WebView2 message channel. These medians cover the live JavaScript heap and backing storage in MiB after collection. They exclude native views, accessibility services and other system processes.

| Edition | English before | English updated | Both languages before | Both languages updated |
| --- | ---: | ---: | ---: | ---: |
| Android offline | 19.05 | 7.37 | 22.58 | 8.52 |
| Android network-enabled | 19.05 | 7.37 | 22.58 | 8.53 |
| Windows desktop | 26.86 | 9.58 | 30.37 | 10.72 |
| Windows portable | 20.78 | 9.10 | 24.27 | 10.22 |

### Word details and startup

- Opening a card now searches only the sentence blocks that contain the word. A direct search through the complete dataset returned the same ordered example IDs for every eligible form. The index adds 23,015 bytes to the generated dictionary module.
- In a separate comparison against [the build before the example index](https://github.com/Lucidity0000/Yomix/commit/1fb59856287a49712949840e80921b4e39dcf924), the median time from a scripted click to an open dialog fell from 240 to 127 ms. Six pairs of fresh offline 390 × 844 Chromium profiles opened 倍増, 速い, クラッチ, 紫陽花, どうしても and 牛乳 in Dictionary. All dialog text matched. The median additional JS memory after opening fell from 1.14 to 0.67 MiB. Timing is sensitive to machine load and excludes the final screen paint.
- The Windows desktop reader loads its verified local OCR, PDF and inference files on demand. The startup document is 2.67 MB before bridge injection. The portable document is 15.54 MB because it contains all six files. It streams the compressed scripts and passes each already compressed OCR language file directly to the worker.
- Android can reopen a reader after its WebView renderer is reclaimed. The replacement does not replay a share, file picker result or speech request. Saved learning data persists. An in-memory passage may be lost. WebView process loss was simulated in a JVM harness and still needs a device test.
- The EPUB test disables native decompression and reopens a saved page. After streaming the book for its fingerprint, the decoder read 66,585 bytes from the 1,049,842-byte test archive. It avoided loading the unused chapter and cover in full. Browsers without Web Streams still use a whole-file fallback.

### On-device models

| Wllama CPU buffer | Before | Updated |
| --- | ---: | ---: |
| Qwen compute | 9.70 MiB | 2.43 MiB |
| Qwen key and value cache | 18 MiB | 18 MiB |
| Hy-MT3 compute | 14.39 MiB | 3.57 MiB |
| Hy-MT3 key and value cache | 96 MiB | 64 MiB |

These sizes come from the runtime logs for the pinned GGUF files with one CPU thread. Model buffers were 403.20 MiB for Qwen and 1,281.11 MiB for Hy-MT3. The weights still dominate memory use. Changing the batch sizes and translator context limits does not shrink the model files.

In a paired diagnostic using Qwen, the same 100 examples, prompt, temperature and sampling seed produced identical verification decisions with and without early rejection. Checking the streamed text reduced nonempty output chunks from 304 to 125. An incomplete match never authorizes a replacement. The reader still checks the final form, register, study preferences and exclusions before showing a translation.

The offline device check used the 100 built-in travel and daily reading examples in English and Traditional Chinese. Each model ran again on the same examples. The model must independently produce the vetted Japanese form to make a substitution.

| Check | Exact forms | Left unverified | Incorrect substitutions | Request errors | Repeat cache hits |
| --- | ---: | ---: | ---: | ---: | ---: |
| Dictionary | 100 | 0 | 0 | 0 | N/A |
| Qwen | 17 | 83 | 0 | 0 | 100 / 100 |
| Hy-MT3 | 62 | 38 | 0 | 0 | 100 / 100 |

The counts describe exact wording on one small corpus. Other valid translations can be rejected. A cache hit reuses the previous decision, including an unverified result. The device check uses the overlay cache. Normal reader translations have a separate 64-entry cache. The dictionary remains the default for immediate offline reading.

### Importing a model

The table shows **additional peak PSS in MiB** while importing the verified 409 MiB Qwen file into a new disk-backed Chromium profile. Each number is the median of three runs. The benchmark samples Linux proportional set size every 100 ms for the browser processes present at the start of import. The group includes the renderers. Baseline memory is subtracted within each run. The sample interval may miss short peaks.

| Storage | Renderer before | Renderer updated | Group before | Group updated |
| --- | ---: | ---: | ---: | ---: |
| Origin private file system | 108 | 21 | 112 | 24 |
| IndexedDB fallback | 136 | 25 | 495 | 433 |

The IndexedDB fallback keeps an independent copy even when the original file moves. Chromium can hold most of that copy in browser memory while saving. Private windows may also keep file storage in memory. The test checks file size and the GGUF header after reload, then removes the model. These numbers exclude inference.

### Switching between two readers

A second tab that starts a model now asks hidden readers on the same origin to release idle weights. An active request can finish first. A visible reader keeps its worker. If the browser blocks cross-tab messages, the normal idle timer still applies. Returning to a tab may require another cold start for a new question.

These are median **total renderer PSS in MiB** in three paired Chromium runs. Each profile imported Qwen once, then translated the same word in the first tab, in the second tab and again in the first. Headless tabs simulated visibility. The model, storage and cross-tab messages were real. Each measurement came 1.25 seconds after a correct answer, so it excludes temporary peaks during loading.

| Active tab | Before | Updated | Live workers before / updated |
| --- | ---: | ---: | ---: |
| First | 592 | 594 | 1 / 1 |
| Second | 1,101 | 617 | 2 / 1 |
| Back to first | 1,097 | 633 | 2 / 1 |

### Reproducing the measurements

Run `npm ci`, `npm run build` and `npm run benchmark:memory` with Node 24 and Chromium available. Use `CHROMIUM_PATH` to select the same executable across runs. To compare an older build, set `YOMU_DIST` and `YOMU_EXTENSION_DIST` to its built directories when running `node --import tsx test/memory.mjs`. Run `node --expose-gc --import tsx /path/to/updated/scripts/session-memory.mjs` from each checkout to measure its session code. [The device checklist](test/DEVICES.md) covers repeat visits and full checks with local models.

On Linux, run `node test/import-memory.mjs` with a local authorized Qwen file at `artifacts/models/qwen.gguf`. Set `MODEL_ID` and `MODEL_FILE` together for another supported model. Set `YOMU_BASELINE` to the other checkout with its dependencies installed to alternate the builds. Use `--legacy` to disable file storage or `--private` to test a private context. Use `--tabs` with Qwen to include the two-reader test. The two-reader comparison used the model runtime in [`0813db7`](https://github.com/Lucidity0000/Yomix/commit/0813db7caa52bc69a00e0db140c3f986470bbcfb) before cross-tab release. No model is downloaded by the benchmark.

## Daily reading fixes since `5b61e8c`

- **Language** — The dictionary distinguishes 悪くない from 悪い and 気にしないで from 気にする. Chromium checked the Japanese form, kana, meaning and separately labeled base for all 37 entries without a standalone headword in both Saved and History, with English and Traditional Chinese explanations. Context checks leave uncertain uses of “row”, “bow”, “a little”, 粉絲 and 好熱心 intact. These fixtures cover specific errors. They do not measure translation accuracy in general.
- **Saved words** — The reader can remove one form, preserve the remaining forms and collections, and undo removal. The two-tab test retries a failed wishlist removal after the other tab saves a new term.
- **Two devices** — The SQLite tests cover simultaneous bookmark removal and edits, backup imports in both sync orders, retries after a lost acknowledgement and independent lookups. See [Sync setup](SYNC.md) for the choice of backup source and the limits of matching earlier records.
- **Overlays** — The Chromium fixture checks hidden clocks, unrelated visible counters, changes that move the source text, protected fields, years in prose and private codes. Browser policy disabled actual unpacked installation here. The Android engine caps recent rows, group counters and heading associations at 512 each. Revisiting older text can start a fresh counter.
- **Browser timing** — The embedded reader is about 15 MB. Some first loads exceeded the original test timeouts on this shared Linux host. The reader, Windows and sync tests allow 20 seconds for navigation and retain the existing interaction timeouts. Browser policy blocked direct file navigation in this environment. Portable tests transfer the HTML into isolated offline browser profiles. Opening the file directly on Windows remains unverified.

## Pronunciation and auto-detect in 4.0.2

**Pronounce** plays a selected Japanese form or an immersion sentence. **Listen** above the article title plays the replacements in reading order. Unrevealed recall prompts stay silent. The existing glossary still controls playback speed. All pronunciation uses local Japanese voices and requires no microphone. It leaves the lookup history and sentence limit unchanged.

**Auto-detect** uses the main writing system in a passage or selection. It can use a different source language for each book page, caption or manga bubble. It defaults to the previous source when the input contains no language clues. It recognizes only English and Traditional Chinese. A mixed passage, short name or inaccurate scan can lead to the wrong choice. Select a language manually when needed. The choice persists until you select **Auto-detect** again.

| Check | Result |
| --- | --- |
| Production build and unit tests | TypeScript and Vite completed. All 165 TypeScript tests and three Windows metrics tests passed, including language detection, migration, manual overrides, subtitle fallbacks and OCR language packs. |
| Phone controls | Offline Chromium with simulated voices verified pronunciation of 電車 and 間に合った, sentence playback, list and ordered playback, cancellation between words, missing voice feedback, no lookup writes and source detection from just the selected text. The action card fit at 320, 360, 390 and 430 CSS pixels. |
| Accessibility | All 22 automated axe-core WCAG 2.0 and 2.1 A/AA scans passed on light desktop and dark phone layouts. These include the new language menu and pronunciation strip. |
| Packages | The browser extension fixture exercised selection, caption and paragraph detection, cancellation, pronunciation, grant checks and language overrides. Both debug Android packages passed signature checks. Chromium fixtures exercised the packaged Android and Windows documents and simulated overlay events. |
| Web compatibility | Two clean profiles for each engine passed English and Traditional Chinese reading, dictionary tutoring, bookmarking, offline restart, dictionary search and offline EPUB navigation. Playwright used WebKit 27.2 with a touch viewport and Firefox 162.0.1 on Linux. |
| Hardware | Audio output on real phones, Japanese voice availability, native overlay placement and signed production builds remain unverified. |

The browser test waits for **Ready for offline reading** before disconnecting and reloading the page. An earlier Firefox run timed out while polling the internal worker state for 18 seconds. Waiting for the reader’s status uses the same 65-second startup budget as the app. No product timeout changed for this test.

### Reading controls on smaller screens

Previously, the floating eye covered article text and the file menu opened 77 pixels beyond the left edge of a 390-pixel screen. Book, manga and subtitle views also hid their reveal control on phones. Phones now reserve space in the bottom bar for the 44-pixel hold button. Small tablets leave space alongside the page. Menus size themselves to their longest option.

`test/reader.mjs` checks touch release and cancellation, navigation and text clearance, and menu bounds. `test/media.mjs` opens the text-size menu on a 320-pixel screen and holds and releases the eye over a pair of subtitles. A separate Chromium layout sweep checked the reader, book, manga and video screens at 27 widths from 280 to 1,280 pixels.

### Mobile startup repair

The main script no longer uses a regular expression that fails to parse on Safari through 16.3. The reader shows a startup message if the script cannot load. A failed optional download no longer prevents a fresh reader installation. Online navigation checks the host for current content and sign-in requirements. A network failure can fall back to the cached reader, including when the link has a query string.

The mobile Chromium fixture in `test/availability.mjs` returned a 503 for the Traditional Chinese OCR data and an HTML page for the PDF worker. Text reading survived an offline restart. Retry downloaded the missing files, left the cached English data intact and enabled a second offline launch with both files. No extension archive was requested. The fixture checked that an online 401 reached the browser and verified recovery after the simulated session resumed. Older Safari devices and private account sign-in on a phone remain untested.

### Keeping offline files during updates

The web reader keeps optional files by URL and SHA-256 digest, independently of the reader version. During the first upgrade, browsers with Web Streams verify the previous files as they copy them into the new cache. Later releases can reuse matching files in place. Up to three missing files download at a time. Browsers without the required stream APIs fetch fresh files with browser integrity checks on the first upgrade.

Two mobile Chromium profiles started from `fec6239`, opened the same Chinese sample, explained and saved 間に合った, and updated to the new reader code. The first used the previous offline installer and the second used the updated one. The loopback server disabled the HTTP cache. Counts below include only optional responses, before HTTP compression.

| Installer | Optional files requested | Response bytes |
| --- | ---: | ---: |
| Previous | 17 | 21,505,979 |
| Updated | 2 | 4,099,793 |

Only the notices and the OCR worker changed. After service worker activation, a fresh offline navigation loaded the updated reader. The bookmark, history and preferences survived, kana search worked and all 17 support files matched the build. The upgrade can temporarily need space for both copies while the older reader is active.

`node test/availability.mjs` also simulates an interrupted upgrade. It supplies obsolete PDF code in the old cache and from the server. The reader rejects both copies, keeps OCR and local inference resources available offline, and retries just the missing worker. A further change to the reader version requires no optional downloads.

An additional upgrade started with a production build of [v3.0.0-rc.1](https://github.com/Lucidity0000/Yomix/tree/v3.0.0-rc.1) in a temporary mobile Chromium profile. The test saved and explained 間に合った in a Chinese sample, exported a vocabulary backup, updated in place and restarted offline. The saved form, history, language and reading preferences survived. A second offline profile imported the old backup twice without duplicating the counts. This tests the web reader and its backup format. Native app upgrades still need device testing.

## Archived 4.0.1 evaluation

The results below are from the previous release candidate. They include checks that were outside the scope of the pronunciation and language update.

### Changes since 4.0.0

- Repaired blank vocabulary screens caused by malformed local rows. Valid entries survive. Sync stops when a damaged record could affect a merge. Unreadable local storage requires explicit confirmation before reset. A retry after a failed save can no longer remove a concurrent bookmark.
- Made Back dismiss the top panel and return focus on mobile. A delayed history event no longer closes the next card. Undo restores all occurrences suppressed by the same mark.
- Fixed missing prose in nested EPUB markup, caption overlap counting, PDF permission checks, position recovery, and stale OCR responses after a page or region changes.
- Fixed double counting of identical history at first sync, recovery from interrupted enrollment and rejection of stale updates after retries. The relay keeps a retired random identifier to prevent an erased pairing from being recreated.
- Rechecked site permission and pause state before extension saves and voice requests. Updated Android speech callbacks and file selection so an old result cannot be delivered to the next document.

### Automated checks

| Area | Evidence from Linux |
| --- | --- |
| Build and core behavior | The production TypeScript and Vite build succeeded. An independent installation from the lockfile reproduced the same web index and standalone HTML byte for byte. The eleven TypeScript test files and the Windows metrics file passed 118 individual tests in total. Three Android metrics tests passed. |
| Reader | Headless Chromium exercised the 220 ms preview, the one-second threshold, pinning without a duplicate lookup, original copy, touch, keyboard, limits, correction, undo, restoration, quota failures and offline restart. Simulated Japanese voices checked kana, example requests, playback speed, cancellation and missing-voice handling. |
| Accessibility | axe-core ran 18 scans covering WCAG 2.0 and 2.1 A/AA rules on nine light desktop and nine dark phone layouts. After contrast and control label fixes the scans reported zero violations. Keyboard and emulated touch checks also exercised card focus and nested Back behavior. |
| Dependencies | The npm lockfile audit and the NuGet check including transitive Windows packages found no published advisories in their configured sources. |
| Vocabulary | The offline station case saved 間に合った from Chinese and 間に合う from English, searched the same entry three ways after reload, and kept it after deleting one of two collections. Tests covered malformed records, repeated import and older backups. Selection checks covered bank, unknown words and 開冷氣 at the sentence limit. |
| Immersion | The default profile found a target in each of the 10 English and 8 Traditional Chinese pairs. Tests covered trials, mixed mode, frequency changes, exact polarity, level and mastery exclusions, sentence counts and recovery of the source. |
| Local files | Chromium exercised synthetic WebM playback, SRT and WebVTT cues, seek and track changes, EPUB reflow and resume, PDF rendering and text, explicit OCR, bubble correction, zoom, rotation and the linked panel in both the web and portable readers. |
| Sync | Eighteen integration tests used the SQLite relay and encrypted records. A separate local HTTP test verified allowed origins, persistent storage and shared erasure after closing and restarting the relay. Checks included concurrent edits, retries after lost replies, conflict choices, revocation, offline edits, restoration and erasure. Separate Chromium profiles exercised consent, pairing, an encrypted transfer, collection persistence, shared erasure and isolation of the offline APK origin. |
| Android | Both debug packages passed signature and manifest checks, plus Java policy and placement tests. The offline build requests no manifest permissions. The network build requests INTERNET. Chromium ran the web documents extracted from both APKs with simulated app data. |
| Windows | Cross-built the self-contained x64 shell with .NET 10. The package contains 421 files. Chromium exercised the packaged reader and bridge with simulated Windows messages, including stale placements, speech, save, explanation, consent, revocation and offline use. |
| Optional providers | All three provider fixtures passed, including rejection of a deliberately unverified reply. Five Python tests passed against the synthetic VoxNexus connector. |
| Browser extension | The extension fixture exercised the packaged content scripts, synthetic caption tracks, translation, permission changes, comparison, voice requests and phrasebook membership. The installed-extension test skipped because the administrator disabled loading unpacked extensions in this Chromium installation. |

In a local Node.js 24 run, 4,000 warm dictionary sampling operations had a median of 0.1091 ms and a 95th percentile of 0.3963 ms. Peak RSS for the benchmark process was 182.0 MiB. These figures exclude the UI, OS overlays, OCR, models and device power use.

### Remaining checks and limitations

- Follow the [device checklist](test/DEVICES.md) on real Windows and Android hardware. Verify system voices in airplane mode, codec support, native overlay placement, screen readers, large text, Back and Escape, real grants, revocation, power saving, energy, latency and memory. The APKs are debug-signed and the desktop executable is unsigned.
- Fluent Japanese speakers familiar with each source language still need to assess the four comparison sets and 18 exact sentence pairs. Other sentences stay in ordinary mixed or source text. Immersion is available in the prose reader and the browser selection panel. It is separate from captions, manga and book reading.
- OCR is fallible, especially on stylized and vertical Chinese print. Tesseract emitted unsupported parameter warnings for the Traditional Chinese training data during testing. Review the preview before accepting it. PDF column order depends on the document text layer. Subtitle sentence grouping uses timing, punctuation and speaker cues. See [MEDIA.md](MEDIA.md).
- [Sync](SYNC.md) needs a private HTTPS relay and separate confirmation on both devices. Matching pre-pair records count once. When older aggregate totals diverge, the user chooses whether the histories share a backup. Older records lack event IDs, so partial historical overlap cannot be determined exactly. Live deployment and an independent security review remain outstanding.
- Optional large language model weights and live provider accounts were outside this run. Earlier results below apply only to the named 3.0 build.

---

## Archived results for the Yomu 3.0.0 release candidate

This build supports English and Taiwanese Traditional Chinese readers learning Japanese. The offline dictionary remains the default. The local checks below were performed in a Linux development environment. The Android packages are debug builds. The Windows x64 executable is unsigned. Public distribution still requires the device, review, licensing and signing checks listed below.

### What changed

- Added opt-in on-device checks for permitted automatic overlays on Android, Windows and Chromium. Candidate checks use the selected local model, without cloud fallback. Selection and manual study remain usable offline. Invalid placements, uncertain results and stale responses leave the source intact.
- Added Hy-MT3 1.8B Q4_K_M alongside Qwen 2.5, both PLaMo sizes and the optional VoxNexus connector. A manual provider test sends a fixed example without the reader's text. Model setup checks pinned file size and SHA-256. Weights and credentials are excluded from distribution.
- Expanded coverage to 10,346 distinct learning items with 368 curated forms. Preserved the 10,020 previous extended IDs, including a sense promoted to curated coverage. Added tests for coherent phrases, misleading homographs, company names and negation. All 3,854 low-confidence Chinese aliases remain search-only for that language.
- Added local vocabulary export and merge, a bilingual offline measurement tool, and a separate anonymous reviewer form. Backups contain learning data in plain text. Reimporting can restore old exclusions and bookmarks. No provider credentials, browsing data, source permissions or settings transfer.
- Added an Android test article app, Android and Windows measurement tools, operator-configured Android release signing and Windows reader integrity checks.

### Verification and limits

| Area | Evidence from this build |
| --- | --- |
| Build | Production web reader, portable HTML, Manifest V3 extension, both Android APKs, test fixture APK and Windows x64 self-contained shell built. TypeScript and both native bridge checks passed. The dictionary is bundled for offline use. Vite reports a large JavaScript chunk of 1.45 MB before compression. |
| Regression tests | 83 TypeScript tests passed. Three Android metrics tests and three Windows aggregation tests passed with synthetic inputs. The device tools require real target systems for live readings. |
| Reading experience | Covered all 15 JLPT ranges, stable density, word and phrase scope, two-tap reveal, keyboard and touch, the 900 ms and one-second preview threshold, per-unit limits, joint sentence undo, restored exclusions, filtered restore and simulated write failure. The reader passed 18 viewport checks. |
| Privacy and transfer | Offline restart, no external requests in offline browser fixtures, cloud consent boundaries, session-only secrets, cache clearing, pause, cross-tab erase and recovery passed. Backups passed download, paste, malformed UTF-8, size limits, cancelled reads, quota errors, retries and repeat merge in a clean profile. |
| OCR and tutor | Web and portable OCR recognized the English and Traditional Chinese test images. The Chinese data logged legacy-parameter warnings. Grammar and kana references, follow-ups and actual offline Qwen generation passed. Generated explanations can be wrong. |
| Installed extension | Chrome for Testing loaded the production package, saved settings across reload and ran Qwen in the reader and offscreen document. A separate test copy with a loopback-only install grant passed four checks, including automatic insertion and exclusion. The production manifest has no required host grants. The ordinary interactive site-grant prompt remains a manual check. |
| Windows | The x64 WPF shell was cross-compiled. The 418-file desktop package verified. Chromium exercised its actual reader and bridge using simulated Windows messages and real Qwen. Visibility preflight, clipped spans, cancellation and stale replies were exercised. This does not certify WPF, UI Automation or keyboard behavior on Windows. |
| Android | The APKs passed v2/v3 verification. The offline reader requests no manifest permissions. The online reader requests INTERNET. Both require separate accessibility consent for external overlays. Java tests and the bundled web documents passed simulated tests for app rules, 160 scroll transitions, profiles, scaling, OCR, switching apps and thermal fallback. Qwen ran on the offline package's code in Chromium. No phone or emulator ran the APKs. |
| Optional engines | Hy-MT3 verified, loaded, generated Japanese, cancelled and retried, reloaded and uninstalled in a temporary browser profile. A private profile could not store this 1.35 GB model. Qwen passed web and portable offline integration, including migration from older storage. Both PLaMo sizes passed setup tests without weights. The live loopback chat API ran Qwen on two synthetic inputs and safely rejected both results. Provider fixtures and five synthetic VoxNexus connector tests passed. Cloud replies were simulated. |

### Bilingual measurements

The built-in travel-daily-1 corpus contains 50 English and 50 Traditional Chinese prompts. Each has one eligible reference form. The app also checks 24 ambiguous contexts separately. The two-pass browser check uses default study rules, clears the matching index and result cache and unloads the selected model before the first pass. Each timing includes the display update and two animation frames. The second pass reuses both accepted and rejected decisions. Original text and dictionary mode do not perform model lookups.

| Mode | First pass median | First pass p95 | Matched | Unverified | Repeat median | Repeat cache hits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Original | 33.4 ms | 41.4 ms | — | — | 33.3 ms | — |
| Dictionary | 33.3 ms | 45.8 ms | 100 | 0 | 33.3 ms | — |
| Qwen 2.5 0.5B | 550.6 ms | 851.7 ms | 19 | 81 | 33.3 ms | 100/100 |
| Hy-MT3 1.8B | 4317.8 ms | 5586.9 ms | 60 | 40 | 33.3 ms | 100/100 |

Hy-MT3 confirmed 32 English and 28 Traditional Chinese forms. Qwen confirmed 9 English and 10 Traditional Chinese forms. An earlier Qwen pass confirmed 18 of 100, with the rest left unchanged. Sampling can vary. The default dictionary matched all 50 references per language by design. Hy-MT3 gave more exact confirmations than Qwen, but took over four seconds per uncached request at the median on this system. Use dictionary mode for ordinary reading unless you prefer stricter confirmation and can tolerate the delay.

The model revisions were Qwen 2.5 0.5B Instruct Q4_0 at `9217f5db79a29953eb74d5343926648285ec7e67` and Hy-MT3 1.8B Q4_K_M at `02969629feae5b30a9c084179517a5de188f8862`. The testing kit includes anonymous per-trial JSON for each row of the table. Wllama used one CPU thread with GPU offload disabled. The Hy-MT3 run used the same engine and benchmark code before the final import error messages and cancellation handling were updated.

These are developer measurements from Chromium on a shared Linux x64 AMD EPYC 9V45 CPU. Other tests could run concurrently. An exact match measures agreement with a selected reference in this regression set. A non-match can be an acceptable alternative translation, an error or an ambiguous phrase. The app preserves the original in all three cases. These figures cannot establish fluency, typical browsing speed, native placement performance, GPU performance or battery life.

In a separate Node 24.22.3 run, 4,000 warm dictionary matching and sampling calls across eight passages measured 0.0466 ms median and 0.2609 ms at the 95th percentile. The first pass including both index builds took 169.84 ms. Peak process RSS including Node and the test runner was 184.7 MiB.

### Before public release

1. Run the physical device protocol in test/DEVICES.md on midrange and flagship Android devices and Windows CPU and GPU systems. Include rotation and scaling, keyboard and screen-reader access, privacy exclusions, native grant and revoke flows, cold starts, placement, RAM, VRAM, energy and sustained heat. Sensitive-surface filtering remains heuristic. Enable only trusted public reading surfaces.
2. Exercise the production site-grant prompt and revocation on the target Chrome and Edge versions. Test real Android file selection, accessibility service lifecycle, sharing and upgrades. Verify Windows WebView2 and UI Automation behavior in the intended desktop applications.
3. Supply authorized PLaMo and VoxNexus files and an approved cloud test configuration for the remaining live checks. Check the exact publisher, dictionary and example licenses, registration and attribution obligations. Use production signing identities and meet current store SDK, privacy and accessibility requirements before publication.
4. Have fluent Japanese readers review real or consented posts in both source languages. The offline 125-item reviewer form is a calibration exercise. It does not include a human verdict. The dictionary mappings, examples, estimated JLPT bands and generated responses can contain errors.

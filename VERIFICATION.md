# Yomu 3.0.0 release candidate

This build supports English and Taiwanese Traditional Chinese readers learning Japanese. The offline dictionary remains the default. The local checks below were performed in a Linux development environment. The Android packages are debug builds. The Windows x64 executable is unsigned. Public distribution still requires the device, review, licensing and signing checks listed below.

## What changed

- Added opt-in on-device checks for permitted automatic overlays on Android, Windows and Chromium. Candidate checks use the selected local model, without cloud fallback. Selection and manual study remain usable offline. Invalid placements, uncertain results and stale responses leave the source intact.
- Added Hy-MT3 1.8B Q4_K_M alongside Qwen 2.5, both PLaMo sizes and the optional VoxNexus connector. A manual provider test sends a fixed example without the reader's text. Model setup checks pinned file size and SHA-256. Weights and credentials are excluded from distribution.
- Expanded coverage to 10,346 distinct learning items with 368 curated forms. Preserved the 10,020 previous extended IDs, including a sense promoted to curated coverage. Added tests for coherent phrases, misleading homographs, company names and negation. All 3,854 low-confidence Chinese aliases remain search-only for that language.
- Added local vocabulary export and merge, a bilingual offline measurement tool, and a separate anonymous reviewer form. Backups contain learning data in plain text. Reimporting can restore old exclusions and bookmarks. No provider credentials, browsing data, source permissions or settings transfer.
- Added an Android test article app, Android and Windows measurement tools, operator-configured Android release signing and Windows reader integrity checks.

## Verification and limits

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

## Bilingual measurements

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

## Before public release

1. Run the physical device protocol in test/DEVICES.md on midrange and flagship Android devices and Windows CPU and GPU systems. Include rotation and scaling, keyboard and screen-reader access, privacy exclusions, native grant and revoke flows, cold starts, placement, RAM, VRAM, energy and sustained heat. Sensitive-surface filtering remains heuristic. Enable only trusted public reading surfaces.
2. Exercise the production site-grant prompt and revocation on the target Chrome and Edge versions. Test real Android file selection, accessibility service lifecycle, sharing and upgrades. Verify Windows WebView2 and UI Automation behavior in the intended desktop applications.
3. Supply authorized PLaMo and VoxNexus files and an approved cloud test configuration for the remaining live checks. Check the exact publisher, dictionary and example licenses, registration and attribution obligations. Use production signing identities and meet current store SDK, privacy and accessibility requirements before publication.
4. Have fluent Japanese readers review real or consented posts in both source languages. The offline 125-item reviewer form is a calibration exercise. It does not include a human verdict. The dictionary mappings, examples, estimated JLPT bands and generated responses can contain errors.

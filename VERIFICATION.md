# Yomu 2.1 development build verification

The eight reproducible issues in the Yomu 2.0 audit have fixes and regression coverage. The app still needs device and language testing before public release. The specification’s model choices are provisional.

## Fixes checked against the audit

| Finding | Current behavior | Evidence |
| --- | --- | --- |
| Incorrect Traditional Chinese substitutions | 喜歡 maps to 好き. 吃飯了 maps to ご飯を食べた with the correct past form. Phrases such as 靠寫作吃飯 skip the meal sense. Chinese alignments based solely on one shared English gloss remain search-only. | Engine and mobile reader tests, including 3,854 weak Chinese mappings. All 10,000 previous extended sense IDs survived the rebuild. |
| Invalid saved JLPT range | Editing preferences invalidates outstanding suggestions. Applying a suggestion checks the latest stored settings. Invalid saved ranges collapse to their selected minimum. | All 15 ranges plus the N2–N1 to N1-only reproduction and reload. |
| One limit for an entire article | Pasted articles count by headings, falling back to nonempty lines. A manual selection and each sample post use one budget. | Tests cover headings in both languages, paragraph boundaries, undo and a long article in Chromium. |
| Browser highlights moved on scroll | Paragraphs retain sampling anchors and individual reveals. Large nodes are read in visible slices. | Partially clipped and tall paragraphs, visibility, scrolling and restoration tested in the packaged extension with simulated Chrome APIs. |
| Incorrect tutor response about transport | The offline grammar reference answers で and distinguishes the destination に. Character glosses provide a memory aid for 電車. | Tests check the actual English and Traditional Chinese answers. A separate offline question invokes Qwen. A generated memory aid missing known components falls back to a reference. |
| Polite wording accepted a plain form | Manual verification requires the exact displayed conjugation, register, meaning, source and eligibility. | A polite 間に合いました check rejects 間に合った. |
| Touch correction logged a lookup | The first action strip offers a correction flag. Choosing it restores the source without learning credit. An earlier explicit explanation still counts. | The phone fixture restores 你吃飯了嗎？ and confirms that history stays empty. |
| Review count reset | Reopening an item retains its completed reviews and same-post due date. | Scheduling regression test across two posts. |

## Build and integration checks

| Area | Result |
| --- | --- |
| Source and build | TypeScript and production packaging passed. 62 tests passed across four TypeScript suites. The main JavaScript bundle includes the dictionary and is about 1.41 MB before compression. |
| Reader | Passed keyboard, touch, preview timing, original copy, offline restart, preferences, storage failure, filtered restore, cross-tab erasure, sharing, wishlist, review and responsive layout tests. |
| OCR | The local English and Traditional Chinese fixtures passed in both web and portable readers. Tesseract logged warnings for legacy parameters in the Traditional Chinese data. Accuracy on other images can vary. |
| Extension | Simulated tests passed for permissions, exclusions, private routes, selection, automatic access, correction, undo, session resets, scroll stability and battery behavior. The real installation test was skipped because this Chromium’s administrator policy disables unpacked extensions. |
| Windows | The x64 WPF app cross-compiled. The packaged reader and bridge passed tests with simulated OS events, including per-app profiles, acknowledged label placement, independent paragraphs, revocation, correction, erasure, undo and pause. The new Ctrl+Shift+K keyboard panel still needs testing on Windows. |
| Android | Both debug APKs passed v2/v3 signing verification and package checks. The default build requests no manifest permissions. The separate online edition requests INTERNET. Java tests and packaged-reader fixtures passed for privacy, consent, profiles, row identity, grouped limits, scaling, dark appearance, stale labels, mastery, OCR, sharing and pause. Android controls the optional accessibility grant separately. |
| Local model | Real Qwen Q4_0 imports, offline reload, generation, context checks, cancellation, removal and history retention passed in the web and portable readers. The portable test also migrated an older IndexedDB copy and exercised mastery during inference. The N5-only check accepted 病院 for hospital. A failed supermarket check kept the English text. |
| External engines | Five VoxNexus connector tests passed with a synthetic CLI. Cloud consent and requests used simulated replies. Both PLaMo integrations passed offline preflight without weights. The source includes optional tests for authorized model files. |
| Matching speed | A Linux x64 run on AMD EPYC 9V45 and Node 24.22.3 measured 4,000 warm samples across eight texts. Median 0.0594 ms, 95th percentile 0.2723 ms. First pass through the eight texts including both indexes took 93.65 ms. Peak process RSS was 184.3 MiB with Node and the test runner. These figures cover dictionary matching and sampling only. |

## Remaining validation

- Use the [device procedure](test/DEVICES.md) and [results template](test/devices.csv) for real app grants, protected surfaces, placement, keyboard and screen-reader behavior, scaling, rotation, sustained scrolling, latency, RAM, energy and heat. Test installation and origin grants in a browser that allows unpacked extensions.
- Test [PLaMo](test/TRANSLATORS.md) with authorized weights, [VoxNexus](tools/VoxNexus.md) with its registered runtime and model, and a live cloud endpoint with consent. No model weights, API keys or signing keys are distributed in the source.
- Review consented Taiwanese Chinese and English posts with fluent Japanese readers. The extended dictionary and JLPT estimates are automated. Even with grounded answers for common questions, a small model can produce inaccurate explanations. Optional inference runs in the reader. External overlays use the offline dictionary.
- Each application installation owns its local learning history. The two Android packages, browser extension, portable file, web origin and Windows desktop app have separate storage.

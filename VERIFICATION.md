# Yomu 2.0 development build verification

## Checked in this workspace

| Area | Result |
| --- | --- |
| Build | TypeScript check and production packaging passed. The main JS bundle is about 1.38 MB before HTTP compression, including the dictionary. |
| Unit tests | 52 passed across engine, vocabulary, context, network policy, scheduling and tutor tests. |
| Web and portable readers | Chromium checks passed for timing, tap and keyboard gestures, source copy, localization, offline restart, storage failure, OCR, lessons, recall, model-file rejection and responsive layouts. The portable HTML ran as an offline single-document fixture. |
| Chromium extension | Packaged code passed selection, automatic overlay, privacy, hover timing, undo and stale-text checks using simulated browser APIs. |
| Windows | Self-contained .NET x64 app cross-compiled. The packaged reader and bridge passed simulated selection, profiles, overlay state, learning and offline tests. |
| Android | Java policy and geometry checks passed. APK verified with v2/v3 signing, service and share targets, and no requested Internet permission. Packaged reader and overlay scripts passed Chromium fixtures for profiles, sharing, offline OCR, context correction, persistence, undo and pause. |
| OCR | Local English and Traditional Chinese tests read both short samples correctly in web and portable readers. Tesseract logs warnings for legacy parameters in the Traditional Chinese data. These two generated images do not establish general OCR accuracy. |
| Local tutor | Imported the pinned Qwen Q4_0 file, restarted offline, verified the reference train example, generated an answer to a follow-up about で, checked pause handling during background work, removed the model and verified history. |
| External engines | Five connector tests passed using a synthetic CLI. The cloud request path used simulated replies. No live provider account or gated model was used. |
| Matching speed | 4,000 warm calls on eight bundled texts in Linux x64 Node 24.22.3 on AMD EPYC 9V45. Median 0.0398 ms and 95th percentile 0.1394 ms. First pass including index construction about 61 ms. This measures dictionary matching and sampling only. |

## Remaining checks

- Install on Windows and Android and test real permissions, app compatibility, scaling, rotation, keyboard shortcuts, file pickers, battery and thermal behavior. Install the extension in a browser permitting unpacked extensions. See [device procedure](test/DEVICES.md) and [blank results sheet](test/devices.csv).
- Validate model availability, accuracy and memory requirements on each target. PLaMo 0.8B and 2B need authorized weights. VoxNexus needs registered access and its official runtime. Confirm CORS and billing terms before using a hosted service.
- Review a representative corpus with fluent speakers. JLPT levels, automated bilingual alignments and AI responses can be incorrect. In exploratory tests the small tutor confused readings and mistranslated a train example. Direct reading queries now use the dictionary, and example checks and reference translations cover these cases. This is not a general guarantee.

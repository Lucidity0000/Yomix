# Yomu for Android

These development builds use version 2.1-debug (code 3), require Android 8.0 or later with an up-to-date Android System WebView, and target API 34.

| Build                              | Android package                 | Network access                                                                                                          |
| ---------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `artifacts/Yomu-debug.apk`         | `app.yomu.reader.debug`         | The default package requests no Android permissions. It can update the previous offline build signed with the same key. |
| `artifacts/Yomu-network-debug.apk` | `app.yomu.reader.network.debug` | **Yomu online** requests INTERNET for optional reader features. It starts in dictionary mode each session.              |

Each installation keeps its own settings, consent, models and learning history. If both are installed, enable the reading overlay in only one to avoid overlapping labels.

## Read without granting accessibility access

Open Yomu directly or select English or Traditional Chinese in a supported app and choose **Share → Yomu**. Apps with Android's text-processing menu may also show **Yomu** directly. Shared input is limited to 60,000 plain-text characters. If the sender shares only a URL, select a passage before sharing.

The system file picker grants access to a single local image for text recognition, a TXT or CSV lesson list, or a GGUF file for the reader's optional local model. In **Settings → Translation & tutor**, review the model terms before importing a compatible file. Both builds check the expected model size and hash. Model support depends on device memory, model format and WebView features.

**Yomu online** also offers model downloads after confirmation and a separate cloud connection for explicit reader requests. Copy the displayed model URL into a browser to read the terms. The cloud endpoint must use HTTPS and allow CORS for `https://appassets.androidplatform.net`. Its address, key and consent last for the session. Access can incur charges. The reader blocks external navigation, cleartext traffic and remote scripts. Its request filter permits HTTPS model downloads from Hugging Face and requests to the configured provider's Chat Completions API. The offline build blocks network loads. Both builds block network loads in the accessibility service and use only the local dictionary there. Neither WebView exposes a native JavaScript bridge.

## Try the optional overlay

1. Open **Settings → Apps & sites → Manage apps**. Read the disclosure, switch on **Enable reading overlay** and confirm consent. All source switches start off.
2. Select a public reading app. The 19 predefined candidates include Wikipedia, Feeder, Google News and ReadEra. **Add a public reading app** accepts an exact package ID for an additional reading app. It starts disabled. The package filter checks reading-related names and rejects likely sensitive categories. It cannot verify the publisher or the type of content. Yomu never lists installed apps.
3. Use **Profile** for an app's reading mode, source and explanation languages, any inclusive N5–N1 range, Japanese register, density, lengths, sentence limit and preferred topics. Crossing a level boundary adjusts the opposite end. The last finite limit is retained when choosing **No limit**. **Reset** restores inherited settings.
4. Open **Android accessibility settings** and enable the chosen installation's reading overlay. Android controls this grant. Use Share if your device or administrator disallows the service.
5. Open an article. Tap the floating **Yomu** button to read the current view. **Automatic replacements** is optional and runs after scrolling settles. Support depends on the app version, layout and accessibility information supplied.
6. Tap a Japanese label to reveal the original. Tap again to switch back. The attached strip offers **Explain**, **Too easy** with a short Undo, and **Doesn’t fit here**. Only **Explain** records a lookup. Corrections suppress the mapping in this context for the session. Hold **Hold originals** to temporarily reveal all labels. The strip and cards follow the reader's colors and text size together with Android font scaling.
7. **Pause** can pause the current app, all reading overlays, or the entire installation including the reader. Resume a paused app in **Manage apps**, or switch it off to exclude it. For a global pause, turn off **Pause everywhere** in **Apps & sites**. **Disconnect and clear app choices** removes Android app settings and disables the connected service. Revoke the system grant directly in Android Accessibility at any time.

## Limits and privacy

The overlay uses Android's accessibility service and its own accessibility windows. It never takes screenshots, injects input or alters host content. Neither APK requests storage, general overlay or package-query permissions. The reader and service share preferences and learning data locally within the installation.

The service subscribes only to approved package names. In manual mode it checks window metadata to show the button and waits for a tap before reading article nodes. It skips locked screens, input methods, multiple application windows, password and editable fields, protected metadata and signs of sensitive content. Android does not expose reliable sensitivity or secure-window flags for every screen. Use only apps for public reading and pause before private activity.

The service checks a bounded tree, keeps visible text in memory while the view is active, and discards pending results on scroll, reflow and window changes. It shows up to eight labels over noninteractive single-line spans with measured character rectangles. A label that cannot fit legibly or be placed reliably leaves the original visible. **Open in Yomu** offers eligible paragraphs separately. Use Share for other layouts, including images and inaccessible articles.

When available, accessibility collection items or section headings group related text. Separate paragraphs provide the fallback. A source identifier and content fingerprint distinguish each revision, including identical paragraphs in different rows. Session fingerprints, corrections and sentence counters remain in memory across rescans. A host that recreates or reuses identifiers without usable collection or section metadata can make a row ambiguous. The service cannot infer every article boundary from those views.

## Build and test

From the repository root on Linux x86-64, use Node 24, npm, Python 3.10+, curl and OpenJDK 21 with keytool.

```sh
npm ci
npm run build
python3 android/build.py
node android/smoke.mjs
```

The first build retrieves around 170 MiB of pinned tools from Maven Central and Google Maven. SHA-256 checks protect the cache under `artifacts/android-tools/`. The builder packages the production reader, local OCR and WebAssembly resources, license notices and a separate document for the offline overlay engine. Both APKs use the same local development key. Keep `artifacts/yomu-debug.p12` out of source control and distributions. Losing the key prevents updating existing installations in place. Uninstalling or clearing app storage removes learning data.

The build runs Java tests for privacy filters, network policy, row identity and placement. It verifies v2/v3 signatures, required archive entries, alignment and requested permissions for each package. The browser smoke test needs Chromium available to Playwright. Set `CHROMIUM_PATH` to a compatible executable if needed. It extracts the web documents from each APK and verifies OCR, escaped shares, model and cloud consent controls, all 15 level ranges, duplicate rows, long scrolling sessions, paragraph and post limits, correction, undo, failure handling, shared storage and pause.

Before distribution, test on physical Android devices across supported versions. Check installation, upgrades, both share actions, picker grants, Back, rotation, font sizes, TalkBack, permission denial and revocation. Verify labels and touch positions in each target app. Scroll rapidly, switch apps, open the keyboard, lock the device and enter split screen to check teardown. Test low power and thermal conditions. Confirm reader records survive an offline restart. Verify real model downloads and provider compatibility separately on Yomu online. Browser fixtures exercise the packaged documents without contacting providers.

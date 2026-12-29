# Yomu for Android

Use `artifacts/Yomu-debug.apk` on Android 8.0 or later with an up-to-date Android System WebView. This development build targets API 34. Its package name is `app.yomu.reader.debug`.

## Read without granting accessibility access

Open Yomu directly or select English or Traditional Chinese in a supported app and choose **Share → Yomu**. Apps with Android's text-processing menu may also show **Yomu** directly. Shared input is limited to 60,000 plain-text characters. If the sender shares only a URL, select a passage before sharing. The system file picker grants access to a single local image for text recognition, a TXT or CSV lesson list, or a GGUF file for the reader's optional local model. Model support depends on device memory, model format and WebView features.

## Try the optional overlay

1. Open **Settings → Apps & sites → Manage apps** in Yomu. Read the disclosure, switch on **Enable reading overlay** and confirm consent. All switches start off.
2. Select a public reading app that you use. The fixed candidate list includes Wikipedia, Feeder, Google News and others. Yomu never enumerates installed apps. Open **Profile** to override that app's source language, density, replacement lengths or Japanese register. **Use reader** restores inheritance.
3. Open **Android accessibility settings** and enable **Yomu reading overlay**. Android controls this grant. Use Share if your device or administrator disallows the service.
4. Open an article in an approved app. Tap the floating **Yomu** button to read eligible text in the current view. **Automatic replacements** is optional and runs after scrolling settles. Source support varies with app version, layout and the accessibility information exposed.
5. Tap a Japanese label to reveal the original or tap again to switch back. Use **Explain** for the reading, meaning and example. **Too easy** hides that sense and offers a short Undo. **Doesn’t fit** skips this context during the session. Hold **Hold originals** to reveal all labels together.
6. **Pause** switches off this app or all reading apps. Resume in **Manage apps**. **Disconnect and clear app choices** removes Android app settings and disables the connected service. Revoke the system grant directly in Android Accessibility at any time.

## Limits and privacy

The overlay uses Android's accessibility service and its own accessibility windows. This APK requests no Internet, storage, general overlay or package-query permissions. It never takes screenshots, injects input or alters host content. It uses the offline dictionary even when a model is loaded in the reader. The Android reader and overlay share preferences and learning data locally. Other installations have separate storage.

The service subscribes only to approved package names. In manual mode it checks window metadata to show the button and waits for a tap before reading article nodes. It skips locked screens, input methods, multiple application windows, password and editable fields, protected metadata and signs of sensitive content. Android does not expose reliable sensitivity or secure-window flags for every screen. Use only apps for public reading and pause before private activity.

The service checks a bounded tree and retains visible text in memory while the view is active. It discards pending results on scroll, reflow and window changes. It shows up to eight labels over noninteractive single-line spans with measured character rectangles. Missing or unreliable positions leave the original visible. **Open in Yomu** offers eligible paragraphs separately. Use Share for other layouts, including images and inaccessible articles. Session fingerprints, corrections and counters are temporary. The overlay saves only settings and learning records.

## Build and test

From the repository root on Linux x86-64, use Node 24, npm, Python 3.10+, curl and OpenJDK 21 with keytool.

```sh
npm ci
npm run build
python3 android/build.py
node android/smoke.mjs
```

The first build retrieves around 170 MiB of pinned tools, including the Android 14 framework JAR for compilation, from Maven Central and Google Maven. SHA-256 checks protect the cache under `artifacts/android-tools/`. The builder packages the production reader, local OCR and WebAssembly resources, license notices and a second local document for the offline overlay engine. Both WebViews load only bundled resources and expose no native JavaScript bridge. The browser smoke test needs Chromium available to Playwright. Set `CHROMIUM_PATH` to a compatible executable if needed.

The APK uses a local development key. Keep `artifacts/yomu-debug.p12` out of source control and distributions. Losing the key prevents updating the existing install in place. Uninstalling or clearing app storage removes learning data.

## Verification scope

The build runs Java tests for private-screen filters and geometry and verifies v2/v3 signatures, required archive entries, resource alignment and the absence of requested permissions. The Chromium fixture uses files extracted from the APK to exercise image OCR, escaped shares, settings navigation, profiles, session actions, failure handling, shared local storage and pause. This fixture covers the web documents only.

Before distribution, test on physical Android devices across supported versions. Check installation, both share actions, file picker results, Back, rotation, font sizes, TalkBack, permission denial and revocation. Verify labels and touch positions in each target app. Scroll rapidly, switch apps, open the keyboard, lock the device and enter split screen to check teardown. Test low power and thermal conditions. Confirm reader records survive an offline restart.

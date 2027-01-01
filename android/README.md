# Yomu for Android

These development builds use version 4.0.2 (code 7), require Android 8.0 or later with an up-to-date Android System WebView, and target API 34.

| Build                              | Android package                 | Network access                                                                                                          |
| ---------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `artifacts/Yomu-debug.apk`         | `app.yomu.reader.debug`         | The default package requests no Android permissions. It can update the previous offline build signed with the same key. |
| `artifacts/Yomu-network-debug.apk` | `app.yomu.reader.network.debug` | **Yomu online** requests INTERNET for optional reader features. It starts in dictionary mode each session.              |

Each installation keeps its own settings, consent, models and learning history. If both are installed, enable the reading overlay in only one to avoid overlapping labels.

## Read without granting accessibility access

Open Yomu directly or select English or Traditional Chinese in a supported app and choose **Share → Yomu**. Apps with Android's text-processing menu may also show **Yomu** directly. Shared input is limited to 60,000 plain-text characters. If the sender shares only a URL, select a passage before sharing.

If Android closes the WebView to free memory, tap **Reopen reader**. A fresh reader opens with your saved learning data. Unsaved text and pending file selections are discarded. Reopen a book to resume from its last saved position.

Choose **Open file** for a local manga page, video, subtitles, EPUB or PDF. Each picker grants access to one chosen file. [Reading local files](../MEDIA.md) covers the available actions. The reader also accepts an image for text recognition, a TXT or CSV lesson list, or a GGUF file for the reader's optional local model. In **Settings → Translation & tutor**, review the model terms before importing a compatible file. Both builds check the expected model size and hash. Model support depends on device memory, model format and WebView features.

**Yomu online** also offers model downloads after confirmation and a separate cloud connection for explicit reader requests. Copy the displayed model URL into a browser to read the terms. The cloud endpoint must use HTTPS and allow CORS for `https://appassets.androidplatform.net`. Its address, key and consent last for the session. Access can incur charges. The reader blocks external navigation, cleartext traffic and remote scripts. Its request filter permits HTTPS model downloads from Hugging Face and requests to the configured provider's Chat Completions API. It also allows opt-in [sync](../SYNC.md) at the selected HTTPS relay's `/yomix/sync` endpoint. The offline build blocks network loads. Both builds block network loads in the accessibility service. Its optional model checks use installed files only. The bundled reader has a dedicated message channel for local speech requests and cancellation. Neither WebView exposes arbitrary Java methods.

In **Explain**, use **Listen** for the displayed reading or **Play example** for the Japanese example. Playback requires an installed Japanese text-to-speech voice with offline support. Use **Why this word?** when available, or **Save** to keep the form in your vocabulary. In the reader you can also add the word to several collections. Select an unhighlighted phrase and choose **Translate** for a manual dictionary lookup.

## Try the optional overlay

1. Open **Settings → Apps & sites → Manage apps**. Read the disclosure, switch on **Enable reading overlay** and confirm consent. All source switches start off.
2. Select a public reading app. The 19 predefined candidates include Wikipedia, Feeder, Google News and ReadEra. **Add a public reading app** accepts an exact package ID for an additional reading app. It starts disabled. The package filter checks reading-related names and rejects likely sensitive categories. It cannot verify the publisher or the type of content. Yomu never lists installed apps.
3. By default, Yomu detects English or Traditional Chinese for each visible block of text. Use **Profile** to override the reader’s language setting for an app, or choose its reading mode, explanation language, any inclusive N5–N1 range, Japanese register, density, lengths, sentence limit and preferred topics. Crossing a level boundary adjusts the opposite end. The last finite limit is retained when choosing **No limit**. **Reset** restores inherited settings.
4. Open **Android accessibility settings** and enable the chosen installation's reading overlay. Android controls this grant. Use Share if your device or administrator disallows the service.
5. Open an article. Tap the floating **Yomu** button to read the current view. **Automatic replacements** is optional and runs after scrolling settles. Support depends on the app version, layout and accessibility information supplied.
6. Tap a Japanese label to reveal the original. Tap again to switch back. Choose **Pronounce** on the strip to hear the Japanese reading with your offline voice. The strip also offers **Explain**, **Save**, **Too easy** with a short Undo, and **Doesn’t fit here**. Only **Explain** records a lookup. Corrections suppress the mapping in this context for the session. Hold **Hold originals** to temporarily reveal all labels. The strip and cards follow the reader's colors and text size together with Android font scaling.
7. **Pause** can pause the current app, all reading overlays, or the entire installation including the reader. Resume a paused app in **Manage apps**, or switch it off to exclude it. For a global pause, turn off **Pause everywhere** in **Apps & sites**. **Disconnect and clear app choices** removes Android app settings and disables the connected service. Revoke the system grant directly in Android Accessibility at any time.

## Check automatic replacements with an installed model

Both apps start with the dictionary. After installing a supported GGUF file, go to **Settings → Translation & tutor → Automatic overlays** and choose an installed model. This selection survives a restart and applies only to **Automatic replacements**. Tap-to-read stays on the dictionary. Choosing **Dictionary only**, removing the model or erasing learning data cancels the current checks.

Android measures spans first. Only eligible, visible text that fits a label goes to the local checker. The checker uses the selected phrase and short sentence context. The original stays visible while it runs. A cached or newly approved phrase must still pass the latest source, placement, difficulty, exclusion and sentence-limit checks. Missing models and uncertain translations leave the original in place. Scroll, pause, lock, changing windows and permission loss cancel pending work.

With **Battery saver** on, the overlay uses the dictionary. **Auto** follows Android power saving and switches to the dictionary at 20% charge or less while unplugged. On Android 10 and later, reported moderate or higher thermal stress also forces dictionary mode, even if battery saver is off.

The overlay starts its WebView on demand. If Android reclaims that WebView, the overlay drops the visible text and waits for another event from an approved app. After a renderer crash, toggle the app in overlay settings to retry. After leaving an approved app, the service releases the idle WebView after about two minutes, or earlier under memory pressure. The next approved view may take a moment to start. Hiding the main reader also releases its idle model so the overlay has more memory available.

## Limits and privacy

The overlay uses Android's accessibility service and its own accessibility windows. It never takes screenshots, injects input or alters host content. Neither APK requests storage, general overlay or package-query permissions. The reader and service share preferences and learning data locally within the installation.

The service subscribes only to approved package names. In manual mode it checks window metadata to show the button and waits for a tap before reading article nodes. It skips locked screens, input methods, multiple application windows, password and editable fields, protected metadata and signs of sensitive content. Android does not expose reliable sensitivity or secure-window flags for every screen. Use only apps for public reading and pause before private activity.

The service checks a bounded tree, keeps visible text in memory while the view is active, and discards pending results on scroll, reflow and window changes. It shows up to eight labels over noninteractive single-line spans with measured character rectangles. A label that cannot fit legibly or be placed reliably leaves the original visible. **Open in Yomu** offers eligible paragraphs separately. Use Share for other layouts, including images and inaccessible articles.

When available, accessibility collection items or section headings group related text. Separate paragraphs provide the fallback. A source identifier and content fingerprint distinguish each revision, including identical paragraphs in different rows. The overlay remembers up to 512 recent rows, 512 groups and 512 heading associations across rescans. Returning to an older passage can start a fresh sentence counter. Saved words and lookup history remain intact. A host that recreates or reuses identifiers without usable collection or section metadata can make a row ambiguous. The service cannot infer every article boundary from those views.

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

For the optional end-to-end local model test, provide an authorized copy of the exact Qwen GGUF shown in the reader. The fixture verifies the file, selects it in **Automatic overlays**, reloads the app and checks a sampled N5 word through the packaged WebAssembly worker. The default fixture tests unavailable weights and cancellation without loading a real model.

```sh
YOMU_ANDROID_TEST_QWEN=/path/to/qwen.gguf node android/smoke.mjs
```

Use `--output /path/to/build` to isolate a development build, with `YOMU_ANDROID_OUTPUT=/path/to/build` for the smoke test. This folder contains its own disposable debug key.

## Native device fixture

Run `python3 android/build.py --device-fixture` to also produce `artifacts/Yomu-test-articles.apk`. This is a separate debug-only app with synthetic article text and no permissions. It grants no accessibility access and is never bundled into Yomu. Install it on a test device alongside one Yomu debug APK. Use **Add a public reading app** to add `org.yomu.fixture.news`, turn on its switch and grant Android accessibility access if desired.

- In tap-to-read mode, open **Yomu test articles**. The two identical sentences should have independent taps and counters. Scroll away and back. Rotate the screen, adjust text size, and check each marker stays within its letters.
- Toggle **Test field** to show an empty password input. Leave it blank. Overlay labels should disappear. Toggle it again to resume. **Toggle positions** removes character rectangles so the separate reader becomes the fallback.
- Choose **Automatic**, **Words**, N5–N5 and 30% density, enable an installed model and scroll to the repeated hospital paragraphs. Use **Change words** during a check. A hospital result must never appear over the new coffee text. Scroll quickly and return using **Top** to check cancellation.
- Check WebView recovery on a test device under memory pressure. After renderer loss, verify that the app still responds, reopening does not repeat a previous share or finish a stale file selection, and overlays wait for a new approved view.

Before distribution, test on physical Android devices across supported versions. Check installation, upgrades, both share actions, picker grants, Back, rotation, font sizes, TalkBack, permission denial and revocation. Verify labels and touch positions in each target app. Scroll rapidly, switch apps, open the keyboard, lock the device and enter split screen to check teardown. Test low power and thermal conditions. Confirm reader records survive an offline restart. Verify real model downloads and provider compatibility separately on Yomu online. Browser fixtures exercise the packaged documents without contacting providers.

### Sample a dedicated test device

The optional harness requires Android platform-tools and a connected, authorized test device with both APKs already installed. It requires the exact serial and never selects a device automatically. Configure the fixture profile and accessibility access yourself before a run. Leave approvals off for a baseline, then compare the same fixture with dictionary mode and an installed overlay model. The script opens only the reader and the synthetic fixture. It never installs software, grants permissions, changes settings, captures screenshots, injects taps, reads logs or force-stops an app.

```sh
python3 android/test/device_metrics.py --serial DEVICE_SERIAL --variant debug --seconds 30
```

Choose `debug`, `network-debug`, `release` or `network-release`. The fixture scrolls its own article list once every three seconds. Keep it in the foreground during the run. The JSON report omits the device serial. Android reports reader launch state and time through `am start -W`. A previously open task can return a warm or unknown launch with no total time. For a cold observation, start from a fresh test-device boot.

While the fixture runs, the script samples Yomu's process every two seconds. Peaks are the largest observed PSS and RSS in KiB. This can miss spikes between samples and memory held in isolated WebView renderer processes. Battery temperature in °C comes from Android's battery service. It does not measure energy consumption or CPU temperature. Unavailable fields appear as `null`. Repeat trials under the same power, charging, display and thermal conditions. A physical device is necessary for hardware-specific measurements.

`python3 -B android/test/test_device_metrics.py` exercises parsing and device selection offline with synthetic reports. These tests do not produce benchmark results.

## Operator signing

Use a dedicated PKCS#12 Android signing key held outside the repository. Supply the environment variables `YOMU_ANDROID_KEYSTORE` (absolute path), `YOMU_ANDROID_KEY_ALIAS`, and `YOMU_ANDROID_STORE_PASSWORD` from a secret manager. Set `YOMU_ANDROID_KEY_PASSWORD` only if it differs from the store password. The builder passes credentials to its signing process only. It never generates a release key or publishes an APK.

```sh
python3 android/build.py --release
node android/smoke.mjs --release
```

The resulting `Yomu-release.apk` and `Yomu-network-release.apk` use package IDs `app.yomu.reader` and `app.yomu.reader.network`. They install separately from debug APKs. Keep the signing key and package ID stable for future upgrades. The builder verifies the signer certificate, v2/v3 signatures, exact package and version, non-debuggable flag and permissions. Run device checks, review model licenses and confirm the distribution channel's target-SDK and accessibility requirements before publication.

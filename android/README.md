# Yomu for Android

The development APK is a self-contained reader for Android 8.0 and later with an up-to-date Android System WebView. Open Yomu directly, or select English or Traditional Chinese in a supported app and choose **Share → Yomu**. Apps that offer Android’s text-processing menu may also show **Yomu** directly. Shared input is limited to 60,000 plain-text characters. If a browser shares only the URL, select a passage before sharing it.

This version opens a separate reader. It requests no Android permissions, including Internet, accessibility, or permission to draw over other apps. It does not change the sending app’s text. Settings and learner data remain in the Android installation. Raw passages stay in the reading session. Other Yomu installations keep separate local storage.

## Build

From the repository root on Linux x86-64, use Node 24, npm, Python 3.10+, curl and OpenJDK 21 with keytool.

```sh
npm ci
npm run build
python3 android/build.py
node android/smoke.mjs
```

The first APK build retrieves about 35 MB of version-pinned Java and Android build tools from Maven Central and Google Maven. The script checks their SHA-256 digests and caches them under `artifacts/android-tools/`. It packages the self-contained `artifacts/Yomu.html`, a content security policy allowing only its exact script and local data assets, and the license notices. The browser smoke test needs Chromium available to Playwright. Set `CHROMIUM_PATH` to a compatible executable if needed.

The result is `artifacts/Yomu-debug.apk`, package `app.yomu.reader.debug`. This package uses a disposable local development key and is intended for testing. Keep `artifacts/yomu-debug.p12` out of source control and distributions. Losing the key prevents installing a new build over the old one. Uninstalling or clearing app storage removes saved learning data.

## Verification

The build verifies the APK v2 and v3 signatures, required archive entries, resource alignment and absence of requested Android permissions. The browser test reads the HTML back out of the APK and checks plain-text handling, embedded assets, content security policy, resize behavior and absence of network requests.

On an Android device, check installation and launch, both share actions, Back with an explanation open, rotation with a passage on screen, and reopening the app offline after marking an item **Too easy**. These device checks are separate from the browser fixture.

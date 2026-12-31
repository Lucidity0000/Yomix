# Yomix 3.0.0 RC 1

Learn Japanese as you read English and Taiwanese Traditional Chinese. Tap a highlighted word to switch between Japanese and the original, or open **Explain** for a reading and example. The offline dictionary works without an account, model download or paid service.

**For evaluation.** The interface and filenames in this build use the name **Yomu**. Windows desktop is unsigned. The Android APKs are signed with a development key. Physical device, power and fluent-reader validation are still pending.

### Downloads

- [Windows desktop x64](https://raw.githubusercontent.com/Lucidity0000/Yomix/refs/heads/builds/v3.0.0-rc.1/Yomu-Desktop-x64.zip) · Yomu-Desktop-x64.zip
- [Windows portable](https://raw.githubusercontent.com/Lucidity0000/Yomix/refs/heads/builds/v3.0.0-rc.1/Yomu-Windows.zip) · Yomu-Windows.zip
- [Android offline](https://raw.githubusercontent.com/Lucidity0000/Yomix/refs/heads/builds/v3.0.0-rc.1/Yomu-debug.apk) · Yomu-debug.apk
- [Android with network support](https://raw.githubusercontent.com/Lucidity0000/Yomix/refs/heads/builds/v3.0.0-rc.1/Yomu-network-debug.apk) · Yomu-network-debug.apk
- [Browser extension](https://raw.githubusercontent.com/Lucidity0000/Yomix/refs/heads/builds/v3.0.0-rc.1/Yomu-extension.zip) · Yomu-extension.zip
- [Static web app](https://raw.githubusercontent.com/Lucidity0000/Yomix/refs/heads/builds/v3.0.0-rc.1/Yomu-web.zip) · Yomu-web.zip
- [Source](https://raw.githubusercontent.com/Lucidity0000/Yomix/refs/heads/builds/v3.0.0-rc.1/Yomu-source.zip) · Yomu-source.zip
- [Verification results](https://raw.githubusercontent.com/Lucidity0000/Yomix/refs/heads/builds/v3.0.0-rc.1/Yomu-3.0.0-verification.md) · Yomu-3.0.0-verification.md
- [Language review form](https://raw.githubusercontent.com/Lucidity0000/Yomix/refs/heads/builds/v3.0.0-rc.1/Yomu-language-review.html) · Yomu-language-review.html
- [Testing kit](https://raw.githubusercontent.com/Lucidity0000/Yomix/refs/heads/builds/v3.0.0-rc.1/Yomu-testing-kit.zip) · Yomu-testing-kit.zip
- [Android test articles](https://raw.githubusercontent.com/Lucidity0000/Yomix/refs/heads/builds/v3.0.0-rc.1/Yomu-test-articles.apk) · Yomu-test-articles.apk
- [SHA-256 checksums](https://raw.githubusercontent.com/Lucidity0000/Yomix/refs/heads/builds/v3.0.0-rc.1/SHA256SUMS.txt) · SHA256SUMS.txt

### Choose a build

| File | Use |
| --- | --- |
| Yomu-Desktop-x64.zip | Extract and run Yomu.exe on Windows x64 with WebView2. |
| Yomu-Windows.zip | Extract and open Yomu.html in Chrome or Edge. |
| Yomu-extension.zip | Extract and load the directory as an unpacked extension in Chrome or Edge. |
| Yomu-debug.apk | Android offline edition, without Internet permission. |
| Yomu-network-debug.apk | Android edition with optional downloads and cloud access. |
| Yomu-web.zip | Serve at a dedicated HTTPS origin or localhost. |

Only grant overlay access to trusted reading surfaces. Model weights and credentials are excluded. See the [setup guide](https://github.com/Lucidity0000/Yomix/blob/v3.0.0-rc.1/README.md) and [verification report](https://github.com/Lucidity0000/Yomix/blob/v3.0.0-rc.1/VERIFICATION.md).

### For developers and testers

The source archive, testing kit, offline language review form, verification report and **SHA256SUMS.txt** accompany this release. **Yomu-test-articles.apk** is a separate synthetic test app for Android developers. It is unnecessary for normal reading.

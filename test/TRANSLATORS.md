# Offline PLaMo and Hy-MT3 integration test

Use Node 24, installed project dependencies, a current 64-bit Chromium and a matching build of `artifacts/Yomu.html` from `npm run build`. Set `CHROMIUM_PATH` if necessary. Run these commands from the repository root. No web server is needed.

```sh
node test/translator.mjs --preflight
```

Preflight ignores model paths. It checks the disabled import control, rejection of a wrong-size file, prompt languages and registers, dictionary forms and JLPT fixtures for all three models. **Preflight does not run inference.** Without flags or file paths the script prints three skips and exits successfully.

For inference, supply one or more exact model files that you are already authorized to use under the publisher’s terms. See [the model guide](../MODELS.md) for license and memory requirements. Budget extra disk space for a temporary origin-private copy. The 2B model may exceed browser allocation or storage limits.

```sh
HY_MT3_FILE=/models/Hy-MT3-1.8B-Q4_K_M.gguf \
PLAMO_08B_FILE=/models/plamo-3-translate-0.8b-Q4_0.gguf \
PLAMO_2B_FILE=/models/plamo-3-translate-2b-Q4_0.gguf \
node test/translator.mjs
```

Each test uses a fresh offline browser context. Playwright serves the portable reader from disk and blocks other requests. The test calls Yomu’s local file importer directly, checks size and SHA-256 through that importer, and leaves the terms checkbox untouched. It never downloads weights, accepts terms or changes the supplied file.

The run logs raw English and Traditional Chinese translation results for plain and polite Japanese, the dictionary verdict and elapsed time. It then reloads the reader, selects the installed model, cancels and retries a wording check, and tests automatic filtering. N1 excludes both fixture terms. N5 checks only the train word and leaves the N4 expression intact. Removing the browser copy must preserve history.

Only a `PASS` for a named model confirms its inference path ran. A model can produce an unverified translation and still pass when Yomu safely preserves the source. Inspect the logged answers for meaning and register. These fixtures cannot establish general translation quality, target-device performance or model compatibility in other runtimes.

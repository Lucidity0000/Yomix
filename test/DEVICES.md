# Physical device verification

Use this protocol alongside [SPEC.md](../SPEC.md#acceptance-checklist). [devices.csv](devices.csv) is an unfilled results template. A planned row carries no test result.

## Setup

1. Use a disposable learner profile on each of the four device classes in the CSV. Record the build, hardware, OS, browser or WebView, actual runtime backend and model revision. A GPU-equipped PC may still run inference on the CPU.
2. Install the same build following the [Android](../android/README.md) and [extension](../extension/README.md) instructions. Exercise the installed app, the browser overlay and each available desktop reader separately. Record unavailable surfaces as **unsupported**. Start offline with no model.
3. Use the same ordered, versioned corpus and replay schedule across devices. Include both source languages, short phrases, paragraphs and long scrolling articles. Use synthetic fields for privacy checks. Keep only anonymous case IDs and aggregate results in the CSV. Never attach private pages, recordings or learner records.

## Built-in measurements

In **Settings → Data & privacy → Check device**, compare **Originals**, **Dictionary** and each installed model selected under **Translation & tutor**. Select the 100-sample option for the full model run. The first pass starts with an empty result cache and unloaded model. The second reuses decisions for the same expressions, including rejections. This measures local matching through two animation frames in a sample display. It excludes native capture, placement, OCR and power. The optional startup field is the reader’s navigation-to-ready time. Copy the anonymous JSON under **Measurement data**.

For automation on a development computer, run these commands after `npm run build`. The scripts write per-trial timing and verdict files in `artifacts/Yomu-check-*.json`. Model files must be authorized local copies. Each browser profile is temporary and has networking disabled.

```sh
node test/device-check.mjs
MODEL_FILE=/models/qwen2.5-0.5b-instruct-q4_0.gguf node test/device-check.mjs --model --full
HY_MT3_FILE=/models/Hy-MT3-1.8B-Q4_K_M.gguf node test/device-check.mjs --hymt3 --full
```

Use the [Android fixture and measurement tool](../android/README.md) and [Windows process sampler](../windows/README.md) alongside the app when appropriate. Verify memory and energy independently with platform tools. Neither helper reports measured Wh.

## Functional checks

Repeat in both languages. Record failing check IDs and reproduction steps in the notes. Use **untested** when a check cannot be exercised.

| ID  | What to verify                                                                                                                                                                                                                                                                                                   |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | Try all 15 N5–N1 ranges, including single levels and sparse text. Check that restricted ranges exclude unrated items. Compare 5%, 10% and 30% density with fixed lengths. Scroll away and back to verify stable choices.                                                                                         |
| F2  | Two taps or clicks restore the initial display. First tap exposes Explain and its card includes pronunciation. Check reveal-all, original copy, links, focus, screen reader, zoom, dark mode, rotation, app switching and the selection/share fallback.                                                          |
| F3  | Time hover from the visible preview. At 900 ms expect zero, at 1 s expect one. Explicit Explain counts immediately. Quick reveal and inaccurate-match feedback add nothing. Cancel a preview by scrolling or switching apps.                                                                                     |
| F4  | Try 1, 2, 25 and No limit. Reject zero, negatives, fractions and blank values. Count each sentence once. Check that only upcoming replacements pause, raising the limit resumes them, and the next post resets the count.                                                                                        |
| F5  | Explain A and B in the same sentence. Mark A then B Too easy, then undo B. Expect 1 → 1 → 0 → 1. Restart offline, search まにあう, restore 間に合った, check another enabled source sharing that profile. Repeat with a phrase and an out-of-range item. Check a distinct sense and a longer expression.         |
| F6  | Undo a restore and confirm filtered bulk restore leaves unrelated items alone. Inject a failed write in a disposable test profile and compare the restored list and matcher after restart. Clear translation cache and remove a model. Verify that learning history survives.                                    |
| F7  | Verify capture stays off on excluded, paused, private, editable and protected test surfaces. Inspect network activity for offline requests and storage for retained source data. Change text or suppress a term during a pending result. Check that stale replacements disappear and late responses stay hidden. |

## Language review

For practice, generate the offline review form with `npm run review`. Open `artifacts/Yomu-language-review.html` and choose the interface and source language. Rate each mixed passage, then export the anonymous JSON before closing the file. It contains 100 reference samples, 24 ambiguity checks and the specification example. The form does not save reviews between sessions.

Ask fluent Japanese readers who understand each source language to review real, public or consented English and Taiwanese Traditional Chinese posts. Include slang, negation, names, mixed scripts, ambiguous words, inflections and examples where skipping is appropriate. Hide the engine name. Record whether each displayed replacement preserves meaning, polarity, numbers and names, has an accurate reading, and fits its context. Count a replacement as useful only if all pass. Separately count correct skips, missed opportunities and false insertions. Resolve disagreements with a second reader. Keep reviewer identities and raw passages out of results.

## Measurements

- Duplicate a row per surface, language, input size, run and mode. Compare overlay off, dictionary only and each available local model. Run OCR and tutor requests separately. Keep brightness, power mode, traffic, ambient conditions and scroll pace fixed. Alternate mode order and allow cooling between trials.
- Start from a closed process. Measure launch to usable controls. Time each request from settled text or explicit action to the final painted result, including capture, OCR and rendering when applicable. Record timeouts and failures. Use the median and nearest-rank 95th percentile of successful timings. Measure peak application RAM and GPU memory with Android Studio or Windows performance tools.
- Replay 100 distinct uncached requests and then repeat the set warm. Record observed cache hits divided by cache lookups. Use a power meter or calibrated device telemetry over the entire session, including startup and idle time. Compare identical durations with the overlay disabled. Compute extra Wh per 100 misses as `(session Wh − baseline Wh) × 100 / misses`. Divide extra Wh by useful replacements for cost per useful result.
- Sustain scrolling for a fixed duration. Record start and peak temperatures from the same sensor, throttling and battery-saver behavior. Leave unavailable measurements and undefined ratios blank. Note the instrument, sensor and any limitations. Preserve a separate baseline run ID.

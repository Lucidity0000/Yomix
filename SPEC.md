# Language Overlay

**Product and engineering specification · Draft 0.1 · 30 December 2026**

Language Overlay lets people learn Japanese while reading posts, articles and comments on Windows and Android. It replaces selected words and short expressions in place, keeps the surrounding text readable and lets the reader recover the exact original with one tap.

**First language pairs proposed** — Traditional Chinese → Japanese and English → Japanese. Use the same interaction model for both. The examples below use Taiwanese Traditional Chinese.

**Core decisions** — Let readers choose any N5–N1 range and a sentence limit or **No limit**. Infer unfamiliarity from explanations, include pronunciation in the same card and make every **Too easy** mark reversible from Settings. Basic reading works offline without a model download or paid service.

**Status** — Sections 1–4 define the reading experience. Values labeled *proposed* are starting points to test. Sections 5–8 describe learning features, implementation and rollout. The appendix records the evidence for choosing a translation model.

[Reading](#1-reading-experience) · [Settings](#2-settings) · [Unfamiliar sentences](#3-unfamiliar-sentences) · [Restore words](#4-too-easy-and-restore) · [Learning](#5-learning-over-time) · [Implementation](#6-overlay-and-data-flow) · [Models](#7-optional-ai) · [Tests](#8-delivery-and-acceptance-tests) · [Benchmarks](#appendix-model-evidence)

## 1. Reading experience

### A post in use

| What the reader does | What appears |
|---|---|
| Opens the original post | 我一路跑到月台。趕上了！上車後才發現，方向反了。 |
| Enables the overlay | 我一路跑到月台。**間に合った**！上車後才發現，方向反了。 |
| Taps or clicks the highlighted expression | 我一路跑到月台。**趕上了**！上車後才發現，方向反了。 |
| Taps the same spot again | **間に合った** returns. Only this occurrence changes. |
| Opens **Explain** | The card below appears without navigating away. |

> **間に合った**　まにあった
>
> 趕上了。這裡指及時趕上電車。
>
> **用法**　間に合う 的過去式。電車に間に合う 表示「趕上電車」。
>
> **例句**　ホームまで走って、電車に間に合った。

The explanation shows the reading of the inflected form, the meaning in context, a brief usage or grammar note and a natural Japanese example. Use the reader’s preferred explanation language. Show the reading in kana beside the term or as furigana inside the card. There is no separate **Reading** button.

### Controls

| Action | Windows | Android |
|---|---|---|
| Show or hide the original | Click the replacement, or focus it and press Enter | Tap the replacement. Tap again to switch back |
| Explain the replacement | Hover for a preview, or activate **Explain** to keep it open | Tap the replacement, then tap **Explain** in the action strip |
| Mark as mastered | Choose **Too easy** on the active expression | Tap the replacement, then **Too easy** |
| See all originals briefly | Hold a configurable shortcut | Hold the floating reveal control |
| Close the explanation | Move away from an unpinned preview, press Escape or dismiss the card | Tap outside or use Back |
| Pause | Pause for this site, app or everywhere | Same options in the overlay menu |

- The action strip stays attached to the Japanese expression even while its original text is showing. The first tap never logs a lookup.
- Releasing the reveal-all control restores the exact previous mix, including individual originals. It leaves learning records unchanged.
- Preserve the scroll position, host links, selection, copy behavior and keyboard navigation. Copy uses the original by default. Keep overlay controls out of editable text.
- Distinguish replacements with an underline as well as color. Support dark mode, larger text, keyboard focus and screen readers. A reader must be able to open and close the card without hovering.
- In automatic mode, ordinary scrolling advances the overlay. The earlier demonstration’s **Next sentence** button only simulated this progression.

## 2. Settings

| Setting | Required behavior | Proposed starting value |
|---|---|---|
| Content selection | Use selected text, or automatically sample eligible visible text in enabled apps and sites | Selection until the reader enables automatic mode |
| Difficulty | Choose any inclusive range in the order **N5 → N4 → N3 → N2 → N1** | N5–N1 |
| Replacement density | Control how much eligible text changes independently of difficulty | 10%, with a 5–30% slider to test |
| Replacement length | Allow words, expressions and short clauses independently | Words and expressions |
| Max unfamiliar sentences per post | Any positive whole number or **No limit** | 2 |
| Explanation language | Choose the language used for meanings and grammar notes | Source language |
| Too easy | Search, inspect and restore excluded words and phrases | Empty list |
| Apps and sites | Enable, pause or exclude each source. Allow a profile to override reading preferences | Explicitly enabled sources only |
| Translation engine | Dictionary only, optional local model, or separately enabled cloud service | Dictionary only |
| Battery saver | Reduce background work and prefer cached or dictionary matches | Follow device power-saving mode |

**Difficulty rules.** All 15 combinations are valid, including N5–N5, N3–N3 and N1–N1. If a handle crosses the other, move the opposite handle to the new value. Show the resulting range immediately. Estimate the level of the expression in its current sense and grammar. When the level is uncertain, skip it under a restricted range. Never silently widen the range.

**Density rules.** Count non-overlapping eligible source spans before sampling. A 10% target means roughly one replacement for every ten eligible spans over a reading session. Keep choices stable as a post scrolls away and back. Skip a weak match even when that leaves the target unmet. Start with at most one new concept in a replacement. Keep complete sentences in the original language unless a reader explicitly opts into a future immersion mode.

**Profiles.** Let readers adjust vocabulary, grammar, interests, register, density and length per source. Suggested presets include casual speech for Threads and Reddit, conversational expressions for YouTube comments, formal language for news, technical vocabulary for Wikipedia and sparse or disabled replacements at work. Profiles share the same learner history for the target language.

## 3. Unfamiliar sentences

**An explanation request is the only automatic signal of unfamiliarity.** A lookup can mean the reader needed pronunciation, so a single request carries little weight. Repeated lookups in different posts increase review priority. Silence alone never proves mastery.

| Event | Effect on the current post |
|---|---|
| Explicitly open **Explain** by touch, click or keyboard | Count the sentence immediately |
| Leave a desktop hover explanation visible for at least one second | Count the sentence once |
| Pass the pointer over a word, scroll away or close the preview early | No change |
| Reveal the original, reveal all originals, or report an inaccurate translation | No change |
| Reopen the explanation or look up another phrase in the same sentence | Keep the count at one for that sentence. Track the expressions separately |
| Mark an explained item **Too easy** | Remove its contribution. Keep the sentence counted if a different explained item still qualifies |

*Proposed timing* — Show the hover preview after 220 ms. Start the one-second timer when the explanation is visible. Cancel it if the reader leaves the preview, changes targets, scrolls or backgrounds the app. Do not add a separate **Unfamiliar** or **Too hard** button.

### Applying the limit

1. Treat each feed post or comment as one unit. For long articles use a section, falling back to a paragraph if no section boundaries exist. Treat a manual selection as one unit.
2. Keep a set of explained expression IDs for each source sentence within the unit. The counter is the number of sentences with at least one qualifying ID. Reflow, repeated rendering and scrolling back during the same session must preserve that set.
3. Once the limit is reached, leave upcoming sentences in the original language. Keep existing highlights and explanations available. A later lookup on an already visible sentence can take the observed count above the limit. Never refuse help or rewrite a sentence while the reader is using it.
4. Raise the limit or select **No limit** to resume replacements in upcoming text. Lowering it only affects upcoming text. **No limit** still respects difficulty, density, exclusions and the reader’s **Too easy** list. Keep the last finite value for switching back.
5. Start a fresh counter for the next unit. Carry expression history across posts. Keep unit counters in memory for the reading session.

**Example with a limit of 2.** The reader opens two explanations in sentence one. The count is 1. Tapping the original in sentence two leaves it at 1. A sustained hover explanation in sentence three raises it to 2. The rest of this post stays in Chinese, and the next post starts at 0.

## 4. Too easy and restore

**Settings → Learning → Too easy** is the permanent way to reverse a mark. Readers can restore an item days later, after restarting the app, without finding the original post.

### Mark and undo

- **Too easy** immediately restores the source text at the active occurrence. Suppress the same learning item in future automatic replacements and reviews across enabled apps. Avoid reflowing unrelated visible text.
- Show a short confirmation such as **“間に合う marked Too easy · Undo”**. Immediate **Undo** restores the previous learning state, including the current sentence’s lookup contribution and the highlighted occurrence if it is still present.
- Save the mark locally as an override. Preserve the prior learning history and review schedule. A second mark on the same item must not create a duplicate.
- Identify an item by learner, target language, normalized word or expression and meaning. Group conjugations of the same sense. A mark on a Japanese expression applies whether the source was Chinese or English. If the meaning is ambiguous, exclude only the exact expression until it can be resolved reliably.
- Marking **間に合った** suppresses standalone practice of **間に合う** in that sense. A longer expression such as **ぎりぎり間に合った** remains eligible when the new learning target is **ぎりぎり**. A phrase mark does not exclude all of its individual words.

### Manage the list

| List element | Behavior |
|---|---|
| Search | Match Japanese spelling, kana, the displayed inflection and the translated meaning |
| Row | Show dictionary form or phrase, reading, short meaning, estimated level, date marked and **Restore** |
| Filters | Filter by target language, level and word or phrase. Sort most recent first |
| Individual restore | Remove the override immediately. Show **Restored · Undo** |
| Bulk restore, proposed | Select items and review the exact count. Confirm **Restore all** separately, showing the active language and filter scope |
| Empty state | “Words and phrases you mark Too easy will appear here.” |

**Restore means eligible again.** Reinstate the previous learning history. If none exists, return the item to the ordinary candidate pool. Recheck the active level range, density, sentence limit and source permissions. A restored N2 expression stays out of an N5–N4 session. Restoring from Settings leaves past counters and the reader’s current text untouched.

**Example list entry** — A reader who marked 間に合った can search for 趕上, まにあう or 間に合った. The result shows **間に合う · まにあう · 趕得上** with the **Restore** action. After restoration, the word leaves the list. Undoing that restoration puts the same entry back, including its previous date.

**Persistence.** Save and remove overrides atomically. Recheck the latest override before displaying cached or pending translations. If saving fails, keep the previous state and offer retry. Clearing the translation cache or uninstalling a model must leave the list intact. Provide a separate confirmed action for erasing all learning data.

## 5. Learning over time

| Feature | Behavior |
|---|---|
| Contextual repetition | Give recently explained items another chance in a different post where the same meaning fits. Start with suggested intervals of 1, 3 and 7 days. Skip awkward opportunities |
| Expression progression | Build on familiar material with one new idea at a time, such as 間に合う → ぎりぎり間に合う → 間に合いそうにない → 間に合わないかと思った |
| Adaptive difficulty | Use repeated lookups to suggest fewer replacements or simpler expressions. Stay inside the selected level range. Let readers decline automatic adjustments |
| Reverse recall | Occasionally underline the source phrase and let the reader recall the Japanese before revealing it. Only **Explain** or a sustained explanation preview counts as a lookup |
| Natural phrasing | Choose casual, neutral, polite or formal wording that fits the context. For 笑死, 草 might fit an informal comment, while 笑った can work in a less slang-heavy setting |
| Learning wishlist | Prioritize selected topics, imported lesson vocabulary and patterns such as 〜わけではない. A wishlist never overrides a **Too easy** mark |
| Translation correction | Offer **Doesn’t fit here** in the explanation menu. Restore this occurrence and avoid the rejected mapping in the same context. Keep the learner’s level unchanged |

Put review inside ordinary reading. Never force a previously studied term into unrelated text. A scheduled date makes an expression eligible for review, without creating a compulsory exercise.

## 6. Overlay and data flow

### Platform scope

| Surface | Proposed implementation | Fallback |
|---|---|---|
| Windows browser | Use a browser extension to read permitted visible text and render reversible replacements | Selected-text popover |
| Windows desktop apps | Use accessible text and screen coordinates where available. Draw replacements on a separate layer | Selected text or a reader panel |
| Android | Use a user-enabled overlay on supported surfaces. Handle scrolling, app switches, display scaling and rotation | Share selected text into a reader panel |
| Images or inaccessible text | Consider user-initiated, on-device OCR after measuring its cost and accuracy | Leave the source unchanged |

The goal is cross-app coverage. Test each surface before claiming support. If the app cannot reliably identify the text, anchor the replacement or respect the source’s restrictions, show the original. Never change the underlying document or send input to the host application.

### Processing order

1. Check the active source, permissions, exclusions and pause state before reading text. Skip passwords, authentication codes, banking screens, protected surfaces and editable fields. Keep private messages disabled by default.
2. Wait for scrolling to settle. Read the selection or visible content only. Segment it into posts, sentences and candidate spans. Preserve exact source offsets and a short-lived revision ID.
3. Match dictionaries, common expressions and grammar patterns. Favor coherent phrases over isolated characters. For example, 開門 → ドアを開ける, 開車 → 運転する and 開冷氣 → エアコンをつける.
4. Apply the **Too easy** list, level range, permitted lengths and sentence limit. Rank remaining candidates by usefulness, review due dates, profile and wishlist. Sample to the selected density.
5. When enabled, ask the local translator to resolve ambiguity using the smallest useful context. Align the translated expression to its source span. Reject changed polarity, numbers, names, broken grammar, duplicate meanings or uncertain alignment. Leave the original visible on failure.
6. Check that the source revision, visibility, settings and learning state still match. Discard late responses. Render only the chosen spans and keep taps, explanation previews and restoration responsive.
7. Serve the reading and basic explanation from local data. Request a deeper explanation only when needed. Record qualifying lookups separately from rendering events.

### Data and battery

- Store settings, normalized vocabulary, meaning IDs, lookup history, review dates and reversible overrides locally. Keep raw post text, screenshots and original offsets in transient memory. Do not retain browsing history with an item.
- Cache reusable dictionary entries and approved translations by language pair, expression, sense, register and model version. Keep private contextual results in memory only. Invalidate stale entries on model or dictionary updates.
- Cancel work when text scrolls off screen. Coalesce duplicate requests. Never translate every screen frame. During low battery or sustained heat, reduce automatic sampling and prefer cached or dictionary results. Keep manual reveal and lookup available.
- Make local model downloads optional, visible and removable. Show download size, runtime requirements and storage use. Start with one model loaded at a time. Provide **Clear translation cache** separately.
- Keep cloud processing off by default. Require explicit opt-in, identify what leaves the device and send only necessary text. A local error must never silently trigger a cloud request.

## 7. Optional AI

| Mode | Candidate | Role |
|---|---|---|
| Basic / battery saver | Dictionary, tokenizer and grammar rules | Offline matching, readings, definitions, difficulty and feedback |
| Standard local translation | VoxNexus-MT 0.6B Q4 | First Android candidate for contextual replacements |
| Japanese specialist | PLaMo 3 Translate 0.8B | Test context, glossary support and plain versus polite output |
| Higher quality | PLaMo 3 Translate 2B or Hy-MT3 1.8B | Test complex expressions on capable PCs and phones |
| Local tutor | Gemma 4 E2B or another general-purpose model | Optional deeper usage explanations, examples and follow-up questions |
| Cloud tutor | Optional hosted model | Possible paid tier for difficult contextual questions, subject to opt-in |

**Engine selection is provisional.** Basic mode must work in airplane mode with no downloaded LLM. Translation specialists supply candidate wording. The app owns the level range, sentence counter, feedback and placement. Use dictionary readings whenever available. A tutor must distinguish the mixed-language overlay from a complete natural Japanese sentence.

## 8. Delivery and acceptance tests

### Proposed delivery order

1. **First usable release.** Selected and sampled partial replacements, Windows and Android controls, offline dictionary, custom ranges, independent density and length, explanation-based counting, instant reveal-all, persistent **Too easy** management, source exclusions and a working fallback reader.
2. **Local translation pilot.** Compare VoxNexus and PLaMo, add optional downloads, caching, battery saver, per-source profiles, incorrect-translation feedback and contextual review.
3. **Learning extensions.** Phrase progression, natural register options, reverse recall, wishlist, deeper tutoring and optional cloud service. Evaluate additional languages and opt-in immersion separately.

### Acceptance checklist

- [ ] **Range** — Exercise all 15 inclusive ranges. A single-level selection returns only that band. A sparse post never causes the range to expand.
- [ ] **Density** — Changing frequency preserves the level and phrase-length settings. Returning to the same post does not reshuffle visible replacements.
- [ ] **Interaction** — On Windows and Android, two taps or clicks recover the starting text exactly. On mobile, the first tap exposes **Explain**. Its card contains pronunciation. No separate reading or unfamiliarity button appears.
- [ ] **Timing** — A 900 ms explanation preview does not count. A one-second preview counts once. Explicit **Explain** counts immediately. Reveal-all and quick taps leave the count unchanged.
- [ ] **Limit** — Test 1, 2, 25 and **No limit**. Reject zero, negative, fractional and empty finite values. Repeated lookups in one sentence count once. At the limit, existing highlights still work and upcoming replacements pause. The next post starts fresh.
- [ ] **Immediate undo** — Explain A and B in one sentence. Mark A too easy and the count remains 1. Mark B and it falls to 0. Undo B and it returns to 1.
- [ ] **Restore after restart** — Mark 間に合った, restart offline, search まにあう under **Settings → Learning → Too easy**, restore it and verify eligibility in another enabled app. Repeat with a phrase and an item outside the active range.
- [ ] **Restore safety** — Undo a restore, then simulate a failed write. The list and candidate filter must agree after relaunch. If bulk restore is enabled, a filtered selection must leave every unselected item unchanged.
- [ ] **Meaning and scope** — A different meaning of the same spelling remains eligible. A newly learned expression containing a mastered word is still possible. A delayed model response cannot reinsert a suppressed item.
- [ ] **Privacy and resilience** — No capture on excluded surfaces, no network traffic in offline mode, no overlay on stale text and no lost learning records after cache clearing or model removal.
- [ ] **Language quality** — Review real or consented Taiwanese Chinese and English posts with fluent Japanese readers. Include slang, negation, names, mixed scripts, polysemy, inflection and sentences where skipping is the best choice.
- [ ] **Performance** — Compare the same sample set on a flagship and midrange Android device, a Windows CPU and a GPU-equipped PC. Record cold start, median and 95th-percentile end-to-end latency, peak RAM or VRAM, energy per 100 uncached requests, cache hit rate and heat during sustained scrolling.

## Appendix. Model evidence

These are published measurements used to shortlist candidates. They are not performance guarantees for Language Overlay.

### Phone comparison

The [VoxNexus technical report, tables 5, 7(a) and D3](https://arxiv.org/html/2612.13263v2) compares these builds. Quality is COMETKiwi-XXL averaged across Simplified Chinese and 27 other languages in both directions. Higher is better. The shared comparison excludes Traditional Chinese. Timing uses one CPU thread on four Android phones, averaging warm English–Chinese requests with 10, 40 and 120 English words. Memory is the mean peak proportional share of process RAM.

| Build | Package, MiB | Quality | Decode, tokens/s | Request, s | Peak RAM, MiB |
|---|---:|---:|---:|---:|---:|
| VoxNexus-MT 0.6B Q4_0 | 346 | 78.43 | 99.1 | 1.55 | 443 |
| VoxNexus-MT 0.6B SPT1, full vocabulary | 160 | 78.04 | 118.5 | 1.56 | 285 |
| PLaMo 3 Translate 0.8B Q4_0 | 522 | 73.02 | 30.9 | 4.65 | 665 |
| Hy-MT2 1.8B 1.25-bit | 440 | 76.22 | 12.0 | 14.20 | 584 |
| Hy-MT3 1.8B Q4_K_M | 1,286 | 77.02 | 9.9 | 11.87 | 1,424 |
| PLaMo 3 Translate 2B Q4_0 | 1,620 | 77.42 | 9.6 | 15.76 | 1,784 |

The same report found that NLLB-200 Distilled 600M INT4 averaged 1.41 seconds and 932 MiB, with some omissions on multi-sentence inputs. Keep this as a research comparison. Its [model card](https://huggingface.co/facebook/nllb-200-distilled-600M) lists a noncommercial license.

For a better sense of short-text responsiveness, [separate VoxNexus Q4 tests](https://github.com/VoxNexusAI/voxnexus-mt.cpp/blob/master/tools/voxnexus-mt/mobile-bench/results/2026-11-30/README.md) measured 147–164 ms on a Galaxy S25 Ultra, 221–249 ms on a Pixel 10, 530–585 ms on a Galaxy A34 and 3.42–3.74 seconds on a Galaxy A05s. These tests cover English and Chinese. Validate Traditional Chinese → Japanese separately, including how naturally a fragment fits back into the source sentence.

### PC comparison

Independent PLaMo tests used different workloads and builds. Compare the two sizes within each row.

| Test | 0.8B | 2B |
|---|---:|---:|
| [Four-core CPU, Q4_K_M](https://note.com/kz00/n/n27a5e9b04325) | 20–33 tokens/s, ~640 MB RAM | 4–9 tokens/s, ~1.9 GB RAM |
| [Windows Snapdragon X Elite CPU, Q4_0](https://note.com/zimo/n/n0470cc6376ec) | ~140 tokens/s | ~45 tokens/s |
| [Windows GPU with 6 GB, Q4_K_M](https://zenn.dev/localai_lab/articles/c6993d321c618d) | 264.5 tokens/s, +634 MiB VRAM | 104.7 tokens/s, +2,020 MiB VRAM |
| [M1 Max, 151 English words into Japanese](https://note.com/ai_note_henshu/n/n30a94f9394cd?hl=en) | 1.06 s | 2.30 s |

A [Windows Hy-MT3 test](https://github.com/TrishynVolodymyr/voice-translate/blob/main/docs/RESEARCH.md) measured a median of 0.50 s on a Ryzen 5 7500F with Q4_K_M and 0.089 s on an RTX 4070 with Q8 for short Ukrainian → English phrases. Benchmark VoxNexus on Windows before choosing a common engine. Its [public runtime](https://github.com/VoxNexusAI/voxnexus-mt.cpp) documents tested Android and Linux builds.

### Battery and acceptance criteria

No matched battery-drain measurement was available for the shortlisted translators. For planning only, estimate extra energy in Wh as **uncached requests × seconds per request × additional active watts ÷ 3,600**. Divide by battery capacity in Wh and multiply by 100 for percentage points of charge.

For example, 100 mixed-length VoxNexus requests at 1.55 s each and an assumed extra 2 W consume about 0.086 Wh, or 0.48% of an 18 Wh phone battery. A laptop calculation can use 15 W and 60 Wh as adjustable assumptions. Replace these assumptions with measurements before publishing battery claims.

Compare identical browsing sessions with the overlay off, dictionary only and each local model. Hold brightness, traffic and scroll pace constant. Measure total session energy, including screen capture, OCR, rendering, model startup and idle time. Record short phrases separately from paragraphs. Choose the model using contextually correct replacements, responsiveness and measured energy per useful replacement.

### Commercial release checks

| Candidate | Conditions to verify for the exact shipping build |
|---|---|
| [VoxNexus Q4](https://huggingface.co/voxnexusai/VoxNexus-MT-0.6B-GGUF) | Community terms include registration, attribution and Gemma terms. Free commercial use up to US$1 million annual revenue including affiliates. Above that, obtain an enterprise license |
| [VoxNexus SPT1](https://www.voxnexus.ai/blog/voxnexus-mt-0-6b-on-device-multilingual-translation) | Separate commercial SDK and license |
| [PLaMo 3 Translate](https://huggingface.co/pfnet/plamo-3-translate-0.8b) | Registration for free commercial use within the ¥1 billion revenue or sales threshold. Check affiliate eligibility. A separate agreement applies above it |
| [Hy-MT3](https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF) and [Hy-MT2](https://huggingface.co/tencent/Hy-MT2-1.8B-1.25Bit-GGUF) | These repositories list Apache 2.0. Review the exact weights, inference runtime and redistribution notices together |

Before distribution, verify the dictionary and example-sentence licenses as well as the model terms. Keep a record of the version, required notices and commercial registration for each package.

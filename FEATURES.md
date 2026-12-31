# Yomix feature specification

**Draft 0.1 · 31 December 2026 · Proposed releases 3.1–4.0**

Yomix helps people learn Japanese while reading English or Taiwanese Traditional Chinese. These nine additions let readers hear a phrase, understand why it fits, save it, and recognize it later in a book, comic, or video.

This draft extends the [3.0 Language Overlay specification](https://github.com/Lucidity0000/Yomix/blob/ad9d0bf5757841fdc7e1315c289b029f5d139a05/SPEC.md). Release assignments and starting values are provisional. The checkboxes describe acceptance tests for future builds.

| Release | Features | Reader outcome |
| --- | --- | --- |
| **3.1** | [Listen & Repeat](#1-listen--repeat) · [Why This Word?](#2-why-this-word) · [Translate Anything](#3-translate-anything) · [Personal Phrasebook](#4-personal-phrasebook) | Hear, compare, and save an expression without losing your place. |
| **3.2** | [Video Subtitles](#5-video-subtitles) · [Manga Mode](#6-manga-mode) · [Book Mode](#7-book-mode) · [Cross-Device Sync](#8-cross-device-sync) | Read across formats and carry learning history between Windows and Android. |
| **4.0** | [Progressive Immersion](#9-progressive-immersion) | Choose when to move from mixed text to complete Japanese sentences. |

## A reading session

> 我一路跑到月台。**間に合った**！上車後才發現，方向反了。

1. Tap **間に合った** to recover **趕上了**. The action strip remains attached to that occurrence.
2. Choose **Explain** to see **まにあった** and the usage note. Play the term slowly, then listen to **ホームまで走って、電車に間に合った。**
3. Open **Why This Word?** to compare arriving on time with catching up to someone.
4. Save **間に合う** to **Travel**. After syncing, find it on a paired device by typing **まにあった**.

Only the explanation in step 2 records a lookup. The sentence count rises by one. The reader can return to the exact original at any point.

## Rules shared by all releases

- **Keep the reader in control.** Preserve the original text, punctuation, selection, copy behavior, and reading position. A second tap returns to the previous display. Holding reveal-all and releasing it restores the exact prior mix. Never edit a host document or simulate input to another app.
- **Preserve learning rules.** Explicit **Explain** counts immediately. A desktop preview appears after 220 ms and counts once after one full second of visibility. Cancel on interruption. Pinning a qualifying preview must never count it twice. Count each source sentence once per reading unit, even when several expressions are explained. Playback, replay, comparison, saving, and changing the display never add lookups.
- **Respect the reading profile.** Automatic choices obey the active N5–N1 range, density, length, register, exclusions, and **Too easy** marks. At the sentence limit, leave upcoming text unchanged and keep existing help available. **No limit** removes only that cap. Restore and Undo retain the 3.0 behavior.
- **Protect content.** Check permission and pause state before reading. Skip private, protected, and editable surfaces. Recheck the source, position, and learning state before showing a result. Discard results after a seek, page change, revocation, or stale selection.
- **Work offline.** Local reading, comparisons, and saved collections work without an account or model download. Keep captured content in memory. Only user-initiated sync may transmit the learning records listed below. Never send content to a remote service as an automatic fallback.
- **Support accessible controls.** Provide named controls for touch, keyboard, and screen readers. Support large text and dark mode. Escape or Android Back closes the active panel and returns focus to its trigger.

## 3.1 · Everyday reading

### 1. Listen & Repeat

Place **Listen** beside the Japanese expression and a separate **Play example** button beside the complete Japanese example. Play the displayed inflection using its dictionary reading. Keep kana visible throughout.

- Use an installed offline Japanese voice. Offer **Replay**, **Stop**, and speeds of **0.75×**, **1×** (default), and **1.25×**. Remember the speed on this device.
- Play one item at a time. Stop when the card closes, the target changes, or the app goes into the background. Leave space for the reader to repeat aloud. No microphone access is needed.
- If an offline voice is unavailable, keep the reading and example usable and explain how to install a voice. Never read a mixed-language paragraph as a Japanese sentence.

**Acceptance**

- [ ] In airplane mode, play **間に合った** as **まにあった**, then replay the example at 0.75×. Verify that playback never overlaps or adds a lookup.
- [ ] Use a device without an installed Japanese voice. Confirm that kana remains available, the missing voice is explained, and no network request occurs.

### 2. Why This Word?

Add an expandable comparison inside **Explain** for expressions with a reviewed contrast. Lead with the clue in the current passage. Show the selected form and up to two alternatives, each with kana, a short distinction, and a Japanese example. Use the reader’s explanation language.

In the station example, the reader reached the platform before departure. The relevant distinction is timing.

| Form | English explanation | Traditional Chinese explanation | Example |
| --- | --- | --- | --- |
| **間に合った** · まにあった | Made it in time | 及時趕上了 | 電車に間に合った。 |
| **追いついた** · おいついた | Caught up with someone ahead | 追上了前面的人 | 友達に追いついた。 |
| **間に合わなかった** · まにあわなかった | Did not make it in time | 沒趕上 | 電車に間に合わなかった。 |

Store comparisons by meaning and grammatical form. Treat the negative form as an inflection of **間に合う**. Keep **追いつく** separate. Hide the comparison when no reliable distinction is available. Opening the comparison leaves the displayed choice and learning history unchanged.

**Acceptance**

- [ ] Switch the explanation language and verify that the distinctions change language while the Japanese examples and readings stay consistent.
- [ ] Open and close the comparison twice. Verify one lookup for the original explanation and none for the alternatives.

### 3. Translate Anything

Let the reader select an unhighlighted word or short expression and choose **Translate**. In the reader or a permitted browser page, anchor the result to the selection. On other supported surfaces, use the selection or share action to open a reader panel.

- Show the exact selection, Japanese candidate, reading, and short meaning. Start with the offline dictionary. Offer distinct senses when context is insufficient. If no reliable match exists, say so and let the reader refine the selection.
- Keep this a temporary lookup. A manually requested result can be labeled **Outside your range** or **Too easy** without changing the active profile, the override, or any automatic highlights.
- Selecting **Translate** alone records nothing. **Explain** follows the 3.0 manual-selection rule, with the selection as its own reading unit. Reuse the same unit while that selection remains open.

**Acceptance**

- [ ] With automatic replacements at their limit, select **開冷氣** and obtain **エアコンをつける**. Dismiss the panel and verify the original passage and its counter are unchanged.
- [ ] Select an ambiguous word such as **bank**. Show distinguishable senses or ask for context. Change the selection while a result is pending and verify that the old result disappears.

### 4. Personal Phrasebook

Extend **Vocabulary → Saved** with private collections. Let readers create, rename, and delete collections, add a saved entry to several collections, and search by Japanese spelling, kana, displayed inflection, or translated meaning.

- Keep existing bookmarks available in **All saved**. Group inflections of the same meaning across both source languages. Retain each saved form for search and the dictionary form as the entry title. Keep different meanings of the same spelling separate.
- Show the reading, meaning, and dictionary example. Do not save the surrounding post. Removing a collection leaves its entries in **All saved** and in any other collections.
- Keep saving independent of review eligibility. A **Too easy** entry remains searchable. Include collections in new backups and continue accepting 3.0 backups without collections.

**Acceptance**

- [ ] Save **間に合った** from Chinese and **間に合う** from English in **Travel**. After an offline restart, find one entry by **まにあった**, **間に合う**, and **趕上**.
- [ ] Add the entry to two collections and delete one. Confirm the other membership, bookmark, history, and mastery state survive. Export and reimport the phrasebook, then import a 3.0 backup. Verify that no collection is lost or duplicated.

## 3.2 · More ways to read

### 5. Video Subtitles

Start with local video and user-selected SRT or WebVTT subtitle files. A supported player integration may use a caption track the reader has explicitly enabled. Keep original timing, line breaks, and speaker labels.

- Apply replacements to the current cue. Join consecutive cues that form one sentence for lookup counting. Use caption chapters as reading units. Without chapters, use fixed five-minute segments based on the sentence’s start time.
- In the Yomix player, **Explain** pauses playback and pins the cue. **Resume** closes the card and continues from the same timestamp. Closing a card must never start a video the reader had already paused.
- In an external player, pin the cue in a separate panel and leave playback controls to the host. Clear stale overlays on seek or track change. Leave protected or inaccessible captions untouched.

**Acceptance**

- [ ] Explain two phrases in a sentence split across two cues. Seek back and replay. Verify one counted sentence and stable highlights within the session.
- [ ] Test playing, manually paused, and external playback. Switch tracks during a pending lookup and verify that no old caption appears over the new track.

### 6. Manga Mode

Open an image or explicitly select a page region. Detect speech bubbles locally and run optical character recognition (OCR) only on the selected content. Let the reader select or correct a bubble when detection or reading order is uncertain.

- Support horizontal text and vertical Traditional Chinese where recognition is reliable. Show a preview of uncertain text before translating it. A failed recognition leaves the artwork visible.
- Keep replacements within their bubble during zoom, pan, or rotation. When text cannot fit, use a linked panel. Tapping a replacement reveals the original artwork at that location.
- Treat a page as one reading unit. Keep bubble identities stable through changes in display size. Discard page images and recognition results when the page closes.

**Acceptance**

- [ ] On a page with two bubbles, correct one OCR error and explain a phrase. Rotate and zoom. Verify both bubbles stay aligned and the count stays unchanged.
- [ ] Try a vertical bubble, an unreadable crop, and a bubble too small for Japanese text. Verify the preview or panel appears when needed and the original image is never modified.

### 7. Book Mode

Open a local EPUB or PDF in the reader. Show progress within the current chapter or the current page and total page count. Support chapter navigation, text selection, and **Resume reading**. Render EPUB text at the chosen font size. Preserve PDF page layout and offer a reading panel if the text cannot be positioned reliably.

- Prefer the document’s text layer. For scanned pages, offer explicit on-device OCR for the current page or selection. Leave protected books and unsupported layouts unchanged and explain the limitation.
- Use a section as the reading unit, falling back to a paragraph. For a fixed-layout page without usable text boundaries, use one page. Font changes and page turns within a section must preserve its session counter.
- Store a local document identifier and a position that survives reflow, such as an EPUB location or PDF page and relative position. Keep book contents outside learning records. **Forget position** removes the saved location.

**Acceptance**

- [ ] Change EPUB font size and orientation, close the reader, and reopen the book. Resume at the same passage. Verify that the new session starts with fresh sentence counters.
- [ ] Check a two-column PDF and a scanned page. Confirm that copy returns the source text where available, OCR requires a deliberate action, and the original file stays intact.

### 8. Cross-Device Sync

Offer **Settings → Data & privacy → Sync** on Windows and the network-enabled Android build. Start disabled. Show what will be shared and ask the reader to confirm pairing on both devices. The offline Android build retains local backup and import.

| Sync after consent | Keep on each device |
| --- | --- |
| Saved meaning IDs and forms, phrasebook collections and membership, wishlist terms, lookup history, review dates, and **Too easy** marks and restorations | Passages, URLs, screenshots, media, book positions, session counters, app permissions, site profiles, models, and provider credentials |

- Protect records with end-to-end encryption. Show paired devices, the last successful sync, pending changes, **Sync now**, and **Disconnect**. Reading and edits must work offline.
- Apply each change once. Preserve independent offline lookups from both devices. A restored mark or deleted collection must stay removed when an older device reconnects. If two devices independently issue incompatible changes, show both choices and ask which to keep.
- Validate incoming changes and apply them together. On failure, keep the previous state and offer **Retry**. Recheck pending replacements after a successful merge. Restoring an item affects future matches and leaves the current passage unchanged.
- Distinguish **Disconnect** from **Erase shared learning data**. A disconnected device keeps its existing local copy and receives no further changes. Require separate confirmation for erasure. Paired devices must honor an erase before sending queued changes from an older session.

**Acceptance**

- [ ] Mark a word on Windows, sync, restore it on Android, and reconnect a Windows device holding the old mark. Confirm that the word stays restored and the review history survives.
- [ ] Make one independent lookup on each device while offline. Sync twice and confirm exactly two new events. Interrupt a sync, retry, revoke a device, and verify that it receives no further updates.
- [ ] Erase shared learning data with a paired device offline. Bring it online and verify that queued changes cannot recreate the erased history.
- [ ] Inspect the outgoing record fields with synthetic data. Confirm that no page content, media, access grants, or credentials are present. Verify zero sync traffic before opt-in.

## 4.0 · Full sentences

### 9. Progressive Immersion

Let the reader opt into complete Japanese sentences for a specific source. Keep the usual mixed overlay as the default. A reader can try one sentence, enable occasional full sentences, or return to mixed text immediately.

| Setting | What the reader sees |
| --- | --- |
| **Mixed** · default | I **間に合った** for the train. |
| **Try this sentence** | **電車に間に合った。** appears for this occurrence only. |
| **Occasional sentences** | Choose 10%, 25%, or 50% of eligible sentences. Start at 10% when enabled. |
| **Show original** | I made it in time for the train. |

- Start with reviewed source–Japanese sentence pairs. Preserve names, numbers, tense, polarity, and register. If the complete sentence cannot be verified, keep the normal mixed or original display.
- Give each full sentence one eligible learning target. Use familiar supporting vocabulary and grammar. Skip uncertain cases and never widen a selected level range. A **Too easy** word may appear naturally as supporting text and cannot be chosen as the target.
- Keep sentence frequency separate from word density. Never apply both displays to the same sentence. Respect the unfamiliar-sentence limit and preserve choices on revisit. Never increase immersion based on silence.
- Tap to recover the complete original. **Explain** identifies the target, gives its reading, and explains how it fits the sentence. Turning immersion off restores the previous mix without resetting history.

**Acceptance**

- [ ] With immersion off, verify that no complete prose sentence is replaced. Try one sentence and confirm later sentences stay in mixed mode.
- [ ] Enable occasional sentences. Verify that changing the frequency affects upcoming choices only. Reject a target outside the active range, a mastered target, and a sentence with the wrong polarity. At the sentence limit, leave upcoming sentences in the original language.
- [ ] Reveal, explain, and revisit the same sentence. Confirm exact source recovery, one counted sentence, and unchanged word density after leaving immersion.

## Release checks

- [ ] Run the applicable cases in both source languages on Windows and Android. Test touch, keyboard, screen readers, large text, dark mode, offline startup, and interruption during each action.
- [ ] Recheck the 3.0 train example, undo, restore after restart, failed writes, and permission revocation on each supported surface.
- [ ] Have fluent Japanese reviewers check readings, contrasts, and complete sentences against the source meaning. Include examples where leaving the text unchanged is the best result.
- [ ] Measure first use, repeat latency, peak memory, and battery impact for audio, captions, OCR, and long documents on target devices. Check that power saving reduces background work while manual controls remain responsive.

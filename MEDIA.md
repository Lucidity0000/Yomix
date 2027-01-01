# Reading local files

Choose **Reader → Open file**, then **Video subtitles**, **Manga mode** or **Book mode**. The folder icon opens the same menu on compact screens. By default, Yomix detects English or Traditional Chinese for each page, subtitle cue or speech bubble. Use the language menu in the header to override detection. Use **Aa** for text size and hold the eye button to see the originals. Select text to translate a phrase or tap a highlight for **Pronounce** and **Explain**.

These modes use the installed dictionary. Opening a file grants access to that file for the current session. Closing the mode, switching away from Reader or pausing reading releases the file and its in-memory reading session. Reopen the local file to read it again. Files, text, images, OCR results, book positions and session counters stay outside vocabulary backups and sync.

## Video subtitles

1. Choose a local video and a UTF-8 SRT or WebVTT track. Playback depends on the formats supported by the current device. To study without video, open just the subtitles. The reader starts at the first cue, even if it begins several minutes into the track.
2. Jump to a cue by number and time, or use the previous and next arrows. Overlapping cues appear together below the player. **Explain** pauses the video. **Resume** continues at the same timestamp. Closing the card leaves the player paused.
3. Optionally use **Add chapters** to choose a separate WebVTT containing chapter titles and timestamps. Otherwise, five-minute intervals group the lookups. A sentence that continues across cues belongs to the interval where it began. Punctuation, speaker changes and timing gaps guide the grouping, so unconventional subtitle formatting can cause mistakes.

Captions remain plain text, including speaker labels and line breaks. Styling and placement directives are ignored. Each track can contain up to 50,000 cues within 5 MB. The reader rejects a cue longer than 16,384 characters or a track with more than 16 simultaneous cues. Switching the track discards that track’s session counters. See the [browser extension guide](extension/README.md) for captions on permitted sites.

On longer tracks, select a range of 250 cues, then choose the exact cue. The player schedules a window of native cue events around the playhead. Jumping backward rebuilds the relevant context. The 64 most recent passages stay ready for quick revisits. Older passages retain compact records of highlights and actions for the session.

## Manga mode

Open a PNG, JPEG, WebP or BMP under 24 MB and 32 megapixels. The detector suggests closed light bubbles with dark lettering. Use **Select region** to draw a rectangle, or choose **Select whole image** and adjust the edges under **Adjust region**. Use the numbered markers or the bubble selector to switch bubbles. The arrows beside the selector change their order.

Display and scanning share one full-resolution canvas. You can zoom or rotate the page without changing the original crop coordinates. Changing the image or closing Manga mode releases that canvas.

**Scan bubble** runs the bundled OCR engine on the selected rectangle. For clear vertical Traditional Chinese print, choose **Vertical text** to arrange the columns from right to left before recognition. Review or type the text, then choose **Read bubble**. Adjusting the region cancels a scan and removes the overlay. Check any remaining draft before using it in the new region. Artistic lettering, punctuation and joined strokes can confuse OCR. A small or uncertain bubble can be read in the linked panel. Tap an overlaid expression for the underlying artwork. Scroll inside the image to pan after zooming. A single page shares one session counter through rotation and zoom.

## Book mode

Choose an unprotected EPUB or PDF under 128 MB. Use the chapter list, previous and next buttons or the page number field. EPUB pages are stable chunks of reflowable prose, grouped by section or paragraph. UTF-8 and UTF-16 book text is supported. EPUB styles, scripts, external resources and images are omitted. Fixed-layout or encrypted EPUB files, malformed markup and unusually large archives may be rejected.

The reader streams the whole file once to recognize the book and find your saved position. On browsers with Web Streams it then reads the ZIP directory and opens one text document at a time. A bundled decoder handles compressed chapters if the browser lacks native raw deflate. Browsers without Web Streams still need a full copy of the archive in memory.

The reader limits each text file to 8 MiB, with a maximum of 4,096 text files and 32 MiB of uncompressed text and metadata in total. The streaming path also limits each archive read to 8 MiB.

After the fingerprint pass, PDF.js reads larger files in local ranges as it needs them. Keep the original file available while reading. If it moves, choose **Change book**, reopen the same file and choose **Resume reading**.

PDF.js renders the original page layout and places selectable text in a separate reading panel. Copying the mixed text returns the source. Reading order follows the PDF text layer and can differ from visual order in complex columns. Embedded fonts and ordinary page layouts work best. For a scanned PDF page, choose **Scan this page**, review the OCR result and choose **Read text**. Turning the page cancels a pending scan. File protection and copying restrictions are respected.

When the same book is reopened, choose **Resume reading** or **Start over**. A local fingerprint of the file identifies its page, EPUB source offset and relative scroll position. **Forget position** deletes that record and suspends updates for the current book session. Choose **Remember position** to resume saving. New sessions begin with fresh sentence counters.

Scrolling saves your position after a short pause. Changing pages, hiding the reader or closing the book flushes pending updates. **Forget position** clears any pending update, so scrolling just before forgetting a book cannot restore its position.

## Checks

Run `node --import tsx test/media.test.ts` for cue boundaries and bubble geometry. After a production build with the preview running on port 3000, `node test/media.mjs` exercises all three modes with synthetic files. The script switches the browser offline after installation. Run `node test/media.mjs --portable` for the embedded reader. Target-device codecs, accessibility, OCR accuracy and battery usage still need physical-device checks.

# Translation and tutoring

Yomu starts in dictionary mode. Explanations, readings, examples, vocabulary search and image recognition work offline with the packaged data. Internet access is optional for acquiring models or contacting a provider you choose. The default Android package has no Internet permission. The separate Yomu online package supports optional model downloads and HTTPS chat requests. Both accessibility services are offline.

## Using a tutor

1. Open **Settings → Translation & tutor**. Choose an engine for this session. On the web, let the first production load finish before disconnecting.
2. In the reader, tap a highlighted word and choose **Explain → Study with tutor**. You can inspect forms and related expressions when they are available. This step uses the dictionary.
3. **Check wording** asks your engine for a short translation. The reader checks the source phrase, dictionary sense, form, level, length and Too easy rules. When verification fails, you can restore the source. Support for generation is deliberately restricted to aligned dictionary entries. A match does not prove the translation is correct in context.
4. With Qwen or a chat server, choose **Explain grammar**, **Another example**, or type a question. Follow up in the same dialog. Closing the dialog clears the conversation. Direct reading questions use the stored kana. The reader can also answer common particle questions and show component meanings for selected kanji using offline references, even in dictionary mode. A small model can repeat the prompt, miss instructions, mistranslate or give incorrect grammar. Use the example and dictionary notes as a reference.

**Automatic overlays** is a separate, persistent choice in the Android, Windows desktop and extension readers. The default is **Dictionary only**. After importing a model, choose it here to verify candidate phrases on already permitted surfaces. Permission to read an app or site is always separate. A clipped sentence and its candidate phrase are processed on the device. The overlay cannot call a chat API, the cloud or the VoxNexus connector. For a follow-up question, open a selection in the reader or paste the passage yourself. Disconnecting a session leaves the automatic setting unchanged. Return it to **Dictionary only** to turn off overlay inference. Removing the model also turns it off.

Automatic checks can leave many source words unchanged, especially with small general-purpose models. Use the dictionary for the most predictable coverage and lowest resource use. Multiple app surfaces may have separate worker processes. On low-memory devices avoid running simultaneous checks.

The open tutor keeps the latest 20 completed exchanges. Canceling a question restores its draft when the input is empty. A follow-up sends at most three recent messages to local Qwen or five to a chat service, each limited to 360 UTF-16 code units. The reader keeps complete characters at both ends of a prompt. For long follow-ups, Qwen checks the token budget and drops the previous exchange if necessary to leave space for the question and answer. Closing the dialog clears the conversation.

## On-device models

No model files are redistributed. Review the exact publisher terms before downloading or importing. Use the links in Settings for the pinned release, then select **Use model** after verification.

| Model | Download | Role |
| --- | ---: | --- |
| [Qwen 2.5 0.5B Instruct](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF) | 409 MiB | Short answers, follow-ups and translation checks. Apache 2.0. |
| [Hy-MT3 1.8B](https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF) | 1,286 MiB | Translation using sentence context and register. Q4_K_M, Apache 2.0. Allow at least 6 GB free RAM. |
| [PLaMo 3 Translate 0.8B](https://huggingface.co/pfnet/plamo-3-translate-0.8b-GGUF) | 522 MiB | Translation with nearby context, a small glossary and plain or polite Japanese. |
| [PLaMo 3 Translate 2B](https://huggingface.co/pfnet/plamo-3-translate-2b-GGUF) | 1,620 MiB | Larger experimental translator for high-memory desktops. |

- For large models use a regular browser profile. Private windows can have lower memory-backed storage limits. Use a current 64-bit browser with WebAssembly, dedicated workers, site storage and ample disk space for temporary copies. Start with at least 2 GB of free RAM for the small models or 6 GB for the 2B option. Browser allocation limits may prevent large models from starting even with free memory. Extension policies may prevent a model worker from starting. Use the web or desktop reader if needed.
- PLaMo is subject to the [PFN license](https://plamo.preferredai.jp/info/plamo-community-license-en). Check commercial eligibility and registration requirements, including development use. Listing a model does not grant a license. Treat both PLaMo integrations as experimental until tested with authorized weights and target hardware.
- Downloads contact Hugging Face and its file servers. If the browser blocks a download, import the exact authorized file. The default Android build accepts imports only. Yomu online also supports optional downloads. SHA-256 and size must agree with the pinned release before committing a browser-private file. The importer uses the origin private file system when available and IndexedDB as a fallback. Existing IndexedDB copies migrate when opened if space permits. An interrupted download must be restarted. No access token is needed by the reader for a local import.
- One engine is active per reader session. An idle local worker is released after about 90 seconds. Choose **Disconnect** to end the session. Use the trash button beside a model to delete its stored copy. This leaves learning records and the original file you imported intact. Browser site-data deletion may remove both models and records.
- **Check context while reading** is optional for on-device models. Visible matches within the learner’s range wait in their source language. Exact form, register, study settings and exclusions are rechecked. For a small set of ambiguous English and Chinese terms, the reader can accept a different vetted dictionary sense if the local output matches it exactly. Unverified results stay unchanged. Pausing, leaving the reader or scrolling away cancels pending checks. Battery saver pauses new automatic requests. Older browsers that require a remote compatibility worker may fail to start a local model. The app disables the runtime’s automatic CDN fallback. Web power detection depends on browser support.
- **Settings → Data & privacy → Clear translation cache** clears temporary results, resets dictionary lookups and releases the local worker. The installed file remains available for the next request. Reader translations are session-only, capped at 64, and invalidated on an engine change or reload. Automatic overlays keep up to 256 temporary decisions keyed by the local model, source context and study preferences. They cancel stale work when a grant or placement is lost.

Local checks run one at a time. A small scroll keeps a still-visible check running and delays text changes until the page settles. Moving the phrase out of view cancels the check. If verification fails or takes too long, the original stays readable. The first request after a worker shuts down can take longer while the model loads again.

During verification the app compares incoming text with the eligible dictionary forms. It stops generation if none can still match. It waits for the complete response before accepting a form, since additional text could change its meaning. The expected forms stay outside the prompt and sampling rules. This early stop never applies to open-ended tutor replies.

The importer reuses the input buffer on browsers that support byte streams. It verifies SHA-256 in small steps, writes up to 1 MiB at a time and reports 100% after the file is saved. The IndexedDB fallback keeps its own copy of the verified bytes. This can require extra memory in private windows. Large files use a bundled WebAssembly implementation when available and a JavaScript fallback otherwise. The runtime reserves 1,536 context tokens for Qwen and 1,024 for the translation models. The model weights still account for most of the memory required during inference.

## Other engines

After enabling a service, choose **Test connection** to send a sample translation request for “hospital”. The test never uses your current passage. It distinguishes a working connection from an exact match for 病院. The provider may bill for the request. You can cancel a pending check, although the provider may already have received it.

The reader accepts up to 256 KiB of decoded JSON per response and up to 4,000 characters of chat text or 512 characters of VoxNexus translation. It stops oversized responses before displaying them. Changing engines or clearing the translation cache cancels pending requests.

**VoxNexus MT** uses the optional [local connector](tools/VoxNexus.md) on a computer. It requires registration, authorized Q4_0 weights and the compatible official CLI. Only the exact phrase goes to the loopback service. Its model files are managed outside Yomu. Use a trusted HTTP or HTTPS origin, the desktop reader or extension. Direct file origins cannot connect.

**Local server** accepts a loopback Chat Completions API such as http://127.0.0.1:8080/v1. Run a trusted model server with CORS enabled for exactly the reader origin displayed in Settings. The provider controls its own logs and network activity. The model field must match the server's model name.

**Cloud translation and tutor** requires separate explicit consent for a session. Supply the provider's HTTPS base URL ending in the path before /chat/completions, a model name and a restricted, short-lived key if needed. Only use a provider intended for client-side connections with CORS enabled. Yomu keeps these settings in memory. A wording check sends a source fragment and a clipped sentence. Tutor messages may additionally include the Japanese term, dictionary notes, example and up to five recent chat turns of up to 360 characters each. Provider billing and retention rules apply. Do not submit sensitive content. Local errors never switch to a cloud service.

# Offline vocabulary

The application ships the original hand-written entries plus 10,020 additional Japanese headwords. Each extended record has English and Traditional Chinese source phrases, a reading, part of speech, and a Japanese example. The web app, extension and Android builds use the same embedded data without fetching dictionary files at runtime.

## Where the data comes from

See [NOTICE.txt](NOTICE.txt) for authors, licenses, attribution and snapshot dates. The adapted dictionary data is shared under CC BY-SA 4.0. Example sentences are unchanged from Tatoeba and retain their original license. Each sentence number links the credit to its original record. The source identifies an owner for some sentences.

- JMdict provides Japanese headwords, readings, parts of speech, English glosses and links to examples by sense. The generator checks the Japanese text and sentence number against Tatoeba.
- The generator aligns Traditional Chinese headwords through CC-CEDICT glosses, multilingual WordNet concepts and Japanese character variants. It favors evidence from several sources and frequent spellings. The hand-selected pairs in [preferred.tsv](preferred.tsv) take precedence over generated candidates. All generated entries yield to the original dictionary.
- Estimated JLPT bands require a unique headword and reading match in Open Anki JLPT Decks. Other records are marked **Unrated** and are eligible only with the full N5–N1 range.
- The application generates grammar hints from part-of-speech tags, including polite forms of regular verbs, and estimates topics from English keywords.

A shared English gloss by itself is insufficient evidence for automatic Chinese substitutions. Those entries remain available for search and show a caveat in the usage notes. The added entries are automatically selected and have not all had human review. Polysemy, regional usage and names can cause an incorrect translation or topic. The Tatoeba sentence illustrates the Japanese sense. It does not translate the reader's source sentence.

## Rebuild

Ordinary builds use the checked-in [data.ts](data.ts). Updating the source data requires Python 3.10 or newer, curl and a working Node installation. From the repository root, install dependencies with `npm ci`, then run the following commands.

```sh
python3 lexicon/build.py
npm test
```

The generator caches raw snapshots and an inspectable `results.json` under `artifacts/lexicon/`. The snapshots are verified against [sources.json](sources.json). Some sources publish rolling snapshots. For an exact rebuild after they change, restore matching files to this cache. For an intentional update, review the newer upstream terms, run `python3 lexicon/build.py --refresh`, inspect changed hashes and results, and update attribution dates.

The generated module contains zlib-compressed JSON encoded as Base64. Rows store the JMdict sequence number and one-based sense, Japanese spelling, kana, estimated JLPT number (zero if unknown), grammar category, English and Traditional Chinese source phrases, Tatoeba ID, Japanese example, sentence owner if known and the alignment evidence. Stable IDs use the JMdict sequence and sense so both reading languages share the same learning history.

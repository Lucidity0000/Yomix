import { strFromU8, unzlibSync } from 'fflate'
import { assetBytes } from './base64'
import { blockSize, directory, examples, lessonExamples, wordExamples, words } from '../lexicon/data'
import type { Entry, Lang, Level } from './types'

type Category = 'noun' | 'suru' | 'godan' | 'ichidan' | 'verb' | 'phrase' | 'adv' | 'na' | 'iadj'
type Words = {
  ja: string[]
  kana: string[]
  confidence: string[]
}
type Examples = { id: number[]; text: string[]; author: string[] }

// POS tags come from the specific JMdict sense. A bilingual hint is shared by
// every word with the same use unless we can give its actual inflection.
const notes = {
  noun: {
    en: 'A noun. Look for the particle after it to see its role in the sentence.',
    zh: '名詞。留意後面的助詞，了解它在句中的作用。',
  },
  suru: {
    en: 'This noun can also express an action when followed by する.',
    zh: '這個名詞後面可加 する，表示動作。',
  },
  phrase: {
    en: 'Read this expression as a unit. Its meaning depends on the surrounding sentence.',
    zh: '把這個說法當作一個整體來讀，並留意上下文。',
  },
  na: {
    en: 'Can be used as a な-adjective. Before a noun, this type usually takes な.',
    zh: '可作な形容詞使用。這類詞修飾名詞時通常加 な。',
  },
  iadj: {
    en: 'An い-adjective. Keep the final い when describing a noun directly.',
    zh: 'い形容詞。直接修飾名詞時，保留末尾的 い。',
  },
  adv: {
    en: 'An adverb. Look for the verb or adjective it modifies.',
    zh: '副詞。留意它所修飾的動詞或形容詞。',
  },
  verb: {
    en: 'A verb. Compare this headword with the ending in the example to see how it is used.',
    zh: '動詞。可對照詞條和例句中的詞尾，了解用法。',
  },
}

function hint(group: Category, ja: string) {
  if (group !== 'godan' && group !== 'ichidan') return notes[group]
  const godan = group === 'godan'
  const ending = godan ? 'いきぎしちにびみり'['うくぐすつぬぶむる'.indexOf(ja.slice(-1))] : ''
  if (ending === undefined || /(?:なさる|下さる|くださる|ござる|いらっしゃる|おっしゃる|仰る)$/.test(ja))
    return notes.verb
  const polite = ja.slice(0, -1) + ending + 'ます'
  return {
    en: `${godan ? 'A godan verb' : 'An ichidan verb'}. Use ${polite} for the polite nonpast form.`,
    zh: `${godan ? '五段' : '一段'}動詞。禮貌的非過去式是 ${polite}。`,
  }
}

// Many search-only nouns and adjectives share the exact same note.
// Keep the warning separate from the note on eligible entries.
const warnings = new WeakMap<Entry['note'], Entry['note']>()
function approximate(note: Entry['note']) {
  let warning = warnings.get(note)
  if (!warning) {
    warning = {
      en: note.en + ' The Chinese gloss is approximate and excluded from automatic matching.',
      zh: note.zh + ' 中文釋義僅供參考，不用於自動配對。',
    }
    warnings.set(note, warning)
  }
  return warning
}

const topics: [string, RegExp][] = [
  [
    'Travel',
    /\b(airport|journey|train|railway|railroad|road|subway|flight|boat|ship|ticket|traffic|port|harbor|roadside|travel|tour|transport|hotel|passenger|vehicle|airplane|bus|car|taxi|bicycle|highway|route|map|luggage|driver|destination|abroad|tourist|sightseeing|trip|visa|passport|museum|temple|shrine)\b/,
  ],
  [
    'Food',
    /\b(food|meal|meat|fish|fruit|vegetable|bread|salt|sugar|spice|cake|bake|sauce|rice|tea|noodle|dinner|kitchen|lunch|breakfast|dessert|cooking|drink|butter|eat|restaurant|juice|wine|beer|milk|soup|cuisine|potato|cheese|flavor|bitter|sweet|chocolate|candy|delicious|snack|steak|salad|cafe|sandwich)\b/,
  ],
  [
    'Nature',
    /\b(storm|tree|snow|rain|wind|river|mountain|sky|weather|lightning|sea|ocean|beach|animal|wild|plant|bird|forest|field|flower|season|insect|cloud|valley|island|earth|water|star|sun|moon|light|natural|lake|landscape|volcano|earthquake|flood|climate|air|species|environment|pollution|temperature|dog|cat|garden|seed|leaf|stone|rock|desert|planet)\b/,
  ],
  [
    'Work',
    /\b(company|business|office|meeting|finance|financial|industry|market|trade|work|job|employee|employer|labor|staff|factory|bank|manager|worker|capital|sale|sales|tax|profit|budget|income|salary|economic|economy|money|investment|professional|production|customer|client|research|career|employ|contract|project|interview|computer|document|report|payment|product|law|legal|government|political|election)\b/,
  ],
  [
    'Conversation',
    /\b(ask|answer|speech|voice|talk|apology|greeting|conversation|question|reply|tell|speak|hello|thank|thanks|dialogue|discuss|debate|opinion|word|request|inform|explain|disagree|agree|invite|invitation|promise|insult|chat|complaint)\b/,
  ],
  [
    'Culture',
    /\b(tradition|traditional|education|school|student|teacher|university|exam|examination|lesson|study|language|literature|book|author|writer|library|write|read|music|song|sing|art|painting|dance|culture|film|movie|history|historical|poem|festival|novel|religion|religious|theater|theatre|performance|game|sport|baseball|soccer|football|science|piano|guitar|concert|story|newspaper|magazine|television|drama|photograph)\b/,
  ],
]

// Reviewed secondary spellings must match even before the entry itself
// is needed. Keep these in one place for both lookup and search.
const extra = new Map<string, Partial<Record<Lang, string[]>>>([
  ['jm-1053280-1', { zh: ['便利商店', '超商'] }],
  ['jm-1420900-1', { en: ['metro'], zh: ['捷運'] }],
  ['jm-1153670-1', { en: ['cheap'], zh: ['便宜'] }],
  ['jm-1283190-2', { zh: ['很貴'] }],
  ['jm-1343460-1', { zh: ['很熱', '好熱'] }],
  ['jm-1277450-1', { en: ['like', 'likes', 'to like'], zh: ['喜歡', '喜愛'] }],
  ['jm-1328190-1', { en: ['to help'], zh: ['幫忙'] }],
  ['jm-1510650-1', { en: ['to change'], zh: ['改變'] }],
])
const edits: Record<string, (e: Entry) => void> = {
  'jm-2848696-1': (e) => {
    e.uncertainChinese = false
  },
  'jm-1277000-1': (e) => {
    e.meaning = { en: 'A row, a heated argument', zh: '爭吵、口角' }
  },
  'jm-1392020-1': (e) => {
    e.meaning.en = 'The bow of a ship'
  },
  'jm-1108540-1': (e) => {
    e.meaning = { en: 'A fan, an admirer', zh: '粉絲、崇拜者' }
  },
  'jm-1277450-1': (e) => {
    e.meaning = { en: 'To like, to be fond of', zh: '喜歡、喜愛' }
    e.note = {
      en: '好き is a な-adjective. Use が for the thing you like, as in 猫が好きです.',
      zh: '好き 是な形容詞。喜歡的對象用 が 標示，例如 猫が好きです。',
    }
  },
}

const wordLevel = (level: number): Entry['level'] => (level ? (`N${level}` as Level) : 'Unrated')
const wordKind = (group: Category): Entry['kind'] => (group === 'phrase' ? 'expression' : 'word')

// Matching, browsing and review lists rarely need a whole block of examples.
// Share the getters across entries, keeping just a row number on each word.
// Enumerable fields preserve examples and credits when a word is copied.
const row = Symbol('dictionary row')
type ExampleSource = { [row]: number }
function example(this: ExampleSource) {
  const i = this[row]
  return sentences.get(i).text[i % blockSize]
}
function exampleCredit(this: ExampleSource) {
  const i = this[row]
  const at = i % blockSize
  const evidence = sentences.get(i)
  const author = evidence.author[at]
  return `Tatoeba #${evidence.id[at]}${author ? ' · ' + author : ''}`
}
function withExample(word: Omit<Entry, 'example' | 'exampleCredit'>, index: number): Entry {
  return Object.defineProperties(word, {
    [row]: { value: index },
    example: { get: example, enumerable: true },
    exampleCredit: { get: exampleCredit, enumerable: true },
  }) as Entry
}

function expand(index: number): Entry {
  const strings = spellings()
  const id = strings.ids[index]
  const en = strings.en[index]
  const zh = strings.zh[index]
  const at = index % blockSize
  const word = details.get(index)
  const ja = word.ja[at]
  const group = strings.group[index]
  const kana = word.kana[at].replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
  const entry = withExample(
    {
      uncertainChinese: word.confidence[at] === 'gloss',
      id,
      extended: true,
      noun: group === 'noun' || group === 'suru',
      ja,
      kana,
      base: ja,
      reading: kana,
      level: wordLevel(strings.level[index]),
      kind: wordKind(group),
      source: { en: [en], zh: [zh] },
      meaning: { en: en[0].toUpperCase() + en.slice(1), zh },
      note: hint(group, ja),
      topic: topics.find(([, test]) => test.test(en))?.[0] ?? 'Daily life',
    },
    index,
  )
  const aliases = extra.get(id)
  if (aliases?.en) entry.source.en.push(...aliases.en)
  if (aliases?.zh) entry.source.zh.push(...aliases.zh)
  edits[id]?.(entry)
  if (entry.uncertainChinese) entry.note = approximate(entry.note)
  return entry
}

// Lookup needs just the directory. Dictionary search can read the Japanese
// spellings without unpacking thousands of sentences and their credits.
function unpack<T>(data: string): T {
  return JSON.parse(strFromU8(unzlibSync(assetBytes(data))))
}
function blocks<T>(packed: string[]) {
  const cache: T[] = []
  return {
    get(index: number) {
      const block = Math.floor(index / blockSize)
      return (cache[block] ??= unpack<T>(packed[block]))
    },
    clear() {
      cache.length = 0
    },
  }
}
type Spellings = { ids: string[]; en: string[]; zh: string[]; level: number[]; group: Category[] }
let strings: Spellings | undefined
const details = blocks<Words>(words)
const sentences = blocks<Examples>(examples)
let byWord: ReturnType<typeof blocks<(number[] | null)[]>> | undefined
let byLesson: Record<string, number[]> | undefined
const entries: Entry[] = []
let byId: Map<string, number> | undefined

function spellings() {
  return (strings ??= unpack<Spellings>(directory))
}
// Leaving Dictionary can free the blocks that were only needed for the
// search index. Keep the spellings and already displayed entries ready.
export function releaseDetails() {
  details.clear()
  sentences.clear()
  byWord = undefined
  byLesson = undefined
}
export function releaseLexicon() {
  releaseDetails()
  strings = undefined
  entries.length = 0
  byId = undefined
}

export function visitSpellings(lang: Lang, add: (spelling: string, index: number) => void) {
  const data = spellings()
  for (let i = 0; i < data.ids.length; i++) {
    add(data[lang][i], i)
    const aliases = extra.get(data.ids[i])?.[lang]
    if (aliases) for (const alias of aliases) add(alias, i)
  }
}

export function extendedIndex(id: string) {
  if (!id.startsWith('jm-')) return
  if (!byId) {
    const index = new Map<string, number>()
    spellings().ids.forEach((key, i) => index.set(key, i))
    byId = index
  }
  return byId.get(id)
}

export function extendedEntry(index: number): Entry {
  // Preserve identity across languages, flashcards and open dialogs.
  return (entries[index] ??= expand(index))
}
export function extendedSpelling(index: number) {
  return details.get(index).ja[index % blockSize]
}

export function expandDictionary(): Entry[] {
  return spellings().ids.map((_, i) => extendedEntry(i))
}

// Opening a vocabulary card should not unpack the full corpus just to see
// whether it has another example. Unknown terms still use the full scan.
function exampleBlocks(word: Entry | string) {
  if (typeof word !== 'string' && row in word && typeof word[row] === 'number') {
    const i = word[row]
    byWord ??= blocks<(number[] | null)[]>(wordExamples)
    return byWord.get(i)[i % blockSize]
  }
  const term = typeof word === 'string' ? word : word.ja
  byLesson ??= unpack<Record<string, number[]>>(lessonExamples)
  return Object.hasOwn(byLesson, term) ? byLesson[term] : undefined
}
export function* extraExamples(word: Entry | string) {
  const term = typeof word === 'string' ? word : word.ja
  const selected = exampleBlocks(word)
  for (const block of selected ?? examples.keys()) {
    const i = block * blockSize
    const { text } = sentences.get(i)
    for (let j = 0; j < text.length; j++) if (text[j].includes(term)) yield extendedEntry(i + j)
  }
}

// Browse with just the filter keys. Only the visible page needs full entries.
export type Listing = Entry | (Pick<Entry, 'level' | 'kind' | 'id'> & { index: number })
export function extendedListing(index: number): Listing {
  if (entries[index]) return entries[index]
  const { ids, level, group } = spellings()
  return { index, id: ids[index], level: wordLevel(level[index]), kind: wordKind(group[index]) }
}
export function* listings(): Generator<Listing> {
  const { ids } = spellings()
  for (let i = 0; i < ids.length; i++) yield extendedListing(i)
}
export function displayed(item: Listing) {
  return 'index' in item ? extendedEntry(item.index) : item
}

export function searchValues(item: Listing) {
  // Regular extended rows use their two source strings as glosses too.
  // The search field folds case and kana for both forms of a reading.
  if ('index' in item && !extra.has(item.id) && !Object.hasOwn(edits, item.id)) {
    const { index } = item
    const at = index % blockSize
    const word = details.get(index)
    const data = spellings()
    return [word.ja[at], word.kana[at], data.en[index], data.zh[index]]
  }
  const entry = displayed(item)
  const values = [
    entry.ja,
    entry.kana,
    entry.meaning.en,
    entry.meaning.zh,
    ...entry.source.en,
    ...entry.source.zh,
  ]
  if (entry.base !== entry.ja) values.push(entry.base)
  if (entry.reading !== entry.kana) values.push(entry.reading)
  return values
}

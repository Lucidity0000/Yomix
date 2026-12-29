import { strFromU8, unzlibSync } from 'fflate'
import packed from '../lexicon/data'
import type { Entry, Level } from './types'

type Category = 'noun' | 'suru' | 'godan' | 'ichidan' | 'verb' | 'phrase' | 'adv' | 'na' | 'iadj'
type Row = [
  sequence: number,
  sense: number,
  ja: string,
  kana: string,
  level: number,
  category: Category,
  english: string,
  chinese: string,
  sentenceId: number,
  example: string,
  author: string,
]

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

export function expandDictionary(): Entry[] {
  // Use an indexed loop so older WebViews need no Base64 API polyfill
  // and avoid materializing a large temporary array of characters.
  const binary = atob(packed)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
  const rows: Row[] = JSON.parse(strFromU8(unzlibSync(bytes)))
  return rows.map(([sequence, sense, ja, reading, level, group, en, zh, sentence, example, author]) => {
    const kana = reading.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
    return {
      id: `jm-${sequence}-${sense}`,
      extended: true,
      noun: group === 'noun' || group === 'suru',
      ja,
      kana,
      base: ja,
      reading: kana,
      level: level ? (`N${level}` as Level) : 'Unrated',
      kind: group === 'phrase' ? 'expression' : 'word',
      source: { en: [en], zh: [zh] },
      meaning: { en: en[0].toUpperCase() + en.slice(1), zh },
      note: hint(group, ja),
      topic: topics.find(([, test]) => test.test(en))?.[0] ?? 'Daily life',
      example,
      exampleCredit: `Tatoeba #${sentence}${author ? ' · ' + author : ''}`,
    }
  })
}

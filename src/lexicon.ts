import { strFromU8, unzlibSync } from 'fflate'
import { assetBytes } from './base64'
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
  confidence: string,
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

export function expandDictionary(): Entry[] {
  const rows: Row[] = JSON.parse(strFromU8(unzlibSync(assetBytes(packed))))
  return rows.map(
    ([sequence, sense, ja, reading, level, group, en, zh, sentence, example, author, confidence]) => {
      const kana = reading.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
      const entry: Entry = {
        uncertainChinese: confidence === 'gloss',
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
      // Extra vetted everyday senses. Keep the same IDs as earlier releases.
      switch (entry.id) {
        case 'jm-2848696-1':
          entry.uncertainChinese = false
          break
        case 'jm-1053280-1':
          entry.source.zh.push('便利商店', '超商')
          break
        case 'jm-1420900-1':
          entry.source.en.push('metro')
          entry.source.zh.push('捷運')
          break
        case 'jm-1153670-1':
          entry.source.zh.push('便宜')
          entry.source.en.push('cheap')
          break
        case 'jm-1283190-2':
          entry.source.zh.push('很貴')
          break
        case 'jm-1277000-1':
          entry.meaning = { en: 'A row, a heated argument', zh: '爭吵、口角' }
          break
        case 'jm-1392020-1':
          entry.meaning.en = 'The bow of a ship'
          break
        case 'jm-1108540-1':
          entry.meaning = { en: 'A fan, an admirer', zh: '粉絲、崇拜者' }
          break
        case 'jm-1343460-1':
          entry.source.zh.push('很熱', '好熱')
          break
        case 'jm-1277450-1':
          entry.source.en.push('like', 'likes', 'to like')
          entry.source.zh.push('喜歡', '喜愛')
          entry.meaning = { en: 'To like, to be fond of', zh: '喜歡、喜愛' }
          entry.note = {
            en: '好き is a な-adjective. Use が for the thing you like, as in 猫が好きです.',
            zh: '好き 是な形容詞。喜歡的對象用 が 標示，例如 猫が好きです。',
          }
          break
        case 'jm-1328190-1':
          entry.source.en.push('to help')
          entry.source.zh.push('幫忙')
          break
        case 'jm-1510650-1':
          entry.source.en.push('to change')
          entry.source.zh.push('改變')
          break
      }
      if (entry.uncertainChinese) entry.note = approximate(entry.note)
      return entry
    },
  )
}

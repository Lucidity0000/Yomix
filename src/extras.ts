import { entryById, visitDictionary } from './dictionary'
import { extendedEntry } from './lexicon'
import type { Entry, Lang } from './types'

const normalize = (s: string) => s.trim().normalize('NFKC').toLowerCase().replaceAll('’', "'")

/** Exact dictionary requests bypass automatic filtering and never retain the selection. */
export function manualMatches(text: string, lang: Lang): Entry[] {
  const query = normalize(text)
  if (!query || query.length > 96) return []
  const found = new Map<string, Entry>()
  if (lang === 'en' && query === 'bank') {
    const riverbank = entryById('jm-1390060-1')
    if (riverbank) found.set(riverbank.id, riverbank)
  }
  visitDictionary(lang, (spelling, ref) => {
    if (normalize(spelling) !== query) return
    const entry = typeof ref === 'number' ? extendedEntry(ref) : ref
    if (found.has(entry.id) || (lang === 'zh' && entry.uncertainChinese)) return
    found.set(entry.id, entry)
  })
  return [...found.values()]
}

type Form = [ja: string, kana: string, en: string, zh: string, example: string]
const made: Form = ['間に合った', 'まにあった', 'Made it in time', '及時趕上了', '電車に間に合った。']
const missed: Form = [
  '間に合わなかった',
  'まにあわなかった',
  'Did not make it in time',
  '沒趕上',
  '電車に間に合わなかった。',
]
const caught: Form = [
  '追いついた',
  'おいついた',
  'Caught up with someone ahead',
  '追上了前面的人',
  '友達に追いついた。',
]

// Key by sense and inflection. A different register or tense needs its own review.
const comparisons = new Map<string, { en: string; zh: string; forms: Form[] }>([
  [
    'in-time:間に合った',
    {
      en: 'The key is timing. You arrived before it was too late.',
      zh: '關鍵是時間。你在期限之前及時趕到了。',
      forms: [made, caught, missed],
    },
  ],
  [
    'in-time:間に合わなかった',
    {
      en: 'The deadline has passed. The negative ending tells us it was too late.',
      zh: '時間已經過了。否定形表示已經來不及了。',
      forms: [missed, made],
    },
  ],
  [
    'train:電車',
    {
      en: 'You’re riding the train. 電車 refers to the vehicle you board.',
      zh: '這裡指的是搭乘的電車。',
      forms: [
        ['電車', 'でんしゃ', 'An electric train', '電車', '電車に乗った。'],
        ['駅', 'えき', 'The station where you board', '搭車的車站', '駅で待ち合わせた。'],
        ['線路', 'せんろ', 'The tracks the train runs on', '列車行駛的軌道', '線路沿いを歩いた。'],
      ],
    },
  ],
  [
    'air-conditioning:エアコンをつける',
    {
      en: 'The action turns on an appliance. For a door or window, use 開ける.',
      zh: '這裡的「開」是啟動電器。開門或開窗則用 開ける。',
      forms: [
        [
          'エアコンをつける',
          'えあこんをつける',
          'Turn on the air conditioner',
          '開冷氣',
          '暑いのでエアコンをつける。',
        ],
        ['窓を開ける', 'まどをあける', 'Open a window', '開窗', '朝、窓を開ける。'],
      ],
    },
  ],
])
export function contrast(entry: Entry, lang: Lang, passage = '') {
  const data = comparisons.get(entry.id + ':' + entry.ja)
  if (!data) return
  const station = entry.ja === made[0] && /platform|月台|for the train/i.test(passage)
  const clue = station
    ? lang === 'en'
      ? 'You reached the platform before the train left. The clue is timing.'
      : '你在列車出發前到達月台。關鍵在於時間。'
    : data[lang]
  return {
    clue,
    forms: data.forms.map(([ja, kana, en, zh, example]) => ({
      ja,
      kana,
      meaning: lang === 'en' ? en : zh,
      example,
    })),
  }
}

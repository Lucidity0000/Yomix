import type { Lang } from '../types'

// Keep common particle contrasts grounded in complete Japanese sentences.
// Only handle questions with an explicit grammatical cue and a known use.
const particles: [RegExp, string, string][] = [
  [
    /means of (?:travel|transport|getting)|mode of transport|by (?:bus|train|car|plane)|transport(?:ation)?|vehicle|交通工具|交通方式|搭(?:車|乘)|坐(?:車|火車|電車)|電車で/iu,
    'Use で for the means of transport. 電車で学校に行きます。I go to school by train. 電車 is the train, で marks how you travel, and に marks the destination.',
    '表示交通工具用「で」。電車で学校に行きます。我搭電車去學校。「電車」是交通工具，「で」表示方式，「に」表示目的地。',
  ],
  [
    /destination|direction of (?:travel|movement)|going to a place|目的地|移動方向|前往/iu,
    'Use に for a destination. 学校に行きます。I go to school. 学校へ行きます also works and emphasizes direction. Here へ is pronounced え.',
    '到達的目的地可用「に」。学校に行きます。我要去學校。也可以說「学校へ行きます」，強調方向。這裡的「へ」讀作「え」。',
  ],
  [
    /direct object|object of (?:the |a )?verb|受詞|賓語/iu,
    'Use を for the direct object of an action. 本を読みます。I read a book. The particle を is pronounced お.',
    '動作的直接受詞用「を」。本を読みます。我讀書。助詞「を」讀作「お」。',
  ],
  [
    /topic|主題|話題/iu,
    'は marks the topic and is pronounced わ here. 私は学生です。As for me, I am a student. が can identify the subject, as in 誰が来ましたか。Who came?',
    '「は」標示主題，這裡讀作「わ」。私は学生です。我是學生。「が」可以標示主語，例如「誰が来ましたか。」誰來了？',
  ],
  [
    /specific time|point in time|clock time|what time|特定時間|時間點|幾點/iu,
    'Use に for a specific time. 七時に起きます。I get up at seven. Relative time words like 今日 and 明日 usually stand on their own.',
    '明確的時間點用「に」。七時に起きます。我七點起床。「今日」和「明日」等相對時間詞通常不加「に」。',
  ],
  [
    /tool|instrument|means of (?:doing|an action)|工具|手段/iu,
    'で marks the tool or means you use. 箸で食べます。I eat with chopsticks.',
    '「で」表示使用的工具或手段。箸で食べます。我用筷子吃飯。',
  ],
  [
    /location|where|place of|existence|action takes place|に.{0,12}で|で.{0,12}に|場所|地點|存在|在哪裡/iu,
    'Use で for the place of an activity. 公園で遊びます。I play in the park. Use に with いる or ある for location. 公園に猫がいます。There is a cat in the park.',
    '活動的地點用「で」。公園で遊びます。我在公園玩。表示人或事物存在的地點，配合「いる」或「ある」用「に」。公園に猫がいます。公園裡有一隻貓。',
  ],
]
export function grammarReference(question: string, lang: Lang) {
  if (
    !/\bparticles?\b|助詞|(?:use|using|why|用|為什麼).{0,12}[はがをでにへ]|に.{0,12}で|で.{0,12}に/iu.test(
      question,
    )
  )
    return
  for (const [pattern, en, zh] of particles) if (pattern.test(question)) return lang === 'zh' ? zh : en
}

// Literal component glosses help with recognition. They do not predict a
// compound's pronunciation or establish how the word originated.
const components = new Map<string, string[]>(
  (
    '電:electricity:電力 車:vehicle:車輛 自:self:自己 動:move:移動 転:turn:轉動 駅:station:車站 切:cut:切開 符:token:憑證 乗:ride:乘坐 船:ship:船 飛:fly:飛行 行:go:行走 機:machine:機器 空:sky:天空 港:port:港口 地:ground:地面 下:below:下方 鉄:iron:鐵 道:road:道路 旅:travel:旅行 時:time:時間 間:interval:間隔 合:fit:符合 計:measure:計量 ' +
    '学:study:學習 校:school:學校 生:life:生命 先:before:先 本:book:書籍 語:language:語言 外:outside:外面 国:country:國家 中:middle:中間 文:writing:文字 字:character:字 漢:Han:漢 読:read:閱讀 書:write:書寫 図:diagram:圖形 館:building:館 室:room:房間 友:friend:朋友 達:reach:到達 家:home:家 族:family:家族 子:child:孩子 父:father:父親 母:mother:母親 ' +
    '朝:morning:早晨 昼:daytime:白天 夜:night:夜晚 夕:evening:傍晚 今:now:現在 日:day:日子 月:moon:月亮 年:year:年 週:week:週 明:bright:明亮 毎:every:每 大:big:大 小:small:小 長:long:長 高:high:高 新:new:新 古:old:舊 天:sky:天空 気:spirit:氣 雨:rain:雨 山:mountain:山 川:river:河流 海:sea:海 水:water:水 木:tree:樹 花:flower:花 風:wind:風 雪:snow:雪 ' +
    '食:eat:吃 飯:meal:餐 飲:drink:喝 物:thing:物品 茶:tea:茶 魚:fish:魚 肉:meat:肉 牛:cow:牛 米:rice:米 酒:alcohol:酒 店:shop:商店 買:buy:買 会:meet:會面 社:association:組織 員:member:成員 仕:serve:做事 事:matter:事情 人:person:人 話:speak:說話 休:rest:休息 目:eye:眼睛 見:see:看 聞:hear:聽 手:hand:手 紙:paper:紙 金:gold:金 銀:silver:銀 東:east:東 西:west:西 南:south:南 北:north:北 京:capital:首都'
  )
    .split(' ')
    .map((row) => {
      const [char, en, zh] = row.split(':')
      return [char, [en, zh]]
    }),
)

export function kanjiReference(question: string, lang: Lang, term: string) {
  if (!/kanji|individual characters|漢字|拆字|每個字/iu.test(question)) return
  const chars = [...new Set(term.match(/\p{Script=Han}/gu))]
  if (!chars.length || chars.some((c) => !components.has(c))) return
  const meanings = chars.map((c) => c + ' · ' + components.get(c)![lang === 'zh' ? 1 : 0]).join(' / ')
  return lang === 'zh'
    ? '漢字字義提示（不是字源解釋）\n' + meanings
    : 'Kanji meanings as a memory aid\n' + meanings
}

// If a small model invents a translation or drops a character from a memory
// aid, use the known component associations and whole-word meaning instead.
export function memoryAid(question: string, lang: Lang, term: string, meaning: string, response: string) {
  if (!/mnemonic|memory trick|記憶|記住|記法/iu.test(question)) return
  const reference = kanjiReference('kanji', lang, term)
  if (!reference) return
  const hints = reference
    .split('\n')[1]
    .split(' / ')
    .map((c) => c.split(' · ')[1])
  const answer = response.toLowerCase()
  if (
    [meaning, ...hints].every((h) => answer.includes(h.toLowerCase())) &&
    !/means? |word for |translates?|意思|翻譯/iu.test(answer)
  )
    return
  return lang === 'zh'
    ? '記憶提示：想像「' + hints.join('」和「') + '」，把它們和「' + meaning + '」連起來。\n' + reference
    : 'Picture ' +
        hints.join(' and ') +
        ' together to remember ' +
        term +
        ' (' +
        meaning.toLowerCase() +
        ').\n' +
        reference
}

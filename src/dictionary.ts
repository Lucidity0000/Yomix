import { expandDictionary, extendedEntry, extendedIndex, releaseLexicon, visitSpellings } from './lexicon'
import type { Entry, Kind, Lang, Level, Register } from './types'

// Original bilingual glosses, examples and usage notes. JLPT bands are estimates.
// Entries sharing a sense ID share learning history, even across inflections.
export const topics = ['Travel', 'Daily life', 'Food', 'Nature', 'Work', 'Conversation', 'Culture']
const curated: Entry[] = []

function section(topic: string) {
  return (
    id: string, level: Level, ja: string, kana: string, en: string, zh: string,
    definition: string, translation: string, usage: string, note: string, example: string,
    priority = 1, kind: Kind = 'word', base = ja, reading = kana, register?: Register,
  ) => {
    curated.push({
      id, level, ja, kana, base, reading, topic, kind, priority, register,
      source: { en: en.split('|'), zh: zh.split('|') },
      meaning: { en: definition, zh: translation },
      note: { en: usage, zh: note },
      example,
    })
  }
}

const travel = section('Travel')
travel('in-time','N4','間に合った','まにあった','made it in time|was in time|arrived in time','趕上了|來得及了','Made it in time','趕上了、趕得上','Past of 間に合う. Use に for the train or deadline you made.','間に合う 的過去式。電車に間に合う 表示「趕上電車」。','ホームまで走って、電車に間に合った。',10,'expression','間に合う','まにあう')
travel('in-time','N4','間に合う','まにあう','make it in time|be in time','趕得上|來得及','To make it in time','趕得上、來得及','Use に to mark the event you can still catch.','用 に 標示還趕得上的活動或班次。','今から出れば、終電に間に合う。',10,'expression')
travel('in-time','N4','間に合わなかった','まにあわなかった','did not make it in time|didn’t make it in time|didn\'t make it in time','沒趕上|沒來得及','Didn’t make it in time','沒趕上','Negative past of 間に合う. The deadline has passed.','間に合う 的過去否定形，表示時間已經過了。','走ったけれど、バスに間に合わなかった。',4,'expression','間に合う','まにあう')
travel('barely-in-time','N3','ぎりぎり間に合った','ぎりぎりまにあった','barely made it in time|just made it in time','勉強趕上了|差點沒趕上|剛好趕上了','Just made it in time','勉強趕上了','ぎりぎり means there was almost no time to spare.','ぎりぎり 表示幾乎沒有多餘的時間。','締め切りにぎりぎり間に合った。',4,'expression','ぎりぎり間に合う','ぎりぎりまにあう')
travel('unlikely-in-time','N3','間に合いそうにない','まにあいそうにない','looks like I won’t make it in time|looks like I will not make it in time','看來趕不上了','It looks like I won’t make it','看來趕不上了','Attach そうにない to the verb stem to express a poor prospect.','動詞連用形加 そうにない 表示看來不太可能。','この渋滞では、約束の時間に間に合いそうにない。',3,'clause')
travel('thought-too-late','N2','間に合わないかと思った','まにあわないかとおもった','I thought I wouldn’t make it in time|I thought I would not make it in time','我以為要來不及了|我還以為趕不上了','I thought I was going to be late','還以為要來不及了','かと思った recalls a worry, often with relief.','かと思った 回顧當時的擔心，常帶有鬆了一口氣的語氣。','よかった、もう間に合わないかと思った。',3,'clause')
travel('train','N5','電車','でんしゃ','train|trains|electric train','電車|火車|列車','Train','電車、火車','Use 電車で for travel by train and 電車に乗る for getting on.','電車で 表示搭電車前往，電車に乗る 表示上車。','毎朝、電車で学校に行きます。',10)
travel('station','N5','駅','えき','station|stations|train station|railway station','火車站|車站','Station','車站','Add 前 to refer to the area just outside the station.','加上 前 變成 駅前，指車站前的區域。','駅の前で友達を待った。',10)
travel('way','N4','途中で','とちゅうで','on the way|along the way','在路上|半路上|途中','On the way','途中、半路上','Place after a verb or noun + の to show when something happened.','接在動詞或「名詞＋の」後，表示某事在過程中發生。','家に帰る途中で、パンを買った。',10,'expression')
travel('local','N3','地元の','じもとの','local','當地的|在地的','Local, from the area','在地的、當地的','Use 地元の before a noun to connect it to a particular area.','地元の 接名詞，表示與當地有關。','地元の人に道を聞いた。',10,'word','地元','じもと')
travel('platform','N4','ホーム','ほーむ','station platform|train platform|railway platform|platform','月台','Train platform','月台','A shortened form of プラットホーム, common in station announcements.','是 プラットホーム 的簡稱，車站廣播常用。','ホームで次の電車を待ちます。',2)
travel('first-train','N3','始発電車','しはつでんしゃ','first train of the day|first train','第一班電車|首班車','First train of the day','首班電車','始発 also describes the station a service starts from.','始発 也可以指列車的起點站。','始発電車で海を見に行った。',3,'expression')
travel('last-train','N3','終電','しゅうでん','last train','末班電車|末班車','Last train of the day','末班電車','終電を逃す means to miss the last train.','終電を逃す 表示錯過末班電車。','終電はもう出てしまった。',3)
travel('ticket','N5','切符','きっぷ','train ticket|ticket|tickets','車票','Ticket','車票','Use 枚 to count flat objects such as tickets.','薄薄的車票用 枚 來計數。','切符を二枚買いました。')
travel('ticket-gate','N3','改札口','かいさつぐち','ticket gate|ticket gates','剪票口|驗票口','Ticket gate','驗票口','Often shortened to 改札 when arranging to meet someone.','約碰面時常簡稱為 改札。','東口の改札口で会おう。',2)
travel('bus','N5','バス','ばす','bus|buses','公車|巴士','Bus','公車','Use に with 乗る and を with 降りる.','上車用 バスに乗る，下車用 バスを降りる。','次の駅でバスを降りた。')
travel('bus-stop','N4','バス停','ばすてい','bus stop','公車站牌|公車站','Bus stop','公車站','停 is short for 停留所, a designated stop.','停 是 停留所 的簡稱。','バス停まで歩いて五分です。',2)
travel('car','N5','車','くるま','car|cars','汽車|轎車','Car','汽車','車で means by car.','車で 表示開車或搭車前往。','車で海まで行った。')
travel('bicycle','N5','自転車','じてんしゃ','bicycle|bicycles|bike','腳踏車|自行車','Bicycle','腳踏車','自転車に乗る means to ride a bicycle.','自転車に乗る 表示騎腳踏車。','自転車で町を回ろう。')
travel('drive','N4','運転する','うんてんする','drive a car|drive the car','開車|駕駛汽車','To drive a car','開車','Mark the vehicle with を before 運転する.','在 運転する 前用 を 標示駕駛的車輛。','父は毎日車を運転する。',3,'expression')
travel('drive','N4','運転した','うんてんした','drove a car|drove the car','開了車','Drove a car','開了車','The plain past of 運転する.','運転する 的普通體過去式。','昨日は私が運転した。',2,'expression','運転する','うんてんする')
travel('airport','N5','空港','くうこう','airport|airports','機場','Airport','機場','Use 空港まで to state how far you are going.','空港まで 表示目的地到機場為止。','空港までバスで行けます。')
travel('plane','N5','飛行機','ひこうき','airplane|airplanes|aeroplane','飛機','Airplane','飛機','Use 飛行機に乗る to describe boarding a plane.','飛行機に乗る 表示搭飛機。','朝早く飛行機に乗った。')
travel('airport-delay','N2','遅延','ちえん','flight delay|train delay|service delay','班機延誤|列車延誤','Service delay','班次延誤','A formal word for delays in travel announcements.','交通公告裡表示誤點的正式用語。','大雪で電車に遅延が発生した。',3,'word','遅延','ちえん','formal')
travel('hotel','N5','ホテル','ほてる','hotel|hotels','旅館|飯店','Hotel','飯店','Use に with 泊まる to say where you stay overnight.','在 泊まる 前用 に 表示住宿地點。','駅に近いホテルに泊まった。')
travel('journey','N5','旅行','りょこう','trip|vacation trip|journey','旅行|旅遊','Trip, journey','旅行','旅行に行く is a common way to say to go on a trip.','旅行に行く 是「去旅行」的常用說法。','来月、家族で旅行に行きます。')
travel('map','N5','地図','ちず','map|maps','地圖','Map','地圖','Use 地図で to identify a map as your reference.','地図で 表示藉由地圖查找。','地図で駅の場所を調べた。')
travel('destination','N3','目的地','もくてきち','destination','目的地','Destination','目的地','Pair with に着く to describe arriving.','目的地に着く 表示抵達目的地。','ようやく目的地に着いた。',2)
travel('souvenir','N4','お土産','おみやげ','souvenir|souvenirs','伴手禮|紀念品','Souvenir, gift from a trip','伴手禮','Often a local specialty brought back for someone.','常指旅行時帶回來送人的當地特產。','家族にお土産を買った。',2)
travel('detour','N2','寄り道','よりみち','detour|side trip','繞路|順道去別處','A stop along the way','順路繞到別的地方','Add する to mean to make a detour.','加 する 變成動詞，表示中途繞去別的地方。','帰りに少し寄り道をした。',3)
travel('itinerary','N1','旅程','りょてい','itinerary|travel itinerary','行程表|旅遊行程','Travel itinerary','旅遊行程','Common in written plans and travel documents.','多用於書面計畫和旅遊文件。','天候に合わせて旅程を変更した。',4)
travel('arrival','N3','到着した','とうちゃくした','arrived|reached the destination','抵達了|到達了','Arrived','抵達了','The plain past of 到着する. Use に with the destination.','到着する 的過去式，地點後用 に。','予定より早く駅に到着した。',2,'word','到着する','とうちゃくする')
travel('wrong-way','N4','方向が逆だった','ほうこうがぎゃくだった','I was going the wrong way|it was the wrong direction|I was going in the wrong direction','方向反了|方向錯了','It was the opposite direction','方向反了','逆 means reversed. だった puts it in the past.','逆 表示相反，だった 是過去式。','地図を見たら、方向が逆だった。',2,'clause')
travel('boarded','N5','電車に乗った','でんしゃにのった','got on the train|boarded the train','上了電車|搭了火車','Got on the train','搭了電車','乗った is the past of 乗る. に marks what you boarded.','乗った 是 乗る 的過去式。用 に 標示搭乘的交通工具。','切符を買って、電車に乗った。',2,'expression','電車に乗る','でんしゃにのる')
travel('after-boarding','N4','乗ってから','のってから','after boarding|after getting on','上車後|上車以後','After getting on','上車後','A verb in the て form + から puts one action before the next.','動詞て形加 から，表示做完一件事之後再做另一件事。','バスに乗ってから財布を探した。',3,'expression')
travel('ran','N5','走った','はしった','ran|ran all the way','一路跑|跑了','Ran','跑了','The past of 走る uses a small っ.','走る 的過去式要用促音 っ。','遅れそうで、駅まで走った。',2,'word','走る','はしる')

const daily = section('Daily life')
daily('morning','N5','朝','あさ','morning|mornings','早晨|早上|清晨','Morning','早上、早晨','Use 朝に for something happening in the morning. 毎朝 means every morning.','朝に 表示在早上，毎朝 則是每天早上。','朝の空気は冷たくて気持ちがいい。',10)
daily('quiet','N5','静かな','しずかな','quiet|peaceful','安靜的|寧靜的|靜謐的','Quiet, peaceful','安靜的、寧靜的','静か is a な-adjective. Add な directly before a noun.','静か 是な形容詞，修飾名詞時要加 な。','静かな通りを歩いた。',10,'word','静か','しずか')
daily('walk','N5','散歩した','さんぽした','took a walk|went for a walk|took a stroll|went for a stroll','散了步|散了個步|去散步了','Went for a walk','散了步','Past of 散歩する. Mark the path you followed with を.','散歩する 的過去式。用 を 標示散步經過的路線。','昼ご飯の後、海辺を散歩した。',10,'expression','散歩する','さんぽする')
daily('walk','N5','散歩する','さんぽする','take a walk|go for a walk|go for a stroll','散步|去散步','To go for a walk','散步','散歩 combines with する to form a verb.','名詞 散歩 加上 する 就成了動詞。','毎日、犬と公園を散歩する。',3,'expression')
daily('saturday','N5','土曜日','どようび','Saturday|Saturdays','星期六|禮拜六|週六','Saturday','星期六','In a schedule, this is often abbreviated to 土.','在行事曆或時刻表上常縮寫為 土。','土曜日に海へ行きます。')
daily('sunday','N5','日曜日','にちようび','Sunday|Sundays','星期日|禮拜天|星期天|週日','Sunday','星期日','Use に after the day of the week to indicate when.','星期後面加 に 可以標示時間。','日曜日に友達と会った。')
daily('monday','N5','月曜日','げつようび','Monday|Mondays','星期一|禮拜一|週一','Monday','星期一','Often shortened to 月曜 in conversation.','口語裡常簡稱 月曜。','月曜日は朝から会議だ。')
daily('tuesday','N5','火曜日','かようび','Tuesday|Tuesdays','星期二|禮拜二|週二','Tuesday','星期二','毎週火曜日 means every Tuesday.','毎週火曜日 表示每個星期二。','火曜日は店が休みです。')
daily('wednesday','N5','水曜日','すいようび','Wednesday|Wednesdays','星期三|禮拜三|週三','Wednesday','星期三','水曜 is the shorter form of 水曜日.','水曜 是 水曜日 的簡稱。','水曜日に映画を見よう。')
daily('thursday','N5','木曜日','もくようび','Thursday|Thursdays','星期四|禮拜四|週四','Thursday','星期四','Here 木 is pronounced もく.','這裡的 木 讀作 もく。','次の木曜日は祝日だ。')
daily('friday','N5','金曜日','きんようび','Friday|Fridays','星期五|禮拜五|週五','Friday','星期五','金曜日の夜 means Friday night.','金曜日の夜 表示星期五晚上。','金曜日の夜はよく外で食べる。')
daily('weekend','N5','週末','しゅうまつ','weekend|weekends','週末','Weekend','週末','今週末 means this coming weekend.','今週末 表示這個週末。','週末は家でゆっくりしたい。')
daily('today','N5','今日','きょう','today','今天','Today','今天','Usually used without the time particle に.','作時間副詞時通常不用加 に。','今日は何をしますか。')
daily('tomorrow','N5','明日','あした','tomorrow','明天','Tomorrow','明天','あした is common in conversation. あす sounds more formal.','日常對話常讀 あした，較正式時也讀 あす。','明日は早く起きよう。')
daily('yesterday','N5','昨日','きのう','yesterday','昨天','Yesterday','昨天','きのう is the everyday reading.','日常對話一般讀作 きのう。','昨日は一日中雨だった。')
daily('tonight','N5','今夜','こんや','tonight','今晚|今天晚上','Tonight','今晚','今晩 is another common way to say tonight.','也常用 今晩 表示今天晚上。','今夜は星がよく見える。')
daily('afternoon','N5','午後','ごご','afternoon','下午','Afternoon','下午','Place 午後 before a time to indicate p.m.','午後 放在具體時間之前，表示下午。','午後三時に出発した。')
daily('evening','N4','夕方','ゆうがた','evening','傍晚|黃昏','Early evening','傍晚','Usually refers to the time around dusk.','通常指接近日落的時段。','夕方になると涼しくなる。')
daily('night','N5','夜','よる','night|nights','夜晚|晚上','Night','晚上','夜遅く means late at night.','夜遅く 表示深夜。','夜はあまり出かけない。')
daily('early','N5','早く','はやく','early','很早|早早|一大早','Early','很早','The adverb form of 早い replaces い with く.','早い 的副詞形，把 い 換成 く。','明日は早く寝ます。',1,'word','早い','はやい')
daily('wake','N5','起きた','おきた','woke up|got out of bed','起床了|醒來了','Woke up','起床了、醒來了','Plain past of 起きる, used for getting up or waking up.','起きる 的普通體過去式，可指起床或醒來。','今朝は六時に起きた。',2,'expression','起きる','おきる')
daily('wake','N5','起きる','おきる','wake up|get out of bed','起床|醒來','To wake up','起床、醒來','The polite form is 起きます.','禮貌說法是 起きます。','毎朝、何時に起きますか。',2,'expression')
daily('as-soon','N2','外に出た途端に','そとにでたとたんに','as soon as I stepped out|as soon as I went outside','我一出門就|一走到外面就','The moment I went outside','一到外面就','Add 途端に after the past form of a verb, often before an unexpected event.','動詞た形接 途端に，後面常接出乎意料的事情。','外に出た途端に、雨が降り出した。',3,'expression')
daily('stepped-out','N4','外に出た','そとにでた','stepped out|went outside','走到外面|走出門了','Stepped outside','走到外面','出た is the plain past of 出る. に shows the destination.','出た 是 出る 的過去式，に 表示目的地。','朝早く外に出た。',2,'expression','外に出る','そとにでる')
daily('walked','N5','歩いた','あるいた','walked','走路去了|走了一段路|步行了','Walked','走了、步行了','The past of 歩く ends in いた. Use を with the route.','歩く 的過去式字尾變成 いた，經過的路線用 を。','駅から家まで歩いた。',2,'word','歩く','あるく')
daily('street','N4','通り','とおり','street|streets|avenue','街道|大街','Street','街道','通りを歩く means to walk along a street.','通りを歩く 表示沿著街道走。','この通りには店が多い。',2)
daily('shop','N5','店','みせ','shops|shop|stores','商店|店家|店鋪|小店','Shop, store','商店','Often said as お店 in everyday speech.','日常口語也常說 お店。','角に小さな店がある。',2)
daily('small','N5','小さい','ちいさい','small|little','小小的|小的','Small, little','小的','This い-adjective can modify a noun directly.','這是い形容詞，可以直接修飾名詞。','小さい店でパンを買った。')
daily('big','N5','大きい','おおきい','big|large','大大的|大型的','Big, large','大的','The first sound is a long お.','開頭是長音 おお。','大きい窓から海が見える。')
daily('old','N5','古い','ふるい','old','古老的|老舊的','Old, long-standing','老舊的、古老的','Use 古い for things and places. For people, use 年を取った.','古い 適用於物品或場所，形容人年長可用 年を取った。','古い家を改装した。')
daily('new','N5','新しい','あたらしい','new','新的|全新的','New','新的','The adverb form is 新しく.','副詞形是 新しく。','駅の近くに新しい店ができた。')
daily('wooden','N2','木造の','もくぞうの','wooden','木造的|木造','Built of wood','木造的','木造の describes buildings and other wooden structures.','木造の 常用來形容木造建築。','川の近くに木造の家が並ぶ。',2,'word','木造','もくぞう')
daily('house','N5','家','いえ','houses|house|home','房子|住家','House, home','房子、家','いえ emphasizes the house itself. うち often refers to one’s own home.','いえ 偏向房屋本身，うち 常指自己家。','赤い屋根の家が見えた。')
daily('city','N4','街','まち','city|town','城鎮|城市','Town, city','城市、街區','街 often refers to an urban area and its streets.','街 常指有商店和街道的市區。','夜の街を歩くのが好きだ。')
daily('owner','N3','店主','てんしゅ','shop owner|owner|shopkeeper','店主|老闆娘','Shop owner','店主','Use for the person who owns or runs a shop.','指擁有或經營店鋪的人。','店主が笑顔で迎えてくれた。',2)
daily('stopped-by','N3','立ち寄った','たちよった','stopped by|stopped at|dropped by','順道去了|順路去了一趟','Stopped by briefly','順道去了一趟','Past of 立ち寄る. Use に for a brief stop along a route.','立ち寄る 的過去式。用 に 標示順道停留的地點。','帰りに本屋に立ち寄った。',3,'expression','立ち寄る','たちよる')
daily('place','N5','場所','ばしょ','place|spot|location','地方|地點','Place, spot','地點、場所','場所 can refer to a destination or a particular spot.','場所 可以指目的地或特定地點。','ここは静かでいい場所だ。')
daily('window','N5','窓','まど','window|windows','窗戶|車窗','Window','窗戶','窓から means through or from the window.','窓から 表示從窗戶望出去。','窓から山が見えた。')
daily('door','N5','ドア','どあ','door|doors','房門|車門','Door','門','Use ドアを開ける to describe opening a door.','ドアを開ける 表示開門。','ドアを閉めてください。')
daily('open-door','N5','ドアを開ける','どあをあける','open the door|open a door','開門|打開門','To open a door','開門','開ける takes the thing you open as its object.','開ける 是他動詞，用 を 標示被打開的東西。','静かにドアを開ける。',4,'expression')
daily('open-door','N5','ドアを開けた','どあをあけた','opened the door|opened a door','開了門|打開了門','Opened the door','開了門','開けた is the past form of 開ける.','開けた 是 開ける 的過去式。','私がドアを開けた。',4,'expression','ドアを開ける','どあをあける')
daily('air-conditioning','N4','エアコンをつける','えあこんをつける','turn on the air conditioner|turn on the AC|switch on the air conditioning','開冷氣|開空調','To turn on the air conditioner','開冷氣','Use つける to switch on an appliance.','打開電器的電源時用 つける。','暑いから、エアコンをつけよう。',4,'expression')
daily('family','N5','家族','かぞく','family|families','家人|家庭','Family','家人、家庭','Use ご家族 when politely referring to someone else’s family.','禮貌地提到別人的家人時可以說 ご家族。','家族と一緒に住んでいる。')
daily('friend','N5','友達','ともだち','friend|friends','朋友','Friend','朋友','Can refer to one friend or several.','可以指一位朋友，也可以指多位。','駅で友達と会った。')
daily('cat','N5','猫','ねこ','cat|cats|kitty','貓咪|貓','Cat','貓','Use 匹 to count small animals such as cats.','貓等小動物用 匹 來計數。','庭に猫が二匹いる。')
daily('dog','N5','犬','いぬ','dog|dogs','小狗|狗狗|狗','Dog','狗','犬を飼う means to keep a dog.','犬を飼う 表示養狗。','犬と一緒に川まで歩いた。')
daily('book','N5','本','ほん','book|books','書本|書籍|書','Book','書','Use 冊 to count books.','書本用 冊 來計數。','本を一冊買いました。')
daily('bookshop','N5','本屋','ほんや','bookstore|bookshop','書店','Bookshop','書店','屋 can indicate a shop that sells a particular thing.','屋 可以表示販賣某種物品的店。','駅前の本屋に寄った。',2)
daily('school','N5','学校','がっこう','school|schools','學校','School','學校','Notice both the small っ and the long final vowel.','注意中間的促音 っ 和字尾的長音。','学校まで歩いて行きます。')
daily('park','N5','公園','こうえん','park|parks','公園','Park','公園','Use 公園で for an activity taking place in a park.','在公園進行活動時，地點後面用 で。','公園でお弁当を食べた。')

const nature = section('Nature')
nature('sea','N5','海','うみ','sea|ocean','大海|海洋','Sea, ocean','大海、海洋','Use 海に行く for going to the seaside and 海で泳ぐ for swimming in the sea.','海に行く 表示去海邊，海で泳ぐ 表示在海裡游泳。','駅を出ると、海が見えた。',10)
nature('beautiful','N4','美しい','うつくしい','beautiful','美麗的|美麗|優美的|漂亮的','Beautiful','美麗的','An い-adjective often used for scenery, sounds and works of art.','這個い形容詞常用來形容風景、聲音或藝術品。','海に沈む夕日は美しい。',10)
nature('sunset','N3','夕日','ゆうひ','sunset|setting sun','夕陽|落日','Sunset, setting sun','夕陽、落日','夕日 refers to the setting sun itself. 日没 is the time it sets.','夕日 指夕陽本身，日没 指日落的時間。','海辺で夕日を眺めた。',10)
nature('coast','N3','海岸','かいがん','coast|coastline|shore|seashore','海岸線|海岸','Coast, shore','海岸','海岸沿い means along the coast.','海岸沿い 表示沿著海岸。','海岸に小さな船が見えた。',3)
nature('along-coast','N2','海岸沿いに','かいがんぞいに','along the coast|along the shore','沿著海岸線|沿著海岸','Along the coast','沿著海岸','Add 沿いに to a place to indicate the path you take.','地點加 沿いに，表示沿著某處前進。','海岸沿いに自転車で走った。',3,'expression')
nature('beach','N4','浜辺','はまべ','beach|beaches|seaside','沙灘|海灘|海邊','Beach, seashore','海灘、海邊','浜辺で indicates an activity on the beach.','浜辺で 表示在海灘上進行活動。','子どもたちが浜辺で遊んでいた。',3)
nature('sand','N4','砂','すな','sand','沙子|砂子','Sand','沙子','砂浜 refers to a sandy beach.','砂浜 表示沙灘。','靴の中に砂が入った。')
nature('wave','N3','波','なみ','waves|ocean wave','海浪|波浪','Wave','海浪','波の音 refers to the sound of the waves.','波の音 指海浪聲。','波の音を聞きながら本を読んだ。',2)
nature('breeze','N2','そよ風','そよかぜ','breeze|gentle breeze','微風','Gentle breeze','微風','Pair with 吹く for a breeze blowing.','搭配 吹く，表示微風吹拂。','窓からそよ風が入ってきた。',3)
nature('sea-breeze','N2','潮風','しおかぜ','sea breeze|ocean breeze','海風','Sea breeze','海風','潮 refers to the sea and its tides.','潮 指海水或潮汐。','潮風が頬に当たった。',3)
nature('air','N4','空気','くうき','air','空氣','Air','空氣','Also used figuratively for the atmosphere in a room.','也可以比喻某個場所的氣氛。','山の空気はきれいだ。',1)
nature('cool','N5','涼しい','すずしい','cool','涼爽|涼快|清涼的','Pleasantly cool','涼爽的','For air or weather that feels comfortably cool.','用於形容天氣或空氣涼爽舒適。','今朝は風が涼しい。',2)
nature('cold','N5','寒い','さむい','cold weather|chilly','天氣很冷|寒冷','Cold, chilly','天氣寒冷','Use for weather or how you feel. 冷たい describes cold objects.','形容天氣冷或人覺得冷。形容物體冰涼則用 冷たい。','冬の朝はとても寒い。')
nature('warm','N5','暖かい','あたたかい','warm weather|warm air','溫暖的天氣|天氣暖和','Warm weather','天氣暖和','暖かい describes the temperature of the air.','暖かい 用來形容氣溫。','今年の春は暖かい。')
nature('sky','N5','空','そら','sky|skies','天空','Sky','天空','青い空 and 青空 both mean a blue sky.','青い空 和 青空 都指藍天。','空には雲が一つもない。')
nature('clear','N3','澄んだ','すんだ','clear|crystal clear','清澈的|澄澈的|晴朗的','Clear, pure','清澈的、澄澈的','From 澄む, describing clear air, water, light or sound.','來自 澄む，可形容空氣、水、光或聲音清澈。','澄んだ空気を胸いっぱいに吸った。',2,'word','澄む','すむ')
nature('deep-blue','N3','深い青','ふかいあお','deep blue','深藍色|深邃的藍色','Deep blue','深藍色','深い gives the color a sense of richness.','深い 表示色彩濃郁。','海は深い青に染まっていた。',2,'expression')
nature('blue','N5','青い','あおい','blue','藍色的|蔚藍的','Blue','藍色的','Use the adjective 青い before nouns and 青 for the color itself.','修飾名詞用 青い，指顏色本身用 青。','遠くまで青い海が広がる。')
nature('sun','N4','太陽','たいよう','sun','太陽','Sun','太陽','Use 太陽が昇る for the sun rising.','太陽が昇る 表示太陽升起。','太陽が海に沈んだ。')
nature('sunrise','N3','日の出','ひので','sunrise','日出','Sunrise','日出','日の出前 means before sunrise.','日の出前 表示日出以前。','早起きして日の出を見た。',2)
nature('sunlight','N2','日差し','ひざし','sunlight|sunshine','陽光|日光','Sunlight','陽光','Use 強い or 柔らかい to describe the intensity of sunlight.','可用 強い 或 柔らかい 表示陽光強烈或柔和。','春の柔らかい日差しが心地よい。',3)
nature('moon','N5','月','つき','moon','月亮|明月','Moon','月亮','月が出る means the moon comes out.','月が出る 表示月亮出來了。','今夜は月が明るい。')
nature('cloud','N4','雲','くも','clouds|rain cloud','雲朵|雲','Cloud','雲','Count clouds with 一つ、二つ and so on.','雲朵可以用 一つ、二つ 來計數。','白い雲が流れていく。')
nature('wind','N5','風','かぜ','wind','風','Wind','風','風が吹く means the wind blows.','風が吹く 表示刮風。','今日は風が強い。')
nature('rain','N5','雨','あめ','rain','雨水|雨','Rain','雨','Use 雨が降る for rain falling.','雨が降る 表示下雨。','午後から雨が降りそうだ。')
nature('raining','N5','雨が降っている','あめがふっている','it is raining|it’s raining|it\'s raining','正在下雨|在下雨','It’s raining','正在下雨','The ている form shows an ongoing action.','ている 形表示動作正在進行。','外はまだ雨が降っている。',3,'clause','雨が降る','あめがふる')
nature('weather','N5','天気','てんき','weather','天氣','Weather','天氣','いい天気 means fine weather.','いい天気 表示好天氣。','明日の天気はどうですか。')
nature('snow','N5','雪','ゆき','snow','雪','Snow','雪','雪が積もる means snow accumulates.','雪が積もる 表示雪堆積起來。','山の上にはまだ雪がある。')
nature('river','N5','川','かわ','river|rivers','河流|河川|河','River','河川','川沿い means alongside a river.','川沿い 表示沿著河岸。','町の中を川が流れている。')
nature('mountain','N5','山','やま','mountain|mountains','高山|山脈|山','Mountain','山','Use 山に登る to say to climb a mountain.','山に登る 表示爬山。','遠くに山が見えます。')
nature('tree','N5','木','き','tree|trees','樹木|樹','Tree','樹','Use 本 for counting tall trees.','一棵樹可用 一本の木 表示。','大きな木の下で休んだ。')
nature('flower','N5','花','はな','flowers|flower','花朵|鮮花|花','Flower','花','花が咲く means flowers bloom.','花が咲く 表示花開了。','道ばたに花が咲いていた。')
nature('sakura','N5','桜','さくら','cherry blossoms|cherry blossom|cherry trees|sakura','櫻花|櫻樹','Cherry blossoms','櫻花','桜 may refer to the blossoms or the tree.','桜 可指櫻花或櫻花樹。','川沿いの桜が満開だ。',3)
nature('spring','N5','春','はる','springtime','春天|春季','Spring','春天','春になる means spring arrives.','春になる 表示春天來了。','春になると桜が咲く。')
nature('summer','N5','夏','なつ','summer|summertime','夏天|夏季','Summer','夏天','夏休み means summer vacation.','夏休み 表示暑假。','夏はよく海に行く。')
nature('autumn','N5','秋','あき','autumn','秋天|秋季','Autumn','秋天','秋の followed by a noun describes something seasonal.','秋の 後加名詞，可以表示秋天的事物。','秋の空は高く見える。')
nature('winter','N5','冬','ふゆ','winter','冬天|冬季','Winter','冬天','真冬 means the middle of winter.','真冬 表示隆冬。','冬は日が短い。')
nature('scenery','N4','景色','けしき','scenery|landscape','風景|景色','Scenery, view','風景、景色','景色がいい means there is a nice view.','景色がいい 表示景色很好。','窓からの景色が忘れられない。',3)
nature('panorama','N1','絶景','ぜっけい','breathtaking view|spectacular view|stunning view','絕美景色|壯麗景色|絕景','Breathtaking view','絕美的風景','絶 here expresses an exceptional degree of beauty.','這裡的 絶 表示極為出色。','坂を登ると、目の前に絶景が広がった。',4)
nature('glow','N1','茜色','あかねいろ','deep red of the sunset|rosy glow of sunset','晚霞的紅色|茜紅色','Deep red of sunset','晚霞般的深紅色','茜 is a plant traditionally used for red dye.','茜 是過去用來染紅色的植物。','夕方の空が茜色に染まった。',4)
nature('horizon','N2','水平線','すいへいせん','ocean horizon|horizon over the sea','海平線','Horizon over the sea','海平線','For a horizon over land, use 地平線.','陸地上的地平線則用 地平線。','水平線に小さな船が浮かんでいる。',3)
nature('gulls','N2','カモメ','かもめ','seagull|seagulls','海鷗','Seagull','海鷗','Like many bird names, it is often written in katakana.','鳥類名稱常用片假名書寫。','カモメが海の上を飛んでいた。',2)

const food = section('Food')
food('coffee','N5','コーヒー','こーひー','coffee','咖啡','Coffee','咖啡','Lengthen both vowels marked with ー. Count cups with 杯.','兩個 ー 都要拉長發音。杯數用 杯 來計算。','朝は必ずコーヒーを一杯飲む。',10)
food('cafe','N4','カフェ','かふぇ','café|cafe|cafés|cafes|coffee shop','咖啡廳|咖啡店|咖啡館','Café, coffee shop','咖啡廳','喫茶店 often suggests a traditional Japanese coffee shop.','喫茶店 常讓人想到傳統的日式咖啡店。','小さなカフェで本を読んだ。',2)
food('cup','N5','一杯','いっぱい','a cup of|one cup of|a glass of','一杯','One cup or glass','一杯','一杯 is read いっぱい. The counter 杯 changes sound with the number.','一杯 讀作 いっぱい。量詞 杯 會隨數字改變讀音。','お茶を一杯ください。',2,'expression')
food('breakfast','N5','朝ご飯','あさごはん','breakfast','早餐|早飯','Breakfast','早餐','An everyday alternative to the more formal 朝食.','比 朝食 更口語的說法。','朝ご飯にパンを食べた。',2)
food('lunch','N5','昼ご飯','ひるごはん','lunch','午餐|午飯','Lunch','午餐','昼ご飯を食べる means to have lunch.','昼ご飯を食べる 表示吃午餐。','友達と昼ご飯を食べた。',2)
food('dinner','N5','晩ご飯','ばんごはん','dinner|supper','晚餐|晚飯','Dinner','晚餐','夕ご飯 is another everyday name for dinner.','日常也可以用 夕ご飯 表示晚餐。','晩ご飯は何にしようか。',2)
food('restaurant','N5','レストラン','れすとらん','restaurant|restaurants','餐廳','Restaurant','餐廳','食堂 is also used for a cafeteria or casual diner.','食堂 則常指自助餐廳或平價飯館。','海が見えるレストランで食事をした。')
food('ramen','N5','ラーメン','らーめん','ramen|ramen noodles','拉麵','Ramen','拉麵','Add 屋 to refer to a ramen shop.','加上 屋 就是賣拉麵的店。','駅前でラーメンを食べた。',3)
food('egg','N5','卵','たまご','egg|eggs','雞蛋|蛋','Egg','蛋','Use 個 to count eggs and other small objects.','蛋等小物品可用 個 來計數。','ラーメンに卵を入れた。')
food('rice','N5','ご飯','ごはん','rice|cooked rice|steamed rice','白飯|米飯','Cooked rice','白飯','ご飯 can refer to cooked rice or an entire meal.','ご飯 可以指煮好的白飯，也可以泛指一餐。','ご飯をもう少しください。',2)
food('tea','N5','お茶','おちゃ','tea','茶','Tea','茶','お茶 often refers to green tea in Japan.','在日本，お茶 常指綠茶。','少し休んでお茶を飲もう。')
food('green-tea','N4','緑茶','りょくちゃ','green tea','綠茶','Green tea','綠茶','緑 means green. Here it is read りょく.','緑 表示綠色，這裡讀作 りょく。','食後に緑茶を飲みます。',2)
food('black-tea','N5','紅茶','こうちゃ','black tea','紅茶','Black tea','紅茶','The kanji 紅 refers to the brewed tea’s reddish color.','紅 指茶湯呈現的紅色。','紅茶にミルクを入れた。',2)
food('soup','N5','スープ','すーぷ','soup|broth','湯頭|湯','Soup, broth','湯、湯頭','In a ramen shop, スープ usually means the broth.','在拉麵店裡，スープ 通常指湯頭。','最後にスープを飲んだ。',2)
food('delicious','N5','おいしい','おいしい','delicious|tasty','好吃|好喝|美味','Delicious','好吃、好喝','Works for both food and drinks. The past form is おいしかった.','食物和飲料都適用。過去式是 おいしかった。','この店のスープはおいしい。',3)
food('hot','N5','熱い','あつい','hot','滾燙的|熱熱的','Hot to the touch','燙的、熱的','Use 熱い for a hot object and 暑い for hot weather.','物體燙用 熱い，天氣熱用 暑い。','スープがまだ熱い。')
food('sandwich','N5','サンドイッチ','さんどいっち','sandwich|sandwiches','三明治','Sandwich','三明治','Sometimes shortened to サンド on menus.','菜單上有時會簡寫成 サンド。','卵のサンドイッチを作った。')
food('water','N5','水','みず','water|drinking water','飲用水|白開水|水','Water','水','Cold or room-temperature water is 水. Hot water is お湯.','冷水或常溫的水叫 水，熱水叫 お湯。','水を一杯ください。')
food('noodles','N3','麺','めん','noodles','麵條|麵食','Noodles','麵條','For ramen noodles, 麺の硬さ means firmness.','點拉麵時，麺の硬さ 指麵條軟硬度。','この店の麺は少し太い。',2)
food('sushi','N5','寿司','すし','sushi','壽司','Sushi','壽司','Often said with お in everyday speech.','口語常在前面加 お，說成 お寿司。','今日はお寿司が食べたい。',2)
food('chicken','N4','鶏肉','とりにく','chicken meat|chicken breast meat','雞肉','Chicken meat','雞肉','鶏肉 combines 鶏, chicken, with 肉, meat.','鶏 表示雞，肉 表示肉類。','鶏肉を小さく切った。')
food('fish','N5','魚','さかな','fish','魚肉|魚','Fish','魚','Use 匹 to count live fish.','活魚可以用 匹 來計數。','海で魚が泳いでいた。')
food('meat','N5','肉','にく','meat','肉類','Meat','肉類','牛肉 means beef and 豚肉 means pork.','牛肉 是牛肉，豚肉 是豬肉。','肉と野菜を炒めた。')
food('vegetables','N5','野菜','やさい','vegetables|vegetable','蔬菜|青菜','Vegetables','蔬菜','A collective noun for vegetables.','是蔬菜的總稱。','毎日いろいろな野菜を食べる。')
food('fruit','N5','果物','くだもの','fruit|fruits','水果','Fruit','水果','This is an everyday term for edible fruit.','指可食用水果的日常說法。','朝はよく果物を食べます。')
food('apple','N5','りんご','りんご','apple|apples','蘋果','Apple','蘋果','The kanji 林檎 are often written in kana.','漢字寫作 林檎，日常常用假名。','赤いりんごを二つ買った。')
food('bread','N5','パン','ぱん','bread','麵包','Bread','麵包','パン屋 means bakery.','パン屋 指麵包店。','焼きたてのパンはいい匂いがする。')
food('milk','N5','牛乳','ぎゅうにゅう','milk|cow’s milk','牛奶|鮮奶','Cow’s milk','牛奶','Milk in coffee is often called ミルク.','加在咖啡裡的奶也常叫 ミルク。','毎朝、牛乳を飲む。')
food('cake','N5','ケーキ','けーき','cake|cakes','蛋糕','Cake','蛋糕','Use 一切れ for a slice of cake.','一片蛋糕可用 一切れ 表示。','ケーキを一切れ食べた。')
food('takeout','N3','持ち帰り','もちかえり','takeout|takeaway','外帶','Takeout','外帶','At the counter, say 持ち帰りでお願いします.','點餐時可以說 持ち帰りでお願いします。','これは持ち帰りにできますか。',2)
food('flavor','N2','風味','ふうみ','flavor|flavour|aroma','風味|香氣','Flavor, aroma','風味、香氣','Describes taste and scent together.','兼指味道與香氣。','ゆずの風味が口に広がった。',3)
food('aftertaste','N1','後味','あとあじ','aftertaste','餘味','Aftertaste','餘味','Can also describe a lingering impression after an experience.','也可比喻事情過後留下的感受。','このお茶は後味がすっきりしている。',4)
food('ordered','N4','注文した','ちゅうもんした','ordered','點了一份|點了餐|點了|下單了','Ordered food or goods','點了餐、下了單','Past of 注文する. Use を with the item you ordered.','注文する 的過去式，點的東西後面用 を。','卵とご飯を注文した。',2,'word','注文する','ちゅうもんする')
food('drank','N5','飲んだ','のんだ','drank','喝了','Drank','喝了','The past of 飲む changes む to んだ.','飲む 的過去式把 む 改成 んだ。','朝はコーヒーを飲んだ。',2,'word','飲む','のむ')
food('ate','N5','食べた','たべた','ate','吃了','Ate','吃了','The past of 食べる drops る and adds た.','食べる 的過去式去掉 る，再加 た。','友達と昼ご飯を食べた。',2,'word','食べる','たべる')
food('hungry','N5','お腹がすいた','おなかがすいた','I’m hungry|I am hungry|I\'m hungry','我餓了|肚子餓了','I’m hungry','肚子餓了','The completed form すいた describes the present feeling of hunger.','雖然 すいた 是過去式，這裡表示現在肚子餓的狀態。','お腹がすいたから、何か食べよう。',3,'clause','お腹がすく','おなかがすく')

const work = section('Work')
work('office','N5','事務所','じむしょ','office|offices','辦公室','Office','辦公室','事務所 refers to the place where administrative work is done.','事務所 指處理辦公事務的地方。','午後は事務所にいます。',3)
work('company','N5','会社','かいしゃ','company|companies','公司','Company','公司','会社に勤める means to work for a company.','会社に勤める 表示在公司上班。','兄は小さな会社で働いている。')
work('work','N5','仕事','しごと','work|job|jobs','工作|職務','Work, job','工作','仕事をする means to work. The noun can also refer to a specific task.','仕事をする 表示工作，也可以指一項任務。','今日の仕事はもう終わった。')
work('after-work','N4','仕事の後で','しごとのあとで','after work','下班後|工作結束後','After work','下班後','Add の後で to a noun to place an action after it.','在名詞後面加 の後で，表示某件事之後。','仕事の後で友達に会った。',3,'expression')
work('meeting','N4','会議','かいぎ','meeting|meetings|conference','會議|例會','Meeting, conference','會議','Use 会議に出る for attending a meeting.','会議に出る 表示出席會議。','会議は午後に変更になった。',4)
work('report','N3','報告書','ほうこくしょ','report|reports|written report','報告書|報告','Written report','書面報告','The final 書 identifies this as a written document.','字尾的 書 表示書面文件。','金曜日までに報告書を出します。',3)
work('email','N5','メール','めーる','email|emails|e-mail|e-mails','電子郵件','Email','電子郵件','Use メールを送る to send and メールが届く to receive.','メールを送る 表示寄信，メールが届く 表示收到信。','朝、上司からメールが届いた。',2)
work('computer','N5','パソコン','ぱそこん','computer|laptop|personal computer','電腦|筆電|筆記型電腦','Personal computer','個人電腦','Short for パーソナルコンピューター.','是 パーソナルコンピューター 的簡稱。','パソコンで資料を作った。',2)
work('boss','N3','上司','じょうし','boss|supervisor|supervisors','主管|上司','Boss, supervisor','主管、上司','Use this to refer to a superior at work.','指職場裡職位在自己之上的人。','上司に相談してみます。',3)
work('colleague','N3','同僚','どうりょう','colleague|colleagues|coworker|coworkers|co-worker|co-workers','同事','Colleague','同事','A person who works with you, typically at a similar level.','指一起工作的人，通常職位相近。','同僚と昼ご飯を食べた。',3)
work('project','N3','プロジェクト','ぷろじぇくと','project|projects','專案|計畫案','Project','專案','Pair with 進める to talk about moving a project forward.','和 進める 搭配表示推動專案。','来週から新しいプロジェクトが始まる。',2)
work('team','N4','チーム','ちーむ','team|teams','團隊|隊伍','Team','團隊','チームで emphasizes acting together as a group.','チームで 強調以團隊方式行動。','チームで計画を立てた。',2)
work('schedule','N3','予定','よてい','schedule|schedules','時程|日程|預定行程','Schedule, plans','時程、預定安排','予定がある means to have plans.','予定がある 表示已經有安排。','明日の予定を教えてください。',2)
work('plan','N4','計画','けいかく','plan|plans','計畫|計劃','Plan','計畫','Use 計画を立てる for making a plan.','計画を立てる 表示擬定計畫。','旅行の計画を立てよう。',2)
work('decision','N4','決める','きめる','make a decision|make a choice','做決定|做出決定|下決定','To make a decision','做決定','Mark what you decide with を. 決まる means it is decided.','用 を 標示決定的事項。決まる 代表事情已定。','今日中に日程を決める。',3,'expression')
work('decision','N4','決めた','きめた','decided|made a decision','決定了|決定','Decided','決定了','Past of 決める. Use ことに決めた for deciding to do something.','決める 的過去式。決定做某件事時用 ことに決めた。','歩いて帰ることに決めた。',2,'word','決める','きめる')
work('deadline','N3','締め切り','しめきり','deadline|deadlines','截止日期|截止時間|期限','Deadline','截止期限','締め切りに間に合う means to meet the deadline.','締め切りに間に合う 表示在期限內完成。','申し込みの締め切りは金曜日です。',3)
work('meet-deadline','N2','期限を守る','きげんをまもる','meet a deadline|meet the deadline','在期限內完成|遵守期限','To meet a deadline','在期限內完成','守る here means to keep a commitment.','守る 在此表示遵守約定。','どんなに忙しくても期限を守る。',4,'expression')
work('requirements','N1','要件','ようけん','requirements|project requirements','需求條件|必要條件|要件','Requirements','必要條件、需求條件','In project planning this refers to what must be satisfied.','在專案中指必須滿足的條件。','開発前に要件を整理した。',4)
work('discussed','N3','話し合った','はなしあった','discussed|talked over','討論了|商量了','Discussed together','一起討論了','The compound 話し合う indicates an exchange of opinions.','複合動詞 話し合う 表示雙方交換意見。','会議で今後の計画を話し合った。',2,'word','話し合う','はなしあう')
work('share','N2','情報を共有する','じょうほうをきょうゆうする','share information','分享資訊|共享資訊','To share information','共享資訊','Use と for the person or group with whom you share.','用 と 標示共享的對象。','チーム全員と情報を共有する。',2,'expression')
work('idea','N3','アイデア','あいであ','idea|ideas','點子|想法','Idea','想法、點子','アイデアが浮かぶ means an idea comes to mind.','アイデアが浮かぶ 指腦中浮現一個點子。','いいアイデアが浮かんだ。',2)
work('business-trip','N3','出張','しゅっちょう','business trip|business trips','出差|商務旅行','Business trip','出差','Use 出張で before a destination to explain the reason for travel.','用 出張で 說明旅行是為了出差。','来週は出張で大阪へ行きます。',3)
work('overtime','N3','残業','ざんぎょう','overtime|working overtime','加班','Overtime','加班','Add する to make the verb to work overtime.','加上 する 便成為「加班」這個動詞。','今日は残業せずに帰ろう。',3)
work('application','N2','申請','しんせい','formal application|request for approval','申請','Formal application','申請','Used when officially requesting permission or benefits.','用於正式請求許可或補助等。','休暇の申請を出した。',3)
work('progress','N2','進捗','しんちょく','project progress|progress of the project','專案進度|工作進度','Progress on a task','工作進度','進捗状況 is a common term in project updates.','進捗状況 是報告專案進度時常用的詞。','毎週、作業の進捗を確認する。',3)
work('adjust','N2','日程を調整する','にっていをちょうせいする','adjust the schedule|coordinate schedules','協調時間|調整時程','To adjust or coordinate','調整、協調','日程を調整する means to find a suitable date.','日程を調整する 表示協調合適的日期。','全員が参加できるように日程を調整する。',3,'expression')
work('consensus','N1','合意','ごうい','consensus|mutual agreement','共識|協議一致','Consensus','共識、合意','合意に達する is a common formal expression.','合意に達する 是「達成共識」的正式說法。','長い議論の末、ようやく合意に達した。',4)
work('priority','N1','優先順位','ゆうせんじゅんい','order of priority|priorities','優先順序|優先次序','Order of priority','優先順序','Use 優先順位をつける for ranking tasks.','優先順位をつける 表示排出事情的輕重緩急。','まず仕事に優先順位をつけよう。',4)
work('feasibility','N1','実現可能性','じつげんかのうせい','feasibility','可行性','Feasibility','可行性','A formal term for how achievable an idea is.','評估想法能否實現的正式用語。','提案の実現可能性を検討した。',4)
work('repair','N4','直す','なおす','repair|fix a broken item','修理|修好','To repair something broken','修理','For a broken object, 直す means to make it work again.','用在故障的物品上，直す 指把東西修好。','自転車を自分で直す。',2)
work('correct','N4','直す','なおす','correct a mistake|correct an error|fix a mistake','修正錯誤|改正錯誤','To correct a mistake','修正錯誤','For a mistake in writing, 直す means to correct it.','用在文句錯誤上，直す 指訂正。','作文の間違いを直す。',2)

const talk = section('Conversation')
talk('hello','N5','こんにちは','こんにちは','hello|hi there|hello there','你好|哈囉|您好','Hello','你好','A daytime greeting. The last は is pronounced わ.','白天使用的問候語，最後的 は 讀作 わ。','こんにちは、今日はいい天気ですね。',3,'expression')
talk('good-morning','N5','おはよう','おはよう','good morning','早安|早上好','Good morning','早安','For people close to you. Add ございます for a polite greeting.','適用於熟人之間，加上 ございます 更有禮貌。','おはよう、よく眠れた？',3,'expression')
talk('good-morning-polite','N5','おはようございます','おはようございます','good morning','早安|早上好','Good morning, politely','早安（禮貌）','A polite greeting, often used at the start of a workday.','常用於上班時的禮貌問候。','おはようございます。今日もよろしくお願いします。',3,'expression','おはようございます','おはようございます','polite')
talk('good-evening','N5','こんばんは','こんばんは','good evening','晚上好','Good evening','晚上好','An evening greeting. The final は is pronounced わ.','晚間問候語，最後的 は 讀作 わ。','こんばんは、寒くなりましたね。',3,'expression')
talk('good-night','N5','おやすみ','おやすみ','good night|goodnight','晚安','Good night','晚安','For a more polite farewell at bedtime, use おやすみなさい.','睡前更有禮貌的說法是 おやすみなさい。','おやすみ、また明日。',3,'expression')
talk('goodbye','N5','さようなら','さようなら','goodbye|farewell','再見','Goodbye','再見','A distinct parting. Friends often use またね for a short absence.','有正式道別的感覺，朋友短暫分開時常說 またね。','先生、さようなら。',2,'expression')
talk('see-you','N5','またね','またね','see you later|see you soon|see you','回頭見|下次見|再見啦','See you','下次見','A friendly way to say goodbye to someone you expect to meet again.','預期還會再見面時使用的親切道別語。','じゃあ、またね。',3,'expression')
talk('thanks','N5','ありがとう','ありがとう','thanks|thank you|many thanks','謝謝|謝謝你|感謝你','Thank you','謝謝','Use with people you know. Add ございます to be more polite.','適用於熟人之間，加上 ございます 更有禮貌。','手伝ってくれてありがとう。',3,'expression')
talk('thanks-polite','N5','ありがとうございます','ありがとうございます','thanks|thank you|many thanks','謝謝|謝謝你|感謝你','Thank you, politely','謝謝（禮貌）','Suitable for someone you have just met or a workplace interaction.','適合對初次見面的人或職場上的對象表示感謝。','教えてくださってありがとうございます。',3,'expression','ありがとうございます','ありがとうございます','polite')
talk('thanks-formal','N3','感謝いたします','かんしゃいたします','thanks|thank you|many thanks','謝謝|謝謝你|感謝你','I sincerely appreciate it','謹致謝意','The humble verb いたします adds formality to 感謝する.','用謙讓語 いたします 讓感謝的語氣更正式。','皆様のご協力に感謝いたします。',3,'expression','感謝する','かんしゃする','formal')
talk('thank-you-very-much','N5','どうもありがとうございます','どうもありがとうございます','thank you very much|thank you so much','非常感謝|真的很謝謝你','Thank you very much','非常感謝','どうも strengthens the expression of thanks.','どうも 加強了感謝的語氣。','今日はどうもありがとうございます。',3,'expression')
talk('apology','N5','ごめんなさい','ごめんなさい','I’m sorry|I am sorry|my apologies','對不起|我很抱歉','I’m sorry','對不起','A direct apology. With close friends, ごめん is also common.','直接道歉的說法。對熟人也常說 ごめん。','遅くなってごめんなさい。',3,'expression')
talk('apology-formal','N3','申し訳ございません','もうしわけございません','I’m sorry|I am sorry|my apologies','對不起|我很抱歉','I sincerely apologize','非常抱歉','A formal apology often used in customer service.','客服或商務場合常用的正式道歉語。','お待たせして申し訳ございません。',3,'expression','申し訳ない','もうしわけない','formal')
talk('excuse-me','N5','すみません','すみません','excuse me','不好意思|借過一下','Excuse me','不好意思','Useful before asking a stranger a question. It can also be an apology.','常用來向陌生人開口詢問，也可用於道歉。','すみません、駅はどこですか。',3,'expression')
talk('how-are-you','N5','お元気ですか','おげんきですか','how are you|how have you been','你好嗎|最近好嗎','How have you been?','最近好嗎','Used especially when reconnecting after some time.','特別適用於久未見面時的問候。','お久しぶりです。お元気ですか。',3,'expression')
talk('nice-to-meet','N5','はじめまして','はじめまして','nice to meet you|pleased to meet you','初次見面|很高興認識你','Nice to meet you','初次見面','Say it at your first introduction to someone.','第一次自我介紹時使用。','はじめまして。田中です。',3,'expression')
talk('finally','N4','やっと','やっと','finally|at last','終於|總算','Finally, at last','終於、總算','Often conveys relief after effort or a long wait.','常表示努力或久候之後終於鬆了一口氣。','やっと電車が来た。',2)
talk('by-the-way','N4','ところで','ところで','by the way','話說回來|對了','By the way','對了、話說回來','Use to introduce a new topic in conversation.','用於轉換話題。','ところで、明日は何時に会う？',2,'expression')
talk('for-a-while','N4','しばらく','しばらく','for a while|for a little while','一陣子|一會兒|一會','For a while','一會兒、一陣子','The duration depends on context. It can mean minutes or much longer.','依情境可指幾分鐘，也可以是更久的一段時間。','しばらくここで待ちましょう。',2,'expression')
talk('together','N5','一緒に','いっしょに','together','一起|一同','Together','一起','Mark the person you join with と.','同伴後面用 と，例如 友達と一緒に。','一緒に帰りませんか。',2,'expression')
talk('smiled','N3','ほほえんだ','ほほえんだ','smiled','微笑了|笑了笑','Smiled gently','微微一笑','Plain past of ほほえむ, a gentle or quiet smile.','ほほえむ 的普通體過去式，指輕輕微笑。','店主は私を見てほほえんだ。',2,'word','ほほえむ','ほほえむ')
talk('smile','N4','笑顔','えがお','a smile|smiling face|big smile','笑容|笑臉','Smile, smiling face','笑容','笑顔で means with a smile.','笑顔で 表示帶著笑容。','彼女は笑顔で手を振った。',2)
talk('laughed','N4','笑った','わらった','laughed|lol|lmao','笑死|笑死我了|大笑了|笑死了','Laughed, that was funny','笑了、笑死','Past of 笑う. Online it can be a light reaction to something funny.','笑う 的過去式，在網路上也可以用來回應有趣的內容。','その話を聞いて、思わず笑った。',3,'word','笑う','わらう','neutral')
talk('lol','N2','草','くさ','lol|lmao','笑死|笑死我了|笑死了','LOL, that’s hilarious','笑死','Internet slang from the resemblance of repeated w’s for laughter to grass.','網路用語，因為表示笑的 w 連在一起看起來像草。','そのコメントはさすがに草。',3,'word','草','くさ','casual')
talk('talked','N5','話した','はなした','talked|chatted|spoke','聊天了|聊了|聊著','Talked, chatted','聊了、說了','Past of 話す. Mark a conversation partner with と.','話す 的過去式。交談對象後面用 と。','帰り道に友達と話した。',2,'word','話す','はなす')
talk('told-me','N4','教えてくれた','おしえてくれた','told me about|told me|let me know about','告訴我|跟我說了','Told me, shared information with me','告訴我','てくれた shows that someone did something for the speaker.','てくれた 表示別人為說話者做了某件事。','友達が近道を教えてくれた。',3,'expression','教えてくれる','おしえてくれる')
talk('noticed','N4','気づいた','きづいた','noticed|realized|realised','才發現|注意到了|察覺到','Noticed, realized','注意到、發現了','Past of 気づく. Use に for what you noticed.','気づく 的過去式。用 に 標示注意到的事。','電車に乗ってから間違いに気づいた。',2,'word','気づく','きづく')
talk('maybe','N4','たぶん','たぶん','probably|maybe','大概|或許','Probably, perhaps','大概、或許','Often goes with でしょう or と思う to show uncertainty.','常與 でしょう 或 と思う 搭配，表示不確定。','明日はたぶん晴れると思う。',2)
talk('of-course','N4','もちろん','もちろん','of course|certainly','當然|那當然','Of course','當然','Can stand alone as an affirmative answer.','可以單獨作為肯定回答。','もちろん、一緒に行こう。',2,'expression')
talk('actually','N3','実は','じつは','to tell the truth|the truth is','其實|說實話','The truth is','其實','Use before revealing new or surprising information.','用於說出新消息或令人意外的事。','実は、明日から旅行なんです。',2,'expression')
talk('not-necessarily','N3','わけではない','わけではない','it doesn’t mean that|it doesn\'t mean that|it does not mean that|it’s not that|it\'s not that|it is not that','並不是說|不代表|並不表示','It doesn’t mean that','並不表示、不代表','Attach わけではない to a plain-form clause to reject an inference.','普通形後接 わけではない，表示否定對方可能做出的推論。','嫌いなわけではないけれど、今日は食べたくない。',4,'expression')
talk('no-wonder','N2','どうりで','どうりで','no wonder|that explains why','難怪|怪不得','No wonder','難怪','Use when new information explains something you noticed earlier.','新資訊讓你理解先前的情況時使用。','雪が降ったのか。どうりで寒いはずだ。',3,'expression')
talk('thanks-to','N3','おかげで','おかげで','thanks to|with the help of','多虧了|幸虧有','Thanks to','多虧了','The cause usually comes before おかげで, followed by a good result.','おかげで 前面通常是原因，後面接好的結果。','先生のおかげで合格できた。',3,'expression')
talk('as-expected','N3','やっぱり','やっぱり','as expected|just as I thought','果然|果真','Just as expected','果然','A conversational form of やはり, confirming an expectation.','是 やはり 的口語說法，表示符合預期。','やっぱり、この店のパンはおいしい。',3,'expression')
talk('possibly','N2','ひょっとすると','ひょっとすると','there is a chance that|it’s possible that|it is possible that','說不定|有可能會','There’s a chance that','說不定','Often paired with かもしれない for a tentative possibility.','常與 かもしれない 搭配，表示不確定的可能性。','ひょっとすると明日は雪かもしれない。',3,'expression')
talk('nevertheless','N1','それにもかかわらず','それにもかかわらず','nevertheless|in spite of that|despite that','儘管如此|雖然如此','Nevertheless','儘管如此','Connects a statement to a result contrary to expectations.','連接前句與違反預期的結果。','大雨だった。それにもかかわらず、多くの人が集まった。',4,'expression')
talk('understand','N5','分かった','わかった','I understand|I get it','我懂了|我明白了','I understand','我懂了','The past form of 分かる can signal understanding at this moment.','分かる 的過去式可以表示現在已經理解了。','分かった、すぐ行くよ。',3,'expression','分かる','わかる')
talk('understand','N5','分かりました','わかりました','I understand|I get it','我懂了|我明白了','I understand, politely','我明白了（禮貌）','The polite past of 分かる acknowledges an explanation or request.','分かる 的禮貌過去式，可以回應說明或請求。','はい、分かりました。',3,'expression','分かる','わかる','polite')
talk('understand-formal','N2','承知しました','しょうちしました','I understand|I get it','我懂了|我明白了','Understood, formally','明白了（正式）','A formal acknowledgment often used when accepting a request at work.','職場上接受請求時常用的正式說法。','承知しました。すぐに確認いたします。',3,'expression','承知する','しょうちする','formal')
talk('understand','N5','分からない','わからない','I don’t understand|I do not understand|I don\'t understand','我不懂|我不了解|我不明白','I don’t understand','我不明白','The plain negative of 分かる. Use 分かりません to be polite.','分かる 的普通體否定形，禮貌說法是 分かりません。','何を言っているのか分からない。',3,'clause','分かる','わかる')

const culture = section('Culture')
culture('temple','N4','お寺','おてら','temple|temples|Buddhist temple','寺廟|寺院|佛寺','Buddhist temple','寺廟、佛寺','寺 often takes the polite prefix お. A Shinto shrine is 神社.','寺 前常加 お。神道教的神社稱為 神社。','山の上に古いお寺がある。',3)
culture('shrine','N4','神社','じんじゃ','shrine|shrines|Shinto shrine','神社|神道教神社','Shinto shrine','神社','Use 神社にお参りする for visiting a shrine to pray.','神社にお参りする 指去神社參拜。','元日に家族で神社に行った。',3)
culture('stone-steps','N2','石段','いしだん','stone steps|stone staircase','石階|石頭階梯','Stone steps','石階','Use 石段を上る for going up a flight of stone steps.','石段を上る 表示走上石階。','長い石段を上ると、寺があった。',3)
culture('artist','N3','画家','がか','painter|visual artist','畫家','Painter','畫家','The final 家 indicates a profession or specialist.','字尾的 家 指從事某種職業或專業的人。','地元の画家が海を描いている。',2)
culture('art','N3','芸術','げいじゅつ','art|arts|fine arts','藝術|美術','Art','藝術','芸術家 means an artist in a broad sense.','芸術家 泛指藝術創作者。','この街は芸術で有名だ。',2)
culture('museum','N4','博物館','はくぶつかん','museum|museums','博物館','Museum','博物館','An art museum is more specifically 美術館.','以藝術品為主的博物館稱為 美術館。','日曜日に博物館を訪れた。',2)
culture('festival','N4','祭り','まつり','festival|festivals','祭典|慶典','Festival','祭典','Often said as お祭り, particularly for local celebrations.','提到地方祭典時也常說 お祭り。','夏の祭りで花火を見た。',3)
culture('fireworks','N4','花火','はなび','fireworks|firework','煙火|煙花','Fireworks','煙火','花火大会 is an organized fireworks display.','花火大会 指大型煙火活動。','川の向こうに花火が上がった。',2)
culture('hot-spring','N4','温泉','おんせん','hot spring|hot springs|onsen','溫泉','Hot spring','溫泉','温泉に入る means bathing in a hot spring.','温泉に入る 就是泡溫泉。','旅行の最後に温泉に入った。',2)
culture('history','N4','歴史','れきし','history','歷史','History','歷史','歴史がある describes something with a long history.','歴史がある 形容歷史悠久。','この町には長い歴史がある。')
culture('language','N5','日本語','にほんご','Japanese language','日文|日語','Japanese language','日語','The suffix 語 denotes a language.','國名後面加 語 可以表示語言。','毎日少しずつ日本語を勉強する。',2)
culture('english','N5','英語','えいご','English language','英文|英語','English language','英語','英語で means in English.','英語で 表示用英語。','英語で手紙を書いた。')
culture('music','N5','音楽','おんがく','music','音樂','Music','音樂','Use 音楽を聴く for listening to music.','音楽を聴く 表示聽音樂。','電車の中で音楽を聴いた。')
culture('movie','N5','映画','えいが','movie|movies|film','電影','Movie','電影','映画館 is a movie theater.','映画館 就是電影院。','昨日、友達と映画を見た。')
culture('photograph','N5','写真','しゃしん','photograph|photo|photos|photographs','照片|相片','Photograph','照片','Use 写真を撮る for taking a photo.','写真を撮る 表示拍照。','旅行の写真を見せてください。')
culture('photographed','N5','写真を撮った','しゃしんをとった','took a photo|took a picture|took photos|took pictures','拍了照|拍了照片','Took a photo','拍了照','撮った is the past of 撮る, the verb for taking pictures.','撮った 是表示拍攝的動詞 撮る 的過去式。','海辺で家族の写真を撮った。',3,'expression','写真を撮る','しゃしんをとる')
culture('custom','N2','風習','ふうしゅう','local custom|customary practice','風俗習慣|風俗','Traditional custom','風俗習慣','Refers to an established practice in a community.','指一個地區長期形成的習俗。','地方によって風習が違う。',3)
culture('tradition','N3','伝統','でんとう','tradition|traditions','傳統','Tradition','傳統','伝統的な before a noun means traditional.','傳統的日文形容詞用法是 伝統的な。','この祭りには長い伝統がある。',2)
culture('heritage','N1','文化遺産','ぶんかいさん','cultural heritage','文化遺產','Cultural heritage','文化遺產','遺産 describes something inherited from earlier generations.','遺産 指前人留下來的事物。','地域の文化遺産を未来に残したい。',4)
culture('subtle-charm','N1','趣','おもむき','subtle charm|distinctive charm','獨特的韻味|雅趣','Subtle charm','獨特韻味','趣がある conveys an appealing character or atmosphere.','趣がある 形容獨特且吸引人的氛圍。','古い町並みには独特の趣がある。',4)

// Further senses and idioms, including less frequent patterns in the reader.
daily('children','N5','子ども','こども','children|child|kids','小朋友|孩子們|孩子|小孩','Child, children','小朋友、孩子','子ども can refer to children in general. 子どもたち emphasizes a group.','子ども 可以泛指孩子，子どもたち 則特別指一群孩子。','子どもたちが水遊びをしていた。',2)
daily('group','N3','一団','いちだん','a group of','一群|一行人','A group','一群人','Often used for people acting or moving as a group.','常指一起行動的一群人。','観光客の一団が通り過ぎた。',2,'expression')
daily('slowly','N5','ゆっくり','ゆっくり','slowly|at a leisurely pace','慢慢地|慢慢|緩緩地','Slowly, at leisure','慢慢地','An adverb for doing something without hurry.','形容不慌不忙做某事的副詞。','海岸をゆっくり歩いた。',2)
daily('shoes','N5','靴','くつ','shoes|shoe','鞋子|鞋','Shoes','鞋子','Use 足 to count pairs of shoes.','鞋子用 足 來計算雙數。','玄関で靴を脱いだ。')
daily('notebook','N5','ノート','のーと','notebook|notebooks','筆記本|記事本','Notebook','筆記本','Use ノートに書く for writing in a notebook.','ノートに書く 表示寫在筆記本上。','小さなノートに絵を描いた。')
daily('colors','N5','色','いろ','color|colors|colour|colours','顏色|色彩','Color','顏色','何色 is read なにいろ and asks what color something is.','何色 讀作 なにいろ，可以用來問顏色。','この花は何色ですか。')
daily('green','N5','緑の','みどりの','green','綠色的|翠綠的','Green','綠色的','Add の to the color noun 緑 before another noun.','顏色名詞 緑 修飾另一個名詞時加 の。','緑の電車が海沿いを走る。',2,'word','緑','みどり')
daily('chance','N3','機会','きかい','opportunity|a chance to','機會|時機','Opportunity, chance','機會','機会があれば means if the opportunity arises.','機会があれば 表示有機會的話。','機会があれば、また訪れたい。',2)
daily('again','N5','もう一度','もういちど','again|one more time|once again','再一次|再度|再來一次','Once again','再一次','もう before a number can add the sense of one more.','數量詞前面加 もう 表示再多一些。','もう一度言ってください。',2,'expression')
daily('almost','N4','ほとんど','ほとんど','almost|nearly','幾乎|差不多都','Almost, nearly','幾乎、差不多','With a negative verb, it can mean hardly at all.','搭配否定動詞時可以表示幾乎沒有。','仕事はほとんど終わった。',2)
daily('one-bite','N3','一口','ひとくち','a bite of|one bite of|a sip of','一口','A bite or sip','一口','Use 一口 with 食べる or 飲む to describe a small taste.','一口 搭配 食べる 或 飲む，表示吃或喝一小口。','友達のケーキを一口もらった。',2,'expression')
daily('people','N5','人々','ひとびと','people','人們|大家','People','人們','The repetition mark 々 stands for 人, pronounced びと here.','重複記號 々 代表 人，這裡讀作 びと。','町の人々はとても親切だった。')
daily('again-home','N5','歩いて帰る','あるいてかえる','walk home|go home on foot','走路回家|步行回家','Walk home','走路回家','The て form of 歩く indicates how you return.','歩く 的て形表示回去的方式。','今日は駅から歩いて帰る。',3,'expression')
daily('counter','N3','カウンター','かうんたー','restaurant counter|shop counter','吧台|櫃台','Counter','櫃台、吧台','カウンター席 are seats at the counter in a restaurant.','餐廳的吧台座位稱為 カウンター席。','カウンターに座ってラーメンを待った。',2)
daily('at-first','N4','最初は','さいしょは','at first|initially','一開始|起初','At first','一開始','Use は to contrast the beginning with a later change.','用 は 將一開始的情況和後來的變化做對照。','最初は少し不安だった。',2,'expression')
daily('only-then','N3','その時初めて','そのときはじめて','only then|it was only then that','這時才|這才','Only then','這時才','初めて emphasizes that something did not happen earlier.','初めて 強調到了這個時候才發生。','その時初めて間違いに気づいた。',3,'expression')
daily('tired','N5','疲れた','つかれた','tired|exhausted','累了|疲倦了','Tired','累了','Past of 疲れる, often used to express how you feel now.','疲れる 的過去式，常用來表達現在很累。','今日はたくさん歩いて疲れた。',2,'word','疲れる','つかれる')
daily('happy','N5','うれしい','うれしい','glad|pleased','開心|高興','Glad, happy','開心、高興','Describes joy in response to something that happened.','表示因發生某件事而感到高興。','また会えてうれしいです。',2)
daily('busy','N5','忙しい','いそがしい','busy','忙碌|很忙','Busy','忙碌','The past form is 忙しかった.','過去式是 忙しかった。','今週は毎日忙しい。')
daily('enough-time','N4','時間がある','じかんがある','have enough time|have time','有時間|有空','Have time','有時間','が marks the time available.','が 標示有時間這件事。','まだ時間があるから、少し休もう。',3,'expression')
daily('enough-time','N4','時間があった','じかんがあった','had time|had enough time','有了時間|當時有時間','Had time','當時有時間','あった is the past form of ある.','あった 是 ある 的過去式。','時間があったので、駅前を歩いた。',3,'expression','時間がある','じかんがある')
daily('on-the-way-home','N4','帰り道','かえりみち','on the way home|on the ride home|on my way home|on our way home','回家的路上|回家路上','On the way home','回家路上','帰り道 can be a route or the time spent returning.','帰り道 可以指回去的路線，也可指回程途中。','帰り道、財布を拾った。',3,'expression')
daily('right-away','N4','すぐに','すぐに','immediately|right away|at once','立刻|馬上','Immediately','立刻、馬上','に is often dropped in casual speech.','口語中常省略 に。','連絡を受けてすぐに出発した。',2)
daily('next-time','N4','今度','こんど','next time','下次|下一次','Next time','下次','今度 can mean this time or next time, depending on the verb.','依照動詞，今度 可指這次或下次。','今度は一緒に行こう。',2)
nature('hydrangea','N2','紫陽花','あじさい','hydrangea|hydrangeas','繡球花|紫陽花','Hydrangea','繡球花','Often written in kana as あじさい or アジサイ.','也常寫作 あじさい 或 アジサイ。','雨上がりの紫陽花が美しい。',3)
nature('black-kite','N1','トビ','とび','black kite|black kites','黑鳶|鳶鳥','Black kite, a bird of prey','黑鳶','This bird is also called トンビ in everyday Japanese.','這種鳥在日常口語中也叫 トンビ。','トビが海の上を旋回していた。',4,'expression')
nature('circling','N1','旋回した','せんかいした','circled overhead|circled','盤旋了|繞了一圈','Circled','盤旋了','Past of 旋回する. Often used for birds or aircraft.','旋回する 的過去式，常用於鳥類或飛機。','鳥が空を大きく旋回した。',3,'word','旋回する','せんかいする')
nature('hills','N3','丘','おか','hill|hills','丘陵|山丘','Hill','小山丘','Use 丘の上 for the top of a hill.','丘の上 表示山丘頂上。','丘の上から海を見下ろした。',2)
nature('sea-smell','N3','潮の香り','しおのかおり','scent of the sea|smell of the sea','海的味道|海水的氣味','Scent of the sea','海的味道','潮 evokes the salty sea air.','潮 讓人聯想到帶有鹹味的海風。','駅を出ると、潮の香りがした。',3,'expression')
nature('open-sea','N3','広い海','ひろいうみ','wide ocean|open sea','一片海|一片大海','Expanse of sea','一片大海','広い describes an area that stretches out before you.','広い 形容眼前廣闊的空間。','目の前に広い海が見えた。',3,'expression')
nature('rain-stops','N4','雨がやんだ','あめがやんだ','the rain stopped|the rain had stopped|it stopped raining','雨停了|雨已經停了','The rain stopped','雨停了','For rain and snow, use やむ to describe stopping.','雨雪停下來用 やむ。','雨がやんだので、外に出た。',3,'clause','雨がやむ','あめがやむ')
nature('darkening','N1','暮れゆく空','くれゆくそら','darkening sky|sky growing dark','逐漸暗下來的天空|日暮的天空','Darkening sky','逐漸暗下來的天空','A literary way to say that evening is gradually falling.','形容暮色逐漸降臨的文學說法。','暮れゆく空を見上げた。',4)
nature('overhead','N2','頭上で','ずじょうで','overhead in the sky|above my head','在頭頂上|在頭頂','Overhead','在頭頂上','頭上 means the space above your head. で locates an action.','頭上 指頭頂上方的空間，で 表示動作發生之處。','頭上で鳥が鳴いた。',2,'expression')
nature('by-the-water','N2','水辺で','みずべで','by the water|by the waterside','在水邊|在岸邊','By the water','在水邊','水辺 is the edge of a river, lake or sea.','水辺 表示河邊、湖邊或海邊。','子どもたちが水辺で遊んでいた。',3,'expression')
culture('visual-artist','N3','芸術家','げいじゅつか','artist|artists','藝術家','Artist','藝術家','家 here denotes a professional or specialist.','家 在這裡指專業人士。','地元の芸術家が作品を展示した。',2)
daily('could-smell','N3','匂いがした','においがした','could smell|could sense the smell of','聞到了|聞到','Could smell','聞到了','Use がする for something sensed involuntarily. した is its past form.','感官自然察覺到的事物用 がする，した 是過去式。','外に出たら、パンの匂いがした。',2,'expression','匂いがする','においがする')
daily('watch-scenery','N3','眺める','ながめる','gaze at|to gaze at','欣賞著|眺望','To watch a scene','眺望、欣賞','眺める means to spend time looking at a scene. Use 夕日を眺める for enjoying a sunset.','眺める 表示仔細欣賞風景。欣賞夕陽可說 夕日を眺める。','海岸でゆっくり夕日を眺める。',3,'expression')
daily('row','N3','並ぶ','ならぶ','lined with|lined on both sides with','兩旁排列著|兩旁都是','Lined with','兩旁排列著','Use 並ぶ when things form a row. The things in the row precede が.','並ぶ 表示排列成一排。排列的事物放在 が 前面。','小さな店が並ぶ通りを歩いた。',2,'expression','並ぶ','ならぶ')
daily('train-ride','N5','乗った','のった','got on board','上了車|搭上了','Got on board','搭上了','乗った is the past of 乗る. The vehicle takes に.','乗った 是 乗る 的過去式，交通工具後面用 に。','朝の電車に乗った。',2,'word','乗る','のる')
talk('never-mind','N4','気にしないで','きにしないで','never mind|don’t worry about it|do not worry about it','別在意|不要放在心上','Don’t worry about it','別在意','The ending ないで asks someone to refrain from doing something.','動詞否定形加 で 可以用來請對方不要做某事。','大丈夫だよ。気にしないで。',3,'expression','気にする','きにする')
talk('nice-work','N4','お疲れさま','おつかれさま','nice work|good work','辛苦了|辛苦你了','Good work','辛苦了','Acknowledge someone’s effort, often at the end of a task.','用於慰勞對方，常在任務結束時使用。','今日はお疲れさま。また明日。',3,'expression')
talk('nice-work','N4','お疲れさまです','おつかれさまです','nice work|good work','辛苦了|辛苦你了','Thank you for your hard work','辛苦了（禮貌）','A common workplace greeting and acknowledgment of effort.','工作場合常用的問候語，也表示慰勞。','皆さん、お疲れさまです。',3,'expression','お疲れさま','おつかれさま','polite')
culture('learn-japanese','N5','日本語を勉強する','にほんごをべんきょうする','learn Japanese|study Japanese','學日文|學日語|學習日文|學習日語','To study Japanese','學日文','Mark the subject of study with を.','用 を 標示學習的科目。','毎日少しずつ日本語を勉強する。',3,'expression')
culture('learn-japanese','N5','日本語を勉強している','にほんごをべんきょうしている','learning Japanese|studying Japanese','正在學日文|正在學日語|正在學習日文|正在學習日語','Studying Japanese','正在學日文','The ている form of 勉強する describes ongoing study.','勉強する 的ている形表示正在持續學習。','最近、家で日本語を勉強している。',3,'expression','日本語を勉強する','にほんごをべんきょうする')

// Original graduated examples. Keep each step tied to a literal source phrase.
travel('barely-in-time','N3','ぎりぎり間に合う','ぎりぎりまにあう','barely make it in time|just make it in time','勉強趕得上|剛好來得及','To make it with no time to spare','勉強趕得上','ぎりぎり adds the idea of being right at the limit.','ぎりぎり 表示剛好在時限內。','今出れば、ぎりぎり間に合う。',6,'expression')
food('try-eating','N4','食べてみた','たべてみた','tried eating|tried tasting','試著吃了|試吃了','Tried eating','試著吃了','The て form plus みる means to try something and see.','て形加 みる 表示試試看。','初めて納豆を食べてみた。',5,'expression')
food('too-much-food','N4','食べすぎた','たべすぎた','ate too much|overate','吃太多了|吃過量了','Ate too much','吃太多了','Attach すぎる to the verb stem to express excess.','動詞ます形去掉ます，加上 すぎる 表示過度。','夕食で少し食べすぎた。',5,'expression')
food('shouldnt-have-eaten','N3','食べなければよかった','たべなければよかった','shouldn’t have eaten|should not have eaten','早知道就不吃了','Wish I had not eaten','早知道就不吃了','Negative conditional plus よかった expresses regret.','否定條件形加 よかった 表示後悔。','あのケーキを食べなければよかった。',5,'expression')
daily('early-rise','N5','早く起きた','はやくおきた','woke up early|got up early','很早就起床了|一早就醒了','Got up early','很早就起床了','早い becomes 早く before the verb.','早い 修飾動詞時改成 早く。','今日は早く起きた。',4,'expression')
daily('overslept','N4','寝坊してしまった','ねぼうしてしまった','accidentally overslept','不小心睡過頭了','Accidentally overslept','不小心睡過頭了','てしまった expresses an unfortunate outcome here.','てしまった 在這裡表示不小心發生的結果。','試験の日に寝坊してしまった。',4,'expression')
daily('wish-early','N3','もっと早く起きればよかった','もっとはやくおきればよかった','wish I had got up earlier|wish I had woken up earlier','早知道就早點起床了','Wish I had got up earlier','早知道就早點起床了','The ば form plus よかった looks back at a missed chance.','ば形加 よかった 表示後悔沒做某事。','もっと早く起きればよかった。',4,'expression')
daily('door-please','N5','ドアを開けてください','どあをあけてください','please open the door','請開門|請把門打開','Please open the door','請開門','Use a て form plus ください for a direct request.','て形加 ください 是直接的禮貌請求。','先にドアを開けてください。',5,'expression')
daily('door-could','N4','ドアを開けてもらえますか','どあをあけてもらえますか','could you open the door|would you open the door','可以幫我開門嗎','Could you open the door?','可以幫我開門嗎','てもらえますか asks whether someone can help you.','てもらえますか 用來詢問對方能否幫忙。','すみません、ドアを開けてもらえますか。',6,'expression')
daily('walk-while','N4','散歩しながら','さんぽしながら','while taking a walk|while going for a walk','一邊散步一邊|散步的同時','While taking a walk','一邊散步','Attach ながら to the stem to describe simultaneous actions.','動詞ます形去掉ます，加 ながら 表示同時做兩件事。','散歩しながら音楽を聴く。',4,'expression')
daily('walk-habit','N3','散歩するようにしている','さんぽするようにしている','make a point of taking a walk','盡量養成散步的習慣','Make a point of taking a walk','盡量養成散步的習慣','ようにしている expresses an effort to maintain a habit.','ようにしている 表示努力維持習慣。','毎日少しでも散歩するようにしている。',5,'expression')
work('decided-to-go','N4','行くことにした','いくことにした','decided to go','決定要去|決定去了','Decided to go','決定要去','The dictionary form plus ことにする expresses a personal decision.','動詞原形加 ことにする 表示自己做決定。','来月、大阪へ行くことにした。',5,'expression')
work('decided-against','N4','行かないことにした','いかないことにした','decided not to go','決定不去了|決定不要去','Decided not to go','決定不去了','Negate the action before ことにした. The decision itself is affirmative.','把 ことにした 前面的動作改成否定形。','今回は行かないことにした。',5,'expression')

food('eat-meal','N5','ご飯を食べる','ごはんをたべる','eat a meal|have a meal|to have a meal','吃飯|用餐','Have a meal','吃飯、用餐','ご飯 means a meal here. を marks the object of 食べる.','這裡的 ご飯 指一餐。を 表示動詞 食べる 的受詞。','一緒にご飯を食べる？',6,'expression')
food('eat-meal','N5','ご飯を食べた','ごはんをたべた','ate a meal|had a meal|have eaten a meal','吃飯了|吃過飯了|吃過飯|吃了飯','Had a meal','吃過飯了','The plain past form of 食べる is 食べた. Use rising intonation for a casual question.','食べた 是 食べる 的普通體過去式。口語中，句尾提高音調就能表示疑問。','もうご飯を食べた？',6,'expression','ご飯を食べる','ごはんをたべる')
talk('not-bad','N5','悪くない','わるくない','not bad','不錯|還不錯','Not bad, pretty good','不錯、還可以','The negative of 悪い can express mild approval.','悪い 的否定形可以用來表示還不錯。','この店、悪くないね。',3,'expression','悪い','わるい')
talk('really','N5','本当に','ほんとうに','really','真的','Really, truly','真的、確實','Use 本当に before an adjective or verb to add emphasis.','放在形容詞或動詞前面，表示強調。','本当においしいね。',2)
daily('dull','N5','つまらない','つまらない','uninteresting|dull and boring','無聊|無趣','Boring, uninteresting','無聊、無趣','An い-adjective describing something that fails to hold your interest.','い 形容詞，表示事情缺乏趣味。','この話はつまらない。',2)

// Everyday Taiwanese phrases. Prefer complete lexical units over incidental
// pieces such as 珍珠, 便利, or 市場. Keep tense variants together by sense.
food('milk-tea','N4','ミルクティー','みるくてぃー','milk tea','奶茶','Milk tea','奶茶','A loanword written in katakana. Both long vowel marks are pronounced.','用片假名書寫的外來語。兩個長音都要唸出來。','温かいミルクティーをください。',3)
food('bubble-tea','N4','タピオカミルクティー','たぴおかみるくてぃー','bubble tea|boba milk tea|pearl milk tea|tapioca milk tea','珍珠奶茶|珍奶|波霸奶茶','Tapioca milk tea','珍珠奶茶','タピオカ refers to tapioca pearls in this drink.','這種飲料中的 タピオカ 指粉圓。','台湾でタピオカミルクティーを飲んだ。',7)
food('hot-pot','N4','鍋料理','なべりょうり','hot pot|hotpot','火鍋','A hot pot dish','火鍋料理','鍋 alone can refer to either the pot or the meal.','鍋 可以指鍋具，也可以指整道火鍋料理。','冬は鍋料理がおいしい。',4)
food('beef-noodles','N3','牛肉麺','ぎゅうにくめん','beef noodle soup|beef noodles','牛肉麵','Beef noodles','牛肉麵','This reading describes the dish in Japanese. Taiwanese menus may also use ニュウロウメン.','這是日語的讀法。介紹台灣料理時也會用 ニュウロウメン。','台北で牛肉麺を食べた。',4)
food('fried-rice','N4','チャーハン','ちゃーはん','fried rice','炒飯','Fried rice','炒飯','Also written with the characters 炒飯.','也可以寫成漢字「炒飯」。','チャーハンを一つお願いします。',3)
travel('night-market','N3','夜市','よいち','night market|night markets','夜市','Night market','夜市','Here 市 is read いち and means a market.','這裡的 市 讀作 いち，意思是市集。','夜市で食べ歩きをした。',4)
travel('high-speed-rail','N3','高速鉄道','こうそくてつどう','high-speed rail|high speed rail|high-speed railway','高鐵|高速鐵路','High-speed railway','高速鐵路','Use 台湾高速鉄道 for the high-speed rail system in Taiwan.','台灣高鐵的日文是 台湾高速鉄道。','高速鉄道で台南へ行きます。',5)
travel('metro-stop','N4','地下鉄の駅','ちかてつのえき','metro station|subway station','捷運站|地鐵站','Metro station','捷運站','の links the transit system to its station.','用 の 連接交通系統和車站。','地下鉄の駅はどこですか。',4,'expression')
travel('take-train','N5','電車に乗る','でんしゃにのる','take a train|take the train|ride the train','搭火車|坐火車|搭電車|坐電車','Take a train','搭火車、搭電車','Use に with 乗る for the vehicle you board.','搭乘的交通工具用助詞 に 表示。','毎朝七時に電車に乗る。',4,'expression')
travel('wrong-train','N4','電車を乗り間違えた','でんしゃをのりまちがえた','took the wrong train|got on the wrong train','搭錯火車了|坐錯火車了','Got on the wrong train','搭錯火車了','A verb stem followed by 間違える expresses doing something by mistake.','動詞連用形加 間違える 表示做錯某件事。','急いでいて、電車を乗り間違えた。',4,'expression','電車を乗り間違える','でんしゃをのりまちがえる')
daily('post-office','N5','郵便局','ゆうびんきょく','post office','郵局','Post office','郵局','Use 郵便局で when an action takes place at the post office.','在郵局做某件事時用 郵便局で。','郵便局で切手を買いました。',4)
daily('close-door','N5','ドアを閉める','どあをしめる','close the door|shut the door','關門|關上門','Close the door','把門關上','閉める means someone closes something. 閉まる describes the door closing.','閉める 表示有人把門關上。閉まる 是門關起來。','出る前にドアを閉める。',4,'expression')
daily('close-request','N5','ドアを閉めてください','どあをしめてください','please close the door|please shut the door','請關門|請把門關上','Please close the door','請把門關上','Use the て-form plus ください to make a request.','用動詞て形加 ください 表示請求。','寒いので、ドアを閉めてください。',5,'expression')
daily('catch-cold','N5','風邪をひいた','かぜをひいた','caught a cold|have a cold|has a cold','感冒了','Caught a cold','感冒了','The usual expression for catching a cold is 風邪をひく.','表示感冒常用 風邪をひく。','昨日から風邪をひいている。',4,'expression','風邪をひく','かぜをひく')
daily('catch-cold','N5','風邪','かぜ','a cold','感冒','A cold, the illness','感冒','Distinguish 風邪, a cold, from 風, wind. Both are read かぜ.','風邪 是感冒，風 是風。兩者都讀 かぜ。','風邪が早く治るといいね。',3,'word','風邪をひく','かぜをひく')
daily('running-late','N4','遅れそうだ','おくれそうだ','I’m running late|I am running late','我快遲到了|我要遲到了|我快要遲到了','I am likely to be late','我快遲到了','Attach そうだ to the verb stem to describe what appears likely.','動詞連用形加 そうだ 表示看來可能發生的事。','電車が止まっていて、遅れそうだ。',4,'expression')
daily('jm-1207240-1','N5','楽しい','たのしい','enjoyable','有意思','Enjoyable, fun','有意思、開心','Use 楽しい to describe an enjoyable activity. The plain past is 楽しかった.','楽しい 表示活動很有趣、令人開心。普通體的過去式是 楽しかった。','友達と話すのは楽しい。')
daily('jm-1207240-1','N5','楽しかった','たのしかった','had a great time|had a good time','玩得很開心','Had a great time','玩得很開心','The past of 楽しい replaces the final い with かった.','楽しい 的過去式是把最後的 い 換成 かった。','昨日は本当に楽しかった。',3,'expression','楽しい','たのしい')
nature('rain-falls','N5','雨が降る','あめがふる','it rains|it will rain','下雨','It rains','下雨','Use が to mark the rain as the subject of 降る.','用 が 標示 雨 是 降る 的主語。','午後は雨が降るかもしれない。',3,'expression')
nature('rain-start','N4','雨が降ってきた','あめがふってきた','it started raining|it started to rain','開始下雨了|下起雨來了','It started raining','開始下雨了','てきた expresses a change that has just become noticeable.','てきた 表示剛剛察覺到的變化。','急に雨が降ってきた。',4,'expression')
work('go-to-work','N4','仕事に行く','しごとにいく','go to work|go to my job','去上班|上班去','Go to work','去上班','に marks the purpose of going somewhere.','用 に 表示出門的目的。','明日も仕事に行く。',3,'expression')
talk('wait-please','N5','少し待ってください','すこしまってください','please wait a moment|please wait a minute|please wait a second','請稍等|請等一下|麻煩等一下','Please wait a moment','請稍等','待つ becomes 待って before ください.','待つ 接 ください 時先變成 待って。','ここで少し待ってください。',5,'expression')
talk('how-much','N5','いくらですか','いくらですか','how much is it|how much does it cost','多少錢|多少錢呢','How much is it?','多少錢？','いくら asks about a price.','いくら 可以用來詢問價格。','この切符はいくらですか。',5,'expression')
talk('no-problem','N5','大丈夫です','だいじょうぶです','no worries','沒關係','That’s fine, no problem','沒問題、沒關係','大丈夫です can reassure someone after a small mistake.','別人犯了小錯時可以用 大丈夫です 安慰對方。','大丈夫です。気にしないでください。',3,'expression')

// Politeness changes the surface form, with the same sense ID and tense.
const politeForms=[
 ['雨が降る','雨が降ります','あめがふります','明日は雨が降ります。'],
 ['雨が降ってきた','雨が降ってきました','あめがふってきました','雨が降ってきましたね。'],
 ['風邪をひいた','風邪をひきました','かぜをひきました','先週、風邪をひきました。'],
 ['電車に乗る','電車に乗ります','でんしゃにのります','ここで電車に乗ります。'],
 ['電車を乗り間違えた','電車を乗り間違えました','でんしゃをのりまちがえました','電車を乗り間違えました。'],
 ['ドアを閉める','ドアを閉めます','どあをしめます','ドアを閉めますね。'],
 ['仕事に行く','仕事に行きます','しごとにいきます','明日も仕事に行きます。'],
 ['楽しかった','楽しかったです','たのしかったです','旅行は楽しかったです。'],
 ['遅れそうだ','遅れそうです','おくれそうです','すみません、少し遅れそうです。'],
 ['間に合った','間に合いました','まにあいました','会議に間に合いました。'],
 ['間に合う','間に合います','まにあいます','今ならまだ間に合います。'],
 ['間に合わなかった','間に合いませんでした','まにあいませんでした','最終電車に間に合いませんでした。'],
 ['ご飯を食べる','ご飯を食べます','ごはんをたべます','ここでご飯を食べます。'],
 ['ご飯を食べた','ご飯を食べました','ごはんをたべました','もうご飯を食べましたか。'],
 ['悪くない','悪くないです','わるくないです','この店は悪くないです。'],
 ['食べた','食べました','たべました','朝、パンを食べました。'],
 ['飲んだ','飲みました','のみました','お茶を飲みました。'],
 ['注文した','注文しました','ちゅうもんしました','うどんを注文しました。'],
 ['起きた','起きました','おきました','朝六時に起きました。'],
 ['散歩した','散歩しました','さんぽしました','公園を散歩しました。'],
 ['運転した','運転しました','うんてんしました','昨日、車を運転しました。'],
 ['ドアを開けた','ドアを開けました','どあをあけました','私がドアを開けました。'],
 ['決めた','決めました','きめました','出発の日を決めました。'],
 ['分からない','分かりません','わかりません','理由がよく分かりません。'],
 ['おやすみ','おやすみなさい','おやすみなさい','では、おやすみなさい。'],
 ['笑った','笑いました','わらいました','昨日はたくさん笑いました。'],
]
for(const [plain,ja,kana,example] of politeForms){
 const word=curated.find(e=>e.ja===plain)!
 curated.push({...word,ja,kana,example,register:'polite',note:{en:'A polite form of '+plain+'. Use it with people you do not know well.',zh:plain+' 的禮貌說法，可用於和不熟的人說話。'}})
}

// Hand-written forms come first. A number refers to a compact lexicon row.
export function visitDictionary(lang: Lang, add: (source: string, ref: Entry | number) => void) {
  for (const entry of curated) for (const source of entry.source[lang]) add(source, entry)
  visitSpellings(lang, add)
}

export const handwritten: readonly Entry[] = curated
export function entryById(id: string) {
  const index = extendedIndex(id)
  return index !== undefined ? extendedEntry(index) : curated.find((entry) => entry.id === id)
}

let expanded: Entry[] | undefined
export function getDictionary() {
  return (expanded ??= curated.concat(expandDictionary()))
}

// A background content script can drop the long tail of unused words.
// Existing highlights and open panels retain just their selected entries.
export function releaseDictionary() {
  expanded = undefined
  releaseLexicon()
}

// Preserve the array export for data tools. The production reader uses
// compact rows and expands only the entries it needs.
export const dictionary = /* @__PURE__ */ getDictionary()

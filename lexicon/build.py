"""Rebuild the extended lexicon using independently distributed open snapshots.

The application needs neither this generator nor the dictionaries at runtime.
Use Python 3.10+ and run from a checkout with Node dependencies installed.
"""
import argparse
import base64
import bz2
import csv
import gzip
import hashlib
import json
import math
import re
import subprocess
import xml.etree.ElementTree as ET
import zipfile
import zlib
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
CACHE = ROOT / 'artifacts' / 'lexicon'
MANIFEST = json.loads((HERE / 'sources.json').read_text(encoding='utf8'))


def fetch(refresh):
    CACHE.mkdir(exist_ok=True, parents=True)
    for filename, details in MANIFEST.items():
        path = CACHE / filename
        if not path.exists() or refresh:
            partial = path.with_suffix('.part')
            subprocess.run(['curl', '--fail', '--location', '--retry', '3',
                            '--proto', '=https', details['url'], '-o', partial], check=True)
            if refresh or hashlib.sha256(partial.read_bytes()).hexdigest() == details['sha256']:
                partial.replace(path)
        if not path.exists() or hashlib.sha256(path.read_bytes()).hexdigest() != details['sha256']:
            if not refresh:
                raise RuntimeError(f'{filename} has changed. Review the updated source before using --refresh.')
            details['sha256'] = hashlib.sha256(path.read_bytes()).hexdigest()
    if refresh:
        (HERE / 'sources.json').write_text(json.dumps(MANIFEST, indent=2) + '\n', encoding='utf8')


def load_level_estimates():
    by_word = defaultdict(set)
    for n in range(1, 6):
        with (CACHE / f'n{n}.csv').open(encoding='utf8') as src:
            for r in csv.DictReader(src):
                by_word[r['expression'], r['reading']].add(n)
    # A dictionary form can have more than one pronunciation and meaning.
    return {word: next(iter(v)) for word, v in by_word.items() if len(v) == 1}


def chinese_data():
    # The simplified spelling is used only for cross-checking WordNet synsets.
    en_to_zh = defaultdict(list)
    zh_to_en = defaultdict(set)
    simplified = defaultdict(set)
    with zipfile.ZipFile(CACHE / 'cedict.zip') as archive:
        text = archive.read(archive.namelist()[0]).decode('utf8')
    for line in text.splitlines():
        if not line or line.startswith('#'):
            continue
        data = line.split('/')
        zh, simple = data[0].split()[:2]
        if not re.fullmatch('[一-鿿]{2,7}', zh):
            continue
        simplified[simple].add(zh)
        for position, raw in enumerate(data[1:-1]):
            if not raw or not raw[0].islower() or 'archaic' in raw or 'dialect' in raw:
                continue
            definition = raw.partition(' (')[0].strip()
            zh_to_en[zh].add(definition)
            if position <= 3:
                en_to_zh[definition].append((zh, position, raw == definition))
    return en_to_zh, zh_to_en, simplified


def parallel_senses(simplified):
    """Corroborate a proposed equivalent only within a shared synset."""
    shared = defaultdict(set)
    english = defaultdict(set)
    with zipfile.ZipFile(CACHE / 'omw-1.4.zip') as multilingual:
        for dataset, lang in [('cow', 'cmn'), ('jpn', 'jpn')]:
            for row in multilingual.read(f'omw-1.4/{dataset}/wn-data-{lang}.tab').decode().splitlines():
                if f'\t{lang}:lemma\t' not in row:
                    continue
                key, _, word = row.split('\t')[:3]
                if lang == 'cmn':
                    shared[key].update(simplified.get(word.replace('+', ''), ()))
                elif key in shared:
                    english[key].add(word)
    senses = defaultdict(set)
    ambiguity = Counter()
    with zipfile.ZipFile(CACHE / 'wordnet.zip') as wn:
        for file in ['noun', 'verb', 'adj', 'adv']:
            for line in wn.read('wordnet/data.' + file).decode().splitlines():
                if not line or not line[0].isdigit():
                    continue
                row = line.split()
                key = row[0] + '-' + file[0]
                for n in range(int(row[3], 16)):
                    term = row[4 + 2 * n].replace('_', ' ')
                    ambiguity[term] += 1
                    if file == 'verb':
                        term = 'to ' + term
                    for ja in english.get(key, ()):
                        senses[ja, term].update(shared.get(key, ()))
    return senses, ambiguity


def entries():
    levels = load_level_estimates()
    with bz2.open(CACHE / 'jpn_details.tsv.bz2', 'rt', encoding='utf8') as fp:
        credits = {x[0]: (x[2], x[3]) for line in fp if len(x := line.split('\t')) >= 4}
    # Only parse entries carrying an example. JMdict codes appear as entities.
    with gzip.open(CACHE / 'JMdict_e_examp.gz', 'rt', encoding='utf8') as fp:
        for raw in fp.read().split('<entry>')[1:]:
            if '<example>' not in raw:
                continue
            block = re.sub(r'&([a-zA-Z0-9-]+);', r'\1', raw.split('</entry>')[0])
            item = ET.fromstring('<entry>' + block + '</entry>')
            eid = item.findtext('ent_seq')
            forms = [el.text for el in item.findall('k_ele/keb')]
            readings = [(r.findtext('reb'), {v.text for v in r.findall('re_restr')})
                        for r in item.findall('r_ele') if not r.findall('re_inf')]
            if not readings:
                continue
            main = forms[0] if forms else readings[0][0]
            priority = bool(item.findall('.//ke_pri') or item.findall('.//re_pri'))
            for num, sense in enumerate(item.findall('sense'), 1):
                tags = [e.text for e in sense.findall('pos')]
                if not tags or {e.text for e in sense.findall('misc')} - ACCEPT:
                    continue
                glosses = [e.text for e in sense.findall('gloss') if not e.attrib and e.text]
                for example in sense.findall('example'):
                    tid = example.findtext('ex_srce')
                    sentence, owner = credits.get(tid, ('', ''))
                    if not sentence or sentence != example.findtext('ex_sent') or not suitable(sentence):
                        continue
                    en_example = example.findall('ex_sent')[-1].text
                    head = example.findtext('ex_text')
                    ja = head if head in forms or head in (r[0] for r in readings) else main
                    if not re.fullmatch('[ぁ-んァ-ヿ一-鿿々ー]{1,14}', ja):
                        continue
                    permitted = [r.text for r in sense.findall('stagr')]
                    kana = next((r for r, rs in readings if (not rs or ja in rs)
                                 and (not permitted or r in permitted)), None)
                    if not kana or not re.fullmatch('[ぁ-んァ-ヿー]+', kana):
                        continue
                    yield (eid, num, ja, kana, levels.get((ja, kana)), tags, priority,
                           tid, sentence, '' if owner == r'\N' else owner, en_example, glosses)


ACCEPT = {'pol', 'hon', 'uk', 'col', 'hum', 'yoji', 'on-mim', 'abbr', 'id'}
UNSUITABLE = re.compile(r'殺|死体|裸|性的|強姦|レイプ|殴|犯す|麻薬|自殺|拳銃|虐待|セックス|淫|陰茎|売春|差別|奴隷|ばか野郎|馬鹿野郎|乳房|発砲|爆弾|ポルノ|ゲイバー|娼婦|クソ|くそ|痴漢|アダルト|戦争|[{}<>]|https?:|[♪♫]')
def suitable(ex):
    return 4 <= len(ex) <= 62 and ex.endswith(('。', '！', '？', '」')) and not UNSUITABLE.search(ex)


# Common function words and ambiguous aliases that are poor unsupervised replacements.
STOP = set("""
able about above account across act action actually address after afternoon again against age ago
aimed all almost alone along already also although always among anger another any anyone anything
anyway anywhere apart appear approach area around arrive arrived ask asked at attention aware away
back bad bass beautiful because become becoming before began begin behind being best better between
beyond bill bird bit bite black boat born both break brother building busy but buy calendar called
came can cannot capital care case certain chance change chapter character charge cheap check chicken
child children choose class clean clear close cloth coffee cold college color come comfort common
completely cook cool could cover credit cross current cut dark date day days deadline dear decide
demand department did die different direction do does doing done down drawing dream dying each early
easy either end enough enter even evening ever every everybody everything exactly example excited
expensive eye fact far felt few file find fine fire first fish fit fly food for foreign form found
free friends from front full fully gas gay get give glass go going good got great ground group
growing had half happen happy hard has have having hear heard held help her here herself high him
himself his home hope hot hour house how important inside interest interesting into it its itself
japanese japanese-style just keep kept kind know lack laid land large last late later lay lead leave
left lesbian less lesson let letter lie life light like line listen little live living local long
look looked looking looks lost lot love low lunch lust made main make man many march match mature
may mean means meeting might mine minute miss mobile monitor more most mother mouse moved movement
much must myself name national near nearly need needed never new next nice not note nothing noticed
now number object off offered often oil old once one only open orange order other our ours out
outside over overhead own page part pass passing past people person personal photo pick picking
piece place platform play playing pleasant point population possible power present pretty principal
private problem properly public put question quickly quiet quite race rain ran rather reached read
reader reading really reference release rest retrain return right roof rose route rows run sad said
same sat save saw say saying search seat second seconds see seeing seem sense service several sex
sexual shall share sharp she short shot should show sick side simple since single sister sky slowly
small smile smiling soft sold some someone something sometimes soon sound special spent spoke spring
staff stand start started state station still stop street stronger study such summer sure table take
talked taste team tell temple than thank that the their them then there therefore these they thing
think thinking this those though thought through ticket time timely times today together told too
total tourist trade traffic train training travel tried try trying turn turned twenty two type under
unnecessary until use used usual very via voice wait walk walked walking walks want wanted warm was
watch watched waved way wear weather weeks well went were what when where which while who whole why
will with without woman women word words work working worst would wrong wrote years yes yesterday
yet you your yourself
""".split())
STOP.update([ 'a little bit',
    'a lot of',
    'above all',
    'as if',
    'at first',
    'at the same time',
    'due to',
    'early in the morning',
    'east and west',
    'had better',
    'in front',
    'no more than',
    'number one',
    'of course',
    'on the',
    'on time',
    'once again',
    'rather than',
    'this time',
    'to be',
    'to come to',
    'to do',
    'to finish',
    'to give up',
    'to go along',
    'to go back',
    'to go by',
    'to have',
    'to have to',
    'to keep up',
    'to make a decision',
    'to set up',
    'to turn on',
    'with you'
])
STOP_ZH = set("""
沒有 過去 還是 終止 政體 關子 飲食 稍微 違反 禁食 散發 領導 戰爭 凹槽 最好 百科 東西 東西 開始 第一 結束 部分 通過 進行 目前 起來 現在 過來 出來 所以 而且 這個 以上 不能 因為
得到 踥蹀 由於 進去 不過 包括 提高 當時 需要 根據 取得 一點 許多 方式 參加 須要 必須 有關 方面 產生
表示 應該 如果 完成 但是 看到 好像 人員 首先 之後 最後 幾乎 相關 專業 方式 參加 可以 得到 出去 有人 當然
還有 可能 一定 知道 沿著 不少 進來 必須 可能 的確 動作 目前 只要 能夠 只好 那些 那個 一切 另外 份額 達到
任何 原來 以下 如此 似乎 以後 請問 每個 回到 很多 僅僅 相當 老闆 發生 更加 當中 以上 昨日 時候 盤旋 隨著
仍然 有些 其中 經過 例如 從來 這樣 這次 因此 看來 也是 到了 希望 過去 說明 就是 基本 通常 除了 不斷 接著
一樣 大家 百科 跟著 表現 說話 以前 進入 幾個 作為 這些 好像 無法 甚至 無論 不但 繼續 然後 以為 覺得
找到 打開 每天 必要 平均 作用 已經 所有 以及 看到 繼續 將會 正在 越來越 可是 應該 生活 最後
""".split())
EXCLUDE = re.compile(r'\b(?:porn\w*|vagina|sex\w*|intercourse|slut|whore|rape|naked|killer|nude|kill|prostitut\w*|masturb\w*|penis|nipple|breast|orgasm|suicide|cunt|fucking|fuck|shit|bitch|piss|drug|ass|condom|ejaculation|erection|arousal)\b')


def category(tags, gloss):
    if 'exp' in tags:
        return 'phrase'
    if gloss.startswith('to '):
        for p in tags:
            if p == 'v1':
                return 'ichidan'
            if p.startswith('v5'):
                return 'godan'
        return 'verb' if any(t.startswith('v') for t in tags) else None
    for tag, category in [('adj-i', 'iadj'), ('adj-na', 'na'), ('n', 'noun'), ('adv', 'adv')]:
        if tag in tags:
            if tag == 'n' and 'vs' in tags:
                return 'suru'
            return category
    return None


def ranked_candidates(curated):
    reserved_en = {alias.lower() for item in curated for alias in item['source']['en']}
    reserved_zh = {alias for item in curated for alias in item['source']['zh']}
    reserved_ja = {item['base'] for item in curated} | {item['ja'] for item in curated}
    # Additional aliases of stable, curated JMdict senses in src/lexicon.ts.
    reserved_en.update(['like','likes','to like','to help','to change','metro','cheap'])
    reserved_zh.update(['喜歡','喜愛','幫忙','改變','便利商店','超商','捷運','便宜','很貴','很熱','好熱'])
    overrides = {}
    for line in (HERE / 'preferred.tsv').read_text(encoding='utf8').splitlines():
        if line.startswith('#') or not line:
            continue
        ja, num, en, zh = line.split('\t')
        overrides[ja, int(num)] = (en, zh)
    freq = {}
    with (CACHE / 'jieba-big.txt').open(encoding='utf8') as source:
        for line in source:
            if len(fields := line.split()) == 3:
                word, value, tag = fields
                freq[word] = (int(value), tag)
    variants = str.maketrans({x[1]: x[0] for line in (CACHE / 'JPVariants.txt').read_text().splitlines()
                              if len(x := line.split()) == 2 and len(x[1]) == 1})
    c_en, c_zh, simplified = chinese_data()
    shared, ambiguity = parallel_senses(simplified)
    for eid, num, ja, kana, level, tags, priority, tid, sentence, author, translation, glosses in entries():
        if ja in reserved_ja:
            continue
        custom = overrides.get((ja, num))
        if custom and custom[0] not in reserved_en and custom[1] not in reserved_zh:
            group = category(tags, custom[0])
            if group:
                yield (99 - .03 * len(sentence), eid, num, ja, kana, level, group,
                       *custom, tid, sentence, author, 'preferred')
            continue
        for index, raw in enumerate(glosses[:5]):
            en = raw.partition(' (')[0].strip()
            if not re.fullmatch('[a-z][a-z -]{2,34}', en) or len(en.split()) > 5:
                continue
            if en in reserved_en or en in STOP or en.removeprefix('to ') in STOP or EXCLUDE.search(en):
                continue
            if en.startswith(('a ', 'the ', 'an ', 'of ', 'in ', 'or ', 'to be ', 'to have ', 'not ', 'one ')):
                continue
            group = category(tags, en)
            if not group or group == 'phrase' and ' ' not in en:
                continue
            matches = c_en.get(en, ())
            corroborated = shared.get((ja, en), set())
            in_example = re.search(r'\b' + re.escape(en.removeprefix('to ')) + r's?\b', translation, re.I)
            for zh, position, literal in list(matches) + [(z, 1, True) for z in sorted(corroborated)]:
                if zh in reserved_zh or zh in STOP_ZH:
                    continue
                rank, tag = freq.get(zh, (0, ''))
                same = zh == ja or zh == ja.translate(variants)
                aligned = zh in corroborated
                overlaps = len(set(glosses) & c_zh.get(zh, set()))
                strong = same or aligned or overlaps > 1
                if level in (4, 5) and num != 1:
                    continue
                if not strong:
                    if not rank and (len(matches) > 1 or not literal or not in_example and index):
                        continue
                    if not in_example and ambiguity[en.removeprefix('to ')] > 5:
                        continue
                    if (num > 1 and index > 0) or (position >= 2 and index > 0):
                        continue
                    if len(matches) > 5 and not in_example and ambiguity[en.removeprefix('to ')] > 4:
                        continue
                    if len(matches) > 12 or ambiguity[en.removeprefix('to ')] > 9:
                        continue
                    if group == 'noun' and tag.startswith(('v', 'i', 'a', 'd', 'm', 'p', 'r', 'c', 'b', 'x', 'j')):
                        continue
                    if group in ('godan', 'ichidan', 'verb') and tag.startswith(('n', 'd', 'r')):
                        continue
                    if index + position > 4 or (not literal and position > 1):
                        continue
                score = (2 * priority + 2 * bool(level) + 3 * (num == 1) + 2 * (index == 0)
                         + 2 * (position == 0) + 5 * same + 9 * aligned + 3 * (overlaps > 1)
                         + 3 * (len(matches) == 1) + 4 * bool(in_example) + literal + (raw == en)
                         - index - position + .43 * math.log1p(rank) - .15 * len(c_zh.get(zh, ()))
                         - .035 * len(sentence))
                reason = 'synset' if aligned else 'variants' if same else 'multiple' if overlaps > 1 else 'gloss'
                yield (score, eid, num, ja, kana, level, group, en, zh, tid, sentence, author, reason)


def example_blocks(result, curated, size):
    # Restrict substring searches to the few blocks containing the word.
    # Keep the exact sentence selection, order and credit in the reader.
    lessons = [e['ja'] for e in curated]
    forms = [r[2] for r in result] + lessons
    hits = {ja: [] for ja in forms if len(ja) >= 2}
    widths = {len(ja) for ja in hits}
    for index, entry in enumerate(result):
        sentence = entry[9]
        block = index // size
        for n in widths:
            for i in range(len(sentence) - n + 1):
                pages = hits.get(sentence[i:i + n])
                if pages is not None and (not pages or pages[-1] != block):
                    pages.append(block)
    return [hits.get(r[2]) for r in result], {ja: hits[ja] for ja in lessons if ja in hits}


def write_data(result, curated=()):
    # Matching needs only stable IDs and source spellings. Index the richer
    # fields by position so opening one passage decodes just its own blocks.
    def pack(values):
        payload = json.dumps(values, ensure_ascii=False, separators=(',', ':')).encode('utf8')
        return base64.b64encode(zlib.compress(payload, 9)).decode('ascii')

    directory = pack({
        'ids': [f'jm-{row[0]}-{row[1]}' for row in result],
        'en': [row[6] for row in result],
        'zh': [row[7] for row in result],
        'level': [row[4] for row in result],
        'group': [row[5] for row in result],
    })
    size = 512
    lines = [
        '// Generated by lexicon/build.py. See lexicon/NOTICE.txt for attribution and licensing.',
        f"export const directory = '{directory}'",
        f'export const blockSize = {size}',
    ]
    # Keep search fields separate from the longer examples and their credits.
    for name, columns in [
        ('words', {'ja': 2, 'kana': 3, 'confidence': 11}),
        ('examples', {'id': 8, 'text': 9, 'author': 10}),
    ]:
        lines.append(f'export const {name}: string[] = [')
        for start in range(0, len(result), size):
            block = result[start:start + size]
            data = {key: [row[col] for row in block] for key, col in columns.items()}
            lines.append(f"  '{pack(data)}',")
        lines.append(']')
    by_word, by_lesson = example_blocks(result, curated, size)
    lines.append(f"export const lessonExamples = '{pack(by_lesson)}'")
    lines.append('export const wordExamples: string[] = [')
    for start in range(0, len(result), size):
        lines.append(f"  '{pack(by_word[start:start + size])}',")
    lines.append(']')
    (HERE / 'data.ts').write_text('\n'.join(lines) + '\n', encoding='utf8')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--refresh', action='store_true', help='Use newer snapshots and update digests')
    parser.add_argument('--count', default=10020, type=int)
    args = parser.parse_args()
    fetch(args.refresh)
    # Permit bootstrapping a checkout without a previous generated module.
    if not (HERE / 'data.ts').exists():
        write_data([])
    curated = json.loads(subprocess.check_output([
        'node', '--import', 'tsx', '--input-type=module', '-e',
        "import {handwritten} from './src/dictionary.ts'; console.log(JSON.stringify(handwritten))"
    ], cwd=ROOT))
    used = set()
    result = []
    reasons = Counter()
    for score, eid, num, ja, kana, level, group, en, zh, tid, sentence, author, confidence in sorted(
            ranked_candidates(curated), reverse=True):
        keys = {eid, en, zh, ja}
        if used.intersection(keys):
            continue
        used.update(keys)
        reasons[confidence] += 1
        result.append([int(eid), num, ja, kana, level or 0, group, en, zh, int(tid), sentence, author, confidence])
        if len(result) == args.count:
            break
    print('Entries:', len(result), 'levels:', Counter(r[4] for r in result), 'evidence:', reasons)
    print('Minimum score:', score)
    (CACHE / 'results.json').write_text(json.dumps(result, ensure_ascii=False), encoding='utf8')
    if len(result) < 9700:
        raise ValueError('Unusually low coverage. Check source changes.')
    write_data(result, curated)


if __name__ == '__main__':
    main()

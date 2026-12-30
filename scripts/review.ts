// Generate a self-contained, bilingual reviewer form. Keep the reference
// translations and blocked senses out of the delivered HTML altogether.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { corpusVersion, trials, skipCases } from '../src/pilot'
import { initialState } from '../src/types'
import { sample } from '../src/engine'
import { samples } from '../src/stories'

const prompts = [
  ...trials.map(({ id, lang, text }) => ({ id, lang, text })),
  ...skipCases.map(([lang, text], i) => ({ id: 'S' + (i + 1), lang, text })),
]
const example = samples.zh.find(({ id }) => id === 'train')!
// Interleave ordinary and ambiguous examples without exposing their categories.
const deck = [
  { id: 'SPEC', lang: example.lang, text: example.text },
  ...prompts.map((_, i) => prompts[(37 * i) % prompts.length]),
].map(({ id, lang, text }) => ({
  id,
  lang,
  text,
  marks: sample(text, lang, initialState.prefs, initialState, { seed: id, now: 0 }).map(
    ({ start, end, entry: e }) => ({
      start,
      end,
      ja: e.ja,
      kana: e.kana,
      meaning: e.meaning[lang],
      note: e.note[lang],
      example: e.example,
      credit: e.exampleCredit,
    }),
  ),
}))
const logo = await readFile('public/icon.svg', 'utf8')
const version = JSON.parse(await readFile('package.json', 'utf8')).version
const out = 'artifacts/Yomu-language-review.html'
await mkdir('artifacts', { recursive: true })
await writeFile(
  out,
  `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>Yomu · Language review / 語言審閱</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f6fb;color:#1d2d48;font:15px/1.55 system-ui,sans-serif;--blue:#245bc9;--line:#d7dfed;--gray:#51627e}
header{background:white;border-bottom:1px solid var(--line)}main,header>div{width:min(1040px,93%);margin:auto}
header>div,nav,.row,footer,summary{display:flex;gap:12px;align-items:center;flex-wrap:wrap}header>div{padding:15px 0}
svg{width:35px;display:block}.brand{font:bold 26px Georgia;margin-right:auto}button,select,label{font:inherit;color:inherit;cursor:pointer}
button,select{font-size:14px;font-weight:600;border:1px solid var(--line);border-radius:9px;padding:9px 14px;background:white;min-height:42px}
button:enabled:hover,select:hover,label:hover{border-color:var(--blue)}button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:3px solid #ec714c;outline-offset:3px}.primary{border-color:var(--blue);background:var(--blue);color:white}.primary:hover:enabled{background:#1646a7}
h1,h2,p,dl,dd{margin:0}h1{font-size:clamp(24px,4vw,32px);letter-spacing:-.03em;margin-top:22px}h2{font-size:19px}
p,small,dt,footer{color:var(--gray)}small,dt,footer{font-size:13px}nav{justify-content:space-between;margin:18px 0 12px}
#filters{gap:4px}#filters button{border-color:transparent;background:transparent}#filters [aria-pressed=true]{background:#e3ecff;color:#174ba7}
#pick{width:146px}progress{display:block;width:100%;height:6px;accent-color:var(--blue);border:none;overflow:hidden;border-radius:4px;background:#dfe6f3}
progress::-webkit-progress-bar{background:#dfe6f3}progress::-webkit-progress-value{background:var(--blue)}
.grid{display:grid;grid-template-columns:1.25fr 1fr;gap:18px;margin:16px 0}
article,aside,section{background:white;border:1px solid #dfe5f0;border-radius:18px;padding:clamp(18px,3vw,28px);box-shadow:0 5px 18px #1d386006}
article small{font-weight:600}#source,#result{font:clamp(19px,2.2vw,25px)/1.65 Georgia,serif;overflow-wrap:anywhere;margin:6px 0 20px}
#result{margin-bottom:12px}mark{background:#e7efff;border-radius:5px;color:#174eb8;border-bottom:2px solid #497ee3;padding:1px 2px;font-weight:600}
hr{border:0;border-top:1px solid #e4e8f1;margin:18px 0}.gloss{padding:16px 18px;border-radius:12px;background:#f5f8fe;margin-top:16px}
.gloss b{font-size:20px}.gloss span{color:var(--blue);margin-left:10px}.gloss p{margin-top:6px}summary{cursor:pointer;color:var(--blue);font-weight:600;font-size:14px;margin-top:12px;display:list-item}
label{display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid transparent;border-radius:9px;font-size:14px;min-height:40px}
label:has(:checked){background:#eef4ff;color:#1648ab;border-color:#9ebbf7}input{width:17px;height:17px;accent-color:var(--blue);margin:0}
#choices{margin:12px 0;display:grid;grid-template-columns:1.25fr 1fr;gap:6px}#choices label{border-color:var(--line);font-weight:600}#flags{margin-top:5px}
.ends{justify-content:space-between}section{padding:16px 22px}dl{display:flex;flex-wrap:wrap;gap:14px;justify-content:space-between;margin-top:9px}
dd{font-size:20px;font-weight:650;font-variant-numeric:tabular-nums}footer{margin:14px 0 28px}
@media(max-width:750px){.grid{grid-template-columns:1fr;gap:12px}header>div,nav,.row{gap:7px}.brand{font-size:22px}svg{width:27px}
button,select,#filters button{font-size:13px;padding:8px 10px}#filters{gap:0}dl>div{flex:1 0 26%}main{width:95%}h1{margin-top:14px}}
</style></head><body>
<header><div><div aria-hidden="true">${logo}</div><b class="brand">Yomu</b><button id="ui"></button><button id="export" class="primary" disabled></button></div></header>
<main>
<h1 id="title"></h1><p id="intro"></p>
<nav><div id="filters" class="row"></div><div class="row"><button id="prev">←</button><select id="pick"></select><button id="next">→</button></div></nav>
<progress></progress>
<div class="grid">
<article><small id="original"></small><div id="source"></div><hr><small id="overlay"></small><div id="result"></div><div id="notes"></div></article>
<aside><div class="row ends"><h2 id="question"></h2><small id="state" role="status"></small></div>
<div id="choices"></div><small id="instruction"></small><div id="flags"></div>
<hr><div class="row ends"><button id="clear"></button><button id="advance" class="primary"></button></div></aside>
</div>
<section><div class="row ends"><h2 id="score"></h2><small id="done"></small></div><dl></dl></section>
<footer id="privacy"></footer>
</main>
<script id="deck" type="application/json">${JSON.stringify(deck).replaceAll('<', '\\u003c')}</script>
<script>
'use strict'
const $=id=>document.getElementById(id),deck=JSON.parse($('deck').textContent)
const votes=new Map(), labels={
  useful:['Useful','有幫助'],keep:['Keep original','保留原文恰當'],unsure:['Unsure','不確定'],
  meaning:['Meaning or tense is wrong','意思或時態有誤'],reading:['Kana reading is wrong','假名讀音有誤'],
  phrasing:['Phrasing feels unnatural','日文用語不自然'],skip:['Better left unchanged','應保留原文'],missed:['Missed a useful replacement','漏掉適合替換的詞句']
}
const issues=['meaning','reading','phrasing','skip','missed']
let zh=false, filter='all', index=0, rows=deck
const t=(en,tw)=>zh?tw:en
function node(tag,text,parent,lang){
 const el=document.createElement(tag);el.textContent=text;if(lang)el.lang=lang;parent.append(el);return el
}
function stats(group){
 const ratings=group.map(p=>votes.get(p.id)).filter(Boolean)
 const counts={total:group.length,rated:ratings.length}
 for(const code of ['useful','keep','issues','unsure'])counts[code]=ratings.filter(r=>r.verdict===code).length
 for(const code of issues)counts[code]=ratings.filter(r=>r.issues.includes(code)).length
 return counts
}
function score(){
 const counts=stats(rows),rating=votes.get(rows[index].id)
 const bar=document.querySelector('progress');bar.max=counts.total;bar.value=counts.rated
 const done=counts.rated+' / '+counts.total+t(' reviewed',' 已審閱')
 bar.setAttribute('aria-label',done);$('done').textContent=done
 $('state').textContent=rating?t('Rated','已評分'):t('Unrated','未評分')
 $('clear').disabled=!rating;$('advance').disabled=counts.rated===counts.total
 $('export').disabled=!votes.size;$('export').textContent=t('Export JSON','匯出 JSON')+' ('+votes.size+')'
 for(const input of document.querySelectorAll('input'))input.checked=!!rating && (rating.verdict===input.value||rating.issues.includes(input.value))
 Array.from($('pick').options).forEach((option,i)=>option.textContent=(i+1)+' / '+rows.length+(votes.has(rows[i].id)?'  ✓':''))
 const dl=document.querySelector('dl');dl.replaceChildren()
 const names=zh?['有幫助','保留恰當','有問題','不確定','意思','讀音','用語','應略過','漏譯']:['Useful','Kept original','With issues','Unsure','Meaning','Reading','Phrasing','Skip','Missed']
 ;['useful','keep','issues','unsure',...issues].forEach((key,i)=>{
  const div=node('div','',dl);node('dt',names[i],div);node('dd',counts[key],div).id='count-'+key
 })
}
function control(code,flag){
 const label=node('label','',$(flag?'flags':'choices'))
 const input=node('input','',label);input.type=flag?'checkbox':'radio';input.value=code;input.name=flag?code:'verdict';input.autocomplete='off'
 label.append(t(...labels[code]))
 input.onchange=()=>{
  const id=rows[index].id
  const flags=Array.from(document.querySelectorAll('#flags input:checked'),box=>box.value)
  if(flag&&!flags.length)votes.delete(id)
  else votes.set(id,{verdict:flag?'issues':code,issues:flag?flags:[]})
  score()
 }
}
function show(){
 const {text,lang,marks}=rows[index],sourceLang=lang==='en'?'en':'zh-Hant'
 $('prev').disabled=!index;$('next').disabled=index===rows.length-1;$('pick').selectedIndex=index
 $('original').textContent=t('Original','原文')+'  ·  '+(lang==='en'?'English':'繁體中文')
 $('source').textContent=text;$('source').lang=$('result').lang=sourceLang
 for(const id of ['result','notes','choices','flags'])$(id).replaceChildren()
 let at=0
 for(const m of marks){
  $('result').append(text.slice(at,m.start));node('mark',m.ja,$('result'),'ja');at=m.end
  const div=node('div','',$('notes'));div.className='gloss'
  node('b',m.ja,div,'ja');node('span',m.kana,div,'ja');node('p',text.slice(m.start,m.end)+' → '+m.meaning,div,sourceLang)
  const info=node('details','',div);node('summary',t('Usage and example','用法與例句'),info)
  node('p',m.note,info,sourceLang);node('p',m.example,info,'ja');if(m.credit)node('small',m.credit,info)
 }
 $('result').append(text.slice(at))
 if(!marks.length)node('p',t('The overlay kept this passage unchanged.','這段文字沒有替換。'),$('notes'))
 control(marks.length?'useful':'keep',false);control('unsure',false)
 for(const code of marks.length?issues:['missed'])control(code,true)
 score()
}
function draw(){
 document.documentElement.lang=zh?'zh-Hant':'en';$('ui').textContent=t('繁體中文','English')
 $('title').textContent=t('Language review','語言審閱')
 $('intro').textContent=t('Compare the original and the dictionary overlay. Judge only the change you see. Leaving text unchanged can be a good choice.','比較原文與詞典替換的結果。請根據實際顯示的內容評分。有時保留原文更適合。')
 $('filters').replaceChildren()
 for(const [key,name] of [['all',t('All','全部')],['en','English'],['zh','繁體中文']]){
  const group=deck.filter(r=>key==='all'||r.lang===key)
  const b=node('button',name+' · '+group.length,$('filters'));b.dataset.lang=key;b.setAttribute('aria-pressed',key===filter)
  b.onclick=()=>{filter=key;rows=group;index=Math.max(0,rows.findIndex(r=>!votes.has(r.id)));draw()}
 }
 $('pick').replaceChildren(...rows.map(()=>new Option()))
 for(const [key,en,tw] of [['prev','Previous','上一題'],['next','Next','下一題'],['pick','Review item','審閱題號']])$(key).setAttribute('aria-label',t(en,tw))
 $('overlay').textContent=t('With Yomu','替換後');$('question').textContent=t('Your assessment','你的評價')
 $('instruction').textContent=t('Or select every issue you notice','或勾選所有發現的問題')
 $('clear').textContent=t('Clear rating','清除評分');$('advance').textContent=t('Next unrated →','下一個未評項目 →')
 $('score').textContent=t('Results in this view','目前範圍的結果')
 $('privacy').textContent=t('Counts can overlap. Ratings stay in memory only. Before closing or reloading, export all rated items as an anonymous JSON file. Nothing is uploaded.','各問題可重複計數。評分僅保留在記憶體中。關閉或重新載入前，請將所有已評項目匯出為匿名 JSON 檔案。資料不會上傳。')
 show()
}
$('ui').onclick=()=>{zh=!zh;draw()}
function move(i){index=i;show();$('original').scrollIntoView({block:'nearest'})}
$('prev').onclick=()=>move(index-1);$('next').onclick=()=>move(index+1);$('pick').onchange=()=>move($('pick').selectedIndex)
$('advance').onclick=()=>{
 for(let n=1;n<=rows.length;n++){const i=(index+n)%rows.length;if(!votes.has(rows[i].id))return move(i)}
}
$('clear').onclick=()=>{votes.delete(rows[index].id);score()}
$('export').onclick=()=>{
 const counts={all:stats(deck),en:stats(deck.filter(p=>p.lang==='en')),zh:stats(deck.filter(p=>p.lang==='zh'))}
 const ratings=deck.filter(p=>votes.has(p.id)).map(p=>({id:p.id,lang:p.lang,...votes.get(p.id)}))
 const json=JSON.stringify({schema:1,corpus:${JSON.stringify(corpusVersion)},version:${JSON.stringify(version)},counts,ratings},null,2)
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([json],{type:'application/json'}));a.download='Yomu-ratings.json'
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
draw()
</script></body></html>`,
)
console.log('Generated', out, deck.length, 'prompts')

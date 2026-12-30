import {dayISO,validDate,numeric,cents,sharesFor} from './ledger.mjs';

const topics=[
  [/育兒|寶寶|小孩|嬰幼兒/,/尿布|奶粉|奶瓶|寶寶|嬰兒|推車|汽座|背巾|成長椅|新生兒|副食品|托嬰/],
  [/房屋|居家|住家|住宅|住房|房租/,/房租|租金|房貸|水電|瓦斯|管理費|裝潢|防水|地板|修繕|家具/],
  [/飲食|伙食|餐飲|吃飯|食品/,/早餐|午餐|晚餐|宵夜|吃飯|便當|牛肉麵|外送|咖啡|飲料|火鍋|餐費|早午餐|食材|水果|買菜/],
  [/醫療|產檢|健康/,/看診|疫苗|醫院|產檢|掛號|健檢|藥費/],
  [/交通|車費/,/捷運|車票|加油|停車|高鐵|計程車|公車/],
  [/旅遊|旅行/,/機票|住宿|飯店/],
  [/寵物|貓狗/,/貓砂|飼料|獸醫/]
];
export function inferProject(item,projects,history=[]) {
  if(!item) return null;
  const used=new Set(history.filter(r=>r.item===item && r.projectId).map(r=>r.projectId));
  if(used.size===1) return projects.find(p=>used.has(p.id))||null;
  const hits=projects.filter(p=>topics.some(([title,keyword])=>title.test(p.name)&&keyword.test(item)));
  return hits.length===1?hits[0]:null;
}
const digits='零一二三四五六七八九';
function chinese(s) {
  s=s.replaceAll('兩','二').replaceAll('〇','零');
  if(!/[十百千萬]/.test(s))return [...s].map(c=>digits.indexOf(c)).join('');
  let total=0,block=0,n=0;
  for(const c of s) {
    if(c==='萬') {total+=(block+n||1)*10000;block=n=0;}
    else if(digits.includes(c)) n=digits.indexOf(c);
    else {block+=(n||1)*({十:10,百:100,千:1000}[c]);n=0;}
  }
  return String(total+block+n);
}
function dateFrom(s,today) {
  const match=s.match(/(?:(\d{4})[年/-])?(\d{1,2})[月/-](\d{1,2})[號日]?|前天|昨天|昨日|今天|今日|上(?:個)?(?:星期|禮拜|週|周)([一二三四五六日天])/);
  if(!match)return {date:today,s};
  const [raw,y,m,d,weekday]=match;
  const dt=new Date(today+'T00:00Z');
  if(m) dt.setUTCFullYear(Number(y||today.slice(0,4)),Number(m)-1,Number(d));
  else {
    const offset=weekday?7+(dt.getUTCDay()+6)%7-'一二三四五六日'.indexOf(weekday.replace('天','日')):raw==='前天'?2:/^昨/.test(raw)?1:0;
    dt.setUTCDate(dt.getUTCDate()-offset);
  }
  const date=dt.toISOString().slice(0,10);
  if(!validDate(date) || (m && (dt.getUTCMonth()+1!==+m||dt.getUTCDate()!==+d))) throw Error('日期無效，請檢查月份與日。');
  return {date,s:s.replace(raw,' ')};
}
const escapeRX=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
export function parseEntry(text,{people,me='',projects=[],history=[],today=dayISO()}) {
  const warnings=[];
  let s=text.normalize('NFKC').trim().replace(/(\d),(?=\d{3}(?!\d))/g,'$1');
  if(!s) throw Error('請輸入消費內容。');
  const extracted=dateFrom(s.replace(/昨晚|昨早/g,'昨天').replace(/今早|今晚/g,'今天'),today);
  s=extracted.s.replace(/[。！!？?]/g,'，').replace(/(?:早上|上午|中午|下午|晚上)/g,' ')
    .replace(/(?:塊錢|元整|元錢)/g,'元');
  const explicit=projects.filter(p=>s.includes(p.name.normalize('NFKC'))).sort((a,b)=>b.name.length-a.name.length)[0];
  if(explicit) s=s.replace(new RegExp('(?:算在|記在|算入|算|歸到|歸類到|分類為|專案是|專案|分類)?\\s*'+escapeRX(explicit.name.normalize('NFKC'))+'(?:專案|類別|費用)?'),' ');
  // Use tokens while interpreting numbers so member names like 小七 stay intact.
  const aliases=new Map(people.map((p,i)=>[p.normalize('NFKC'),i]));
  if(s.includes('我')&&!me&&!aliases.has('我')) throw Error('請先在「我是誰」選擇自己的名字，或把「我」換成姓名。');
  if(people.includes(me)) aliases.set('我',people.indexOf(me));
  s=s.replace(/[«»]/g,' ').replace(new RegExp([...aliases.keys()].sort((a,b)=>b.length-a.length).map(escapeRX).join('|'),'g'),m=>'«'+aliases.get(m)+'»');
  s=s.replace(/百分之\s*([零〇一二兩三四五六七八九十百千萬]+|\d+(?:\.\d+)?)/g,'$1%')
    .replace(/[零〇一二兩三四五六七八九十百千萬]+(?=\s*(?:元|塊|圓|%|成|比|:|分攤|購?買|[,，。]|$))/g,chinese)
    .replace(/(\d+)成/g,(_,n)=>Number(n)*10+'%').replace(/(?:新台幣|台幣|NT\$|\$)/gi,' ').replace(/\s+/g,' ');
  const selected=new Map();
  const split=(i,p)=>{if(selected.has(i))throw Error('同一位成員出現多個比例，請確認。');selected.set(i,Number(p));return ' ';};
  s=s.replace(/«(\d+)»\s*(?:跟|和|與|、)\s*«(\d+)»\s*(?:分攤比例|比例|分攤|按|各出)?\s*(\d+)\s*[:比]\s*(\d+)\s*(?:分攤)?/g,(_,i,j,a,b)=>{
    if(!numeric(a)||!numeric(b))throw Error('份數須大於零。');
    const ratios=sharesFor([i,j],[+a,+b]);
    return ratios.map(x=>split(x.person,x.percentage)).join('');
  });
  s=s.replace(/«(\d+)»\s*(?:負擔|分攤|占|出|付|分)?\s*(\d+(?:\.\d+)?)\s*%/g,(_,i,p)=>split(i,p));
  let equal=false;
  s=s.replace(/(?:由|給)?\s*((?:«\d+»\s*(?:和|跟|與|、|,|，|及)?\s*)+)(?:兩人|一起)?\s*(?:各付一半|各半|對半|平均分攤|平均拆分|平均分|平分|均分|分攤|各一半|一人一半)/g,(_,list)=>{
    const ids=[...list.matchAll(/«(\d+)»/g)].map(m=>m[1]);
    if(selected.size)throw Error('請選擇平均分攤或指定比例其中一種。');
    equal=true;
    for(const id of ids)selected.set(id,1);
    return ' ';
  });
  s=s.replace(/(?:大家|全部|全員|所有人|兩人)?(?:平均分攤|平均拆分|均分|平分|各付一半|各半|對半|一人一半)/g,()=>{
    if(selected.size)throw Error('同時出現比例與均分，請保留一種分攤方式。');
    equal=true;return ' ';
  });
  const payments=[];
  let total;
  s=s.replace(/(?:一共|總共|合計|總金額|總計|共)\s*(\d+(?:\.\d+)?)\s*[元圓塊]?/g,(_,v)=>{total=+v;return ' ';});
  s=s.replace(/«(\d+)»\s*(?:先|已|幫忙)?\s*(?:支付|付款|實付|付|出|墊付|墊|花費|花|刷卡|刷|買)(?:了)?\s*(\d+(?:\.\d+)?)\s*[元圓塊]?/g,(_,i,v)=>{payments.push({person:people[i],amount:+v});return ' ';});
  const possible=[...s.matchAll(/«(\d+)»/g)].map(m=>people[m[1]]);
  s=s.replace(/«\d+»/g,' ');
  if(/%/.test(s)) throw Error('請在比例前加上帳本成員姓名，例如「小明 60%、小華 40%」。');
  if(!payments.length) {
    const amount=s.match(/(\d+(?:\.\d+)?)\s*[元圓塊]/)||s.match(/\d+(?:\.\d+)?/);
    if(amount&&!total) {total=Number(amount[1]||amount[0]);s=s.replace(amount[0],' ');}
    if(possible.length===1&&total) payments.push({person:possible[0],amount:total});
    else warnings.push('請選擇付款人並核對實付金額');
  }
  if(new Set(payments.map(x=>x.person)).size!==payments.length) throw Error('付款人重複，請先合併同一人的金額。');
  if(payments.length) {
    const paid=payments.reduce((sum,p)=>sum+cents(p.amount),0)/100;
    if(total!=null&&paid!==total) throw Error('實付合計與總額不同，請檢查原句。');
    total=paid;
  }
  if(!numeric(total)) throw Error('沒有辨識到金額，請加上數字和「元」。');
  let item=s.replace(/(?:先|已)?(?:付款|付錢|支付|實付|付|花費|花了|刷卡|墊付)(?:了)?/g,' ')
    .replace(/(?:去|在)[^,，、]{1,12}?(?:買了?|購買)/g,' ')
    .replace(/(?:購買|買了?|吃了|分攤|負擔|項目是|品項是|記一筆)/g,' ')
    .replace(/^[\s,，、:和與跟的]+|[\s,，、:和與跟的]+$/g,'').replace(/\s+/g,' ').replace(/^吃(?=火鍋|午餐|早餐|晚餐|宵夜)/,'');
  if(!item&&explicit)item=explicit.name;
  if(!item)warnings.push('請補上項目');
  if(/\d+\s*[元塊]|[,，]/.test(item))warnings.push('可能有多筆內容，請逐筆確認');
  const project=explicit||inferProject(item,projects,history);
  const splits=equal?sharesFor(selected.size?[...selected.keys()].map(i=>people[i]):people):
    selected.size?[...selected].map(([i,percentage])=>({person:people[i],percentage})):project?.splits||sharesFor(people);
  if(!equal&&selected.size&&splits.reduce((a,x)=>a+cents(x.percentage),0)!==10000)warnings.push('請將分攤比例補到 100%');
  return {date:extracted.date,amount:total,item,projectId:project?.id||'',payments,splits,equal:equal||(!selected.size&&(project?.equal??true)),customSplit:equal||!!selected.size,warnings};
}

// 金額使用分，百分比使用萬分之一。餘數相同時依帳本內的順序分配。
export const cents = value => Math.round(Number(value)*100);
export const money = n => 'NT$' + (n/100).toLocaleString('zh-TW',{maximumFractionDigits:2});
export const pct = n => Number(Number(n).toFixed(2)) + '%';
export function numeric(value) {
  if (!['string','number'].includes(typeof value) || !/^(?:\d+\.?\d{0,2}|\.\d{1,2})$/.test(String(value).trim())) return NaN;
  const n = Number(value);
  return n <= 1e10 && n > 0 ? n : NaN;
}
export function dayISO(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(date);
}
export function validDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
}
export function dateISO(s) {
  return String(s).replaceAll('/','-').split('-').map(d=>d.padStart(2,'0')).join('-');
}
export function distribute(units, weights) {
  if (!weights.length) return [];
  const sum = weights.reduce((a,b)=>a+b,0);
  if (!Number.isSafeInteger(units) || units<0 || !Number.isSafeInteger(sum) || sum<=0 || weights.some(w=>w<0||!Number.isInteger(w))) throw Error('請確認分攤比例。');
  const parts = weights.map(w=>BigInt(units)*BigInt(w));
  const result = parts.map(n=>Number(n/BigInt(sum)));
  const remainder = parts.map((n,i)=>({i,rem:Number(n%BigInt(sum))})).sort((a,b)=>b.rem-a.rem);
  const extra = units-result.reduce((a,b)=>a+b,0);
  for (let j=0;j<extra;j++) result[remainder[j].i]++;
  return result;
}
export function sharesFor(people, weights=people.map(()=>1)) {
  const values = distribute(10000,weights);
  return people.map((person,i)=>({person,percentage:values[i]/100}));
}
export function costs(row) {
  return distribute(cents(row.amount),row.splits.map(x=>row.equal?1:cents(x.percentage)));
}
export function summary(rows, people) {
  const balances = new Map(people.map(person=>[person,{person,paid:0,owed:0}]));
  let total=0;
  for (const row of rows) {
    total+=cents(row.amount);
    row.payments.forEach(x=>balances.get(x.person).paid+=cents(x.amount));
    const amounts=costs(row);
    row.splits.forEach((x,i)=>balances.get(x.person).owed+=amounts[i]);
  }
  return {total, balances:[...balances.values()].map(x=>({...x,net:x.paid-x.owed}))};
}
export function checkAllocations(list,people,key,total) {
  const payment=key==='amount';
  if (!list?.length) return payment?'請至少勾選一位付款人。':'請至少勾選一位分攤成員。';
  if (new Set(list.map(x=>x.person)).size!==list.length || list.some(x=>!people.includes(x.person))) return '成員重複或不在帳本中。';
  if (list.some(x=>!numeric(x[key]))) return payment?'請填寫每位付款人的實付金額，最多兩位小數。':'請填入大於零的比例，最多兩位小數。';
  if (list.reduce((n,x)=>n+cents(x[key]),0)!==total) return payment?'實付合計須等於總金額。':'分攤比例合計須為 100%。';
  return '';
}
export function asExpense(x) {
  const payments=(x.payments?.length?x.payments:x.payers?.length?x.payers:[{person:x.payer,amount:x.amount}])
    .map(p=>({person:p.person??p.name,amount:Number(p.amount)}));
  const shares = x.splits?.length ? x.splits : x.shares?.length ? x.shares : null;
  const splits=shares ? sharesFor(shares.map(s=>s.person??s.name),shares.map(s=>Math.round(1e6*(s.percentage??s.percent)))) : sharesFor(x.people);
  return {...x,payments,splits,amount:Number(x.amount),equal:x.equal??!shares,projectId:x.projectId||'',date:dateISO(x.date),revision:x.revision??0};
}
export function csvText(rows, projects) {
  const name=id=>projects.find(p=>p.id===id)?.name||'未分類';
  function quote(val) {
    let s=String(val??'');
    if (/^\s*[=+@-]/.test(s)) s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  }
  return '\uFEFF'+[['日期','項目','付款人（實付）','分攤成員（比例）','備註','總金額','專案','分攤方式','分攤金額'],...rows.map(x=>{
    const due=costs(x);
    return [x.date,x.item,x.payments.map(p=>p.person+' '+p.amount).join('、'),x.splits.map(s=>s.person+' '+s.percentage.toFixed(2)+'%').join('、'),x.note,x.amount,name(x.projectId),x.equal?'平均':'自訂',x.splits.map((s,i)=>s.person+' '+(due[i]/100)).join('、')];
  })].map(row=>row.map(quote).join(',')).join('\r\n');
}

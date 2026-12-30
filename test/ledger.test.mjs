import {test} from 'node:test';
import assert from 'node:assert/strict';
import {database} from './local-db.mjs';
import {sharesFor,asExpense,costs,summary,csvText,checkAllocations} from '../ledger.mjs';
import {parseEntry} from '../quick.mjs';
const people=['小明','小華','阿玉'];
const opts={people,me:'小華',today:'2026-10-05',projects:[{name:'育兒',id:'baby',equal:false,splits:sharesFor(people.slice(0,2),[6,4])},{name:'飲食',id:'food',equal:true,splits:sharesFor(people)}]};
const parse=text=>parseEntry(text,opts);
test('辨識日期、付款、中文數字、專案預設、覆寫',()=>{
  const x=parse('昨天我去全聯買了八百五十元的奶粉');
  assert.deepEqual([x.date,x.item,x.amount,x.projectId,x.payments[0].person,x.splits[0].percentage],['2026-10-04','奶粉',850,'baby','小華',60]);
  assert.equal(parse('上週五小明付了 1,200 元買尿布').date,'2026-10-02');
  assert.equal(parse('小明付了1200元買尿布，算在育兒費用，我跟小明各付一半').splits[0].percentage,50);
  assert.throws(()=>parse('2月30日小明付了100元買奶粉'));
  assert.throws(()=>parseEntry('我付200元買午餐',{people}));
  assert.throws(()=>parse('小明付100元，小華付200元，合計400元'));
  assert.throws(()=>parse('只有文字'));
});
test('保留品名、口語金額、兩人份數，阻止矛盾分攤',()=>{
  assert.equal(parse('小明買了150元的花生醬').item,'花生醬');
  assert.equal(parse('我今天花了60塊買豆花').item,'豆花');
  assert.equal(parse('小明付了三百五十塊錢買早餐').item,'早餐');
  const p=parse('昨晚小明付500元吃火鍋，小明和小華六比四分攤');
  assert.equal(p.date,'2026-10-04');
  assert.equal(p.item,'火鍋');
  assert.deepEqual(costs(p),[30000,20000]);
  assert.equal(parse('我付500元買奶粉，一人一半').equal,true);
  assert.throws(()=>parse('我付500元買奶粉，小明50%、小華50%，大家平分'));
});
test('多人付款與分攤可以由不同成員負責',()=>{
  const row=parse('昨天小明付600元、小華付400元買晚餐，小明三成、阿玉七成');
  assert.equal(row.item,'晚餐');
  assert.equal(row.projectId,'food');
  assert.deepEqual(summary([row],people).balances.map(x=>x.net),[30000,40000,-70000]);
  assert.equal(parse('小華付110元買菜，小明百分之四十，小華百分之六十').splits[1].percentage,60);
  assert.ok(checkAllocations(row.payments,people,'amount',100001));
  assert.ok(checkAllocations([{person:'小明',percentage:99.99}],people,'percentage',10000));
});
test('分攤到分且總數一致，舊帳目及份數可載入',()=>{
  for(let n=1;n<=50;n++){
    const members=Array.from({length:n},(_,i)=>String(i));
    const row=asExpense({payer:'0',amount:15555.01,people:members,date:'2026/1/3'});
    assert.equal(row.date,'2026-01-03');
    assert.equal(Math.round(row.splits.reduce((s,v)=>s+v.percentage,0)*100),10000);
    const parts=costs(row);
    assert.ok(Math.max(...parts)-Math.min(...parts)<=1);
    assert.equal(summary([row],members).balances.reduce((a,b)=>a+b.net,0),0);
  }
  const old=asExpense({amount:100,payers:[{name:'小明',amount:100}],shares:[{name:'小明',percent:3},{name:'小華',percent:7}]});
  assert.deepEqual(costs(old),[3000,7000]);
  assert.match(csvText([{...old,item:'=1+1',note:'a,"b"'}],[]),/'=1\+1.*a,""b""/);
});
test('D1 migration、舊帳、專案、編輯、存取範圍及衝突',async()=>{
  const {sqlite,migrate,request}=database();
  const a=await request('/groups','POST',{name:'A',people});
  const b=await request('/groups','POST',{name:'B',people});
  const call=(path,method,data,g=a)=>request('/groups/'+g.group.id+path,method,data,g.key);
  sqlite.prepare("INSERT INTO expenses(id,group_id,payer,item,amount,people_json,created_at) VALUES ('legacy',?,'小華','車票',100,?,'2026-09-02T18:00:00Z')").run(a.group.id,JSON.stringify(people));
  migrate();
  const initial=await call('');
  assert.equal(initial.expenses[0].projectId,'');
  assert.equal(initial.expenses[0].date,'2026-09-02');
  assert.equal(initial.expenses[0].equal,true);
  assert.equal((await request('/groups/'+a.group.id,'GET',undefined,b.key)).status,403);
  const config={...opts.projects[0],budget:10000,color:'#098370',icon:'🍼'};
  const {project:p}=await call('/projects','POST',config);
  assert.ok(p.id);
  assert.equal((await call('/projects','POST',config)).status,409);
  assert.equal((await call('/projects/'+p.id,'PUT',{...p,budget:11000})).project.revision,1);
  assert.equal((await call('/projects/'+p.id,'PUT',p)).status,409);
  const item={...parse('小明付100元、小華付50元買尿布'),projectId:p.id};
  assert.equal((await call('/expenses','POST',item,b)).status,400);
  for(const changes of [{amount:150.01},{date:'2026-02-29'},{payments:[{person:'外人',amount:150}]},{splits:[{person:'小明',percentage:101}]},{equal:true},{splits:[{person:'小明',percentage:60},{person:'小明',percentage:40}]}]){
    assert.equal((await call('/expenses','POST',{...item,...changes})).status,400);
  }
  const {expense:r}=await call('/expenses','POST',item);
  assert.deepEqual(r.payments,item.payments);
  assert.deepEqual(r.splits,item.splits);
  const update={...r,item:'餐費',projectId:'',date:'2026-12-12'};
  assert.equal((await call('/expenses/'+r.id,'PUT',update,b)).status,409);
  assert.equal((await call('/expenses/'+r.id,'PUT',update)).expense.revision,1);
  assert.equal((await call('/expenses/'+r.id,'PUT',update)).status,409);
  const saved=await call('');
  assert.equal(saved.projects[0].budget,11000);
  assert.equal(saved.expenses.find(x=>x.id===r.id).item,'餐費');
  assert.equal(saved.expenses.length,2);
  await call('/expenses/'+r.id,'DELETE');
  assert.equal((await call('')).expenses.length,1);
  sqlite.close();
});

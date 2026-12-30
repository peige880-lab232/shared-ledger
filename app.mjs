import {cents,money,pct,numeric,dayISO,validDate,sharesFor,costs,summary,checkAllocations,asExpense,csvText} from './ledger.mjs';
import {parseEntry} from './quick.mjs';

const api='https://shared-ledger-api.peige880.workers.dev';
const demo=null;
const $=s=>document.querySelector(s);
const all=s=>Array.from(document.querySelectorAll(s));
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const option=(v,t)=>'<option value="'+esc(v)+'">'+esc(t)+'</option>';
let group, rows=[], projects=[], editing=null, modifying=null, toastTimer, speech, busy=false, customSplit=false;
const projectById=id=>projects.find(p=>p.id===id);
const projectText=p=>p?p.icon+' '+p.name:'未分類';
const selectedProject=()=>projectById($('#project').value);
const path=()=>'/groups/'+encodeURIComponent(group.id);
const today=()=>dayISO();
const sum=(entries,key)=>entries.reduce((n,x)=>n+(cents(x[key])||0),0);
const notify=message=>{
  window.clearTimeout(toastTimer);
  $('#toast').hidden=false;
  $('#toast').textContent=message;
  toastTimer=window.setTimeout(()=>$('#toast').hidden=true,3500);
};
async function request(route,method='GET',body) {
  if (demo) throw Error('本機試算不連線到共享帳本。');
  const headers={'Content-Type':'application/json'};
  if(group?.key) headers['X-Group-Key']=group.key;
  const response=await fetch(api+route,{method,headers,body:body?JSON.stringify(body):undefined});
  const data=await response.json();
  if(!response.ok) throw Error(data.error||'操作失敗，請重試。');
  return data;
}
function changeTab(tab) {
  if(tab!=='add') stopVoice();
  for(const b of all('nav button')) {
    const active=b.dataset.tab===tab;
    $( '#'+b.dataset.tab ).hidden=!active;
    b.classList.toggle('on',active);
    b.setAttribute('aria-pressed',String(active));
  }
  if(tab==='list') draw();
  if(tab==='projects') drawProjects();
}
all('nav button').forEach(b=>b.onclick=()=>changeTab(b.dataset.tab));
function fillProjectOptions() {
  const values=option('','未分類')+projects.map(p=>option(p.id,projectText(p))).join('');
  for(const id of ['#project','#filter']) {
    const el=$(id),before=el.value;
    el.innerHTML=(id==='#filter'?option('*','全部專案'):'')+values;
    if(before && [...el.options].some(o=>o.value===before)) el.value=before;
  }
}
function fillMonths() {
  const select=$('#month'),before=select.value;
  const months=[...new Set(rows.map(r=>r.date.slice(0,7)))].sort().reverse();
  select.innerHTML=option('','所有月份')+months.map(m=>option(m,m.replace('-',' 年 ')+' 月')).join('');
  if(months.includes(before))select.value=before;
}
function viewRows() {
  return rows.filter(r=>($('#filter').value==='*'||r.projectId===$('#filter').value) && r.date.startsWith($('#month').value))
    .sort((a,b)=>b.date.localeCompare(a.date));
}
function draw() {
  const filtered=viewRows();
  const {total,balances}=summary(filtered,group.people);
  const label=$('#filter').value==='*'?'全部專案':projectText(projectById($('#filter').value));
  const month=$('#month').value||'所有月份';
  $('#tableTitle').textContent=label==='全部專案'?'全部帳目':label;
  $('#total').textContent=filtered.length+' 筆 · '+money(total);
  $('#summary').innerHTML='<div><small>'+esc(label)+' ・ '+esc(month)+'</small><div class="big">'+money(total)+'</div></div><div>'+
    balances.map(b=>`<div class="person"><div><b>${esc(b.person)}</b><br><small>實付 ${money(b.paid)}　應分攤 ${money(b.owed)}</small></div><strong class="${b.net<0?'due':''}">${b.net===0?'已平衡':(b.net>0?'多付 ':'少付 ')+money(Math.abs(b.net))}</strong></div>`).join('')+'</div>';
  $('#download').disabled=filtered.length===0;
  $('#rows').innerHTML=filtered.length?`<table><thead><tr><th>日期</th><th>項目</th><th>金額</th><th>專案</th><th>付款人與實付</th><th>成員與分攤</th><th>備註</th><th>操作</th></tr></thead><tbody>${filtered.map(r=>{
    const due=costs(r);
    return `<tr><td>${esc(r.date)}</td><td class="text">${esc(r.item)}</td><td><b>${money(cents(r.amount))}</b></td>
      <td>${esc(projectText(projectById(r.projectId)))}</td><td>${r.payments.map(p=>`<span class="chip paid">${esc(p.person)}　${money(cents(p.amount))}</span>`).join('')}</td>
      <td>${r.splits.map((s,i)=>`<span class="chip">${esc(s.person)}　${r.equal?'均分':pct(s.percentage)} · ${money(due[i])}</span>`).join('')}</td>
      <td class="text">${esc(r.note||'—')}</td><td><div class="actions"><button class="outline small" data-edit="${esc(r.id)}">編輯</button><button class="quiet small danger" data-delete="${esc(r.id)}">刪除</button></div></td></tr>`;
  }).join('')}</tbody></table>`:'<p class="hint">這個範圍還沒有花費。</p>';
}
$('#filter').onchange=$('#month').onchange=draw;
$('#download').onclick=()=>{
  const blob=new Blob([csvText(viewRows(),projects)],{type:'text/csv;charset=utf-8'});
  const link=document.createElement('a');
  link.download=[$('#tableTitle').textContent,group.name,$('#month').value].filter(Boolean).join('-').replace(/[\\/:*?"<>|]/g,'_')+'.csv';
  link.href=URL.createObjectURL(blob);
  link.click();
  window.setTimeout(()=>URL.revokeObjectURL(link.href),2000);
};
function drawProjects() {
  const month=today().slice(0,7);
  $('#projectList').innerHTML=[...projects,null].map(project=>{
    const id=project?.id||'';
    const records=rows.filter(r=>r.projectId===id);
    const monthly=sum(records.filter(r=>r.date.startsWith(month)),'amount');
    const budget=cents(project?.budget);
    return `<article class="card" style="--accent:${/^#[0-9a-f]{6}$/i.test(project?.color)?project.color:'#8aa39f'}">
      <div class="bar"><h3>${esc(projectText(project))}</h3>${project?`<button class="quiet" data-settings="${esc(id)}">設定</button>`:''}</div>
      <div><small>累計支出 · ${records.length} 筆</small><br><strong>${money(sum(records,'amount'))}</strong></div>
      <p class="${budget&&monthly>budget?'bad':''}">本月 ${money(monthly)}${budget?' ／ 預算 '+money(budget):''}</p>
      <p class="hint">${project ? project.splits.map(s=>esc(s.person)+(project.equal?'': ' '+pct(s.percentage))).join('、')+(project.equal?' 平均分攤':''):'沒有指定專案的舊帳目會保留在這裡。'}</p>
      <button class="outline" data-view="${esc(id)}">查看帳目與分攤</button>
    </article>`;
  }).join('');
}
$('#projectList').onclick=e=>{
  const b=e.target.closest('button');
  if(!b)return;
  if('settings' in b.dataset)openProject(projectById(b.dataset.settings));
  if('view' in b.dataset){$('#filter').value=b.dataset.view;$('#month').value='';changeTab('list');}
};

function allocator(id,output,modeContainer) {
  const box=$(id),paid=!modeContainer,key=paid?'amount':'percentage';
  const label=paid?'實付':id==='#defaults'?'預設分攤':'分攤';
  let mode=paid?'payments':'equal';
  const lines=()=>Array.from(box.children);
  const enabled=()=>lines().filter(r=>r.querySelector('input').checked);
  function render(entries,equal) {
    mode=paid?'payments':equal?'equal':'percent';
    box.innerHTML=group.people.map((person,i)=>{
      const entry=entries.find(v=>v.person===person);
      const description=esc(person);
      return `<div class="row" data-index="${i}"><label><input type="checkbox" aria-label="${label}成員 ${description}" ${entry?'checked':''}>${description}</label>
        <input aria-label="${description}的${label}${paid?'金額':'比例'}" inputmode="decimal" value="${esc(entry?.[key]??'')}" ${entry?'':'disabled'}><span></span></div>`;
    }).join('');
    refresh(true);
  }
  function get() {
    const values=enabled().map(r=>({person:group.people[Number(r.dataset.index)],[key]:numeric(r.children[1].value)}));
    if(mode==='ratio'&&values.length) {
      if(!values.every(x=>x.percentage))return values.map(x=>({...x,percentage:NaN}));
      return sharesFor(values.map(x=>x.person),values.map(x=>cents(x.percentage)));
    }
    return values;
  }
  function refresh(recalculate=false) {
    const active=enabled(),total=cents(numeric($('#amount').value));
    const even=sharesFor(active.map(r=>r.dataset.index));
    lines().forEach(r=>{
      const i=active.indexOf(r),n=r.children[1];
      n.disabled=i<0;
      n.readOnly=mode==='equal'||(paid&&active.length===1);
      if(i<0)n.value='';
      else if(mode==='equal')n.value=even[i].percentage;
      else if(paid&&recalculate&&active.length===1)n.value=total?total/100:'';
      r.lastElementChild.textContent=paid?'元':mode==='ratio'?'份':'%';
    });
    if(!paid)all(modeContainer+' button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));
    const list=get(),n=sum(list,key),err=checkAllocations(list,group.people,key,paid?total:10000);
    const message=paid?'實付 '+money(n)+(total?' ／ '+money(total):''):
      mode==='equal'?active.length+' 人平均分攤':mode==='ratio'?list.map(v=>v.person+' '+(v.percentage?pct(v.percentage):'—')).join('、'):'合計 '+(n/100)+'%';
    $(output).textContent=message;
    $(output).classList.toggle('bad',!!err&&(!paid||!!total));
    if(id==='#splits') {
      const due=!err&&total?costs({amount:total/100,splits:list,equal:mode==='equal'}):[];
      $('#splitAmounts').textContent=due.map((n,i)=>list[i].person+' '+money(n)).join('、');
    }
  }
  function markCustom(){if(id==='#splits')customSplit=true;}
  if(!paid) {
    $(modeContainer).className='modes';
    $(modeContainer).innerHTML=[['equal','平均'],['percent','百分比'],['ratio','按份數']].map(([v,t])=>`<button type="button" data-mode="${v}">${t}</button>`).join('');
    $(modeContainer).onclick=e=>{
      const m=e.target.dataset.mode;
      if(!m||mode===m)return;
      markCustom();
      const prev=get();
      if(m==='ratio')enabled().forEach(r=>r.children[1].value='1');
      if(m==='percent'&&mode==='ratio')enabled().forEach((r,i)=>r.children[1].value=prev[i].percentage||'');
      mode=m;refresh();
    };
  }
  box.onchange=e=>{if(e.target.type==='checkbox'){markCustom();refresh(true);}};
  box.oninput=e=>{if(e.target.type!=='checkbox'){markCustom();refresh();}};
  return {render,get,refresh,isEven:()=>mode==='equal'};
}
const payments=allocator('#payments','#payment-total');
const splits=allocator('#splits','#split-total','#splitModes');
const defaults=allocator('#defaults','#default-total','#defaultModes');
function applyProject() {
  const p=selectedProject();
  customSplit=false;
  splits.render(p?.splits||sharesFor(group.people),p?.equal??true);
  $('#useDefaults').hidden=true;
}
$('#apply').onclick=applyProject;
$('#amount').oninput=()=>{payments.refresh(true);splits.refresh();};
$('#project').onchange=()=>{
  if(editing||customSplit)$('#useDefaults').hidden=false;
  else applyProject();
};
$('#icon').innerHTML=['🍱','🏠','🍼','🛒','🚗','☕','💊','🐾','✈️','🎁','📚','📁'].map(i=>option(i,i)).join('');
function openProject(p=null) {
  modifying=p;
  $('#projectTitle').textContent=p?'專案設定':'建立專案';
  $('#projectName').value=p?.name||'';
  $('#icon').value=p?.icon||'📁';
  $('#color').value=p?.color||'#00766c';
  $('#budget').value=p?.budget||'';
  $('#projectError').textContent='';
  defaults.render(p?.splits||sharesFor(group.people),p?.equal??true);
  $('#editor').showModal();
}
$('#newProject').onclick=$('#create').onclick=()=>openProject();
$('#close').onclick=()=>$('#editor').close();
function localRecord(data,old) {
  return {...data,id:old?.id||crypto.randomUUID(),revision:old?old.revision+1:0};
}
$('#projectForm').onsubmit=async e=>{
  e.preventDefault();
  const save=$('#projectForm button[type=submit]');
  if(save.disabled)return;
  const name=$('#projectName').value.trim(),item={name,icon:$('#icon').value,color:$('#color').value,budget:$('#budget').value?numeric($('#budget').value):null,splits:defaults.get(),equal:defaults.isEven(),revision:modifying?.revision};
  try {
    if(!name||['未分類','全部專案'].includes(name)||projects.some(p=>p.id!==modifying?.id&&p.name.toLowerCase()===name.toLowerCase()))throw Error('請輸入尚未使用的專案名稱。');
    if(Number.isNaN(item.budget))throw Error('預算請填正數或留空。');
    const err=checkAllocations(item.splits,group.people,'percentage',10000);
    if(err)throw Error(err);
    save.disabled=true;
    const p=demo?localRecord(item,modifying):(await request(path()+'/projects'+(modifying?'/'+modifying.id:''),modifying?'PUT':'POST',item)).project;
    if(modifying)projects=projects.map(x=>x.id===p.id?p:x);
    else projects.push(p);
    fillProjectOptions();
    if(!modifying&&!$('#add').hidden){
      $('#project').value=p.id;
      $('#project').onchange();
    }
    drawProjects();
    $('#editor').close();
    notify('已儲存「'+p.name+'」');
  }catch(err){$('#projectError').textContent=err.message;}
  finally{save.disabled=false;}
};
function formData(expense) {
  stopVoice();
  editing=expense?.id?expense:null;
  $('#expenseTitle').textContent=editing?'編輯花費':'花費明細';
  $('#save').textContent=editing?'儲存修改':'確認新增花費';
  $('#quick').hidden=!!editing;
  $('#clear').hidden=!!editing;
  $('#cancel').hidden=!editing;
  $('#useDefaults').hidden=true;
  $('#form-error').textContent='';
  $('#date').value=expense?.date||today();
  $('#item').value=expense?.item||'';
  $('#amount').value=expense?.amount||'';
  $('#note').value=expense?.note||'';
  $('#project').value=expense?.projectId||'';
  customSplit=!!expense?.customSplit;
  payments.render(expense?.payments||[{person:$('#me').value||group.people[0],amount:''}]);
  if(expense)splits.render(expense.splits,expense.equal);
  else {applyProject();$('#sentence').value='';$('#suggestion').textContent='';}
}
$('#clear').onclick=()=>formData();
$('#cancel').onclick=()=>{formData();changeTab('list');};
$('#expense').onsubmit=async e=>{
  e.preventDefault();
  if(busy)return;
  const data={date:$('#date').value,projectId:$('#project').value,item:$('#item').value.trim(),amount:numeric($('#amount').value),payments:payments.get(),splits:splits.get(),equal:splits.isEven(),note:$('#note').value.trim(),revision:editing?.revision};
  const error=!validDate(data.date)?'請確認消費日期。':!data.item?'請輸入項目。':!data.amount?'總金額須大於零，最多兩位小數。':
    checkAllocations(data.payments,group.people,'amount',cents(data.amount))||checkAllocations(data.splits,group.people,'percentage',10000);
  if(error){$('#form-error').textContent=error;return;}
  try{
    busy=true;
    $('#save').disabled=true;
    $('#expense').inert=true;
    const edited=!!editing;
    const saved=demo?localRecord(data,editing):asExpense((await request(path()+'/expenses'+(edited?'/'+editing.id:''),edited?'PUT':'POST',data)).expense);
    if(edited)rows=rows.map(x=>x.id===saved.id?saved:x);
    else rows.unshift(saved);
    fillMonths();
    if(edited&&$('#filter').value!=='*')$('#filter').value=saved.projectId;
    if(edited&&$('#month').value)$('#month').value=saved.date.slice(0,7);
    formData();
    if(edited)changeTab('list');
    else draw();
    notify((edited?'已更新':'已新增')+'「'+saved.item+'」 '+money(cents(saved.amount)));
  }catch(err){$('#form-error').textContent=err.message;}
  finally{busy=false;$('#expense').inert=false;$('#save').disabled=false;}
};
$('#rows').onclick=async e=>{
  const b=e.target.closest('button');
  if(!b||busy)return;
  const row=rows.find(x=>x.id===(b.dataset.edit||b.dataset.delete));
  if(!row)return;
  if(b.dataset.edit) {
    if((editing||$('#item').value||$('#amount').value||$('#note').value||$('#sentence').value)&&!confirm('目前明細還沒儲存，確定改為編輯這筆帳目嗎？'))return;
    formData(row);changeTab('add');$('#item').focus();
    return;
  }
  if(!confirm('確定刪除「'+row.item+'」 '+money(cents(row.amount))+' 嗎？刪除後無法復原。'))return;
  try{
    b.disabled=busy=true;
    if(!demo)await request(path()+'/expenses/'+encodeURIComponent(row.id),'DELETE');
    rows=rows.filter(x=>x.id!==row.id);
    if(editing?.id===row.id)formData();
    fillMonths();draw();notify('已刪除花費');
  }catch(err){alert(err.message);}
  finally{b.disabled=busy=false;}
};

function parseQuick(){
  if(editing||busy)return;
  const feedback=$('#suggestion');
  try{
    const parsed=parseEntry($('#sentence').value,{people:group.people,me:$('#me').value,projects,history:rows});
    if(($('#amount').value||$('#item').value||$('#note').value)&&!confirm('用這句話取代目前還沒儲存的明細嗎？'))return;
    formData(parsed);
    feedback.textContent=(parsed.warnings.length?parsed.warnings.join('，')+'。':'已帶入明細。')+'請核對付款、分攤及專案後再確認新增。';
    feedback.classList.toggle('bad',!!parsed.warnings.length);
  }catch(err){feedback.textContent=err.message;feedback.classList.add('bad');}
}
$('#parse').onclick=parseQuick;
$('#sentence').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();parseQuick();}};
const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
function endVoice(){
  speech=null;
  $('#voice').classList.remove('recording');
  $('#voice span').textContent='語音輸入';
}
function stopVoice(){
  if(!speech)return;
  const old=speech;
  endVoice();
  old.abort();
}
if(!Recognition) {
  $('#voiceInfo').textContent='此瀏覽器沒有內建語音辨識。可用手機鍵盤的麥克風口述，再按「帶入明細」。';
  $('#voice').hidden=true;
}
$('#voice').onclick=()=>{
  if(speech){speech.stop();return;}
  const hint=$('#suggestion');
  if($('#sentence').value&&!confirm('以新語音取代上方的文字嗎？'))return;
  try{
    const rec=speech=new Recognition();
    rec.lang='zh-TW';rec.interimResults=false;rec.continuous=false;
    hint.classList.remove('bad');
    hint.textContent='聆聽中…說出付款人、金額和項目。';
    $('#voice span').textContent='停止聆聽';
    $('#voice').classList.add('recording');
    rec.onresult=e=>{
      if(rec!==speech)return;
      $('#sentence').value=Array.from(e.results).map(x=>x[0].transcript).join('');
      endVoice();
      parseQuick();
    };
    rec.onerror=e=>{
      if(rec!==speech)return;
      hint.textContent=(e.error==='not-allowed'?'未取得麥克風權限。':'語音辨識失敗。')+'請重試或直接輸入文字。';
      endVoice();
    };
    rec.onend=()=>{if(rec===speech){endVoice();hint.textContent='未收到語音，請重試或改用文字。';}};
    rec.start();
  }catch{endVoice();hint.textContent='無法啟動語音，請用鍵盤輸入。';}
};
function show(data){
  group={...group,...data.group,shortUrl:data.shortUrl||data.group.shortUrl};
  rows=(data.expenses||[]).map(asExpense);
  projects=data.projects||[];
  $('#start').hidden=true;
  $('#app').hidden=false;
  $('#gname').textContent=group.name;
  $('#links').hidden=$('#inviteBox').hidden=!!demo;
  $('#mode').hidden=$('#demoNote').hidden=!demo;
  if(!demo){
    const href=/^https:\/\/share-ledge\.peige880\.workers\.dev\/[a-z0-9]+$/i.test(group.shortUrl)?group.shortUrl:location.href;
    $('#invite').href=href;
    $('#invite').textContent=href===location.href?'完整邀請連結':href;
    $('#copy').onclick=async()=>{
      try{await navigator.clipboard.writeText(href);notify('已複製邀請連結');}
      catch{alert('請展開邀請連結並長按複製。');}
    };
  }
  const me=$('#me'),key='ledger.me.'+group.id;
  me.innerHTML=option('','請選擇')+group.people.map(p=>option(p,p)).join('');
  if(!demo)try{const known=localStorage.getItem(key);if(group.people.includes(known))me.value=known;}catch{}
  me.onchange=()=>{
    if(!demo)try{localStorage.setItem(key,me.value);}catch{}
    if(!editing&&!$('#item').value&&!$('#amount').value)payments.render([{person:me.value||group.people[0]}]);
  };
  $('#sentence').placeholder='例如，昨天'+group.people[0]+'付了 850 元買奶粉';
  fillProjectOptions();
  fillMonths();
  formData();
  changeTab(demo?'list':'add');
}
function addPerson() {
  const n=$('#people').children.length+1;
  $('#people').insertAdjacentHTML('beforeend','<input placeholder="成員姓名'+(n>2?'（選填）':'')+'" aria-label="成員 '+n+'" '+(n<=2?'required':'')+'>');
  if(n>2)$('#people').lastElementChild.focus();
  $('#add-person').disabled=n>=50;
}
addPerson();addPerson();
$('#add-person').onclick=addPerson;
$('#new').onsubmit=async e=>{
  e.preventDefault();
  const people=all('#people input').map(el=>el.value.trim()).filter(Boolean);
  const name=$('#name').value.trim();
  const b=$('#new button[type=submit]');
  try{
    if(!name||people.length<2||people.length!==new Set(people).size)throw Error('請填寫帳本名稱與至少兩位成員，重名請改用暱稱。');
    b.disabled=true;
    const data=await request('/groups','POST',{name,people});
    group={...data.group,key:data.key};
    history.pushState(null,'','#'+new URLSearchParams({group:group.id,key:group.key,name:group.name}));
    $('#error').textContent='';
    show(data);
  }catch(err){$('#error').textContent=err.message;}
  finally{b.disabled=false;}
};
$('#home').onclick=()=>location.assign(location.pathname+location.search);
window.addEventListener('popstate',()=>location.reload());
window.addEventListener('hashchange',()=>location.reload());
const hash=new URLSearchParams(location.hash.slice(1));
if(demo)show(demo);
else if(hash.get('group')){
  group={id:hash.get('group'),key:hash.get('key')};
  $('#start').hidden=true;
  $('#error').textContent='正在載入帳本…';
  request(path()).then(data=>{
    if(data.version!==2)throw Error('共享服務尚未更新，請稍後重新整理。這段期間請勿重複建立帳本。');
    $('#error').textContent='';
    show(data);
  }).catch(err=>{$('#error').textContent=err.message;$('#links').hidden=false;$('#copy').hidden=true;});
}

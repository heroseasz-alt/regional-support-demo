'use strict';
const $ = sel => document.querySelector(sel);
const esc = s => String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const money = n => Number(n).toLocaleString('zh-CN',{maximumFractionDigits:2});
const timeText = s => new Date(s).toLocaleString('zh-CN',{hour12:false});
const admin = () => store.user.role==='admin';
const icons={
  list:'M5 4h14v16H5z M9 9h6 M9 13h6 M9 17h3',
  month:'M3 5h18v16H3z M7 3v4 M17 3v4 M3 10h18 M8 14h2 M14 14h2 M8 17h2',
  half:'M3 20h18 M6 16V9 M12 16V4 M18 16v-5',
  settings:'M4 6h7 M15 6h5 M4 12h2 M10 12h10 M4 18h10 M18 18h2 M11 4v4h4V4z M6 10v4h4v-4z M14 16v4h4v-4z',
  plus:'M12 5v14 M5 12h14', back:'M14 5l-7 7 7 7', right:'M9 5l7 7-7 7',
  refresh:'M20 10a8 8 0 1 0-1 7 M20 4v6h-6',
  trash:'M4 6h16 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
  export:'M12 3v12 M7 10l5 5 5-5 M4 15v5h16v-5',
  sign:'M4 20l4-1L21 6l-3-3L5 16z M14 7l3 3 M13 20h8',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M15 15l6 6',
  check:'M5 12l4 4L19 6', close:'M6 6l12 12 M18 6L6 18'
};
const icon = key => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[key]}"/></svg>`;
const btn=(action,label,kind='',disabled=false)=>`<button type="button" data-action="${esc(action)}" class="${kind}" ${disabled?'disabled':''}>${label}</button>`;
const options=(items,value)=>items.map(s=>`<option value="${esc(s)}" ${s===value?'selected':''}>${esc(s)}</option>`).join('');
const tabs={list:'支持台账',month:'月度对账',half:'半年结算',settings:'设置与数据'};
const titles={preFrom:'事前 · 支持方',preTo:'事前 · 被支持方',postFrom:'结算 · 支持方',postTo:'结算 · 被支持方'};
const officeFor=(r,k)=>k.endsWith('From')?r.body.supportOffice:r.body.supportedOffice;
const slotCount=r=>slots.filter(k=>r.sigs[k]).length;
const color=r=>r.period?'gray':ready(r)?'green':status(r).includes('确认')?'amber':'blue';
const badge=r=>`<span class="badge ${color(r)}">${status(r)}</span>`;
const signs=r=>`<span class="marks" aria-label="已签 ${slotCount(r)} 次">${slots.map(k=>`<i title="${titles[k]}" class="${r.sigs[k]?'done':''}"></i>`).join('')} ${slotCount(r)}/4</span>`;
const findRow=id=>records.find(r=>r.id===id);
const feedback=msg=>{ $('#notice').textContent=msg; };
let toastTimer;
function toast(msg){
  const el=$('#toast');el.textContent=msg;el.hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,3200);
}
let records=[],settings,view='list',draft=null,month=today().slice(0,7),period=half(today());
let filter={q:'',office:'',state:''},editVersion=0,dirty=false,saving=null,saveTimer,conflict=false;
let active=false,working=false,refreshing=false,revision=0,ink=false,signSlot='';
let deleteTarget=null;
const lockedHint='已结算，需由管理员在「半年结算」撤销本期结算后才能删除。';
const stale=e=>e.message.includes('VERSION_CONFLICT')||e.message.includes('记录不可用');
function modal(title,html){
  $('#dialog').innerHTML=`<div class="row"><h2 id="dialogTitle">${esc(title)}</h2>${btn('cancel',icon('close')+'<span class="sr">关闭</span>','ghost')}</div>${html}`;
  $('#overlay').hidden=false;document.body.classList.add('modal');
  $('#dialog').scrollTop=0;
}
function dismiss(){
  $('#overlay').hidden=true;$('#dialog').innerHTML='';document.body.classList.remove('modal');signSlot='';
  deleteTarget=null;
}
function message(e){
  if(e.message.includes('记录不可用'))return '记录已被删除或无权访问，请刷新台账。';
  if(e.message.includes('仅管理员可删除未签记录'))return '云端尚未升级，已签记录未删除。请联系管理员。';
  if(e.message.includes('VERSION_CONFLICT'))return '记录已有更新，请刷新后核对。';
  if(e.name==='QuotaExceededError')return '本机存储空间不足，请先导出备份。';
  return e.message||'操作失败，请检查网络。';
}
function header(){
  $('#mode').innerHTML=demo?'<span class="demo">本机演示</span>':`<span class="online">${esc(store.user.display_name)}</span>`;
  $('#nav').innerHTML=Object.entries(tabs).map(([k,v])=>btn('go:'+k,icon(k)+v,
    (draft?'list':view)===k?'current':'')).join('');
}
function render(){
  header();
  $('#app').innerHTML=draft?detail():({list:ledger,month:monthly,half:settlement,settings:preferences})[view]();
  if(draft)updateStatus();
}
function login(){
  $('#mode').textContent='在线版';
  $('#app').innerHTML=`<form id="login" class="panel login"><small>账号登录</small><h1>跨区域交付人力支持</h1>
    <p>仅限模拟测试。请使用测试账号，勿输入工作密码、真实资料或签名。</p>
    <label>用户名<input type="text" name="username" required autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="办事处全名或管理员用户名"></label>
    <small>请使用办事处完整名称。原联测账号仍可使用邮箱登录。</small>
    <label>密码<input type="password" name="password" required autocomplete="current-password"></label>
    <button class="primary">登录</button></form>`;
}
async function refresh(quiet=false){
  const token=++revision;
  const current=draft;
  const priorRole=store.user?.role;
  const updated=await store.load(records);
  if(token!==revision||dirty||draft!==current||!$('#overlay').hidden||
     (quiet&&document.activeElement?.matches('input,select,textarea')))return;
  const changed=priorRole!==store.user.role||settings?.version!==updated.settings.version||records.length!==updated.records.length||
    updated.records.some((r,i)=>records[i]?.id!==r.id||records[i]?.version!==r.version);
  records=updated.records;settings=updated.settings;active=true;
  feedback('');
  if(current){
    const latest=findRow(current.id);
    if(!latest){draft=null;view='list';render();toast('该记录已删除或无权访问，已返回台账');return}
    if(latest.version!==current.version){draft=clone(latest);render();toast('已读取其他人的最新修改')}
    else if(priorRole!==store.user.role)render();
    return;
  }
  if(!quiet||changed)render();
}
async function start(){
  try{
    if(await store.init())await refresh();
    else login();
  }catch(e){
    $('#app').innerHTML=`<div class="panel login"><h2>暂时无法打开台账</h2><p>${esc(message(e))}</p>
      ${btn('retry','重新连接','primary')} ${store.client?btn('logout','退出账号'):''}</div>`;
  }
}
async function poll(){
  if(!active||working||refreshing||document.hidden||dirty||saving||conflict||(!draft&&view==='settings')||!$('#overlay').hidden||
     document.activeElement?.matches('input,select,textarea'))return;
  refreshing=true;
  try{await refresh(true)}catch(e){feedback('刷新失败，当前显示上次读取的数据。'+message(e))}
  finally{refreshing=false}
}
function ledger(){
  const canCreate=admin()||settings.offices.includes(store.user.office);
  return `<div class="row pagehead"><div><small>${demo?'模拟数据 · 仅在本浏览器保存，请勿填入真实信息':esc(store.user.office)+' · 每 15 秒检查更新'}</small><h1>支持台账</h1></div>
    ${canCreate?btn('new',icon('plus')+'提出需求','primary'):'<small>历史联测账号，仅可处理原办事处记录</small>'}</div>
    <div class="stats">${[
      ['全部记录',records.length,''],['待确认',records.filter(r=>!r.period&&!ready(r)).length,'pending'],
      ['可结算',records.filter(r=>!r.period&&ready(r)).length,'ready'],['已结算',records.filter(r=>r.period).length,'closed']
    ].map(([label,n,value])=>btn('filter:'+value,`<span>${label}</span><b>${n}</b>`,filter.state===value?'selected':'')).join('')}</div>
    <section class="panel ledger">
    <div class="toolbar">
      <label class="search">${icon('search')}<input aria-label="搜索台账" data-filter="q" type="search" placeholder="搜索编号、项目或人员" value="${esc(filter.q)}"></label>
      <select aria-label="办事处筛选" data-filter="office"><option value="">全部办事处</option>${options(settings.offices,filter.office)}</select>
      ${btn('refresh',icon('refresh')+'<span class="sr">刷新</span>')}${btn('csv',icon('export')+'导出台账')}
    </div>
    <div id="results">${results()}</div></section>`;
}
function filtered(){
  return records.filter(r=>{
    const b=r.body;
    return (!filter.state||filter.state===(r.period?'closed':ready(r)?'ready':'pending')) &&
      (!filter.office||[b.supportOffice,b.supportedOffice].includes(filter.office)) &&
      [r.no,b.project,...b.persons.map(p=>p.name)].join(' ').toLowerCase().includes(filter.q.trim().toLowerCase());
  });
}
function results(){
  const rows=filtered();
  if(!rows.length)return '<p class="empty">暂无符合条件的记录</p>';
  return `<div class="ledgerRow headings"><div class="line"><span>项目 / 编号</span><span>支持方 → 被支持方</span><span>人员 / 人天</span><span>签字</span><span>状态</span><span></span></div>${admin()?'<span class="rowAction">操作</span>':''}</div>`+
    rows.map(r=>`<div class="ledgerRow"><button type="button" class="line item" data-action="open:${esc(r.id)}">
      <span class="project">${esc(r.body.project)}<small>${esc(r.no)}</small></span>
      <span class="pair">${esc(r.body.supportOffice)} <em>→</em> ${esc(r.body.supportedOffice)}</span>
      <span class="people">${r.body.persons.filter(p=>p.name).length} 人 · ${total(r)} 人天</span>${signs(r)}${badge(r)}${icon('right')}</button>
      ${admin()?`<div class="rowAction">${deleteButton(r)}</div>`:''}</div>`).join('');
}
function deleteButton(r){
  if(!admin())return '';
  if(r.period)return btn('locked','已锁定','locked');
  return btn('delete:'+r.id,icon('trash')+'删除<span class="sr">记录 '+esc(r.no)+'</span>','danger');
}
function reviewDelete(final){
  const r=deleteTarget;
  if(!r||!admin()||r.period)throw Error('当前记录不可删除');
  const cancel=btn('cancel','取消','outline');
  modal(final?'最后确认：永久删除整条记录？':'删除前请核对',`
    <section class="deleteInfo"><small>${esc(r.no)} · 已签 ${slotCount(r)}/4</small>
      <b>${esc(r.body.project)}</b></section>
    <p>将删除整条台账、全部签字及操作日志，${demo?'本机':'所有相关办事处'}均无法在网页中恢复。建议先单条备份。</p>
    <div class="actions deleteActions">${final?btn('confirmDelete','永久删除','destroy')+cancel:
      btn('backupDelete',icon('export')+'单条备份')+cancel+btn('reviewDelete','继续删除','danger')}</div>`);
  $('#dialog .deleteActions [data-action="cancel"]').focus({preventScroll:true});
}
async function removeRecord(){
  // 固定用户核对过的版本。对方已编辑、结算或删除时不得改用新版本重试。
  const r=deleteTarget;
  if(!admin()||!r||r.period||!$('#dialog [data-action="confirmDelete"]'))return;
  try{
    await store.change('delete',r);
  }catch(e){
    dismiss();
    if(!draft&&stale(e))await refresh();
    throw e;
  }
  dismiss();
  records=records.filter(x=>x.id!==r.id);
  draft=null;view='list';dirty=conflict=false;
  $('#print').replaceChildren();
  feedback('');render();toast(`已删除记录 ${r.no}`);
}
function createForm(){
  if(!admin()&&!settings.offices.includes(store.user.office))throw Error('请使用已开通的办事处账号提出需求。');
  const offices=settings.offices, own=admin()?offices:[store.user.office];
  modal('提出支持需求',`<form id="create">
    <label>项目名称<input name="project" maxlength="150" required placeholder="请输入项目名称"></label>
    <div class="grid">
      <label>申请办事处（被支持方）<select name="supportedOffice" required>${options(own,own[0])}</select></label>
      <label>响应办事处（支持方）<select name="supportOffice" required>${responseOptions(own[0],demo?offices.find(o=>o!==own[0]):'')}</select></label>
      <label>需求人数<input name="reqCount" type="number" required min="1" max="99" value="1"></label>
      <label>单价（元 / 人天）<input disabled value="${money(settings.price)}"></label>
      <label>需求开始<input type="date" name="reqStart"></label><label>预计结束<input type="date" name="reqEnd"></label>
    </div>
    <p>${demo?'仅用于模拟。':'双方成员均可查看和填写记录。'}申请与响应办事处不能相同，填写应答或签字后双方锁定。</p>
    <button class="primary wide">创建并填写</button></form>`);
}
function openRow(id){
  revision++;
  draft=clone(findRow(id));dirty=false;conflict=false;editVersion=0;
  render();window.scrollTo(0,0);
}
function field(label,key,kind='text',index=null){
  const obj=index===null?draft.body:draft.body.persons[index];
  const attr=`data-field="${key}" ${index===null?'':`data-person="${index}"`}`;
  const value=esc(obj[key]);
  let control=`<input ${attr} type="${kind}" value="${value}" ${kind==='number'?'min="1" max="99" step="1"':'maxlength="150"'}>`;
  if(kind==='note')control=`<textarea ${attr} rows="2" maxlength="1200">${value}</textarea>`;
  if(kind==='type')control=`<select ${attr}>${options(['自有员工','长期第三方'],obj[key])}</select>`;
  return `<label>${label}${control}</label>`;
}
function responseOptions(applicant,current){
  const selected=current===applicant?'':current;
  return '<option value="">请选择响应办事处</option>'+options(settings.offices.filter(o=>o!==applicant),selected);
}
function officeLock(key){
  const b=draft.body;
  if(draft.period||slotCount(draft))return '已签字或已结算，办事处已锁定。';
  if(!settings.offices.includes(b.supportedOffice)||!settings.offices.includes(b.supportOffice))
    return '历史记录保留原办事处。';
  if(conflict)return '请先处理版本冲突。';
  if(!admin()&&key==='supportedOffice')return '申请办事处由发起账号确定。';
  if(!admin()&&store.user.office!==b.supportedOffice)return '仅申请方或超级管理员可调整响应办事处。';
  return hasResponse(b)?'已有应答或人员安排，办事处已锁定。':'';
}
function officeSelect(key,label){
  const b=draft.body,other=key==='supportedOffice'?b.supportOffice:b.supportedOffice;
  const list=settings.offices.filter(o=>o!==other);
  if(!list.includes(b[key]))list.unshift(b[key]);
  const reason=officeLock(key);
  return `<label>${label}<select data-office="${key}" ${reason?'disabled':''}>${options(list,b[key])}</select>
    <small data-hint="${key}">${esc(reason)}</small></label>`;
}
async function changeOffice(key,value){
  if(!draft||!['supportedOffice','supportOffice'].includes(key))return;
  const reason=officeLock(key);
  if(reason)throw Error(reason);
  if(!settings.offices.includes(value)||[draft.body.supportedOffice,draft.body.supportOffice].includes(value))
    throw Error('请选择不同的申请和响应办事处。');
  const old=draft.body[key];
  if(!confirm(`将 ${draft.no} 的${key==='supportedOffice'?'申请':'响应'}办事处从「${old}」改为「${value}」？\n原办事处将失去访问权限，新办事处将看到该记录。`))return;
  await flush();
  if(officeLock(key))throw Error('当前不能更改办事处，请核对记录。');
  accept(await store.change('edit',draft,{...draft.body,[key]:value}));
  toast('办事处已更新');
}
function personCard(p,i,actuals){
  const fields=actuals?[['去程','depart'],['现场开始','onsiteStart'],['现场结束','onsiteEnd'],['返程','ret']]:
    [['支持人员','name','text'],['人员类型','type','type'],['计划出发','plannedStart'],['计划返回','plannedEnd']];
  return `<div class="person"><div class="row"><b>${pad(i+1)}　${actuals?`<span id="person${i}">${esc(p.name)||'待填写'}</span>`:'计划安排'}</b>
    ${!actuals&&draft.body.persons.length>1?btn('remove:'+i,'移除','link danger'):''}
    <small id="${actuals?'days':'plan'}${i}"></small></div>
    <div class="grid">${fields.map(([l,k,t])=>field(l,k,t||'date',i)).join('')}</div></div>`;
}
function canSign(r,k){
  return !r.period&&!r.sigs[k]&&(demo||(store.user.role!=='editor'&&store.user.office===officeFor(r,k)))&&
    (k.startsWith('pre')?planned(r.body):preDone(r)&&actual(r.body));
}
function signCards(prefix){
  return `<div class="signs">${slots.filter(k=>k.startsWith(prefix)).map(k=>{
    const s=draft.sigs[k];
    return `<section><small>${titles[k].split(' · ')[1]}负责人</small><b>${esc(officeFor(draft,k))}</b>
      ${s?`${s.img?`<img alt="手写签字" src="${esc(s.img)}">`:''}<span>${esc(s.name)}</span><small>${esc(timeText(s.time))}</small>`:
      btn('sign:'+k,icon('sign')+'手写签字','outline',!canSign(draft,k))}</section>`;
  }).join('')}</div>`;
}
function detail(){
  const r=draft,b=r.body;
  return `<div class="row detailhead">${btn('go:list',icon('back')+'台账','ghost')}<span id="saveInfo"></span>${btn('reload',icon('refresh')+'<span class="sr">刷新记录</span>')}${btn('save','保存','primary',!!r.period)}</div>
    <div id="conflict" hidden class="panel"></div>
    <section class="panel summary"><div class="row"><small>${esc(r.no)}</small><div id="state">${badge(r)}</div></div>
      <h1 id="project">${esc(b.project)}</h1><p>${esc(b.supportOffice)} → ${esc(b.supportedOffice)}</p>
      <div class="row">${signs(r)}<b id="cost"></b></div></section>
    ${r.period?`<p class="info">本条记录已纳入 ${esc(r.period)} 结算，当前只读。${lockedHint}</p>`:''}
    <fieldset ${r.period?'disabled':''}>
    <section class="panel"><h2><em>01</em> 提出需求</h2>
    ${officeSelect('supportedOffice','申请办事处（被支持方）')}<div class="grid">
      ${field('项目名称','project')}${field('需求人数','reqCount','number')}${field('需求开始','reqStart','date')}${field('预计结束','reqEnd','date')}
    </div>${field('需求说明','reqNote','note')}</section>
    <section class="panel"><div class="row"><h2><em>02</em> 支持方应答</h2>${btn('add',icon('plus')+'增加人员','outline',b.persons.length>=99)}</div>
      ${officeSelect('supportOffice','响应办事处（支持方）')}
      ${b.persons.map((p,i)=>personCard(p,i,false)).join('')}${field('应答说明','respNote','note')}</section>
    <section class="panel"><h2><em>03</em> 事前确认</h2><p id="preHint"></p>${signCards('pre')}</section>
    <section class="panel"><h2><em>04</em> 实际记录</h2>
      ${b.persons.map((p,i)=>personCard(p,i,true)).join('')}
      <p id="total" class="info"></p><small>返程日减去出发日，同日计 1 天。差旅费由被支持方承担。</small>${field('其他说明','extraNote','note')}</section>
    <section class="panel"><h2><em>05</em> 结算确认</h2><p id="postHint"></p>${signCards('post')}</section></fieldset>
    <section class="panel"><h2>记录与附件</h2><div class="actions">
      ${btn('backup',icon('export')+'单条备份')}${btn('print:pre','事前确认单 / PDF')}${btn('print:post','结算确认单 / PDF')}
      ${deleteButton(r)}</div>
      <details><summary>操作日志</summary>${r.log.slice().reverse().map(x=>`<p>${esc(timeText(x.time))}　${esc(x.text)} ${titles[x.slot]||''}</p>`).join('')}</details>
    </section>`;
}
function updateStatus(){
  if(!draft)return;
  const b=draft.body;
  $('#saveInfo').textContent=conflict?'版本冲突':saving?'正在保存…':dirty?'未保存':demo?'已存本机':'已存云端';
  $('#saveInfo').className=dirty?'caution':'';
  $('#project').textContent=b.project||'未命名项目';
  $('#state').innerHTML=badge(draft);
  for(const el of document.querySelectorAll('#app [data-office]')){
    const reason=officeLock(el.dataset.office);
    el.disabled=!!reason;
    $(`[data-hint="${el.dataset.office}"]`).textContent=reason;
  }
  $('#cost').textContent=`${total(draft)} 人天　¥ ${money(amount(draft))}`;
  $('#total').textContent=`${total(draft)} 人天 × ${money(draft.unit)} 元 = ${money(amount(draft))} 元`;
  b.persons.forEach((p,i)=>{
    $('#person'+i).textContent=p.name||'待填写';
    $('#days'+i).textContent=`实际 ${days(p.depart,p.ret)} 天`;
    $('#plan'+i).textContent=`预计 ${days(p.plannedStart,p.plannedEnd)} 天`;
  });
  $('#preHint').textContent=planned(b)?'由双方负责人分别确认计划。':'核对项目与需求人数，逐人填写不同的姓名和有效计划日期。';
  $('#postHint').textContent=!preDone(draft)?'需双方完成事前确认。':!actual(b)?'请按去程、现场开始、现场结束、返程的顺序填全日期。':'由双方负责人分别确认人天和金额。';
  for(const k of slots){
    const el=$(`[data-action="sign:${k}"]`);
    if(el)el.disabled=conflict||!canSign(draft,k);
  }
  $('#conflict').hidden=!conflict;
  if(conflict)$('#conflict').innerHTML=`<p>记录已更新、删除或不再可见。请先备份本地草稿，再读取最新版本。若记录已删除，将返回台账。</p>
    ${btn('backup','备份本地草稿')} ${btn('reload','读取最新版本','primary')}`;
}
function changed(){
  dirty=true;editVersion++;revision++;updateStatus();
  clearTimeout(saveTimer);
  if(!conflict)saveTimer=setTimeout(()=>flush().catch(e=>feedback(message(e))),650);
}
function replaceRow(row){
  records=records.map(r=>r.id===row.id?row:r);
}
async function savePending(){
  while(draft&&dirty){
    if(conflict)throw Error('VERSION_CONFLICT');
    if(!draft.body.project.trim()||!Number.isInteger(draft.body.reqCount)||draft.body.reqCount<1||draft.body.reqCount>99)
      throw Error('请填写项目名及 1 至 99 人的需求人数。');
    const seq=editVersion;
    const row=await store.change('edit',draft,clone(draft.body));
    replaceRow(row);
    draft={...clone(row),body:draft.body};
    dirty=seq!==editVersion;
  }
  feedback('');
}
function flush(){
  clearTimeout(saveTimer);
  if(saving)return saving;
  if(!dirty)return Promise.resolve();
  saving=savePending().catch(e=>{
    conflict=stale(e);
    throw e;
  }).finally(()=>{saving=null;updateStatus()});
  updateStatus();
  return saving;
}

function showSign(k){
  if(!canSign(draft,k))throw Error('请先完成对应阶段的信息，并由对应负责人签字。');
  const b=draft.body, post=k.startsWith('post');
  signSlot=k;ink=false;
  modal(titles[k]+'确认',`<b>${esc(b.project)} · ${esc(draft.no)}</b>
    <p>${esc(b.supportOffice)} → ${esc(b.supportedOffice)}</p>
    ${b.persons.map(p=>`<small>${esc(p.name)}　${esc(post?p.depart:p.plannedStart)} — ${esc(post?p.ret:p.plannedEnd)}</small>`).join('')}
    ${post?`<p>${total(draft)} 人天 · ¥ ${money(amount(draft))}</p>`:''}
    <label>签字人<input id="signer" maxlength="60" ${demo?'placeholder="请使用模拟姓名"':`readonly value="${esc(store.user.display_name)}"`}></label>
    <p>请在下方手写签名。签字后不能撤销，签署内容随签字存档。</p>
    <canvas id="pad" width="900" height="360"></canvas>
    <div class="row">${btn('clear','清除重写')}${btn('confirmSign',icon('check')+'确认签字','primary')}</div>`);
  const canvas=$('#pad'),ctx=canvas.getContext('2d');
  ctx.lineWidth=5;ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle='#142d3f';
  let pointer=null;
  function point(e){
    const rect=canvas.getBoundingClientRect();
    return [(e.clientX-rect.left)*canvas.width/rect.width,(e.clientY-rect.top)*canvas.height/rect.height];
  }
  canvas.onpointerdown=e=>{
    if(pointer!==null)return;
    pointer=e.pointerId;canvas.setPointerCapture(pointer);
    ctx.beginPath();ctx.moveTo(...point(e));
  };
  canvas.onpointermove=e=>{
    if(pointer!==e.pointerId)return;
    ctx.lineTo(...point(e));ctx.stroke();ink=true;
  };
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(pointer===e.pointerId)pointer=null;
  };
}
const inMonth=()=>records.filter(r=>endDate(r).slice(0,7)===month);
const inHalf=()=>records.filter(r=>(r.period||half(endDate(r)))===period);
const sum=(rows,fn)=>rows.reduce((a,r)=>a+fn(r),0);
function shortRows(rows){
  return rows.map(r=>`<button data-action="open:${esc(r.id)}" class="short"><span>${esc(r.body.project)}<small>${esc(r.no)} · ${esc(endDate(r))}</small></span>${badge(r)}</button>`).join('')||'<p class="empty">本期暂无记录</p>';
}
function monthly(){
  const rows=inMonth(),groups=new Map();
  for(const r of rows){
    const key=r.body.supportOffice+' → '+r.body.supportedOffice;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(r);
  }
  return `<div class="row pagehead"><h1>月度对账</h1><input aria-label="对账月份" id="month" type="month" value="${month}"></div>
    <section class="panel"><div class="row"><h2>支持方 → 被支持方</h2>${btn('csv',icon('export')+'导出明细')}</div>
    <p>按最后返程日归月，实际记录未完成时参考计划结束日。仅汇总四次签字齐全且信息完整的记录。</p>
    ${[...groups].map(([key,list])=>{
      const ok=list.filter(ready);
      return `<div class="short"><span>${esc(key)}<small>确认 ${ok.length} 条 · 待确认 ${list.length-ok.length} 条</small></span>
        <b>${sum(ok,total)} 人天　¥ ${money(sum(ok,amount))}</b></div>`;
    }).join('')}</section><section class="panel"><h2>本月明细 · ${rows.length}</h2>${shortRows(rows)}</section>`;
}
function nets(rows){
  const byOffice=new Map();
  for(const r of rows.filter(ready)){
    for(const [office,sign] of [[r.body.supportOffice,1],[r.body.supportedOffice,-1]]){
      const entry=byOffice.get(office)||{office,out:0,in:0,cents:0};
      entry[sign===1?'out':'in']+=total(r);
      entry.cents+=sign*Math.round(amount(r)*100);
      byOffice.set(office,entry);
    }
  }
  return [...byOffice.values()];
}
function settlement(){
  const rows=inHalf(),open=rows.filter(r=>!r.period),done=rows.filter(r=>r.period),waiting=open.filter(r=>!ready(r));
  const year=Number(today().slice(0,4));
  const periods=[...new Set([...Array.from({length:10},(_,i)=>(year+1-Math.floor(i/2))+'H'+(i%2?1:2)),
    ...records.map(r=>r.period||half(endDate(r))).filter(Boolean)])].sort().reverse();
  return `<div class="row pagehead"><h1>半年结算</h1><select aria-label="结算期间" id="period">${options(periods,period)}</select></div>
    <section class="panel"><div class="row"><h2>办事处抵消后净额</h2>${btn('net',icon('export')+'导出结算表')}</div>
    <p>仅统计已确认记录。正数为成本转出，负数为承担成本。${admin()?'':'当前仅显示本办事处相关记录。'}</p>
    ${nets(rows).map(n=>`<div class="short"><span>${esc(n.office)}<small>派出 ${n.out} · 接受 ${n.in} 人天</small></span><b>${n.cents>0?'+':''}${money(n.cents/100)} 元</b></div>`).join('')}
    <p>已结算 ${done.length} 条 · 可结算 ${open.length-waiting.length} 条 · 待补全 ${waiting.length} 条</p>
    ${admin()?`<div class="actions">${btn('closePeriod','结算并锁定本期','primary',!open.length||!!waiting.length)}
      ${done.length?btn('reopen','撤销本期结算'):''}</div>`:''}</section>
    <section class="panel"><h2>本期记录</h2>${shortRows(rows)}</section>`;
}
function preferences(){
  const u=store.user;
  return `<div class="pagehead"><h1>设置与数据</h1></div>
    <section class="panel"><div class="row"><h2>${demo?'本机演示':esc(u.display_name)}</h2>
      ${demo?btn('reset','重置模拟数据'):btn('logout','退出登录')}</div>
      <p>${demo?'本机数据与其他手机不互通，清理浏览器数据会丢失演示记录。请勿录入真实个人信息或签名。':
        esc(u.office)+' · '+({admin:'超级管理员',lead:'办事处负责人',editor:'填报人'})[u.role]+' · 登录有效期内自动保存到本项目数据库。'}</p></section>
    <form id="settingsForm" class="panel"><h2>基本设置</h2>
      <fieldset ${admin()?'':'disabled'}><div class="grid">
        <label>打印抬头<input name="org" maxlength="100" value="${esc(settings.orgName)}"></label>
        <label>新记录单价（元 / 人天）<input name="price" type="number" min="0.01" step="0.01" value="${settings.price}" required></label>
      </div>
      <p>办事处：${settings.offices.map(esc).join('、')}</p>
      ${admin()?`<label>新增办事处（可选）<input maxlength="60" name="office"></label><button class="primary">保存设置</button>`:''}</fieldset>
    </form>
    <section class="panel"><h2>数据备份</h2><p>备份包含人员、签字和操作日志，请妥善保管。单条备份也可在记录详情中导出。</p>
      <div class="actions"><select id="backupId" aria-label="选择备份记录">${records.map(r=>`<option value="${esc(r.id)}">${esc(r.no)} · ${esc(r.body.project)}</option>`).join('')}</select>
      ${btn('one','单条备份','',!records.length)}${admin()?btn('all','全部备份','outline'):''}</div></section>`;
}
function download(filename,text,type='application/json'){
  const link=document.createElement('a');
  link.download=filename.replace(/[\\/:*?"<>|]/g,'_');
  const url=URL.createObjectURL(new Blob([text],{type}));link.href=url;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
  toast('已请求下载。如微信未下载，请用系统浏览器打开。');
}
function backup(r){
  if(!r&&!admin())throw Error('请选择一条记录');
  const data={type:'support-web-v1',demo,exportedAt:now(),records:r?[r]:records};
  if(!r)data.settings=settings;
  download('跨区域支持_'+(r?r.no:today()+'_全部')+'.json',JSON.stringify(data));
}
function csv(name,rows){
  const cell=x=>{
    let v=String(x??'');
    if(typeof x==='string'&&/^\s*[=+@-]/.test(v))v="'"+v;
    return '"'+v.replace(/"/g,'""')+'"';
  };
  download(name+'.csv','\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n'),'text/csv;charset=utf-8');
}
function printSheet(stage){
  const r=draft,b=r.body,post=stage==='post';
  $('#print').innerHTML=`<h1>${esc(settings.orgName)} ${post?'结算':'事前'}确认单</h1><p>${esc(r.no)}　${esc(b.project)}</p>
    <p>支持方：${esc(b.supportOffice)}　被支持方：${esc(b.supportedOffice)}　需求 ${b.reqCount} 人</p>
    <p>${esc(b.reqStart)} — ${esc(b.reqEnd)}　${esc(b.reqNote)}　${esc(b.respNote)}</p>
    <table><tr><th>姓名</th><th>类型</th><th>${post?'去程':'计划开始'}</th>${post?'<th>现场起止</th>':''}<th>${post?'返程':'计划结束'}</th><th>天数</th></tr>
    ${b.persons.map(p=>`<tr><td>${esc(p.name)}</td><td>${esc(p.type)}</td><td>${esc(post?p.depart:p.plannedStart)}</td>
      ${post?`<td>${esc(p.onsiteStart)} — ${esc(p.onsiteEnd)}</td>`:''}<td>${esc(post?p.ret:p.plannedEnd)}</td><td>${post?days(p.depart,p.ret):days(p.plannedStart,p.plannedEnd)}</td></tr>`).join('')}</table>
    <p>单价 ${money(r.unit)} 元 / 人天　${post?`实际 ${total(r)} 人天　合计 ${money(amount(r))} 元　${esc(b.extraNote)}`:'预计 '+sum(b.persons,p=>days(p.plannedStart,p.plannedEnd))+' 人天'}</p>
    <p>差旅费由被支持办事处承担。</p>
    <div class="signs">${slots.filter(k=>k.startsWith(stage)).map(k=>{
      const s=r.sigs[k];
      return `<section>${titles[k]}：${s?`${s.img?`<img alt="签名" src="${esc(s.img)}">`:''}${esc(s.name)}　${esc(timeText(s.time))}`:'未签字'}</section>`;
    }).join('')}</div>${demo?'<p>演示数据 · 不作结算凭证</p>':''}`;
  requestAnimationFrame(()=>window.print());
}

function accept(row){
  replaceRow(row);draft=clone(row);render();
}
async function action(key){
  const [op,arg]=key.split(':');
  switch(op){
    case 'go':
      await flush();
      draft=null;view=arg;render();window.scrollTo(0,0);
      await refresh();break;
    case 'refresh':await refresh();toast('台账已刷新');break;
    case 'filter':filter.state=arg;render();break;
    case 'new':createForm();break;
    case 'open':openRow(arg);break;
    case 'save':await flush();toast(demo?'已保存到本机':'已保存到云端');break;
    case 'reload':{
      if(conflict&&!confirm('读取最新版本将丢弃当前草稿，请先确认已备份。'))return;
      if(!conflict)await flush();
      const id=draft.id;
      const db=await store.load();
      records=db.records;settings=db.settings;
      if(findRow(id))openRow(id);
      else{draft=null;dirty=conflict=false;view='list';render();toast('该记录已删除或无权访问，已返回台账')}
      feedback('');break;
    }
    case 'add':
      if(draft.period||draft.body.persons.length>=99)return;
      draft.body.persons.push(emptyPerson());
      draft.body.reqCount=Math.max(draft.body.persons.length,draft.body.reqCount);
      render();changed();break;
    case 'remove':{
      const b=draft.body;
      if(draft.period||b.persons.length<=1||!confirm('确认移除此人及其日期？'))return;
      b.persons.splice(Number(arg),1);b.reqCount=b.persons.length;
      render();changed();break;
    }
    case 'locked':toast(lockedHint);break;
    case 'delete':{
      if(!admin()||(draft&&draft.id!==arg))throw Error('仅管理员可删除当前记录');
      if(conflict)throw Error('VERSION_CONFLICT');
      await flush();
      const row=draft||findRow(arg);
      if(!row)throw Error('记录不可用');
      if(row.period)throw Error(lockedHint);
      deleteTarget=row;
      reviewDelete(false);break;
    }
    case 'backupDelete':if(deleteTarget)backup(deleteTarget);break;
    case 'reviewDelete':reviewDelete(true);break;
    case 'confirmDelete':await removeRecord();break;
    case 'sign':await flush();showSign(arg);break;
    case 'clear':$('#pad').getContext('2d').clearRect(0,0,900,360);ink=false;break;
    case 'confirmSign':{
      const name=$('#signer').value.trim();
      if(!name||!ink)throw Error('请填写姓名并在画板上手写签字。');
      if(!canSign(draft,signSlot))throw Error('当前签字位置不可用。');
      const row=await store.change('sign',draft,{slot:signSlot,name,img:$('#pad').toDataURL('image/png')});
      dismiss();accept(row);toast(demo?'模拟签字已保存到本机':'签字已保存到云端');break;
    }
    case 'cancel':dismiss();break;
    case 'backup':backup(draft);break;
    case 'one':backup(findRow($('#backupId').value));break;
    case 'all':backup();break;
    case 'print':await flush();printSheet(arg);break;
    case 'csv':{
      const rows=view==='month'?inMonth():filtered();
      csv('支持台账_'+(view==='month'?month:today()),[
        ['编号','项目','支持方','被支持方','姓名','类型','计划出发','计划返回','去程','现场开始','现场结束','返程','人天','单价','金额','状态','签字次数','结算期'],
        ...rows.flatMap(r=>r.body.persons.map(p=>[r.no,r.body.project,r.body.supportOffice,r.body.supportedOffice,p.name,p.type,
          p.plannedStart,p.plannedEnd,p.depart,p.onsiteStart,p.onsiteEnd,p.ret,days(p.depart,p.ret),r.unit,days(p.depart,p.ret)*r.unit,status(r),slotCount(r),r.period]))
      ]);break;
    }
    case 'net':
      csv('结算统计_'+period,[['办事处','派出人天','接受人天','净人天','成本调整（元）','方向'],
        ...nets(inHalf()).map(n=>[n.office,n.out,n.in,n.out-n.in,n.cents/100,n.cents>0?'转出':n.cents<0?'承担':'持平'])]);break;
    case 'closePeriod':case 'reopen':{
      const close=op==='closePeriod';
      const rows=inHalf().filter(r=>close?!r.period:!!r.period);
      if(!admin()||!rows.length||rows.some(r=>!ready(r)))throw Error('请先完成本期全部记录。');
      if(!confirm(`确认${close?'结算并锁定':'解锁'} ${period} 的 ${rows.length} 条记录？`))return;
      await store.settle(period,close,rows);await refresh();break;
    }
    case 'reset':
      if(demo&&confirm('清除本浏览器的模拟记录，恢复四条示例？')){store.reset();filter={q:'',office:'',state:''};await refresh()}
      break;
    case 'retry':working=false;location.reload();break;
    case 'logout':await store.logout();working=false;location.reload();break;
  }
}
async function submitForm(form){
  const input=Object.fromEntries(new FormData(form));
  if(form.id==='login'){
    await store.login(input.username,input.password);form.reset();
    try{await refresh()}catch(e){await store.logout();throw e}
  }else if(form.id==='create'){
    const b={...emptyBody(),...input,reqCount:Number(input.reqCount),project:input.project.trim()};
    if(!b.project||!settings.offices.includes(b.supportedOffice)||!settings.offices.includes(b.supportOffice)||
       b.supportedOffice===b.supportOffice)throw Error('请填写项目名称，并选择两个不同的办事处。');
    if(b.reqEnd&&b.reqStart>b.reqEnd)throw Error('预计结束不能早于开始日期。');
    b.persons=Array.from({length:b.reqCount},emptyPerson);
    const r=await store.change('create',null,b);
    records.unshift(r);dismiss();openRow(r.id);
  }else if(form.id==='settingsForm'&&admin()){
    const offices=[...settings.offices],office=input.office.trim();
    if(office&&offices.includes(office))throw Error('办事处已存在。');
    if(office)offices.push(office);
    await store.settings({...settings,orgName:input.org.trim(),price:Number(input.price),offices});
    await refresh();toast('设置已保存');
  }
}
async function run(fn){
  if(working)return;
  working=true;revision++;
  document.body.classList.add('working');
  $('#app').inert=true;
  try{await fn()}
  catch(e){
    if(draft&&stale(e)){
      conflict=true;dismiss();updateStatus();window.scrollTo(0,0);
    }
    toast(message(e));
  }finally{working=false;$('#app').inert=false;document.body.classList.remove('working')}
}
document.addEventListener('click',e=>{
  const target=e.target.closest('[data-action]');
  if(!$('#overlay').hidden&&!$('#dialog').contains(target))return;
  if(target&&!target.disabled)run(()=>action(target.dataset.action));
});
document.addEventListener('submit',e=>{e.preventDefault();run(()=>submitForm(e.target))});
document.addEventListener('input',e=>{
  const el=e.target,{field:key,person,filter:part}=el.dataset;
  if(part){filter[part]=el.value;$('#results').innerHTML=results();return}
  if(!draft||draft.period||!key)return;
  const obj=person===undefined?draft.body:draft.body.persons[Number(person)];
  obj[key]=key==='reqCount'?Number(el.value):el.value;
  changed();
});
document.addEventListener('change',e=>{
  const el=e.target;
  if(el.form?.id==='create'&&el.name==='supportedOffice'){
    const response=el.form.elements.supportOffice;
    response.innerHTML=responseOptions(el.value,response.value);
    return;
  }
  if(el.dataset.office&&draft){
    const key=el.dataset.office,value=el.value;
    el.value=draft.body[key];
    if(value!==el.value)run(()=>changeOffice(key,value));
    return;
  }
  if(el.id==='month'&&el.value){month=el.value;render()}
  if(el.id==='period'){period=el.value;render()}
  if(el.dataset.field==='reqCount'&&draft&&!draft.period&&el.validity.valid){
    const b=draft.body;
    if(b.reqCount>b.persons.length){
      while(b.persons.length<b.reqCount)b.persons.push(emptyPerson());
      render();changed();
    }
  }
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!working&&!$('#overlay').hidden)dismiss()});
window.addEventListener('beforeunload',e=>{
  if(dirty||saving||working||signSlot&&ink){e.preventDefault();e.returnValue=''}
});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){if(dirty&&!conflict)flush().catch(e=>feedback(message(e)))}
  else poll();
});
window.addEventListener('storage',e=>{if(demo&&e.key===store.key)poll()});
if(!demo)setInterval(poll,15000);
start();

'use strict';

const config = window.SHARED_PROJECT;
const configured = /^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(config?.url) &&
  /^sb_publishable_[A-Za-z0-9_-]+$/.test(config?.publishableKey);
let client, me, demo=false, busy=false, polling=false, epoch=0;
let officeEntry=null;
const officeStorage='support-office:'+config?.url;
const cityOf=office=>office.replace(/区域(?:客服|服务)中心$/,'');
let dirty=false, conflict=false, pending=null, timer=0, revision=0, checked='';
const admin=()=>me?.role==='admin';
const canAssign=r=>!anySig(r,PRE)&&!anySig(r,POST)&&(admin()||r.supportedOffice===me.office);
const canSign=(r,role)=>!r.settledPeriod&&(demo||
  (me.role!=='editor' && me.office===(role===SUP?r.supportOffice:r.supportedOffice)));
const visibleModal=()=>$('#modal').style.display==='flex';
const fields=['supportedOffice','supportOffice','project','reqCount','reqStart','reqEnd','reqNote','respNote','extraNote','persons'];
const bodyOf=r=>structuredClone(Object.fromEntries(fields.map(k=>[k,r[k]??''])));
const versions=rows=>Object.fromEntries(rows.map(r=>[r.id,r.version]));
const fromRow=x=>normRec({...bodyOf(x.body),id:x.id,no:x.no,unit:+x.unit,officeShared:x.office_shared===true,
  sigs:x.sigs,settledPeriod:x.period,log:x.log,createdAt:x.created_at,updatedAt:x.updated_at,version:x.version});
function cloudSettings(x){
  return {price:+x.price,orgName:x.org_name,version:x.version,
    offices:x.offices.map(name=>({name,manager:x.managers?.[name]||''}))};
}
function notice(text=''){
  const el=$('#cloudAlert');
  el.className=text?'warn':'';
  el.textContent=text;
  if(conflict&&curId){
    el.insertAdjacentHTML('beforeend',` <button class="b g" onclick="exportRecord(curId)">备份本地草稿</button>
      <button class="b" onclick="reloadDraft()">重新读取云端</button>`);
  }
}
function report(e){
  const msg=e?.message||'操作未完成';
  if(/VERSION_CONFLICT|记录不存在|记录不可用|已被删除/.test(msg)){
    conflict=!!curId;
    notice(curId?'其他人已修改或删除此记录。未覆盖云端，请先备份草稿再核对。':'云端数据已变动，请重新同步再操作。');
  }else if(/fetch|network|abort|timeout/i.test(msg)){
    notice('网络连接中断，未确认的修改请先备份。恢复连接后点击保存或同步。');
  }else if(/jwt|expired|session missing/i.test(msg)){
    notice('登录已失效。请先备份未保存的记录，再重新登录。');
  }else notice(msg);
  if(visibleModal())toast($('#cloudAlert').textContent,true);
  if(me&&db)fileBar();
}
async function run(fn){
  if(busy)return;
  busy=true;epoch++;
  const areas=[$('#app'),$('header'),$('#modalBox')];
  areas.forEach(el=>el.inert=true);
  try{await fn()}
  catch(e){report(e)}
  finally{areas.forEach(el=>el.inert=false);busy=false}
}
function fileBar(){
  const state=demo?'试用 · 不同步':conflict?'版本冲突':pending?'正在保存…':dirty?'未保存':`已存云端 · ${checked}`;
  $('#fileBar').innerHTML=`<span>${officeEntry?'公开入口 · 未核验个人身份':esc(me.display_name)} · ${esc(me.office)}</span>
    <span class="${dirty||conflict?'dirty':'ok'}" role="status">${state}</span>
    ${demo?'':'<button class="b g" onclick="syncNow()">同步</button>'}
    <button class="b ok" onclick="saveNow()">保存</button>
    <button class="b g" onclick="exitTool()">退出</button>`;
}
function welcome(){
  $('#app').innerHTML=`<section class="card access">
    <h2>跨区域交付人力支持</h2>
    ${configured?`<form id="login">
      <label class="f">用户名<select name="office">${[...centers,'管理员'].map(s=>`<option>${esc(s)}</option>`).join('')}</select></label>
      <div id="credentials"></div>
      <button class="b">进入共享台账</button></form>`:
      `<div class="note">共享数据库尚未接通。现在只能试用界面，不能保存到云端。</div>`}
    <hr><button class="b g" onclick="preview()">试用原版功能（模拟数据）</button>
    <small>试用数据仅在当前页面保留，刷新即清空。请勿输入真实信息或签名。</small>
    </section>`;
  if(!configured)return;
  const form=$('#login');
  function showFields(){
    const office=form.elements.office.value;
    $('#credentials').innerHTML=office==='管理员'?`
      <label class="f">管理员邮箱<input name="email" type="email" autocomplete="username" required></label>
      ${config.emailOtp?`<label class="f">邮件验证码</label><div class="bar">
        <input name="token" aria-label="邮件验证码" autocomplete="one-time-code" inputmode="numeric" required>
        <button class="b g" type="button" onclick="sendCode()">获取验证码</button></div>`:
      '<label class="f">管理员密码<input name="password" type="password" autocomplete="current-password" required></label>'}`:`
      <label class="f">密码（城市简称）<input name="city" type="text" autocomplete="off" maxlength="16" placeholder="请输入${esc(cityOf(office))}" required></label>
      <small>简称为公开入口，不验证个人身份。任何人选择对应中心都能查看、修改和签字。请勿填写敏感信息或使用真实签名。</small>`;
  }
  form.elements.office.onchange=()=>{notice();showFields()};
  showFields();
  form.onsubmit=e=>{e.preventDefault();run(login)};
}
function preview(){
  demo=true;notice('仅演示 · 使用模拟信息和模拟签名，刷新或退出后清空，不写入云端。');
  me={display_name:'演示用户',office:'本机',role:'admin'};
  db={settings:{price:3000,orgName:'模拟演示',offices:centers.map(name=>({name,manager:''}))},records:[]};
  demoRows();render();
}
async function connect(){
  if(client)return;
  if(!configured||location.protocol!=='https:')throw Error('请通过配置好的 HTTPS 网站登录。');
  if(!window.supabase)await new Promise((resolve,reject)=>{
    const s=document.createElement('script');
    s.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.js';
    s.integrity='sha384-FwcSWLQVADltHPNUvAcFYVAWQOxfo21+ooyn1d4/w2k41CctUzs4Fn9o3nO11RE7';
    s.crossOrigin='anonymous';s.onload=resolve;
    s.onerror=()=>reject(Error('登录组件加载失败，请检查网络或使用系统浏览器。'));
    document.head.append(s);
  });
  client=window.supabase.createClient(config.url,config.publishableKey,{
    auth:{storage:sessionStorage,storageKey:'support:'+config.url,detectSessionInUrl:false},
    global:{fetch:(url,opts)=>fetch(url,{...opts,signal:opts?.signal||AbortSignal.timeout(30000)})}
  });
}
function sendCode(){
  run(async()=>{
    const email=$('#login').elements.email;
    if(!email.reportValidity())return;
    await connect();
    const {error}=await client.auth.signInWithOtp({email:email.value.trim(),options:{shouldCreateUser:false}});
    if(error)throw Error('验证码发送失败，请核对账号或联系管理员检查邮件配置。');
    notice();toast('请查收邮件验证码');
  });
}
async function login(){
  const f=$('#login').elements;
  if(f.office.value!=='管理员'){
    const city=f.city.value.trim();
    if(!centers.includes(f.office.value)||city!==cityOf(f.office.value))
      throw Error('简称不匹配，请输入所选办事处的完整城市名。');
    await enterOffice(f.office.value,city);
    return;
  }
  await connect();
  const email=f.email.value.trim();
  const {error}=config.emailOtp?
    await client.auth.verifyOtp({email,token:f.token.value.trim(),type:'email'}):
    await client.auth.signInWithPassword({email,password:f.password.value});
  (f.token||f.password).value='';
  if(error)throw Error('登录未成功，请核对账号、凭证和网络。');
  try{await refresh(false,f.office.value)}
  catch(e){await client.auth.signOut({scope:'local'});throw e}
}
async function enterOffice(office,city){
  officeEntry={p_office:office,p_city:city};
  try{await refresh(false,office)}
  catch(e){officeEntry=null;throw e}
  sessionStorage.setItem(officeStorage,office);
}
// 仅发送公开入口参数，不附带任何管理员令牌，也不创建或复用 Auth 账号。
async function officeRequest(op,row=null,data={}){
  const response=await fetch(config.url+'/rest/v1/rpc/support_office',{
    method:'POST',credentials:'omit',signal:AbortSignal.timeout(30000),
    headers:{apikey:config.publishableKey,'Content-Type':'application/json'},
    body:JSON.stringify({...officeEntry,p_op:op,p_id:row?.id??null,p_version:row?.version??null,p_data:data})
  });
  const result=await response.json();
  if(!response.ok)throw Error(result?.message||'办事处连接失败，请稍后重试。');
  return result;
}
async function query(request){
  const {data,error}=await request;
  if(error)throw Error(error.message);
  return data;
}
const table=k=>client.from('support_'+k);
const rpc=(k,args)=>query(client.rpc('support_'+k,args));
const change=(op,row,data={})=>officeEntry?officeRequest(op,row,data):
  rpc('change',{p_op:op,p_id:row?.id??null,p_version:row?.version??null,p_data:data});
const editing=()=>document.activeElement?.matches('input,textarea,select');
function markChecked(){checked=new Date().toLocaleTimeString('zh-CN',{hour12:false})}

// Poll version numbers only. Never swap the form while typing or signing.
async function refresh(quiet=false,choice='',discard=false){
  if(demo)return;
  const stamp=++epoch;
  const first=officeEntry?await officeRequest('list'):null;
  const [user,cfg]=first?[first.user,first.settings]:await Promise.all([
    query(table('members').select('office,role,display_name').maybeSingle()),
    query(table('settings').select('*').eq('id',1).maybeSingle())
  ]);
  if(!user||!cfg)throw Error('此账号未分配权限，请联系管理员。');
  if(choice&&choice!==user.office&&!(choice==='管理员'&&user.role==='admin'))
    throw Error('所选用户名与账号所属办事处不一致。');
  const old=new Map((db?.records||[]).map(r=>[r.id,r]));
  if(discard)old.delete(curId);
  const list=[];
  let after='';
  for(;;){
    let page;
    if(officeEntry)page=(after?await officeRequest('list',{id:after}):first).rows;
    else{
      let q=table('records').select('id,version').order('id').limit(200);
      if(after)q=q.gt('id',after);
      page=await query(q);
    }
    const ids=[];
    for(const row of page){
      const cached=old.get(row.id);
      if(cached?.version===row.version)list.push(cached);
      else ids.push(row.id);
    }
    for(let i=0;i<ids.length;i+=15){
      const batch=ids.slice(i,i+15);
      const rows=officeEntry?await officeRequest('read',null,batch):
        await query(table('records').select('*').in('id',batch));
      list.push(...rows.map(fromRow));
    }
    if(page.length<200)break;
    after=page.at(-1).id;
  }
  if(stamp!==epoch||(!discard&&(dirty||pending||conflict))||visibleModal()||(quiet&&(editing()||busy||setUnlock)))return;
  const changed=list.length!==db?.records.length||list.some(r=>old.get(r.id)!==r)||
    cfg.version!==db?.settings.version||JSON.stringify(user)!==JSON.stringify(me);
  me=user;db={settings:cloudSettings(cfg),records:list.sort((a,b)=>a.createdAt.localeCompare(b.createdAt))};
  if(discard)dirty=conflict=false;
  if(curId&&!getRec(curId)){view='list';curId=null;toast('该记录已删除或已不再可见',true)}
  notice();markChecked();
  if(!quiet||changed)render();else fileBar();
}
async function poll(){
  if(demo||!me||polling||busy||document.hidden||setUnlock||pending||conflict||dirty||visibleModal()||editing())return;
  polling=true;
  const stamp=epoch;
  try{await refresh(true)}catch(e){if(epoch===stamp+1)report(e)}
  finally{polling=false}
}
function syncNow(){run(async()=>{
  if(setUnlock)throw Error('请先保存或取消设置。');
  flushDetail();await flush();await refresh();
})}
function reloadDraft(){run(async()=>{
  if(!pending&&confirm('读取云端将舍弃当前草稿，确认已备份？'))await refresh(false,'',true);
})}
function saveDB(){
  if(demo){fileBar();return}
  dirty=true;revision++;epoch++;clearTimeout(timer);
  fileBar();
  if(!conflict)timer=setTimeout(()=>flush().catch(report),650);
}
async function sendEdits(){
  while(dirty){
    if(conflict)throw Error('VERSION_CONFLICT');
    const r=getRec(curId), seq=revision;
    if(!r?.project.trim())throw Error('请填写项目名称再保存。');
    const saved=fromRow(await change('edit',r,bodyOf(r)));
    // Preserve keystrokes made during the request and immediately commit the next version.
    dirty=seq!==revision;
    if(dirty)Object.assign(saved,bodyOf(r));
    Object.assign(r,saved);
    markChecked();notice();
  }
}
function flush(){
  clearTimeout(timer);
  if(pending)return pending;
  if(!dirty)return Promise.resolve();
  pending=sendEdits().catch(e=>{
    if(/VERSION_CONFLICT|记录不存在|记录不可用|已被删除/.test(e.message))conflict=true;
    throw e;
  }).finally(()=>{pending=null;fileBar()});
  fileBar();return pending;
}
function saveNow(){run(async()=>{
  if(setUnlock)await saveSettings();
  else{flushDetail();await flush();if(!demo)await refresh()}
  toast(demo?'仅本页试用，不保存到云端':'已保存到云端');
})}
function go(v,id){run(async()=>{
  if(setUnlock&&!confirm('放弃正在修改的设置？'))return;
  flushDetail();await flush();
  view=v;curId=id||null;setUnlock=false;render();scrollTo(0,0);
  if(!demo)await refresh();
})}
function exitTool(){run(async()=>{
  if(demo){if(!confirm('退出会清空本页试用数据。是否退出？'))return}
  else{
    if((dirty||setUnlock||conflict)&&!confirm('仍有未提交的修改，请先备份。确认放弃并退出？'))return;
    clearTimeout(timer);if(pending)await pending;
    if(officeEntry)sessionStorage.removeItem(officeStorage);
    else{
      const {error}=await client.auth.signOut({scope:'local'});
      if(error)throw Error('退出未完成，请关闭此标签页。');
    }
  }
  dirty=conflict=setUnlock=busy=false;location.reload();
})}
function addRecord(){
  $('#modalBox').innerHTML=`<form id="create"><h3>提出支持需求</h3><div class="grid">
    <label class="f">被支持办事处<select name="to" ${admin()?'':'disabled'}>${officeOpts(admin()?db.settings.offices[0].name:me.office)}</select></label>
    <label class="f">支持办事处（可稍后选）<select name="from">${officeOpts('','请选择')}</select></label>
    <label class="f">项目名称<input name="project" required maxlength="150"></label>
    <label class="f">需求人数<input name="count" type="number" required min="1" max="99" value="1"></label></div>
    <p class="muted">${officeEntry?'本记录将向双方简称入口公开，请勿输入敏感资料。':
      admin()&&!demo?'新建记录默认不向简称入口开放，可在详情页手动开启。':'选择支持办事处后，对方可查看和填写这条需求。'}</p>
    <div class="bar"><button class="b ok">创建并填写</button><button type="button" class="b g" onclick="closeModal()">取消</button></div></form>`;
  $('#modal').style.display='flex';
  $('#create').onsubmit=e=>{
    e.preventDefault();
    const f=e.target.elements;
    run(async()=>{
      let r=newRecord();
      Object.assign(r,{supportedOffice:f.to.value,supportOffice:f.from.value,project:f.project.value.trim(),
        reqCount:+f.count.value,persons:Array.from({length:+f.count.value},blankP)});
      if(!r.project||r.supportedOffice===r.supportOffice)throw Error('请填写项目并选择不同的办事处。');
      if(!demo){r=fromRow(await change('create',null,bodyOf(r)));markChecked();notice()}
      db.records.push(r);closeModal();view='detail';curId=r.id;render();scrollTo(0,0);
    });
  };
}
function sharingBar(r){
  if(demo)return '';
  const hint=r.officeShared?'已向双方简称入口公开，任何人可选对应中心访问。请勿填写敏感信息或使用真实签名。':'未向办事处简称入口开放';
  return `<div class="bar"><small>${hint}</small>${admin()&&(!r.settledPeriod||r.officeShared)?
    `<button class="b g" onclick="toggleSharing()">${r.officeShared?'关闭简称访问':'开放给办事处'}</button>`:''}</div>`;
}
function toggleSharing(){run(async()=>{
  const r=getRec(curId);
  if(!admin()||!r||demo)return;
  const enabled=!r.officeShared;
  if(!confirm(enabled?'任何人选择参与中心并输入城市名，就能查看这条记录（包括人员、签字和日志）、修改及签字。确认内容可以公开？':'关闭后，简称入口将不能再读取或修改此记录，已下载的副本不会被收回。'))return;
  flushDetail();await flush();
  Object.assign(r,fromRow(await change('share',r,{enabled})));
  markChecked();notice();render();
})}
function delRecord(id){run(async()=>{
  const r=getRec(id);
  if(!admin()||!r||r.settledPeriod)throw Error('只有管理员能删除未结算的台账。');
  if(!confirm(`删除 ${r.no}「${r.project}」及所含签字？建议先备份本条记录。`)||
     !confirm('删除后不能恢复。确认删除？'))return;
  await flush();
  if(!demo)await change('delete',r);
  db.records=db.records.filter(row=>row!==r);
  curId=null;view='list';render();toast('记录已删除');
})}
function confirmSign(){run(async()=>{
  if(!signCtx||!hasInk)throw Error('请先手写签名。');
  const {id,st,role}=signCtx,r=getRec(id);
  if(!r||!canSign(r,role)||sigValid(r,st,role))throw Error('此签字位置不可用。');
  await flush();
  const img=await shrinkSig($('#pad').toDataURL('image/png'));
  if(demo){
    r.sigs[st][role]={name:'演示签字',img,time:nowISO(),hash:stageHash(r,st),
      content:signedContent(r,st),office:role===SUP?r.supportOffice:r.supportedOffice};
    log(r,'演示签字');r.updatedAt=nowISO();
  }else{
    Object.assign(r,fromRow(await change('sign',r,{stage:st,role,img})));
    markChecked();notice();
  }
  closeModal();render();toast(demo?'试用签字已记录':'签字已存云端');
})}
const closeSettle=()=>settle(true);
const reopenSettle=()=>settle(false);
function settle(close){run(async()=>{
  const s=settleData(),period=periodLabel(sYear,sHalf);
  const rows=close?s.ok.filter(r=>!r.settledPeriod):db.records.filter(r=>r.settledPeriod===period);
  if(!admin()||!rows.length||(close&&s.un.length))throw Error('请核对权限和本期未确认的记录。');
  if(!confirm(`确认${close?'结算并锁定':'解锁'} ${period} 的 ${rows.length} 条记录？`))return;
  if(demo){
    rows.forEach(r=>{r.settledPeriod=close?period:'';log(r,close?'结算':'解锁')});render();
  }else{
    await rpc('settle',{p_period:period,p_close:close,p_versions:versions(rows)});await refresh();
  }
})}
function unlockSettings(){if(admin()){setUnlock=true;render()}}
async function configure(s){
  if(!admin())throw Error('只有管理员可以修改设置。');
  if(!(s.price>0)||s.offices.length<2||s.offices.some(o=>!o.name)||new Set(s.offices.map(o=>o.name)).size!==s.offices.length)
    throw Error('请输入正单价和至少两个不同的办事处。');
  if(demo)db.settings=s;
  else db.settings=cloudSettings(await rpc('configure',{p_data:{
    version:db.settings.version,price:s.price,org_name:s.orgName,offices:s.offices.map(o=>o.name),
    managers:Object.fromEntries(s.offices.map(o=>[o.name,o.manager||'']))
  }}));
}
async function saveSettings(){
  const offices=$('#sOff').value.split('\n').map(l=>l.trim()).filter(Boolean).map(l=>{
    const [name,...mgr]=l.split(/[,，]/);return {name:name.trim(),manager:mgr.join(',').trim()};
  });
  await configure({price:+$('#sPrice').value,orgName:$('#sOrg').value.trim(),offices});
  setUnlock=false;if(!demo){markChecked();notice()}render();
}
function clearAllData(){run(async()=>{
  if(!admin()||!confirm('清空所有台账及签字？基本设置保留，请先导出备份。')||
     prompt('此操作不可恢复。请输入“清空全部记录”确认：')!=='清空全部记录')return;
  if(!demo)await rpc('restore',{p_rows:[],p_versions:versions(db.records),p_clear:true});
  db.records=[];render();toast('已清空记录');
})}
function safeRecord(row){
  if(!row||typeof row.no!=='string'||!row.no||!row.createdAt||!row.updatedAt)throw Error('记录编号或时间缺失。');
  const r=normRec(structuredClone(row));
  if(!r.persons.length)r.persons=[blankP()];
  if(typeof r.project!=='string'||typeof r.supportedOffice!=='string'||!r.project.trim())
    throw Error('备份中的项目或申请方缺失。');
  if(r.persons.length>99)throw Error('人员数量超过限制。');
  for(const p of r.persons){
    for(const key of ['plannedStart','plannedEnd','depart','onsiteStart','onsiteEnd','ret'])
      if(typeof p[key]!=='string'||(p[key]&&!/^\d{4}-\d{2}-\d{2}$/.test(p[key])))throw Error('备份日期不正确。');
  }
  for(const st of [PRE,POST])for(const role of [SUP,SPD]){
    const img=r.sigs[st][role]?.img;
    if(img&&!/^data:image\/png;base64,[a-z0-9+/=]+$/i.test(img))throw Error('不支持的签名图片。');
  }
  return r;
}
async function restore(list){
  if(!admin()||!Array.isArray(list))throw Error('请用管理员账号选择正确的 JSON 备份。');
  const original=db,changes=new Map();
  // Work on a clone; an invalid backup or a rejected transaction cannot change the live list.
  db=structuredClone(original);
  try{
    for(const item of list){
      const inc=safeRecord(item);
      const existing=db.records.find(r=>r.id===inc.id||r.no===inc.no&&Date.parse(r.createdAt)===Date.parse(inc.createdAt));
      if(existing?.settledPeriod)continue;
      if(existing?.officeShared)throw Error(`请先在 ${existing.no} 详情中关闭简称访问，再覆盖导入。`);
      if(existing){
        inc.id=existing.id;inc.no=existing.no;
        for(const st of [PRE,POST])for(const role of [SUP,SPD])
          if(existing.sigs[st][role])inc.sigs[st][role]=existing.sigs[st][role];
      }else{
        inc.id=crypto.randomUUID();
        const no=inc.no;let count=0;
        while(db.records.some(r=>r.no===inc.no))inc.no=no+'-import'+(++count);
      }
      mergeIn([inc]);
      changes.set(inc.id,getRec(inc.id));
    }
  }finally{db=original}
  if(!changes.size)return 0;
  if(demo){
    db.records=db.records.filter(r=>!changes.has(r.id)).concat([...changes.values()]);
  }else{
    const updated=db.records.filter(r=>changes.has(r.id));
    const rows=[...changes.values()].map(r=>({id:getRec(r.id)?.id||null,no:r.no,body:bodyOf(r),unit:+r.unit||db.settings.price,
      sigs:r.sigs,period:r.settledPeriod||'',log:r.log||[],created_at:r.createdAt,updated_at:r.updatedAt}));
    await rpc('restore',{p_rows:rows,p_versions:versions(updated),p_clear:false});
    await refresh();
  }
  return changes.size;
}
function importFile(input){
  const f=input.files[0];input.value='';
  if(!f||!admin())return;
  run(async()=>{
    if(setUnlock)throw Error('请先保存或取消设置。');
    let data;
    try{data=JSON.parse(await f.text())}catch{throw Error('无法读取 JSON 备份。')}
    if(!Array.isArray(data?.records))throw Error('备份没有记录列表。');
    if(!confirm(`确认将 ${data.records.length} 条记录及签字合并到${demo?'当前试用页':'共享云端'}？已结算的同条记录会跳过，请先备份。`))return;
    const n=await restore(data.records);
    if(data.settings&&confirm(`已处理 ${n} 条。是否同时覆盖单价、抬头和办事处设置？`)){
      await configure(data.settings);
    }
    render();toast(`已处理 ${n} 条记录`);
  });
}
function loadDemo(){run(async()=>{
  if(!admin()||!confirm(`确认向${demo?'本页':'云端'}追加三条带模拟签字的演示记录？`))return;
  const original=db;
  let rows;
  try{
    db={...original,records:original.records.slice()};demoRows();rows=db.records.slice(-3);
  }finally{db=original}
  await restore(rows);
  view='list';setUnlock=false;render();
})}
window.addEventListener('beforeunload',e=>{
  if(dirty||pending||setUnlock||busy||signCtx&&hasInk){e.preventDefault();e.returnValue=''}
});
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)poll();
  else if(dirty&&!conflict)flush().catch(report);
});
window.addEventListener('online',poll);
setInterval(poll,15000);
(async()=>{
  const office=configured&&sessionStorage.getItem(officeStorage);
  if(centers.includes(office)){
    try{await enterOffice(office,cityOf(office));return}
    catch(e){sessionStorage.removeItem(officeStorage);report(e);welcome();return}
  }
  if(configured&&sessionStorage.getItem('support:'+config.url)){
    try{
      await connect();
      if((await client.auth.getSession()).data.session){await refresh();return}
    }catch(e){report(e)}
  }
  welcome();
})();

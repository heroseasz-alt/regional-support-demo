'use strict';

// The password service receives only POST bodies. It never uses the admin Auth session.
async function officeApi(method,args){
  if(!configured||location.protocol!=='https:')throw Error('请使用正式 HTTPS 网址。');
  const response=await fetch(`${config.url}/rest/v1/rpc/support_password_${method}`,{
    method:'POST',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(30000),
    headers:{apikey:config.publishableKey,'Content-Type':'application/json'},
    body:JSON.stringify(args)
  });
  const result=await response.json();
  if(!response.ok){
    if(result?.message==='OFFICE_EXPIRED')throw Error('OFFICE_EXPIRED');
    if(method==='access'&&result?.code==='P0001')throw Error(result.message);
    throw Error('无法连接办事处服务，请刷新网页或联系管理员。');
  }
  return result;
}

function officeRequest(op,row=null,data={}){
  return officeApi('access',{p_token:officeEntry,p_op:op,p_id:row?.id??null,
    p_version:row?.version??null,p_data:data});
}

async function enterOffice(token,office=''){
  if(!/^[a-f0-9]{64}$/.test(token))throw Error('OFFICE_EXPIRED');
  officeEntry=token;
  try{
    await refresh(false,office);
    sessionStorage.setItem(officeStorage,token);
  }catch(e){officeEntry=null;throw e}
}

function expireOffice(){
  sessionStorage.removeItem(officeStorage);
  if(!officeEntry){notice('登录已失效，请重新登录。');return}
  // A revoked session must not keep displaying the previous office's cached records.
  clearTimeout(timer);
  epoch++;officeEntry=null;db=null;me=null;
  dirty=conflict=setUnlock=false;
  curId=null;view='list';signCtx=null;hasInk=false;
  $('#modal').style.display='none';
  for(const id of ['modalBox','nav','fileBar','printArea'])$('#'+id).replaceChildren();
  welcome();
  notice('密码已重置或登录已过期，请使用当前密码重新登录。');
}

function resetMailto(email,office){
  if(!/^[A-Za-z0-9_+.-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email))return '';
  const subject=office+'密码重置申请';
  const body=`管理员您好：\r\n\r\n申请办事处：${office}\r\n登录密码遗忘，请核实申请人身份后重置密码。\r\n申请人及联系电话：\r\n\r\n请勿在邮件中填写密码。`;
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
function forgotPassword(){
  const office=$('#login').elements.office.value;
  if(!centers.includes(office))return;
  run(async()=>{
    const email=await officeApi('contact',{});
    const url=resetMailto(email,office);
    if(!url)throw Error('管理员尚未设置重置收件邮箱，请直接联系管理员。');
    $('#modalBox').innerHTML=`<h3>申请重置办事处密码</h3>
      <p>${esc(office)}</p><p>收件人：${esc(email)}</p>
      <p>请在邮件客户端补充申请人和联系方式，再点击发送。请勿填写密码。发送申请不会自动修改密码。</p>
      <div class="bar"><a class="b" id="resetMail" href="${esc(url)}">打开邮件客户端</a>
      <button class="b g" onclick="closeModal()">关闭</button></div>`;
    $('#modal').style.display='flex';
  });
}

// Passwords, hashes and tokens never enter db, the backup object or the status list.
let passwordInfo=null;
function passwordPanel(){
  if(!admin()||demo)return '';
  const info=passwordInfo;
  return `<section class="card" id="passwordPanel"><div class="bar"><h3>办事处密码管理</h3>
    <button class="b g" onclick="loadPasswordInfo()" ${setUnlock?'disabled':''}>${info?'刷新状态':'查看与设置'}</button></div>
    <p class="muted">只有管理员可设置或重置。无法查看原密码。重置后，该办事处所有设备需重新登录。</p>
    ${!info||setUnlock?'':`<div class="bar"><span>重置收件邮箱：${esc(info.contact||'未设置')}</span>
      <button class="b g" onclick="editContact()">设置收件邮箱</button></div>
      <table><thead><tr><th>办事处</th><th>负责人</th><th>密码状态</th><th>最后修改时间</th><th>操作</th></tr></thead>
      <tbody>${info.offices.map((o,i)=>`<tr><td>${esc(o.office)}</td><td>${esc(o.manager||'未设置')}</td>
        <td>${o.revision?'已设置':'未设置'}</td><td>${o.changed_at?esc(fmtT(o.changed_at)):'—'}</td>
        <td><button class="b ${o.revision?'g':''}" onclick="editPassword(${i})">${o.revision?'修改 / 重置':'设置密码'}</button></td></tr>`).join('')}</tbody></table>`}
    </section>`;
}
async function passwordAdmin(action,office=null,value=null,expected=null){
  if(!admin()||demo||setUnlock)throw Error('请使用管理员账号并先保存或取消基本设置。');
  const {data,error}=await client.rpc('support_password_admin',{
    p_action:action,p_office:office,p_value:value,p_expected:expected
  });
  if(error){
    if(error.message==='PASSWORD_CHANGED')throw Error('另一位管理员已经修改，请关闭窗口并刷新状态。');
    if(error.code==='P0001')throw Error(error.message);
    throw Error('操作未确认，请刷新状态后核对。');
  }
  passwordInfo=data;
  const panel=$('#passwordPanel');
  if(panel)panel.outerHTML=passwordPanel();
}
function loadPasswordInfo(){run(()=>passwordAdmin('status'))}
function credentialDialog(html,save){
  if(!admin()||demo||setUnlock||!passwordInfo)return;
  $('#modalBox').innerHTML=`<form id="passwordEdit" autocomplete="off">${html}
    <div class="bar"><button type="button" class="b g" onclick="closeModal()">取消</button>
    <button class="b ok" type="submit">确认保存</button></div></form>`;
  $('#modal').style.display='flex';
  const form=$('#passwordEdit');
  form.onsubmit=event=>{
    event.preventDefault();
    run(async()=>{await save(form.elements);closeModal();notice();toast('已保存')});
  };
}
function editContact(){
  const info=passwordInfo;
  credentialDialog(`<h3>密码重置收件邮箱</h3>
    <p class="note">此邮箱将在“忘记密码”中公开，建议使用部门公用邮箱。留空保存可停用。请通过其他渠道确认申请人身份。</p>
    <label class="f">管理员收件邮箱<input name="recipient" type="email" maxlength="254" value="${esc(info.contact)}"></label>`,
    fields=>passwordAdmin('contact',null,fields.recipient.value.trim(),info.contact_version));
}
function editPassword(index){
  const office=passwordInfo.offices[index];
  credentialDialog(`<h3>${office.revision?'重置':'设置'}密码 · ${esc(office.office)}</h3>
    <p class="note">至少 12 个字符，包含数字和非数字，最多 72 字节。请为每个中心设置不同的密码，通过安全渠道单独告知负责人。${office.revision?'保存将使本中心所有旧登录失效。':''}</p>
    <label class="f">新密码<input type="password" autocomplete="new-password" name="nextPassword" required minlength="12" maxlength="72"></label>
    <label class="f">再次输入新密码<input type="password" autocomplete="new-password" name="repeatPassword" required minlength="12" maxlength="72"></label>`,
    async fields=>{
      const next=fields.nextPassword.value;
      if(next!==fields.repeatPassword.value)throw Error('两次输入的密码不一致。');
      if([...next].length<12||next.trim()!==next||new TextEncoder().encode(next).length>72||
         !/[0-9]/.test(next)||!/[^0-9\s]/.test(next))throw Error('请检查密码长度和数字组合，首尾不能有空格。');
      fields.nextPassword.value=fields.repeatPassword.value='';
      await passwordAdmin('set',office.office,next,office.revision);
    });
}

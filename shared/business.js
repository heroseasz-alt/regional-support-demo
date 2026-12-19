'use strict';
const centers=[
  "哈尔滨区域客服中心",
  "长春区域客服中心",
  "沈阳区域客服中心",
  "北京区域客服中心",
  "天津区域客服中心",
  "太原区域客服中心",
  "石家庄区域客服中心",
  "呼和浩特区域客服中心",
  "济南区域客服中心",
  "南京区域客服中心",
  "杭州区域客服中心",
  "合肥区域客服中心",
  "上海区域客服中心",
  "昆明区域客服中心",
  "贵阳区域客服中心",
  "重庆区域客服中心",
  "成都区域客服中心",
  "西安区域客服中心",
  "乌鲁木齐区域客服中心",
  "兰州区域客服中心",
  "银川区域服务中心",
  "长沙区域客服中心",
  "郑州区域客服中心",
  "武汉区域客服中心",
  "南昌区域客服中心",
  "广州区域客服中心",
  "深圳区域客服中心",
  "南宁区域客服中心",
  "海口区域客服中心",
  "福州区域客服中心"
];
const PRE='pre',POST='post',SUP='support',SPD='supported';
let db;
let view='list',curId=null,flt={month:'',office:'',status:'',q:''},setUnlock=false;
let mMonth=new Date().toISOString().slice(0,7);
let sYear=new Date().getFullYear(),sHalf=(new Date().getMonth()<6?1:2);
const $=s=>document.querySelector(s);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nowISO=()=>new Date().toISOString();
const fmtT=t=>t?new Date(t).toLocaleString('zh-CN',{hour12:false}):'';
const money=n=>(Number(n)||0).toLocaleString('zh-CN');
function d2n(s){const[a,b,c]=s.split('-').map(Number);return Date.UTC(a,b-1,c)/86400000}
/* 规则:出发与返回合计算1天,中间日历天数照计;同一天计1天 => 返回日-出发日(至少1天) */
function calcDays(a,b){if(!a||!b)return 0;const n=d2n(b)-d2n(a);if(n<0)return 0;return Math.max(1,n)}
function cyrb53(str,seed=0){let h1=0xdeadbeef^seed,h2=0x41c6ce57^seed;for(let i=0;i<str.length;i++){const ch=str.charCodeAt(i);h1=Math.imul(h1^ch,2654435761);h2=Math.imul(h2^ch,1597334677)}h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909);return(4294967296*(2097151&h2)+(h1>>>0)).toString(16).toUpperCase()}

/* ============ 记录模型 ============ */
function blankP(){return{name:'',type:'自有员工',plannedStart:'',plannedEnd:'',depart:'',onsiteStart:'',onsiteEnd:'',ret:''}}
/* 兼容旧版单人记录:自动转换为 persons 数组 */
function normRec(r){
 if(!Array.isArray(r.persons)){
  r.persons=(r.person||r.plannedStart||r.depart)?[{name:r.person||'',type:r.personType||'自有员工',plannedStart:r.plannedStart||'',plannedEnd:r.plannedEnd||'',depart:r.depart||'',onsiteStart:r.onsiteStart||'',onsiteEnd:r.onsiteEnd||'',ret:r.ret||''}]:[];
  ['person','personType','plannedStart','plannedEnd','depart','onsiteStart','onsiteEnd','ret'].forEach(k=>delete r[k]);
 }
 r.persons=r.persons.map(p=>Object.assign(blankP(),p));
 r.sigs??={};r.sigs.pre??={};r.sigs.post??={};
 r.reqCount=Math.min(99,Math.max(1,parseInt(r.reqCount)||1));
 return r;
}
const PL=r=>r.persons.filter(p=>p.name);
const pDays=p=>calcDays(p.depart,p.ret);
const pPlan=p=>calcDays(p.plannedStart,p.plannedEnd);
const totalDays=r=>PL(r).reduce((a,p)=>a+pDays(p),0);
const planTotal=r=>PL(r).reduce((a,p)=>a+pPlan(p),0);
const amountOf=r=>totalDays(r)*(Number(r.unit)||0);
const pNames=r=>PL(r).map(p=>p.name).join('、');
const maxD=a=>a.filter(Boolean).sort().pop()||'';
const minD=a=>a.filter(Boolean).sort()[0]||'';
const actRange=r=>{const P=PL(r),a=minD(P.map(p=>p.depart)),b=maxD(P.map(p=>p.ret));return a&&b?a+' ~ '+b:''};
const planRange=r=>{const P=PL(r),a=minD(P.map(p=>p.plannedStart)),b=maxD(P.map(p=>p.plannedEnd));return a&&b?a+' ~ '+b:''};
const recEnd=r=>{const P=PL(r);return(actualDone(r)?maxD(P.map(p=>p.ret)):'')||maxD(P.map(p=>p.plannedEnd))||maxD(P.map(p=>p.ret))||r.reqEnd||''};
/* 单人(需求1人且应答1人)与多人使用不同的校验码格式 */
const isSingle=r=>PL(r).length<=1&&r.reqCount<=1;
function preData(r){
 const P=PL(r),b=[r.no,r.supportedOffice,r.supportOffice,r.project];
 if(isSingle(r)){const p=P[0]||{};return b.concat([p.name,p.type,p.plannedStart,p.plannedEnd]).join('|')}
 return b.concat(['N'+r.reqCount],P.map(p=>[p.name,p.type,p.plannedStart,p.plannedEnd].join(',')).join(';')).join('|');
}
function postData(r){
 const P=PL(r);
 if(isSingle(r)){const p=P[0]||{};return preData(r)+'#'+[p.depart,p.onsiteStart,p.onsiteEnd,p.ret,r.unit,totalDays(r),amountOf(r)].join('|')}
 return preData(r)+'#'+P.map(p=>[p.depart,p.onsiteStart,p.onsiteEnd,p.ret,pDays(p)].join(',')).join(';')+'#'+[r.unit,totalDays(r),amountOf(r)].join('|');
}
const stageHash=(r,st)=>cyrb53(st===PRE?preData(r):postData(r));
// 签署时的内容随签字存档，后续填写不影响已有签字。
function sigValid(r,st,role){const s=r.sigs?.[st]?.[role];return !!(s&&(s.name||s.img))}
function signedContent(r,st){
 return JSON.stringify([st===PRE?preData(r):postData(r),r.reqCount,r.reqStart,r.reqEnd,r.reqNote,r.respNote,
  st===PRE?(r.unit||db.settings.price):r.extraNote]);
}
// 旧记录只存了校验码。在第一次编辑前，记下仍与原签字匹配的办事处和内容。
function rememberLegacySignatures(r){
 for(const st of [PRE,POST])for(const role of [SUP,SPD]){
  const s=r.sigs[st][role];
  if(!s||s.content!=null||s.hash!==stageHash(r,st))continue;
  s.office=role===SUP?r.supportOffice:r.supportedOffice;
  s.content=signedContent(r,st);
 }
}
const both=(r,st)=>sigValid(r,st,SUP)&&sigValid(r,st,SPD);
const anySig=(r,st)=>sigValid(r,st,SUP)||sigValid(r,st,SPD);
const responded=r=>!!(r.supportOffice&&PL(r).length&&PL(r).every(p=>p.plannedStart&&p.plannedEnd));
const actualDone=r=>!!(PL(r).length&&PL(r).every(p=>p.depart&&p.ret&&p.onsiteStart&&p.onsiteEnd));
const ready=r=>both(r,PRE)&&both(r,POST)&&!validatePre(r)&&!validatePost(r);
function status(r){
 if(r.settledPeriod)return['已结算','t-purple'];
 if(!responded(r)||validatePre(r))return['待应答','t-gray'];
 if(!both(r,PRE))return anySig(r,PRE)?['事前确认中','t-orange']:['待事前确认','t-blue'];
 if(!actualDone(r)||validatePost(r))return['待实际记录','t-blue'];
 if(both(r,POST))return['双方已确认·可结算','t-green'];
 return anySig(r,POST)?['事后确认中','t-orange']:['待事后确认','t-blue'];
}
function log(r,t){(r.log=r.log||[]).push({t:nowISO(),m:t})}
function nextRecordNo(date){
 const two=n=>String(n).padStart(2,'0');
 const prefix=`${date.getFullYear()}${two(date.getMonth()+1)}${two(date.getDate())}-`;
 const seq=no=>no?.startsWith(prefix)&&/^\d+$/.test(no.slice(prefix.length))?Number(no.slice(prefix.length)):0;
 const next=db.records.reduce((max,r)=>Math.max(max,seq(r.no)),seq(db.lastNo))+1;
 return prefix+two(next);
}
function newRecord(){
 const date=new Date(),createdAt=date.toISOString();
 db.lastNo=nextRecordNo(date);
 const r={id:'r'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),no:db.lastNo,createdAt,updatedAt:createdAt,
  supportedOffice:db.settings.offices[0]?db.settings.offices[0].name:'',project:'',reqStart:'',reqEnd:'',reqNote:'',reqCount:1,
  supportOffice:'',persons:[],respNote:'',
  unit:'',extraNote:'',sigs:{pre:{},post:{}},settledPeriod:'',log:[]};
 log(r,'提出支持需求(创建记录)');return r;
}
const getRec=id=>db.records.find(r=>r.id===id);
function validatePre(r){
 if(!r.supportedOffice||!r.supportOffice)return'请选择支持办事处和被支持办事处';
 if(r.supportOffice===r.supportedOffice)return'支持方与被支持方不能是同一办事处';
 if(!r.project)return'请填写项目名称';
 if(!(r.reqCount>=1))return'请填写需求人数';if(r.persons.some(p=>!p.name&&(p.plannedStart||p.plannedEnd)))return'有人员行未填写姓名,请补充姓名或删除该行';if(!PL(r).length)return'请至少填写1名支持人员姓名';const nm=PL(r).map(p=>p.name);if(new Set(nm).size!==nm.length)return'支持人员姓名重复,请核对';for(const p of PL(r)){if(!p.plannedStart||!p.plannedEnd)return`请填写“${p.name}”的计划支持起止日期`;if(p.plannedEnd<p.plannedStart)return`“${p.name}”的计划结束日期不能早于开始日期`}

 return''}
function validatePost(r){
 if(!PL(r).length)return'请先完成支持方应答';for(const p of PL(r)){if(!p.depart||!p.onsiteStart||!p.onsiteEnd||!p.ret)return`请填写“${p.name}”的去程、现场支持起止、返程日期`;if(!(p.depart<=p.onsiteStart&&p.onsiteStart<=p.onsiteEnd&&p.onsiteEnd<=p.ret))return`“${p.name}”日期顺序应为:去程 ≤ 现场开始 ≤ 现场结束 ≤ 返程`}
 if(!(Number(r.unit)>0))return'结算单价无效';return''}

/* ============ 导航 ============ */
const TABS=[['list','支持台账'],['monthly','月度对账'],['settle','半年结算'],['settings','设置与数据']];
function render(){
 $('#nav').innerHTML=TABS.map(([k,n])=>`<button class="${(view===k||(view==='detail'&&k==='list'))?'on':''}" onclick="go('${k}')">${n}</button>`).join('');
 const f={list:rList,detail:rDetail,monthly:rMonthly,settle:rSettle,settings:rSettings}[view];
 $('#app').innerHTML=f();
 if(view==='detail')bindDetail();
 fileBar();
}
const officeOpts=(sel,blank)=>(blank?`<option value="">${blank}</option>`:'')+
 (sel&&!db.settings.offices.some(o=>o.name===sel)?`<option selected>${esc(sel)}</option>`:'')+
 db.settings.offices.map(o=>`<option ${o.name===sel?'selected':''}>${esc(o.name)}</option>`).join('');
const tag=s=>`<span class="tag ${s[1]}">${s[0]}</span>`;
const sigMark=(r,st)=>`<span class="sig ${sigValid(r,st,SUP)?'y':'n'}">${sigValid(r,st,SUP)?'✔':'○'}支持方</span><span class="sig ${sigValid(r,st,SPD)?'y':'n'}">${sigValid(r,st,SPD)?'✔':'○'}被支持方</span>`;

/* ============ 台账 ============ */
function filtered(){
 return db.records.filter(r=>{
  const m=recEnd(r).slice(0,7);
  if(flt.month&&m!==flt.month)return false;
  if(flt.office&&r.supportOffice!==flt.office&&r.supportedOffice!==flt.office)return false;
  if(flt.status&&status(r)[0]!==flt.status)return false;
  if(flt.q&&!(r.no+r.project+pNames(r)).includes(flt.q))return false;return true}).sort((a,b)=>(b.createdAt||'').localeCompare(a.createdAt||'')||b.no.localeCompare(a.no,undefined,{numeric:true}));
}
function rList(){
 const rows=filtered();
 const sts=['待应答','待事前确认','事前确认中','待实际记录','待事后确认','事后确认中','双方已确认·可结算','已结算'];
 return`<div class="card"><div class="bar">
  <label class="f">月份<input type="month" value="${flt.month}" onchange="flt.month=this.value;render()"></label>
  <label class="f">办事处<select onchange="flt.office=this.value;render()">${officeOpts(flt.office,'全部')}</select></label>
  <label class="f">状态<select onchange="flt.status=this.value;render()"><option value="">全部</option>${sts.map(s=>`<option ${flt.status===s?'selected':''}>${s}</option>`).join('')}</select></label>
  <label class="f">搜索(序号/项目/人员)<input value="${esc(flt.q)}" onchange="flt.q=this.value;render()"></label>
  <button class="b g" onclick="flt={month:'',office:'',status:'',q:''};render()">清除筛选</button>
  <span style="flex:1"></span>
  <button class="b ok" onclick="addRecord()">＋ 提出支持需求</button>
  <button class="b g" onclick="exportLedger(filtered())">导出台账(Excel/CSV)</button>
 </div>
 <table><tr><th>序号</th><th>状态</th><th>支持办事处</th><th>被支持办事处</th><th>项目</th><th>人员</th><th>去程~返程</th><th class="n">人天</th><th class="n">金额(元)</th><th>事前签字</th><th>事后签字</th>${admin()?'<th>操作</th>':''}</tr>
 ${rows.map(r=>`<tr class="click" onclick="go('detail','${r.id}')"><td>${esc(r.no)}</td><td>${tag(status(r))}</td><td>${esc(r.supportOffice)||'<span class=muted>待应答</span>'}</td><td>${esc(r.supportedOffice)}</td><td>${esc(r.project)}</td><td>${esc(pNames(r))}${PL(r).length>1?' <span class="muted">('+PL(r).length+'人)</span>':''}</td>
 <td>${actRange(r)||(planRange(r)?'<span class=muted>计划 '+planRange(r)+'</span>':'')}</td>
 <td class="n">${totalDays(r)||''}</td><td class="n">${totalDays(r)?money(amountOf(r)):''}</td><td>${responded(r)||anySig(r,PRE)?sigMark(r,PRE):''}</td><td>${actualDone(r)||anySig(r,POST)?sigMark(r,POST):''}</td>${admin()?`<td><button class="b r" onclick="event.stopPropagation();delRecord('${r.id}')" ${r.settledPeriod?'disabled':''}>删除</button></td>`:''}</tr>`).join('')||'<tr><td colspan="11" class="muted" style="text-align:center;padding:24px">暂无记录。点击“提出支持需求”开始,或到“设置与数据”载入演示数据。</td></tr>'}
 </table></div>`;
}
/* ============ 详情 ============ */
function rDetail(){
 const r=getRec(curId);if(!r){return'<div class="card">记录不存在</div>'}

 const settled=!!r.settledPeriod,lockPre=settled,lockPost=settled;
 const d=(l)=>l?'disabled':'';
 const inp=(n,t,l,extra='')=>`<input data-f="${n}" type="${t}" value="${esc(r[n])}" ${d(l)} ${extra}>`;
 const unit=r.unit||db.settings.price;
 if(!settled)while(r.persons.length<r.reqCount)r.persons.push(blankP());
 const pin=(i,n,t,l)=>`<input data-p="${i}.${n}" type="${t}" value="${esc(r.persons[i][n])}" ${d(l)}>`;
 const pTypeSel=i=>`<select data-p="${i}.type" ${d(lockPre)}>${['自有员工','长期第三方'].map(x=>`<option ${r.persons[i].type===x?'selected':''}>${x}</option>`).join('')}</select>`;
 const nResp=PL(r).length;
 const cntWarn=nResp&&nResp!==r.reqCount?`<div class="note">需求 ${r.reqCount} 人,当前已应答 ${nResp} 人,人数不一致。请与被支持方确认后再签字。</div>`:'';
 const planRows=r.persons.map((p,i)=>`<tr><td>${i+1}</td><td>${pin(i,'name','text',lockPre)}</td><td>${pTypeSel(i)}</td><td>${pin(i,'plannedStart','date',lockPre)}</td><td>${pin(i,'plannedEnd','date',lockPre)}</td><td class="n" id="pl${i}">${pPlan(p)||''}</td><td>${lockPre||r.persons.length<=1?'':`<button class="b r" onclick="delPerson(${i})">删除</button>`}</td></tr>`).join('');
 const actRows=r.persons.map((p,i)=>p.name?`<tr><td>${i+1}</td><td>${esc(p.name)} <span class="muted">(${esc(p.type)})</span></td><td>${pin(i,'depart','date',lockPost)}</td><td>${pin(i,'onsiteStart','date',lockPost)}</td><td>${pin(i,'onsiteEnd','date',lockPost)}</td><td>${pin(i,'ret','date',lockPost)}</td><td class="n" id="ad${i}">${pDays(p)||''}</td><td class="n" id="am${i}">${pDays(p)?money(pDays(p)*unit):''}</td></tr>`:'').join('');
 const sigBox=(st,role,office,title)=>{
  const s=r.sigs[st][role];
  return`<div class="sigbox"><b>${title}</b><span class="nm">${esc(s?.office||office)||'—'}</span>`+
  (sigValid(r,st,role)?`${s.img?`<img src="${esc(s.img)}">`:`<div style="height:80px;border-bottom:1px solid #ccc;font:italic 28px serif;padding-top:20px">${esc(s.name)}</div>`}<div class="nm">${s.manager?'负责人':'签字人'}:${esc(s.manager||s.name)}<br>时间:${fmtT(s.time)}</div>`
  :`<div class="muted" style="flex:1">尚未签字</div><button class="b" ${!canSign(r,role)?'disabled':''} onclick="openSign('${r.id}','${st}','${role}')">签字</button>`)+`</div>`;
 };
 return`<div class="card"><div class="bar"><button class="b g" onclick="go('list')">← 返回台账</button>
  <h3 id="recStatus" style="margin:0">${esc(r.no)} ${tag(status(r))}</h3><span style="flex:1"></span>
  <button class="b g" onclick="exportRecord(curId)">备份本条（JSON）</button>
  <button class="b g" onclick="pdfMenu('${r.id}')">导出记录（PDF版）</button>
  <button class="b r" onclick="delRecord('${r.id}')" ${!admin()||settled?'disabled':''}>删除</button>
 </div>${sharingBar(r)}${settled?`<div class="note">本记录已纳入 ${esc(r.settledPeriod)} 结算,已锁定。如需修改请先在“半年结算”撤销该期结算。</div>`:''}</div>

 <div class="card"><h3>① 提出需求 <small>需求人数 ≥ 2 即多人模式,由支持方在②中逐人填写</small></h3>
  <div class="grid">
   <label class="f">被支持办事处<select data-f="supportedOffice" disabled>${officeOpts(r.supportedOffice)}</select></label>
   <label class="f">项目名称${inp('project','text',lockPre)}</label>
   <label class="f">需求人数(人)${inp('reqCount','number',lockPre,'min="1" max="99" step="1"')}</label>
   <label class="f">需求开始日期${inp('reqStart','date',lockPre)}</label>
   <label class="f">需求结束日期(预计)${inp('reqEnd','date',lockPre)}</label>
  </div>
  <label class="f" style="margin-top:10px">需求说明(人员要求、预计天数等)<textarea data-f="reqNote" ${d(lockPre)}>${esc(r.reqNote)}</textarea></label></div>

 <div class="card"><h3 id="responseCount">② 支持方应答 <small>需求 ${r.reqCount} 人 · 已填 ${nResp} 人</small></h3>
  <div class="grid">
   <label class="f">支持办事处(派出方)<select data-f="supportOffice" ${d(lockPre||!canAssign(r))}>${officeOpts(r.supportOffice,'请选择')}</select></label>
  </div>
  <div id="countNote">${cntWarn}</div>
  <div id="plans" style="overflow-x:auto"><table class="ptab" style="margin-top:10px"><tr><th>#</th><th>支持人员姓名</th><th>人员类型</th><th>计划开始(去程)</th><th>计划结束(返程)</th><th class="n">预计天数</th><th></th></tr>${planRows}</table></div>
  ${lockPre?'':'<div style="margin-top:8px"><button class="b g" onclick="addPerson()">＋ 增加人员</button> <span class="muted">按人逐行填写，增加需求人数后自动补足行数。</span></div>'}
  <label class="f" style="margin-top:10px">应答说明<textarea data-f="respNote" ${d(lockPre)}>${esc(r.respNote)}</textarea></label></div>

 <div class="card" id="preSign"><h3>③ 事前确认签字 ${both(r,PRE)?tag(['双方已签','t-green']):''}</h3>
  <div class="note" ${responded(r)?'hidden':''}>请先完成①②再签字。</div>
  <div class="sigs">${sigBox(PRE,SUP,r.supportOffice,'支持方负责人签字')}${sigBox(PRE,SPD,r.supportedOffice,'被支持方负责人签字')}</div>
  <div class="bar" style="margin-top:10px">
   <button class="b g" onclick="printStage('${r.id}','pre')" ${responded(r)?'':'disabled'}>打印/另存PDF:事前确认单</button>
  </div></div>

 <div class="card"><div id="actualRows"><h3>④ 实际记录 <small>共 ${nResp} 人</small></h3>
  ${nResp?`<div style="overflow-x:auto"><table class="ptab"><tr><th>#</th><th>支持人员</th><th>去程日期(出发)</th><th>现场支持开始</th><th>现场支持结束</th><th>返程日期</th><th class="n">天数</th><th class="n">金额(元)</th></tr>${actRows}</table></div>`:'<div class="note">请先在②填写支持人员。</div>'}</div>
  <div class="calc">每人支持天数 = 出发与返回合计算1天 + 中间日历天数,同一天计1天;合计 <b id="cDays">${totalDays(r)}</b> 人天 ×
   单价 <b>${money(unit)}</b> 元/人/天 = 支持金额 <b id="cAmt">${money(totalDays(r)*unit)}</b> 元(由被支持方承担)</div>
  <div class="kv"><span>差旅费用:<b>由被支持办事处承担</b>,不对外结算</span></div>
  <label class="f" style="margin-top:10px">备注(如差旅、加班、延期情况说明)<textarea data-f="extraNote" ${d(lockPost)}>${esc(r.extraNote)}</textarea></label></div>

 <div class="card" id="postSign"><h3>⑤ 结算确认签字 ${ready(r)?tag(['可结算','t-green']):''}</h3>
  <div class="note" ${actualDone(r)?'hidden':''}>请先完成④再签字。</div>
  <div class="warn" ${!both(r,PRE)&&actualDone(r)?'':'hidden'}>请补签事前确认，双方签字齐全后方可结算。</div>
  <div class="sigs">${sigBox(POST,SUP,r.supportOffice,'支持方负责人签字(确认实际支持情况)')}${sigBox(POST,SPD,r.supportedOffice,'被支持方负责人签字(确认人天及金额)')}</div>
  <div class="bar" style="margin-top:10px">
   <button class="b g" onclick="printStage('${r.id}','post')" ${actualDone(r)?'':'disabled'}>打印/另存PDF:结算确认单(作台账附件)</button>
  </div>
  </div>

 <div class="card"><h3>操作日志</h3><div class="log">${(r.log||[]).slice().reverse().map(l=>`${fmtT(l.t)}　${esc(l.m)}`).join('<br>')}</div></div>`;
}
let detTimer=0;
function flushDetail(){
 clearTimeout(detTimer);
 if(view!=='detail'||!curId)return;
 const r=getRec(curId);if(!r||r.settledPeriod)return;
 const before=JSON.stringify(r);
 collect(r);
 if(JSON.stringify(r)!==before){
  r.updatedAt=nowISO();
  if(anySig(r,PRE)||anySig(r,POST))log(r,'修改记录');
  saveDB();
 }
}
function bindDetail(){
 const app=$('#app');
 app.oninput=e=>{
  if(!e.target.matches('[data-f],[data-p]'))return;
  const r=getRec(curId),u=r.unit||db.settings.price;let tot=0;
  r.persons.forEach((p,i)=>{
   const v=n=>{const e=document.querySelector(`[data-p="${i}.${n}"]`);return e?e.value:''};
   const a=document.getElementById('pl'+i);if(a)a.textContent=calcDays(v('plannedStart'),v('plannedEnd'))||'';
   const b=document.getElementById('ad'+i);
   if(b){const dd=calcDays(v('depart'),v('ret'));b.textContent=dd||'';document.getElementById('am'+i).textContent=dd?money(dd*u):'';tot+=dd}
  });
  if($('#cDays')){$('#cDays').textContent=tot;$('#cAmt').textContent=money(tot*u)}
  flushDetail();
 };
 app.onchange=e=>{
  if(view!=='detail'||!e.target.matches('[data-f],[data-p]'))return;
  flushDetail();
  // 只更新受影响的区域，避免输入框失焦时替换正要点击的签字或保存按钮。
  const next=document.createElement('template');
  next.innerHTML=rDetail();
  const update=sel=>{$(sel).innerHTML=next.content.querySelector(sel).innerHTML};
  for(const sel of ['#recStatus','#countNote','#responseCount','#preSign h3','#postSign h3'])update(sel);
  if(e.target.dataset.f==='reqCount'){e.target.value=getRec(curId).reqCount;update('#plans')}
  if(/\.(name|type)$/.test(e.target.dataset.p||'')){
   update('#actualRows');update('#cDays');update('#cAmt');
  }
  for(const id of ['#preSign','#postSign']){
   const fresh=next.content.querySelector(id);
   fresh.querySelectorAll('.sigbox button').forEach((btn,i)=>{$(id).querySelectorAll('.sigbox button')[i].disabled=btn.disabled});
   const labels=fresh.querySelectorAll('.sigbox .nm');
   $(id).querySelectorAll('.sigbox .nm').forEach((el,i)=>{el.innerHTML=labels[i].innerHTML});
   $(id+' .note').hidden=fresh.querySelector('.note').hidden;
   $(id+' .bar button').disabled=fresh.querySelector('.bar button').disabled;
  }
  $('#postSign .warn').hidden=next.content.querySelector('#postSign .warn').hidden;
 };
}
function collect(r){
 document.querySelectorAll('[data-f]:not(:disabled)').forEach(e=>{r[e.dataset.f]=e.value.trim()});
 document.querySelectorAll('[data-p]:not(:disabled)').forEach(e=>{const[i,k]=e.dataset.p.split('.');if(r.persons[+i])r.persons[+i][k]=e.value.trim()});
 r.reqCount=Math.min(99,Math.max(1,parseInt(r.reqCount)||1));
 if(PL(r).some(p=>p.depart&&p.ret)&&!r.unit)r.unit=db.settings.price;
 else r.unit=r.unit||'';
}
function addPerson(){const r=getRec(curId);if(!r||r.settledPeriod)return;flushDetail();if(r.persons.length>=99)return toast('最多 99 人',true);r.persons.push(blankP());r.updatedAt=nowISO();saveDB();render()}
function delPerson(i){const r=getRec(curId);if(!r||r.settledPeriod)return;flushDetail();if(r.persons[i]?.name&&!confirm('确认删除该人员('+r.persons[i].name+')?'))return;r.persons.splice(i,1);r.updatedAt=nowISO();log(r,'删除支持人员');saveDB();render()}
function toast(m,warn){const t=document.createElement('div');t.textContent=m;t.style.cssText=`position:fixed;top:18px;left:50%;transform:translateX(-50%);background:${warn?'#b9770e':'#1e8449'};color:#fff;padding:8px 18px;border-radius:6px;z-index:99;box-shadow:0 3px 10px rgba(0,0,0,.2)`;document.body.appendChild(t);setTimeout(()=>t.remove(),warn?2800:1800)}
/* ============ 签字 ============ */
let padCtx,drawing=false,hasInk=false,signCtx=null;
function openSign(id,st,role){
 flushDetail();const r=getRec(id);
 if(!r||!canSign(r,role)||sigValid(r,st,role))return;
 const err=st===PRE?validatePre(r):validatePost(r);
 if(err){alert(err);render();return}
 signCtx={id,st,role};
 const office=role===SUP?r.supportOffice:r.supportedOffice;
 const mgr=demo?'演示签字':officeEntry?db.settings.offices.find(o=>o.name===office)?.manager:me.display_name;
 if(!mgr){signCtx=null;toast('请先联系管理员设置本中心负责人，随后同步。',true);return}
 const sum=st===PRE?`${esc(r.supportOffice)} → ${esc(r.supportedOffice)} | ${esc(r.project)} | 需求 ${r.reqCount} 人 / 应答 ${PL(r).length} 人:${PL(r).map(p=>`${esc(p.name)}(${esc(p.type)} ${esc(p.plannedStart)}~${esc(p.plannedEnd)})`).join(';')}`
  :`${esc(r.supportOffice)} → ${esc(r.supportedOffice)} | ${PL(r).map(p=>`${esc(p.name)} ${esc(p.depart)}~${esc(p.ret)}(${pDays(p)}天)`).join(';')} | 合计 ${totalDays(r)} 人天 × ${money(r.unit)} = ${money(amountOf(r))} 元`;
 $('#modalBox').innerHTML=`<h3 style="margin:0 0 6px">${st===PRE?'事前确认':'结算确认'}签字 —— ${role===SUP?'支持方':'被支持方'}负责人(${esc(office)})</h3>
  <div class="note" style="font-size:12px">${sum}<br>${officeEntry?'签署后将保存当前负责人全名，并在双方记录及 PDF 中显示。请由负责人本人签字。':''}请核对以上内容，签字确认后不能撤销。</div>
  <label class="f">${officeEntry?'本中心负责人（打码显示）':'签字人姓名'}<input id="sgName" readonly value="${esc(mgr)}"></label>
  <div style="margin:8px 0 4px;font-size:12px;color:#666">请在下方框内手写签名(鼠标/触屏/手写笔均可)</div>
  <canvas id="pad" width="1000" height="380"></canvas>
  <div class="bar" style="margin:10px 0 0;justify-content:flex-end"><button class="b g" onclick="clearPad()">清除重签</button><button class="b g" onclick="closeModal()">取消</button><button class="b ok" onclick="confirmSign()">确认签字</button></div>`;
 $('#modal').style.display='flex';
 const c=$('#pad');padCtx=c.getContext('2d');padCtx.lineWidth=5;padCtx.lineCap='round';padCtx.lineJoin='round';padCtx.strokeStyle='#111';hasInk=false;
 const pos=e=>{const b=c.getBoundingClientRect();return[(e.clientX-b.left)*c.width/b.width,(e.clientY-b.top)*c.height/b.height]};
 c.onpointerdown=e=>{drawing=true;c.setPointerCapture(e.pointerId);const[x,y]=pos(e);padCtx.beginPath();padCtx.moveTo(x,y);padCtx.lineTo(x+.1,y+.1);padCtx.stroke();hasInk=true};
 c.onpointermove=e=>{if(!drawing)return;const[x,y]=pos(e);padCtx.lineTo(x,y);padCtx.stroke()};
 c.onpointerup=c.onpointercancel=()=>{drawing=false};
}
function clearPad(){const c=$('#pad');padCtx.clearRect(0,0,c.width,c.height);hasInk=false}
function closeModal(){$('#modal').style.display='none';$('#modalBox').replaceChildren();signCtx=null}
/* 签名图压缩:去掉四周空白,缩到高≤160,存成4级灰度PNG(约为原图的1/10) */
const SIG_H=160,SIG_W=640;
const CRC_T=new Uint32Array(256).map((_,n)=>{for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0});
function crc32(b){let c=~0;for(let i=0;i<b.length;i++)c=CRC_T[(c^b[i])&255]^(c>>>8);return~c>>>0}
function pngChunk(t,d){const o=new Uint8Array(12+d.length),v=new DataView(o.buffer);v.setUint32(0,d.length);for(let i=0;i<4;i++)o[4+i]=t.charCodeAt(i);o.set(d,8);v.setUint32(8+d.length,crc32(o.subarray(4,8+d.length)));return o}
const isSmallSig=img=>{try{const b=atob(img.slice(22,66));return img.startsWith('data:image/png;base64,')&&b.charCodeAt(24)===2&&b.charCodeAt(25)===0}catch(e){return false}};
const inkAt=(p,i)=>p[i+3]/255*(1-(p[i]*.3+p[i+1]*.59+p[i+2]*.11)/255);
async function shrinkSig(src){
 if(!src||!src.startsWith('data:image/')||isSmallSig(src))return src;
 const im=new Image();im.src=src;await im.decode();
 const W0=im.naturalWidth,H0=im.naturalHeight,c=document.createElement('canvas');c.width=W0;c.height=H0;
 const g=c.getContext('2d');g.drawImage(im,0,0);const d=g.getImageData(0,0,W0,H0).data;
 let x0=W0,y0=H0,x1=-1,y1=-1;
 for(let y=0;y<H0;y++)for(let x=0;x<W0;x++)if(inkAt(d,(y*W0+x)*4)>.08){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
 if(x1<0)return src;
 const P=12;x0=Math.max(0,x0-P);y0=Math.max(0,y0-P);x1=Math.min(W0-1,x1+P);y1=Math.min(H0-1,y1+P);
 const w=x1-x0+1,h=y1-y0+1,s=Math.min(1,SIG_H/h,SIG_W/w),W=Math.max(1,Math.round(w*s)),H=Math.max(1,Math.round(h*s));
 const o=document.createElement('canvas');o.width=W;o.height=H;const og=o.getContext('2d');og.imageSmoothingQuality='high';og.drawImage(c,x0,y0,w,h,0,0,W,H);
 if(!window.CompressionStream)return o.toDataURL('image/png');
 const px=og.getImageData(0,0,W,H).data,rb=Math.ceil(W/4),raw=new Uint8Array((rb+1)*H);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++)raw[y*(rb+1)+1+(x>>2)]|=Math.round((1-inkAt(px,(y*W+x)*4))*3)<<(6-2*(x&3));
 const ih=new Uint8Array(13),iv=new DataView(ih.buffer);iv.setUint32(0,W);iv.setUint32(4,H);ih[8]=2;
 const z=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
 const b=new Blob([new Uint8Array([137,80,78,71,13,10,26,10]),pngChunk('IHDR',ih),pngChunk('IDAT',z),pngChunk('IEND',new Uint8Array(0))],{type:'image/png'});
 return await new Promise((ok,no)=>{const fr=new FileReader();fr.onload=()=>ok(fr.result);fr.onerror=no;fr.readAsDataURL(b)});
}
/* ============ 打印确认单 ============ */
function pTable(r,st){
 const P=PL(r),h=a=>a.map(x=>`<th style="width:auto">${x}</th>`).join('');
 if(st==='pre')return`<table class="pt" style="margin:0"><tr>${h(['序号','姓名','人员类型','计划开始(去程)','计划结束(返程)','预计天数'])}</tr>${P.map((p,i)=>`<tr><td>${i+1}</td><td>${esc(p.name)}</td><td>${esc(p.type)}</td><td>${esc(p.plannedStart)}</td><td>${esc(p.plannedEnd)}</td><td>${pPlan(p)}</td></tr>`).join('')}</table>`;
 return`<table class="pt" style="margin:0"><tr>${h(['序号','姓名','去程','现场开始','现场结束','返程','天数','金额(元)'])}</tr>${P.map((p,i)=>`<tr><td>${i+1}</td><td>${esc(p.name)}</td><td>${esc(p.depart)}</td><td>${esc(p.onsiteStart)}</td><td>${esc(p.onsiteEnd)}</td><td>${esc(p.ret)}</td><td>${pDays(p)}</td><td>${money(pDays(p)*(Number(r.unit)||0))}</td></tr>`).join('')}</table>`;
}
function stageSheet(r,st,stamp='打印时间'){
 const s=st==='pre'?PRE:POST,title=st==='pre'?'跨区域交付人力支持确认单(事前确认)':'跨区域交付人力支持结算确认单';
 const sg=(role,office,label)=>{const x=r.sigs[s][role],ok=sigValid(r,s,role);return`<div><b>${label}</b><br>办事处:${esc(x?.office||office)}${ok?(x.img?`<img src="${esc(x.img)}">`:`<div style="font:italic 26px serif;height:70px;padding-top:16px">${esc(x.name)}</div>`)+`${x.manager?'负责人':'签字人'}:${esc(x.manager||x.name)}<br>签字时间:${fmtT(x.time)}`:'<div style="height:90px"></div>签字人:__________　日期:__________'}</div>`};
 let rows=`<tr><th>记录序号</th><td>${esc(r.no)}</td><th>确认类型</th><td>${st==='pre'?'事前确认':'结算确认'}</td></tr>
 <tr><th>支持办事处(派出方)</th><td>${esc(r.supportOffice)}</td><th>被支持办事处</th><td>${esc(r.supportedOffice)}</td></tr>
 <tr><th>项目名称</th><td colspan="3">${esc(r.project)}</td></tr>
 <tr><th>需求人数</th><td>${r.reqCount} 人</td><th>应答人数</th><td>${PL(r).length} 人</td></tr>`;
 if(st==='pre')rows+=`<tr><th>支持人员明细</th><td colspan="3" class="nest">${pTable(r,'pre')}</td></tr>
 <tr><th>计划支持日期</th><td>${planRange(r)}</td><th>预计人天合计</th><td>${planTotal(r)} 人天</td></tr>
 <tr><th>成本归属</th><td colspan="3">按 ${money(r.unit||db.settings.price)} 元/人/天计,由被支持办事处(${esc(r.supportedOffice)})承担支持费用及差旅费用。未经双方确认的支持不进入结算。</td></tr>`;
 else rows+=`<tr><th>支持人员明细</th><td colspan="3" class="nest">${pTable(r,'post')}</td></tr>
  <tr><th>支持人天合计</th><td>${totalDays(r)} 人天</td><th>结算单价</th><td>${money(r.unit)} 元/人/天</td></tr>
 <tr><th>支持金额</th><td colspan="3"><b>${money(amountOf(r))} 元</b>(由 ${esc(r.supportedOffice)} 承担,内部成本调整,关联VCM%,不作为新增营业收入)</td></tr>
 <tr><th>计费规则</th><td colspan="3">支持天数 = 出发与返回合计算1天 + 中间日历天数;同一天计1天。差旅费用由被支持办事处承担。</td></tr>`;
 const note=st==='pre'?(r.reqNote||r.respNote?`需求说明:${esc(r.reqNote)}　应答说明:${esc(r.respNote)}`:''):esc(r.extraNote);
 return`<h2 style="text-align:center;margin:0 0 4px">${esc(db.settings.orgName)} ${title}</h2><div style="text-align:center;margin-bottom:6px">编号:${esc(r.no)}</div>
 <table class="pt">${rows}${note?`<tr><th>备注</th><td colspan="3">${note}</td></tr>`:''}</table>
 <div class="psign">${sg(SUP,r.supportOffice,'支持方负责人确认签字')}${sg(SPD,r.supportedOffice,'被支持方负责人确认签字')}</div>
 <div style="margin-top:14px;font-size:11px;color:#444">本单与《支持台账》序号 ${esc(r.no)} 对应存档。${stamp}:${fmtT(nowISO())}</div>`;
}
function printStage(id,st){
 flushDetail();const r=getRec(id);
 $('#printArea').innerHTML=stageSheet(r,st);
 const old=document.title;document.title=`${esc(r.no)}_${st==='pre'?'事前确认单':'结算确认单'}`;
 window.onafterprint=()=>{document.title=old;window.onafterprint=null};
 setTimeout(()=>window.print(),100);
}

/* ============ 导出PDF ============ */
/* A4 按 96dpi 计为 794×1123 像素,页边距 14mm≈53 像素,渲染倍率 2 */
const A4W=794,A4H=1123,PM=53,PS=2;
function sheetCanvas(html){
 return new Promise((ok,fail)=>{
  const box=document.createElement('div');box.className='pdfsheet';
  box.style.cssText=`position:fixed;left:-99999px;top:0;width:${A4W}px;padding:0 ${PM}px;background:#fff;color:#000;font-size:13px;font-family:"Microsoft YaHei","PingFang SC",Arial,sans-serif`;
  box.innerHTML=html;document.body.appendChild(box);
  /* 浏览器缩放非整数时,页面内测得的高度与渲染结果略有偏差,故多留余量,实际底部和分页位置在渲染后的图像上确定 */
  const b=box.getBoundingClientRect(),s=box.querySelector('.psign').getBoundingClientRect();
  const keep=[s.top-b.top,s.bottom-b.top,b.height],H=Math.ceil(b.height)+120;
  box.style.position='static';box.style.left='0';
  const xs=new XMLSerializer(),css=document.createElement('style');
  css.textContent=[...document.querySelectorAll('head style')].map(s=>s.textContent).join('\n');
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${A4W*PS}" height="${H*PS}" viewBox="0 0 ${A4W} ${H}"><foreignObject x="0" y="0" width="${A4W}" height="${H}">${xs.serializeToString(css)}${xs.serializeToString(box)}</foreignObject></svg>`;
  box.remove();
  const img=new Image();
  img.onload=()=>{const c=document.createElement('canvas');c.width=A4W*PS;c.height=H*PS;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(img,0,0,c.width,c.height);ok({c,keep})};
  img.onerror=()=>fail(new Error('确认单渲染失败'));
  img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
 });
}
/* 只在连续 10 行以上像素基本空白(仅剩表格竖线)的位置分页,避免切断文字;签字框不拆页 */
function sheetPages({c,keep}){
 const W=c.width,d=c.getContext('2d').getImageData(0,0,W,c.height).data,ink=new Uint16Array(c.height);
 for(let y=0,i=0;y<c.height;y++)for(let x=0;x<W;x++,i+=4)if(d[i]+d[i+1]+d[i+2]<600)ink[y]++;
 let bottom=c.height;while(bottom>0&&!ink[bottom-1])bottom--;
 const k=bottom/(keep[2]*PS),z0=(keep[0]*k-10)*PS,z1=(keep[1]*k+10)*PS;
 bottom=Math.min(c.height,bottom+8*PS);
 const room=(A4H-2*PM)*PS,pages=[];let y=0;
 while(y<bottom){
  let end=Math.min(bottom,y+room);
  if(end<bottom){
   let run=0,pick=0,v=end-1;
   for(;v>y+room/2;v--){if(ink[v]<=60&&(v<z0||v>z1))run++;else{if(run>=10){pick=v+1+(run>>1);break}run=0}}
   if(!pick&&run>=10)pick=v+1+(run>>1);
   if(pick)end=pick;
  }
  const p=document.createElement('canvas');p.width=W;p.height=A4H*PS;const g=p.getContext('2d');
  g.fillStyle='#fff';g.fillRect(0,0,p.width,p.height);
  g.drawImage(c,0,y,W,end-y,0,PM*PS,W,end-y);
  pages.push({jpg:p.toDataURL('image/jpeg',.92),w:p.width,h:p.height});y=end;
 }
 return pages;
}
function buildPDF(pages,title){
 const enc=new TextEncoder(),parts=[],offs=[];let len=0;
 const put=x=>{const b=typeof x==='string'?enc.encode(x):x;parts.push(b);len+=b.length};
 const obj=(n,body)=>{offs[n]=len;put(`${n} 0 obj\n`);body();put('\nendobj\n')};
 const W=595.28,H=841.89,n=pages.length,info=3+n*3;
 put('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
 obj(1,()=>put('<< /Type /Catalog /Pages 2 0 R >>'));
 obj(2,()=>put(`<< /Type /Pages /Count ${n} /Kids [${pages.map((_,i)=>`${3+i*3} 0 R`).join(' ')}] >>`));
 pages.forEach((p,i)=>{
  const k=3+i*3,bin=atob(p.jpg.split(',')[1]),img=new Uint8Array(bin.length);for(let j=0;j<bin.length;j++)img[j]=bin.charCodeAt(j);
  const cs=`q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
  obj(k,()=>put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${k+1} 0 R >> >> /Contents ${k+2} 0 R >>`));
  obj(k+1,()=>{put(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.length} >>\nstream\n`);put(img);put('\nendstream')});
  obj(k+2,()=>put(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
 });
 const hex=[...Array(title.length).keys()].map(i=>title.charCodeAt(i).toString(16).padStart(4,'0')).join('');
 obj(info,()=>put(`<< /Title <FEFF${hex}> >>`));
 const x=len;
 put(`xref\n0 ${info+1}\n0000000000 65535 f \n`+offs.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join(''));
 put(`trailer\n<< /Size ${info+1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${x}\n%%EOF\n`);
 return new Blob(parts,{type:'application/pdf'});
}
function pdfMenu(id){
 flushDetail();const r=getRec(id),pre=responded(r),post=actualDone(r);
 $('#modalBox').innerHTML=`<h3 style="margin:0 0 10px">导出记录（PDF版）—— ${esc(r.no)}</h3>
  <div class="muted" style="font-size:13px">请选择要导出的确认单,每张单独生成一个PDF文件。</div>
  ${pre?'':'<div class="note">事前确认单:请先完成①②。</div>'}
  ${post?'':'<div class="note">结算确认单:请先完成④实际记录。</div>'}
  <div class="bar" style="margin:14px 0 0;justify-content:flex-end">
   <button class="b" onclick="exportPDF('${r.id}','pre')" ${pre?'':'disabled'}>事前确认单</button>
   <button class="b" onclick="exportPDF('${r.id}','post')" ${post?'':'disabled'}>结算确认单</button>
   <button class="b g" onclick="closeModal()">取消</button></div>`;
 $('#modal').style.display='flex';
}
async function exportPDF(id,st){
 closeModal();const r=getRec(id),name=st==='pre'?'事前确认单':'结算确认单';
 toast('正在生成PDF…');
 try{
  const pages=sheetPages(await sheetCanvas(stageSheet(r,st,'导出时间')));
  dl(`${esc(r.no)}_${name}.pdf`,buildPDF(pages,`${esc(r.no)} 跨区域交付人力支持${name}`),'application/pdf');
 }catch(e){alert('PDF生成失败:'+e.message+'\n可改用“打印/另存PDF”按钮,在打印窗口选择“另存为PDF”。')}
}

/* ============ 月度对账 ============ */
function inMonth(r,m){return recEnd(r).slice(0,7)===m}
function pairKey(r){return r.supportOffice+'→'+r.supportedOffice}
function rMonthly(){
 const rs=db.records.filter(r=>responded(r)&&inMonth(r,mMonth));
 const pairs={};
 rs.forEach(r=>{const k=pairKey(r);const p=pairs[k]||(pairs[k]={from:r.supportOffice,to:r.supportedOffice,n:0,days:0,amt:0,un:0});
  if(ready(r)){p.n++;p.days+=totalDays(r);p.amt+=amountOf(r)}else p.un++});
 const arr=Object.values(pairs);
 const notice=monthlyNotice(arr);
 return`<div class="card"><h3>月度对账</h3>
  <div class="bar"><label class="f">月份<input type="month" value="${mMonth}" onchange="mMonth=this.value;render()"></label>
  <button class="b g" onclick="exportLedger(db.records.filter(r=>responded(r)&&inMonth(r,mMonth)),'月度台账_'+mMonth)">导出本月明细</button></div>
  <table><tr><th>支持方(派出)</th><th>被支持方(承担)</th><th class="n">已确认条数</th><th class="n">已确认人天</th><th class="n">应承担金额(元)</th><th class="n">未确认条数</th></tr>
  ${arr.map(p=>`<tr><td>${esc(p.from)}</td><td>${esc(p.to)}</td><td class="n">${p.n}</td><td class="n">${p.days}</td><td class="n">${money(p.amt)}</td><td class="n" style="${p.un?'color:#c0392b;font-weight:bold':''}">${p.un}</td></tr>`).join('')||'<tr><td colspan="6" class="muted" style="text-align:center">本月无支持记录</td></tr>'}</table></div>
 <div class="card"><h3>本月明细</h3><table><tr><th>序号</th><th>状态</th><th>支持→被支持</th><th>人员</th><th>日期</th><th class="n">人天</th><th class="n">金额</th><th>事前</th><th>事后</th>${admin()?'<th>操作</th>':''}</tr>
 ${rs.map(r=>`<tr class="click" onclick="go('detail','${r.id}')"><td>${esc(r.no)}</td><td>${tag(status(r))}</td><td>${esc(pairKey(r))}</td><td>${esc(pNames(r))}</td><td>${actRange(r)||'<span class=muted>计划 '+planRange(r)+'</span>'}</td><td class="n">${totalDays(r)||''}</td><td class="n">${actualDone(r)?money(amountOf(r)):''}</td><td>${sigMark(r,PRE)}</td><td>${actualDone(r)?sigMark(r,POST):''}</td>${admin()?`<td><button class="b r" onclick="event.stopPropagation();delRecord('${r.id}')" ${r.settledPeriod?'disabled':''}>删除</button></td>`:''}</tr>`).join('')}</table></div>
 <div class="card"><h3>月度通知文本</h3><textarea readonly style="min-height:130px" onclick="this.select()">${esc(notice)}</textarea></div>`;
}
function monthlyNotice(arr){
 let t=`【${mMonth} 跨区域交付人力支持月度对账通知】\n请各办事处核对以下支持记录,并在系统中完成签字确认(未双方确认的不进入结算):\n`;
 if(!arr.length)return t+'本月无支持记录。';
 arr.forEach(p=>t+=`· ${p.from} 支持 ${p.to}:已确认 ${p.n} 条/${p.days} 人天/${money(p.amt)} 元`+(p.un?`;待确认 ${p.un} 条`:'')+'\n');return t+'差旅费用由被支持方承担。'
}

/* ============ 半年结算 ============ */
function inPeriod(r,y,h){const d=recEnd(r);if(!d)return false;const m=+d.slice(5,7);return +d.slice(0,4)===y&&(h===1?m<=6:m>=7)}
const periodLabel=(y,h)=>`${y}H${h}`;
function settleData(){
 const rs=db.records.filter(r=>responded(r)&&inPeriod(r,sYear,sHalf));
 const ok=rs.filter(r=>ready(r)),un=rs.filter(r=>!ready(r));
 const names=[...new Set([...db.settings.offices.map(o=>o.name),...ok.flatMap(r=>[r.supportOffice,r.supportedOffice])])];
 const off={};names.forEach(n=>off[n]={name:n,out:0,in:0,outAmt:0,inAmt:0});
 ok.forEach(r=>{const d=totalDays(r),a=amountOf(r);off[r.supportOffice].out+=d;off[r.supportOffice].outAmt+=a;off[r.supportedOffice].in+=d;off[r.supportedOffice].inAmt+=a});
 const list=Object.values(off).map(o=>({...o,net:o.out-o.in,netAmt:o.outAmt-o.inAmt})).filter(o=>o.out||o.in);
 const pm={};
 ok.forEach(r=>{const[a,b]=[r.supportOffice,r.supportedOffice].sort();const k=a+'|'+b;const p=pm[k]||(pm[k]={a,b,aToB:0,bToA:0,aToBAmt:0,bToAAmt:0});
  if(r.supportOffice===a){p.aToB+=totalDays(r);p.aToBAmt+=amountOf(r)}else{p.bToA+=totalDays(r);p.bToAAmt+=amountOf(r)}});
 return{rs,ok,un,list,pairs:Object.values(pm)};
}
function rSettle(){
 const s=settleData(),lab=periodLabel(sYear,sHalf),closed=s.ok.length&&s.ok.every(r=>r.settledPeriod===lab);
 const yrs=[];for(let y=new Date().getFullYear()-3;y<=new Date().getFullYear()+1;y++)yrs.push(y);
 return`<div class="card"><h3>半年结算</h3>
  <div class="bar"><label class="f">年度<select onchange="sYear=+this.value;render()">${yrs.map(y=>`<option ${y===sYear?'selected':''}>${y}</option>`).join('')}</select></label>
  <label class="f">半年度<select onchange="sHalf=+this.value;render()"><option value="1" ${sHalf===1?'selected':''}>上半年(1-6月)</option><option value="2" ${sHalf===2?'selected':''}>下半年(7-12月)</option></select></label>
  <span style="flex:1"></span>
  <button class="b g" onclick="exportSettle()">导出结算统计表</button>
  <button class="b g" onclick="exportVCM()">导出VCM成本调整表</button>
  ${!admin()?'仅管理员可结算或解锁':closed?`<button class="b r" onclick="reopenSettle()">撤销本期结算</button>`:`<button class="b ok" onclick="closeSettle()" ${s.ok.length&&!s.un.length?'':'disabled'}>确认并关闭本期结算</button>`}</div>
  ${s.un.length?`<div class="warn">本期有 ${s.un.length} 条记录需核对内容或补齐双方签字，处理完毕后才能关闭结算:${s.un.map(r=>`<a href="#" onclick="go('detail','${r.id}');return false">${esc(r.no)}</a>`).join('、')}</div>`:''}
  ${closed?`<div class="note">本期已关闭结算(${lab}),相关记录已锁定。</div>`:''}
  <h4 style="margin:12px 0 6px">结算统计表(各办事处,抵消后)</h4>
  <table><tr><th>办事处</th><th class="n">对外支持天数</th><th class="n">接受支持天数</th><th class="n">抵消后天数</th><th class="n">总支出金额(元)</th><th>VCM%调整方向</th></tr>
  ${s.list.map(o=>`<tr><td>${esc(o.name)}</td><td class="n">${o.out}</td><td class="n">${o.in}</td><td class="n">${o.net>0?'+':''}${o.net}</td><td class="n">${money(o.netAmt)}</td><td>${o.netAmt>0?'净支持:成本转出/冲减':o.netAmt<0?'净接受支持:增加交付成本':'持平,无需调整'}</td></tr>`).join('')||'<tr><td colspan="6" class="muted" style="text-align:center">本期无可结算记录</td></tr>'}</table>
  <div class="muted" style="margin-top:6px">金额为正:净支持(应获得成本转出/冲减);金额为负:净接受支持(应增加交付成本)。全部办事处合计应为 0:${money(s.list.reduce((a,o)=>a+o.netAmt,0))}</div>
  <h4 style="margin:16px 0 6px">办事处两两抵消明细</h4>
  <table><tr><th>办事处 X</th><th>办事处 Y</th><th class="n">X→Y 天数</th><th class="n">Y→X 天数</th><th class="n">X→Y 金额</th><th class="n">Y→X 金额</th><th>抵消后</th></tr>
  ${s.pairs.map(p=>{const n=p.aToBAmt-p.bToAAmt;return`<tr><td>${esc(p.a)}</td><td>${esc(p.b)}</td><td class="n">${p.aToB}</td><td class="n">${p.bToA}</td><td class="n">${money(p.aToBAmt)}</td><td class="n">${money(p.bToAAmt)}</td><td>${n===0?'互相抵平':n>0?esc(p.b)+' 应承担 '+money(n)+' 元':esc(p.a)+' 应承担 '+money(-n)+' 元'}</td></tr>`}).join('')||'<tr><td colspan="7" class="muted" style="text-align:center">—</td></tr>'}</table>
  </div>`;
}
function csv(rows){return'\ufeff'+rows.map(r=>r.map(c=>{if(typeof c==='string'&&/^\s*[=+@-]/.test(c))c="'"+c;c=String(c==null?'':c);return/[",\n]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c}).join(',')).join('\r\n')}
function dl(name,text,type='text/csv;charset=utf-8'){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)}
function exportLedger(rs,name){
 const h=['序号','支持开始日期','支持结束日期','支持办事处','被支持办事处','项目名称','支持人员','人员类型','去程日期','现场支持开始','现场支持结束','返程日期','支持天数','结算单价(元/天)','支持金额(元)','差旅费用','事前双方确认','双方确认(结算)','状态','结算周期','附件PDF文件名','需求人数','应答人数'];
 const rows=rs.slice().sort((a,b)=>a.no.localeCompare(b.no)).flatMap(r=>{const P=PL(r).length?PL(r):[blankP()];return P.map(p=>[r.no,p.depart||p.plannedStart,p.ret||p.plannedEnd,r.supportOffice,r.supportedOffice,r.project,p.name,p.name?p.type:'',p.depart,p.onsiteStart,p.onsiteEnd,p.ret,pDays(p),r.unit,actualDone(r)?pDays(p)*(Number(r.unit)||0):'','被支持方承担,不对外结算',both(r,PRE)?'是':'否',both(r,POST)?'是':'否',status(r)[0],r.settledPeriod,r.no+'_结算确认单.pdf',r.reqCount,PL(r).length])});
 dl((name||'支持台账_'+new Date().toISOString().slice(0,10))+'.csv',csv([h,...rows]));
}
function exportSettle(){const s=settleData();dl(`半年结算统计_${periodLabel(sYear,sHalf)}.csv`,csv([['办事处','对外支持天数','接受支持天数','抵消后天数','总支出金额(元)'],...s.list.map(o=>[o.name,o.out,o.in,o.net,o.netAmt])]))}
function exportVCM(){const s=settleData();dl(`VCM成本调整表_${periodLabel(sYear,sHalf)}.csv`,csv([['结算周期','办事处','抵消后天数','调整金额(元)','调整方向','调整项目'],...s.list.filter(o=>o.netAmt!==0).map(o=>[periodLabel(sYear,sHalf),o.name,o.net,Math.abs(o.netAmt),o.netAmt>0?'成本转出/冲减':'增加交付成本','跨区域交付人力支持成本调整'])]))}
function exportAll(){dl('跨区域支持数据备份_'+new Date().toISOString().slice(0,10)+'.json',JSON.stringify({type:'backup',settings:db.settings,records:db.records}),'application/json')}
function exportRecord(id){
 if(view==='detail'&&id===curId)flushDetail();
 const r=getRec(id);
 if(!r){alert('请选择要备份的记录。');return}
 const label=[r.no,r.project].filter(Boolean).join('_').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,100);
 dl(`跨区域支持记录_${label}.json`,JSON.stringify({type:'backup',records:[r]}),'application/json');
}
function mergeIn(list){
 let n=0;list.forEach(inc=>{normRec(inc);
  const loc=db.records.find(r=>r.id===inc.id||r.no===inc.no&&r.createdAt===inc.createdAt);
  if(!loc){if(db.records.some(r=>r.no===inc.no)){inc.no+='-导入';}db.records.push(inc);n++;return}
  const inNewer=Date.parse(inc.updatedAt)>Date.parse(loc.updatedAt);const base=inNewer?inc:loc,other=inNewer?loc:inc;
  [PRE,POST].forEach(st=>[SUP,SPD].forEach(role=>{if(!sigValid(base,st,role)&&other.sigs&&other.sigs[st]&&other.sigs[st][role]){const s=other.sigs[st][role];base.sigs[st][role]=s;}}));
  base.log=[...(loc.log||[]),...(inc.log||[]).filter(l=>!(loc.log||[]).some(x=>x.t===l.t&&x.m===l.m))].sort((a,b)=>a.t.localeCompare(b.t));
  if(inNewer)db.records[db.records.indexOf(loc)]=base;n++});
 return n;
}
function rSettings(){
 const d=setUnlock?'':'disabled';
 return`<div class="card"><h3>基本设置 ${setUnlock?tag(['修改中','t-orange']):tag(['已锁定','t-gray'])}</h3><div class="grid">
  <label class="f">支持单价(元/人/天)<input id="sPrice" type="number" value="${esc(db.settings.price)}" ${d}></label>
  <label class="f">公司/部门名称(打印抬头,可空)<input id="sOrg" value="${esc(db.settings.orgName)}" ${d}></label></div>
  <label class="f" style="margin-top:10px">办事处及负责人(每行一个:办事处名称,负责人姓名)<textarea id="sOff" style="min-height:130px" ${d}>${esc(db.settings.offices.map(o=>o.name+(o.manager?','+o.manager:'')).join('\n'))}</textarea></label>
  <div class="note">单价修改只影响之后新记录,已记录的单价保持不变。办事处改名不会同步到已有记录,请在启用前一次性设置好。</div>
  ${setUnlock?`<button class="b g" onclick="lockSettings()">取消</button> 修改完成后请点击右上角“保存”。`:`<button class="b" onclick="unlockSettings()" ${admin()?'':'disabled'}>修改设置</button>`}</div>
 ${passwordPanel()}<div class="card"><h3>数据备份</h3>
  <div class="note">${demo?'本机试用：关闭或刷新页面后清空，未上传任何记录。':'云端共享：只备份当前账号可见的记录。备份含人员和签字，请妥善保管。'}</div>
  <div class="bar">
   <label class="f" style="flex:1;max-width:480px">单条备份
    <select id="backupRecord" ${db.records.length?'':'disabled'} onchange="$('#backupOne').disabled=!this.value">
     <option value="">${db.records.length?'请选择记录（编号 · 项目名称）':'暂无可备份的记录'}</option>
     ${db.records.slice().reverse().map(r=>`<option value="${esc(r.id)}">${esc(r.no)} · ${esc(r.project)||'未填写项目名称'}</option>`).join('')}
    </select>
   </label>
   <button id="backupOne" class="b" disabled onclick="exportRecord($('#backupRecord').value)">导出单条备份（JSON）</button>
   <span class="muted">每次导出一条记录，含人员、签字和操作日志，可单独导入。</span>
  </div>
  <div class="bar"><button class="b" onclick="exportAll()">备份导出(全部数据)</button>
  </div><div class="bar" ${admin()?'':'hidden'}><button class="b g" onclick="$('#impFile').click()">导入记录/备份文件</button><input id="impFile" type="file" accept=".json" style="display:none" onchange="importFile(this,true)">
  <button class="b g" onclick="loadDemo()">载入演示数据</button>
  <button class="b r" onclick="clearAllData()">清空全部记录</button></div></div>`;
}
function lockSettings(){setUnlock=false;render()}
function demoRows(){

 const mk=(o)=>{const r=newRecord();Object.assign(r,o);r.unit=(o.persons||[]).some(p=>p.depart)?db.settings.price:'';db.records.push(r);return r};
 const A=db.settings.offices[0].name,B=db.settings.offices[1].name,C=(db.settings.offices[2]||db.settings.offices[1]).name;
 const sign=(r,st,roles)=>roles.forEach(ro=>{r.sigs[st][ro]={name:'演示签字',img:'',time:nowISO(),hash:stageHash(r,st)}});
 const y=new Date().getFullYear();
 const r1=mk({supportedOffice:B,supportOffice:A,project:'示例数据中心项目',reqCount:2,persons:[{name:'张三',type:'自有员工',plannedStart:y+'-03-01',plannedEnd:y+'-03-05',depart:y+'-03-01',onsiteStart:y+'-03-02',onsiteEnd:y+'-03-04',ret:y+'-03-05'},{name:'赵六',type:'长期第三方',plannedStart:y+'-03-02',plannedEnd:y+'-03-06',depart:y+'-03-02',onsiteStart:y+'-03-03',onsiteEnd:y+'-03-05',ret:y+'-03-06'}]});
 sign(r1,PRE,[SUP,SPD]);sign(r1,POST,[SUP,SPD]);
 const r2=mk({supportedOffice:A,supportOffice:B,project:'示例大修项目',persons:[{name:'李四',type:'长期第三方',plannedStart:y+'-04-10',plannedEnd:y+'-04-13',depart:y+'-04-10',onsiteStart:y+'-04-11',onsiteEnd:y+'-04-12',ret:y+'-04-13'}]});
 sign(r2,PRE,[SUP,SPD]);sign(r2,POST,[SUP]);
 const r3=mk({supportedOffice:C,supportOffice:A,project:'示例项目管理',persons:[{name:'王五',type:'自有员工',plannedStart:y+'-05-06',plannedEnd:y+'-05-10',depart:'',onsiteStart:'',onsiteEnd:'',ret:''}]});
 sign(r3,PRE,[SUP]);

}

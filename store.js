'use strict';

const config = window.SUPPORT_CONFIG;
const demo = !config.url && !config.publishableKey;
const slots = ['preFrom', 'preTo', 'postFrom', 'postTo'];
const now = () => new Date().toISOString();
const clone = obj => JSON.parse(JSON.stringify(obj));
const pad = n => String(n).padStart(2, '0');
// 各终端统一用北京时间编号，避免海外设备在午夜产生不同日期。
const today = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const emptyPerson = () => ({
  name:'', type:'自有员工', plannedStart:'', plannedEnd:'',
  depart:'', onsiteStart:'', onsiteEnd:'', ret:''
});
const emptyBody = () => ({
  supportedOffice:'', supportOffice:'', project:'', reqCount:1, reqStart:'', reqEnd:'',
  reqNote:'', respNote:'', extraNote:'', persons:[emptyPerson()]
});
const hasResponse=b=>!!(b.respNote||b.extraNote||b.persons.some(p=>
  p.name||p.type!=='自有员工'||p.plannedStart||p.plannedEnd||p.depart||p.onsiteStart||p.onsiteEnd||p.ret));
function days(a,b) {
  if (!a || !b || b < a) return 0;
  return Math.max(1,(Date.parse(b)-Date.parse(a))/86400000);
}
const total = r => r.body.persons.reduce((sum,p) => sum + days(p.depart,p.ret),0);
const amount = r => total(r) * r.unit;
function planned(b) {
  return b.project.trim() && b.supportOffice && b.supportedOffice && b.supportOffice!==b.supportedOffice &&
    (!b.reqEnd || b.reqStart<=b.reqEnd) &&
    b.persons.length===b.reqCount && b.persons.every(p => p.name.trim() && days(p.plannedStart,p.plannedEnd)>0) &&
    new Set(b.persons.map(p=>p.name.trim())).size===b.persons.length;
}
const actual = b => planned(b) && b.persons.every(p =>
  p.depart && p.onsiteStart && p.onsiteEnd && p.ret &&
  p.depart<=p.onsiteStart && p.onsiteStart<=p.onsiteEnd && p.onsiteEnd<=p.ret);
function endDate(r) {
  const b=r.body, key=b.persons.every(p=>p.depart&&p.onsiteStart&&p.onsiteEnd&&p.ret)?'ret':'plannedEnd';
  return b.persons.map(p=>p[key]).sort().pop() || b.reqEnd || '';
}
function half(date) {
  return date ? date.slice(0,4)+'H'+(Number(date.slice(5,7))<=6?'1':'2') : '';
}
const preDone = r => !!(r.sigs.preFrom && r.sigs.preTo);
const ready = r => actual(r.body) && slots.every(k=>r.sigs[k]);
function status(r) {
  if (r.period) return '已结算';
  if (!planned(r.body)) return '待应答';
  if (!preDone(r)) return r.sigs.preFrom||r.sigs.preTo?'事前确认中':'待事前确认';
  if (!actual(r.body)) return '待实际记录';
  if (ready(r)) return '可结算';
  return r.sigs.postFrom||r.sigs.postTo?'结算确认中':'待结算确认';
}
function signatureSnapshot(r, slot, name, img) {
  return {name, img, time:now(), office:slot.endsWith('From')?r.body.supportOffice:r.body.supportedOffice,
    content:clone(r.body),unit:r.unit};
}
function demoData() {
  const settings={price:2500,orgName:'示例交付团队',version:1,
    offices:['北辰办事处','江湾办事处','南湖办事处','云岭办事处']};
  const ymd=today(),day=ymd.replace(/-/g,''),month=ymd.slice(0,8);
  const records=['星港机房 · 设备联调','湖畔园区 · 现场验收','云桥中心 · 交付支持','新城园区 · 系统巡检'].map((project,i)=>{
    const b=emptyBody();
    Object.assign(b,{project, supportedOffice:settings.offices[i],supportOffice:settings.offices[(i+1)%4],
      reqCount:i===0?2:1,reqStart:month+'03',reqEnd:month+'07',reqNote:'模拟需求，仅用于流程体验。'});
    b.persons=Array.from({length:b.reqCount},(_,j)=>({
      ...emptyPerson(),name:i===3?'':'示例工程师'+(j?'乙':'甲'),
      plannedStart:i===3?'':b.reqStart,plannedEnd:i===3?'':b.reqEnd,
      ...(i===2?{depart:b.reqStart,onsiteStart:month+'04',onsiteEnd:month+'06',ret:b.reqEnd}:{})
    }));
    const r={id:'sample'+i,no:day+'-'+pad(4-i),version:1,created_at:now(),updated_at:now(),
      unit:settings.price,body:b,sigs:{},period:'',log:[{time:now(),text:'创建模拟记录'}]};
    for (const k of slots.slice(0,[1,2,4,0][i])) r.sigs[k]=signatureSnapshot(r,k,'模拟签字','');
    return r;
  });
  return {settings,records,lastNo:day+'-04'};
}

class DemoStore {
  key='regional-support-demo-v1:'+location.pathname;
  user={display_name:'演示用户',office:'',role:'admin'};
  async init() {
    if (!localStorage.getItem(this.key)) this.put(demoData());
    return true;
  }
  get(){return JSON.parse(localStorage.getItem(this.key))}
  put(data){localStorage.setItem(this.key,JSON.stringify(data))}
  async load(){return this.get()}
  async change(op,r,data={}) {
    const db=this.get();
    let row=db.records.find(a=>a.id===r?.id);
    if (op==='create') {
      const prefix=today().replace(/-/g,'')+'-';
      const seq=no=>no?.startsWith(prefix)?Number(no.slice(prefix.length))||0:0;
      db.lastNo=prefix+pad(1+db.records.reduce((max,x)=>Math.max(max,seq(x.no)),seq(db.lastNo)));
      row={id:'r'+Date.now().toString(36),no:db.lastNo,unit:db.settings.price,version:0,
        body:clone(data),sigs:{},period:'',log:[],created_at:now()};
      db.records.unshift(row);
    } else {
      if(!row) throw Error('记录不可用');
      if(row.version!==r.version) throw Error('VERSION_CONFLICT');
      if(row.period) throw Error('记录已结算');
      if(op==='edit'){
        const b=row.body;
        if(data.supportedOffice!==b.supportedOffice||data.supportOffice!==b.supportOffice){
          if(Object.keys(row.sigs).length||hasResponse(b)||hasResponse(data))throw Error('已有应答或签字，不能更改办事处');
          if(this.user.role!=='admin'&&(this.user.office!==b.supportedOffice||data.supportedOffice!==b.supportedOffice))
            throw Error('无权更改办事处');
          if(data.supportOffice===data.supportedOffice||
             ![b.supportedOffice,b.supportOffice,data.supportedOffice,data.supportOffice].every(o=>db.settings.offices.includes(o)))
            throw Error('请选择不同的申请和响应办事处。');
        }
        row.body=clone(data);
      }
      if(op==='sign') {
        if(row.sigs[data.slot]) throw Error('该位置已有签字');
        row.sigs[data.slot]=signatureSnapshot(row,data.slot,data.name,data.img);
      }
      if(op==='delete') {
        if(this.user.role!=='admin') throw Error('仅管理员可删除记录');
        db.records=db.records.filter(a=>a!==row);
        // 保留 lastNo，不回收单号，也不把删除记成新建。
        this.put(db);
        return {id:row.id};
      }
    }
    row.version++; row.updated_at=now();
    if(op!=='edit') row.log.push({time:now(),text:op==='sign'?data.name+' 签字':'创建记录'});
    this.put(db);
    return row;
  }
  async settings(data) {
    const db=this.get();
    if(data.version!==db.settings.version)throw Error('VERSION_CONFLICT');
    db.settings={...data,version:data.version+1};this.put(db);
  }
  async settle(period,close,rows){
    const db=this.get();
    for(const r of rows){
      const x=db.records.find(a=>a.id===r.id);
      if(!x||x.version!==r.version||!ready(x))throw Error('VERSION_CONFLICT');
      x.period=close?period:'';x.version++;x.updated_at=now();
      x.log.push({time:now(),text:(close?'结算 ':'重新打开 ')+period});
    }
    this.put(db);
  }
  reset(){this.put(demoData())}
}

// 与本机开通工具一致。这里只转换登录名，不在公开网页保存名单、密码或判断权限。
async function loginAddress(username){
  const name=username.trim().normalize('NFKC');
  if(!name)throw Error('请输入办事处全名或管理员用户名。');
  if(name.includes('@'))return name; // 已有历史测试账号
  const bytes=new TextEncoder().encode('regional-support-v1:'+name);
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(hash.slice(0,20),b=>b.toString(16).padStart(2,'0')).join('')+'@example.com';
}

// Supabase 仅在已配置的 HTTPS 站点加载。身份、权限、编号、锁定均由服务端校验。
class CloudStore {
  async init(){
    if(location.protocol!=='https:' || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(config.url) ||
       !config.publishableKey.startsWith('sb_publishable_')) throw Error('请检查 HTTPS 地址及 Supabase 公开配置。');
    await new Promise((resolve,reject)=>{
      const sdk=document.createElement('script');
      sdk.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.8/dist/umd/supabase.min.js';
      sdk.integrity='sha384-z2hqtpr/vSDZ8zSjLOiNgnR/mpU799AD93s6rvkNJLI6Hl0YlKXEhDtREzNT749S';
      sdk.crossOrigin='anonymous';
      sdk.onload=resolve;
      sdk.onerror=()=>reject(Error('登录组件加载失败，请检查网络或改用系统浏览器。'));
      document.head.append(sdk);
    });
    this.client=window.supabase.createClient(config.url,config.publishableKey,{
      auth:{storage:sessionStorage,detectSessionInUrl:false}
    });
    const {data}=await this.client.auth.getSession();
    return !!data.session;
  }
  async login(username,password){
    const email=await loginAddress(username);
    const {error}=await this.client.auth.signInWithPassword({email,password});
    if(error)throw Error('登录失败，请核对账号、密码和网络。');
  }
  async logout(){
    const {error}=await this.client.auth.signOut({scope:'local'});
    if(error)throw Error('退出失败，请关闭此标签页。');
  }
  async query(q){
    const {data,error}=await q;
    if(error)throw Error(error.message);
    return data;
  }
  async load(previous=[]){
    const from=t=>this.client.from('support_'+t);
    const [user,settings]=await Promise.all([
      this.query(from('members').select('display_name,office,role').maybeSingle()),
      this.query(from('settings').select('price,orgName:org_name,offices,version').maybeSingle())
    ]);
    if(!user||!settings)throw Error('未分配办事处或账号已停用，请联系管理员。');
    this.user=user;
    // 只在版本变化时重新传输签名图片，避免每次刷新下载整本台账。
    const old=new Map(previous.map(r=>[r.id,r])), records=[];
    let cursor='';
    for(;;){
      let q=from('records').select('id,version').order('id').limit(200);
      if(cursor)q=q.gt('id',cursor);
      const page=await this.query(q);
      const missing=page.filter(v=>old.get(v.id)?.version!==v.version);
      records.push(...page.filter(v=>old.get(v.id)?.version===v.version).map(v=>old.get(v.id)));
      for(let i=0;i<missing.length;i+=20){
        records.push(...await this.query(from('records').select('*').in('id',missing.slice(i,i+20).map(v=>v.id))));
      }
      if(page.length<200)break;
      cursor=page[page.length-1].id;
    }
    records.sort((a,b)=>b.created_at.localeCompare(a.created_at));
    return {settings,records};
  }
  change(op,r,data={}){
    return this.query(this.client.rpc('support_change',{
      p_op:op,p_id:r?.id||null,p_version:r?.version||0,p_data:data
    }));
  }
  settings(data){
    return this.query(this.client.rpc('support_configure',{p_data:data}));
  }
  settle(period,close,rows){
    const versions=Object.fromEntries(rows.map(r=>[r.id,r.version]));
    return this.query(this.client.rpc('support_settle',{p_period:period,p_close:close,p_versions:versions}));
  }
}
const store=demo?new DemoStore():new CloudStore();

// Developer-only failure journal. One row per repeated failure. The latest exchange replaces the stored one.
import {statement} from './learning-study.mjs';
const CLIP=12000;
const SECRET=new Set(['cookie','authorization','set-cookie','proxy-authorization']);
const CREATE=`CREATE TABLE IF NOT EXISTS bug_reports (
  signature TEXT PRIMARY KEY,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  status INTEGER NOT NULL,
  error TEXT NOT NULL,
  hits INTEGER NOT NULL,
  accounts_json TEXT NOT NULL,
  request_json TEXT NOT NULL,
  response_json TEXT NOT NULL,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  time_zone TEXT NOT NULL DEFAULT ''
)`;
let ready=false;
export function resetBugStoreForTests(){ready=false;}
export function clipText(value){
  const text=String(value??'');
  return text.length<=CLIP?text:text.slice(0,CLIP)+'…';
}
export function headerMap(headers){
  const out={};
  headers.forEach((value,key)=>{
    const name=String(key||'').toLowerCase();
    out[name]=SECRET.has(name)?'[hidden]':clipText(value);
  });
  return out;
}
export function routeKey(pathname){
  return String(pathname||'/').split('/').map(part=>{
    if(!part)return part;
    if(/^lesson_[A-Za-z0-9_]+$/.test(part)||/^[a-f0-9-]{16,}$/i.test(part)||part.length>24)return ':id';
    return part;
  }).join('/');
}
export async function bugSignature(method,pathname,status,error){
  const raw=[method,routeKey(pathname),status,error].join('\n');
  const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
  return [...new Uint8Array(buf)].slice(0,16).map(b=>b.toString(16).padStart(2,'0')).join('');
}
export function formatBugTime(ms,zone){
  const time=Number(ms);
  if(!time)return '';
  const timeZone=zoneName(zone);
  try{
    const shown=new Intl.DateTimeFormat('en-GB',{timeZone,day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'shortOffset'}).format(new Date(time));
    return timeZone==='UTC'?shown:shown+' '+timeZone;
  }catch{return new Date(time).toISOString()+' UTC';}
}
export function zoneName(value){
  const zone=String(value||'UTC');
  return /^[A-Za-z0-9_+\-/]{1,80}$/.test(zone)?zone:'UTC';
}
function safeDetail(value,depth=0,key=''){
  if(/password|secret|token|cookie|authorization/i.test(key))return '[hidden]';
  if(value==null||typeof value==='boolean'||typeof value==='number')return value;
  if(typeof value==='string')return clipText(value);
  if(depth>=4)return '[depth limit]';
  if(Array.isArray(value))return value.slice(0,40).map(item=>safeDetail(item,depth+1));
  if(typeof value==='object')return Object.fromEntries(Object.entries(value).slice(0,60).map(([name,item])=>[name,safeDetail(item,depth+1,name)]));
  return String(value);
}
function bugRequest(event,previous,now){
  const request=Object.assign({},event.request||{});
  delete request.history;
  const source=request.context&&typeof request.context==='object'&&!Array.isArray(request.context)?request.context:{};
  const context=safeDetail(source);
  for(const key of ['screen','href','language','userAgent','viewport','role'])if(context[key]!=null)context[key]=clipText(context[key]).slice(0,1000);
  if(context.stack!=null)context.stack=clipText(context.stack).slice(0,8000);
  if(typeof context.online!=='boolean')delete context.online;
  if(event.account?.role)context.role=String(event.account.role).slice(0,40);
  if(Object.keys(context).length)request.context=context;
  else delete request.context;
  if(!previous)return request;
  let history=[];
  try{
    const prev=JSON.parse(previous.request_json||'{}');
    history=Array.isArray(prev.history)?prev.history.slice(-7):[];
    history.push({at:Number(previous.last_at)||now,url:String(prev.url||'').slice(0,300),body:String(prev.body||'').slice(0,180)});
  }catch{history=[];}
  request.history=history;
  return request;
}
async function ensure(db){
  if(ready)return;
  await db.atomic([statement(CREATE)]);
  try{await db.atomic([statement("ALTER TABLE bug_reports ADD COLUMN time_zone TEXT NOT NULL DEFAULT ''")]);}catch{/* column already exists */}
  try{await db.atomic([statement('ALTER TABLE bug_reports ADD COLUMN resolved INTEGER NOT NULL DEFAULT 0')]);}catch{/* column already exists */}
  try{await db.atomic([statement('ALTER TABLE bug_reports ADD COLUMN resolved_at INTEGER NOT NULL DEFAULT 0')]);}catch{/* column already exists */}
  try{await db.atomic([statement('ALTER TABLE bug_reports ADD COLUMN history_seeded INTEGER NOT NULL DEFAULT 0')]);}catch{/* column already exists */}
  await db.atomic([
    statement('CREATE TABLE IF NOT EXISTS bug_history(signature TEXT NOT NULL,event_id TEXT NOT NULL,kind TEXT NOT NULL,at INTEGER NOT NULL,inferred INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(signature,event_id))'),
    statement('CREATE INDEX IF NOT EXISTS bug_history_signature_at ON bug_history(signature,at)'),
    // Old reports retained only the endpoints and a short request history, not every occurrence.
    statement(`INSERT OR IGNORE INTO bug_history(signature,event_id,kind,at,inferred)
      SELECT signature,'legacy-'||first_at,'occurrence',first_at,1 FROM bug_reports WHERE history_seeded=0 AND first_at>0`),
    statement(`INSERT OR IGNORE INTO bug_history(signature,event_id,kind,at,inferred)
      SELECT signature,'legacy-'||last_at,'occurrence',last_at,1 FROM bug_reports WHERE history_seeded=0 AND last_at>0`),
    statement(`INSERT OR IGNORE INTO bug_history(signature,event_id,kind,at,inferred)
      SELECT b.signature,'legacy-'||CAST(json_extract(h.value,'$.at') AS INTEGER),'occurrence',CAST(json_extract(h.value,'$.at') AS INTEGER),1
      FROM bug_reports b,json_each(b.request_json,'$.history') h
      WHERE b.history_seeded=0 AND json_extract(h.value,'$.at')>0`),
    statement('UPDATE bug_reports SET history_seeded=1 WHERE history_seeded=0'),
  ]);
  ready=true;
}
export async function saveBug(db,event){
  const status=Number(event.status)||0;
  const path=String(event.path||'/').split('?')[0];
  const err=String(event.error||'');
  if(status===401||(status===404&&path==='/api/lesson-file')||((status===404||status===410)&&path==='/api/accounts/invites')||(status===410&&path.startsWith('/api/messages/'))||err.includes('Reload the page to connect to the new chat')||(status===404&&(path==='/lookup'||err==='No such word or phrase.'))||(status===0||(status>=400&&status<500))&&['/api/login','/api/register','/api/logout'].includes(path)||err==='Sign in first.')return {ignored:true};
  if(status===409&&/^\/api\/admin\/(registrations|changes)\/[^/]+\/(approve|reject)$/.test(path))return {ignored:true};
  if(status===403&&['/api/admin/changes','/api/admin/registrations','/api/admin/users'].includes(path)&&(err==='Teachers only.'||event.account?.role==='USER'))return {ignored:true};
  if(status===400&&(err==='Enter a lesson title before saving.'||path==='/api/lessons'&&err.includes('title')))return {ignored:true};
  if((status===502||status===503||status===504||status===429)&&(path==='/api/lessons/parse-pdf'||err.includes('timed out')||err.includes('quota')||err.includes('Could not analyse this PDF')))return {ignored:true};
  if(status===0&&(err.includes('Personal changes are not saved yet')||err.includes('Wait for pending personal changes')||err.includes('Дождитесь сохранения личной очереди')||err.includes('Select an exact shared card for this quiz')||err.includes('This draft is not saved')||err.includes('Нельзя однозначно выбрать общую карточку для квиза. Запись не отправлена.')||err.includes('Это несохранённый черновик. «Проверить сервер» уберёт его без записи в БД.')))return {ignored:true};
  const eventMethod=String(event.method||event.request?.method||'GET').toUpperCase();
  const visibility=String(event.request?.context?.visibility||'');
  const navType=String(event.request?.context?.navigation?.type||'');
  if(status===0&&eventMethod==='GET'&&(visibility==='hidden'||navType==='reload'))return {ignored:true};
  await ensure(db);
  const method=String(event.method||'GET');
  const error=clipText(event.error||('HTTP '+status)).slice(0,500);
  const signature=await bugSignature(method,path,status,error);
  const login=String(event.account?.login||event.account?.id||'');
  const now=Date.now();
  const timeZone=zoneName(event.timeZone);
  const existing=await db.read('SELECT hits, accounts_json, first_at, last_at, request_json FROM bug_reports WHERE signature = ?',[signature]);
  const request=bugRequest(event,existing[0],now);
  const requestJson=JSON.stringify(request);
  const responseJson=JSON.stringify(event.response||{});
  if(existing.length){
    let accounts=[];
    try{accounts=JSON.parse(existing[0].accounts_json)||[];}catch{accounts=[];}
    if(login&&!accounts.includes(login))accounts=accounts.concat(login).slice(-8);
    const hits=Number(existing[0].hits)+1;
    await db.atomic([
      statement('UPDATE bug_reports SET hits=hits+1, accounts_json=?, request_json=?, response_json=?, error=?, last_at=MAX(last_at,?), time_zone=?,resolved=0,resolved_at=0 WHERE signature=?',
        [JSON.stringify(accounts),requestJson,responseJson,error,now,timeZone,signature]),
      statement("INSERT INTO bug_history(signature,event_id,kind,at) VALUES(?,?,'occurrence',?)",[signature,crypto.randomUUID(),now]),
    ]);
    return {signature,hits};
  }
  await db.atomic([statement(
    `INSERT INTO bug_reports(signature,method,path,status,error,hits,accounts_json,request_json,response_json,first_at,last_at,time_zone,history_seeded)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)
     ON CONFLICT(signature) DO UPDATE SET hits=bug_reports.hits+1,accounts_json=excluded.accounts_json,request_json=excluded.request_json,response_json=excluded.response_json,last_at=MAX(bug_reports.last_at,excluded.last_at),time_zone=excluded.time_zone,resolved=0,resolved_at=0`,
    [signature,method,routeKey(path),status,error,1,JSON.stringify(login?[login]:[]),requestJson,responseJson,now,now,timeZone]),
    statement("INSERT INTO bug_history(signature,event_id,kind,at) VALUES(?,?,'occurrence',?)",[signature,crypto.randomUUID(),now])]);
  return {signature,hits:1};
}
export async function resolveBug(db,signature){
  await ensure(db);
  if(!/^[a-f0-9]{32}$/.test(String(signature||'')))return false;
  const existing=await db.read('SELECT signature FROM bug_reports WHERE signature=?',[signature]);
  if(!existing.length)return false;
  const now=Date.now();
  await db.atomic([
    statement("INSERT INTO bug_history(signature,event_id,kind,at) SELECT ?,?,'resolved',? FROM bug_reports WHERE signature=? AND resolved=0",[signature,crypto.randomUUID(),now,signature]),
    statement('UPDATE bug_reports SET resolved=1,resolved_at=? WHERE signature=? AND resolved=0',[now,signature]),
  ]);
  return true;
}
function bugView(row,history=[]){
  const occurrences=history.filter(event=>event.kind==='occurrence').map(event=>({at:Number(event.at),inferred:Number(event.inferred)===1}));
  return {
    id:row.signature,method:row.method,path:row.path,status:Number(row.status),error:row.error,hits:Number(row.hits),
    accounts:JSON.parse(row.accounts_json||'[]'),request:JSON.parse(row.request_json||'{}'),response:JSON.parse(row.response_json||'{}'),
    firstAt:Number(row.first_at),lastAt:Number(row.last_at),timeZone:zoneName(row.time_zone),
    when:formatBugTime(row.last_at,row.time_zone),firstWhen:formatBugTime(row.first_at,row.time_zone),
    resolved:Number(row.resolved)===1,resolvedAt:Number(row.resolved_at)||null,
    occurrences,undatedOccurrences:Math.max(0,Number(row.hits)-occurrences.length),
    resolutions:history.filter(event=>event.kind==='resolved').map(event=>({at:Number(event.at)})),
  };
}
async function bugViews(db,rows){
  if(!rows.length)return [];
  const events=await db.read(`SELECT signature,kind,at,inferred FROM bug_history WHERE signature IN (${rows.map(()=>'?').join(',')}) ORDER BY at DESC`,rows.map(row=>row.signature));
  const history=new Map();for(const event of events){if(!history.has(event.signature))history.set(event.signature,[]);history.get(event.signature).push(event);}
  return rows.map(row=>bugView(row,history.get(row.signature)||[]));
}
export async function listBugs(db){
  await ensure(db);
  const rows=await db.read(`SELECT signature,method,path,status,error,hits,accounts_json,request_json,response_json,first_at,last_at,time_zone,resolved,resolved_at
    FROM bug_reports ORDER BY resolved, last_at DESC, hits DESC`);
  return bugViews(db,rows);
}
export async function listBugHeads(db){
  await ensure(db);
  const rows=await db.read(`SELECT signature,hits,last_at,resolved,resolved_at FROM bug_reports ORDER BY last_at DESC`);
  return rows.map(row=>({id:row.signature,hits:Number(row.hits),lastAt:Number(row.last_at),resolved:Number(row.resolved)===1,resolvedAt:Number(row.resolved_at)||null}));
}
export async function listBugsByIds(db,ids){
  await ensure(db);
  const wanted=[...new Set(ids)];
  if(!wanted.length)return [];
  const rows=await db.read(`SELECT signature,method,path,status,error,hits,accounts_json,request_json,response_json,first_at,last_at,time_zone,resolved,resolved_at
    FROM bug_reports WHERE signature IN (${wanted.map(()=>'?').join(',')})`,wanted);
  const byId=new Map((await bugViews(db,rows)).map(row=>[row.id,row]));
  return wanted.map(id=>byId.get(id)).filter(Boolean);
}
export async function recordHttpBug(db,actor,request,response,application={}){
  if(!db||!response)return;
  const url=new URL(request.url);
  if((!url.pathname.startsWith('/api/')&&url.pathname!=='/lookup'&&url.pathname!=='/translate')||url.pathname==='/api/bugs'||url.pathname.endsWith('/media'))return;
  if(response.status>=200&&response.status<300)return;
  const userAgent=request.headers.get('user-agent')||'';
  if(/l9scan|leakix|shodan|censys|nikto|sqlmap|nmap|securityresearch|nuclei|zgrab|masscan/i.test(userAgent))return;
  if(/\.(?:php|asp|aspx|jsp|env)(?:$|\/)/i.test(url.pathname))return;
  if(/^\/api\/(?:v\d+|\d+\.\d+)\//i.test(url.pathname))return;
  if(/^\/api\/(?:config|setup|system|global|backup|info|apikey|ping|actuator|env|health)(?:\/|$|\.|\-)/i.test(url.pathname))return;
  if(/^\/api\/(?:graphql|gql|swagger|openapi|postman|auth|org|alert-notifications|datasources|contents|mlflow)(?:\/|$|\.)/i.test(url.pathname))return;
  if(/(?:^|\/)config\.js(?:\/|$)/i.test(url.pathname))return;
  if(url.pathname==='/lookup'&&response.status===404)return;
  let responseText='';
  try{responseText=await response.text();}catch{responseText='';}
  let error='';
  try{error=JSON.parse(responseText).error||'';}catch{error='';}
  if(!error)error=clipText(responseText)||('HTTP '+response.status);
  let requestText='';
  if(!['GET','HEAD'].includes(request.method)){
    try{requestText=await request.text();}catch{requestText='';}
  }
  await saveBug(db,{
    account:actor?{id:actor.id||'',login:actor.login||'',role:actor.role||''}:{id:'',login:'',role:''},
    method:request.method,path:url.pathname,status:response.status,error,timeZone:'UTC',
    request:{method:request.method,url:url.pathname+url.search,headers:headerMap(request.headers),body:clipText(requestText),context:{application}},
    response:{status:response.status,headers:headerMap(response.headers),body:clipText(responseText)}
  });
}

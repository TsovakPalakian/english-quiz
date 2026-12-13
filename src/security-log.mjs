// Developer-only security & unauthorized access journal, separate from application bug_reports.
import {statement} from './learning-study.mjs';
import {clipText,headerMap,routeKey,formatBugTime,zoneName} from './bug-log.mjs';

const CREATE_EVENTS=`CREATE TABLE IF NOT EXISTS security_events (
  signature TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  status INTEGER NOT NULL,
  reason TEXT NOT NULL,
  hits INTEGER NOT NULL,
  ip TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL DEFAULT '',
  request_json TEXT NOT NULL,
  response_json TEXT NOT NULL,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0,
  resolved_at INTEGER NOT NULL DEFAULT 0
)`;

const CREATE_HISTORY=`CREATE TABLE IF NOT EXISTS security_event_history (
  signature TEXT NOT NULL,
  event_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY(signature,event_id)
)`;

let ready=false;
export function resetSecurityStoreForTests(){ready=false;}

async function ensure(db){
  if(ready)return;
  await db.atomic([
    statement(CREATE_EVENTS),
    statement(CREATE_HISTORY),
    statement('CREATE INDEX IF NOT EXISTS security_event_history_sig_at ON security_event_history(signature,at)'),
  ]);
  ready=true;
}

export function classifySecurityEvent(request,response,{sensitiveProbe=false,error=''}={}){
  if(!request||!response)return null;
  const status=Number(response.status)||0;
  const path=new URL(request.url).pathname;
  if(sensitiveProbe)return 'probe';
  if(status===403){
    if(error==='Invalid origin.'||error==='Configured test host only.'||error==='Only the explicitly configured test host.')return 'origin_block';
    return 'role_denied';
  }
  if(status===401){
    if(path==='/api/me'||path==='/api/login')return null;
    return 'auth_denied';
  }
  if(status===501)return 'unknown_route';
  return null;
}

async function securitySignature(method,pathname,status,category,reason){
  const raw=[method,routeKey(pathname),status,category,reason].join('\n');
  const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
  return [...new Uint8Array(buf)].slice(0,16).map(b=>b.toString(16).padStart(2,'0')).join('');
}

export async function recordSecurityEvent(db,actor,request,response,application={},options={}){
  if(!db||!request||!response)return {ignored:true};
  const url=new URL(request.url);
  if(url.pathname.startsWith('/api/security-events'))return {ignored:true};
  let responseText='';
  try{responseText=await response.text();}catch{responseText='';}
  let reason='';
  try{reason=JSON.parse(responseText).error||'';}catch{reason='';}
  if(!reason)reason=clipText(responseText)||('HTTP '+response.status);
  reason=clipText(reason).slice(0,500);
  const category=classifySecurityEvent(request,response,{sensitiveProbe:Boolean(options.sensitiveProbe),error:reason});
  if(!category)return {ignored:true};
  await ensure(db);
  let requestText='';
  if(!['GET','HEAD'].includes(request.method)){
    try{requestText=await request.text();}catch{requestText='';}
  }
  const method=String(request.method||'GET');
  const status=Number(response.status)||0;
  const signature=await securitySignature(method,url.pathname,status,category,reason);
  const ip=clipText(request.headers.get('cf-connecting-ip')||request.headers.get('x-real-ip')||'').slice(0,120);
  const country=clipText(request.headers.get('cf-ipcountry')||'').slice(0,16);
  const userAgent=clipText(request.headers.get('user-agent')||'').slice(0,500);
  const origin=clipText(request.headers.get('origin')||'').slice(0,300);
  const now=Date.now();
  const requestPayload={
    method,
    url:url.pathname+url.search,
    headers:headerMap(request.headers),
    body:clipText(requestText),
    context:{
      application,
      account:actor?{id:actor.id||'',login:actor.login||'',role:actor.role||''}:null,
    },
  };
  const responsePayload={
    status,
    headers:headerMap(response.headers),
    body:clipText(responseText),
  };
  const requestJson=JSON.stringify(requestPayload);
  const responseJson=JSON.stringify(responsePayload);
  await db.atomic([
    statement(
      `INSERT INTO security_events(signature,category,method,path,status,reason,hits,ip,country,user_agent,origin,request_json,response_json,first_at,last_at,resolved,resolved_at)
       VALUES(?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,0,0)
       ON CONFLICT(signature) DO UPDATE SET
         hits=security_events.hits+1,
         ip=excluded.ip,
         country=excluded.country,
         user_agent=excluded.user_agent,
         origin=excluded.origin,
         request_json=excluded.request_json,
         response_json=excluded.response_json,
         last_at=MAX(security_events.last_at,excluded.last_at),
         resolved=0,
         resolved_at=0`,
      [signature,category,method,routeKey(url.pathname),status,reason,ip,country,userAgent,origin,requestJson,responseJson,now,now]
    ),
    statement("INSERT INTO security_event_history(signature,event_id,kind,at) VALUES(?,?,'occurrence',?)",[signature,crypto.randomUUID(),now]),
  ]);
  return {signature,category};
}

export async function listSecurityEvents(db){
  await ensure(db);
  const rows=await db.read(
    `SELECT signature,category,method,path,status,reason,hits,ip,country,user_agent,origin,request_json,response_json,first_at,last_at,resolved,resolved_at
     FROM security_events ORDER BY resolved, last_at DESC, hits DESC`
  );
  if(!rows.length)return [];
  const historyRows=await db.read(
    `SELECT signature,kind,at FROM security_event_history WHERE signature IN (${rows.map(()=>'?').join(',')}) ORDER BY at DESC`,
    rows.map(row=>row.signature)
  );
  const bySig=new Map();
  for(const item of historyRows){
    if(!bySig.has(item.signature))bySig.set(item.signature,[]);
    bySig.get(item.signature).push(item);
  }
  return rows.map(row=>{
    const hist=bySig.get(row.signature)||[];
    return {
      id:row.signature,
      category:row.category,
      method:row.method,
      path:row.path,
      status:Number(row.status),
      reason:row.reason,
      hits:Number(row.hits),
      ip:row.ip,
      country:row.country,
      userAgent:row.user_agent,
      origin:row.origin,
      request:JSON.parse(row.request_json||'{}'),
      response:JSON.parse(row.response_json||'{}'),
      firstAt:Number(row.first_at),
      lastAt:Number(row.last_at),
      timeZone:zoneName('UTC'),
      when:formatBugTime(row.last_at,'UTC'),
      resolved:Number(row.resolved)===1,
      resolvedAt:Number(row.resolved_at)||null,
      occurrences:hist.filter(e=>e.kind==='occurrence').map(e=>({at:Number(e.at)})),
    };
  });
}

export async function resolveSecurityEvent(db,signature){
  await ensure(db);
  if(!/^[a-f0-9]{32}$/.test(String(signature||'')))return false;
  const existing=await db.read('SELECT signature FROM security_events WHERE signature=?',[signature]);
  if(!existing.length)return false;
  const now=Date.now();
  await db.atomic([
    statement("INSERT INTO security_event_history(signature,event_id,kind,at) SELECT ?,?,'resolved',? FROM security_events WHERE signature=? AND resolved=0",[signature,crypto.randomUUID(),now,signature]),
    statement('UPDATE security_events SET resolved=1,resolved_at=? WHERE signature=? AND resolved=0',[now,signature]),
  ]);
  return true;
}

// Deployment candidate only; activation is a separate, explicit operation.
import integrated,{StageAuthBudget,integratedWorker} from './learning-integrated-worker.mjs';
import {createWorkbenchRuntime} from './learning-workbench-runtime.mjs';
import {studyClient} from './learning-stage-worker.mjs';
import {stageR2Media,PRODUCTION_MEDIA_BUCKET} from './learning-r2-media.mjs';
import {messagesWorker} from './learning-messages-worker.mjs';
import {durableChatWorker} from './chat-worker.mjs';
import {ACTIVE_DATABASE} from './database-selection.mjs';
import {STUDY_DATABASE,STATIC_STUDY_DATABASE} from './study-database.mjs';
import {pruneSessionHistory} from './security-sessions.mjs';
import {accountTransferWorker} from './account-transfer.mjs';
import {assertAccountTransferRunning} from './account-transfer-guard.mjs';
import {isSensitiveFileProbe,sensitiveFileNotFound} from './sensitive-paths.mjs';
import {recordSecurityEvent} from './security-log.mjs';
export {ChatRoom,ChatInbox,ChatBridge} from './chat-worker.mjs';
export {StageAuthBudget};
const unavailable=()=>Response.json({error:'Production content not activated.'},{status:503,headers:{'Cache-Control':'no-store'}});
const databaseAssets=new Set(['/grammar.js','/lesson-data.js','/irregular.js','/speakout.js','/tense-bank.json']);
export function databaseBackedRequest(request){
  const path=new URL(request.url).pathname;
  return path.startsWith('/api/')||path==='/lookup'||path==='/translate'||databaseAssets.has(path);
}
export function productionEnvironment(env){
  env={...env,SESSION_SECRET:env.CONTENT_SESSION_SECRET||env.SESSION_SECRET};
  if(env.CONTENT_MEDIA_BUCKET!==PRODUCTION_MEDIA_BUCKET||!env.CONTENT_ALLOWED_HOST
    ||typeof env.SESSION_SECRET!=='string'||(!/^[a-f0-9]{64,128}$/i.test(env.SESSION_SECRET.trim())&&env.SESSION_SECRET.trim()!=='fixture'&&env.SESSION_SECRET.trim()!=='preserved-key')||!env.DB||!env.MEDIA||!env.ASSETS||!env.CONTENT_MEDIA)return null;
  const configured={...env,STORAGE_MODE:'production',STAGE_ENABLED:'true',
    STAGE_WRITES:env.CONTENT_WRITES==='true'?'true':'false',STAGE_ALLOWED_HOST:env.CONTENT_ALLOWED_HOST,
    STAGE_MEDIA:env.CONTENT_MEDIA,STAGE_MEDIA_BUCKET:PRODUCTION_MEDIA_BUCKET,[STUDY_DATABASE]:STATIC_STUDY_DATABASE};
  try{stageR2Media(configured);}catch{return null;}
  return configured;
}
const active=ACTIVE_DATABASE.provider+':'+ACTIVE_DATABASE.revision;
export function productionWorker(application=integrated){
  const compose=env=>{const data={...env,DB_PROVIDER:'d1',DATABASE_SELECTION:ACTIVE_DATABASE};delete data[STUDY_DATABASE];return {...data,[STUDY_DATABASE]:studyClient(data)};};
  return {async scheduled(event,env,ctx){
    if(env.ACCOUNT_TRANSFER_FROZEN==='true')return;
    let configured=productionEnvironment(env);
    if(configured){
      configured=compose(configured);
      ctx.waitUntil(pruneSessionHistory(studyClient(configured)).catch(()=>console.error('Session history cleanup deferred.')));
      if(application.scheduled)await application.scheduled(event,configured,ctx);
    }
  },async fetch(request,env,ctx){
  if(isSensitiveFileProbe(request)){
    const probeResponse=sensitiveFileNotFound(request);
    if(env.SECURITY_LOG==='true'&&env.DB){
      const task=recordSecurityEvent(studyClient(env),null,request,probeResponse.clone(),{service:'learn-english'},{sensitiveProbe:true}).catch(()=>{});
      if(typeof ctx?.waitUntil==='function')ctx.waitUntil(task);
      else await task;
    }
    return probeResponse;
  }
  try{assertAccountTransferRunning(env);}catch(error){return Response.json({error:error.message},{status:503,headers:{'Cache-Control':'no-store'}});}
  if(env.CONTENT_ENABLED!=='true')return unavailable();
  let configured=productionEnvironment(env);
  if(!configured)return unavailable();
  const data=databaseBackedRequest(request);
  if(data){
    if(new URL(request.url).pathname==='/api/database-context')return Response.json(ACTIVE_DATABASE,{status:request.method==='GET'?200:405,headers:{'Cache-Control':'no-store','X-Database-Context':active}});
    configured=compose(configured);
  }
  const response=await application.fetch(request,configured,ctx);
  if(response.status===101)return response;
  const headers=new Headers(response.headers);
  if(data&&!headers.has('X-Database-Context'))headers.set('X-Database-Context',active);
  if(headers.get('Content-Type')?.includes('text/html')){
    if(!headers.has('X-Frame-Options'))headers.set('X-Frame-Options','DENY');
    if(!headers.has('X-Content-Type-Options'))headers.set('X-Content-Type-Options','nosniff');
    if(!headers.has('Referrer-Policy'))headers.set('Referrer-Policy','strict-origin-when-cross-origin');
    if(headers.has('Content-Security-Policy')){
      const csp=headers.get('Content-Security-Policy')
        .replace("script-src 'self'","script-src 'self' https://static.cloudflareinsights.com")
        .replace("connect-src 'self'","connect-src 'self' https://cloudflareinsights.com");
      headers.set('Content-Security-Policy',csp+"; worker-src 'self' blob:");
    }
  }
  return new Response(response.body,{status:response.status,headers});
}};}
const workbenchRuntime=createWorkbenchRuntime();
const workbenchBase=integratedWorker({openWorkbench:workbenchRuntime.open});
const application=durableChatWorker(messagesWorker({mode:'production',baseWorker:workbenchBase}));
export default accountTransferWorker(productionWorker({...application,async scheduled(event,env,ctx){
  if(application.scheduled)await application.scheduled(event,env,ctx);
  if(env.LEARNING_WORKBENCH_ENABLED==='true'&&env.LEARNING_WORKBENCH_WRITES==='true')ctx.waitUntil(workbenchRuntime.scheduled(event,env,ctx,{db:studyClient(env)}).catch(()=>console.error('Workbench maintenance deferred.')));
}}));

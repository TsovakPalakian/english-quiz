import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {recordSecurityEvent,listSecurityEvents,resolveSecurityEvent,classifySecurityEvent,resetSecurityStoreForTests} from '../src/security-log.mjs';
import {integratedWorker} from '../src/learning-integrated-worker.mjs';

const plain=value=>value&&typeof value==='object'&&'type' in value?value.value:value;
function memory(){
  const sql=new DatabaseSync(':memory:');
  return {
    sql,
    get rows(){try{return sql.prepare('SELECT * FROM security_events').all();}catch{return [];}},
    get bugRows(){try{return sql.prepare('SELECT * FROM bug_reports').all();}catch{return [];}},
    async read(query,args=[]){return sql.prepare(query).all(...args);},
    async atomic(commands){
      sql.exec('BEGIN');
      try{for(const c of commands)sql.prepare(c.sql).run(...(c.args||[]).map(plain));sql.exec('COMMIT');}
      catch(error){sql.exec('ROLLBACK');throw error;}
    }
  };
}

test('classifySecurityEvent categorizes probes, origin blocks, role denials, auth denials, and unknown routes',()=>{
  assert.equal(classifySecurityEvent(new Request('https://lumiscia.org/.env'),new Response(null,{status:404}),{sensitiveProbe:true}),'probe');
  assert.equal(classifySecurityEvent(new Request('https://lumiscia.org/api/mcp/mcp',{method:'POST'}),new Response(null,{status:403}),{error:'Invalid origin.'}),'origin_block');
  assert.equal(classifySecurityEvent(new Request('https://lumiscia.org/api/admin/users'),new Response(null,{status:403}),{error:'Teachers only.'}),'role_denied');
  assert.equal(classifySecurityEvent(new Request('https://lumiscia.org/api/lessons'),new Response(null,{status:401}),{error:'Sign in first.'}),'auth_denied');
  assert.equal(classifySecurityEvent(new Request('https://lumiscia.org/api/me'),new Response(null,{status:401}),{error:'Sign in first.'}),null);
  assert.equal(classifySecurityEvent(new Request('https://lumiscia.org/api/login',{method:'POST'}),new Response(null,{status:401}),{error:'Wrong password.'}),null);
  assert.equal(classifySecurityEvent(new Request('https://lumiscia.org/mcp'),new Response(null,{status:501}),{error:'Not migrated. No production fallback.'}),'unknown_route');
});

test('recordSecurityEvent records scanners, masks secrets, aggregates hits, and resolves events',async()=>{
  resetSecurityStoreForTests();
  const db=memory();
  const req=(url,init={})=>new Request('https://lumiscia.org'+url,init);
  await recordSecurityEvent(db,null,
    req('/api/mcp/mcp',{method:'POST',headers:{'user-agent':'mcp/1.0.0','cf-connecting-ip':'212.36.35.110','cf-ipcountry':'GB',cookie:'session=secret'},body:'{"method":"initialize"}'}),
    new Response(JSON.stringify({error:'Invalid origin.'}),{status:403,headers:{'content-type':'application/json'}})
  );
  await recordSecurityEvent(db,null,
    req('/api/mcp/mcp',{method:'POST',headers:{'user-agent':'mcp/1.0.0','cf-connecting-ip':'212.36.35.110','cf-ipcountry':'GB',cookie:'session=secret'},body:'{"method":"tools/list"}'}),
    new Response(JSON.stringify({error:'Invalid origin.'}),{status:403,headers:{'content-type':'application/json'}})
  );
  await recordSecurityEvent(db,null,
    req('/.env',{headers:{'user-agent':'Mozilla/5.0 (l9scan/1.0; +https://leakix.net)','cf-connecting-ip':'185.220.101.4','cf-ipcountry':'DE'}}),
    new Response(JSON.stringify({error:'Not found.'}),{status:404}),
    {},
    {sensitiveProbe:true}
  );
  const events=await listSecurityEvents(db);
  assert.equal(events.length,2);
  const mcp=events.find(e=>e.path==='/api/mcp/mcp');
  assert.ok(mcp);
  assert.equal(mcp.category,'origin_block');
  assert.equal(mcp.hits,2);
  assert.equal(mcp.ip,'212.36.35.110');
  assert.equal(mcp.country,'GB');
  assert.equal(mcp.userAgent,'mcp/1.0.0');
  assert.equal(mcp.request.headers.cookie,'[hidden]');
  const envProbe=events.find(e=>e.path==='/.env');
  assert.ok(envProbe);
  assert.equal(envProbe.category,'probe');
  assert.equal(await resolveSecurityEvent(db,mcp.id),true);
  const updated=await listSecurityEvents(db);
  assert.equal(updated.find(e=>e.id===mcp.id).resolved,true);
  assert.equal(db.bugRows.length,0);
  db.sql.close();
});

test('integratedWorker records sensitive probes and origin blocks in security_events and restricts API to DEVELOPER',async()=>{
  resetSecurityStoreForTests();
  const db=memory();
  let actor=null;
  const worker=integratedWorker({authenticate:async()=>actor,studyDatabase:()=>db});
  const env={STAGE_ENABLED:'true',STAGE_ALLOWED_HOST:'lumiscia.org',ACCOUNT_QUERY_LIMIT_ENABLED:'false',BUG_LOG:'true',SECURITY_LOG:'true',DB:{prepare(){throw new Error('no');}}};

  const probeRes=await worker.fetch(new Request('https://lumiscia.org/.env',{headers:{'user-agent':'l9scan/1.0','cf-connecting-ip':'1.2.3.4','cf-ipcountry':'DE'}}),env);
  assert.equal(probeRes.status,404);

  const mcpRes=await worker.fetch(new Request('https://lumiscia.org/api/mcp/mcp',{method:'POST',headers:{'user-agent':'mcp/1.0.0','cf-connecting-ip':'212.36.35.110','cf-ipcountry':'GB'},body:'{"jsonrpc":"2.0","method":"tools/list","id":2}'}),env);
  assert.equal(mcpRes.status,403);

  const events=await listSecurityEvents(db);
  assert.equal(events.length,2);
  assert.ok(events.some(e=>e.category==='probe'&&e.path==='/.env'));
  assert.ok(events.some(e=>e.category==='origin_block'&&e.path==='/api/mcp/mcp'));

  assert.equal((await worker.fetch(new Request('https://lumiscia.org/api/security-events'),env)).status,401);
  actor={id:'u1',login:'Student',role:'USER'};
  assert.equal((await worker.fetch(new Request('https://lumiscia.org/api/security-events'),env)).status,403);
  actor={id:'d1',login:'Dev',role:'DEVELOPER'};
  const devRes=await worker.fetch(new Request('https://lumiscia.org/api/security-events'),env);
  assert.equal(devRes.status,200);
  const data=await devRes.json();
  assert.equal(data.events.length,2);

  const targetId=data.events[0].id;
  const resolveRes=await worker.fetch(new Request('https://lumiscia.org/api/security-events/resolve',{method:'POST',headers:{Origin:'https://lumiscia.org','Content-Type':'application/json'},body:JSON.stringify({id:targetId})}),env);
  assert.equal(resolveRes.status,200);
  assert.equal((await listSecurityEvents(db)).find(e=>e.id===targetId).resolved,true);
  db.sql.close();
});

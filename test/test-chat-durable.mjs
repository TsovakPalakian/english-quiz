import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {ChatRoom,ChatInbox,chatCall,chatSocketExpires,directRoomId} from '../src/chat-durable.mjs';
import {chatDatabaseHeaders} from '../src/chat-database.mjs';
import {ChatBridge,chatInboxLive,durableChatWorker} from '../src/chat-worker.mjs';
import {profileAllowed} from '../src/chat-profiles.mjs';
import {CHAT_FILE_LIMIT,chatFileMetadata,chatFileResponse} from '../src/chat-attachments.mjs';
import {chatPreviewUrl,chatLinkPreview} from '../src/chat-previews.mjs';
import {MessageService} from '../src/learning-messages.mjs';
import {AssessmentService} from '../src/learning-assessment.mjs';
import {ExamWorkflowService} from '../src/exam-workflow.mjs';
import {ExamService} from '../src/learning-exams.mjs';
import {applyLearningSchema} from './learning-test-schema.mjs';
import {bindChatEncryption} from '../src/chat-encryption.mjs';
function fixture(journal){
  const env={CONTENT_SESSION_SECRET:'fixture-secret'},databases=[],pending=[];
  for(const [binding,Type] of [['CHAT_ROOM',ChatRoom],['CHAT_INBOX',ChatInbox],...(journal?[['CHAT_BRIDGE',class extends ChatBridge{constructor(ctx,env){super(ctx,env,{studyDatabase:()=>journal});}}]]:[])]){
    const objects=new Map();env[binding]={idFromName:id=>id,get(id){
      if(!objects.has(id)){
        const db=new DatabaseSync(':memory:');databases.push(db);const sockets=[];
        const ctx={storage:{sql:{exec(query,...args){let result=[];for(const text of query.split(';').filter(s=>s.trim())){if(/CREATE TRIGGER/.test(query)){db.exec(query);return {toArray:()=>[]};}const stmt=db.prepare(text);if(stmt.columns().length)result=stmt.all(...args);else stmt.run(...args);}return {toArray:()=>result};}},transactionSync(fn){db.exec('BEGIN');try{const value=fn();db.exec('COMMIT');return value;}catch(e){db.exec('ROLLBACK');throw e;}},setAlarm:async()=>{},deleteAlarm:async()=>{}},waitUntil(job){pending.push(job);},getWebSockets:()=>sockets};
        objects.set(id,new Type(ctx,env));
      }return objects.get(id);
    }};
  }
  const alice={id:'alice',name:'Alice',role:'USER',groupId:1},bob={id:'bob',name:'Bob',role:'USER',groupId:1},teacher={id:'teacher',name:'Teacher',role:'ADMIN'};
  env.DB={prepare:()=>({all:async()=>({results:[alice,bob,teacher].map(u=>({...u,active:1}))})})};
  const boot=async()=>{for(const p of [alice,bob,teacher])await chatCall(env,'CHAT_INBOX',p.id,'/configure',{profile:p,contacts:[alice,bob,teacher].filter(q=>q!==p),groups:[{id:1,title:'A1'}]});};
  const drain=async()=>{while(pending.length)await Promise.all(pending.splice(0));};
  return {env,alice,bob,teacher,boot,drain,close:()=>databases.forEach(db=>db.close())};
}
async function managedChat(f,kind='direct'){
  await f.boot();const id=kind==='direct'?directRoomId('alice','bob'):'group:1';
  await chatCall(f.env,'CHAT_ROOM',id,'/configure',{room:{id,kind,groupId:kind==='group'?1:null,title:'A1'},members:[f.alice,f.bob,f.teacher].filter(p=>kind==='group'||p!==f.teacher)});
  await chatCall(f.env,'CHAT_ROOM',id,'/import',{initial:true,messages:[],complete:true});
  await f.drain();return {id,command:(actor,action,body={})=>chatCall(f.env,'CHAT_INBOX',actor,'/command',{action,body:{roomId:id,...body}})};
}
test('a new group student sees earlier messages only when allowed at entry',async()=>{
  const f=fixture();try{
    const c=await managedChat(f,'group');
    await c.command('alice','send',{text:'Before the new student',clientKey:'before-new'});await f.drain();
    await chatCall(f.env,'CHAT_ROOM',c.id,'/import',{messages:[{sender_id:'teacher',sender_name:'Teacher',category:'learning',body:'Lesson',client_key:'learn-new',created_ms:Date.now()}]});await f.drain();
    const room=f.env.CHAT_ROOM.get(c.id);
    const newbie={id:'newbie',name:'Newbie',role:'USER'},shown={id:'shown',name:'Shown',role:'USER',seeEarlier:true};
    const members=[f.alice,f.bob,f.teacher];
    await chatCall(f.env,'CHAT_ROOM',c.id,'/configure',{room:{id:c.id,kind:'group',groupId:1,title:'A1'},members:[...members,newbie,shown]});
    assert.equal(room.history(newbie,{}).messages.length,0);
    assert.equal(room.history(newbie,{category:'learning'}).messages.length,1);
    assert.equal(room.history(shown,{}).messages.length,1);
    const last=room.one('SELECT COALESCE(MAX(id),0) id FROM messages').id;
    assert.equal(room.one('SELECT joined FROM members WHERE id=?','shown').joined,0);
    assert.equal(room.one('SELECT read_personal FROM members WHERE id=?','shown').read_personal,last);
    assert.ok(room.one('SELECT joined FROM members WHERE id=?','newbie').joined>0);
    await chatCall(f.env,'CHAT_ROOM',c.id,'/configure',{room:{id:c.id,kind:'group',groupId:1,title:'A1'},members:[...members,{...newbie,seeEarlier:true},shown]});
    assert.equal(room.history(newbie,{}).messages.length,0);
    assert.equal(room.history(shown,{}).messages.length,1);
    const circle='circle:1',carol={id:'carol',name:'Carol',role:'USER',seeEarlier:true};
    await chatCall(f.env,'CHAT_ROOM',circle,'/configure',{room:{id:circle,kind:'circle',title:'Circle'},members:[f.alice]});
    await chatCall(f.env,'CHAT_ROOM',circle,'/import',{initial:true,messages:[{id:1,sender_id:'alice',sender_name:'Alice',category:'personal',body:'Circle past',client_key:'circle-past',created_ms:Date.now()}],complete:true});await f.drain();
    await chatCall(f.env,'CHAT_ROOM',circle,'/configure',{room:{id:circle,kind:'circle',title:'Circle'},members:[f.alice,carol]});
    const circleRoom=f.env.CHAT_ROOM.get(circle);
    assert.equal(circleRoom.history(carol,{}).messages.length,0);
    assert.equal(circleRoom.one('SELECT joined FROM members WHERE id=?','carol').joined,1);
  }finally{await f.drain();f.close();}
});
test('signing in again keeps a student message visible and reading clears the badge',async()=>{
  const f=fixture();try{
    const c=await managedChat(f,'group');
    await c.command('alice','send',{text:'From the student',clientKey:'from-student'});await f.drain();
    const room=f.env.CHAT_ROOM.get(c.id);
    const again={...f.alice,id:Number(42)};
    await chatCall(f.env,'CHAT_ROOM',c.id,'/configure',{room:{id:c.id,kind:'group',groupId:1,title:'A1'},members:[f.alice,f.bob,f.teacher]});
    assert.equal(room.history(f.teacher,{}).messages.some(message=>message.text==='From the student'),true);
    assert.equal(room.history(f.alice,{}).messages.some(message=>message.text==='From the student'),true);
    await chatCall(f.env,'CHAT_ROOM','group:42','/configure',{room:{id:'group:42',kind:'group',groupId:42,title:'B1'},members:[{id:'42',name:'Numeric',role:'USER'}]});
    await chatCall(f.env,'CHAT_ROOM','group:42','/import',{initial:true,messages:[{id:1,sender_id:'42',sender_name:'Numeric',category:'personal',body:'Kept after sign-in',client_key:'kept',created_ms:Date.now()}],complete:true});await f.drain();
    await chatCall(f.env,'CHAT_ROOM','group:42','/configure',{room:{id:'group:42',kind:'group',groupId:42,title:'B1'},members:[again]});
    const numeric=f.env.CHAT_ROOM.get('group:42');
    assert.equal(numeric.history({id:'42'},{}).messages.length,1);
    const direct=await managedChat(f,'direct');
    await direct.command('bob','send',{text:'Student line',clientKey:'student-line'});await f.drain();
    const directRoom=f.env.CHAT_ROOM.get(direct.id);
    const last=directRoom.one('SELECT COALESCE(MAX(id),0) id FROM messages').id;
    const read=directRoom.read(f.alice,{category:'personal',through:last});
    assert.equal(read.room.unread.personal,0);
  }finally{await f.drain();f.close();}
});
test('staff chat profiles stay inside contacts and rooms',async()=>{
  const f=fixture();try{
    await f.boot();
    const inbox=f.env.CHAT_INBOX.get('teacher');
    assert.equal(profileAllowed(inbox,'teacher'),true);
    assert.equal(profileAllowed(inbox,'alice'),true);
    assert.equal(profileAllowed(inbox,'outsider'),false);
    assert.equal(profileAllowed(inbox,'group:1'),true);
    assert.equal(profileAllowed(inbox,'group:9'),false);
    inbox.sql.exec('INSERT INTO rooms(id,data) VALUES(?,?)','direct:teacher:outsider',JSON.stringify({id:'direct:teacher:outsider',peerId:'outsider',active:true}));
    assert.equal(profileAllowed(inbox,'outsider'),true);
    inbox.sql.exec('UPDATE rooms SET data=? WHERE id=?',JSON.stringify({id:'direct:teacher:outsider',peerId:'outsider',active:true,access:{blocked:true}}),'direct:teacher:outsider');
    assert.equal(profileAllowed(inbox,'outsider'),false);
    inbox.sql.exec('DELETE FROM rooms WHERE id=?','direct:teacher:outsider');
    inbox.set('discovered:outsider',{expires:Date.now()+60000});
    assert.equal(profileAllowed(inbox,'outsider'),true);
    inbox.set('discovered:outsider',{expires:Date.now()-1000});
    assert.equal(profileAllowed(inbox,'outsider'),false);
  }finally{await f.drain();f.close();}
});
test('Account purge removes personal messages and inbox references while preserving other group messages',async()=>{
  const f=fixture();try{
    const c=await managedChat(f,'group');
    await c.command('alice','send',{text:'Deleted student private content',clientKey:'purge-alice'});
    await c.command('bob','send',{text:'Keep the other student',clientKey:'purge-bob'});await f.drain();
    await chatCall(f.env,'CHAT_ROOM',c.id,'/purge-account',{accountId:'alice'});
    await chatCall(f.env,'CHAT_INBOX','alice','/purge-account',{accountId:'alice'});
    await chatCall(f.env,'CHAT_INBOX','bob','/purge-account',{accountId:'alice'});
    const room=f.env.CHAT_ROOM.get(c.id);
    assert.equal(room.one('SELECT COUNT(*) n FROM messages').n,1);
    assert.equal(room.one('SELECT sender FROM messages').sender,'bob');
    assert.equal(room.one('SELECT COUNT(*) n FROM members WHERE id=?','alice').n,0);
    assert.equal(f.env.CHAT_INBOX.get('alice').snapshot().profile.id,'alice');
    assert.equal(f.env.CHAT_INBOX.get('alice').snapshot().rooms.length,0);
  }finally{await f.drain();f.close();}
});
test('room summaries expose only public peer roles, never internal developer roles',async()=>{
  const f=fixture();try{const c=await managedChat(f);
    assert.equal((await c.command('alice','snapshot')).rooms.find(r=>r.id===c.id).peerRole,'Student');
    const room=f.env.CHAT_ROOM.get(c.id);
    await chatCall(f.env,'CHAT_ROOM',c.id,'/configure',{room:{id:c.id,kind:'direct',title:'Private conversation'},members:[f.alice,{...f.bob,role:'DEVELOPER'}]});
    assert.equal(room.summary('alice').peerRole,'Support');
    assert.ok(!JSON.stringify(room.summary('alice')).includes('DEVELOPER'));
  }finally{await f.drain();f.close();}
});
test('chat preferences persist per account, archive suppresses unread and cannot change peers',async()=>{
  const f=fixture();try{const c=await managedChat(f);
    await c.command('bob','send',{text:'hello',clientKey:'managed-1'});await f.drain();
    await c.command('alice','room-settings',{archived:true,pinOrder:1,sound:'common-toad'});await f.drain();
    const a=(await c.command('alice','snapshot')).rooms.find(r=>r.id===c.id),b=(await c.command('bob','snapshot')).rooms.find(r=>r.id===c.id);
    assert.equal(a.archived,true);assert.equal(a.pinOrder,1);assert.equal(a.sound,'common-toad');assert.ok(!b.archived);assert.equal((await c.command('alice','snapshot')).total,0);
    await c.command('bob','send',{text:'still archived',clientKey:'managed-2'});await f.drain();
    assert.equal((await c.command('alice','snapshot')).total,0);assert.equal(f.env.CHAT_ROOM.get(c.id).summary('alice').unread.personal,2);assert.equal((await c.command('alice','history')).messages.length,2);
    await c.command('alice','room-settings',{archived:false});await f.drain();assert.equal((await c.command('alice','snapshot')).total,0);
  }finally{await f.drain();f.close();}
});
test('mute deadlines expire without writing and invalid preferences are rejected atomically',async()=>{
  const f=fixture();try{const c=await managedChat(f),until=Date.now()+60000;
    assert.equal((await c.command('alice','room-settings',{muteUntil:until})).room.muted,true);
    const object=f.env.CHAT_ROOM.get(c.id);object.set('settings:alice',{muteUntil:Date.now()-1});assert.equal(object.summary('alice').muted,false);
    for(const body of [{muteUntil:-2},{muteUntil:'forever'},{pinOrder:1.5},{archived:'yes'},{sound:'not-a-real-sound'},{unknown:true}])await assert.rejects(c.command('alice','room-settings',body),e=>e.status===400);
    assert.equal(object.summary('bob').muted,false);
  }finally{await f.drain();f.close();}
});
test('folders are private, alphabetical and reference rooms without moving messages',async()=>{
  const f=fixture();try{const c=await managedChat(f);
    await c.command('alice','folders',{op:'save',id:'z',name:'Zoo',roomIds:[c.id]});
    await c.command('alice','folders',{op:'save',id:'a',name:'Animals',roomIds:[c.id]});
    assert.deepEqual((await c.command('alice','snapshot')).folders.map(r=>r.name),['Animals','Zoo']);assert.deepEqual((await c.command('bob','snapshot')).folders,[]);
    await assert.rejects(c.command('alice','folders',{op:'save',id:'x',name:'Private',roomIds:['direct:teacher:stranger']}),e=>e.status===403);
    await c.command('alice','folders',{op:'delete',id:'a'});assert.equal((await c.command('alice','snapshot')).folders.length,1);
    assert.equal((await c.command('alice','history')).messages.length,0);
  }finally{await f.drain();f.close();}
});
for(const everyone of [false,true])test('clear personal history '+(everyone?'for both':'for self')+' preserves learning and persists visibility boundaries',async()=>{
  const f=fixture();try{const c=await managedChat(f);
    const sent=await c.command('alice','send',{text:'private history',clientKey:'managed-clear'});await f.drain();
    await chatCall(f.env,'CHAT_ROOM',c.id,'/import',{messages:[{sender_id:'teacher',sender_name:'Teacher',category:'learning',body:'Exam notification',client_key:'managed-alert',created_ms:Date.now()}]});await f.drain();
    await c.command('alice','clear-history',{everyone});await f.drain();
    assert.equal((await c.command('alice','history')).messages.length,0);assert.equal((await c.command('bob','history')).messages.length,everyone?0:1);
    assert.equal((await c.command('alice','history',{category:'learning'})).messages.length,1);
    await assert.rejects(c.command('alice','original',{id:sent.message.id}),e=>e.status===404);
    await assert.rejects(c.command('alice','send',{text:'hidden quote',replyTo:sent.message.id,clientKey:'hidden-reply'}),e=>e.status===404);
    await c.command('bob','send',{text:'new visible',clientKey:'managed-after-clear'});await f.drain();
    assert.deepEqual((await c.command('alice','history')).messages.map(m=>m.text),['new visible']);
    assert.equal((await c.command('alice','snapshot')).rooms.find(r=>r.id===c.id).hadPersonal,true);
  }finally{await f.drain();f.close();}
});
test('ordinary group member cannot clear everyone, teacher can, neither changes peer preferences',async()=>{
  const f=fixture();try{const c=await managedChat(f,'group');await c.command('bob','send',{text:'group text',clientKey:'group-clear'});await f.drain();
    await assert.rejects(c.command('alice','clear-history',{everyone:true}),e=>e.status===403);
    await c.command('alice','room-settings',{archived:true});await f.drain();assert.ok(!(await c.command('bob','snapshot')).rooms.find(r=>r.id===c.id).archived);
    await c.command('teacher','clear-history',{everyone:true});await f.drain();assert.equal((await c.command('bob','history')).messages.length,0);
  }finally{await f.drain();f.close();}
});
test('delete chat does not bypass protected-contact rules or clear on a rejected delete',async()=>{
  const f=fixture();try{const c=await managedChat(f);await c.command('alice','send',{text:'keep protected',clientKey:'protected-clear'});await f.drain();
    await assert.rejects(c.command('alice','clear-history',{everyone:true,deleteChat:true}),e=>e.status===403);
    assert.equal((await c.command('alice','history')).messages.length,1);
  }finally{await f.drain();f.close();}
});
test('cleared messages cannot reappear from idempotent retries, attachment access or inbox replay',async()=>{
  const f=fixture();try{const c=await managedChat(f),file={id:'cleared-file',name:'private.txt',mime:'application/octet-stream',size:3,storageKey:'fixture/private'};
    await chatCall(f.env,'CHAT_ROOM',c.id,'/file/register',{actor:f.alice,file});
    await c.command('alice','send',{text:'erase this secret',clientKey:'clear-retry',files:[file.id]});await f.drain();
    await c.command('alice','clear-history',{everyone:false});await f.drain();
    await assert.rejects(c.command('alice','send',{text:'erase this secret',clientKey:'clear-retry',files:[file.id]}),e=>e.status===404);
    await assert.rejects(chatCall(f.env,'CHAT_ROOM',c.id,'/file',{actor:f.alice,id:file.id}),e=>e.status===404);
    const inbox=f.env.CHAT_INBOX.get('alice');assert.ok(!inbox.rows('SELECT data FROM events').some(r=>r.data.includes('erase this secret')));
    assert.equal((await c.command('bob','history')).messages[0].text,'erase this secret');
  }finally{await f.drain();f.close();}
});
test('delete chat blocks an unprotected peer, can clear for both, and unblock does not resurrect history',async()=>{
  const f=fixture();try{f.bob.groupId=2;const c=await managedChat(f);await c.command('alice','send',{text:'old request',clientKey:'delete-request'});await f.drain();
    await c.command('bob','relation',{action:'accept'});await f.drain();await c.command('alice','clear-history',{everyone:true,deleteChat:true});await f.drain();
    assert.equal((await c.command('alice','blocked')).users.length,1);await assert.rejects(c.command('bob','send',{text:'blocked',clientKey:'blocked-new'}),e=>e.status===403);
    await c.command('alice','relation',{action:'unblock'});await f.drain();assert.equal((await c.command('alice','history')).messages.length,0);
  }finally{await f.drain();f.close();}
});
test('chat commands enforce account availability, membership and the write switch',async()=>{
  const f=fixture();try{const c=await managedChat(f);
    await assert.rejects(c.command('teacher','room-settings',{archived:true}),e=>e.status===403);
    await assert.rejects(c.command('teacher','clear-history',{everyone:true}),e=>e.status===403);
    const inbox=f.env.CHAT_INBOX.get('alice');inbox.baseEnv.CONTENT_WRITES='false';
    await assert.rejects(c.command('alice','room-settings',{archived:true}),e=>e.status===403);await assert.rejects(c.command('alice','folders',{op:'save',id:'off',name:'Off',roomIds:[]}),e=>e.status===403);
    assert.equal((await c.command('alice','history')).messages.length,0);
  }finally{await f.drain();f.close();}
});
test('encrypted chat storage keeps bodies, quotes, formats, inbox summaries and outbox ciphertext while preserving search',async()=>{
  const f=fixture();try{f.env.CHAT_ENCRYPTION_KEY=btoa('x'.repeat(32));const c=await managedChat(f);
    const first=await c.command('alice','send',{text:'A private needle',clientKey:'encrypted-one'});await f.drain();
    await c.command('bob','send',{text:'A second secret',quote:'private needle',replyTo:first.message.id,clientKey:'encrypted-two'});await f.drain();
    const object=f.env.CHAT_ROOM.get(c.id),raw=object.sql.exec('SELECT body FROM messages').toArray();assert.ok(raw.every(row=>row.body.startsWith('chatenc:')));
    assert.ok(!JSON.stringify(object.sql.exec('SELECT value FROM meta').toArray()).includes('private needle'));
    assert.ok(!JSON.stringify(f.env.CHAT_INBOX.get('alice').sql.exec('SELECT data FROM rooms').toArray()).includes('second secret'));
    assert.deepEqual((await c.command('alice','history',{q:'need'})).messages.map(m=>m.text),['A private needle']);
    assert.equal((await c.command('alice','history')).messages[1].replyText,'private needle');
    await c.command('alice','edit',{id:first.message.id,text:'An edited needle'});await f.drain();assert.equal((await c.command('bob','history',{q:'edited'})).messages[0].text,'An edited needle');
    assert.equal(object.one("SELECT COUNT(*) n FROM sqlite_master WHERE name='message_search'").n,0);
  }finally{await f.drain();f.close();}
});
test('group deletion blocks only that group chat for the actor without changing membership or peers',async()=>{
  const f=fixture();try{const c=await managedChat(f,'group');await c.command('bob','send',{text:'group copy',clientKey:'delete-group'});await f.drain();
    await c.command('alice','clear-history',{everyone:false,deleteChat:true});await f.drain();
    assert.equal((await c.command('alice','snapshot')).rooms.find(r=>r.id===c.id).access.blockedByMe,true);
    assert.equal((await c.command('bob','history')).messages.length,1);assert.equal((await c.command('alice','members')).members.length,3);
    assert.equal((await c.command('alice','blocked')).users[0].roomId,c.id);
    await c.command('alice','relation',{action:'unblock'});await f.drain();assert.equal((await c.command('alice','history')).messages.length,0);
  }finally{await f.drain();f.close();}
});
test('cipher survives hibernated object reconstruction and migrates old rows without plaintext search copies',async()=>{
  const f=fixture();try{const c=await managedChat(f);await c.command('alice','send',{text:'legacy content',clientKey:'hibernated-legacy'});await f.drain();
    f.env.CHAT_ENCRYPTION_KEY=btoa('h'.repeat(32));const old=f.env.CHAT_ROOM.get(c.id),restarted=new ChatRoom(old.ctx,f.env);
    const result=await restarted.fetch(new Request('https://chat.internal/history',{method:'POST',headers:{'X-Chat-Internal':'fixture-secret'},body:JSON.stringify({actor:f.alice,category:'personal'})}));
    assert.equal(result.status,200);assert.equal((await result.json()).messages[0].text,'legacy content');assert.ok(restarted.sql.exec('SELECT body FROM messages').toArray()[0].body.startsWith('chatenc:'));
    const RenamedRoom=class extends ChatRoom{},again=new RenamedRoom(old.ctx,f.env);await again.alarm();assert.equal(again.history(f.alice,{q:'leg'}).messages[0].text,'legacy content');
  }finally{await f.drain();f.close();}
});
test('an unsealed row stays out of history and open still returns legacy text for import',async()=>{
  const f=fixture();f.env.CHAT_ENCRYPTION_KEY=btoa('u'.repeat(32));try{
    const c=await managedChat(f);
    await c.command('alice','send',{text:'sealed text',clientKey:'sealed-one'});await f.drain();
    const room=f.env.CHAT_ROOM.get(c.id),open=room.cipher.open.bind(room.cipher);let plain=0;
    room.cipher.open=(value,context)=>{if(typeof value==='string'&&!value.startsWith('chatenc:'))plain++;return open(value,context);};
    room.sql.exec("INSERT INTO messages(sender,name,category,body,format,client_key,created_ms) VALUES('alice','Alice','personal',?,?,?,?)",'visible secret','{"stolen":true}','plain-key',Date.now());
    const page=room.history(f.alice,{category:'personal'});
    assert.equal(page.messages.find(m=>m.clientKey==='sealed-one').text,'sealed text');
    assert.equal(page.messages.find(m=>m.clientKey==='plain-key').text,'');
    assert.equal(page.messages.find(m=>m.clientKey==='plain-key').format,null);
    assert.equal(room.history(f.alice,{category:'personal',q:'visible'}).messages.length,0);
    assert.equal(plain,0);
    assert.equal(open('visible secret','journal:'+c.id+':body'),'visible secret');
  }finally{await f.drain();f.close();}
});
test('legacy encryption batches continue by alarm until every stored message is sealed',async()=>{
  const f=fixture();try{const c=await managedChat(f),old=f.env.CHAT_ROOM.get(c.id);for(let i=0;i<205;i++)old.sql.exec("INSERT INTO messages(sender,name,category,body,client_key,created_ms) VALUES('alice','Alice','personal',?,?,?)",'legacy '+i,'legacy-batch-'+i,Date.now());
    f.env.CHAT_ENCRYPTION_KEY=btoa('m'.repeat(32));let alarm=null;old.ctx.storage.setAlarm=async at=>{alarm=at;};old.ctx.storage.deleteAlarm=async()=>{alarm=null;};const room=new ChatRoom(old.ctx,f.env);
    await room.alarm();assert.ok(alarm>Date.now());await room.alarm();assert.ok(alarm>Date.now());await room.alarm();
    assert.equal(room.sql.exec("SELECT COUNT(*) n FROM messages WHERE body NOT LIKE 'chatenc:%'").toArray()[0].n,0);assert.equal(alarm,null);
  }finally{await f.drain();f.close();}
});
test('ending one authenticated session closes only its sockets and blocks further delivery',async()=>{
  const f=fixture();try{
    const revoked=new Set();f.env.MEDIA={head:async key=>revoked.has(key)?{}:null};await f.boot();const inbox=f.env.CHAT_INBOX.get('alice');
    const socket=sid=>({messages:[],closes:[],deserializeAttachment:()=>({sessionId:sid,expires:Date.now()+60000}),send(value){this.messages.push(JSON.parse(value));},close(code){this.closes.push(code);}});
    const a=socket('a'.repeat(32)),b=socket('b'.repeat(32));inbox.ctx.getWebSockets().push(a,b);
    inbox.broadcast({seq:1});inbox.broadcast({seq:2});await f.drain();assert.deepEqual(a.messages.map(v=>v.seq),[1,2]);
    revoked.add('revoked-sid/'+'a'.repeat(32));await chatCall(f.env,'CHAT_INBOX','alice','/revoke-session',{sid:'a'.repeat(32)});
    inbox.broadcast({seq:3});await f.drain();assert.ok(a.closes.includes(4003));assert.equal(a.messages.length,2);assert.equal(b.messages.length,3);assert.equal(b.closes.length,0);
  }finally{f.close();}
});
test('a live inbox with the same role skips room migration',async()=>{
  const alice={id:'alice',role:'USER'},known={id:'alice',role:'USER',active:1};
  assert.equal(chatInboxLive(alice,known,{profile:{id:'alice',active:true}}),true);
  assert.equal(chatInboxLive({...alice,role:'ADMIN'},known,{profile:{id:'alice',active:true}}),false);
  assert.equal(chatInboxLive(alice,known,{profile:null}),false);
  assert.equal(chatInboxLive(alice,{...known,active:0},{profile:{id:'alice',active:true}}),false);
  let rooms=0;
  const journal={read:async sql=>{if(String(sql).includes('chat_rooms r'))rooms++;return [{id:'direct:alice:bob'}];}};
  const f=fixture(journal);
  try{
    await f.boot();
    const bridge=f.env.CHAT_BRIDGE.get('global');
    bridge.set('policy',{at:Date.now(),users:[f.alice,f.bob,f.teacher].map(u=>({...u,active:1})),groups:[],members:[],teachersByGroup:[]});
    let migrates=0,forced=0;
    bridge.migrate=async()=>{migrates++;};
    bridge.flush=async()=>({delivered:0});
    bridge.policy=async force=>{if(force)forced++;return bridge.get('policy');};
    const again=await bridge.bootstrap(f.alice);
    assert.equal(again.skipped,true);
    assert.equal(migrates,0);
    assert.equal(rooms,0);
    assert.equal(forced,0);
    const id='direct:alice:bob';
    await chatCall(f.env,'CHAT_ROOM',id,'/configure',{room:{id,kind:'direct',title:'Private conversation'},members:[f.alice,f.bob]});
    await chatCall(f.env,'CHAT_ROOM',id,'/import',{initial:true,messages:[],complete:true});
    await assert.rejects(bridge.bootstrap({id:'fresh',name:'Fresh',role:'USER'}),e=>e.status===403);
    assert.equal(forced,1);
    assert.equal(migrates,1);
    const changed=await bridge.bootstrap({...f.alice,role:'ADMIN'});
    assert.equal(changed.ready,true);
    assert.equal(changed.skipped,undefined);
    assert.equal(forced,2);
    assert.equal(migrates,2);
  }finally{await f.drain();f.close();}
});
test('an unacked retry with the same client key stores one message',async()=>{
  const f=fixture();try{const c=await managedChat(f),body={text:'once',clientKey:'retry-same'};
    const first=await c.command('alice','send',body),second=await c.command('alice','send',body);await f.drain();
    assert.equal(first.message.id,second.message.id);
    assert.equal((await c.command('alice','history')).messages.length,1);
  }finally{await f.drain();f.close();}
});
test('a revocation lookup error during handshake still opens the socket',async()=>{
  const f=fixture();const sid='d'.repeat(32);
  const previousPair=globalThis.WebSocketPair,previousResponse=globalThis.Response;
  globalThis.WebSocketPair=function WebSocketPair(){const socket={send(){},serializeAttachment(){}};return {0:socket,1:{...socket}};}
  function Response(body,init){if(init?.status===101)return {status:101,webSocket:init.webSocket};return new previousResponse(body,init);}
  Response.json=previousResponse.json.bind(previousResponse);
  globalThis.Response=Response;
  try{
    await f.boot();
    const inbox=f.env.CHAT_INBOX.get('alice');
    inbox.ctx.acceptWebSocket=()=>{};
    const headers={'X-Chat-Internal':f.env.CONTENT_SESSION_SECRET,'X-Chat-Session':sid,'X-Chat-Session-Expires':String(Date.now()+60000),...chatDatabaseHeaders(f.env)};
    f.env.MEDIA={head:async()=>{throw new Error('r2 down');}};
    assert.equal((await inbox.fetch(new Request('https://chat.internal/connect',{headers}))).status,101);
    f.env.MEDIA={head:async()=>({})};
    assert.equal((await inbox.fetch(new Request('https://chat.internal/connect',{headers}))).status,401);
    delete f.env.MEDIA;
    assert.equal((await inbox.fetch(new Request('https://chat.internal/connect',{headers}))).status,401);
  }finally{if(previousPair)globalThis.WebSocketPair=previousPair;else delete globalThis.WebSocketPair;globalThis.Response=previousResponse;f.close();}
});
test('an open read recounts unread and a cursor already at the end still clears a stale count',async()=>{
  const f=fixture();try{
    const c=await managedChat(f);
    const sent=await c.command('alice','send',{text:'one',clientKey:'unread-one'});await f.drain();
    const room=f.env.CHAT_ROOM.get(c.id);
    room.sql.exec('UPDATE members SET unread_personal=5,unread_learning=2 WHERE id=?',f.bob.id);
    const read=await c.command('bob','read',{category:'personal',through:sent.message.id});
    assert.equal(read.room.unread.personal,0);assert.equal(read.room.unread.learning,2);
    await f.drain();
    assert.equal((await c.command('bob','snapshot')).rooms.find(r=>r.id===c.id).unread.personal,0);
    room.sql.exec('UPDATE members SET unread_personal=4 WHERE id=?',f.bob.id);
    const again=await c.command('bob','read',{category:'personal',through:sent.message.id});
    assert.equal(again.unchanged,undefined);assert.equal(again.room.unread.personal,0);assert.equal(again.room.unread.learning,2);
    await f.drain();
    assert.equal((await c.command('bob','snapshot')).rooms.find(r=>r.id===c.id).unread.personal,0);
    const second=await c.command('alice','send',{text:'two',clientKey:'unread-two'});await f.drain();
    const delivered=await c.command('bob','delivered',{category:'personal',through:second.message.id});
    assert.equal(delivered.room.unread.personal,1);assert.equal(delivered.room.unread.learning,2);
    const staleCursor=await c.command('bob','read',{category:'personal',through:sent.message.id});
    assert.equal(staleCursor.unchanged,true);
    const cleared=await c.command('bob','read',{category:'personal',through:second.message.id});
    assert.equal(cleared.room.unread.personal,0);assert.equal(cleared.room.unread.learning,2);
  }finally{await f.drain();f.close();}
});
test('an imported room baselines stale historical unread counters once',async()=>{
  const f=fixture();try{
    await f.boot();const id=directRoomId('alice','bob');
    await chatCall(f.env,'CHAT_ROOM',id,'/configure',{room:{id,kind:'direct',title:'Private conversation'},members:[f.alice,f.bob]});
    await chatCall(f.env,'CHAT_ROOM',id,'/import',{initial:true,messages:[
      {id:1,sender_id:'alice',sender_name:'Alice',category:'personal',body:'Read before import',client_key:'legacy-read',created_ms:Date.now()},
      {id:2,sender_id:'alice',sender_name:'Alice',category:'learning',body:'Read alert before import',client_key:'legacy-alert',created_ms:Date.now()},
    ],members:[{account_id:'alice',read_personal:0,read_learning:0},{account_id:'bob',read_personal:0,read_learning:0}],complete:true});
    await f.drain();
    const summary=await chatCall(f.env,'CHAT_ROOM',id,'/summary',{actor:f.bob});
    assert.deepEqual(summary.room.unread,{personal:0,learning:0});
    const room=f.env.CHAT_ROOM.get(id);
    assert.equal(room.one('SELECT read_personal FROM members WHERE id=?','bob').read_personal,1);
    assert.equal(room.one('SELECT read_learning FROM members WHERE id=?','bob').read_learning,2);
    const bobInbox=await chatCall(f.env,'CHAT_INBOX','bob','/command',{action:'snapshot'});
    assert.deepEqual(bobInbox.unread,{personal:0,learning:0});
    assert.equal(bobInbox.total,0);
    const inboxRoom=bobInbox.rooms.find(r=>r.id===id);
    assert.deepEqual(inboxRoom.unread,{personal:0,learning:0});
    await chatCall(f.env,'CHAT_ROOM',id,'/send',{actor:f.alice,category:'personal',text:'New message',clientKey:'new-after-baseline'});
    await f.drain();
    assert.equal((await chatCall(f.env,'CHAT_ROOM',id,'/summary',{actor:f.bob})).room.unread.personal,1);
    const bobInboxAfter=await chatCall(f.env,'CHAT_INBOX','bob','/command',{action:'snapshot'});
    assert.equal(bobInboxAfter.unread.personal,1);
    assert.equal(bobInboxAfter.total,1);
  }finally{await f.drain();f.close();}
});
test('an existing imported room with stale unread count in CHAT_INBOX is normalized to 0 on snapshot and subsequent messages increment unread',async()=>{
  const f=fixture();try{
    await f.boot();const id=directRoomId('alice','bob');
    await chatCall(f.env,'CHAT_ROOM',id,'/configure',{room:{id,kind:'direct',title:'Private conversation'},members:[f.alice,f.bob]});
    await chatCall(f.env,'CHAT_ROOM',id,'/import',{initial:true,messages:[{id:10,sender_id:'alice',sender_name:'Alice',category:'personal',body:'Old message',client_key:'old-10',created_ms:Date.now()-10000}],members:[{account_id:'alice',read_personal:10,read_learning:0},{account_id:'bob',read_personal:10,read_learning:0}],complete:true});
    await f.drain();

    const inbox=f.env.CHAT_INBOX.get('bob');
    inbox.sql.exec("DELETE FROM meta WHERE key='inbox-imported-read-baseline-v1'");
    const currentRoom=JSON.parse(inbox.one('SELECT data FROM rooms WHERE id=?',id).data);
    inbox.sql.exec('UPDATE rooms SET data=? WHERE id=?',JSON.stringify({...currentRoom,unread:{personal:44,learning:0}}),id);
    assert.equal(inbox.get('inbox-imported-read-baseline-v1'),null);

    const snapshot=await chatCall(f.env,'CHAT_INBOX','bob','/command',{action:'snapshot'});
    assert.equal(inbox.get('inbox-imported-read-baseline-v1'),true);
    assert.deepEqual(snapshot.unread,{personal:0,learning:0});
    assert.equal(snapshot.total,0);
    const roomInSnapshot=snapshot.rooms.find(r=>r.id===id);
    assert.deepEqual(roomInSnapshot.unread,{personal:0,learning:0});
    assert.equal(roomInSnapshot.revision,currentRoom.revision+1);

    await chatCall(f.env,'CHAT_ROOM',id,'/send',{actor:f.alice,category:'personal',text:'Hello after baseline',clientKey:'msg-after-baseline'});
    await f.drain();

    const updatedSnapshot=await chatCall(f.env,'CHAT_INBOX','bob','/command',{action:'snapshot'});
    assert.deepEqual(updatedSnapshot.unread,{personal:1,learning:0});
    assert.equal(updatedSnapshot.total,1);
    const updatedRoom=updatedSnapshot.rooms.find(r=>r.id===id);
    assert.deepEqual(updatedRoom.unread,{personal:1,learning:0});
    assert.equal(updatedRoom.lastMessage.text,'Hello after baseline');
  }finally{await f.drain();f.close();}
});
test('ChatRoom baseline v3 runs on legacy migrated room, increments revision and delivers zero unread to CHAT_INBOX',async()=>{
  const f=fixture();try{
    await f.boot();const id=directRoomId('alice','bob');
    await chatCall(f.env,'CHAT_ROOM',id,'/configure',{room:{id,kind:'direct',title:'Private conversation'},members:[f.alice,f.bob]});
    const room=f.env.CHAT_ROOM.get(id);
    room.sql.exec("INSERT INTO messages(id,sender,name,category,body,client_key,created_ms) VALUES(1,'alice','Alice','personal','Legacy text','legacy-1',1000)");
    room.sql.exec("UPDATE members SET read_personal=0,unread_personal=1 WHERE id='bob'");
    room.set('migrated',true);
    room.set('imported-read-baseline-v2',true);
    room.sql.exec("DELETE FROM meta WHERE key='imported-read-baseline-v3'");
    assert.equal(room.get('imported-read-baseline-v3'),null);

    const summary=await chatCall(f.env,'CHAT_ROOM',id,'/summary',{actor:f.bob});
    await f.drain();
    assert.equal(room.get('imported-read-baseline-v3'),true);
    assert.deepEqual(summary.room.unread,{personal:0,learning:0});
    assert.equal(room.one('SELECT read_personal FROM members WHERE id=?','bob').read_personal,1);
    assert.equal(room.one('SELECT unread_personal FROM members WHERE id=?','bob').unread_personal,0);

    const bobInbox=await chatCall(f.env,'CHAT_INBOX','bob','/command',{action:'snapshot'});
    const inboxRoom=bobInbox.rooms.find(r=>r.id===id);
    assert.ok(inboxRoom);
    assert.deepEqual(inboxRoom.unread,{personal:0,learning:0});
  }finally{await f.drain();f.close();}
});
test('ChatInbox baseline broadcasts snapshot to active WebSockets and normalizes multi-room 44 unread badge',async()=>{
  const f=fixture();try{
    await f.boot();const id1=directRoomId('alice','bob'),id2='group:1';
    await chatCall(f.env,'CHAT_ROOM',id1,'/configure',{room:{id:id1,kind:'direct',title:'Jane Doe'},members:[f.alice,f.bob]});
    await chatCall(f.env,'CHAT_ROOM',id1,'/import',{initial:true,messages:[{id:5,sender_id:'alice',sender_name:'Jane',category:'personal',body:'Prior direct',client_key:'pk-5',created_ms:Date.now()-5000}],members:[{account_id:'alice',read_personal:5,read_learning:0},{account_id:'bob',read_personal:5,read_learning:0}],complete:true});
    await chatCall(f.env,'CHAT_ROOM',id2,'/configure',{room:{id:id2,kind:'group',groupId:1,title:'A1'},members:[f.alice,f.bob,f.teacher]});
    await chatCall(f.env,'CHAT_ROOM',id2,'/import',{initial:true,messages:[{id:6,sender_id:'teacher',sender_name:'Teacher',category:'learning',body:'Prior group',client_key:'pk-6',created_ms:Date.now()-4000}],members:[{account_id:'alice',read_personal:0,read_learning:6},{account_id:'bob',read_personal:0,read_learning:6}],complete:true});
    await f.drain();

    const inbox=f.env.CHAT_INBOX.get('bob');
    inbox.sql.exec("DELETE FROM meta WHERE key='inbox-imported-read-baseline-v1'");
    const room1=JSON.parse(inbox.one('SELECT data FROM rooms WHERE id=?',id1).data);
    const room2=JSON.parse(inbox.one('SELECT data FROM rooms WHERE id=?',id2).data);
    inbox.sql.exec('UPDATE rooms SET data=? WHERE id=?',JSON.stringify({...room1,unread:{personal:23,learning:0}}),id1);
    inbox.sql.exec('UPDATE rooms SET data=? WHERE id=?',JSON.stringify({...room2,unread:{personal:11,learning:10}}),id2);

    f.env.MEDIA={head:async()=>null};
    const liveSocket={messages:[],closes:[],deserializeAttachment:()=>({sessionId:'s'.repeat(32),expires:Date.now()+60000}),send(value){this.messages.push(JSON.parse(value));},close(code){this.closes.push(code);}};
    inbox.ctx.getWebSockets().push(liveSocket);

    const snapshot=await chatCall(f.env,'CHAT_INBOX','bob','/command',{action:'snapshot'});
    await f.drain();

    assert.equal(inbox.get('inbox-imported-read-baseline-v1'),true);
    assert.deepEqual(snapshot.unread,{personal:0,learning:0});
    assert.equal(snapshot.total,0);

    const snap1=snapshot.rooms.find(r=>r.id===id1);
    const snap2=snapshot.rooms.find(r=>r.id===id2);
    assert.deepEqual(snap1.unread,{personal:0,learning:0});
    assert.equal(snap1.revision,room1.revision+1);
    assert.deepEqual(snap2.unread,{personal:0,learning:0});
    assert.equal(snap2.revision,room2.revision+1);

    const broadcast=liveSocket.messages.find(m=>m.type==='snapshot');
    assert.ok(broadcast,'Live connected WebSocket must receive snapshot broadcast');
    assert.deepEqual(broadcast.data.unread,{personal:0,learning:0});
    assert.equal(broadcast.data.total,0);
  }finally{await f.drain();f.close();}
});
test('ChatInbox baseline normalizes unread counters when encryption key is enabled',async()=>{
  const f=fixture();f.env.CHAT_ENCRYPTION_KEY=btoa('e'.repeat(32));try{
    await f.boot();const id=directRoomId('alice','bob');
    await chatCall(f.env,'CHAT_ROOM',id,'/configure',{room:{id,kind:'direct',title:'Encrypted conversation'},members:[f.alice,f.bob]});
    await chatCall(f.env,'CHAT_ROOM',id,'/import',{initial:true,messages:[{id:1,sender_id:'alice',sender_name:'Alice',category:'personal',body:'Secret msg',client_key:'sec-1',created_ms:Date.now()-1000}],members:[{account_id:'alice',read_personal:1,read_learning:0},{account_id:'bob',read_personal:1,read_learning:0}],complete:true});
    await f.drain();

    const inbox=f.env.CHAT_INBOX.get('bob');
    inbox.sql.exec("DELETE FROM meta WHERE key='inbox-imported-read-baseline-v1'");
    const currentRoom=JSON.parse(inbox.rows('SELECT data FROM rooms WHERE id=?',id)[0].data);
    inbox.sql.exec('UPDATE rooms SET data=? WHERE id=?',inbox.seal(JSON.stringify({...currentRoom,unread:{personal:15,learning:5}}),'data'),id);

    const snapshot=await chatCall(f.env,'CHAT_INBOX','bob','/command',{action:'snapshot'});
    assert.equal(inbox.get('inbox-imported-read-baseline-v1'),true);
    assert.deepEqual(snapshot.unread,{personal:0,learning:0});
    assert.equal(snapshot.total,0);
    const roomInSnapshot=snapshot.rooms.find(r=>r.id===id);
    assert.deepEqual(roomInSnapshot.unread,{personal:0,learning:0});
    assert.ok(inbox.sql.exec('SELECT data FROM rooms WHERE id=?',id).toArray()[0].data.startsWith('chatenc:'),'Rooms table must remain encrypted');
  }finally{await f.drain();f.close();}
});
test('the latest history page marks that category read and search or older pages do not',async()=>{
  const f=fixture();try{
    const c=await managedChat(f);
    const first=await c.command('alice','send',{text:'one',clientKey:'hist-read-1'});await f.drain();
    const searched=await c.command('bob','history',{category:'personal',q:'one'});
    assert.equal(searched.messages.length,1);
    assert.equal((await c.command('bob','snapshot')).rooms.find(r=>r.id===c.id).unread.personal,1);
    await c.command('bob','history',{category:'personal',before:first.message.id+1});
    assert.equal((await c.command('bob','snapshot')).rooms.find(r=>r.id===c.id).unread.personal,1);
    const opened=await c.command('bob','history',{category:'personal'});
    assert.equal(opened.room.unread.personal,0);
    assert.equal(opened.readThrough>=first.message.id,true);
    assert.equal((await c.command('bob','snapshot')).rooms.find(r=>r.id===c.id).unread.personal,0);
    const second=await c.command('alice','send',{text:'two',clientKey:'hist-read-2'});await f.drain();
    assert.equal((await c.command('bob','snapshot')).rooms.find(r=>r.id===c.id).unread.personal,1);
    await c.command('bob','history',{category:'personal',before:second.message.id});
    assert.equal((await c.command('bob','snapshot')).rooms.find(r=>r.id===c.id).unread.personal,1);
    await chatCall(f.env,'CHAT_ROOM',c.id,'/import',{messages:[{sender_id:'alice',sender_name:'Alice',category:'learning',body:'Lesson',client_key:'hist-learn',created_ms:Date.now()}]});await f.drain();
    const personal=await c.command('bob','history',{category:'personal'});
    assert.equal(personal.room.unread.personal,0);
    assert.equal(personal.room.unread.learning,1);
    const learning=await c.command('bob','history',{category:'learning'});
    assert.equal(learning.room.unread.learning,0);
    assert.equal(learning.room.unread.personal,0);
    const stored=(await c.command('bob','snapshot')).rooms.find(r=>r.id===c.id);
    assert.equal(stored.unread.personal,0);assert.equal(stored.unread.learning,0);
  }finally{await f.drain();f.close();}
});
test('a stale history summary does not restore unread after a read',async()=>{
  const f=fixture();try{
    const c=await managedChat(f);
    const sent=await c.command('alice','send',{text:'one',clientKey:'stale-unread'});await f.drain();
    const read=await c.command('bob','read',{category:'personal',through:sent.message.id});
    assert.equal(read.room.unread.personal,0);
    const room=f.env.CHAT_ROOM.get(c.id),current=room.summary(f.bob.id);
    room.summary=()=>({...current,revision:current.revision-1,unread:{personal:139,learning:4}});
    const history=await c.command('bob','history',{category:'personal'});
    assert.equal(history.room.unread.personal,139);
    const stored=(await c.command('bob','snapshot')).rooms.find(r=>r.id===c.id);
    assert.equal(stored.unread.personal,0);
    assert.equal(stored.revision,current.revision);
    room.summary=()=>({...current,revision:current.revision+1,unread:{personal:2,learning:0}});
    await c.command('bob','history',{category:'personal'});
    const newer=(await c.command('bob','snapshot')).rooms.find(r=>r.id===c.id);
    assert.equal(newer.unread.personal,2);
    assert.equal(newer.revision,current.revision+1);
  }finally{await f.drain();f.close();}
});
test('socket lifetime follows the account session and a revocation lookup error does not close it',async()=>{
  const now=1_700_000_000_000;
  assert.equal(chatSocketExpires(now+3*3600*1000,now),now+3*3600*1000);
  assert.equal(chatSocketExpires(0,now),now+20*60*1000);
  assert.equal(chatSocketExpires(Number.NaN,now),now+20*60*1000);
  const f=fixture();try{
    f.env.MEDIA={head:async()=>{throw new Error('r2 down');}};await f.boot();const inbox=f.env.CHAT_INBOX.get('alice');
    const socket={messages:[],closes:[],deserializeAttachment:()=>({sessionId:'c'.repeat(32),expires:now+60000}),send(value){this.messages.push(JSON.parse(value));},close(code){this.closes.push(code);}};
    inbox.ctx.getWebSockets().push(socket);
    inbox.broadcast({seq:1});await f.drain();
    assert.equal(socket.closes.length,0);assert.equal(socket.messages.length,0);
    const c=await managedChat(f);assert.deepEqual(await c.command('alice','ping'),{ok:true});
    f.env.CHAT_INBOX.get('alice').baseEnv.CONTENT_WRITES='false';
    assert.deepEqual(await c.command('alice','ping'),{ok:true});
  }finally{f.close();}
});
test('Avatars are private, group photos require staff and presence updates subscribers',async()=>{
  const f=fixture({});try{
    await f.boot();const {env,alice,teacher}=f;
    await chatCall(env,'CHAT_BRIDGE','global','/presence',{id:alice.id,online:true});
    const subscribed=await chatCall(env,'CHAT_INBOX',alice.id,'/command',{action:'profiles',body:{ids:['alice','bob','group:1','outsider','group:9']}});
    assert.deepEqual(subscribed.profiles.map(p=>p.id),['alice','bob','group:1']);
    await chatCall(env,'CHAT_BRIDGE','global','/presence',{id:'bob',online:true});await f.drain();
    assert.equal((await chatCall(env,'CHAT_INBOX',alice.id,'/snapshot',{})).profiles.bob.online,true);
    await chatCall(env,'CHAT_BRIDGE','global','/presence',{id:'bob',online:false});await f.drain();
    const offline=(await chatCall(env,'CHAT_INBOX',alice.id,'/snapshot',{})).profiles.bob;assert.equal(offline.online,false);assert.ok(offline.lastSeen);
    const body={groupId:1,storageKey:'chat/avatars/test',mime:'image/jpeg',size:20};
    await assert.rejects(chatCall(env,'CHAT_BRIDGE','global','/avatar',{...body,actor:alice}),e=>e.status===403);
    await chatCall(env,'CHAT_BRIDGE','global','/avatar',{...body,actor:teacher});await f.drain();
    const group=(await chatCall(env,'CHAT_INBOX',alice.id,'/snapshot',{})).profiles['group:1'];assert.ok(group.avatarUrl.startsWith('/api/messages/avatar?'));assert.equal(group.storageKey,undefined);
    const inbox=env.CHAT_INBOX.get('bob'),socket=()=>({readyState:1,deserializeAttachment:()=>({expires:Date.now()+10000})}),a=socket(),b=socket();inbox.ctx.getWebSockets().push(a,b);
    await inbox.presence(a);assert.equal((await chatCall(env,'CHAT_BRIDGE','global','/profiles',{actor:alice,ids:['bob']})).profiles[0].online,true);
    b.readyState=3;await inbox.presence(a);assert.equal((await chatCall(env,'CHAT_BRIDGE','global','/profiles',{actor:alice,ids:['bob']})).profiles[0].online,false);
    inbox.ctx.getWebSockets().length=0;
    env.CHAT_V2_ENABLED='true';env.CONTENT_ALLOWED_HOST='example.test';env.STORAGE_MODE='production';env.CONTENT_WRITES='true';
    const blobs=new Map();env.CONTENT_MEDIA={put:async(k,v)=>blobs.set(k,v)};
    const app=durableChatWorker({fetch:()=>new Response('unused')},{authenticate:async()=>alice});
    const post=(subject,bytes,type='image/png')=>app.fetch(new Request('https://example.test/api/messages/avatar?subject='+encodeURIComponent(subject),{method:'POST',headers:{Origin:'https://example.test','Content-Type':type},body:bytes}),env,{waitUntil:()=>{}});
    assert.equal((await post('bob',new Uint8Array(10))).status,403);
    assert.equal((await post('group:1',new Uint8Array(10))).status,403);
    assert.equal((await post('alice',new Uint8Array(2*1024*1024+1))).status,413);
    const jpeg=new Uint8Array([255,216,255,224,0,16,74,70,73,70]);const saved=await post('alice',jpeg,'image/jpeg');assert.equal(saved.status,200);assert.ok((await saved.json()).profile.avatarUrl);assert.equal(blobs.size,1);
    const usernameRequest=(body,origin='https://example.test')=>app.fetch(new Request('https://example.test/api/messages/username',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),env,{});
    assert.equal((await usernameRequest({username:'@alice',actor:{id:'bob'}})).status,200);assert.equal((await chatCall(env,'CHAT_BRIDGE','global','/profiles',{actor:alice,ids:['alice','bob']})).profiles[0].username,'@alice');
    assert.equal((await usernameRequest({username:'@other'},'https://evil.test')).status,403);assert.equal((await usernameRequest(null)).status,400);
  }finally{await f.drain();f.close();}
});
test('Usernames are case-insensitively unique, independent of login and searchable without bypassing privacy',async()=>{
  const f=fixture({});try{
    await f.boot();const {env,alice,bob}=f,bridge=env.CHAT_BRIDGE.get('global');
    bridge.set('policy',{at:Date.now(),users:[alice,bob,{id:'hidden',role:'USER',hidden:true},{id:'inactive',role:'USER',active:0}],groups:[{id:1,title:'A1'}],members:[{account_id:alice.id,group_id:1},{account_id:bob.id,group_id:1},{account_id:'hidden',group_id:1},{account_id:'inactive',group_id:1}]});
    const claim=(actor,username,extra={})=>chatCall(env,'CHAT_BRIDGE','global','/username',{actor,username,...extra});
    assert.equal((await claim(bob,'@BoB_123')).profile.username,'@bob_123');
    await assert.rejects(claim(alice,'@BOB_123'),e=>e.status===409);
    for(const invalid of ['missing_at','@ab','@has space','@hello-world'])await assert.rejects(claim(alice,invalid),e=>e.status===400);
    assert.equal((await chatCall(env,'CHAT_INBOX',alice.id,'/command',{action:'lookup',body:{query:'@BOB_123'}})).person.id,bob.id);
    await assert.rejects(claim(bob,'@new_bob',{expectedUsername:'@wrong'}),e=>e.status===409);
    await claim(bob,'@new_bob',{expectedUsername:'@bob_123'});assert.equal((await bridge.discover(alice,'@bob_123')).person,null);
    await claim(alice,'@bob_123');assert.equal((await bridge.discover(alice,'@bob_123')).person,null,'Cannot discover self');
    await claim({id:'hidden',role:'USER'},'@hidden');await claim({id:'inactive',role:'USER'},'@inactive');assert.equal((await bridge.discover(alice,'@hidden')).person,null);assert.equal((await bridge.discover(alice,'@inactive')).person,null);
    const concurrent=await Promise.allSettled([claim(alice,'@shared'),claim(bob,'@shared')]);assert.equal(concurrent.filter(r=>r.status==='fulfilled').length,1);assert.equal(concurrent.filter(r=>r.status==='rejected')[0].reason.status,409);
  }finally{await f.drain();f.close();}
});
test('Signup reserves the exact @login until approval, preserves uniqueness and releases rejected registrations',async()=>{
  const f=fixture({});try{
    await f.boot();const {env,alice}=f;
    const signup=body=>chatCall(env,'CHAT_BRIDGE','global','/signup-username',body);
    const reservation={login:'123_Student',reservationId:'registration1'};
    assert.equal((await signup({...reservation,action:'reserve'})).username,'@123_student');
    await assert.rejects(chatCall(env,'CHAT_BRIDGE','global','/username',{actor:alice,username:'@123_student'}),e=>e.status===409);
    await assert.rejects(signup({...reservation,reservationId:'registration2',action:'reserve'}),e=>e.status===409);
    await signup({...reservation,action:'activate',userId:'new_student'});
    assert.equal((await chatCall(env,'CHAT_BRIDGE','global','/profiles',{actor:alice,ids:['new_student']})).profiles[0].username,'@123_student');
    await signup({...reservation,action:'rollback',userId:'new_student'});
    await signup({...reservation,action:'activate',userId:'approved_student'});
    await signup({...reservation,action:'release'});
    await assert.rejects(signup({...reservation,reservationId:'different',action:'reserve'}),e=>e.status===409,'A stale release cannot remove an approved username');
    await signup({login:'_new_student',reservationId:'rejected',action:'reserve'});
    await signup({login:'_new_student',reservationId:'rejected',action:'release'});
    await signup({login:'_new_student',reservationId:'retry',action:'reserve'});
  }finally{await f.drain();f.close();}
});
test('Phone and birthday are stored in separate columns and visibility toggles filter public profiles',async()=>{
  const f=fixture({});try{
    await f.boot();const {env,alice}=f;await chatCall(env,'CHAT_INBOX','bob','/command',{action:'profiles',body:{ids:['alice']}});
    const fields={phone:'+374 99123456',phoneVisible:false,birthday:'1990-04-25',birthdayVisible:false};
    const update=body=>chatCall(env,'CHAT_BRIDGE','global','/profile',{actor:alice,...body});await update(fields);await f.drain();
    assert.deepEqual((await chatCall(env,'CHAT_BRIDGE','global','/profile',{actor:alice,read:true})).details,fields);
    let peer=(await chatCall(env,'CHAT_INBOX','bob','/snapshot',{})).profiles.alice;assert.equal(peer.phone,undefined);assert.equal(peer.birthday,undefined);
    await update({...fields,phoneVisible:true});await f.drain();peer=(await chatCall(env,'CHAT_INBOX','bob','/snapshot',{})).profiles.alice;assert.equal(peer.phone,fields.phone);assert.equal(peer.birthday,undefined);
    await update({...fields,birthdayVisible:true});await f.drain();peer=(await chatCall(env,'CHAT_INBOX','bob','/snapshot',{})).profiles.alice;assert.equal(peer.phone,undefined);assert.equal(peer.birthday,fields.birthday);
    await assert.rejects(update({...fields,birthday:'2024-02-30'}),e=>e.status===400);await assert.rejects(update({...fields,phone:'not a phone'}),e=>e.status===400);
  }finally{await f.drain();f.close();}
});
test('Selected quotes persist, reject forged text, retain retry safety and follow study author restrictions',async()=>{
  const f=fixture();try{await f.boot();const {env,alice,bob,teacher}=f,id=directRoomId(alice.id,bob.id);
    await chatCall(env,'CHAT_INBOX',alice.id,'/command',{action:'open',body:{kind:'direct',accountId:bob.id}});const original=await chatCall(env,'CHAT_ROOM',id,'/send',{actor:bob,text:'Hello Alice, how are you?',clientKey:'quote-source'});
    const body={actor:alice,text:'Fine',replyTo:original.message.id,quote:'how are you?',clientKey:'quote-answer'};const quoted=await chatCall(env,'CHAT_ROOM',id,'/send',body);assert.equal(quoted.message.replyText,body.quote);assert.equal((await chatCall(env,'CHAT_ROOM',id,'/send',body)).message.id,quoted.message.id);
    assert.equal((await chatCall(env,'CHAT_ROOM',id,'/history',{actor:bob})).messages.at(-1).replyText,body.quote);
    await assert.rejects(chatCall(env,'CHAT_ROOM',id,'/send',{...body,quote:'Hello Alice'}),e=>e.status===409);await assert.rejects(chatCall(env,'CHAT_ROOM',id,'/send',{...body,clientKey:'forged',quote:'Invented words'}),e=>e.status===400);
    await chatCall(env,'CHAT_INBOX',alice.id,'/command',{action:'open',body:{kind:'direct',accountId:teacher.id}});const alertRoom=directRoomId(alice.id,teacher.id),alert=await chatCall(env,'CHAT_ROOM',alertRoom,'/send',{actor:teacher,category:'learning',text:'Important study announcement',clientKey:'quote-alert'});
    const result=await chatCall(env,'CHAT_INBOX',alice.id,'/command',{action:'study-reply',body:{sourceRoomId:alertRoom,messageId:alert.message.id,quote:'study announcement',text:'My question',clientKey:'quoted-alert-reply'}});assert.equal(result.roomId,alertRoom);assert.equal(result.message.forwarded.text,'study announcement');
  }finally{await f.drain();f.close();}
});
test('regex chat search is rejected while prefix and exact still match',async()=>{
  const f=fixture();try{
    const c=await managedChat(f);
    await c.command('alice','send',{text:'Hello durable',clientKey:'search-mode'});await f.drain();
    assert.equal((await c.command('alice','history',{q:'Hello',searchMode:'prefix'})).messages.length,1);
    assert.equal((await c.command('alice','history',{q:'Hello durable',searchMode:'exact'})).messages.length,1);
    assert.equal((await c.command('alice','history',{q:'missing',searchMode:'exact'})).messages.length,0);
    await assert.rejects(c.command('alice','history',{q:'(a+)+$',searchMode:'regex'}),e=>e.status===400);
    await assert.rejects(c.command('alice','history',{searchMode:'regex'}),e=>e.status===400);
  }finally{await f.drain();f.close();}
});
test('Durable chat persists, deduplicates, searches, publishes counters and read receipts',async()=>{
  const f=fixture();try{
    await f.boot();const {env,alice,bob}=f,id=directRoomId(alice.id,bob.id);
    await chatCall(env,'CHAT_INBOX','alice','/command',{action:'open',body:{kind:'direct',accountId:'bob'}});await f.drain();
    const body={actor:alice,text:'Hello durable chat',clientKey:'message-one',category:'personal'};
    const result=await chatCall(env,'CHAT_ROOM',id,'/send',body);await f.drain();
    assert.equal(result.message.id,1);assert.equal((await chatCall(env,'CHAT_ROOM',id,'/send',body)).message.id,1);
    assert.equal((await chatCall(env,'CHAT_INBOX','bob','/snapshot',{})).total,1);
    assert.equal((await chatCall(env,'CHAT_ROOM',id,'/history',{actor:bob,category:'personal',q:'durable'})).messages.length,1);
    await assert.rejects(chatCall(env,'CHAT_ROOM',id,'/history',{actor:{id:'stranger',role:'USER'},category:'personal'}),e=>e.status===403);
    await chatCall(env,'CHAT_ROOM',id,'/read',{actor:bob,category:'personal',through:1});await f.drain();
    assert.equal((await chatCall(env,'CHAT_INBOX','bob','/snapshot',{})).total,0);
    assert.equal((await chatCall(env,'CHAT_ROOM',id,'/history',{actor:alice,category:'personal'})).messages[0].read,true);
    assert.equal((await chatCall(env,'CHAT_ROOM',id,'/read',{actor:bob,category:'personal',through:1})).unchanged,true);
    await assert.rejects(chatCall(env,'CHAT_ROOM',id,'/send',{...body,text:'Changed payload'}),e=>e.status===409);
    await assert.rejects(chatCall(env,'CHAT_ROOM',id,'/send',{...body,clientKey:'learning',category:'learning'}),e=>e.status===403);
  }finally{f.close();}
});
test('a group delivery check does not wait for the third member',async()=>{
  const f=fixture();try{
    await f.boot();const id='group:1';
    await chatCall(f.env,'CHAT_ROOM',id,'/configure',{room:{id,kind:'group',groupId:1,title:'A1'},members:[f.alice,f.bob,f.teacher]});
    await chatCall(f.env,'CHAT_ROOM',id,'/import',{initial:true,messages:[],complete:true});await f.drain();
    const sent=await chatCall(f.env,'CHAT_ROOM',id,'/send',{actor:f.alice,text:'group receipt',category:'personal',clientKey:'group-receipt'});await f.drain();
    const teacherUnread=(await chatCall(f.env,'CHAT_INBOX','teacher','/snapshot',{})).rooms.find(r=>r.id===id).unread.personal;
    await chatCall(f.env,'CHAT_ROOM',id,'/delivered',{actor:f.bob,category:'personal',through:sent.message.id});await f.drain();
    const partial=(await chatCall(f.env,'CHAT_ROOM',id,'/history',{actor:f.alice,category:'personal'})).messages[0];
    assert.equal(partial.delivered,true);
    assert.equal(partial.read,false);
    assert.equal(partial.readSome,false);
    assert.equal(partial.memberCount,2);
    assert.equal((await chatCall(f.env,'CHAT_INBOX','teacher','/snapshot',{})).rooms.find(r=>r.id===id).unread.personal,teacherUnread);
    await chatCall(f.env,'CHAT_ROOM',id,'/read',{actor:f.bob,category:'personal',through:sent.message.id});await f.drain();
    const one=(await chatCall(f.env,'CHAT_ROOM',id,'/history',{actor:f.alice,category:'personal'})).messages[0];
    assert.equal(one.read,false);
    assert.equal(one.readSome,true);
    assert.equal(one.readCount,1);
    assert.equal(one.delivered,true);
    assert.equal((await chatCall(f.env,'CHAT_INBOX','bob','/snapshot',{})).rooms.find(r=>r.id===id).unread.personal,0);
    assert.equal((await chatCall(f.env,'CHAT_INBOX','teacher','/snapshot',{})).rooms.find(r=>r.id===id).unread.personal,teacherUnread);
    await chatCall(f.env,'CHAT_ROOM',id,'/read',{actor:f.teacher,category:'personal',through:sent.message.id});await f.drain();
    const all=(await chatCall(f.env,'CHAT_ROOM',id,'/history',{actor:f.alice,category:'personal'})).messages[0];
    assert.equal(all.read,true);
    assert.equal(all.readCount,2);
    const direct=directRoomId(f.alice.id,f.bob.id);
    await chatCall(f.env,'CHAT_ROOM',direct,'/configure',{room:{id:direct,kind:'direct',title:'Private'},members:[f.alice,f.bob]});
    await chatCall(f.env,'CHAT_ROOM',direct,'/import',{initial:true,messages:[],complete:true});await f.drain();
    const note=await chatCall(f.env,'CHAT_ROOM',direct,'/send',{actor:f.alice,text:'direct receipt',category:'personal',clientKey:'direct-receipt'});await f.drain();
    const waiting=(await chatCall(f.env,'CHAT_ROOM',direct,'/history',{actor:f.alice,category:'personal'})).messages[0];
    assert.equal(waiting.read,false);
    assert.equal(waiting.delivered,false);
    await chatCall(f.env,'CHAT_ROOM',direct,'/read',{actor:f.bob,category:'personal',through:note.message.id});await f.drain();
    const seen=(await chatCall(f.env,'CHAT_ROOM',direct,'/history',{actor:f.alice,category:'personal'})).messages[0];
    assert.equal(seen.read,true);
    assert.equal(seen.delivered,true);
    assert.equal(seen.readSome,true);
  }finally{await f.drain();f.close();}
});
for(const encrypted of [false,true])test('Academic bridge imports once, retains colored replies and dispatches assignment/review/publication notices'+(encrypted?' with encryption':''),async()=>{
  const sqlite=new DatabaseSync(':memory:');applyLearningSchema(sqlite);let reads=0;
  const values=cmd=>cmd.args.map(v=>v.type==='null'?null:v.type==='integer'?Number(v.value):v.value);
  const journal={read:async(sql,args=[])=>{reads++;return sqlite.prepare(sql).all(...args);},readMany:async cmds=>cmds.map(c=>sqlite.prepare(c.sql).all(...values(c))),atomic:async cmds=>{sqlite.exec('BEGIN');try{const result=cmds.map(c=>{const stmt=sqlite.prepare(c.sql);if(stmt.columns().length)return {rows:stmt.all(...values(c)).map(r=>Object.values(r).map(value=>({value:String(value)})))};stmt.run(...values(c));return {rows:[]};});sqlite.exec('COMMIT');return result;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
  const f=fixture(journal);try{
    if(encrypted){f.env.CHAT_ENCRYPTION_KEY=btoa('k'.repeat(32));bindChatEncryption(journal,f.env);}
    const {env,alice,bob,teacher}=f,legacy=new MessageService(journal,async()=>[alice,bob,teacher]);await legacy.ensure();
    sqlite.exec("INSERT INTO class_groups(id,title) VALUES(1,'A1');INSERT INTO class_group_students(account_id,group_id,assigned_by) VALUES('alice',1,'teacher'),('bob',1,'teacher');INSERT INTO catalog_documents(namespace,key,value_json) VALUES('accounts-group-teachers','1','{\"revision\":1,\"teacherIds\":[\"teacher\"]}');INSERT INTO exams(id,title,published) VALUES(1,'Bridge exam',1);INSERT INTO exam_blocks(id,exam_id,position,title,published) VALUES(1,1,0,'Block',1)");
    sqlite.prepare("INSERT INTO exam_materials(id,exam_id,block_id,position,type,content_json) VALUES(1,1,1,0,'task',?)").run(JSON.stringify({type:'task',title:'Answer',text:'Explain',maxPoints:2,scoringVersion:2}));
    const {roomId}=await legacy.open(alice,{kind:'direct',accountId:'bob'}),sent=await legacy.send(alice,{roomId,category:'personal',text:'Colored legacy',format:{runs:[{text:'Colored legacy',marks:{color:'#ff0000'}}]},clientKey:'legacy-color'});
    await legacy.send(bob,{roomId,category:'personal',text:'Reply',replyTo:sent.id,clientKey:'legacy-reply'});await legacy.read(bob,{roomId,category:'personal',through:sent.id});
    if(encrypted)assert.ok(sqlite.prepare('SELECT body FROM chat_messages').all().every(row=>row.body.startsWith('chatenc:')),'SQL writes must be encrypted before delivery/import');
    if(encrypted){assert.equal((await legacy.history(alice,roomId,{query:'Colored'})).messages[0].text,'Colored legacy');assert.equal((await legacy.summary(alice)).rooms.find(r=>r.id===roomId).lastMessage.text,'Reply');}
    await env.CHAT_BRIDGE.get('global').bootstrap(alice);await f.drain();
    if(encrypted)assert.ok(sqlite.prepare('SELECT body FROM chat_messages').all().every(row=>row.body.startsWith('chatenc:')));
    const history=await chatCall(env,'CHAT_ROOM',roomId,'/history',{actor:alice,category:'personal'});assert.equal(history.messages.length,2);assert.equal(history.messages[0].id,sent.id);assert.equal(history.messages[0].format.runs[0].marks.color,'#ff0000');assert.equal(history.messages[1].replyText,'Colored legacy');
    const before=reads;await chatCall(env,'CHAT_ROOM',roomId,'/send',{actor:alice,category:'personal',text:'No Learning read',clientKey:'new-chat'});await f.drain();assert.equal(reads,before,'Normal chat does not query Learning');
    await legacy.assign(teacher,{targetKind:'student',targetId:'alice',examId:1,action:'assign',clientKey:'bridge-assignment'});await chatCall(env,'CHAT_BRIDGE','global','/flush',{});await f.drain();
    if(encrypted)assert.ok(sqlite.prepare('SELECT body FROM chat_messages').all().every(row=>row.body.startsWith('chatenc:')));
    const id='direct:alice:teacher',notices=await chatCall(env,'CHAT_ROOM',id,'/history',{actor:alice,category:'learning'});assert.equal(notices.messages.length,1);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM chat_delivery_outbox').get().n,0);
    await chatCall(env,'CHAT_BRIDGE','global','/flush',{});assert.equal((await chatCall(env,'CHAT_ROOM',id,'/history',{actor:alice,category:'learning'})).messages.length,1);
    const exams=new ExamService(journal),instance=(await exams.list(alice)).find(e=>e.instanceStatus),block=instance.blocks[0],assessment=new AssessmentService(journal),part=block.materials[0];
    await new ExamWorkflowService(journal).write(alice,{examId:instance.id,action:'started'});
    await assessment.write(alice,{kind:'exam-block',id:block.id,action:'submit',answers:{[part.id]:{0:'Answer'}}});await chatCall(env,'CHAT_BRIDGE','global','/flush',{});await f.drain();
    const review=await chatCall(env,'CHAT_ROOM',id,'/history',{actor:teacher,category:'learning'});assert.ok(review.messages.some(m=>m.text.startsWith('Ready for review')&&m.examId===instance.id));
    const work=await assessment.get(teacher,{studentId:'alice',kind:'exam-block',id:block.id});
    await assessment.write(teacher,{studentId:'alice',kind:'exam-block',id:block.id,action:'publish',expectedRevision:work.revision,points:{[part.id]:{0:1}},feedback:'Reviewed'});await chatCall(env,'CHAT_BRIDGE','global','/flush',{});await f.drain();
    assert.ok((await chatCall(env,'CHAT_ROOM',id,'/history',{actor:alice,category:'learning'})).messages.some(m=>m.text.includes('Results published')&&m.examId===instance.id));
    await chatCall(env,'CHAT_BRIDGE','global','/invalidate',{});await assert.rejects(chatCall(env,'CHAT_INBOX','alice','/command',{action:'history',body:{roomId,category:'personal'}}),e=>e.status===403);await chatCall(env,'CHAT_BRIDGE','global','/policy',{});assert.equal((await chatCall(env,'CHAT_INBOX','alice','/command',{action:'history',body:{roomId,category:'personal'}})).messages.length,3);
    await chatCall(env,'CHAT_BRIDGE','global','/catalog',{});assert.equal((await chatCall(env,'CHAT_INBOX','teacher','/snapshot',{})).catalogVersion,1);assert.equal((await chatCall(env,'CHAT_INBOX','alice','/snapshot',{})).catalogVersion,0);
  }finally{f.close();sqlite.close();}
});
test('an ignored group event stays queued and a failed row does not stop the batch',async()=>{
  const f=fixture();try{
    await f.boot();const id='group:1';
    await chatCall(f.env,'CHAT_ROOM',id,'/configure',{room:{id,kind:'group',groupId:1,title:'A1'},members:[f.alice,f.bob,f.teacher]});
    await chatCall(f.env,'CHAT_ROOM',id,'/import',{initial:true,messages:[],complete:true});await f.drain();
    await chatCall(f.env,'CHAT_INBOX','bob','/configure',{profile:f.bob,contacts:[f.alice,f.teacher],groups:[]});
    const room=f.env.CHAT_ROOM.get(id);
    room.sql.exec('DELETE FROM outbox');
    const namespace=f.env.CHAT_INBOX,original=namespace.get;
    namespace.get=function(name){if(name==='bob')return {fetch:async()=>Response.json({error:'Temporary failure'},{status:503})};return original.call(namespace,name);};
    await chatCall(f.env,'CHAT_ROOM',id,'/send',{actor:f.alice,text:'group note',category:'personal',clientKey:'group-queue'});await f.drain();
    const queued=room.sql.exec('SELECT recipient FROM outbox').toArray().map(row=>row.recipient);
    assert.deepEqual(queued,['bob']);
    assert.equal((await chatCall(f.env,'CHAT_INBOX','alice','/snapshot',{})).rooms.find(r=>r.id===id).lastMessage.text,'group note');
    namespace.get=original;
    await room.flush();await f.drain();
    assert.deepEqual(room.sql.exec('SELECT recipient FROM outbox').toArray().map(row=>row.recipient),['bob']);
    assert.equal((await chatCall(f.env,'CHAT_INBOX','bob','/snapshot',{})).rooms.some(r=>r.id===id),false);
  }finally{await f.drain();f.close();}
});
test('Room outbox retries safely, stale room updates do not erase counters, and attachments remain private',async()=>{
  const f=fixture();try{
    await f.boot();const {env,alice,bob}=f,id=directRoomId(alice.id,bob.id);await chatCall(env,'CHAT_INBOX',alice.id,'/command',{action:'open',body:{kind:'direct',accountId:bob.id}});await f.drain();
    const namespace=env.CHAT_INBOX,original=namespace.get;namespace.get=function(name){if(name==='bob')return {fetch:async()=>Response.json({error:'Temporary failure'},{status:503})};return original.call(namespace,name);};
    await chatCall(env,'CHAT_ROOM',id,'/send',{actor:alice,text:'Retry outbox',category:'personal',clientKey:'outbox-one'});await f.drain();namespace.get=original;
    await env.CHAT_ROOM.get(id).alarm();assert.equal((await chatCall(env,'CHAT_INBOX','bob','/snapshot',{})).total,1);await env.CHAT_ROOM.get(id).alarm();assert.equal((await chatCall(env,'CHAT_INBOX','bob','/snapshot',{})).total,1);
    const snapshot=await chatCall(env,'CHAT_INBOX','bob','/snapshot',{});await chatCall(env,'CHAT_INBOX','bob','/event',{key:'stale',type:'room',room:{...snapshot.rooms[0],revision:0,unread:{personal:0,learning:0}}});assert.equal((await chatCall(env,'CHAT_INBOX','bob','/snapshot',{})).total,1);
    await chatCall(env,'CHAT_ROOM',id,'/file/register',{actor:alice,file:{id:'file-one',name:'test.pdf',mime:'application/pdf',size:100,storageKey:'chat/files/test'}});
    await assert.rejects(chatCall(env,'CHAT_ROOM',id,'/file',{actor:bob,id:'file-one'}),e=>e.status===404);
    await chatCall(env,'CHAT_ROOM',id,'/send',{actor:alice,text:'',files:['file-one'],category:'personal',clientKey:'attachment'});await f.drain();assert.equal((await chatCall(env,'CHAT_ROOM',id,'/file',{actor:bob,id:'file-one'})).name,'test.pdf');
    await assert.rejects(chatCall(env,'CHAT_ROOM',id,'/send',{actor:bob,text:'stolen',files:['file-one'],category:'personal',clientKey:'stolen-file'}),e=>e.status===403);
  }finally{f.close();}
});
test('Room migration preserves history and group changes revoke access without exposing old personal messages',async()=>{
  const f=fixture();try{
    await f.boot();const {env,alice,bob,teacher}=f,id='group:1',room={id,kind:'group',title:'A1',groupId:1};
    await chatCall(env,'CHAT_ROOM',id,'/configure',{room,members:[alice,teacher]});
    await chatCall(env,'CHAT_ROOM',id,'/import',{initial:true,complete:true,messages:[{id:20,sender_id:'teacher',sender_name:'Teacher',category:'personal',body:'Old message',client_key:'legacy-one',created_at:100}]});await f.drain();
    assert.equal((await chatCall(env,'CHAT_ROOM',id,'/history',{actor:alice,category:'personal'})).messages[0].id,20);
    await chatCall(env,'CHAT_ROOM',id,'/configure',{room,members:[alice,bob,teacher]});
    assert.equal((await chatCall(env,'CHAT_ROOM',id,'/history',{actor:bob,category:'personal'})).messages.length,0);
    await chatCall(env,'CHAT_ROOM',id,'/send',{actor:teacher,category:'personal',text:'New message',clientKey:'new-message'});await f.drain();
    await chatCall(env,'CHAT_ROOM',id,'/configure',{room,members:[bob,teacher]});
    await assert.rejects(chatCall(env,'CHAT_ROOM',id,'/history',{actor:alice,category:'personal'}),e=>e.status===403);
    assert.equal((await chatCall(env,'CHAT_ROOM',id,'/history',{actor:bob,category:'personal'})).messages.length,1);
  }finally{f.close();}
});
test('Forwarding preserves content and files, deduplicates retries and rejects study alerts and spoofed origins',async()=>{
  const f=fixture();try{
    await f.boot();const {env,alice,bob,teacher}=f,source=directRoomId(alice.id,bob.id),target=directRoomId(alice.id,teacher.id);
    for(const accountId of ['bob','teacher'])await chatCall(env,'CHAT_INBOX','alice','/command',{action:'open',body:{kind:'direct',accountId}});await f.drain();
    await chatCall(env,'CHAT_ROOM',source,'/file/register',{actor:alice,file:{id:'zip-file',name:'Archive.zip',mime:'application/octet-stream',size:4,storageKey:'chat/files/source-zip'}});
    const original=await chatCall(env,'CHAT_ROOM',source,'/send',{actor:alice,text:'Forward this',format:{runs:[{text:'Forward this',marks:{color:'#ff0000'}}]},files:['zip-file'],category:'personal',clientKey:'source-forward'});await f.drain();
    const body={sourceRoomId:source,messageId:original.message.id,targetRoomId:target,clientKey:'forward-retry'};
    const result=await chatCall(env,'CHAT_INBOX','alice','/command',{action:'forward',body});await f.drain();assert.equal(result.message.forwarded.sender,'Alice');assert.equal(result.message.format.runs[0].marks.color,'#ff0000');assert.notEqual(result.message.files[0].id,'zip-file');
    assert.equal((await chatCall(env,'CHAT_INBOX','alice','/command',{action:'forward',body})).message.id,result.message.id);
    const origin=await chatCall(env,'CHAT_INBOX','alice','/command',{action:'original',body:{roomId:target,id:result.message.id}});
    assert.deepEqual(origin,{roomId:source,messageId:original.message.id,category:'personal'});
    await assert.rejects(chatCall(env,'CHAT_INBOX',teacher.id,'/command',{action:'original',body:{roomId:target,id:result.message.id}}),e=>[403,404].includes(e.status));
    const back=await chatCall(env,'CHAT_INBOX','alice','/command',{action:'forward',body:{sourceRoomId:target,messageId:result.message.id,targetRoomId:source,clientKey:'forward-chain'}});
    assert.equal(back.message.forwarded.sender,'Alice');
    assert.deepEqual(await chatCall(env,'CHAT_INBOX','alice','/command',{action:'original',body:{roomId:source,id:back.message.id}}),origin);
    assert.equal((await chatCall(env,'CHAT_ROOM',target,'/history',{actor:teacher,category:'personal'})).messages.length,1);
    assert.equal((await chatCall(env,'CHAT_ROOM',target,'/file',{actor:teacher,id:result.message.files[0].id})).storage_key,'chat/files/source-zip');
    const foreign=await chatCall(env,'CHAT_ROOM',source,'/send',{actor:bob,text:'Written by Bob',category:'personal',clientKey:'foreign-original'});await f.drain();
    const foreignCopy=await chatCall(env,'CHAT_INBOX','alice','/command',{action:'forward',body:{sourceRoomId:source,messageId:foreign.message.id,targetRoomId:target,clientKey:'foreign-forward'}});
    assert.equal(foreignCopy.message.senderId,alice.id,'The forwarding account remains the actual sender');
    assert.equal(foreignCopy.message.forwarded.sender,'Bob');assert.equal(foreignCopy.message.forwarded.senderId,bob.id);
    await assert.rejects(chatCall(env,'CHAT_ROOM',source,'/file',{actor:teacher,id:'zip-file'}),e=>e.status===403);
    const alert=await chatCall(env,'CHAT_ROOM',target,'/send',{actor:teacher,text:'Study alert',category:'learning',clientKey:'alert-forward'});await f.drain();
    await assert.rejects(chatCall(env,'CHAT_INBOX','alice','/command',{action:'forward',body:{...body,sourceRoomId:target,targetRoomId:source,messageId:alert.message.id,clientKey:'blocked-forward'}}),e=>e.status===403);
    const spoof=await chatCall(env,'CHAT_ROOM',source,'/send',{actor:alice,text:'Normal',category:'personal',clientKey:'spoof',forwarded:{sender:'Teacher'},payload:{source:'fake'}});assert.equal(spoof.message.forwarded,null);await f.drain();
  }finally{f.close();}
});
test('Chat accepts arbitrary file formats to 25 MB without weakening media rules elsewhere',async()=>{
  const f=fixture();try{
    await f.boot();const {env,alice}=f,roomId=directRoomId('alice','bob');await chatCall(env,'CHAT_INBOX','alice','/command',{action:'open',body:{kind:'direct',accountId:'bob'}});await f.drain();
    const stored=new Map();Object.assign(env,{CHAT_V2_ENABLED:'true',CONTENT_ALLOWED_HOST:'fixture.example',STORAGE_MODE:'production',CONTENT_WRITES:'true',CONTENT_MEDIA:{put:async(key,bytes,meta)=>stored.set(key,{bytes,meta}),get:async key=>{const file=stored.get(key);return file?{size:file.bytes.length,body:file.bytes}:null;}}});
    const worker=durableChatWorker({fetch:()=>{throw new Error('Unexpected unrelated route.');}},{authenticate:async()=>alice});
    const origin='https://fixture.example',path='/api/messages/upload?'+new URLSearchParams({roomId,name:'Archive.zip'});
    const upload=bytes=>worker.fetch(new Request(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/zip'},body:bytes}),env,{});
    const small=await upload(new Uint8Array([80,75,3,4]));assert.equal(small.status,200);const {file}=await small.json();assert.equal(file.mime,'application/octet-stream');
    const exact=await upload(new Uint8Array(CHAT_FILE_LIMIT));assert.equal(exact.status,200);
    const large=await upload(new Uint8Array(CHAT_FILE_LIMIT+1));assert.equal(large.status,413);assert.match((await large.json()).error,/25 MB/);assert.equal(stored.size,2);
    await assert.rejects(chatFileMetadata(new Uint8Array(CHAT_FILE_LIMIT+1),'text/plain'),e=>e.status===413);
    const html=await chatFileMetadata(new TextEncoder().encode('<script>alert(1)</script>'),'text/html');assert.equal(html.mime,'application/octet-stream');
    const box=brand=>{const bytes=new Uint8Array(24);new DataView(bytes.buffer).setUint32(0,24);bytes.set(new TextEncoder().encode('ftyp'+brand),4);bytes.set(new TextEncoder().encode(brand),16);return bytes;};
    assert.equal((await chatFileMetadata(box('heic'),'image/heic')).mime,'image/heic');assert.equal((await chatFileMetadata(box('avif'),'image/avif')).mime,'image/avif');assert.equal((await chatFileMetadata(box('qt  '),'video/quicktime')).mime,'video/quicktime');
    const response=await worker.fetch(new Request(origin+'/api/messages/file?'+new URLSearchParams({roomId,id:file.id})),env,{});assert.equal(response.status,200);assert.match(response.headers.get('Content-Disposition'),/^attachment/);assert.equal(response.headers.get('X-Content-Type-Options'),'nosniff');assert.deepEqual([...new Uint8Array(await response.arrayBuffer())],[80,75,3,4]);
    const range=await chatFileResponse({get:async()=>({size:10,range:{offset:2,length:3},body:new Uint8Array([1,2,3])})},{storage_key:'key',mime:'application/octet-stream',name:'file.bin'},new Request(origin,{headers:{Range:'bytes=2-4'}}));assert.equal(range.status,206);assert.equal(range.headers.get('Content-Range'),'bytes 2-4/10');
  }finally{f.close();}
});
test('Link previews reject unsafe targets, use cached URL cards and never fetch arbitrary private hosts',async()=>{
  for(const url of ['javascript:alert(1)','file:///etc/passwd','https://localhost','https://127.0.0.1','https://2130706433','https://[::1]','https://example.com:8443','https://user:password@example.com','https://server.internal'])assert.equal(chatPreviewUrl(url),null);
  assert.equal(chatPreviewUrl('https://example.com/path')?.hostname,'example.com');
  const map=new Map(),cache={match:async key=>map.get(key)?.clone(),put:async(key,value)=>map.set(key,value.clone())};let calls=0;
  const result=await chatLinkPreview('https://example.com/path','https://fixture.example',()=>{calls++;},cache);assert.equal(result.title,'example.com');assert.equal(result.description,'/path');assert.equal(calls,0);assert.deepEqual(await chatLinkPreview(result.url,'https://fixture.example',()=>{throw new Error('Unexpected network request.');},cache),result);
});
test('Discovery excludes outside-group users and is rate limited; legacy outside-group rooms require consent',async()=>{
  const journal={readMany:async()=>[[{id:1,title:'A1'},{id:2,title:'B1'}],[{account_id:'alice',group_id:1},{account_id:'bob',group_id:2}],[{key:'1',value_json:JSON.stringify({revision:1,teacherIds:['teacher']})}]]},f=fixture(journal);
  try{
    const {env,alice,bob,teacher}=f;env.DB={prepare:()=>({all:async()=>({results:[{...alice,login:'alice',email:'alice@example.com',active:1},{...bob,login:'bob',email:'bob@example.com',active:1},{...teacher,active:1}]})})};
    const bridge=env.CHAT_BRIDGE.get('global');bridge.set('journalVersion',1);await bridge.policy();await f.drain();
    await assert.rejects(chatCall(env,'CHAT_INBOX','alice','/command',{action:'open',body:{kind:'direct',accountId:'bob'}}),e=>e.status===403);
    assert.equal((await chatCall(env,'CHAT_INBOX','alice','/command',{action:'lookup',body:{query:'bob@exam'}})).person,null);
    assert.equal((await chatCall(env,'CHAT_INBOX','alice','/command',{action:'lookup',body:{query:'BOB@example.com'}})).person,null);
    await assert.rejects(chatCall(env,'CHAT_INBOX','alice','/command',{action:'open',body:{kind:'direct',accountId:'bob'}}),e=>e.status===403);
    // Existing rooms retain consent/block behavior, without enabling outside-group discovery.
    const roomId=directRoomId('alice','bob');
    await chatCall(env,'CHAT_ROOM',roomId,'/configure',{room:{id:roomId,kind:'direct'},members:[alice,{...bob,groupId:2}]});
    await chatCall(env,'CHAT_ROOM',roomId,'/import',{initial:true,complete:true,messages:[]});await f.drain();
    const send=()=>chatCall(env,'CHAT_INBOX','alice','/command',{action:'send',body:{roomId,category:'personal',text:'May we chat?',clientKey:'request-one'}});
    await send();await f.drain();assert.equal((await send()).sent,true,'Request retries are idempotent');
    await assert.rejects(chatCall(env,'CHAT_INBOX','alice','/command',{action:'send',body:{roomId,text:'Another',clientKey:'request-two'}}),e=>e.status===403);
    assert.equal((await chatCall(env,'CHAT_INBOX','bob','/snapshot',{})).rooms.find(r=>r.id===roomId).access.canAccept,true);
    await chatCall(env,'CHAT_INBOX','bob','/command',{action:'send',body:{roomId,text:'Accepted by replying',clientKey:'accept-reply'}});await f.drain();
    assert.equal((await chatCall(env,'CHAT_ROOM',roomId,'/summary',{actor:alice})).room.access.state,'accepted');
    await chatCall(env,'CHAT_INBOX','bob','/command',{action:'relation',body:{roomId,action:'block'}});await f.drain();
    assert.equal((await chatCall(env,'CHAT_INBOX','bob','/command',{action:'blocked'})).users[0].id,'alice');
    await assert.rejects(chatCall(env,'CHAT_INBOX','alice','/command',{action:'send',body:{roomId,text:'Blocked',clientKey:'blocked'}}),e=>e.status===403);
    await chatCall(env,'CHAT_INBOX','bob','/command',{action:'relation',body:{roomId,action:'unblock'}});await f.drain();
    assert.equal((await chatCall(env,'CHAT_INBOX','bob','/command',{action:'blocked'})).users.length,0);
    const peer=await chatCall(env,'CHAT_INBOX','alice','/command',{action:'open',body:{kind:'direct',accountId:'teacher'}});
    await assert.rejects(chatCall(env,'CHAT_INBOX','alice','/command',{action:'relation',body:{roomId:peer.roomId,action:'block'}}),e=>e.status===403);
    env.CHAT_ROOM.get(roomId).configure({room:{id:roomId,kind:'direct'},members:[alice,{...bob,groupId:1}]});
    await assert.rejects(chatCall(env,'CHAT_ROOM',roomId,'/relation',{actor:alice,action:'block'}),e=>e.status===403);
    await f.drain();for(let i=0;i<8;i++)await chatCall(env,'CHAT_INBOX','alice','/command',{action:'lookup',body:{query:'nobody'}});
    await assert.rejects(chatCall(env,'CHAT_INBOX','alice','/command',{action:'lookup',body:{query:'bob'}}),e=>e.status===429);
  }finally{await f.drain();f.close();}
});
test('Declining stops further requests, and only the incoming recipient can accept',async()=>{
  const f=fixture();try{await f.boot();const {alice,bob,env}=f,id=directRoomId('alice','bob');await chatCall(env,'CHAT_ROOM',id,'/configure',{room:{id,kind:'direct'},members:[alice,{...bob,groupId:2}]});await chatCall(env,'CHAT_ROOM',id,'/import',{initial:true,complete:true,messages:[]});
    await chatCall(env,'CHAT_ROOM',id,'/send',{actor:alice,text:'Request',clientKey:'first'});
    await assert.rejects(chatCall(env,'CHAT_ROOM',id,'/relation',{actor:alice,action:'accept'}),e=>e.status===403);
    await chatCall(env,'CHAT_ROOM',id,'/relation',{actor:bob,action:'reject'});
    await assert.rejects(chatCall(env,'CHAT_ROOM',id,'/send',{actor:alice,text:'Retry after rejection',clientKey:'second'}),e=>e.status===403);
    await assert.rejects(chatCall(env,'CHAT_ROOM',id,'/send',{actor:bob,text:'No bypass either',clientKey:'third'}),e=>e.status===403);
  }finally{await f.drain();f.close();}
});
test('Edit, delete, pin and reactions persist with per-viewer permissions, search and unread counters',async()=>{
  const f=fixture();try{await f.boot();const {alice,bob,env}=f,{roomId}=await chatCall(env,'CHAT_INBOX','alice','/command',{action:'open',body:{kind:'direct',accountId:'bob'}});
    await chatCall(env,'CHAT_ROOM',roomId,'/file/register',{actor:alice,file:{id:'audio',name:'audio.wav',mime:'audio/wav',size:44,storageKey:'chat/files/audio'}});
    const {message}=await chatCall(env,'CHAT_ROOM',roomId,'/send',{actor:alice,text:'Original words',files:['audio'],clientKey:'editable'});await f.drain();
    assert.equal((await chatCall(env,'CHAT_INBOX','bob','/snapshot',{})).total,1);
    assert.equal((await chatCall(env,'CHAT_ROOM',roomId,'/history',{actor:bob})).messages[0].canEdit,false);
    await assert.rejects(chatCall(env,'CHAT_ROOM',roomId,'/edit',{actor:bob,id:message.id,text:'Stolen'}),e=>e.status===403);
    const edited=await chatCall(env,'CHAT_ROOM',roomId,'/edit',{actor:alice,id:message.id,text:'Improved words',expectedEditedMs:0});await f.drain();assert.ok(edited.message.editedMs);
    assert.equal((await chatCall(env,'CHAT_ROOM',roomId,'/history',{actor:bob,q:'Original'})).messages.length,0);assert.equal((await chatCall(env,'CHAT_ROOM',roomId,'/history',{actor:bob,q:'Improved'})).messages.length,1);
    await assert.rejects(chatCall(env,'CHAT_ROOM',roomId,'/edit',{actor:alice,id:message.id,text:'Stale',expectedEditedMs:0}),e=>e.status===409);
    await chatCall(env,'CHAT_ROOM',roomId,'/pin',{actor:bob,id:message.id});assert.equal((await chatCall(env,'CHAT_ROOM',roomId,'/summary',{actor:alice})).room.pinned.id,message.id);
    await chatCall(env,'CHAT_ROOM',roomId,'/react',{actor:bob,id:message.id,emoji:'\u{1f44d}'});await f.drain();const reactions=(await chatCall(env,'CHAT_ROOM',roomId,'/history',{actor:bob})).messages[0].reactions;assert.equal(reactions[0].mine,true);assert.equal((await chatCall(env,'CHAT_ROOM',roomId,'/history',{actor:alice})).messages[0].reactions[0].mine,false);
    assert.equal((await chatCall(env,'CHAT_INBOX','bob','/snapshot',{})).total,0,'Edits and reactions do not add unread messages');
    await chatCall(env,'CHAT_ROOM',roomId,'/delete',{actor:alice,id:message.id});await f.drain();const deleted=(await chatCall(env,'CHAT_ROOM',roomId,'/history',{actor:bob})).messages[0];assert.equal(deleted.deleted,true);assert.deepEqual(deleted.files,[]);assert.equal((await chatCall(env,'CHAT_INBOX','bob','/snapshot',{})).total,0);assert.equal((await chatCall(env,'CHAT_ROOM',roomId,'/summary',{actor:bob})).room.pinned,null);
    await assert.rejects(chatCall(env,'CHAT_ROOM',roomId,'/file',{actor:alice,id:'audio'}),e=>e.status===404);await assert.rejects(chatCall(env,'CHAT_ROOM',roomId,'/forward/source',{actor:bob,id:message.id}),e=>e.status===403);
  }finally{await f.drain();f.close();}
});
test('Study references from a group go strictly to the teacher, including media and a comment',async()=>{
  const f=fixture();try{await f.boot();const {env,alice,bob,teacher}=f,group='group:1';await chatCall(env,'CHAT_ROOM',group,'/configure',{room:{id:group,kind:'group',groupId:1,title:'A1'},members:[alice,bob,teacher]});await chatCall(env,'CHAT_ROOM',group,'/import',{initial:true,complete:true,messages:[]});await f.drain();
    await chatCall(env,'CHAT_ROOM',group,'/file/register',{actor:teacher,file:{id:'teacher-video',name:'lesson.mp4',mime:'video/mp4',size:100,storageKey:'chat/files/lesson-video'}});
    const {message}=await chatCall(env,'CHAT_ROOM',group,'/send',{actor:teacher,text:'Important homework',category:'learning',files:['teacher-video'],clientKey:'group-alert'});await f.drain();
    await assert.rejects(chatCall(env,'CHAT_ROOM',group,'/send',{actor:alice,text:'Do not quote to group',replyTo:message.id,clientKey:'wrong-group'}),e=>e.status===403);
    const result=await chatCall(env,'CHAT_INBOX','alice','/command',{action:'study-reply',body:{sourceRoomId:group,messageId:message.id,text:'My question',clientKey:'study-comment',targetRoomId:directRoomId('alice','bob')}});await f.drain();
    assert.equal(result.roomId,directRoomId('alice','teacher'));assert.equal(result.message.text,'My question');assert.equal(result.message.forwarded.text,'Important homework');assert.equal(result.message.files[0].mime,'video/mp4');assert.equal(result.message.forwardTo,'teacher');
    assert.equal((await chatCall(env,'CHAT_ROOM',result.roomId,'/file',{actor:teacher,id:result.message.files[0].id})).storage_key,'chat/files/lesson-video');
    assert.equal((await chatCall(env,'CHAT_INBOX','alice','/command',{action:'study-reply',body:{sourceRoomId:group,messageId:message.id,text:'My question',clientKey:'study-comment'}})).message.id,result.message.id);
    const other=await chatCall(env,'CHAT_INBOX','alice','/command',{action:'open',body:{kind:'direct',accountId:'bob'}});await f.drain();
    await assert.rejects(chatCall(env,'CHAT_INBOX','alice','/command',{action:'forward',body:{sourceRoomId:result.roomId,messageId:result.message.id,targetRoomId:other.roomId,clientKey:'leak-alert'}}),e=>e.status===403);
    assert.equal((await chatCall(env,'CHAT_ROOM',group,'/history',{actor:bob,category:'personal'})).messages.length,0);
  }finally{await f.drain();f.close();}
});
test('Download disposition preserves playable MIME and range responses for forwarded media',async()=>{
  const file={storage_key:'chat/files/audio',mime:'audio/wav',name:'voice.wav'},store={get:async()=>({size:44,body:new Uint8Array(44)}),head:async()=>({size:44})};
  const inline=await chatFileResponse(store,file,new Request('https://fixture.example/api/messages/file?id=one'));assert.equal(inline.headers.get('Content-Type'),'audio/wav');assert.match(inline.headers.get('Content-Disposition'),/^inline/);
  const download=await chatFileResponse(store,file,new Request('https://fixture.example/api/messages/file?id=one&download=1'));assert.match(download.headers.get('Content-Disposition'),/^attachment/);assert.equal(download.headers.get('Content-Type'),'audio/wav');
});
test('Logout keeps the cookie reset when chat socket revocation fails, and retries in the background',async()=>{
  let calls=0;const waits=[];
  const inbox={idFromName:name=>name,get:()=>({fetch:async()=>{calls++;return Response.json({error:'Unavailable.'},{status:503});}})};
  const env={CHAT_V2_ENABLED:'true',DB_PROVIDER:'d1',CHAT_INBOX:inbox,CONTENT_SESSION_SECRET:'fixture'};
  const worker=durableChatWorker({fetch:()=>Response.json({ok:true},{headers:{'Set-Cookie':'enquiz_sid=; Max-Age=0'}})},{authenticate:async()=>({id:'alice',role:'USER'})});
  const response=await worker.fetch(new Request('https://fixture.example/api/logout',{method:'POST'}),env,{waitUntil:promise=>waits.push(promise)});
  assert.equal(response.status,200);assert.match(response.headers.get('Set-Cookie'),/Max-Age=0/);
  await Promise.all(waits);assert.equal(calls,2);
});
test('Integer account identifiers work with chat inbox profiles and commands',async()=>{
  const f=fixture({});
  try{
    const env=f.env,user={id:1,login:'tsovak',role:'DEVELOPER',active:1};
    await chatCall(env,'CHAT_INBOX',1,'/configure',{profile:user,contacts:[],groups:[]});
    const result=await chatCall(env,'CHAT_INBOX',1,'/command',{action:'profiles',body:{ids:[1]}});
    assert.equal(result.profiles.length,1);
    assert.equal(String(result.profiles[0].id),'1');
  }finally{await f.drain();f.close();}
});
test('Direct room opens with string accountId matching numeric contact ID from D1',async()=>{
  const f=fixture();
  try{
    const alice={id:1,name:'Alice',role:'USER',groupId:1},bob={id:2,name:'Bob',role:'USER',groupId:1};
    await chatCall(f.env,'CHAT_INBOX',1,'/configure',{profile:alice,contacts:[bob],groups:[{id:1,title:'A1'}]});
    await chatCall(f.env,'CHAT_INBOX',2,'/configure',{profile:bob,contacts:[alice],groups:[{id:1,title:'A1'}]});
    await f.drain();
    const result=await chatCall(f.env,'CHAT_INBOX',1,'/command',{action:'open',body:{kind:'direct',accountId:'2'}});
    await f.drain();
    assert.equal(result.roomId,directRoomId(1,2));
    assert.ok(result.room);
  }finally{await f.drain();f.close();}
});
test('ChatRoom calculates read receipts accurately when member IDs are floating-point strings',async()=>{
  const f=fixture();
  try{
    await f.boot();
    const id=directRoomId('7','8');
    const student={id:'7.0',name:'Tsovak Palakian',role:'USER',groupId:1};
    const teacher={id:'8.0',name:'Tsovak Palakian',role:'ADMIN',groupId:1};
    await chatCall(f.env,'CHAT_ROOM',id,'/configure',{room:{id,kind:'direct'},members:[student,teacher]});
    await chatCall(f.env,'CHAT_ROOM',id,'/import',{initial:true,complete:true,messages:[]});
    await f.drain();

    const sendRes=await chatCall(f.env,'CHAT_ROOM',id,'/send',{actor:{id:'7',role:'USER',name:'Tsovak Palakian'},category:'personal',text:'Hello',clientKey:'test-msg-1'});
    await f.drain();

    const histBefore=await chatCall(f.env,'CHAT_ROOM',id,'/history',{actor:{id:'7',role:'USER'},category:'personal'});
    assert.equal(histBefore.messages[0].read,false);

    await chatCall(f.env,'CHAT_ROOM',id,'/delivered',{actor:{id:'8',role:'ADMIN'},category:'personal',through:sendRes.message.id});
    await chatCall(f.env,'CHAT_ROOM',id,'/read',{actor:{id:'8',role:'ADMIN'},category:'personal',through:sendRes.message.id});
    await f.drain();

    const histAfter=await chatCall(f.env,'CHAT_ROOM',id,'/history',{actor:{id:'7',role:'USER'},category:'personal'});
    assert.equal(histAfter.messages[0].read,true);
    assert.equal(histAfter.messages[0].delivered,true);
  }finally{await f.drain();f.close();}
});
test('ChatRoom clears unread badge and marks double checkmarks when teacher and student share identical display name',async()=>{
  const f=fixture();
  try{
    await f.boot();
    const student={id:'2',login:'Tsovak',name:'Tsovak Palakian',role:'USER'};
    const teacher={id:'1',login:'TsovakDev',name:'Tsovak Palakian',role:'DEVELOPER'};
    const id=directRoomId(student.id,teacher.id);

    await chatCall(f.env,'CHAT_ROOM',id,'/configure',{room:{id,kind:'direct'},members:[student,teacher]});
    await chatCall(f.env,'CHAT_ROOM',id,'/import',{initial:true,complete:true,messages:[]});
    await f.drain();

    // Student sends 3 messages
    const m1=await chatCall(f.env,'CHAT_ROOM',id,'/send',{actor:student,category:'personal',text:'msg 1',clientKey:'c1'});
    const m2=await chatCall(f.env,'CHAT_ROOM',id,'/send',{actor:student,category:'personal',text:'msg 2',clientKey:'c2'});
    const m3=await chatCall(f.env,'CHAT_ROOM',id,'/send',{actor:student,category:'personal',text:'msg 3',clientKey:'c3'});
    await f.drain();

    // Before reading: Teacher has 3 unread, Student history shows read: false
    const roomBefore=await chatCall(f.env,'CHAT_ROOM',id,'/summary',{actor:teacher});
    assert.equal(roomBefore.room.unread.personal,3);

    const histBefore=await chatCall(f.env,'CHAT_ROOM',id,'/history',{actor:student,category:'personal'});
    assert.equal(histBefore.messages.every(m=>m.read===false),true);

    // Teacher reads messages with full actor object (name: "Tsovak Palakian")
    const readRes=await chatCall(f.env,'CHAT_ROOM',id,'/read',{actor:teacher,category:'personal',through:m3.message.id});
    await f.drain();

    // Verify Teacher unread count is reset to 0
    assert.equal(readRes.room.unread.personal,0);

    const roomAfter=await chatCall(f.env,'CHAT_ROOM',id,'/summary',{actor:teacher});
    assert.equal(roomAfter.room.unread.personal,0);

    // Verify Student messages now have read: true (double checkmarks)
    const histAfter=await chatCall(f.env,'CHAT_ROOM',id,'/history',{actor:student,category:'personal'});
    assert.equal(histAfter.messages.length,3);
    assert.equal(histAfter.messages.every(m=>m.read===true&&m.delivered===true),true);
  }finally{await f.drain();f.close();}
});
test('ChatInbox baseline v2 normalizes stale unread count 72 to 0 when v1 baseline was already executed',async()=>{
  const f=fixture();
  try{
    await f.boot();
    const id=directRoomId('alice','bob');
    await chatCall(f.env,'CHAT_ROOM',id,'/configure',{room:{id,kind:'direct',title:'Conversation'},members:[f.alice,f.bob]});
    await chatCall(f.env,'CHAT_ROOM',id,'/import',{initial:true,messages:[],complete:true});
    await f.drain();

    const inbox=f.env.CHAT_INBOX.get('bob');
    inbox.set('inbox-imported-read-baseline-v1',true);
    inbox.sql.exec("DELETE FROM meta WHERE key='inbox-imported-read-baseline-v2'");
    const currentRoom=JSON.parse(inbox.one('SELECT data FROM rooms WHERE id=?',id).data);
    inbox.sql.exec('UPDATE rooms SET data=? WHERE id=?',JSON.stringify({...currentRoom,unread:{personal:72,learning:0}}),id);

    const snapshot=await chatCall(f.env,'CHAT_INBOX','bob','/command',{action:'snapshot'});
    assert.equal(inbox.get('inbox-imported-read-baseline-v2'),true);
    assert.equal(snapshot.total,0);
    assert.deepEqual(snapshot.unread,{personal:0,learning:0});
    const normalized=snapshot.rooms.find(r=>r.id===id);
    assert.deepEqual(normalized.unread,{personal:0,learning:0});
  }finally{await f.drain();f.close();}
});
test('ChatRoom does not increment own unread counter when sender ID is 7 and member ID is 7.0',async()=>{
  const f=fixture();
  try{
    await f.boot();
    const id=directRoomId('7','8');
    const student={id:'7.0',name:'Student',role:'USER',groupId:1};
    const teacher={id:'8.0',name:'Teacher',role:'ADMIN',groupId:1};
    await chatCall(f.env,'CHAT_ROOM',id,'/configure',{room:{id,kind:'direct'},members:[student,teacher]});
    await chatCall(f.env,'CHAT_ROOM',id,'/import',{initial:true,complete:true,messages:[]});
    await f.drain();

    await chatCall(f.env,'CHAT_ROOM',id,'/send',{actor:{id:'7',role:'USER',name:'Student'},category:'personal',text:'Outgoing from 7',clientKey:'msg-out-7'});
    await f.drain();

    const room=f.env.CHAT_ROOM.get(id);
    const studentMember=room.one('SELECT unread_personal FROM members WHERE id=? OR id=?','7','7.0');
    const teacherMember=room.one('SELECT unread_personal FROM members WHERE id=? OR id=?','8','8.0');
    assert.ok(studentMember,'Student member must exist in room');
    assert.ok(teacherMember,'Teacher member must exist in room');
    assert.equal(studentMember.unread_personal,0,'Sender unread counter must remain 0');
    assert.equal(teacherMember.unread_personal,1,'Recipient unread counter must increment to 1');
  }finally{await f.drain();f.close();}
});
test('WebSocket connection route ensures profile bootstrap for student without throwing 403',async()=>{
  const student={id:'student_test_1',login:'student1',name:'Student One',role:'USER',groupId:1};
  let inboxConfigured=false;
  const inbox={
    idFromName:name=>name,
    get:()=>({
      fetch:async(req)=>{
        const url=new URL(req.url);
        if(url.pathname==='/snapshot')return Response.json(inboxConfigured?{profile:student}:{profile:null});
        if(url.pathname==='/configure'){inboxConfigured=true;return Response.json({configured:true});}
        if(url.pathname==='/connect')return {status:101,webSocket:{}};
        return Response.json({ok:true});
      }
    })
  };
  const bridge={idFromName:name=>name,get:()=>({fetch:async()=>Response.json({ready:true})})};
  const env={
    CHAT_V2_ENABLED:'true',
    STORAGE_MODE:'production',
    CONTENT_ALLOWED_HOST:'lumiscia.org',
    CHAT_INBOX:inbox,
    CHAT_BRIDGE:bridge,
    CONTENT_SESSION_SECRET:'fixture'
  };
  const worker=durableChatWorker(
    {fetch:()=>Response.json({ok:true})},
    {authenticate:async()=>student}
  );
  const response=await worker.fetch(new Request('https://lumiscia.org/api/messages/socket',{
    headers:{Upgrade:'websocket',Origin:'https://lumiscia.org'}
  }),env,{waitUntil:()=>{}});
  assert.equal(response.status,101);
  assert.equal(inboxConfigured,true);
});
test('ChatBridge reconciles legacy avatar, username, and profiles using legacy_account_ids', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE users(id INTEGER PRIMARY KEY, login TEXT, name TEXT, email TEXT, role TEXT, active INTEGER, hidden INTEGER, is_personal_data_revoked INTEGER);
    CREATE TABLE legacy_account_ids(old_id TEXT PRIMARY KEY, new_id INTEGER);
    INSERT INTO users VALUES(1, 'tsovak', 'Tsovak', 'tsovak@example.com', 'DEVELOPER', 1, 0, 0);
    INSERT INTO legacy_account_ids VALUES('old_dev_uuid_12345', 1);
  `);
  const mockDb = {
    prepare(sql) {
      return {
        all() {
          const stmt = sqlite.prepare(sql);
          return { results: stmt.all() };
        }
      };
    }
  };
  const bridgeDb = new DatabaseSync(':memory:');
  const ctx = {
    storage: {
      sql: {
        exec(query, ...args) {
          let result = [];
          for (const text of query.split(';').filter(s => s.trim())) {
            const stmt = bridgeDb.prepare(text);
            if (stmt.columns().length) result = stmt.all(...args);
            else stmt.run(...args);
          }
          return { toArray: () => result };
        }
      },
      transactionSync(fn) { return fn(); },
      setAlarm: async () => {},
      deleteAlarm: async () => {}
    },
    waitUntil() {}
  };
  const bridge = new ChatBridge(ctx, { DB: mockDb });
  bridge.set('avatar:old_dev_uuid_12345', { storageKey: 'chat/avatars/dev-pic.jpg', mime: 'image/jpeg' });
  bridge.set('username:old_dev_uuid_12345', '@tsovak');
  bridge.sql.exec("INSERT INTO profiles(user_id, phone) VALUES('old_dev_uuid_12345', '+37499123456')");

  assert.equal(bridge.get('avatar:1'), null);
  assert.equal(bridge.get('username:1'), null);

  await bridge.reconcileLegacyProfiles();

  assert.equal(bridge.get('avatar:1')?.storageKey, 'chat/avatars/dev-pic.jpg');
  assert.equal(bridge.get('username:1'), '@tsovak');
  const prof = bridge.sql.exec("SELECT phone FROM profiles WHERE user_id='1'").toArray()[0];
  assert.equal(prof?.phone, '+37499123456');
  const moved = JSON.stringify(bridge.get('avatar:1'));
  bridge.set('avatar:old_dev_uuid_12345', { storageKey: 'chat/avatars/other.jpg', mime: 'image/jpeg' });
  bridge.sql.exec("UPDATE profiles SET phone='+100' WHERE user_id='old_dev_uuid_12345'");
  await bridge.reconcileLegacyProfiles();
  assert.equal(JSON.stringify(bridge.get('avatar:1')), moved);
  assert.equal(bridge.get('username:1'), '@tsovak');
  assert.equal(bridge.sql.exec("SELECT phone FROM profiles WHERE user_id='1'").toArray()[0]?.phone, '+37499123456');
  bridge.set('journalVersion', 1);
  bridge.database = () => ({});
  bridge.env.DB = { prepare() { throw new Error('legacy read failed'); } };
  await assert.rejects(bridge.policy(true), error => error.message === 'legacy read failed');
});

test('a learning route exception is not rewritten as a chat failure',async()=>{
  let called=false;
  const worker=durableChatWorker({fetch:async()=>{called=true;throw new Error('Lesson store failed.');}},{authenticate:async()=>({id:'teacher',role:'ADMIN'})});
  const env={CHAT_V2_ENABLED:'true',STORAGE_MODE:'production',CONTENT_ALLOWED_HOST:'lumiscia.org',CONTENT_SESSION_SECRET:'fixture'};
  await assert.rejects(worker.fetch(new Request('https://lumiscia.org/api/exams/assign',{method:'POST',headers:{Origin:'https://lumiscia.org'}}),env,{waitUntil(){}}),e=>e.message==='Lesson store failed.');
  assert.equal(called,true);
});
test('a failed chat invalidate does not cancel a group save',async()=>{
  let saved=false;
  const bridge={idFromName:()=>'global',get:()=>({fetch:async()=>{throw new Error('bridge down');}})};
  const worker=durableChatWorker({fetch:async()=>{saved=true;return Response.json({saved:true});}},{authenticate:async()=>({id:'teacher',role:'ADMIN'})});
  const env={CHAT_V2_ENABLED:'true',CHAT_BRIDGE:bridge,STORAGE_MODE:'production',CONTENT_ALLOWED_HOST:'lumiscia.org',CONTENT_SESSION_SECRET:'fixture'};
  const response=await worker.fetch(new Request('https://lumiscia.org/api/groups/manage',{method:'POST',headers:{Origin:'https://lumiscia.org'}}),env,{waitUntil(){}});
  assert.equal(saved,true);
  assert.equal(response.status,200);
  assert.equal((await response.json()).saved,true);
});
test('a chat route still reports chat unavailable',async()=>{
  let called=false;
  const worker=durableChatWorker({fetch:async()=>{called=true;return Response.json({ok:true});}},{authenticate:async()=>{throw new Error('boom');}});
  const env={CHAT_V2_ENABLED:'true',STORAGE_MODE:'production',CONTENT_ALLOWED_HOST:'lumiscia.org',CONTENT_SESSION_SECRET:'fixture'};
  const response=await worker.fetch(new Request('https://lumiscia.org/api/messages/socket',{headers:{Upgrade:'websocket',Origin:'https://lumiscia.org'}}),env,{waitUntil(){}});
  assert.equal(response.status,503);
  assert.equal((await response.json()).error,'Chat temporarily unavailable.');
  assert.equal(called,false);
});
test('POST /api/me/account does not trigger CHAT_BRIDGE /invalidate', async () => {
  let invalidated = false;
  const student = { id: 1, role: 'USER', name: 'Student', login: 'student' };
  const bridge = {
    idFromName: name => name,
    get: () => ({
      fetch: async (req) => {
        if (new URL(req.url).pathname === '/invalidate') invalidated = true;
        return Response.json({ ok: true });
      }
    })
  };
  const env = {
    CHAT_V2_ENABLED: 'true',
    STORAGE_MODE: 'production',
    CONTENT_ALLOWED_HOST: 'lumiscia.org',
    CHAT_BRIDGE: bridge,
    CONTENT_SESSION_SECRET: 'fixture'
  };
  const app = {
    fetch: async () => Response.json({ ok: true })
  };
  const worker = durableChatWorker(app, { authenticate: async () => student });
  const response = await worker.fetch(new Request('https://lumiscia.org/api/me/account', {
    method: 'POST',
    headers: { Origin: 'https://lumiscia.org', 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'New Name' })
  }), env, { waitUntil: () => {} });
  assert.equal(response.status, 200);
  assert.equal(invalidated, false);
});

test('Socket reconnect automatically reactivates inactive profile via /configure', async () => {
  let configuredProfile = null;
  const user = { id: 1, role: 'USER', name: 'User', login: 'user' };
  const inbox = {
    idFromName: name => name,
    get: () => ({
      fetch: async (req) => {
        const path = new URL(req.url).pathname;
        if (path === '/snapshot') {
          return Response.json({ profile: { id: 1, name: 'User', active: false } });
        }
        if (path === '/configure') {
          const body = await req.json();
          configuredProfile = body.profile;
          return Response.json({ configured: true });
        }
        if (path === '/connect') {
          return { status: 101, webSocket: {} };
        }
        return Response.json({});
      }
    })
  };
  const bridge = { idFromName: name => name, get: () => ({ fetch: async () => Response.json({ ready: true }) }) };
  const env = {
    CHAT_V2_ENABLED: 'true',
    STORAGE_MODE: 'production',
    CONTENT_ALLOWED_HOST: 'lumiscia.org',
    CHAT_INBOX: inbox,
    CHAT_BRIDGE: bridge,
    CONTENT_SESSION_SECRET: 'fixture'
  };
  const worker = durableChatWorker({ fetch: () => Response.json({}) }, { authenticate: async () => user });
  const response = await worker.fetch(new Request('https://lumiscia.org/api/messages/socket', {
    headers: { Upgrade: 'websocket', Origin: 'https://lumiscia.org' }
  }), env, { waitUntil: () => {} });
  assert.equal(response.status, 101);
  assert.ok(configuredProfile);
  assert.equal(configuredProfile.active, true);
});

test('GET /api/messages/profile returns details and enriched public profile', async () => {
  const user = { id: 1, role: 'USER', name: 'User', login: 'user' };
  const inbox = {
    idFromName: name => name,
    get: () => ({
      fetch: async (req) => {
        const path = new URL(req.url).pathname;
        if (path === '/command') {
          return Response.json({ profiles: [{ id: 1, name: 'User' }] });
        }
        return Response.json({});
      }
    })
  };
  const bridge = {
    idFromName: name => name,
    get: () => ({
      fetch: async (req) => {
        const path = new URL(req.url).pathname;
        if (path === '/profile') {
          return Response.json({
            details: { phone: '+123456789', birthday: '2000-01-01' },
            profile: { id: 1, name: 'User', username: '@myuser', avatarUrl: '/api/messages/avatar?subject=1&v=abc' }
          });
        }
        return Response.json({});
      }
    })
  };
  const env = {
    CHAT_V2_ENABLED: 'true',
    STORAGE_MODE: 'production',
    CONTENT_ALLOWED_HOST: 'lumiscia.org',
    CHAT_INBOX: inbox,
    CHAT_BRIDGE: bridge,
    CONTENT_SESSION_SECRET: 'fixture'
  };
  const worker = durableChatWorker({ fetch: () => Response.json({}) }, { authenticate: async () => user });
  const response = await worker.fetch(new Request('https://lumiscia.org/api/messages/profile', {
    method: 'GET',
    headers: { Origin: 'https://lumiscia.org' }
  }), env, { waitUntil: () => {} });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.ok(data.details);
  assert.equal(data.details.phone, '+123456789');
  assert.ok(data.profile);
  assert.equal(data.profile.username, '@myuser');
  assert.equal(data.profile.avatarUrl, '/api/messages/avatar?subject=1&v=abc');
});

test('Chat direct message sides, receipt styling and unread persistence invariants', () => {
  const css = fs.readFileSync(path.resolve('production/chat.css'), 'utf8');
  assert.match(css, /#messages \.msg-message\.is-own\{[^}]*align-self:flex-end[^}]*\}/);
  assert.match(css, /#messages \.msg-message:not\(\.is-own\)\{[^}]*align-self:flex-start[^}]*\}/);
  assert.match(css, /#messages \.msg-message:not\(\.is-group-message\)>header\{display:none!important\}/);
  assert.match(css, /#messages \.chat-file\[data-photo-preview\] img\{[^}]*object-fit:contain[^}]*\}/);
  assert.match(css, /\.msg-receipt\{[^}]*color:var\(--mute\)[^}]*\}/);
  assert.match(css, /\.msg-receipt\.is-read(?:,\.msg-receipt\.is-read-some)?\{color:#248bda\}/);
  assert.match(css, /#messages \.msg-receipt svg\{[^}]*width:15px;height:15px;display:block[^}]*\}/);

  const roomsJs = fs.readFileSync(path.resolve('production/chat/30-rooms.js'), 'utf8');
  assert.match(roomsJs, /r\.id !== room && r\.unread\?\.\[kind\]/);

  const messagesJs = fs.readFileSync(path.resolve('production/chat/40-messages.js'), 'utf8');
  assert.match(messagesJs, /activeRow\.unread\[kind\] = 0/);

  const coreJs = fs.readFileSync(path.resolve('production/chat/00-core.js'), 'utf8');
  assert.match(coreJs, /if \(me && String\(m\?\.senderId \?\? ''\) === me\) return true;/);

  const durableJs = fs.readFileSync(path.resolve('src/chat-durable.mjs'), 'utf8');
  assert.match(durableJs, /if\(cursor===member\[column\]&&unread===member\['unread_'\+kind\]\)return \{read:true,unchanged:true,room:this\.summary\(actor\.id\)\};/);
  assert.match(durableJs, /if\(old&&\(JSON\.parse\(old\.data\)\.revision\|\|0\)>\(room\.revision\|\|0\)\)return;/);
  assert.match(durableJs, /this\.storeRoom\(room,result\?\.room\)/);
});

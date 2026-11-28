import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {extractFunction} from './helpers/extract-function.mjs';

const source=readFileSync(new URL('../production/chat.js',import.meta.url),'utf8');
// Top-level statements inside the chat IIFE start at a two-space indent.
function definition(name){
  const lines=source.split('\n'),start=lines.findIndex(line=>line.startsWith('  const '+name+' = '));
  if(start<0)return '';
  let end=start+1;while(end<lines.length&&!/^ {2}\S/.test(lines[end]))end++;
  if(/^ {2}[)}\]]/.test(lines[end]))end++;
  return lines.slice(start,end).join('\n');
}
function presentation(data={contacts:[]}){
  const definitions=['dateLabel','time','stamp','roomTime','roomTitle'].map(name=>{
    const line=definition(name);
    assert.ok(line,'Missing presentation helper '+name);return line;
  }).join('\n');
  return runInNewContext(definitions+'\n({dateLabel,time,stamp,roomTime,roomTitle})',{data,Date});
}
test('chat clock uses a colon and day labels keep dots across year and midnight boundaries',()=>{
  const p=presentation(),now=new Date(2026,0,1,0,5).getTime();
  assert.equal(p.time(new Date(2026,5,4,4,6).getTime()),'04:06');
  assert.equal(p.dateLabel(new Date(2026,5,4,4,6).getTime()),'04.06.2026');
  assert.equal(p.roomTime(new Date(2026,0,1,0,1).getTime(),now),'00:01');
  assert.equal(p.roomTime(new Date(2025,11,31,23,59).getTime(),now),'31.12.2025');
  assert.equal(p.roomTime(new Date(2025,0,1,0,1).getTime(),now),'01.01.2025');
  assert.equal(p.time(new Date(2026,9,16,20,55).getTime()),'20:55');
  assert.equal(p.dateLabel('1990-04-25'),'25.04.1990');
  assert.equal(p.stamp(new Date(2026,5,4,4,6,7,8).getTime()),'04.06.2026 · 04:06.07.008');
});
test('chat names use public roles, preserve group titles and do not invent internal roles',()=>{
  const p=presentation({contacts:[{id:'a',role:'Support'},{id:'b',role:'Teacher'},{id:'c',role:'DEVELOPER'}]});
  assert.equal(p.roomTitle({title:'Alice',kind:'direct',peerId:'a'}),'Alice · Support');
  assert.equal(p.roomTitle({title:'Bob',kind:'direct',peerId:'b'}),'Bob · Teacher');
  assert.equal(p.roomTitle({title:'Class',kind:'group',peerId:'a'}),'Class');
  assert.equal(p.roomTitle({title:'Hidden',kind:'direct',peerId:'c'}),'Hidden');
  assert.equal(p.roomTitle({title:'External',kind:'direct',peerRole:'Student'}),'External · Student');
});
test('unchanged receipts do not rebuild icons or mutate the timeline',()=>{
  const message={id:1,text:'hello',senderId:'me',createdMs:1,delivered:true};
  const content=JSON.stringify([message.id,message.text,message.format,message.files,message.forwarded,message.replyTo,message.replyText,message.replySender,message.sender,message.senderId,message.createdMs,message.examId,message.assignmentActive,message.pending,message.failed,message.deleted,message.editedMs,message.reactions,false]);
  let writes=0,scans=0;
  const receipt={getAttribute:()=> 'Delivered',setAttribute(){writes++;},classList:{toggle(){writes++;},contains:cls=>cls==='is-delivered'},set innerHTML(value){writes++;},set title(value){writes++;}};
  const node={dataset:{content,msgId:'1'},querySelector:()=>receipt};
  const timeline={querySelector:()=>node,querySelectorAll:()=>[node]};
  const merge=runInNewContext(extractFunction(source,'chatReceiptFace')+'\n'+extractFunction(source,'mergeNode')+'\nmergeNode',{timeline,data:{rooms:[]},room:'fixture',CSS:{escape:String},icon:()=>{scans++;return '';},icons:()=>scans++});
  for(let i=0;i<100;i++)merge(message);
  assert.equal(writes,0);assert.equal(scans,0);
});
test('repeated paint puts the sender bubble on the own side and leaves another sender on the left',()=>{
  function paint(message,classes){
    const content=JSON.stringify([message.id,message.text,message.format,message.files,message.forwarded,message.replyTo,message.replyText,message.replySender,message.sender,message.senderId,message.createdMs,message.examId,message.assignmentActive,message.pending,message.failed,message.deleted,message.editedMs,message.reactions,false]);
    let writes=0;
    const receipt={getAttribute:()=>'Sent',setAttribute(){writes++;},classList:{toggle(){writes++;},contains:()=>false},set innerHTML(value){writes++;},set title(value){writes++;}};
    const node={dataset:{content,msgId:String(message.id)},querySelector:()=>receipt,classList:{toggle(name,on){if(on)classes.add(name);else classes.delete(name);},contains:name=>classes.has(name)}};
    const timeline={querySelector:()=>node,querySelectorAll:()=>[node]};
    const merge=runInNewContext(extractFunction(source,'chatReceiptFace')+'\n'+extractFunction(source,'mergeNode')+'\nmergeNode',{timeline,data:{rooms:[]},room:'fixture',account:'me',CSS:{escape:String},icon:()=>'',icons(){writes++;}});
    merge(message);
    return writes;
  }
  const own=new Set(['msg-message']);
  const other=new Set(['msg-message','is-own']);
  assert.equal(paint({id:2,text:'mine',senderId:'me',sender:'Me',createdMs:2},own),0);
  assert.equal(own.has('is-own'),true);
  assert.equal(paint({id:3,text:'theirs',senderId:'other',sender:'Other',createdMs:3},other),0);
  assert.equal(other.has('is-own'),false);
});
test('the signed-in profile identifies own messages even when a stale cache account exists',()=>{
  const core=readFileSync(new URL('../production/chat/00-core.js',import.meta.url),'utf8');
  const line=core.split('\n').find(value=>value.includes('const myAccountId'))?.trim();assert.ok(line);
  const own=runInNewContext(line+'\nmyAccountId',{account:'stale-account',data:{profile:{id:'current-account'}},signedIn:()=>({id:'session-account'}),String});
  assert.equal(own(),'current-account');
});
test('icon rendering coalesces a burst of updates into one animation frame',()=>{
  let scans=0;const callbacks=[];
  const section={querySelectorAll:()=>[]};
  const icons=runInNewContext('let iconFrame=0;'+definition('icons')+'\nicons',{
    section,document:{querySelectorAll:()=>[]},window:{lucide:{createIcons(options){assert.ok(options.nameAttr==='data-chat-icon'||options.nameAttr==='data-lucide');assert.equal(options.root,section);scans++;}}},requestAnimationFrame(callback){callbacks.push(callback);return callbacks.length;}
  });
  for(let i=0;i<100;i++)icons();
  assert.equal(callbacks.length,1);assert.equal(scans,0);callbacks[0]();assert.equal(scans,2);
  icons();assert.equal(callbacks.length,2);callbacks[1]();assert.equal(scans,4);
});
test('folder markers sum only current-user unread across visible member chats',()=>{
  const data={rooms:[{id:'a',unread:{personal:3}},{id:'b',unread:{personal:3}},{id:'muted',muted:true,unread:{learning:2}},{id:'archived',archived:true,unread:{personal:9}},{id:'blocked',access:{blockedByMe:true},unread:{personal:8}}]};
  const line=definition('folderUnread');assert.ok(line);
  const count=runInNewContext(line+'\nfolderUnread',{data});
  assert.equal(count({roomIds:['a','b','a']}),6);assert.equal(count({roomIds:['muted','archived','blocked','missing']}),2);assert.equal(count({roomIds:[]}),0);
});
test('chat context menus outside the chat section also receive icons',()=>{
  const scans=[],callbacks=[],portal={querySelectorAll:()=>[]};
  const section={contains:()=>false,querySelectorAll:()=>[]};
  const icons=runInNewContext('let iconFrame=0;'+definition('icons')+'\nicons',{
    section,document:{querySelectorAll:()=>[portal]},window:{lucide:{createIcons:options=>scans.push(options.root)}},
    requestAnimationFrame(callback){callbacks.push(callback);return callbacks.length;},
  });
  icons();callbacks[0]();assert.equal(scans.filter(root=>root===portal).length,2);
});
test('chat previews shorten words and unbroken text without altering messages',()=>{
  const line=definition('roomPreview');assert.ok(line);
  const preview=runInNewContext(line+'\nroomPreview');
  assert.equal(preview('one two three four five six seven eight'),'one two three four five six…');
  assert.equal(preview('short message'),'short message');assert.equal(preview('  short\nmessage  '),'short message');assert.ok(preview('x'.repeat(100)).length<=65);
});
test('isOwnMessage recognizes messages by senderId, sender account, or profile name',()=>{
  const code=extractFunction(source,'myAccountId')+'\n'+extractFunction(source,'isOwnMessage')+'\nisOwnMessage';
  const ctx={
    data:{profile:{id:'user-42',name:'Tsovak Palakian'}},
    account:'user-42',
    signedIn:()=>({id:'user-42'}),
    String,
    Boolean
  };
  const isOwn=runInNewContext(code,ctx);
  assert.equal(isOwn({senderId:'user-42',sender:'Other'}),true);
  assert.equal(isOwn({senderId:'diff-id',sender:'Tsovak Palakian'}),false);
  assert.equal(isOwn({sender:'Tsovak Palakian'}),true);
  assert.equal(isOwn({senderId:'diff-id',sender:'Jane Doe'}),false);
  assert.equal(isOwn({pending:true}),true);
});
test('isOwnMessage accurately normalizes floating-point senderId like 7.0 to integer account ID 7',()=>{
  const code=extractFunction(source,'myAccountId')+'\n'+extractFunction(source,'isOwnMessage')+'\nisOwnMessage';
  const ctx={
    data:{profile:{id:'7',name:'Tsovak Palakian'}},
    account:'7',
    signedIn:()=>({id:'7'}),
    String,
    Boolean
  };
  const isOwn=runInNewContext(code,ctx);
  assert.equal(isOwn({senderId:'7.0',sender:'Other'}),true);
  assert.equal(isOwn({senderId:'7',sender:'Other'}),true);
  assert.equal(isOwn({senderId:'8.0',sender:'Tsovak Palakian'}),false);
  assert.equal(isOwn({senderId:'8',sender:'Tsovak Palakian'}),false);
});
test('chat cache persists and restores the authenticated profile object',()=>{
  const core=readFileSync(new URL('../production/chat/00-core.js',import.meta.url),'utf8');
  assert.ok(core.includes('profile: target.profile || data?.profile || null'));
  assert.ok(core.includes('profile: cached.profile || null'));
  const code=extractFunction(source,'applyChatCache')+'\napplyChatCache';
  let data={rooms:[]},profileViews={},account='',seq=0;
  const ctx={data,profileViews,account,seq,Object,Array,Math,String};
  const apply=runInNewContext(code,ctx);
  const restored=apply({rooms:[{id:'room-1'}],profile:{id:'acc-99',name:'Student'},seq:10});
  assert.equal(restored,true);
  assert.equal(ctx.data.profile.id,'acc-99');
  assert.equal(ctx.data.profile.name,'Student');
  assert.equal(ctx.account,'acc-99');
});
test('openRoom unconditionally marks room read upon opening to prevent re-appearing unread counters',()=>{
  const messages=readFileSync(new URL('../production/chat/40-messages.js',import.meta.url),'utf8');
  assert.match(messages,/await history\(\);\s*\}\s*finally\s*\{\s*markRead\(true, id, openedKind\);/);
});
test('chatReceiptMarks accurately filters author across numeric ID and string login and produces two checkmarks',()=>{
  const code=extractFunction(source,'chatReceiptMarks')+'\n'+extractFunction(source,'chatReceiptFace')+'\n({chatReceiptMarks,chatReceiptFace})';
  const ctx={
    data:{profile:{id:'9',login:'teacher_yester'}},
    account:'teacher_yester',
    signedIn:()=>({id:'9',login:'teacher_yester'}),
    myAccountId:()=>'9',
    String,
    Math,
    Set,
    Boolean
  };
  const {chatReceiptMarks,chatReceiptFace}=runInNewContext(code,ctx);
  const readers=[
    {id:'9',read:0,delivered:0},
    {id:'10',read:25,delivered:25}
  ];
  const readMarks=chatReceiptMarks(20,readers,'teacher_yester',false);
  assert.equal(readMarks.read,true);
  assert.equal(readMarks.delivered,true);
  const readFace=chatReceiptFace(readMarks);
  assert.equal(readFace.mark,'check-check');
  assert.equal(readFace.label,'Read');

  const unreadMarks=chatReceiptMarks(30,readers,'teacher_yester',false);
  assert.equal(unreadMarks.read,false);
  const unreadFace=chatReceiptFace(unreadMarks);
  assert.equal(unreadFace.mark,'check');
  assert.equal(unreadFace.label,'Sent');

  const readersFloat=[
    {id:'9.0',read:0,delivered:0},
    {id:'10.0',read:25,delivered:25}
  ];
  const readMarksFloat=chatReceiptMarks(20,readersFloat,'9',false);
  assert.equal(readMarksFloat.read,true);
  assert.equal(readMarksFloat.delivered,true);
  const readFaceFloat=chatReceiptFace(readMarksFloat);
  assert.equal(readFaceFloat.mark,'check-check');
  assert.equal(readFaceFloat.label,'Read');
});
test('chatUnreadMerge preserves local 0 for active room when server sends higher revision',()=>{
  const code=extractFunction(source,'chatUnreadMerge')+'\nchatUnreadMerge';
  const merge=runInNewContext(code,{Math,kind:'personal'});
  const currentUnread={personal:0,learning:0};
  const incomingUnread={personal:14,learning:0};
  const merged=merge(currentUnread,incomingUnread,1,2,true);
  assert.equal(merged.personal,0);
  assert.equal(merged.learning,0);

  const nonActive=merge(currentUnread,incomingUnread,1,2,false);
  assert.equal(nonActive.personal,14);
});
test('chatReceiptMarks runs cleanly in bare context without data or account globals',()=>{
  const code=extractFunction(source,'chatReceiptMarks')+'\nchatReceiptMarks';
  const marks=runInNewContext(code,{Set,String,Math,Boolean});
  const readers=[{id:'user-1',read:5,delivered:5},{id:'user-2',read:10,delivered:10}];
  const res=marks(5,readers,'user-1',false);
  assert.equal(res.read,true);
  assert.equal(res.memberCount,1);
});
test('chatSnapshotRooms accepts updated server room with 0 unread when revision is higher',()=>{
  const code=extractFunction(source,'chatSnapshotRooms')+'\nchatSnapshotRooms';
  const snapshotRooms=runInNewContext(code,{Map});
  const current=[{id:'room:1',revision:1,unread:{personal:72,learning:0}}];
  const incoming=[{id:'room:1',revision:2,unread:{personal:0,learning:0}}];
  const res=snapshotRooms(current,incoming);
  assert.equal(res[0].revision,2);
  assert.deepEqual(res[0].unread,{personal:0,learning:0});
});
test('upsertRoom preserves incoming unread count when chat is closed (!active() && !miniActive())',()=>{
  const code=[
    extractFunction(source,'chatUnreadMerge'),
    extractFunction(source,'upsertRoom'),
  ].join('\n')+'\n({ upsertRoom })';
  const data={rooms:[{id:'room:1',revision:1,unread:{personal:0,learning:0}}]};
  let activeState=false;
  let miniActiveState=false;
  const context={
    data,
    room:'room:1',
    kind:'personal',
    active:()=>activeState,
    miniActive:()=>miniActiveState,
    Boolean,
    Math,
    Object,
  };
  const {upsertRoom}=runInNewContext(code,context);

  // When incoming message arrives while chat is closed:
  upsertRoom({id:'room:1',revision:2,unread:{personal:1,learning:0}});
  assert.equal(data.rooms[0].unread.personal,1,'Unread count must be preserved when chat is closed');

  // When chat becomes active, subsequent room update marks it 0:
  activeState=true;
  upsertRoom({id:'room:1',revision:3,unread:{personal:1,learning:0}});
  assert.equal(data.rooms[0].unread.personal,0,'Unread count must be reset when room is active in open chat');
});





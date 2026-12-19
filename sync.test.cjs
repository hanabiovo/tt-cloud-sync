// TT Cloud Sync regression checks. Node 22, no dependencies.
// Run from the plugin checkout: node --test sync.test.cjs
// Or set TT_PLUGIN_PATH to a trusted local index.js. Never use this harness
// to run untrusted source. Node's vm module is not a security boundary.
// No real TT, credentials, network or chat data. Each test starts with fresh
// simulated clients. Tests express desired invariants, so bugs show up as FAIL.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(process.env.TT_PLUGIN_PATH || 'index.js', 'utf8');
const configKey = 'tt_cloud_sync_config_v1';
function storage() {
  return new Map([[configKey, JSON.stringify({
    autoSyncEnabled:true, selectedServerId:'A', datasetIds:['chat.character.history']
  })]]);
}
const ok = n => ({ result:{status:'completed',summary:{files_total:n,bytes_total:0,files_deleted:0}} });
const tick = () => new Promise(resolve => setImmediate(resolve));
async function client(db=storage(), servers=['A'],fetchMock=undefined, sessionDb=new Map()) {
  const timers=new Map(), calls=[], events={}, web={}, clicks={};
  let seq=0, reloaded=0, chatReloaded=0;
  const env={
    console, URL, navigator:{userAgent:"Windows"}, crypto:require('node:crypto').webcrypto,
    ArrayBuffer, Uint8Array,
    localStorage:{getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v),removeItem:k=>db.delete(k)},
    sessionStorage:{getItem:k=>sessionDb.get(k)??null,setItem:(k,v)=>sessionDb.set(k,v),removeItem:k=>sessionDb.delete(k)},
    location:{reload(){reloaded+=1}},
    setTimeout(fn,ms){const id=++seq;timers.set(id,{fn,ms});return id},
    clearTimeout(id){timers.delete(id)},
    document:{readyState:'loading',visibilityState:'visible',baseURI:'http://localhost/',activeElement:null,body:{},documentElement:{},getElementById:()=>null,addEventListener(k,v){web[k]=v}},
    addEventListener(k,v){web[k]=v},
    SillyTavern:{getContext:()=>({
      characterId:0,characters:[{avatar:"Alice.png",name:"Alice"}],chatId:"current",eventTypes:new Proxy({},{get:(_,k)=>k}),
      reloadCurrentChat:async()=>{chatReloaded+=1},
      eventSource:{on(k,v){events[k]=v}}
    })},
    respond:async()=>ok(0),
    __TAURI__:{core:{invoke:async(cmd,args)=>{
      if(cmd==='tt_sync_list_servers') return servers.map(server_device_id=>({server_device_id,permissions:{read:true,write:true,mirror_delete:true}}));
      if(cmd==='sync_get_dataset_catalog')return {policy_version:1,supported_dataset_ids:['chat.character.history','world.info','secrets.api_keys']};
      if(cmd==='sync_automation_get_config')return {enabled:false};
      if(cmd==='tt_sync_push'||cmd==='tt_sync_pull'){
        calls.push({cmd,server:args.serverDeviceId,scope:[...args.options.selection.dataset_ids],mode:args.mode});
        return env.respond(cmd,args);
      }
      throw new Error('Unexpected TT command '+cmd);
    }}}
  };
  if(fetchMock)env.fetch=fetchMock;
  env.window=env;
  vm.createContext(env);
  vm.runInContext(source,env,{filename:'index.js'});
  vm.runInContext(`
    renderAll=renderPillOnly=renderProgressOnly=ensureUIElements=showToast=
      startSuppressingNativeProgressPopup=stopSuppressingNativeProgressPopup=()=>{};
    window.api={state,init,runSync,scheduleAutoPush,triggerAutoPull,saveConfig,bindPanelInteractions,flushPendingDeletes,syncRemoteTombstones,resolveRemoteTombstoneConflict,resolveDeleteConflict,resolveUnverifiedChatPath,hasUnpushedEdits};
  `,env);
  await env.api.init();
  const fire=async ms=>{
    const entry=[...timers].find(([,t])=>t.ms===ms);
    if(!entry)return false;
    timers.delete(entry[0]);entry[1].fn();await tick();return true;
  };
  return {env,db,sessionDb,events,web,calls,fire,timers,get reloaded(){return reloaded},get chatReloaded(){return chatReloaded},...env.api};
}
test('control: clean startup pulls once from selected server',async()=>{
  const x=await client();await x.fire(2500);
  assert.deepEqual(x.calls.map(c=>[c.cmd,c.server]),[['tt_sync_pull','A']]);
});
test('control: same-session unsent edit blocks focus pull',async()=>{
  const x=await client();x.events.MESSAGE_EDITED();x.triggerAutoPull('focus');await tick();
  assert.equal(x.calls.length,0);
});
test('offline guard survives app restart before debounce expires',async()=>{
  const x=await client();x.events.MESSAGE_EDITED();x.web.online();
  assert.equal(x.state.offlineDirtyGuard,true);
  const y=await client(x.db);await y.fire(2500);
  assert.deepEqual(y.calls.map(c=>c.cmd),[]);
});
test('an edit during an in-flight upload survives completion or gets sent',async()=>{
  const x=await client();let release;
  x.env.respond=()=>new Promise(resolve=>{release=resolve});
  const job=x.runSync('push','auto');await tick();
  x.events.MESSAGE_EDITED();await x.fire(15000);
  x.env.respond=async()=>ok(1);release(ok(1));await job;await tick();await x.fire(2000);
  assert.ok(x.calls.length>1 || x.hasUnpushedEdits(),'one upload started before edit, dirty count reset to zero');
});
test('disabling auto-sync cancels a waiting upload',async()=>{
  const x=await client();x.events.MESSAGE_SENT();
  x.state.config.autoSyncEnabled=false;x.saveConfig();await x.fire(15000);
  assert.deepEqual(x.calls.map(c=>c.cmd),[]);
});
test('waiting upload must not silently change server or add secrets',async()=>{
  const x=await client(storage(),['A','B']);x.events.MESSAGE_EDITED();
  x.state.config.selectedServerId='B';x.state.config.datasetIds.push('secrets.api_keys');x.saveConfig();
  await x.fire(15000);
  assert.deepEqual(x.calls.filter(c=>c.server!=='A'||c.scope.includes('secrets.api_keys')),[]);
});
test('missing configured server must not cause silent switch to B',async()=>{
  const x=await client(storage(),['B']);await x.fire(2500);
  assert.deepEqual(x.calls.map(c=>c.server),[]);
});
test('transient failed report schedules the documented background retry',async()=>{
  const x=await client();
  x.env.respond=async()=>({result:{status:'failed',message:'error sending request for url',failure_kind:'without_local_mutation'}});
  await x.runSync('push','auto');await x.fire(4000);
  assert.equal(x.calls.length,2);
});
test('a delayed pull retry must re-check for new local edits',async()=>{
  const x=await client();
  x.env.respond=async()=>{throw Error('network offline')};
  await x.runSync('pull','auto');x.events.MESSAGE_EDITED();
  x.env.respond=async()=>ok(0);await x.fire(4000);
  assert.equal(x.calls.length,1);
});
test('manual pull does not start during generation',async()=>{
  const x=await client();x.events.GENERATION_STARTED();await x.runSync('pull');
  assert.equal(x.calls.length,0);
});
test('a non-chat push does not acknowledge unsent chat edits',async()=>{
  const x=await client();x.events.MESSAGE_EDITED();x.state.config.datasetIds=['world.info'];x.env.respond=async()=>ok(1);
  await x.runSync('push');assert.ok(x.hasUnpushedEdits());
});
test('zero-transfer upload alone cannot confirm an unsent local edit',async()=>{
  const x=await client();x.events.MESSAGE_EDITED();
  x.env.respond=async()=>ok(0);await x.runSync('push','auto');
  assert.ok(x.hasUnpushedEdits() || x.state.offlineDirtyGuard);
});
test('unexpected report cannot clear the dirty state',async()=>{
  const x=await client();x.events.MESSAGE_EDITED();x.env.respond=async()=>({});
  await x.runSync('push');assert.ok(x.hasUnpushedEdits());
});

// Fake history API plus a tiny in-memory model of the TT-Sync rule that a
// source-only file is copied on incremental push. No live server is contacted.
// This models a server without an additional write-time tombstone filter.
const oldPath='default-user/chats/Alice/old.jsonl';
const deleted={path:oldPath,type:'chat',id:'d1',deviceId:'phone',characterDir:'Alice',fileName:'old',deletedAtMs:41,status:'deleted'};
const reply=(data,ok=true)=>({ok,json:async()=>data,status:ok?200:503});
async function pair(){
  const x=await client();
  Object.assign(x.state.config,{historyApiUrl:'https://mock.invalid', historyApiToken:'dummy'});
  const m={local:true,cloud:false,changes:[deleted],posts:[],deletes:0,failDelete:false,failGet:false,failPost:false};
  // Precondition: these versions previously matched the simulated local bytes.
  const base=Object.create(null);
  for(const name of ['first','second','old','current']) base['default-user/chats/Alice/'+name+'.jsonl']=digest(100);
  base['default-user/group chats/g.jsonl']=digest(100);
  x.state.serverBuckets.A={verified:true,fileRevisions:base};
  const readers=new Map();
  let nextId=0;
  m.readers=readers;
  x.env.fetch=async(url,req)=>{
    if(url.includes('/revisions?')){
      // Mimic JSON parsed by the same WebView realm as the plugin.
      const revisions=vm.runInContext('Object.create(null)', x.env);
      Object.assign(revisions,m.revisions||{});
      return reply({revisions});
    }
    if(url.includes('/changes?')){
      if(m.failGet)throw Error('simulated network failure');
      const since=Number(url.split('since=')[1]);
      return reply({changes:m.changes.filter(d=>d.deletedAtMs>since)});
    }
    if(url.endsWith('/trash')&&req.method==='POST'){
      m.posts.push(JSON.parse(req.body));return reply({ok:!m.failPost,record:{id:'sent1'}},!m.failPost);
    }
    throw Error('unexpected mock path '+url);
  };
  const invoke=x.env.__TAURI__.core.invoke;
  x.env.__TAURI__.core.invoke=async(cmd,args)=>{
    if(cmd==='open_chat_payload_jsonl'){
      const name=args.target.chatId??args.target.fileName;
      if(name==='old'?!m.local:!['current','g'].includes(name))return null;
      readers.set(++nextId,[Buffer.from('turns='+(m.turns||100)),new Uint8Array(0)]);
      return nextId;
    }
    if(cmd==='read_bytes')return readers.get(args.rid).shift();
    if(cmd==='plugin:resources|close'){readers.delete(args.rid);return}
    if(cmd==='delete_chat'){
      m.deletes++;
      if(m.failDelete) throw Error('simulated disk error');
      if(args.characterName==='Alice'&&args.fileName==='old')m.local=false;
      return;
    }
    return invoke(cmd,args);
  };
  x.env.respond=async(cmd,args)=>{
    if(!args.options.selection.dataset_ids.includes('chat.character.history'))return ok(0);
    if(cmd==='tt_sync_push'&&m.local&&!m.cloud){m.cloud=true;return ok(1)}
    if(cmd==='tt_sync_pull'&&!m.local&&m.cloud){m.local=true;return ok(1)}
    return ok(0);
  };
  return Object.assign(x,{m});
}
test('control: ordinary both sync applies a remote deletion before upload',async()=>{
  const x=await pair();await x.runSync('both');
  assert.equal(x.m.deletes,1);assert.equal(x.m.local,false);assert.equal(x.m.cloud,false);
});
test('offline desktop edits another chat then auto-pushes without reviving old chat',async()=>{
  const x=await pair();x.events.MESSAGE_EDITED();await x.fire(15000);
  assert.equal(x.m.cloud,false,'deleted old chat was copied back by incremental auto-push');
});
test('failed local deletion is not acknowledged or skipped on next pull',async()=>{
  const x=await pair();x.m.failDelete=true;await x.runSync('pull');
  x.m.failDelete=false;await x.runSync('pull');
  assert.equal(x.m.local,false,'failed delete was skipped on second pull');
});
test('tombstone service unavailable: do not push a stale chat back',async()=>{
  const x=await pair();x.m.failGet=true;await x.runSync('both');
  assert.equal(x.m.cloud,false);
});
test('world-only sync must not delete chats',async()=>{
  const x=await pair();x.state.config.datasetIds=['world.info'];await x.runSync('pull');
  assert.equal(x.m.deletes,0);
});
test('local deletions stay local when user excludes chats',async()=>{
  const x=await pair();x.state.config.datasetIds=['world.info'];
  x.events.CHAT_DELETED('old');await tick();assert.equal(x.m.posts.length,0);
});
test('disabled auto-sync alone stops unsolicited trash POST',async()=>{
  const x=await pair();x.state.config.autoSyncEnabled=false;
  x.events.CHAT_DELETED('old');await tick();assert.equal(x.m.posts.length,0);
});
test('a failed trash POST must not pull the same chat back',async()=>{
  const x=await pair();Object.assign(x.m,{changes:[],failPost:true,local:false,cloud:true});
  x.events.CHAT_DELETED('old');await tick();await x.runSync('pull');
  assert.equal(x.m.local,false);
  assert.ok(x.m.posts.length>0);
});
test('deleting a chat while unconfigured must not send a stale deletion on first setup',async()=>{
  const x=await pair();x.state.config.historyApiUrl='';x.events.CHAT_DELETED('old');await tick();
  x.state.config.historyApiUrl='https://new.invalid';await x.runSync('pull');
  assert.equal(x.m.posts.length,0);
});
test('a permanent push error must not cause endless 2s retries',async()=>{
  const x=await client();x.events.MESSAGE_EDITED();
  x.env.respond=async()=>({result:{status:'failed',message:'permission denied',failure_kind:'without_local_mutation'}});
  await x.fire(15000);for(let i=0;i<4;i++)await x.fire(2000);
  assert.equal(x.calls.length,1);
});
test('two rapid deletes do not POST the first delete twice',async()=>{
  const x=await pair();x.events.CHAT_DELETED('first');x.events.CHAT_DELETED('second');await tick();
  assert.deepEqual(x.m.posts.map(d=>d.fileName).sort(),['first','second']);
});
test('local edit during awaited changes prevents destructive delete on return',async()=>{
  const x=await pair();let release;
  const context=x.env.SillyTavern.getContext();
  x.env.SillyTavern.getContext=()=>({...context,chatId:'old'});
  const prior=x.env.fetch;
  x.env.fetch=(url,req)=>url.includes('/changes?')?new Promise(resolve=>{release=resolve}):prior(url,req);
  const job=x.runSync('pull');await tick();x.events.MESSAGE_EDITED();
  release(reply({changes:[deleted]}));await job;
  assert.equal(x.m.deletes,0);
});

// Additional checks for v0.9.1. Same client code, no actual network.
// Revisions are opaque SHA-256 digests. Model the local file at 100 turns
// versus a cloud file at 150 turns, without transferring any chat content.
const digest = n=>require('node:crypto').createHash('sha256').update('turns='+n).digest('hex');
test('startup before first pull must not bless an unseen cloud version',async()=>{
  const db=storage();
  const cfg=JSON.parse(db.get(configKey));
  Object.assign(cfg,{historyApiUrl:'https://mock.invalid',historyApiToken:'dummy',autoPullOnStart:false});
  db.set(configKey,JSON.stringify(cfg));
  const posts=[];
  const x=await client(db,['A'],async(url,req)=>{
    if(url.includes('/revisions?'))return reply({revisions:Object.assign(Object.create(null),{[oldPath]:digest(150)})});
    if(url.endsWith('/trash'))posts.push(JSON.parse(req.body));
    return reply({ok:true});
  });
  await tick();assert.equal(x.calls.length,0);x.events.CHAT_DELETED('old');await tick();
  assert.ok(!posts.some(p=>p.baseRevision===digest(150)),'client sent the 150-turn hash without ever pulling the chat');
});
test('push skipped older local file: preserve verified base, do not adopt cloud digest',async()=>{
  const x=await pair();x.m.changes=[];x.m.cloud=true;
  x.state.serverBuckets.A={fileRevisions:{[oldPath]:digest(100)}};
  x.m.revisions={[oldPath]:digest(150)};
  await x.runSync('push');x.events.CHAT_DELETED('old');await tick();
  assert.ok(!x.m.posts.some(p=>p.baseRevision===digest(150)),'zero-file push promoted remote hash to local deletion baseline');
});
test('a blocked chat-only upload must not show success',async()=>{
  const x=await pair();x.m.failGet=true;await x.runSync('push','auto');
  assert.equal(x.calls.length,0);assert.notEqual(x.state.lastSyncBanner?.ok,true);
});
test('blocked changes endpoint must not start an unbounded 2s retry loop',async()=>{
  const x=await pair();let count=0;const prior=x.env.fetch;
  x.env.fetch=async (url,req)=>{
    if(url.includes('/changes?')){count++;return reply({},false)}
    return prior(url,req);
  };
  x.events.MESSAGE_EDITED();await x.fire(15000);for(let i=0;i<4;i++)await x.fire(2000);
  assert.ok(count<=2,'changes requests after four timer ticks: '+count);
});
test('success with zero uploads must not start an unbounded 2s retry loop',async()=>{
  const x=await client();x.events.MESSAGE_EDITED();await x.fire(15000);
  for(let i=0;i<4;i++)await x.fire(2000);
  assert.ok(x.calls.length<=2,'pushes after four timer ticks: '+x.calls.length);
});
test('a group-only sync must not lose a pending direct-chat tombstone',async()=>{
  const x=await pair();
  x.m.changes=[deleted,{type:'group_chat',id:'d2',fileName:'g',path:'default-user/group chats/g.jsonl',deletedAtMs:42,status:'deleted',deviceId:'phone'}];
  const invoke=x.env.__TAURI__.core.invoke;
  x.env.__TAURI__.core.invoke=async(c,a)=>c==='delete_group_chat'?undefined:invoke(c,a);
  await x.runSync('pull','手动',0,['chat.group.history']);
  assert.equal(x.m.local,true);
  await x.runSync('both');assert.equal(x.m.cloud,false,'cursor advanced past skipped direct-chat tombstone');
});
test('if a chat was excluded after queueing, group-only sync must not submit its deletion',async()=>{
  const x=await pair();x.state.config.autoSyncEnabled=false;
  x.events.CHAT_DELETED('old');await tick();
  x.state.catalog.supported_dataset_ids.push('chat.group.history');
  x.state.config.datasetIds=['chat.group.history'];
  await x.runSync('pull');assert.equal(x.m.posts.length,0);
});
test('a successful unrelated dataset upload must not acknowledge a skipped chat',async()=>{
  const x=await client();x.state.config.datasetIds=['chat.character.history','world.info'];
  x.events.MESSAGE_EDITED();
  x.env.respond=async()=>{x.state.activePaths.add('default-user/worlds/example.json');return ok(1)};
  await x.runSync('push','auto');assert.ok(x.hasUnpushedEdits(['chat.character.history']));
});
test('control: concurrent dirty same-file tombstone prevents incremental push',async()=>{
  const x=await pair();const ctx=x.env.SillyTavern.getContext();
  x.env.SillyTavern.getContext=()=>({...ctx,chatId:'old'});
  x.events.MESSAGE_EDITED();await x.fire(15000);
  assert.equal(x.m.deletes,0);assert.equal(x.m.cloud,false);assert.equal(x.calls.length,0);
});
test('control: a 409 on deletion is presented in the server conflict list',async()=>{
  const x=await pair();x.m.local=false;let requests=0;
  x.env.fetch=async()=>{requests++;return {status:409,ok:false,json:async()=>({conflict:true})}};
  x.events.CHAT_DELETED('old');await tick();
  assert.equal(requests,1);
  assert.equal(x.state.serverBuckets.A.deleteConflicts[0].path,oldPath);
});
test('a 0.9.1 queue and unverified cloud digest require review after upgrade',async()=>{
  const db=storage();
  db.set('tt_cloud_sync_tombstones_v1',JSON.stringify({buckets:{A:{
    fileRevisions:{[oldPath]:digest(150)},lastTombstoneSyncMs:300,
    pendingDeletes:[{path:oldPath,opId:'old',baseRevision:digest(150)}]
  }}}));
  const x=await client(db);
  const b=x.state.serverBuckets.A;
  assert.equal(b.fileRevisions[oldPath],undefined);
  assert.equal(b.pendingDeletes.length,0);
  assert.equal(b.deleteConflicts[0].opId,'old');
});
test('matching native JSONL bytes and remote digest confirm an edit and close the reader',async()=>{
  const x=await pair();const path=oldPath.replace('old.jsonl','current.jsonl');
  x.m.changes=[];x.m.turns=150;x.m.revisions={[path]:digest(150)};
  x.events.MESSAGE_EDITED();await x.runSync('push');
  assert.equal(x.state.serverBuckets.A.fileRevisions[path],digest(150));
  assert.equal(x.m.readers.size,0);assert.equal(x.hasUnpushedEdits(),false);
});
test('different local JSONL bytes retain the last verified version even on successful transfer',async()=>{
  const x=await pair();const path=oldPath.replace('old.jsonl','current.jsonl');
  x.m.changes=[];x.m.revisions={[path]:digest(150)};x.events.MESSAGE_EDITED();
  await x.runSync('push','auto');
  assert.equal(x.state.serverBuckets.A.fileRevisions[path],digest(100));
  assert.equal(x.m.readers.size,0);assert.equal(x.hasUnpushedEdits(),true);
});
test('an unobserved local edit blocks a remote deletion even without a dirty event',async()=>{
  const x=await pair();x.m.turns=151;
  await x.runSync('both');
  assert.equal(x.m.deletes,0);assert.equal(x.m.cloud,false);
  assert.equal(x.state.lastSyncBanner.ok,false);
});
test('non-current character event must not trash an existing same-name local chat',async()=>{
  const x=await pair();x.events.CHAT_DELETED('old');await tick();
  assert.equal(x.m.posts.length,0);assert.equal(x.state.serverBuckets.A.deleteConflicts.length,1);
  assert.equal(x.m.readers.size,0);
});
test('a failed in-flight deletion blocks the concurrent pull as well',async()=>{
  const x=await pair();Object.assign(x.m,{changes:[],cloud:true,local:false});
  let release;const actual=x.env.fetch;
  x.env.fetch=(url,req)=>url.endsWith('/trash')?new Promise(resolve=>{release=resolve}):actual(url,req);
  x.events.CHAT_DELETED('old');await tick();
  const job=x.runSync('pull');await tick();assert.equal(x.calls.length,0);
  x.env.fetch=actual;x.m.failPost=true;
  release(reply({},false));await job;
  assert.equal(x.m.local,false);assert.equal(x.calls.length,0);assert.equal(x.state.lastSyncBanner.ok,false);
});
test('a failed direct-chat delete does not block the independent world dataset',async()=>{
  const x=await pair();x.state.config.datasetIds.push('world.info');x.m.failDelete=true;
  await x.runSync('both');
  assert.deepEqual(x.calls.map(c=>c.scope),[['world.info'],['world.info']]);
  assert.equal(x.state.lastSyncBanner.ok,false);
});
test('a delayed retry cannot silently expand the upload scope',async()=>{
  const x=await client();x.env.respond=async()=>{throw Error('network offline')};
  await x.runSync('push','auto');x.state.config.datasetIds.push('secrets.api_keys');
  await x.fire(4000);
  assert.deepEqual(x.calls.map(c=>c.scope),[['chat.character.history'],['chat.character.history']]);
});
test('dirty paths beyond 50 survive restart',async()=>{
  const x=await client();
  for(let i=0;i<75;i++)x.state.dirtyChatPaths.add('default-user/chats/Alice/'+i+'.jsonl');
  x.events.MESSAGE_EDITED();
  const y=await client(x.db);
  assert.ok(y.state.dirtyChatPaths.has('default-user/chats/Alice/74.jsonl'));
});
test('out-of-scope SETTINGS_UPDATED must not leave a stuck pending badge',async()=>{
  const x=await client();
  x.events.SETTINGS_UPDATED();
  assert.equal(x.hasUnpushedEdits(),false);
  assert.notEqual(x.state.statusText,'待上传');
  await x.runSync('both');
  assert.equal(x.state.statusText,'已同步');
});
test('in-scope settings zero-transfer upload clears pending badge without affecting chat guard',async()=>{
  const x=await client();
  x.state.catalog.supported_dataset_ids.push('settings.core');
  x.state.config.datasetIds=['chat.character.history','settings.core'];
  x.events.SETTINGS_UPDATED();
  assert.equal(x.hasUnpushedEdits(['settings.core']),true);
  x.env.respond=async()=>ok(0);
  await x.runSync('both');
  assert.equal(x.hasUnpushedEdits(['settings.core']),false);
  assert.equal(x.state.statusText,'已同步');
});
test('active editing defers automatic pull until idle',async()=>{
  const x=await client();
  x.env.document.getElementById=id=>id==='send_textarea'?{value:'drafting...'}:null;
  await x.fire(2500);
  assert.equal(x.calls.length,0);
  assert.equal(x.state.pendingAutoPull,true);
});
test('chat-only pull reloads current chat without reloading full page',async()=>{
  const x=await client();
  x.env.respond=async()=>{
    x.state.activePaths.add('default-user/chats/Alice/current.jsonl');
    return ok(1);
  };
  await x.runSync('pull');
  assert.equal(x.chatReloaded,1);
  assert.equal(x.reloaded,0);
});
test('pull with non-chat file triggers full page reload and sets loop guard',async()=>{
  const x=await client();
  x.state.config.datasetIds=['chat.character.history','world.info'];
  x.env.respond=async()=>{
    x.state.activePaths.add('default-user/worlds/lore.json');
    return ok(1);
  };
  await x.runSync('pull');
  assert.equal(x.reloaded,1);
  assert.ok(x.sessionDb.has('tt_cloud_sync_post_reload_ts'));
});
test('incomplete pulled path list with non-chat scope conservatively reloads full page',async()=>{
  const x=await client();
  x.state.config.datasetIds=['chat.character.history','world.info'];
  x.env.respond=async()=>ok(2);
  await x.runSync('pull');
  assert.equal(x.reloaded,1);
});
test('startup immediately after post-pull reload skips automatic startup pull',async()=>{
  const sessionDb=new Map([['tt_cloud_sync_post_reload_ts',String(Date.now())]]);
  const x=await client(storage(),['A'],undefined,sessionDb);
  await x.fire(2500);
  assert.equal(x.calls.length,0);
  assert.equal(sessionDb.has('tt_cloud_sync_post_reload_ts'),false);
});
test('non-chat pull while editing pauses auto-push instead of force-reloading',async()=>{
  const x=await client();
  x.state.config.datasetIds=['chat.character.history','world.info'];
  x.env.document.activeElement={tagName:'TEXTAREA',readOnly:false,disabled:false};
  x.env.respond=async()=>{
    x.state.activePaths.add('default-user/worlds/lore.json');
    return ok(1);
  };
  await x.runSync('pull');
  assert.equal(x.reloaded,0);
  assert.equal(x.state.needsReloadAfterPull,true);
  x.events.MESSAGE_EDITED();
  assert.equal(await x.fire(15000),false);
});
test('non-chat pull enters reload protection even when chat has unconfirmed edits',async()=>{
  const x=await client();
  x.state.config.datasetIds=['chat.character.history','world.info'];
  x.events.MESSAGE_EDITED();
  x.env.respond=async(cmd)=>{
    if(cmd==='tt_sync_pull'){
      x.state.activePaths.add('default-user/worlds/lore.json');
      return ok(1);
    }
    return ok(0);
  };
  await x.runSync('both');
  assert.equal(x.reloaded,0);
  assert.equal(x.state.needsReloadAfterPull,true);
  assert.equal(x.state.statusText,'待刷新');
});
test('non-chat pull followed by push failure still enforces reload consistency',async()=>{
  const x=await client();
  x.state.config.datasetIds=['chat.character.history','world.info'];
  x.env.respond=async(cmd)=>{
    if(cmd==='tt_sync_pull'){
      x.state.activePaths.add('default-user/worlds/lore.json');
      return ok(1);
    }
    throw Error('network offline');
  };
  await x.runSync('both');
  assert.equal(x.reloaded,1);
});
test('needsReloadAfterPull blocks an already-scheduled 4s network retry upload',async()=>{
  const x=await client();
  x.env.respond=async()=>{throw Error('network offline')};
  await x.runSync('push','auto');
  assert.equal(x.calls.length,1);
  x.state.needsReloadAfterPull=true;
  await x.fire(4000);
  assert.equal(x.calls.length,1);
});
test('remote tombstone conflict can be resolved by deleting local copy and unblocks sync',async()=>{
  const x=await pair();
  delete x.state.serverBuckets.A.fileRevisions[oldPath];
  await x.runSync('both');
  assert.equal(x.state.remoteTombstoneConflicts.length,1);
  assert.equal(x.calls.length,0);
  await x.resolveRemoteTombstoneConflict(x.state.remoteTombstoneConflicts[0].id,'delete_local');
  assert.equal(x.m.local,false);
  assert.equal(x.state.remoteTombstoneConflicts.length,0);
  await x.runSync('both');
  assert.ok(x.calls.length>0);
});
test('remote tombstone conflict can be resolved by keeping local copy and unblocks sync',async()=>{
  const x=await pair();
  delete x.state.serverBuckets.A.fileRevisions[oldPath];
  await x.runSync('both');
  assert.equal(x.state.remoteTombstoneConflicts.length,1);
  await x.resolveRemoteTombstoneConflict(x.state.remoteTombstoneConflicts[0].id,'keep_local');
  assert.equal(x.m.local,true);
  assert.equal(x.state.remoteTombstoneConflicts.length,0);
  await x.runSync('both');
  assert.ok(x.calls.length>0);
});
test('partial hash verification prunes verified path, records diagnostic, and one-click pull_cloud unblocks sync',async()=>{
  const x=await pair();
  const curPath=oldPath.replace('old.jsonl','current.jsonl');
  x.m.changes=[];
  x.m.turns=100;
  // oldPath matches local (100), curPath mismatches cloud (150 vs local 100)
  x.m.revisions={[oldPath]:digest(100),[curPath]:digest(150)};
  x.state.dirtyChatPaths.add(oldPath);
  x.events.MESSAGE_EDITED();
  await x.runSync('both');
  // Verified path is pruned; only mismatched curPath remains
  assert.equal(x.state.dirtyChatPaths.has(oldPath),false);
  assert.equal(x.state.dirtyChatPaths.has(curPath),true);
  assert.equal(x.state.unverifiedChatPaths.length,1);
  assert.equal(x.state.unverifiedChatPaths[0].path,curPath);
  assert.equal(x.state.unverifiedChatPaths[0].code,'hash_mismatch');
  assert.equal(x.hasUnpushedEdits(['chat.character.history']),true);
  // One-click unblock + pull clears dirty state and triggers pull
  const callsBefore=x.calls.length;
  await x.resolveUnverifiedChatPath(curPath,'pull_cloud');
  assert.equal(x.state.unverifiedChatPaths.length,0);
  assert.equal(x.hasUnpushedEdits(['chat.character.history']),false);
  assert.equal(x.calls[callsBefore].cmd,'tt_sync_pull');
});
test('resolveUnverifiedChatPath dismiss clears blocked path without pulling',async()=>{
  const x=await pair();
  const curPath=oldPath.replace('old.jsonl','current.jsonl');
  x.m.changes=[];x.m.revisions={[curPath]:digest(150)};
  x.events.MESSAGE_EDITED();
  await x.runSync('both');
  assert.equal(x.state.unverifiedChatPaths.length,1);
  const callsBefore=x.calls.length;
  await x.resolveUnverifiedChatPath(curPath,'dismiss');
  assert.equal(x.state.unverifiedChatPaths.length,0);
  assert.equal(x.hasUnpushedEdits(['chat.character.history']),false);
  assert.equal(x.calls.length,callsBefore);
});
test('stale dirty chat path absent on both local and cloud auto-clears without writing fileRevisions',async()=>{
  const x=await pair();
  const ghostPath='default-user/chats/Alice/deleted-ghost.jsonl';
  x.m.changes=[];
  x.m.revisions={};
  const origInvoke=x.env.__TAURI__.core.invoke;
  x.env.__TAURI__.core.invoke=async(c,a)=>{
    if(c==='open_chat_payload_jsonl'&&a.target?.fileName==='deleted-ghost') return null;
    return origInvoke(c,a);
  };
  x.state.dirtyChatPaths.add(ghostPath);
  x.state.dirtyDatasets['chat.character.history']={seq:1,uploadedSeq:0};
  await x.runSync('both');
  assert.equal(x.state.dirtyChatPaths.has(ghostPath),false);
  assert.equal(x.hasUnpushedEdits(['chat.character.history']),false);
  assert.equal(x.state.serverBuckets.A.fileRevisions[ghostPath],undefined);
});
test('resolveDeleteConflict keep_cloud clears dirtyChatPaths so follow-up pull runs',async()=>{
  const x=await pair();
  x.state.config.autoSyncEnabled=false;
  x.state.dirtyChatPaths.add(oldPath);
  x.state.dirtyDatasets['chat.character.history']={seq:1,uploadedSeq:0};
  x.events.CHAT_DELETED('old');await tick();
  assert.equal(x.state.serverBuckets.A.deleteConflicts.length,1);
  const opId=x.state.serverBuckets.A.deleteConflicts[0].opId;
  await x.resolveDeleteConflict('A',opId,'keep_cloud');
  assert.equal(x.state.dirtyChatPaths.has(oldPath),false);
  assert.equal(x.hasUnpushedEdits(['chat.character.history']),false);
  assert.ok(x.calls.some(c=>c.cmd==='tt_sync_pull'));
});
test('manual push runs pure upload without pulling or blocking on tombstones/deleteConflicts/hash mismatch',async()=>{
  const x=await pair();
  const curPath=oldPath.replace('old.jsonl','current.jsonl');
  x.m.failGet=true; // /changes endpoint down
  x.m.revisions={[curPath]:digest(150)}; // hash mismatch vs local 100
  x.state.serverBuckets.A.deleteConflicts=[{opId:'c1',path:oldPath,error:'conflict'}];
  x.events.MESSAGE_EDITED();
  await x.runSync('push','手动');
  // Pure push ran, no pull, green banner, no unverified block, dirty state cleared
  assert.deepEqual(x.calls.map(c=>c.cmd),['tt_sync_push']);
  assert.equal(x.state.lastSyncBanner.ok,true);
  assert.equal(x.state.statusText,'已同步');
  assert.equal(x.state.unverifiedChatPaths.length,0);
  assert.equal(x.hasUnpushedEdits(['chat.character.history']),false);
  // Verified delete baseline was NOT overwritten with mismatched cloud digest
  assert.equal(x.state.serverBuckets.A.fileRevisions[curPath],digest(100));
});




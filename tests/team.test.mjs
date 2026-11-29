import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {RoomRelay,roomCode,playerState} from '../integration/room-relay.mjs';
import {TeamSync,outgoingState,relayUrl} from '../integration/team-sync.mjs';
import {visibleTeamMembers,memberAge} from '../public/team.mjs';
import {teamMarkers,teamRoster} from '../public/team-ui.mjs';

const game=(x=100)=>({enabled:true,state:'watching',current:{key:'PRIVATE_ACCOUNT',session:'PRIVATE_SESSION',mode:'pvp',location:'bigmap',raidActive:true,raidStartedAt:Date.now()-30000,position:{x,y:2,z:30,heading:40,timestamp:Date.now()},private:'SECRET'}});
const state=(x=100)=>({mode:'pvp',location:'bigmap',inRaid:true,position:{x,y:2,z:30,heading:40,ageMs:5000}});
async function serverFixture(t){const relay=new RoomRelay();const server=http.createServer((req,res)=>relay.handle(req,res));await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();server.close();});return {relay,url:`http://127.0.0.1:${server.address().port}`};}
test('room authentication isolates rooms and never exposes member credentials in roster',()=>{
  const r=new RoomRelay(),a=r.create('Alpha'),b=r.join(a.code,'Bravo'),other=r.create('Other');
  assert.equal(a.code.length,12);assert.equal(roomCode(a.code.toLowerCase().match(/.{4}/g).join('-')),a.code);
  const view=r.sync(a.code,a.token,state());assert.equal(view.members.length,2);assert.equal(view.members[0].position.x,100);assert.equal(view.members[0].position.capturedAt<=Date.now()-4900,true);
  assert.equal(JSON.stringify(view).includes(a.token),false);assert.equal(JSON.stringify(view).includes(b.token),false);
  assert.throws(()=>r.sync(a.code,other.token,state()),e=>e.status===401);assert.throws(()=>r.leave(a.code,other.token),e=>e.status===401);
  r.leave(a.code,b.token);assert.equal(r.sync(a.code,a.token,state()).members.length,1);
});
test('capacity, inactivity, room lifetime and global capacity are bounded',()=>{
  let now=100000;const r=new RoomRelay({now:()=>now,maxRooms:1}),a=r.create('One');for(let i=0;i<4;i++)r.join(a.code,'Mate'+i);
  assert.throws(()=>r.join(a.code,'Extra'),e=>e.status===409);assert.throws(()=>r.create('Extra'),e=>e.status===503);
  now+=46000;assert.throws(()=>r.sync(a.code,a.token,state()),e=>e.status===404);assert.equal(r.rooms.size,0);
  const b=r.create('New');r.rooms.get(b.code).createdAt=now-21600001;assert.throws(()=>r.join(b.code,'Late'),e=>e.status===404);
});
test('invalid names and position data are rejected; extra account and log fields are dropped',()=>{
  const r=new RoomRelay();for(const name of ['',null,'x'.repeat(25),'a\nb'])assert.throws(()=>r.create(name),e=>e.status===400);
  assert.throws(()=>roomCode('../private'));assert.throws(()=>playerState({...state(),mode:'unknown'}));assert.throws(()=>playerState({...state(),position:{...state().position,x:Infinity}}));assert.throws(()=>playerState({...state(),position:{...state().position,ageMs:-1}}));
  const clean=playerState({...state(),account:'SECRET',logs:'SECRET'});assert.equal(JSON.stringify(clean).includes('SECRET'),false);
  assert.equal(playerState({...state(),inRaid:false}).position,null);
});
test('only fresh screenshots from the current raid leave the game bridge',()=>{
  const current=game(),payload=outgoingState(current);assert.equal(payload.position.x,100);assert.equal(JSON.stringify(payload).includes('PRIVATE'),false);
  for(const modified of [{...current,enabled:false},{...current,state:'error'},{...current,current:{...current.current,raidActive:false}},{...current,current:{...current.current,position:{...current.current.position,timestamp:current.current.raidStartedAt-1}}},{...current,current:{...current.current,position:{...current.current.position,timestamp:Date.now()-100000}}}])assert.equal(outgoingState(modified).position,null);
  assert.equal(relayUrl('https://rooms.example.org/'),'https://rooms.example.org');assert.equal(relayUrl('http://127.0.0.1:4317'),'http://127.0.0.1:4317');
  for(const url of ['http://public.example.org','file:///private','https://user:pass@example.org','https://example.org/path','https://example.org?key=1'])assert.throws(()=>relayUrl(url));
});
test('two separate bridges exchange both directions over HTTP, reconnect and leave',async t=>{
  const {url}=await serverFixture(t);let sourceA=game(100),sourceB=game(200),fail=false;
  const a=new TeamSync({defaultUrl:url,getGame:()=>sourceA,interval:60000,fetcher:(...args)=>fail?Promise.reject(Error('offline')):fetch(...args)}),b=new TeamSync({defaultUrl:url,getGame:()=>sourceB,interval:60000});t.after(()=>{a.stop();b.stop();});
  const created=await a.connect({action:'create',name:'Alpha'});await b.connect({action:'join',name:'Bravo',code:created.room.code});await a.tick();
  assert.equal(a.snapshot().room.members.length,2);assert.equal(a.snapshot().room.members.find(m=>m.name==='Bravo').position.x,200);
  sourceA=game(123);await a.tick();await b.tick();assert.equal(b.snapshot().room.members.find(m=>m.name==='Alpha').position.x,123);
  assert.equal(JSON.stringify(a.snapshot()).includes(a.session.token),false);assert.equal(JSON.stringify(a.snapshot()).includes('PRIVATE'),false);
  fail=true;await a.tick();assert.equal(a.state,'reconnecting');fail=false;await a.tick();assert.equal(a.state,'connected');
  sourceB={...sourceB,current:{...sourceB.current,raidActive:false}};await b.tick();await a.tick();assert.equal(a.snapshot().room.members.find(m=>m.name==='Bravo').position,null);
  await b.leave();await a.tick();assert.equal(a.snapshot().room.members.length,1);assert.equal(b.snapshot().room,null);
  await assert.rejects(b.connect({action:'join',name:'Bravo',code:'ABCDEFGH2345'}),/Комната не найдена/);
});
test('HTTP relay rejects browser origins, missing auth, malformed requests and rate abuse',async t=>{
  const {url,relay}=await serverFixture(t);const post=(route,body,headers={})=>fetch(url+'/room/v1'+route,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:typeof body==='string'?body:JSON.stringify(body)});
  assert.equal((await post('/rooms',{name:'A'},{Origin:'https://evil.example'})).status,403);
  assert.equal((await post('/rooms','{')).status,400);assert.equal((await post('/rooms',[])).status,400);
  const created=await(await post('/rooms',{name:'Alpha'})).json();assert.equal((await post(`/rooms/${created.code}/sync`,state())).status,401);
  const health=await(await fetch(url+'/room/v1/health')).json();assert.equal(health.service,'raidinfo-rooms');
  const counts=relay.rates.values().next().value;counts.count=300;assert.equal((await post('/rooms',{name:'Blocked'})).status,429);
});
test('leaving during a slow create cancels it and releases the remote membership',async()=>{
  const relay=new RoomRelay(),created=relay.create('Alpha');let resolveCreate,left=false;
  const client=new TeamSync({defaultUrl:'http://localhost:4317',getGame:()=>game(),fetcher:async(url)=>{
    if(url.endsWith('/leave')){left=true;return new Response(JSON.stringify({left:true}));}
    return new Promise(resolve=>{resolveCreate=()=>resolve(new Response(JSON.stringify(created)));});
  }});
  const pending=client.connect({action:'create',name:'Alpha'});await client.leave();resolveCreate();await assert.rejects(pending,/отменено/);assert.equal(client.session,null);assert.equal(client.room,null);assert.equal(left,true);client.stop();
});
test('an expired remote membership stops retries and requires an explicit new join',async t=>{
  const {url,relay}=await serverFixture(t),client=new TeamSync({defaultUrl:url,getGame:()=>game(),interval:60000});t.after(()=>client.stop());await client.connect({action:'create',name:'Alpha'});relay.rooms.clear();await client.tick();assert.equal(client.state,'expired');assert.equal(client.snapshot().room,null);assert.equal(client.session,null);
});
test('markers hide other maps, modes, missing samples and expired peers; clock skew and staleness are explicit',()=>{
  const now=1000000,base={id:'peer',name:'Bravo',slot:1,inRaid:true,mode:'pvp',location:'bigmap',lastSeen:now,position:{x:5,y:0,z:5,heading:0,capturedAt:now-20000}},map={nameId:'bigmap',rotation:0,bounds:[[0,0],[10,10]],viewBox:[0,0,100,100],baseLayer:'ground',layers:[]};
  const team={state:'connected',receivedAt:100,room:{selfId:'self',serverTime:now,members:[{...base,id:'self'},base]}};
  assert.equal(visibleTeamMembers(team,map,'pvp',100).length,1);assert.equal(memberAge(base,team,100),20);
  assert.equal(visibleTeamMembers(team,map,'pvp',15000)[0].stale,true);assert.equal(visibleTeamMembers(team,map,'pvp',92000).length,0);
  assert.equal(visibleTeamMembers(team,map,'pve',100).length,0);assert.equal(visibleTeamMembers(team,{...map,nameId:'woods'},'pvp',100).length,0);
  for(const update of [{inRaid:false},{position:null},{lastSeen:now-46000}])assert.equal(visibleTeamMembers({...team,room:{...team.room,members:[{...base,...update}]}},map,'pvp',100).length,0);
  assert.equal(visibleTeamMembers({...team,state:'expired'},map,'pvp',100).length,0);
  const html=teamMarkers({...team,receivedAt:Date.now()},map,'pvp','all',1,2);assert.match(html,/Bravo/);
  const unsafe={...team,receivedAt:Date.now(),room:{...team.room,members:[{...base,name:'<script>x<\/script>'}]}};assert.equal(teamRoster(unsafe,map,'pvp').includes('<script>'),false);
});

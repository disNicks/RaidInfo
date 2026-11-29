import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {RoomRelay} from '../integration/room-relay.mjs';
import {TeamSync} from '../integration/team-sync.mjs';
import {validateTeamQuests,collectTeamQuests,memberQuestProfile,activeMemberTasks} from '../public/team-quests.mjs';

const a='a'.repeat(24),b='b'.repeat(24),goal='c'.repeat(24);
const quests=(mode='season')=>[{mode,active:[{id:a,objectives:{[goal]:2}}]}];

test('only active known quests and known objective counters are shared',()=>{
  const profiles={season:{tasks:{[a]:'active',[b]:'completed'},objectives:{[goal]:2,private:99},syncAccount:'PRIVATE_ACCOUNT'}};
  const catalogs={season:[{id:a,maps:['factory'],objectives:[{id:goal,count:3}]},{id:b,maps:['woods'],objectives:[]}]};
  const shared=collectTeamQuests(profiles,catalogs);assert.deepEqual(shared,quests());assert(!JSON.stringify(shared).includes('PRIVATE'));assert(!JSON.stringify(shared).includes(b));
  const member={id:'peer',quests:shared},view=memberQuestProfile(member,'season');assert.deepEqual(activeMemberTasks(catalogs.season,view).map(t=>t.id),[a]);assert.equal(activeMemberTasks(catalogs.season,view,'woods').length,0);assert.equal(activeMemberTasks(catalogs.season,view,'factory').length,1);
  view.objectives[goal]=0;assert.equal(shared[0].active[0].objectives[goal],2);assert.equal(memberQuestProfile(member,'pve').tasks[a],undefined);
});

test('quest payload rejects invalid values and drops supplied ownership and private metadata',()=>{
  assert.deepEqual(validateTeamQuests([{...quests()[0],owner:'OTHER',active:[{...quests()[0].active[0],account:'SECRET'}]}]),quests());
  for(const invalid of [null,{},[...quests(),...quests()],[{mode:'bad',active:[]}],[{mode:'season',active:[{id:a,objectives:{[goal]:-1}}]}],[{mode:'season',active:[{id:a,objectives:{[goal]:1.5}}]}],[{mode:'season',active:[{id:a,objectives:{}},{id:a,objectives:{}}]}]])assert.throws(()=>validateTeamQuests(invalid));
});

test('ready-to-turn-in stays in the journal, disappears from map and survives team sharing',()=>{
  const task={id:a,maps:['factory'],objectives:[{id:goal,count:3}]},profile={tasks:{[a]:'ready'},objectives:{[goal]:3}};
  const shared=collectTeamQuests({season:profile},{season:[task]});assert.equal(shared[0].active[0].status,'ready');
  const view=memberQuestProfile({id:'peer',quests:shared},'season');assert.equal(view.tasks[a],'ready');
  assert.equal(activeMemberTasks([task],view).length,1);assert.equal(activeMemberTasks([task],view,'factory').length,0);
});

test('clients exchange active quests and counters, completion removes a quest without affecting peers or marks',async t=>{
  const relay=new RoomRelay(),server=http.createServer((req,res)=>relay.handle(req,res));await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});
  const url=`http://127.0.0.1:${server.address().port}`,idle=()=>({enabled:false,state:'watching'}),one=new TeamSync({getGame:idle,defaultUrl:url,interval:60000}),two=new TeamSync({getGame:idle,defaultUrl:url,interval:60000});t.after(()=>{one.stop();two.stop();});
  await one.connect({action:'create',name:'Alpha'});await two.connect({action:'join',name:'Bravo',code:one.room.code});
  await one.setQuests(quests());await two.setQuests(quests('pve'));await one.tick();assert.equal(one.room.questsVersion,1);assert.deepEqual(two.room.members.find(m=>m.name==='Alpha').quests,quests());assert.deepEqual(one.room.members.find(m=>m.name==='Bravo').quests,quests('pve'));
  const old=await fetch(url+'/room/v1/rooms/'+one.room.code+'/sync',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+one.session.token},body:JSON.stringify({mode:null,inRaid:false})});assert.equal(old.status,200);assert.deepEqual((await old.json()).members.find(m=>m.name==='Alpha').quests,quests());
  await one.setQuests([{mode:'season',active:[]}]);await two.tick();assert.equal(two.room.members.find(m=>m.name==='Alpha').quests[0].active.length,0);assert.equal(two.room.members.find(m=>m.name==='Bravo').quests[0].active.length,1);
});

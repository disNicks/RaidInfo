import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {RoomRelay} from '../integration/room-relay.mjs';
import {TeamSync} from '../integration/team-sync.mjs';
import {validateTeamMarks,collectTeamMarks,visibleTeamMarks} from '../public/team-marks.mjs';
import {teamMapMarks} from '../public/team-ui.mjs';

const mark=(id='pin',kind='pin')=>({id,kind,mode:'season',location:'factory4_day',label:kind==='enemy'?'Враг 1':'Метка 1',position:{x:3,y:0,z:4}});
const idle=()=>({enabled:false,state:'watching',current:null});

test('marks validate bounded data and drop supplied owner identity and extra fields',()=>{
  assert.deepEqual(validateTeamMarks([{...mark(),ownerId:'OTHER',token:'SECRET'}]),[mark()]);
  for(const invalid of [null,{},Array.from({length:101},(_,i)=>mark('m'+i)),[mark(),mark()],[{...mark(),kind:'boss'}],[{...mark(),position:{x:Infinity,y:0,z:0}}],[{...mark(),location:'../private'}]])assert.throws(()=>validateTeamMarks(invalid));
  assert.deepEqual(collectTeamMarks({season:{pins:{factory:[{id:'pin',kind:'enemy',label:'Враг 1',x:3,y:0,z:4}]}}},[{id:'factory',nameId:'factory4_day'}]),[mark('pin','enemy')]);
});

test('two clients exchange both mark types, deletions stay owner-scoped and leaving removes marks',async t=>{
  const relay=new RoomRelay(),server=http.createServer((req,res)=>relay.handle(req,res));await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});
  const url=`http://127.0.0.1:${server.address().port}`,a=new TeamSync({defaultUrl:url,getGame:idle,interval:60000}),b=new TeamSync({defaultUrl:url,getGame:idle,interval:60000});t.after(()=>{a.stop();b.stop();});
  await a.connect({action:'create',name:'Alpha'});await b.connect({action:'join',code:a.room.code,name:'Bravo'});
  await a.setMarks([mark('normal'),mark('enemy','enemy')]);await b.setMarks([mark('bravo')]);await a.tick();
  assert.deepEqual(b.room.members.find(m=>m.name==='Alpha').marks.map(m=>m.kind),['pin','enemy']);
  assert.equal(visibleTeamMarks(b.snapshot(),{nameId:'factory4_day'},'season').length,2);
  await a.setMarks([]);await b.tick();assert.equal(b.room.members.find(m=>m.name==='Alpha').marks.length,0);assert.equal(b.room.members.find(m=>m.name==='Bravo').marks.length,1);
  await a.setMarks(Array.from({length:100},(_,i)=>({...mark('m'+i),label:'М'.repeat(80)})));await b.tick();assert.equal(b.room.members.find(m=>m.name==='Alpha').marks.length,100);
  await a.leave();await b.tick();assert.equal(b.room.members.length,1);assert.equal(b.room.members[0].marks.length,1);
});

test('shared marks filter map, mode and departed peers, work outside raids and never expose delete buttons',()=>{
  const now=1000,map={nameId:'factory4_day',rotation:0,bounds:[[0,0],[10,10]],viewBox:[0,0,100,100],baseLayer:'ground',layers:[]};
  const team={state:'connected',receivedAt:now,room:{selfId:'self',serverTime:now,members:[{id:'self',name:'Self',lastSeen:now,marks:[mark('self')]},{id:'peer',name:'<script>Peer</script>',slot:1,lastSeen:now,inRaid:false,marks:[mark(),mark('enemy','enemy')]}]}};
  assert.equal(visibleTeamMarks(team,map,'season',now).length,2);assert.equal(visibleTeamMarks(team,map,'pvp',now).length,0);assert.equal(visibleTeamMarks(team,{...map,nameId:'woods'},'season',now).length,0);assert.equal(visibleTeamMarks(team,map,'season',now+46000).length,0);
  const html=teamMapMarks({...team,receivedAt:Date.now(),room:{...team.room,serverTime:Date.now(),members:team.room.members.map(m=>({...m,lastSeen:Date.now()}))}},map,'season','all',1,2);
  assert(html.includes('team-mark'));assert(html.includes('&lt;script&gt;'));assert(!html.includes('<script>'));assert(!html.includes('delete-pin'));
});

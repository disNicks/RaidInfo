import test from 'node:test';
import assert from 'node:assert/strict';
import {freshProfile} from '../public/core.mjs';
import {planTeamQuestRoute,routeOwnerColor} from '../public/team-route.mjs';

test('team route shares stops, skips completed and remote goals, and chooses one alternative',()=>{
  const map={id:'customs',nameId:'bigmap'};
  const location=(x,mapId=map.id)=>({map:mapId,position:{x,y:0,z:0}});
  const quest=(id,locations)=>({id,name:id,maps:[locations[0]?.map??map.id],objectives:[{id:id+'-goal',count:1,locations}]});
  const tasks=[quest('shared',[location(20),location(90)]),quest('peerOnly',[location(30)]),
    quest('ready',[location(42)]),quest('elsewhere',[location(40,'woods')]),quest('noMarker',[])];
  const profile=freshProfile();
  profile.tasks={shared:'active'};
  profile.player={...location(80).position,map:map.id,timestamp:120};
  const snapshot={enabled:true,state:'watching',current:{mode:'pvp',location:map.nameId,raidActive:true,raidStartedAt:100}};
  const peer={id:'peer',name:'Тиммейт',slot:1,quests:[{mode:'pvp',active:[
    {id:'shared',objectives:{}},{id:'peerOnly',objectives:{}},{id:'elsewhere',objectives:{}},
    {id:'ready',status:'ready',objectives:{}},{id:'noMarker',objectives:{}},
  ]}]};
  const team={room:{selfId:'self',members:[{id:'self',name:'Я',slot:0},peer]}};
  const plan=()=>planTeamQuestRoute(tasks,profile,map,'pvp',snapshot,team);
  assert.deepEqual(plan().stops.map(stop=>[stop.taskId,stop.position.x]),[['shared',90],['peerOnly',30]]);
  assert.deepEqual(plan().stops[0].owners.map(owner=>owner.id),['self','peer']);
  assert.equal(plan().stops[1].owners[0].color,routeOwnerColor(peer,team.room));
  profile.objectives['shared-goal']=1;
  assert.deepEqual(plan().stops[0].owners.map(owner=>owner.id),['peer']);
  peer.quests[0].active[0].objectives['shared-goal']=1;
  assert.deepEqual(plan().stops.map(stop=>stop.taskId),['peerOnly']);
  snapshot.current.raidActive=false;
  assert.deepEqual(plan().stops,[]);
  assert.deepEqual(plan().markers.map(marker=>marker.taskId),['peerOnly']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {freshProfile} from '../public/core.mjs';
import {confirmationShot,nearbyQuestObjectives,createQuestNoticeTracker} from '../public/quest-confirmation.mjs';
import {OverlayBridge} from '../integration/overlay-bridge.mjs';

const map={id:'customs',nameId:'bigmap',baseLayer:'ground',layers:[
  {id:'upper',extents:[{height:[3,10],bounds:[[[0,0],[100,100]]]}]},
]};
const point=(x,y=1)=>({map:map.id,position:{x,y,z:0}});
const objective=(id,locations)=>({id,description:id,count:1,locations});
const quest=(id,objectives)=>({id,name:id,maps:[map.id],objectives});

test('confirmation uses only a fresh manual screenshot from the current raid',()=>{
  const now=50000,position={...point(2).position,timestamp:48000};
  const current={key:'account',session:'session',mode:'pvp',raidActive:true,raidStartedAt:40000,location:'bigmap',position};
  const snapshot={enabled:true,state:'watching',current};
  assert.equal(confirmationShot(snapshot,[map],now),null);
  current.manualPosition=position;
  assert.deepEqual(confirmationShot(snapshot,[map],now).position,position);
  assert.equal(confirmationShot(snapshot,[map],now+31000),null);
  current.raidStartedAt=49000;
  assert.equal(confirmationShot(snapshot,[map],now),null);
});

test('multiple spawns count as one candidate while separate nearby goals remain selectable',()=>{
  const profile=freshProfile(),shot={map,position:point(0).position};
  const tasks=[
    quest('first',[objective('two spawns',[point(2),point(3)]),objective('second goal',[point(4)])]),
    quest('second',[objective('other quest',[point(6)]),objective('different floor',[point(1,3)]),objective('distant',[point(18)])]),
  ];
  profile.tasks={first:'active',second:'active'};
  assert.deepEqual(nearbyQuestObjectives(tasks,profile,shot).map(goal=>goal.id),['two spawns','second goal','other quest']);
  profile.objectives['two spawns']=1;
  assert.deepEqual(nearbyQuestObjectives(tasks,profile,shot).map(goal=>goal.id),['second goal','other quest']);
});

test('two notifications within three minutes confirm a nearby pair with one screenshot',async()=>{
  const tracker=createQuestNoticeTracker([map]),now=Date.now();
  const position={...point(1).position,timestamp:now};
  const current={key:'account',session:'session',mode:'pvp',raidActive:true,raidStartedAt:now-10000,location:'bigmap',position};
  const snapshot={enabled:true,state:'watching',questNoticeEnabled:true,current};
  const completed=[];
  let captures=0,goals=[{id:'a'},{id:'b'},{id:'c'}];
  const receive=(at,count=1,data=snapshot)=>tracker.receive({snapshot:data,at,count},async()=>{
    captures++;
    return {position,snapshot:data};
  },()=>goals,(_shot,chosen)=>completed.push(chosen.map(goal=>goal.id)));
  await receive(now);
  assert.equal(captures,1);
  assert.deepEqual(completed,[]);
  await receive(now+179999);
  assert.equal(captures,1);
  assert.deepEqual(completed,[['a','b']]);

  await receive(now);
  await receive(now+180001);
  assert.equal(captures,3);
  assert.deepEqual(completed,[['a','b']]);
  const elsewhere={...snapshot,current:{...current,position:{...position,x:28,timestamp:now+1}}};
  goals=[{id:'c'}];
  await receive(now+180002,1,elsewhere);
  assert.equal(captures,4);
  assert.deepEqual(completed,[['a','b'],['c']]);
});

test('automatic and manual confirmation accept separate inputs and switching drops the open picker',async()=>{
  let manual=false;
  const messages=[];
  const bridge=new OverlayBridge({
    isManualQuestMode:()=>manual,questWatchKey:()=>manual?null:'raid',
    getQuestSnapshot:async()=>({fixture:true}),
  });
  bridge.active='browser';
  bridge.send=(_client,event)=>messages.push(event);
  bridge.showQuestPrompt=prompt=>messages.push(prompt.message);
  bridge.refreshQuestWatcher();
  await bridge.requestQuestConfirmation({id:null,index:0});
  await bridge.forwardQuestToast(1);
  assert.deepEqual(messages,['quest-toast']);
  manual=true;
  bridge.refreshQuestWatcher();
  await bridge.forwardQuestToast(1);
  await bridge.requestQuestConfirmation({id:null,index:0});
  assert.deepEqual(messages,['quest-toast','quest-confirm']);
  assert.ok(bridge.questRequest);
  manual=false;
  bridge.refreshQuestWatcher();
  assert.equal(bridge.questRequest,null);
  assert.deepEqual(messages,['quest-toast','quest-confirm','']);
});

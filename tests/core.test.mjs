import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {project,groupMapMarkers,unproject,parseScreenshotName,parseLog,freshProfile,sanitizeProfile,supplies,orderQuestCards,nearestRoute,activeRaidTasks,raidQuestConditions,raidQuestRoute,availability,floorFor,matchesRaidLocation} from '../public/core.mjs';
import {activeMemberTasks} from '../public/team-quests.mjs';
const manifest=JSON.parse(readFileSync(new URL('../public/data/manifest.json',import.meta.url)));
const quests=JSON.parse(readFileSync(new URL('../public/data/pvp.json',import.meta.url)));
test('nearby duplicate quest coordinates collapse without hiding other locations or objectives',()=>{
  const task=quests.find(t=>t.name==='Чёрный лебедь');
  const objective=task.objectives[0],map=manifest.maps.find(m=>m.id===objective.locations[0].map);
  const markers=objective.locations.map(({position})=>({type:'quest',taskId:task.id,objectiveIndex:0,position}));
  const first=project(markers[0].position,map),duplicate=project(markers[1].position,map),other=project(markers[2].position,map);
  const distance=(Math.hypot(first.x-duplicate.x,first.y-duplicate.y)+Math.hypot(first.x-other.x,first.y-other.y))/2;
  assert.deepEqual(groupMapMarkers(markers,map,distance).map(g=>g.members.length),[1,1,1]);
  const separateObjective={...markers[0],objectiveIndex:1};
  const separateQuest={...markers[0],taskId:'other'};
  const groups=groupMapMarkers([...markers,separateObjective,separateQuest],map,distance);
  assert.deepEqual(groups.map(g=>g.members.length),[2,1,1]);
  assert.deepEqual(groups[0].members[0].goals.map(goal=>goal.objectiveIndex),[0,1]);
});
test('close objectives of one quest form one site at every zoom and only on the same floor',()=>{
  const map={rotation:0,bounds:[[0,0],[100,100]],viewBox:[0,0,100,100],layers:[]};
  const point=(taskId,objectiveIndex,x,y=0)=>({type:'quest',taskId,objectiveIndex,position:{x,y,z:0}});
  const markers=[point('a',0,10),point('a',1,14),point('b',0,14.5),point('a',2,14,4),point('a',3,26)];
  for(const zoomDistance of [.1,1,4]){
    const sites=groupMapMarkers(markers,map,zoomDistance).flatMap(group=>group.members);
    const merged=sites.filter(site=>site.goals);
    assert.equal(sites.length,4);
    assert.equal(merged.length,1);
    assert.deepEqual(merged[0].goals.map(goal=>goal.objectiveIndex),[0,1]);
    assert.equal(merged[0].position.x,12);
  }
});
test('zooming into two quests never adds a third marker from an overlapping duplicate',()=>{
  const map={rotation:0,bounds:[[0,0],[100,100]],viewBox:[0,0,100,100]};
  const marker=(taskId,x)=>({type:'quest',taskId,objectiveIndex:0,position:{x,y:0,z:0}});
  const points=[marker('one',0),marker('two',2.9),marker('two',3.2)];
  const sizes=(list,distance)=>groupMapMarkers(list,map,distance).map(group=>group.members.length);
  assert.deepEqual(sizes(points,4),[2]);
  assert.deepEqual(sizes(points,3),[1,1]);
  assert.deepEqual(sizes(points,2),[1,1]);
  const adjacent=[marker('one',0),marker('two',2.9),marker('two',4.2)];
  assert.deepEqual(sizes(adjacent,3),[1,1]);
});
test('only selected quest zones reveal their original item spawns and objectives',()=>{
  const map={rotation:0,bounds:[[0,0],[100,100]],viewBox:[0,0,100,100],layers:[]};
  const marker=(objectiveIndex,x,selected=true,taskId='task')=>({type:'quest',taskId,selected,objectiveIndex,position:{x,y:0,z:0}});
  const points=[marker(0,20),marker(0,22),marker(1,27),marker(1,55),marker(2,57),
    marker(0,80,false,'other'),marker(1,83,false,'other')];
  const overview=groupMapMarkers(points,map,4);
  const zoomed=groupMapMarkers(points,map,.1);
  const [site]=overview[0].members;
  assert.equal(overview.length,3);
  assert.deepEqual(zoomed[0].members[0].originals,site.originals);
  assert.equal(site.position.x,23);
  const expanded=groupMapMarkers(points,map,4,{revealSelected:true});
  assert.deepEqual(expanded.filter(group=>group.expanded).map(group=>Math.round(group.x)),[20,22,27,55,57]);
  assert.equal(expanded.some(group=>group.x===23),false);
  assert.equal(expanded.some(group=>group.members[0].taskId==='other'&&group.members[0].originals.length===2),true);
});
test('quest cards prioritize supplies with a location, then locations, then other objectives',()=>{
  const profile=freshProfile();
  const quest=(id,level,map,pack=false)=>({id,name:id,level,objectives:[{
    id:id+'-target',count:1,maps:map?[map]:[],locations:map?[{map,position:{x:0,z:0}}]:[],
    requiredItems:pack?[{id:'marker',kind:'marker',count:1}]:[],
  }]});
  const list=[quest('other',1),quest('point',2,'a'),quest('pack',3,'a',true)];
  const ids=tasks=>tasks.map(task=>task.id);
  assert.deepEqual(ids(orderQuestCards(list,profile,'a')),['pack','point','other']);
  assert.deepEqual(ids(orderQuestCards(list,profile,'b')),['other','point','pack']);
  profile.objectives['pack-target']=1;
  assert.deepEqual(ids(orderQuestCards(list,profile,'a')),['point','other','pack']);
});
test('world projection round trips on all maps including rotated Factory',()=>{
  for(const map of manifest.maps)for(const point of [{x:20,z:30},{x:-67,z:110},{x:0,z:0}]){
    const back=unproject(project(point,map),map);
    assert.ok(Math.abs(back.x-point.x)<1e-8,map.slug);
    assert.ok(Math.abs(back.z-point.z)<1e-8,map.slug);
  }
});
test('Customs known bounds project to the correct SVG corners',()=>{
  const m=manifest.maps.find(m=>m.slug==='customs');
  const a=project({x:m.bounds[0][0],z:m.bounds[0][1]},m),b=project({x:m.bounds[1][0],z:m.bounds[1][1]},m);
  assert.ok(Math.abs(a.x)<1e-8&&Math.abs(a.y)<1e-8);
  assert.ok(Math.abs(b.x-m.viewBox[2])<1e-8&&Math.abs(b.y-m.viewBox[3])<1e-8);
});
test('screenshot names support optional underscore, negative coordinates and quaternion',()=>{
  const p=parseScreenshotName('2026-10-31[20-30]_-102.30, 2.96, -5.91_0.00000, 0.70711, 0.00000, 0.70711 (0).png');
  assert.equal(p.x,-102.3);assert.equal(p.z,-5.91);assert.ok(Math.abs(p.heading-90)<.01);
  assert.deepEqual(parseScreenshotName('102.3, 2.96, -5.91'),{x:102.3,y:2.96,z:-5.91,heading:0});
  assert.equal(parseScreenshotName('2026-10-31.png'),null);
});
test('the standard and high-level Ground Zero raids resolve to the same bundled map',()=>{
  for (const location of ['Sandbox','Sandbox_high','sandbox_HIGH']) {
    assert.deepEqual(manifest.maps.filter(map=>matchesRaidLocation(map,location)).map(map=>map.slug),['ground-zero']);
  }
});
test('log parser only applies known quest notifications and handles multiline strings',()=>{
  const id=quests[0].id,known=new Set([id]);
  const text=`2026-10-31 20:00:00|Info|Got notification | ChatMessageReceived\n${JSON.stringify({message:{type:10,templateId:id+' description',text:'test {escape} "string"'}} ,null,2)}\n${JSON.stringify({message:{type:12,templateId:id+' successMessageText'}})}\n${JSON.stringify({message:{type:4,templateId:id+' 0'}})}\n${JSON.stringify({message:{type:12,templateId:'000000000000000000000000 foo'}})}`;
  assert.deepEqual(parseLog(text,known).events.map(e=>e.status),['active','completed']);
  assert.equal(parseLog(text.slice(0,text.indexOf('description')),known).events.length,0);
});
test('log parser identifies map without changing unrelated task state',()=>{
  const p=parseLog('scene preset path:maps/customs_preset.bundle\nTRACE-NetworkGameCreate profileStatus Location: bigmap, RaidMode: Online\nSession mode: Pve',new Set());
  assert.equal(p.location,'bigmap');assert.equal(p.scene,'maps/customs_preset.bundle');assert.equal(p.sessionMode,'Pve');
});
test('prerequisites respect both failed and complete branches, faction and level',()=>{
  const p=freshProfile();p.level=10;p.tasks.a='failed';
  const t={level:5,faction:'USEC',requirements:[{task:'a',status:['failed']}]};
  assert.equal(availability(t,p),true);p.tasks.a='completed';assert.equal(availability(t,p),false);
  t.requirements[0].status=['complete','failed'];assert.equal(availability(t,p),true);
  t.faction='BEAR';assert.equal(availability(t,p),false);
});
test('packing list deduplicates keys and sums remaining consumables',()=>{
  const p=freshProfile();p.objectives.o=1;
  const t={id:'t',keys:[{id:'key',map:'m'}],objectives:[{id:'o',count:3,maps:['m'],requiredItems:[{id:'marker',count:3,kind:'marker'},{id:'key',count:1,kind:'key'}]},{id:'o2',count:1,maps:['m'],requiredItems:[{id:'key',count:1,kind:'key'},{id:'marker',count:1,kind:'marker'}]}]};
  const list=supplies([t],p,'m');assert.equal(list.find(i=>i.id==='key').count,1);assert.equal(list.find(i=>i.id==='marker').count,3);
  p.objectives.o=3;p.objectives.o2=1;assert.equal(supplies([t],p,'m').length,0);
  p.tasks.t='completed';assert.equal(supplies([t],p,'m').length,0);
});
test('profile import ignores unknown IDs and clamps quantities',()=>{
  const t=quests[0],o=t.objectives[0];
  const p=sanitizeProfile({level:999,tasks:{[t.id]:'completed',bad:'active'},objectives:{[o.id]:999999},plan:[t.id,t.id,'bad']},quests);
  assert.equal(p.level,79);assert.equal(p.tasks.bad,undefined);assert.equal(p.objectives[o.id],o.count);assert.equal(Object.hasOwn(p,'plan'),false);
  const another=freshProfile();another.tasks[t.id]='active';assert.equal(p.tasks[t.id],'completed');
});
test('saved screenshot positions survive reload and old manually placed positions are removed',()=>{
  const position={x:100,y:4,z:-25,map:'customs',heading:20,at:'2026-11-28T12:00:00.000Z'};
  assert.equal(sanitizeProfile({player:{...position,source:'manual'}},quests).player,null);
  const screenshot={...position,source:'screenshot',timestamp:Date.parse(position.at)};
  assert.deepEqual(sanitizeProfile({player:screenshot},quests).player,screenshot);
});
test('route starts from player and chooses nearest next point',()=>{
  const points=[{id:'far',position:{x:20,z:0}},{id:'near',position:{x:2,z:0}},{id:'middle',position:{x:8,z:0}}];
  assert.deepEqual(nearestRoute(points,{x:0,z:0}).map(p=>p.id),['near','middle','far']);assert.equal(points.length,3);
});
test('an active raid route chooses the closest alternative and clears on raid end',()=>{
  const task=quests.find(t=>t.name==='Брошенный груз'),map=manifest.maps.find(m=>m.slug==='customs');
  const p=freshProfile();p.tasks[task.id]='active';p.player={x:600,z:-10,map:map.id,timestamp:100};
  const snapshot={enabled:true,state:'watching',current:{mode:'pvp',location:map.nameId,raidActive:true,raidStartedAt:50}};
  const {start,stops:points}=raidQuestRoute([task],p,map,'pvp',snapshot);
  assert.equal(start,p.player);
  assert.deepEqual(points.map(point=>point.id),[task.objectives[0].id]);
  const distances=task.objectives[0].locations.filter(l=>l.map===map.id).map(l=>Math.hypot(l.position.x-p.player.x,l.position.z-p.player.z));
  assert.equal(Math.hypot(points[0].position.x-p.player.x,points[0].position.z-p.player.z),Math.min(...distances));
  assert.deepEqual(raidQuestRoute([task],p,map,'pve',snapshot).stops,[]);
  const woods=manifest.maps.find(m=>m.slug==='woods');
  assert.deepEqual(raidQuestRoute([task],p,woods,'pvp',snapshot).stops,[]);
  snapshot.current.raidStartedAt=101;
  assert.equal(raidQuestRoute([task],p,map,'pvp',snapshot).start,null);
  snapshot.current.raidActive=false;
  assert.deepEqual(raidQuestRoute([task],p,map,'pvp',snapshot),{start:null,stops:[]});
});
test('floor classification checks both altitude and building bounds',()=>{
  const map={baseLayer:'ground',layers:[{id:'upstairs',extents:[{height:[3,7],bounds:[[[0,0],[10,10]]]}]}]};
  assert.equal(floorFor({x:5,y:4,z:5},map),'upstairs');assert.equal(floorFor({x:30,y:4,z:5},map),'ground');
});
test('bundled data has unique tasks, consistent map markers and valid Russian labels',()=>{
  const ids=new Set(quests.map(t=>t.id));assert.equal(ids.size,quests.length);assert.ok(quests.length>450);assert.equal(manifest.maps.length,10);
  for(const t of quests){assert.ok(t.name.length>0);for(const o of t.objectives)for(const l of o.locations)assert.ok(Number.isFinite(l.position.x)&&Number.isFinite(l.position.z));}
});


test('raid preparation reports gear, weapons and times from incomplete active objectives on the selected map',()=>{
  const customs=manifest.maps.find(m=>m.slug==='customs');
  const gear=quests.find(t=>t.name.includes('Беззащитен, но опасен'));
  const timed=quests.find(t=>t.name==='Тарковский стрелок. Часть 5'&&t.maps.includes(customs.id));
  const task={...timed,id:'inactive'};
  const p=freshProfile();p.tasks[gear.id]='active';p.tasks[timed.id]='active';
  assert.deepEqual(activeRaidTasks([gear,timed,task],p,customs.id),[gear,timed]);
  const conditions=raidQuestConditions([gear,timed,task],p,customs.id);
  assert.deepEqual(conditions.map(entry=>entry.conditions[0].types),[['Экипировка'],['Оружие','Время рейда']]);
  assert.match(conditions[1].conditions[0].description,/21:00.*05:00/);
  const woods=manifest.maps.find(m=>m.slug==='woods');
  assert.deepEqual(raidQuestConditions([gear,timed],p,woods.id).map(entry=>entry.task),[gear]);
  p.objectives[timed.objectives[0].id]=timed.objectives[0].count;
  assert.deepEqual(raidQuestConditions([gear,timed],p,customs.id).map(entry=>entry.task),[gear]);
});

test('the map list includes active Tarkov Shooter quests with no location restriction',()=>{
  const customs=manifest.maps.find(m=>m.slug==='customs');
  const woods=manifest.maps.find(m=>m.slug==='woods');
  const shooter=quests.find(t=>t.name==='Тарковский стрелок. Часть 3');
  const timed=quests.find(t=>t.name==='Тарковский стрелок. Часть 5'&&t.maps.includes(customs.id));
  const gunsmith=quests.find(t=>!t.maps.length&&t.objectives.some(o=>o.type==='buildWeapon'));
  const arena=quests.find(t=>!t.maps.length&&t.objectives.some(o=>o.type==='shoot'&&/на Арене/i.test(o.description)));
  const list=[shooter,timed,gunsmith,arena];
  const p=freshProfile();
  for(const task of list)p.tasks[task.id]='active';
  assert.deepEqual(activeMemberTasks(list,p,customs.id),[shooter,timed]);
  assert.deepEqual(activeMemberTasks(list,p,woods.id),[shooter]);
  assert.deepEqual(raidQuestConditions(list,p,woods.id).map(entry=>entry.task),[shooter]);
  assert.deepEqual(activeMemberTasks(list,p),list);
  p.tasks[shooter.id]='ready';
  assert.deepEqual(activeMemberTasks(list,p,woods.id),[]);
});

test('ready-to-turn-in quests survive import but are omitted from raid preparation and route',()=>{
  const t=quests.find(t=>t.name==='Брошенный груз'),map=manifest.maps.find(m=>m.slug==='customs');
  const p=sanitizeProfile({tasks:{[t.id]:'ready'},plan:[t.id]},quests);
  const snapshot={enabled:true,state:'watching',current:{mode:'pvp',location:map.nameId,raidActive:true,raidStartedAt:50}};
  assert.equal(p.tasks[t.id],'ready');assert.deepEqual(supplies([t],p,map.id),[]);
  assert.deepEqual(raidQuestRoute([t],p,map,'pvp',snapshot).stops,[]);
});

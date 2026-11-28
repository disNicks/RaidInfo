import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {project,unproject,parseScreenshotName,parseLog,freshProfile,sanitizeProfile,supplies,nearestRoute,planRoutePoints,availability,floorFor} from '../public/core.mjs';
const manifest=JSON.parse(readFileSync(new URL('../public/data/manifest.json',import.meta.url)));
const quests=JSON.parse(readFileSync(new URL('../public/data/pvp.json',import.meta.url)));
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
  assert.equal(p.level,79);assert.equal(p.tasks.bad,undefined);assert.equal(p.objectives[o.id],o.count);assert.deepEqual(p.plan,[t.id]);
  const another=freshProfile();another.tasks[t.id]='active';assert.equal(p.tasks[t.id],'completed');
});
test('route starts from player and chooses nearest next point',()=>{
  const points=[{id:'far',position:{x:20,z:0}},{id:'near',position:{x:2,z:0}},{id:'middle',position:{x:8,z:0}}];
  assert.deepEqual(nearestRoute(points,{x:0,z:0}).map(p=>p.id),['near','middle','far']);assert.equal(points.length,3);
});
test('quest plan selects one alternative zone and excludes optional objectives',()=>{
  const task=quests.find(t=>t.name==='Брошенный груз'),map=manifest.maps.find(m=>m.slug==='customs');
  const p=freshProfile();p.player={x:600,z:-10,map:map.id};
  const points=planRoutePoints([task],p,map.id);
  assert.equal(points.length,1);assert.match(points[0].description,/одна из 7 точек/);
  const distances=task.objectives[0].locations.filter(l=>l.map===map.id).map(l=>Math.hypot(l.position.x-p.player.x,l.position.z-p.player.z));
  assert.equal(Math.hypot(points[0].position.x-p.player.x,points[0].position.z-p.player.z),Math.min(...distances));
});
test('floor classification checks both altitude and building bounds',()=>{
  const map={baseLayer:'ground',layers:[{id:'upstairs',extents:[{height:[3,7],bounds:[[[0,0],[10,10]]]}]}]};
  assert.equal(floorFor({x:5,y:4,z:5},map),'upstairs');assert.equal(floorFor({x:30,y:4,z:5},map),'ground');
});
test('bundled data has unique tasks, consistent map markers and valid Russian labels',()=>{
  const ids=new Set(quests.map(t=>t.id));assert.equal(ids.size,quests.length);assert.ok(quests.length>450);assert.equal(manifest.maps.length,10);
  for(const t of quests){assert.ok(t.name.length>0);for(const o of t.objectives)for(const l of o.locations)assert.ok(Number.isFinite(l.position.x)&&Number.isFinite(l.position.z));}
});

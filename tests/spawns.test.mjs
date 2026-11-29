import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnMarkers,spawnLayerSettings,groupSpawnMarkers} from '../public/spawns.mjs';
const spawns=[['pmc'],['scav'],['all'],['pmc','scav'],['none'],[]].map((sides,id)=>({id,position:{x:id,y:0,z:0},sides}));

test('PMC and scav layers independently include shared player spawns',()=>{
  assert.deepEqual(spawnMarkers(spawns,{pmcSpawns:true}).map(s=>s.id),[0,2,3]);
  assert.deepEqual(spawnMarkers(spawns,{scavSpawns:true}).map(s=>s.id),[1,2,3]);
  assert.deepEqual(spawnMarkers(spawns,{}),[]);
  const both=spawnMarkers(spawns,{pmcSpawns:true,scavSpawns:true});
  assert.deepEqual(both.map(s=>s.id),[0,1,2,3]);
  assert.equal(both[0].type,'spawn-pmc');assert.equal(both[1].type,'spawn-scav');assert.equal(both[2].type,'spawn-shared');
  assert.match(both[2].name,/ЧВК и диких/);
});
test('old combined layer migrates while new independent choices persist',()=>{
  assert.deepEqual(spawnLayerSettings(),{pmcSpawns:false,scavSpawns:false});
  assert.deepEqual(spawnLayerSettings({spawns:true}),{pmcSpawns:true,scavSpawns:true});
  assert.deepEqual(spawnLayerSettings({spawns:true,pmcSpawns:false,scavSpawns:true}),{pmcSpawns:false,scavSpawns:true});
});

test('two nearby rings become two stable markers at their mean positions',()=>{
  const ring=(x,z,prefix)=>[[0,0],[-2,0],[2,0],[0,-2],[0,2]].map(([dx,dz],i)=>({id:prefix+i,type:'spawn-scav',position:{x:x+dx,y:1,z:z+dz}}));
  const markers=[...ring(0,0,'a'),...ring(12,0,'b')];
  const grouped=groupSpawnMarkers(markers);
  assert.equal(grouped.length,2);assert.deepEqual(grouped.map(m=>m.position),[{x:0,y:1,z:0},{x:12,y:1,z:0}]);assert.deepEqual(grouped.map(m=>m.spawnCount),[5,5]);
  assert.deepEqual(groupSpawnMarkers([...markers].reverse()),grouped);
});

test('grouping keeps separate factions, heights and separated groups linked by intermediate points',()=>{
  const marker=(id,x,y=0,type='spawn-pmc')=>({id,type,position:{x,y,z:0}});
  assert.equal(groupSpawnMarkers([marker('a',0),marker('b',0,0,'spawn-scav')]).length,2);
  assert.equal(groupSpawnMarkers([marker('a',0),marker('b',0,4)]).length,2);
  assert.equal(groupSpawnMarkers([marker('a',0),marker('b',10),marker('c',20)]).length,2);
});

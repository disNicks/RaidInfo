import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {extractMarkers,extractLayerSettings} from '../public/extracts.mjs';
const exits=[{id:'pmc',name:'Один выход',faction:'pmc'},{id:'scav',name:'Один выход',faction:'scav'},{id:'shared',faction:'shared'},{id:'unknown',faction:'unknown'}];

test('each exit category is independent, including shared exits and coincident names',()=>{
  const keys=['pmcExtracts','scavExtracts','sharedExtracts'];
  for(let mask=0;mask<8;mask++){
    const layers=Object.fromEntries(keys.map((key,i)=>[key,!!(mask&(1<<i))]));
    const markers=extractMarkers(exits,layers);
    assert.deepEqual(markers.map(m=>m.id),exits.slice(0,3).filter((_,i)=>mask&(1<<i)).map(e=>e.id));
    assert.equal(new Set(markers.map(m=>m.type)).size,markers.length);
  }
});
test('legacy exit visibility migrates and independent settings take precedence',()=>{
  assert.deepEqual(extractLayerSettings(),{pmcExtracts:true,scavExtracts:true,sharedExtracts:true});
  assert.deepEqual(extractLayerSettings({extracts:false}),{pmcExtracts:false,scavExtracts:false,sharedExtracts:false});
  assert.deepEqual(extractLayerSettings({extracts:true,scavExtracts:false,sharedExtracts:false}),{pmcExtracts:true,scavExtracts:false,sharedExtracts:false});
});
test('all bundled exits have a supported faction and none disappear with all categories on',()=>{
  const maps=JSON.parse(readFileSync(new URL('../public/data/manifest.json',import.meta.url),'utf8')).maps;
  for(const map of maps)assert.equal(extractMarkers(map.extracts,extractLayerSettings()).length,map.extracts.length,map.name);
});

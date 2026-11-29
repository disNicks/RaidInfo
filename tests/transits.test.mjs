import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transitMarkers} from '../public/transits.mjs';
import {extractMarkers} from '../public/extracts.mjs';
import {mapTransits} from '../tools/map-transits.mjs';

test('transits are independent from exits, including an actual exit named Transition',()=>{
  const extracts=[{id:'exit',name:'Переход на Берег',faction:'pmc'}],transits=[{id:'transit',name:'Переход на Таможню'}];
  assert.equal(extractMarkers(extracts,{pmcExtracts:true,transits:false}).length,1);
  assert.equal(transitMarkers(transits,{pmcExtracts:true,transits:false}).length,0);
  assert.equal(extractMarkers(extracts,{pmcExtracts:false,transits:true}).length,0);
  assert.equal(transitMarkers(transits,{pmcExtracts:false,transits:true})[0].type,'transit');
});
test('transition data keeps exact coordinates and translated destination and conditions',()=>{
  const map={id:'from',transits:[{id:'1',map:'to',description:'desc',conditions:'cond',position:{x:1,y:2,z:3}},{id:'bad',map:'to'}]};
  const [transit]=mapTransits(map,[{id:'to',name:'name'}],{name:'Лес',desc:'Переход на Лес',cond:'Условие'});
  assert.deepEqual(transit,{id:'transit-from-1',name:'Переход на Лес',targetMap:'to',destination:'Лес',description:'Переход на Лес',conditions:'Условие',position:{x:1,y:2,z:3}});
  const [unknown]=mapTransits(map,[]);assert.equal(unknown.description,null);assert.equal(unknown.conditions,null);assert.equal(unknown.destination,'Другая локация');
});
test('bundled transitions have valid localized data',()=>{
  const maps=JSON.parse(readFileSync(new URL('../public/data/manifest.json',import.meta.url),'utf8')).maps,ids=new Set();let count=0;
  for(const map of maps)for(const t of map.transits){assert(!ids.has(t.id));ids.add(t.id);assert(['x','y','z'].every(k=>Number.isFinite(t.position[k])));assert(!/_DESC|_COND| Name$/.test(t.name));assert(t.destination);count++;}
  assert(count>0);assert.equal(maps.find(m=>m.slug==='factory').transits.length,3);
});

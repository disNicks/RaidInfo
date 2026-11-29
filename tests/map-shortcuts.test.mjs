import test from 'node:test';
import assert from 'node:assert/strict';
import {middleMarks} from '../public/map-shortcuts.mjs';
import {sanitizeProfile} from '../public/core.mjs';
import {setTimeout as wait} from 'node:timers/promises';

test('one middle click creates a pin; a double click only creates an enemy',async()=>{
  const placed=[];
  const marks=middleMarks((point,kind)=>placed.push({point,kind}),{delay:20});
  marks.click('first',100,100,0);
  marks.click('second',105,105,10);
  assert.deepEqual(placed,[{point:'second',kind:'enemy'}]);
  marks.click('single',300,300,40);
  await wait(40);
  assert.deepEqual(placed,[{point:'second',kind:'enemy'},{point:'single',kind:'pin'}]);
});
test('enemy marks keep their type after saving or importing while older pins remain ordinary',()=>{
  const pins=[{id:'old',x:1,y:0,z:2,label:'Метка 1'},{id:'enemy',kind:'enemy',x:3,y:0,z:4,label:'Враг 1'},{id:'bad',kind:'other',x:4,y:0,z:5,label:'Метка 2'}];
  const restored=sanitizeProfile(JSON.parse(JSON.stringify({pins:{map:pins}})),[]).pins.map;
  assert.deepEqual(restored.map(pin=>pin.kind),['pin','enemy','pin']);assert.equal(restored[1].label,'Враг 1');
});

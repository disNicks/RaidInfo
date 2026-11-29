import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunsmithPage} from '../public/gunsmith-ui.mjs';
import {freshProfile} from '../public/core.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../public/data/${name}.json`,import.meta.url),'utf8'));
const catalog = read('gunsmith');
const manifest = read('manifest');

test('every Gunsmith quest in each mode has an example for each weapon objective',()=>{
  for(const mode of ['pvp','pve','season']){
    const tasks=read(mode).filter(task=>task.slug.startsWith('gunsmith-'));
    const {quests,offers}=catalog.modes[mode];
    assert.deepEqual(Object.keys(quests).sort(),tasks.map(task=>task.id).sort());
    for(const task of tasks){
      const builds=quests[task.id].builds;
      assert.deepEqual(builds.map(build=>build.id),task.objectives.filter(o=>o.type==='buildWeapon').map(o=>o.id));
      for(const build of builds){
        const exampleParts=[...build.parts,...build.additional,...build.presetIncludes,...build.choices.flatMap(choice=>choice.parts)];
        assert.ok(catalog.items[build.base].preview);
        assert.ok(exampleParts.length);
        for(const id of [build.base,...exampleParts])assert.ok(catalog.items[id],id);
        for(const id of build.required)assert.ok(exampleParts.includes(id),task.slug);
        for(const [part,replacements] of Object.entries(build.alternatives)){
          assert.ok(exampleParts.includes(part));
          assert.ok(!build.required.includes(part));
          assert.ok(replacements.every(id=>catalog.items[id]?.icon&&(!exampleParts.includes(id))));
        }
      }
    }
    for(const offer of Object.values(offers).flat()){
      assert.ok(manifest.traders.some(trader=>trader.id===offer.trader));
      assert.ok(offer.level>=1);
      for(const part of offer.barter||[])assert.ok(catalog.items[part.id]);
    }
  }
});

test('MP-133 shows the flea price and available replacements for the example laser',()=>{
  const tasks=read('pvp'), task=tasks.find(t=>t.slug==='gunsmith-mp-133');
  const {flea,quests}=catalog.modes.pvp;
  const {parts,alternatives}=quests[task.id].builds[0];
  const laser=parts.find(id=>catalog.items[id].short==='TBL');
  assert.ok(flea[laser].price>0);
  assert.ok(alternatives[laser].length>0);
  const {html}=gunsmithPage(catalog,'pvp',tasks,freshProfile(),task.id,id=>manifest.traders.find(t=>t.id===id)?.name);
  assert.match(html,/class="gunsmith-weapon"/);
  assert.match(html,/Барахолка · с ур\. /);
  assert.match(html,/Совместимые замены/);
});

test('Gunsmith defaults to MP-133 and shows all three weapons for Master Part 12',()=>{
  const tasks=read('pvp'), profile=freshProfile();
  const traderName=id=>manifest.traders.find(trader=>trader.id===id)?.name;
  const first=gunsmithPage(catalog,'pvp',tasks,profile,null,traderName);
  assert.equal(first.selectedId,tasks.find(task=>task.slug==='gunsmith-mp-133').id);
  assert.match(first.html,/Егерь/);
  assert.match(first.html,/NcSTAR/);
  const advanced=tasks.find(task=>task.slug==='gunsmith-master-part-12');
  profile.tasks[advanced.id]='active';
  const {html,selectedId}=gunsmithPage(catalog,'pvp',tasks,profile,null,traderName);
  assert.equal(selectedId,advanced.id);
  assert.equal([...html.matchAll(/class="gunsmith-build"/g)].length,3);
});

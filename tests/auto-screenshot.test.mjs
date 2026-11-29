import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,access,stat,unlink} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {AutoScreenshot,raidContext} from '../integration/auto-screenshot.mjs';
const png=Buffer.from([137,80,78,71,13,10,26,10,1,2,3,4]);
const name='2026-11-03[23-00]_102.30, 2.96, -5.91_0.00, 0.00, 0.00, 1.00 (0).png';
const other='2026-11-03[23-00]_103.30, 2.96, -5.91_0.00, 0.00, 0.00, 1.00 (1).png';
const context={key:'profile',session:'session',location:'bigmap',raidActive:true};
async function fixture(makeFile=true){
  const directory=await mkdtemp(path.join(os.tmpdir(),'raidinfo-shot-'));
  const manual=path.join(directory,'previous-manual.png');await writeFile(manual,png);
  let clock=Date.now()-60000,calls=0;
  const auto=new AutoScreenshot({directory,now:()=>clock,random:()=>0.5,trigger:async()=>{calls++;if(makeFile)await writeFile(path.join(directory,name),png);return {state:'requested',bindingKey:'Pause'};}});
  auto.configure({autoScreenshotEnabled:true});clock=Date.now();
  return {auto,directory,manual,file:path.join(directory,name),advance:n=>{clock+=n;},calls:()=>calls};
}
test('raid detection starts only at GameStarted and stops on returning to the profile',()=>{
  const start='2026-11-03 23:00:00.000|Info|application|TRACE-NetworkGameCreate Location: bigmap, Status: Busy\n2026-11-03 23:01:00.000|Info|application|GameStarted';
  assert.deepEqual(raidContext(start),{active:true,location:'bigmap',scene:null,startedAt:new Date('2026-11-03T23:01:00.000').getTime()});
  assert.equal(raidContext(start+'\n2026-11-03 23:30:00.000|Info|application|PrepareSelectedProfileLocally ProfileId:any').active,false);
  assert.equal(raidContext('application|GameStarting').active,false);
});
test('capture is disabled by default and no input is requested outside a raid',async()=>{
  const f=await fixture();const initial=new AutoScreenshot();assert.equal(initial.enabled,false);
  assert.equal(initial.snapshot().intervalMode,'random');assert.equal(initial.snapshot().minIntervalSeconds,40);assert.equal(initial.snapshot().maxIntervalSeconds,60);
  await f.auto.step({...context,raidActive:false},()=>true);assert.equal(f.calls(),0);assert.equal(f.auto.state,'waiting-raid');
  await f.auto.step({...context,location:null},()=>true);assert.equal(f.calls(),0);
});

test('key changes keep the capture cooldown and reject arbitrary input without partial changes',async()=>{
  const f=await fixture();f.auto.configure({screenshotKey:'Pause'});assert.equal(f.auto.snapshot().screenshotKey,'Pause');
  await f.auto.step(context,()=>true);assert.equal(f.calls(),0);
  assert.throws(()=>f.auto.configure({screenshotKey:'Escape',autoScreenshotEnabled:false,screenshotIntervalSeconds:10}),RangeError);
  assert.equal(f.auto.enabled,true);assert.equal(f.auto.intervalSeconds,50);assert.equal(f.auto.screenshotKey,'Pause');
  for(const key of ['PrintScreen','F1','F12','auto']){f.auto.configure({screenshotKey:key});assert.equal(f.auto.snapshot().screenshotKey,key);}
});

test('each capture draws a fresh random delay of 40 to 60 seconds, and disabling prevents input',async()=>{
 let clock=0,calls=0,draws=0;const samples=[0,0.5,0.999999];
 const shot=new AutoScreenshot({now:()=>clock,random:()=>{draws++;return samples.shift();},trigger:async()=>{calls++;return {state:'requested'};}});
 // Isolate timing from PNG processing, which is covered by the file ownership tests below.
 shot.entries=async()=>[];shot.collect=async()=>{shot.pending=null;};
 shot.configure({autoScreenshotEnabled:true});assert.equal(shot.nextDue,40000);assert.equal(draws,1);
 clock=39999;await shot.step(context,()=>true);assert.equal(calls,0);
 clock=40000;await shot.step(context,()=>true);assert.equal(calls,1);assert.equal(shot.nextDue-clock,50000);assert.equal(draws,2);
 await shot.step(context,()=>true);clock=89999;await shot.step(context,()=>true);assert.equal(calls,1);
 clock=90000;await shot.step(context,()=>true);assert.equal(calls,2);assert.equal(shot.nextDue-clock,60000);assert.equal(draws,3);
 shot.configure({autoScreenshotEnabled:false});await shot.step(context,()=>true);clock=200000;await shot.step(context,()=>true);assert.equal(calls,2);assert.equal(draws,3);
});
test('changing the interval reschedules the next capture and preserves a pending PNG',()=>{
  let now=1000,draws=0;
  const shot=new AutoScreenshot({now:()=>now,random:()=>{draws++;return 0.5;}});
  shot.configure({screenshotInterval:'10-15'});
  assert.equal(draws,0);
  shot.configure({autoScreenshotEnabled:true});
  assert.equal(shot.nextDue,14000);
  now=2000;const pending={};shot.pending=pending;
  shot.configure({screenshotInterval:'60-90'});
  assert.equal(shot.nextDue,77000);
  assert.equal(shot.pending,pending);
  assert.equal(draws,2);
  assert.throws(()=>shot.configure({screenshotInterval:['10-15'],autoScreenshotEnabled:false}),RangeError);
  assert.equal(shot.enabled,true);
  assert.equal(shot.snapshot().minIntervalSeconds,60);
  assert.equal(shot.snapshot().maxIntervalSeconds,90);
});
test('an on-demand quest snapshot works with periodic capture disabled',async()=>{
  const shot=new AutoScreenshot({now:()=>1000,trigger:async()=>({state:'requested'})});
  shot.entries=async()=>[];
  const quest={id:'notification'};
  await shot.step(context,()=>true,quest);
  assert.equal(shot.enabled,false);
  assert.equal(shot.pending.quest,quest);
  shot.fail('no-file','test');
  assert.equal(shot.pending,null);
  assert.equal(shot.state,'disabled');
});
test('coordinates are saved before deleting only the generated stable PNG; manual files survive',async()=>{
  const f=await fixture();let consumed=0;
  await f.auto.step(context,()=>{throw new Error('No file was collected yet');});assert.equal(f.calls(),1);
  assert.equal(f.auto.snapshot().hotkey,'Pause');f.advance(1000);await f.auto.step(context,()=>false);f.advance(1000);
  await f.auto.step(context,async p=>{await access(f.file);assert.equal(p.x,102.3);assert.equal(p.z,-5.91);consumed++;return true;});
  assert.equal(consumed,1);await assert.rejects(access(f.file),{code:'ENOENT'});assert.deepEqual(await readFile(f.manual),png);assert.ok(f.auto.lastDeleted);
  f.advance(1000);await f.auto.step(context,()=>true);assert.equal(f.calls(),1);
});
test('a failed save retains the screenshot and stops further automatic captures',async()=>{
  const f=await fixture();await f.auto.step(context,()=>true);f.advance(1000);await f.auto.step(context,()=>true);f.advance(1000);
  await f.auto.step(context,()=>false);await access(f.file);assert.equal(f.auto.enabled,false);assert.equal(f.auto.state,'not-saved');
});
test('ambiguous simultaneous screenshots are kept, never deleted',async()=>{
  const f=await fixture();await f.auto.step(context,()=>true);await writeFile(path.join(f.directory,other),png);f.advance(1000);
  await f.auto.step(context,()=>{throw new Error('Ambiguous files must not be consumed');});await access(f.file);await access(path.join(f.directory,other));assert.equal(f.auto.state,'ambiguous');assert.equal(f.auto.enabled,false);
});
test('modification after saving the coordinates prevents deletion',async()=>{
  const f=await fixture();await f.auto.step(context,()=>true);f.advance(1000);await f.auto.step(context,()=>true);f.advance(1000);
  await f.auto.step(context,async()=>{await writeFile(f.file,Buffer.concat([png,Buffer.from('changed')]));return true;});
  assert.equal((await stat(f.file)).size,png.length+7);assert.equal(f.auto.state,'cleanup-error');assert.equal(f.auto.enabled,false);
});
test('missing output times out without retrying and without touching manual screenshots',async()=>{
  const f=await fixture(false);await f.auto.step(context,()=>true);f.advance(13000);await f.auto.step(context,()=>true);
  assert.equal(f.auto.state,'no-file');assert.equal(f.auto.enabled,false);assert.equal(f.calls(),1);await access(f.manual);
});
test('a profile or session switch cancels pending cleanup',async()=>{
  const f=await fixture();await f.auto.step(context,()=>true);f.advance(1000);await f.auto.step({...context,key:'another-profile'},()=>true);
  await access(f.file);assert.equal(f.auto.pending,null);assert.equal(f.auto.state,'context-changed');
});
test('a growing file is not deleted until it becomes stable',async()=>{
  const f=await fixture();let saved=0;await f.auto.step(context,()=>true);f.advance(1000);await f.auto.step(context,()=>true);
  await writeFile(f.file,Buffer.concat([png,Buffer.from('more')]));f.advance(1000);await f.auto.step(context,()=>{saved++;return true;});assert.equal(saved,0);await access(f.file);
  f.advance(1000);await f.auto.step(context,()=>{saved++;return true;});assert.equal(saved,1);await assert.rejects(access(f.file),{code:'ENOENT'});
});

test('transient Windows file locks retry deletion without saving coordinates twice',async()=>{
  const f=await fixture();let attempts=0,saved=0;const delays=[];
  f.auto.removeFile=async file=>{if(++attempts<3)throw Object.assign(new Error('Locked'),{code:'EPERM'});await unlink(file);};
  f.auto.retryWait=async ms=>{delays.push(ms);};
  await f.auto.step(context,()=>true);f.advance(1000);await f.auto.step(context,()=>true);f.advance(1000);
  await f.auto.step(context,()=>{saved++;return true;});
  assert.equal(attempts,3);assert.equal(saved,1);assert.deepEqual(delays,[500,1000]);assert.equal(f.auto.enabled,true);assert.equal(f.auto.state,'scheduled');await assert.rejects(access(f.file),{code:'ENOENT'});await access(f.manual);
});

test('persistent delete refusal keeps PNGs and continues through a second complete capture cycle',async()=>{
  const f=await fixture();let captures=0,saved=0,attempts=0;
  f.auto.now=Date.now;f.auto.trigger=async()=>{await writeFile(path.join(f.directory,++captures===1?name:other),png);return {state:'requested',bindingKey:'Pause'};};
  f.auto.removeFile=async()=>{attempts++;throw Object.assign(new Error('Permission denied'),{code:'EPERM'});};f.auto.retryWait=async()=>{};
  for(let i=0;i<2;i++){
    f.auto.nextDue=Date.now()-1;await f.auto.step(context,()=>true);await f.auto.step(context,()=>true);f.auto.pending.candidate.stableSince-=1000;
    await f.auto.step(context,()=>{saved++;return true;});
    assert.equal(f.auto.enabled,true);assert.equal(f.auto.pending,null);assert.equal(f.auto.state,'cleanup-warning');assert.match(f.auto.detail,/Автоскриншоты продолжаются/);
  }
  assert.equal(captures,2);assert.equal(saved,2);assert.equal(attempts,8);await access(f.file);await access(path.join(f.directory,other));await access(f.manual);assert.equal(f.auto.lastDeleted,null);
});

test('a file changed during a deletion retry is preserved and never retried as owned output',async()=>{
  const f=await fixture();let attempts=0;
  f.auto.removeFile=async()=>{attempts++;throw Object.assign(new Error('Busy'),{code:'EBUSY'});};
  f.auto.retryWait=async()=>{await writeFile(f.file,Buffer.concat([png,Buffer.from('changed')]));};
  await f.auto.step(context,()=>true);f.advance(1000);await f.auto.step(context,()=>true);f.advance(1000);await f.auto.step(context,()=>true);
  assert.equal(attempts,1);assert.equal(f.auto.enabled,false);assert.equal(f.auto.state,'cleanup-error');assert.equal((await stat(f.file)).size,png.length+7);
});

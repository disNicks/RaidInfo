import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {GameSync} from '../integration/game-sync.mjs';
import {shouldShowFirstRun,firstRunDialog} from '../public/first-run.mjs';

test('first-run opens once after startup and waits for other dialogs',()=>{
  const fresh={state:'waiting-profile',setupCompleted:false};
  assert.equal(shouldShowFirstRun(fresh),true);
  for(const snapshot of [null,{...fresh,state:'starting'},{...fresh,setupCompleted:true}])assert.equal(shouldShowFirstRun(snapshot),false);
  assert.equal(shouldShowFirstRun(fresh,{shown:true}),false);
  assert.equal(shouldShowFirstRun(fresh,{modalOpen:true}),false);
  const content=firstRunDialog({autoScreenshot:{screenshotKey:'Pause'}},null);
  assert.match(content.body,/value="Pause" selected/);
  assert.match(content.body,/check-eft-folders/);
  assert.match(content.foot,/save-first-run/);
});

test('setup completes only after verified key and survives restart without enabling captures',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'raidinfo-setup-')),logs=path.join(root,'Logs'),screenshots=path.join(root,'Screenshots');
  await mkdir(logs);await mkdir(screenshots);
  const sync=new GameSync({root,logRoots:[logs],screenshots});await sync.start();sync.stop();
  assert.equal(sync.snapshot().setupCompleted,false);
  sync.screenshotCommand=async check=>{assert.equal(check,true);return {state:'checked',supportedBinding:true,bindingKey:'Pause'};};
  await sync.configure({screenshotKey:'Pause'});assert.equal(sync.snapshot().setupCompleted,false);
  sync.screenshotCommand=async()=>({state:'checked',supportedBinding:false,detail:'В EFT назначена Pause'});
  assert.equal((await sync.configure({screenshotKey:'F12',setupCompleted:true})).setupCompleted,false);
  sync.screenshotCommand=async check=>{assert.equal(check,true);return {state:'checked',supportedBinding:true,bindingKey:'Pause'};};
  const saved=await sync.configure({screenshotKey:'Pause',setupCompleted:true});
  assert.equal(saved.setupCompleted,true);assert.equal(saved.setupKeyVerified,true);assert.equal(saved.autoScreenshot.enabled,false);
  const interval=await sync.configure({screenshotInterval:'20-30'});
  assert.equal(interval.autoScreenshot.screenshotInterval,'20-30');
  assert.equal(interval.autoScreenshot.enabled,false);
  assert.equal((await sync.configure({questNoticeEnabled:false})).questNoticeEnabled,false);
  const restarted=new GameSync({root,logRoots:[logs],screenshots});await restarted.start();restarted.stop();
  assert.equal(restarted.snapshot().setupCompleted,true);assert.equal(restarted.snapshot().autoScreenshot.screenshotKey,'Pause');assert.equal(shouldShowFirstRun(restarted.snapshot()),false);
  assert.equal(restarted.snapshot().autoScreenshot.screenshotInterval,'20-30');
  assert.equal(restarted.snapshot().questNoticeEnabled,false);
  restarted.screenshotCommand=async()=>({state:'checked',supportedBinding:false});
  const retry=await restarted.configure({screenshotKey:'F12',setupCompleted:true});assert.equal(retry.setupKeyVerified,false);
  assert.equal(retry.setupCompleted,true); // A failed later edit does not erase earlier completion.
  await assert.rejects(restarted.configure({setupCompleted:'yes'}),RangeError);
});

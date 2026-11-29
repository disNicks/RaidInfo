import test from'node:test';
import assert from'node:assert/strict';
import{mkdtemp,mkdir,writeFile,readFile,utimes}from'node:fs/promises';
import os from'node:os';import path from'node:path';
import{contextTimeline,contextAt,notifications,applyObservedEvent,GameSync}from'../integration/game-sync.mjs';
const accountA='aaaaaaaaaaaaaaaaaaaaaaaa',accountB='bbbbbbbbbbbbbbbbbbbbbbbb',quest='cccccccccccccccccccccccc';
const application=(mode='Regular',account=accountA)=>`2026-11-03 21:00:00.000|Info|application|Session mode: ${mode}\n2026-11-03 21:00:01.000|Info|application|CompleteSelectedProfile ProfileId:${account} AccountId:123\n`;
const notification=(type=10,at='2026-11-03 21:01:00.000',id='receipt1')=>`${at}|Info|push-notifications|Got notification | ChatMessageReceived\n${JSON.stringify({message:{_id:id,type,templateId:quest+' description'}} ,null,2)}\n`;
test('real log format resolves mode and account without storing the raw profile ID',()=>{
 const timeline=contextTimeline(application());const event=notifications(notification(),timeline)[0];
 assert.equal(event.mode,'pvp');assert.equal(event.status,'active');assert.notEqual(event.account,accountA);assert.equal(event.account.length,24);
});
test('accounts and PvP/PvE are separated at the timestamp of each record',()=>{
 const text=application()+application('Pve',accountB).replaceAll('21:00:','22:00:');
 const timeline=contextTimeline(text),a=notifications(notification(),timeline)[0],b=notifications(notification(12,'2026-11-03 22:01:00.000','receipt2'),timeline)[0];
 assert.equal(a.mode,'pvp');assert.equal(b.mode,'pve');assert.notEqual(a.account,b.account);
 assert.equal(contextAt(timeline,'2026-11-03 20:00:00.000'),null);
});
test('repeated or older notifications cannot revert completed progress',()=>{
 const store={accounts:{}};const events=notifications(notification()+notification(12,'2026-11-03 21:02:00.000','receipt2'),contextTimeline(application()));
 assert.equal(applyObservedEvent(store,events[0]),true);assert.equal(applyObservedEvent(store,events[1]),true);assert.equal(applyObservedEvent(store,events[1]),false);assert.equal(applyObservedEvent(store,events[0]),false);
 assert.equal(store.accounts[events[0].account].tasks[quest].status,'completed');
});
test('unfinished JSON and unknown session contexts are ignored',()=>{
 assert.equal(notifications(notification().slice(0,-8),contextTimeline(application())).length,0);
 assert.equal(notifications(notification(),[]).length,0);
});
test('service picks up appended logs, a new session, persistent state and profile switches',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'raidinfo-sync-'));const logs=path.join(root,'logs'),data=path.join(root,'public/data');await mkdir(data,{recursive:true});await mkdir(logs);
 for(const mode of ['pvp','pve','season'])await writeFile(path.join(data,mode+'.json'),'[]');
 const one=path.join(logs,'log_2026.11.03_21-00-00_test');await mkdir(one);await writeFile(path.join(one,'application_000.log'),application());await writeFile(path.join(one,'push-notifications_000.log'),notification());
 const sync=new GameSync({root,logRoots:[logs],screenshots:path.join(root,'screens')});await sync.start();sync.stop();sync.stopped=false;
 assert.equal(sync.status.state,'watching',sync.status.error);assert.equal(sync.readScreen,undefined);assert.equal(sync.snapshot().coverage.objectives,'manual');assert.equal(Object.hasOwn(sync.snapshot(),'screen'),false);assert.equal(Object.hasOwn(sync.snapshot(),'ocrEnabled'),false);assert.equal(sync.snapshot().profile.tasks[quest].status,'active');
 await writeFile(path.join(one,'push-notifications_000.log'),notification()+notification(12,'2026-11-03 21:02:00.000','receipt2'));await sync.tick();assert.equal(sync.snapshot().profile.tasks[quest].status,'completed');
 const two=path.join(logs,'log_2026.11.03_22-00-00_test');await mkdir(two);await writeFile(path.join(two,'application_000.log'),application('Pve',accountB).replaceAll('21:00:','22:00:'));await writeFile(path.join(two,'push-notifications_000.log'),notification(10,'2026-11-03 22:01:00.000','receipt3'));await sync.tick();
 assert.equal(sync.snapshot().current.mode,'pve');assert.equal(sync.snapshot().profile.tasks[quest].status,'active');
 const saved=JSON.parse(await readFile(path.join(root,'.local/game-sync.json'),'utf8'));assert.equal(Object.keys(saved.accounts).length,2);assert.equal(JSON.stringify(saved).includes(accountA),false);
 await sync.configure({enabled:false,ocrEnabled:true});assert.equal(Object.hasOwn(sync.store.settings,'ocrEnabled'),false);const restarted=new GameSync({root,logRoots:[logs]});await restarted.start();restarted.stop();assert.equal(restarted.snapshot().enabled,false);
 sync.screenshotCommand=async()=>({state:'checked',supportedBinding:true,bindingKey:'Pause'});await sync.configure({screenshotKey:'Pause'});
 const withKey=new GameSync({root,logRoots:[logs]});await withKey.start();withKey.stop();assert.equal(withKey.snapshot().autoScreenshot.screenshotKey,'Pause');
 sync.screenshotCommand=async()=>({state:'checked',supportedBinding:false,detail:'В EFT назначена Pause'});const rejected=await sync.configure({screenshotKey:'F12',autoScreenshotEnabled:true});assert.equal(rejected.autoScreenshot.enabled,false);assert.equal(rejected.autoScreenshot.state,'unsupported-binding');assert.equal(rejected.autoScreenshot.screenshotKey,'F12');assert.equal(rejected.autoScreenshot.detail,'В EFT назначена Pause');
 sync.stop();
});

test('a screenshot from a previous raid in the same game session cannot be reused',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'raidinfo-raid-')),logs=path.join(root,'logs'),screens=path.join(root,'screens');await mkdir(logs);await mkdir(screens);const dir=path.join(logs,'log_2026.11.03_21-00-00_test');await mkdir(dir);
 const file=path.join(dir,'application.log'),started=application()+'2026-11-03 21:01:00.000|Info|application|TRACE-NetworkGameCreate Location: bigmap\n2026-11-03 21:02:00.000|Info|application|GameStarted\n';await writeFile(file,started);
 const png=path.join(screens,'2026-11-03[21-01]_10.0, 2.0, 30.0_0, 0, 0, 1 (0).png');await writeFile(png,'test');const at=s=>new Date('2026-11-03T'+s);await utimes(png,at('21:01:00'),at('21:01:00'));
 const sync=new GameSync({root,logRoots:[logs],screenshots:screens});await sync.start();sync.stop();sync.stopped=false;assert.equal(sync.snapshot().current.position,undefined);
 await utimes(png,at('21:03:00'),at('21:03:00'));await sync.tick();assert.equal(sync.snapshot().current.position.x,10);
 assert.equal(sync.snapshot().current.manualPosition.x,10);
 await sync.savePosition(sync.store.current,{x:11,y:2,z:30,timestamp:at('21:04:00').getTime()});
 assert.equal(sync.snapshot().current.position.x,11);
 assert.equal(sync.snapshot().current.manualPosition.x,10);
 await writeFile(file,started+'2026-11-03 21:20:00.000|Info|application|GameStarted\n');await sync.tick();assert.equal(sync.snapshot().current.position,undefined);
 assert.equal(sync.snapshot().current.manualPosition,undefined);sync.stop();
});

test('a quest toast can request coordinates while periodic screenshots are disabled',async t=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'raidinfo-toast-'));
 const sync=new GameSync({root,screenshots:root});
 sync.privateDir=root;sync.status.state='watching';
 sync.store.current={key:accountA,session:'session',mode:'pvp',location:'bigmap',raidActive:true,raidStartedAt:Date.now()-5000};
 const file=path.join(root,'2026-11-28[19-00]_11, 2, 33_0, 0, 0, 1 (0).png');
 sync.autoShot.trigger=async()=>{
   await writeFile(file,Buffer.from([137,80,78,71,13,10,26,10]));
   return {state:'requested'};
 };
 const keepAlive=setInterval(()=>{},1000);
 t.after(()=>{clearInterval(keepAlive);sync.stop();});
 const position=await sync.captureQuestPosition();
 assert.equal(position?.x,11);
 assert.equal(sync.store.current.position.timestamp,position.timestamp);
 assert.equal(sync.store.current.manualPosition,undefined);
 assert.equal(sync.autoShot.enabled,false);
});

test('season switch at 11 is newer than unpadded hour 9 and keeps separate quest progress',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'raidinfo-season-')),logs=path.join(root,'Logs'),screenshots=path.join(root,'Screenshots');
 await mkdir(logs);await mkdir(screenshots);
 const morning=path.join(logs,'log_2026.11.03_9-54-30_test'),season=path.join(logs,'log_2026.11.03_11-09-36_test');await mkdir(morning);await mkdir(season);
 const earlyApp=path.join(morning,'application.log');
 await writeFile(earlyApp,application().replaceAll('21:00:','09:55:'));
 await writeFile(path.join(morning,'push-notifications.log'),notification(12,'2026-11-03 09:56:00.000','pvp-done'));
 await writeFile(path.join(season,'application.log'),application('PvpSeason',accountB).replaceAll('21:00:','11:12:'));
 await writeFile(path.join(season,'push-notifications.log'),notification(10,'2026-11-03 11:13:00.000','season-active'));
 const sync=new GameSync({root,logRoots:[logs],screenshots});await sync.start();sync.stop();
 assert.equal(sync.snapshot().current.mode,'season');assert.equal(sync.snapshot().current.session,path.basename(season));assert.equal(sync.snapshot().profile.tasks[quest].status,'active');
 assert.equal(Object.values(sync.store.accounts).find(a=>a.mode==='pvp').tasks[quest].status,'completed');
 // Updating an old log file cannot make it the current game profile.
 await writeFile(earlyApp,application().replaceAll('21:00:','09:55:')+'2026-11-03 11:30:00.000|Info|application|Unrelated diagnostic\n');
 sync.stopped=false;await sync.tick();sync.stop();assert.equal(sync.snapshot().current.mode,'season');
 const restarted=new GameSync({root,logRoots:[logs],screenshots});await restarted.start();restarted.stop();assert.equal(restarted.snapshot().current.mode,'season');assert.equal(restarted.snapshot().profile.tasks[quest].status,'active');
});

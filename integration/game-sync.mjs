import {watch} from 'node:fs';
import {readdir,readFile,stat,mkdir,writeFile,rename} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {jsonObjects,parseScreenshotName} from '../public/core.mjs';
import {AutoScreenshot,raidContext} from './auto-screenshot.mjs';
import {SCREENSHOT_KEYS,validateScreenshotKey} from '../public/screenshot-keys.mjs';
import {DEFAULT_SCREENSHOT_INTERVAL,SCREENSHOT_INTERVALS} from '../public/screenshot-intervals.mjs';
import {checkGameFolders} from './folder-check.mjs';
const exec=promisify(execFile);
const hash=s=>createHash('sha256').update(s).digest('hex');
export function gameMode(value) {
  if(/^(pve|coop|cooperative)$/i.test(value))return 'pve';
  if(/season/i.test(value))return 'season';
  if(/^(regular|pvp|normal)$/i.test(value))return 'pvp';
  return null;
}
export function contextTimeline(text) {
  const timeline=[];let mode=null,profileId=null;
  for(const line of text.split(/\r?\n/)) {
    const at=line.match(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?/)?.[0];
    if(!at)continue;
    const m=line.match(/Session mode:\s*(\w+)/i);
    const p=line.match(/(?:Select(?:ed)?Profile|PrepareSelectedProfileLocally|CompleteSelectedProfile) ProfileId:([a-f\d]{24})/i);
    if(m){mode=gameMode(m[1]);profileId=null;}
    if(p)profileId=p[1];
    if(m||p)timeline.push({at,mode,profileId});
  }
  return timeline;
}
export function contextAt(timeline,at) {
  const past=timeline.filter(t=>t.at<=at).at(-1);
  if(past?.profileId&&past.mode)return past;
  // An unambiguous single session may log its profile only after the first notification.
  const contexts=[...new Map(timeline.filter(t=>t.mode&&t.profileId).map(t=>[t.mode+':'+t.profileId,t])).values()];
  return contexts.length===1?contexts[0]:null;
}
export function logRecords(text) {
  const starts=[...text.matchAll(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?/gm)];
  return starts.map((s,i)=>({at:s[0],text:text.slice(s.index,starts[i+1]?.index??text.length)}));
}
export function notifications(text,timeline) {
  const events=[];
  for(const record of logRecords(text)) {
    const context=contextAt(timeline,record.at);
    if(!context)continue;
    for(const obj of jsonObjects(record.text)) {
      const m=obj.message||obj.data?.message;
      if(!m||![10,11,12].includes(Number(m.type)))continue;
      const id=m.questId||String(m.templateId||'').match(/^[a-f\d]{24}/i)?.[0];
      if(!/^[a-f\d]{24}$/i.test(id||''))continue;
      events.push({id,status:{10:'active',11:'failed',12:'completed'}[Number(m.type)],at:record.at,receipt:String(m._id||m.id||hash(id+':'+m.type+':'+record.at)),mode:context.mode,account:hash(context.profileId+':'+context.mode).slice(0,24)});
    }
  }
  return events;
}
export function applyObservedEvent(store,event) {
  const key=event.account,profile=store.accounts[key]??={key,mode:event.mode,tasks:{},objectives:{},source:'logs',complete:false};
  const previous=profile.tasks[event.id];
  if(previous&&(previous.at>event.at||(previous.at===event.at&&previous.receipt===event.receipt)))return false;
  profile.tasks[event.id]={status:event.status,at:event.at,receipt:event.receipt,source:event.source||'logs'};
  return true;
}
export class GameSync {
  constructor({root,logRoots=[],screenshots,interval=2000,onPosition}={}) {
    this.root=root;this.explicitRoots=logRoots;this.screenshots=screenshots;this.interval=interval;this.enabled=true;this.setupCompleted=false;this.questNoticeEnabled=true;
    this.store={version:1,accounts:{},current:null};this.cache=new Map();this.status={state:'starting',logRoot:null,session:null,lastScan:null,lastEvent:null,warnings:[]};this.busy=false;this.stopped=false;this.timer=null;this.captureTimer=null;this.captureBusy=false;this.changed=false;
    this.autoShot=new AutoScreenshot({directory:screenshots,trigger:()=>this.triggerScreenshot()});this.saveQueue=Promise.resolve();
    this.onPosition=onPosition;this.screenshotNames=new Set();this.screenshotScanAt=0;
  }
  async start() {
    this.privateDir=path.join(this.root,'.local');await mkdir(this.privateDir,{recursive:true});
    try{const saved=JSON.parse(await readFile(path.join(this.privateDir,'game-sync.json'),'utf8'));if(saved.version===1&&saved.accounts)this.store=saved;}catch{}
    if(this.store.settings){this.enabled=this.store.settings.enabled!==false;this.setupCompleted=this.store.settings.setupCompleted===true;this.questNoticeEnabled=this.store.settings.questNoticeEnabled!==false;}
    const screenshotInterval=this.store.settings?.screenshotInterval;
    this.autoShot.configure({
      screenshotKey:SCREENSHOT_KEYS.includes(this.store.settings?.screenshotKey)?this.store.settings.screenshotKey:'auto',
      screenshotInterval:typeof screenshotInterval==='string'&&Object.hasOwn(SCREENSHOT_INTERVALS,screenshotInterval)?screenshotInterval:DEFAULT_SCREENSHOT_INTERVAL,
      autoScreenshotEnabled:this.store.settings?.autoScreenshotEnabled===true,
    });
    try{this.maps=JSON.parse(await readFile(path.join(this.root,'public/data/manifest.json'),'utf8')).maps;}catch{this.maps=[];}
    if(Object.hasOwn(this.store.settings||{},'ocrEnabled')||Object.hasOwn(this.store.settings||{},'screenshotIntervalSeconds')){this.saveSettings();await this.persist();}
    await this.discover();await this.tick();this.timer=setInterval(()=>this.tick(),this.interval);this.timer.unref();
  }
  async discover() {
    const candidates=[...this.explicitRoots];
    if(process.env.RAIDINFO_TARKOV_LOGS)candidates.unshift(process.env.RAIDINFO_TARKOV_LOGS);
    if(process.platform==='win32'&&!this.explicitRoots.length&&!process.env.RAIDINFO_TARKOV_LOGS) {
      for(const key of ['HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EscapeFromTarkov','HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EscapeFromTarkov'])try{
        const {stdout}=await exec('reg.exe',['query',key,'/v','InstallLocation'],{windowsHide:true,timeout:3000});const location=stdout.match(/InstallLocation\s+REG_SZ\s+(.+)/)?.[1]?.trim();if(location)candidates.push(path.join(location,'Logs'));
      }catch{}
      for(const drive of ['C','D','E','F'])for(const folder of ['Battlestate Games/Escape from Tarkov','Games/Escape from Tarkov','Program Files (x86)/Steam/steamapps/common/Escape from Tarkov'])candidates.push(`${drive}:/${folder}/Logs`);
    }
    this.logRoots=[];for(const candidate of [...new Set(candidates.map(c=>path.resolve(c)))])try{if((await stat(candidate)).isDirectory())this.logRoots.push(candidate);}catch{}
    if(!this.screenshots){
      let documents=path.join(os.homedir(),'Documents');
      if(process.platform==='win32')try{
        const {stdout}=await exec('reg.exe',['query','HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders','/v','Personal'],{windowsHide:true,timeout:3000});
        const value=stdout.match(/Personal\s+REG_(?:EXPAND_)?SZ\s+(.+)/)?.[1]?.trim();
        if(value){const expanded=value.replace(/%([^%]+)%/g,(_,key)=>process.env[key]||'%'+key+'%');if(path.isAbsolute(expanded)&&!/%[^%]+%/.test(expanded))documents=expanded;}
      }catch{}
      this.screenshots=path.join(documents,'Escape from Tarkov','Screenshots');
    }
    this.autoShot.directory=this.screenshots;
    this.status.logRoot=this.logRoots[0]||null;
  }
  async checkFolders(){
    await this.discover();
    const roots=this.logRoots.length?this.logRoots:[...this.explicitRoots,...(process.env.RAIDINFO_TARKOV_LOGS?[process.env.RAIDINFO_TARKOV_LOGS]:[])];
    return checkGameFolders({logRoots:[...new Set(roots.map(dir=>path.resolve(dir)))],screenshots:this.screenshots});
  }
  async cachedRead(file) {
    const info=await stat(file);if(info.size>32*1024*1024){this.status.warnings=['Один из логов превышает 32 МБ и пропущен'];return null;}
    const before=this.cache.get(file);if(before?.size===info.size&&before.mtime===info.mtimeMs)return before.text;
    const text=await readFile(file,'utf8');this.cache.set(file,{size:info.size,mtime:info.mtimeMs,text});return text;
  }
  async tick() {
    if(this.busy||this.stopped||!this.enabled)return;this.busy=true;
    try {
      if(!this.logRoots.length){await this.discover();this.status.state='game-not-found';return;}
      const sessions=[];
      for(const root of this.logRoots)for(const dir of await readdir(root,{withFileTypes:true}))if(dir.isDirectory()&&/^log_/.test(dir.name))sessions.push({root,dir:path.join(root,dir.name),name:dir.name});
      sessions.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
      const events=[];let newest=null;
      for(const session of sessions) {
        const files=await readdir(session.dir);const applications=files.filter(f=>/application.*\.log$/i.test(f)).sort();let app='';
        for(const f of applications)app+=(await this.cachedRead(path.join(session.dir,f)))||'';
        const timeline=contextTimeline(app);const current=timeline.filter(t=>t.profileId&&t.mode).at(-1);
        if(current&&(!newest||current.at>=newest.at))newest={...current,session:session.name,root:session.root,app};
        for(const file of files.filter(f=>/(?:push-notifications|notifications).*\.log$/i.test(f))) {
          const text=await this.cachedRead(path.join(session.dir,file));if(text)events.push(...notifications(text,timeline));
        }
      }
      for(const event of events.sort((a,b)=>a.at.localeCompare(b.at)))if(applyObservedEvent(this.store,event)){this.changed=true;this.status.lastEvent=event.at;}
      if(newest) {
        const key=hash(newest.profileId+':'+newest.mode).slice(0,24);
        this.store.accounts[key]??={key,mode:newest.mode,tasks:{},objectives:{},complete:false};
        const next={key,mode:newest.mode,session:newest.session};if(!this.store.current||['key','mode','session'].some(k=>next[k]!==this.store.current[k])){this.store.current=next;this.changed=true;}
        this.status.session=newest.session;this.status.logRoot=newest.root;
        const raid=raidContext(newest.app);const location=raid.location||this.maps.find(m=>m.scenePath===raid.scene)?.nameId||null;
        if(this.store.current.raidStartedAt!==raid.startedAt||location!==this.store.current.location){
          delete this.store.current.position;delete this.store.current.manualPosition;
          this.store.current.raidStartedAt=raid.startedAt;this.store.current.location=location;this.changed=true;
        }
        if(raid.active!==this.store.current.raidActive){this.store.current.raidActive=raid.active;this.changed=true;}
        this.status.state='watching';
        await this.captureTick();
        const context=this.autoShot.contextKey(this.store.current);
        if(raid.active&&(!this.screenshotWatcher||this.screenshotContext!==context||Date.now()-this.screenshotScanAt>=15000)){
          this.screenshotScanAt=Date.now();this.screenshotContext=context;
          await this.readScreenshots();
        }
      }
      this.status.state=newest?'watching':'waiting-profile';this.status.lastScan=new Date().toISOString();this.status.error=null;
      if(this.changed){await this.persist();this.changed=false;}
    }catch(e){this.status.state='error';this.status.error='Не удалось прочитать локальные данные: '+e.message;}finally{this.busy=false;this.watchScreenshots();}
  }
  async captureTick(){
    if(this.stopped||this.captureBusy)return;this.captureBusy=true;
    try{
      const current=this.store.current,request=this.questCapture;
      if(request&&(!this.canWatchQuestNotices()||request.context!==this.autoShot.contextKey(current)))this.finishQuestCapture(request,null);
      if(!this.enabled||!current)return;
      const forced=request&&this.questCapture===request&&!request.started&&!this.autoShot.pending;
      if(forced)request.started=true;
      const wasCapturing=this.autoShot.enabled;
      try{await this.autoShot.step({...current},async(position,context,quest)=>{
        if(this.autoShot.contextKey(context)!==this.autoShot.contextKey(this.store.current))return false;
        const saved=await this.savePosition(this.store.current,position);
        if(quest===request&&request)this.finishQuestCapture(request,saved?position:null);
        return saved;
      },forced?request:false);}catch(e){if(!forced)this.autoShot.fail('capture-error','Автоскриншоты остановлены: '+e.message);}
      if(request?.started&&!this.autoShot.pending)this.finishQuestCapture(request,null);
      if(wasCapturing&&!this.autoShot.enabled){this.saveSettings();await this.persist();}
    }finally{
      this.captureBusy=false;clearTimeout(this.captureTimer);this.captureTimer=null;
      if(!this.stopped&&this.enabled&&(this.autoShot.enabled||this.autoShot.pending||this.questCapture)){
        const delay=this.autoShot.pending?500:this.questCapture?50:!this.store.current?.raidActive||!this.store.current?.location?2000:Math.max(50,this.autoShot.nextDue-Date.now());
        this.captureTimer=setTimeout(()=>this.captureTick(),delay);this.captureTimer.unref();
      }
    }
  }
  canWatchQuestNotices(){
    return !this.stopped&&this.enabled&&this.questNoticeEnabled&&this.status.state==='watching'&&
      this.store.current?.raidActive&&!!this.store.current.location;
  }
  captureQuestPosition(){
    if(!this.canWatchQuestNotices()||!this.screenshots)return Promise.resolve(null);
    if(this.questCapture)return this.questCapture.promise;
    const request={context:this.autoShot.contextKey(this.store.current),started:false};
    request.promise=new Promise(resolve=>{request.resolve=resolve;});
    request.timeout=setTimeout(()=>this.finishQuestCapture(request,null),23000);
    request.timeout.unref();
    this.questCapture=request;
    void this.captureTick();
    return request.promise;
  }
  finishQuestCapture(request,position){
    if(this.questCapture!==request)return;
    this.questCapture=null;
    clearTimeout(request.timeout);
    request.resolve(position);
  }
  watchScreenshots() {
    if(this.screenshotWatcher||!this.enabled||this.stopped||!this.screenshots)return;
    try {
      const watcher=watch(this.screenshots,{persistent:false},(_,name)=>{
        if(!name){this.screenshotScanAt=0;return;}
        if(path.basename(name)!==name||!/\.png$/i.test(name)||!parseScreenshotName(name))return;
        if(!this.store.current?.raidActive){this.screenshotScanAt=0;return;}
        this.screenshotNames.add(name);
        clearTimeout(this.screenshotTimer);
        this.screenshotTimer=setTimeout(()=>{
          const names=[...this.screenshotNames];
          this.screenshotNames.clear();
          void this.readScreenshots(names).catch(()=>{this.screenshotScanAt=0;});
        },75);
        this.screenshotTimer.unref();
      });
      this.screenshotWatcher=watcher;
      watcher.on('error',()=>watcher.close());
      watcher.on('close',()=>{if(this.screenshotWatcher===watcher)this.screenshotWatcher=null;});
    }catch{}
  }
  closeScreenshotWatcher() {
    this.screenshotWatcher?.close();this.screenshotWatcher=null;
    clearTimeout(this.screenshotTimer);this.screenshotNames.clear();
    this.screenshotScanAt=0;
  }
  async readScreenshots(names) {
    const current=this.store.current;
    if(this.stopped||!this.enabled||!current?.raidActive||!Number.isFinite(current.raidStartedAt))return;
    if(this.autoShot.pending||this.captureBusy&&this.autoShot.enabled){this.screenshotScanAt=0;return;}
    const context=this.autoShot.contextKey(current);
    const sessionStart=current.session.match(/log_(\d{4})\.(\d{2})\.(\d{2})_(\d{1,2})-(\d{2})-(\d{2})/);
    const started=sessionStart?new Date(`${sessionStart[1]}-${sessionStart[2]}-${sessionStart[3]}T${sessionStart[4].padStart(2,'0')}:${sessionStart[5]}:${sessionStart[6]}`).getTime():Date.now();
    const earliest=Math.max(started,current.raidStartedAt);
    if(!names)try{names=await readdir(this.screenshots);}catch{return;}
    let latest;
    for(const name of names){
      if(!/\.png$/i.test(name))continue;
      const position=parseScreenshotName(name);if(!position)continue;
      try{
        const info=await stat(path.join(this.screenshots,name));
        if(info.isFile()&&info.size>0&&info.mtimeMs>=earliest&&info.mtimeMs>(latest?.timestamp??current.position?.timestamp??0)){
          latest={...position,timestamp:info.mtimeMs};
        }
      }catch{} // A file may disappear while the game or the automatic capture is finishing.
    }
    if(!latest||this.stopped||!this.enabled||this.store.current!==current||!current.raidActive||this.autoShot.contextKey(current)!==context)return;
    if(this.autoShot.pending||this.captureBusy&&this.autoShot.enabled){this.screenshotScanAt=0;return;}
    await this.savePosition(current,latest,true);
  }
  async savePosition(current,position,manual=false) {
    if(position.timestamp<=(current.position?.timestamp||0)){
      // The automatic capture may remove a file only after the newest position is saved.
      await this.persist();
      return true;
    }
    current.position=position;
    if(manual)current.manualPosition=position;
    try{await this.persist();}catch(e){this.changed=true;throw e;}
    if(this.enabled&&!this.stopped&&current.raidActive&&this.store.current===current&&current.position===position)this.onPosition?.();
    return true;
  }
  async screenshotCommand(check=false){
    if(process.platform!=='win32')return {state:'unsupported',detail:'Автоскриншоты доступны в Windows'};
    const source=await readFile(path.join(this.root,'integration/take-game-screenshot.ps1'),'utf8');
    const key=validateScreenshotKey(this.autoShot.screenshotKey);
    const command=`& {\n${source}\n} -ScreenshotKey '${key}'${check?' -Check':''}`;
    try{
      const {stdout}=await exec('powershell.exe',['-NoProfile','-STA','-Command',command],{windowsHide:true,timeout:check?30000:10000,maxBuffer:256*1024});
      return JSON.parse(stdout.replace(/^\uFEFF/,''));
    }catch(e){throw new Error(e.killed?'Windows не ответила вовремя. Повторите проверку.':'Не удалось запустить помощник EFT. Повторите проверку или перезапустите RaidInfo.');}
  }
  async triggerScreenshot(){return this.screenshotCommand(false);}
  saveSettings(){this.store.settings={setupCompleted:this.setupCompleted,enabled:this.enabled,autoScreenshotEnabled:this.autoShot.enabled,screenshotKey:this.autoShot.screenshotKey,screenshotInterval:this.autoShot.screenshotInterval,questNoticeEnabled:this.questNoticeEnabled};}
  async persist() {
    const file=path.join(this.privateDir,'game-sync.json'),json=JSON.stringify(this.store);
    const operation=this.saveQueue.then(async()=>{await writeFile(file+'.tmp',json);await rename(file+'.tmp',file);});
    this.saveQueue=operation.catch(()=>{});return operation;
  }
  snapshot(){const c=this.store.current,p=c?this.store.accounts[c.key]:null;return {setupCompleted:this.setupCompleted,enabled:this.enabled,...this.status,current:c,profile:p,autoScreenshot:this.autoShot.snapshot(),questNoticeEnabled:this.questNoticeEnabled,coverage:{quests:'observed-events',objectives:'manual',fullProfile:false}};}
  async configure(settings){
    if(settings.setupCompleted!==undefined&&typeof settings.setupCompleted!=='boolean')throw new RangeError('Некорректный статус первоначальной настройки');
    if(settings.questNoticeEnabled!==undefined&&typeof settings.questNoticeEnabled!=='boolean')throw new RangeError('Некорректная настройка уведомлений EFT');
    this.autoShot.configure(settings);
    if(typeof settings.questNoticeEnabled==='boolean')this.questNoticeEnabled=settings.questNoticeEnabled;
    let keyVerified=false;
    if(settings.autoScreenshotEnabled===true||settings.screenshotKey!==undefined||settings.setupCompleted===true){
      try{const check=await this.screenshotCommand(true);this.autoShot.hotkey=check.bindingKey||null;keyVerified=check.state==='checked'&&check.supportedBinding===true;
        if(check.state!=='checked'||!check.supportedBinding)this.autoShot.fail('unsupported-binding',check.detail||'Выберите клавишу, назначенную для скриншота в EFT');
      }catch(e){this.autoShot.fail('input-error','Не удалось проверить игровую клавишу: '+e.message);}
    }
    if(settings.setupCompleted===true&&keyVerified)this.setupCompleted=true;
    const {enabled}=settings;if(typeof enabled==='boolean'){this.enabled=enabled;if(enabled)this.watchScreenshots();else this.closeScreenshotWatcher();}
    this.saveSettings();await this.persist();await this.captureTick();return {...this.snapshot(),...(settings.setupCompleted===true?{setupKeyVerified:keyVerified}:{})};
  }
  stop(){this.stopped=true;if(this.questCapture)this.finishQuestCapture(this.questCapture,null);clearInterval(this.timer);clearTimeout(this.captureTimer);this.closeScreenshotWatcher();}
}

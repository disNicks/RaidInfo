import {readdir,stat,lstat,realpath,open,unlink} from 'node:fs/promises';
import path from 'node:path';
import {parseScreenshotName} from '../public/core.mjs';
import {validateScreenshotKey} from '../public/screenshot-keys.mjs';
import {DEFAULT_SCREENSHOT_INTERVAL,SCREENSHOT_INTERVALS,validateScreenshotInterval} from '../public/screenshot-intervals.mjs';

export function raidContext(text) {
  let active=false,location=null,scene=null,startedAt=null;
  for(const line of text.split(/\r?\n/)) {
    if(/(?:Session mode:|PrepareSelectedProfileLocally|CompleteSelectedProfile|TRACE-NetworkGameMatching|application\|GameStarting\b)/i.test(line))active=false;
    if(/application\|GameStarted\b/i.test(line)){active=true;const at=line.match(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?/)?.[0];startedAt=at?new Date(at.replace(' ','T')).getTime():null;}
    if(/(?:GameStopped|GameEnded|GameSessionEnd|ApplicationQuit|OnGameEnded|BackToMenu)/i.test(line))active=false;
    const map=line.match(/Location:\s*([\w-]+)/)?.[1];if(map)location=map;
    const preset=line.match(/scene preset path:(maps\/[\w_]+\.bundle)/)?.[1];if(preset)scene=preset;
  }
  return {active,location,scene,startedAt};
}

export class AutoScreenshot {
  constructor({directory,trigger,now=Date.now,random=Math.random,removeFile=unlink,retryWait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}) {
    this.directory=directory;this.trigger=trigger;this.now=now;this.random=random;this.enabled=false;this.intervalSeconds=null;this.screenshotKey='auto';
    this.screenshotInterval=DEFAULT_SCREENSHOT_INTERVAL;
    this.pending=null;this.nextDue=0;this.state='disabled';this.detail=null;this.lastCapture=null;this.lastDeleted=null;this.hotkey=null;
    this.removeFile=removeFile;this.retryWait=retryWait;
  }
  configure({autoScreenshotEnabled,screenshotKey,screenshotInterval}={}) {
    if(screenshotKey!==undefined)validateScreenshotKey(screenshotKey);
    if(screenshotInterval!==undefined)validateScreenshotInterval(screenshotInterval);
    const keyChanged=screenshotKey!==undefined&&screenshotKey!==this.screenshotKey;
    const intervalChanged=screenshotInterval!==undefined&&screenshotInterval!==this.screenshotInterval;
    const wasEnabled=this.enabled;
    if(intervalChanged)this.screenshotInterval=screenshotInterval;
    if(keyChanged){this.screenshotKey=screenshotKey;this.hotkey=null;this.detail=null;}
    if(typeof autoScreenshotEnabled==='boolean'){
      if(autoScreenshotEnabled&&!wasEnabled)this.detail=null;
      this.enabled=autoScreenshotEnabled;
      if(!this.enabled&&!this.pending)this.state='disabled';
    }
    if(this.enabled&&(!wasEnabled||keyChanged||intervalChanged))this.schedule();
    if(keyChanged&&!this.pending)this.state=this.enabled?'scheduled':'disabled';
  }
  schedule(){
    const [min,max]=SCREENSHOT_INTERVALS[this.screenshotInterval];
    this.intervalSeconds=min+Math.min(max-min,Math.max(0,Math.floor(this.random()*(max-min+1))));
    this.nextDue=this.now()+this.intervalSeconds*1000;
  }
  contextKey(context){return [context?.key,context?.session,context?.location,context?.raidStartedAt].join(':');}
  async entries() {
    try{return (await readdir(this.directory,{withFileTypes:true})).filter(e=>e.isFile()&&/\.png$/i.test(e.name)).map(e=>e.name);}catch(e){if(e.code==='ENOENT')return [];throw e;}
  }
  fail(state,detail){
    if(this.pending?.quest){this.pending=null;this.state=this.enabled?'scheduled':'disabled';return;}
    this.state=state;this.detail=detail;this.enabled=false;this.pending=null;
  }
  async step(context,consume,quest=false) {
    if(this.pending){await this.collect(context,consume);return;}
    if(!this.enabled&&!quest){this.state=this.detail?this.state:'disabled';return;}
    if(!context?.raidActive||!context.location){this.state='waiting-raid';return;}
    if(!quest&&this.now()<this.nextDue){if(!['waiting-game','modifiers-held','focus-changed'].includes(this.state))this.state='scheduled';return;}
    const before=new Set(await this.entries());const requestedAt=this.now();
    let result;
    try{result=await this.trigger();}catch(e){if(!quest)this.fail('input-error','Не удалось вызвать игровой скриншот: '+e.message);return;}
    if(result.bindingKey)this.hotkey=result.bindingKey;
    if(result.state==='requested'){
      this.pending={before,requestedAt,key:this.contextKey(context),candidate:null,quest};this.state='waiting-file';this.detail=null;
      this.lastCapture=new Date(requestedAt).toISOString();if(this.enabled)this.schedule();
    }else if(quest){return;
    }else if(['waiting-game','modifiers-held','focus-changed'].includes(result.state)){
      this.state=result.state;this.nextDue=this.now()+2000;
    }else this.fail(result.state||'input-error',result.detail||'Игра не приняла команду скриншота');
  }
  async collect(context,consume) {
    const pending=this.pending;
    if(pending.key!==this.contextKey(context)){
      this.pending=null;this.state='context-changed';this.detail='Профиль или карта сменились; снимки оставлены на диске';return;
    }
    const candidates=[];
    for(const name of await this.entries()) {
      if(pending.before.has(name))continue;
      const position=parseScreenshotName(name);if(!position)continue;
      const file=path.resolve(this.directory,name),info=await lstat(file);
      if(!info.isFile()||info.isSymbolicLink()||info.birthtimeMs<pending.requestedAt-100||info.birthtimeMs>pending.requestedAt+12000)continue;
      candidates.push({file,name,position,size:info.size,mtime:info.mtimeMs,birth:info.birthtimeMs});
    }
    if(candidates.length>1){this.fail('ambiguous','Появилось несколько снимков. Они сохранены; автоматические скриншоты приостановлены');return;}
    const candidate=candidates[0];
    if(!candidate){if(this.now()-pending.requestedAt>12000)this.fail('no-file','Не найден игровой PNG с координатами. Автоматические скриншоты остановлены');return;}
    if(this.now()-pending.requestedAt>20000){this.fail('file-timeout','Снимок не удалось обработать вовремя; файл оставлен на диске');return;}
    if(!pending.candidate||pending.candidate.name!==candidate.name||pending.candidate.size!==candidate.size||pending.candidate.mtime!==candidate.mtime){pending.candidate={...candidate,stableSince:this.now()};return;}
    if(this.now()-pending.candidate.stableSince<500)return;
    if(candidate.size<8){this.fail('invalid-file','Игровой снимок не завершён; файл сохранён');return;}
    const handle=await open(candidate.file,'r');const signature=Buffer.alloc(8);
    try{await handle.read(signature,0,8,0);}finally{await handle.close();}
    if(!signature.equals(Buffer.from([137,80,78,71,13,10,26,10]))){this.fail('invalid-file','Новый файл не является PNG; он оставлен на диске');return;}
    try {
      const accepted=await consume({...candidate.position,timestamp:candidate.mtime},context,pending.quest);
      if(accepted!==true){this.fail('not-saved','Координаты не сохранены; снимок оставлен на диске');return;}
      if(!await this.deleteCaptured(candidate)){
        this.pending=null;this.state=this.enabled?'cleanup-warning':'disabled';
        this.detail='Позиция сохранена. Windows не разрешила удалить снимок; файл оставлен на диске. '+(this.enabled?'Автоскриншоты продолжаются.':'Автоскриншоты выключены.');return;
      }
      this.lastDeleted=new Date(this.now()).toISOString();this.pending=null;this.state=this.enabled?'scheduled':'disabled';this.detail=null;
    }catch(e){this.fail('cleanup-error','Снимок оставлен на диске: '+e.message);}
  }
  async deleteCaptured(candidate){
    for(let attempt=0;attempt<4;attempt++){
      // Recheck ownership and identity before every attempt, including retries after a file lock.
      const root=await realpath(this.directory),resolved=await realpath(candidate.file);
      if(path.dirname(resolved).toLowerCase()!==root.toLowerCase())throw new Error('Путь снимка изменился');
      const latest=await lstat(candidate.file);
      if(!latest.isFile()||latest.isSymbolicLink()||latest.size!==candidate.size||latest.mtimeMs!==candidate.mtime||latest.birthtimeMs!==candidate.birth)throw new Error('Файл изменился после чтения');
      try{await this.removeFile(candidate.file);return true;}
      catch(e){
        if(!['EPERM','EACCES','EBUSY'].includes(e.code))throw e;
        if(attempt===3)return false;
        await this.retryWait(500*2**attempt);
      }
    }
  }
  snapshot(){return {enabled:this.enabled,intervalMode:'random',screenshotInterval:this.screenshotInterval,minIntervalSeconds:SCREENSHOT_INTERVALS[this.screenshotInterval][0],maxIntervalSeconds:SCREENSHOT_INTERVALS[this.screenshotInterval][1],intervalSeconds:this.intervalSeconds,screenshotKey:this.screenshotKey,hotkey:this.hotkey,state:this.state,detail:this.detail,lastCapture:this.lastCapture,lastDeleted:this.lastDeleted,nextInSeconds:this.enabled?Math.max(0,Math.ceil((this.nextDue-this.now())/1000)):null};}
}

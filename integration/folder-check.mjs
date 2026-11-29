import {stat,readdir,open} from 'node:fs/promises';
import path from 'node:path';

export async function inspectFolder(directory,kind){
  const result={path:directory,kind,exists:false,readable:false,state:'missing',files:0,sessions:0,questLogs:0};
  try{
    const info=await stat(directory);result.exists=true;
    if(!info.isDirectory())return {...result,state:'not-directory'};
    const entries=await readdir(directory,{withFileTypes:true});result.readable=true;result.state='found';
    if(kind==='screenshots'){result.files=entries.filter(e=>e.isFile()&&/\.png$/i.test(e.name)).length;return result;}
    const sessions=entries.filter(e=>e.isDirectory()&&/^log_/.test(e.name)).sort((a,b)=>b.name.localeCompare(a.name));result.sessions=sessions.length;
    const directories=[directory,...sessions.slice(0,1000).map(e=>path.join(directory,e.name))];
    let latestQuestLog=null;
    for(const dir of directories){
      let names;try{names=await readdir(dir,{withFileTypes:true});}catch{result.scanIncomplete=true;continue;}
      for(const entry of names)if(entry.isFile()&&/\.log$/i.test(entry.name)){
        result.files++;
        if(/(?:push-notifications|notifications).*\.log$/i.test(entry.name)){result.questLogs++;latestQuestLog??=path.join(dir,entry.name);}
      }
    }
    if(latestQuestLog){try{const handle=await open(latestQuestLog,'r');await handle.close();result.questLogReadable=true;}catch{result.questLogReadable=false;}}
    return result;
  }catch(e){return {...result,state:e.code==='ENOENT'?'missing':'unreadable',readable:false};}
}

export async function checkGameFolders({logRoots,screenshots}){
  const [logs,screen]=await Promise.all([
    Promise.all(logRoots.map(dir=>inspectFolder(dir,'logs'))),
    inspectFolder(screenshots,'screenshots')
  ]);
  return {checkedAt:new Date().toISOString(),ready:logs.some(dir=>dir.state==='found')&&screen.state==='found',logs,screenshots:screen};
}

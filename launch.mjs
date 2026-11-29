import http from 'node:http';
import {spawn} from 'node:child_process';
import {existsSync,mkdirSync,appendFileSync,openSync,closeSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=path.dirname(fileURLToPath(import.meta.url));
const port=Number(process.env.PORT||4317),url=`http://127.0.0.1:${port}/`;
const noOpen=process.argv.includes('--no-open');
const background=process.argv.includes('--background');
let child=null,logFile=null;
function log(message){console.log(message);if(logFile)try{appendFileSync(logFile,new Date().toISOString()+' '+message+'\n');}catch{}}
function probe(){return new Promise(resolve=>{
  const request=http.get(url+'api/sync',{timeout:1000},response=>{let body='';response.setEncoding('utf8');response.on('data',chunk=>{body+=chunk;if(body.length>256*1024)response.destroy();});response.on('end',()=>{try{const data=JSON.parse(body);resolve(response.statusCode===200&&data.coverage?'ready':'occupied');}catch{resolve('occupied');}});response.on('error',()=>resolve('occupied'));});
  request.on('timeout',()=>request.destroy());request.on('error',e=>resolve(e.code==='ECONNREFUSED'?'absent':'occupied'));
});}
function openBrowser(){
  log('Open RaidInfo in your browser: '+url);
  if(noOpen||process.platform!=='win32')return Promise.resolve();
  return new Promise(resolve=>{
    // Pass start's empty window title explicitly; keep the complete cmd command intact.
    const opener=spawn(process.env.ComSpec||'cmd.exe',['/d','/s','/c',`start "" "${url}"`],{windowsHide:true,windowsVerbatimArguments:true,stdio:'ignore'});
    opener.once('error',e=>{log('Browser could not open: '+e.message+'. Open the address above manually.');resolve();});
    opener.once('exit',code=>{if(code)log('Browser returned code '+code+'. Open the address above manually.');resolve();});
  });
}
async function main(){
  if(Number(process.versions.node.split('.')[0])<22)throw new Error('Node.js 22 or newer is required. Use the runtime folder included in the ZIP.');
  for(const file of ['server.mjs','public/index.html','integration/game-sync.mjs'])if(!existsSync(path.join(root,file)))throw new Error('Incomplete folder: '+file+' is missing. Extract the whole RaidInfo folder from the ZIP first.');
  try{mkdirSync(path.join(root,'.local'),{recursive:true});logFile=path.join(root,'.local/startup.log');}catch{throw new Error('Cannot write in the RaidInfo folder. Extract it to a writable folder first.');}
  log('RaidInfo launcher | '+process.version+' | '+process.arch+' | '+root);
  const initial=await probe();
  if(initial==='ready'){log('RaidInfo is already running. Reusing the existing server.');await openBrowser();return;}
  if(initial==='occupied')throw new Error('Port '+port+' is occupied or unavailable. Close the other application, or choose another PORT.');
  log('Starting local server...');
  const output=background?openSync(path.join(root,'.local/background.log'),'a'):null;
  try {
    child=spawn(process.execPath,[path.join(root,'server.mjs'),'--no-open'],{
      cwd:root,env:process.env,windowsHide:true,detached:background,
      stdio:background?['ignore',output,output]:['ignore','pipe','pipe'],
    });
  } finally { if(output!==null)closeSync(output); }
  let spawnError=null;child.once('error',e=>{spawnError=e;});
  if(!background)for(const stream of [child.stdout,child.stderr])stream.on('data',data=>{process.stdout.write(data);try{appendFileSync(logFile,data);}catch{}});
  const exited=new Promise(resolve=>{child.once('exit',(code,signal)=>resolve({code,signal}));child.once('error',()=>resolve({code:1}));});
  const until=Date.now()+30000;
  while(Date.now()<until){
    if(spawnError)throw spawnError;
    if(child.exitCode!==null)throw new Error('Server stopped with code '+child.exitCode+'. See .local/startup.log.');
    if(await probe()==='ready'){
      if(background){log('RaidInfo is ready in the background. Use the tray icon to exit.');child.unref();child=null;await openBrowser();return;}
      log('RaidInfo is ready. Keep this window open. Ctrl+C stops the server.');await openBrowser();const result=await exited;if(result.code)throw new Error('Server stopped with code '+result.code+'. See .local/startup.log.');return;
    }
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  throw new Error('Server did not become ready within 30 seconds. See .local/startup.log.');
}
process.once('SIGINT',()=>{if(child)child.kill();process.exit(0);});
process.once('SIGTERM',()=>{if(child)child.kill();process.exit(0);});
main().catch(e=>{if(child)child.kill();log('START ERROR: '+e.message);log('Address: '+url);process.exitCode=1;});

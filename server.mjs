import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import packageInfo from './package.json' with {type:'json'};
import {GameSync} from './integration/game-sync.mjs';
import {RoomRelay,RoomError,ROOM_PREFIX} from './integration/room-relay.mjs';
import {TeamSync} from './integration/team-sync.mjs';
import {OverlayBridge} from './integration/overlay-bridge.mjs';
const root=path.join(import.meta.dirname,'public');
const port=Number(process.env.PORT||4317);
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.ico':'image/x-icon','.webp':'image/webp'};
const positionClients=new Set();
function notifyPosition(){
  for(const client of positionClients)if(!client.writableEnded&&!client.writableNeedDrain)client.write('event: position\ndata: {}\n\n');
}
const sync=new GameSync({root:import.meta.dirname,onPosition:()=>{team.publishPosition();notifyPosition();}});
const relay=new RoomRelay();
const team=new TeamSync({getGame:()=>sync.snapshot(),defaultUrl:process.env.RAIDINFO_TEAM_SERVER||'https://82.148.240.225',raidInterval:1500,onPosition:notifyPosition});
const hosts=new Set([`127.0.0.1:${port}`,`localhost:${port}`]);
async function questSnapshot(rescan){
  if(!sync.enabled||sync.status.state!=='watching'||!sync.store.current?.raidActive)return null;
  if(rescan)await sync.readScreenshots();
  const snapshot=sync.snapshot();
  return snapshot.current?.raidActive?snapshot:null;
}
const overlay = new OverlayBridge({directory:path.join(import.meta.dirname,'integration'), hosts:new Set([...hosts].map(host=>'http://'+host)),port,getQuestSnapshot:questSnapshot,isManualQuestMode:()=>!sync.questNoticeEnabled,questWatchKey:()=>sync.canWatchQuestNotices()?sync.autoShot.contextKey(sync.store.current):null,captureQuest:()=>sync.captureQuestPosition(),onQuit:()=>{
  sync.stop();team.stop();overlay.stop();server.close();server.closeAllConnections();
  setTimeout(()=>process.exit(0),250).unref();
}});
function openApp(){if(!process.argv.includes('--no-open')&&process.platform==='win32'){const url=`http://127.0.0.1:${port}`;console.log(`Opening RaidInfo: ${url}`);const child=spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true,stdio:'ignore'});child.on('error',e=>console.error(`Open ${url} in your browser. Browser launch failed: ${e.message}`));child.unref();}}
const server=http.createServer(async(req,res)=>{
  try{
    if(!hosts.has(req.headers.host)){res.writeHead(403).end();return;}
    if(req.headers['sec-fetch-site']==='cross-site'){res.writeHead(403).end();return;}
    if(req.url.startsWith('/api/overlay/')){await overlay.handle(req,res,new URL(req.url,'http://localhost'));return;}
    if(req.url.startsWith(ROOM_PREFIX+'/')){await relay.handle(req,res);return;}
    if(req.url==='/api/team/quests'){
      if(req.method!=='POST'||req.headers['x-raidinfo']!=='1'||!['http://127.0.0.1:'+port,'http://localhost:'+port].includes(req.headers.origin)){res.writeHead(403).end();return;}
      let body='',size=0;for await(const chunk of req){size+=chunk.length;if(size>262144){res.writeHead(413).end();return;}body+=chunk;}
      try{const result=await team.setQuests(JSON.parse(body).quests);res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(result));}
      catch(e){res.writeHead(400,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify({error:e.message||'Некорректные задания команды'}));}return;
    }
    if(req.url==='/api/team/marks'){
      if(req.method!=='POST'||req.headers['x-raidinfo']!=='1'||!['http://127.0.0.1:'+port,'http://localhost:'+port].includes(req.headers.origin)){res.writeHead(403).end();return;}
      let body='',size=0;for await(const chunk of req){size+=chunk.length;if(size>65536){res.writeHead(413).end();return;}body+=chunk;}
      try{const result=await team.setMarks(JSON.parse(body).marks);res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(result));}
      catch(e){res.writeHead(400,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify({error:e.message||'Некорректные метки'}));}return;
    }
    if(req.url==='/api/team/action'){
      if(req.method!=='POST'||req.headers['x-raidinfo']!=='1'||!['http://127.0.0.1:'+port,'http://localhost:'+port].includes(req.headers.origin)){res.writeHead(403).end();return;}
      let body='',size=0;for await(const chunk of req){size+=chunk.length;if(size>2048){res.writeHead(413).end();return;}body+=chunk;}
      try{const settings=JSON.parse(body);if(!['create','join','leave'].includes(settings?.action))throw new RoomError(400,'Неизвестное действие');
        const result=settings.action==='leave'?await team.leave():await team.connect(settings);
        res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(result));
      }catch(e){res.writeHead(e instanceof RoomError?e.status:400,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify({error:e instanceof RoomError?e.message:'Некорректный запрос'}));}return;
    }
    if(req.url==='/api/sync/folders'){
      if(req.method!=='GET'){res.writeHead(405).end();return;}
      try{const result=await sync.checkFolders();res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(JSON.stringify(result));}
      catch{res.writeHead(500,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify({error:'Не удалось проверить папки EFT'}));}return;
    }
    if(req.url==='/api/sync/events'){
      if(req.method!=='GET'){res.writeHead(405).end();return;}
      if(req.headers.origin&&req.headers.origin!=='http://'+req.headers.host){res.writeHead(403).end();return;}
      if(positionClients.size>=12){res.writeHead(429).end();return;}
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.write(': connected\n\n');
      positionClients.add(res);
      res.on('close',()=>positionClients.delete(res));
      return;
    }
    if(req.url==='/api/sync'){
      if(req.method!=='GET'){res.writeHead(405).end();return;}
      res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(JSON.stringify({...sync.snapshot(),team:team.snapshot(),appVersion:packageInfo.version}));return;
    }
    if(req.url==='/api/sync/config'){
      if(req.method!=='POST'||req.headers['x-raidinfo']!=='1'||!['http://127.0.0.1:'+port,'http://localhost:'+port].includes(req.headers.origin)){res.writeHead(403).end();return;}
      let body='';for await(const chunk of req){body+=chunk;if(body.length>2048){res.writeHead(413).end();return;}}
      const result=await sync.configure(JSON.parse(body));overlay.refreshQuestWatcher();res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(result));return;
    }
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405).end();return;}
    const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const file=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
    if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
    const info=await stat(file);if(!info.isFile()){res.writeHead(404).end();return;}
    res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"});
    res.end(req.method==='HEAD'?undefined:await readFile(file));
  }catch{res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'}).end('Файл не найден');}
});
server.on('close',()=>{sync.stop();team.stop();overlay.stop();});
server.on('error',async e=>{sync.stop();if(e.code==='EADDRINUSE'){
  if(!process.argv.includes('--no-open'))try{const r=await fetch(`http://127.0.0.1:${port}/api/sync`);if(r.ok&&(await r.json()).coverage){openApp();return;}}catch{}
  console.error(`Port ${port} is busy. Open http://127.0.0.1:${port} or choose PORT.`);
}else console.error(e);process.exitCode=1;});
server.listen(port,'127.0.0.1',async()=>{
  if(process.platform==='win32')overlay.start();
  try{await sync.start();}catch(e){sync.status.state='error';sync.status.error='Не удалось запустить синхронизацию: '+e.message;}
  const url=`http://127.0.0.1:${port}`;console.log(`RaidInfo ready: ${url}\nCtrl+C to stop. Quest logs stay local. Team sharing starts only after joining a room.`);
  openApp();
});

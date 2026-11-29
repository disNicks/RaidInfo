import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {randomUUID} from 'node:crypto';
import path from 'node:path';

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const MAX_FRAME_BYTES = 3 * 1024 * 1024;

export class OverlayBridge {
  constructor({directory, hosts, port=4317, onQuit, getQuestSnapshot, questWatchKey, captureQuest, isManualQuestMode}) {
    this.directory = directory;
    this.hosts = hosts;
    this.clients = new Map();
    this.frames = new Map();
    this.port = port;
    this.onQuit = onQuit;
    this.getQuestSnapshot = getQuestSnapshot;
    this.questWatchKey = questWatchKey;
    this.captureQuest = captureQuest;
    this.isManualQuestMode = isManualQuestMode;
    this.questToastTokens = new Map();
    this.questRequest = null;
  }

  send(client, event, data = {}) {
    const response = this.clients.get(client);
    if (response && !response.writableEnded && !response.writableNeedDrain) {
      response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  }

  select(client) {
    if (this.active === client) return;
    this.send(this.active, 'inactive');
    this.active = client;
    this.pending = null;
    this.questRequest = null;
    this.questToastTokens.clear();
    if (this.child?.stdin.writable) this.child.stdin.write('{"clear":true}\n');
    this.send(client, 'preload');
  }

  start() {
    if (this.child) return;
    const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
    const child = spawn(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-File', path.join(this.directory, 'game-overlay.ps1'), '-Port', String(this.port)], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child = child;
    child.stdin.on('error', () => {});
    child.stderr.on('data', data => console.error('RaidInfo overlay:', String(data).trim()));
    child.on('error', error => console.error('RaidInfo overlay:', error.message));
    createInterface({input:child.stdout}).on('line', line => {
      if (this.child !== child) return;
      let message;
      try { message = JSON.parse(line); } catch { return; }
      if (message.type === 'quit') { this.onQuit?.(); return; }
      if (message.type === 'quest-confirm') { void this.requestQuestConfirmation(message); return; }
      if (message.type === 'quest-toast') { void this.forwardQuestToast(message.count).catch(error=>console.error('RaidInfo quest notification:',error.message)); return; }
      if (message.type === 'show' || message.type === 'hide') {
        this.send(this.active, message.type);
      } else if (message.type === 'mark' && ['pin','enemy'].includes(message.kind) &&
          [message.x,message.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) {
        const owner = this.frames.get(message.frame);
        if (owner) this.send(owner, 'mark', {frame:message.frame, kind:message.kind, x:message.x, y:message.y});
      }
    });
    this.timer = setInterval(() => {
      this.send(this.active, 'refresh');
      this.refreshQuestWatcher();
    }, 2000);
    this.timer.unref();
    child.on('close', () => {
      if (this.child !== child) return;
      this.send(this.active, 'hide');
      this.stop();
    });
  }

  stop() {
    clearInterval(this.timer);
    const child = this.child;
    this.child = null;
    child?.stdin.end();
    this.pending = null;
    this.frames.clear();
    this.questRequest = null;
    this.questToastTokens.clear();
    this.noticeKey = null;
    this.waitingForDrain = false;
  }

  showQuestPrompt(questPrompt) {
    if (this.child?.stdin.writable) this.child.stdin.write(JSON.stringify({questPrompt})+'\n');
  }

  refreshQuestWatcher() {
    if(!this.isManualQuestMode?.()&&this.questRequest){
      this.questRequest=null;
      this.showQuestPrompt({message:''});
    }
    const key=this.active?this.questWatchKey?.()||null:null;
    if (key===this.noticeKey) return;
    this.noticeKey=key;
    this.questToastTokens.clear();
    if (this.child?.stdin.writable) this.child.stdin.write(JSON.stringify({watchQuestNotices:!!key})+'\n');
  }

  async forwardQuestToast(count) {
    const client=this.active,key=this.questWatchKey?.();
    if(!client||!key||key!==this.noticeKey||!Number.isInteger(count)||count<1||count>5)return;
    const at=Date.now(),snapshot=await this.getQuestSnapshot(false);
    if(!snapshot||this.active!==client||this.questWatchKey()!==key)return;
    const token=randomUUID();
    for(const [id,entry] of this.questToastTokens)if(at-entry.at>40000)this.questToastTokens.delete(id);
    if(this.questToastTokens.size>=40)this.questToastTokens.delete(this.questToastTokens.keys().next().value);
    this.questToastTokens.set(token,{client,key,at});
    this.send(client,'quest-toast',{token,count,at,snapshot});
  }

  async acceptQuestCapture(res,client,token) {
    const entry=this.questToastTokens.get(token);
    if(!entry||entry.client!==client||this.active!==client||entry.key!==this.questWatchKey?.()||Date.now()-entry.at>40000) {
      res.writeHead(409).end();return;
    }
    this.questToastTokens.delete(token);
    const position=await this.captureQuest();
    if(!position||this.active!==client||entry.key!==this.questWatchKey()) {res.writeHead(409).end();return;}
    const snapshot=await this.getQuestSnapshot(false);
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({position,snapshot}));
  }

  async requestQuestConfirmation({id,index}) {
    const client=this.active;
    if (!this.getQuestSnapshot||!this.isManualQuestMode?.()) return;
    const previous=this.questRequest;
    if (id&&(!previous||previous.id!==id||previous.client!==client||
      !Number.isInteger(index)||index<0||index>=previous.count)) return;
    if (!id&&previous?.waiting&&Date.now()-previous.at<2500) return;
    const request={client,id:id||randomUUID(),waiting:true,at:Date.now(),count:0};
    this.questRequest=request;
    try {
      const snapshot=await this.getQuestSnapshot(!id);
      if (this.questRequest!==request||this.active!==client||!this.isManualQuestMode()) return;
      if (!snapshot) { this.questRequest=null; return; }
      if (!client) {
        this.questRequest=null;
        this.showQuestPrompt({message:'Открой вкладку RaidInfo'});
        return;
      }
      this.send(client,'quest-confirm',{id:request.id,index:id?index:null,snapshot});
    } catch (error) {
      if (this.questRequest!==request) return;
      this.questRequest=null;
      this.showQuestPrompt({message:'Не удалось прочитать позицию из скриншота'});
    }
  }

  async acceptQuestPrompt(req,res,client) {
    let body='';
    for await (const chunk of req) {
      body+=chunk;
      if (body.length>32768) { res.writeHead(413).end(); return; }
    }
    let value;
    try { value=JSON.parse(body); }
    catch { res.writeHead(400).end(); return; }
    const request=this.questRequest,items=value?.items,message=value?.message;
    if (!this.isManualQuestMode?.()||!request||request.client!==client||this.active!==client||!request.waiting||value?.id!==request.id) {
      res.writeHead(409).end(); return;
    }
    if (Array.isArray(items)&&items.length>=2&&items.length<=40&&
      items.every(item=>typeof item?.task==='string'&&item.task.length<=200&&typeof item.description==='string'&&item.description.length<=520)) {
      request.waiting=false;
      request.count=items.length;
      this.showQuestPrompt({id:request.id,items:items.map(({task,description})=>({task,description}))});
    } else if (typeof message==='string'&&message.length<=180) {
      this.questRequest=null;
      this.showQuestPrompt({message});
    } else { res.writeHead(400).end(); return; }
    res.writeHead(204).end();
  }

  flush() {
    const child = this.child;
    if (!child || !this.pending || this.waitingForDrain || !child.stdin.writable) return;
    const {id, client, context, bytes} = this.pending;
    this.pending = null;
    this.frames.set(id, client);
    if (this.frames.size > 64) this.frames.delete(this.frames.keys().next().value);
    if (!child.stdin.write(JSON.stringify({id, context, png:bytes.toString('base64')})+'\n')) {
      this.waitingForDrain = true;
      child.stdin.once('drain', () => {
        if (this.child !== child) return;
        this.waitingForDrain = false;
        this.flush();
      });
    }
  }

  async handle(req, res, url) {
    const client = url.searchParams.get('client');
    if (process.platform !== 'win32') { res.writeHead(404).end(); return; }
    if (!UUID.test(client || '')) { res.writeHead(400).end(); return; }

    if (url.pathname === '/api/overlay/events' && req.method === 'GET') {
      const site = req.headers['sec-fetch-site'];
      if ((site && site !== 'same-origin') || (req.headers.origin && !this.hosts.has(req.headers.origin))) {
        res.writeHead(403).end(); return;
      }
      if (this.clients.size >= 12 && !this.clients.has(client)) { res.writeHead(429).end(); return; }
      const previous = this.clients.get(client);
      res.writeHead(200, {'Content-Type':'text/event-stream', 'Cache-Control':'no-store'});
      res.write(': connected\n\n');
      this.clients.set(client, res);
      previous?.end();
      if (!this.active) this.select(client);
      else if (this.active === client) this.send(client, 'preload');
      this.start();
      res.on('close', () => {
        if (this.clients.get(client) !== res) return;
        this.clients.delete(client);
        if (this.active === client) this.select([...this.clients.keys()].at(-1));
      });
      return;
    }

    if (req.method !== 'POST' || req.headers['x-raidinfo'] !== '1' || !this.hosts.has(req.headers.origin) || !this.clients.has(client)) {
      res.writeHead(403).end(); return;
    }
    if (url.pathname === '/api/overlay/active') {
      this.select(client);
      res.writeHead(204).end(); return;
    }
    if (url.pathname === '/api/overlay/quest-prompt'&&req.headers['content-type']==='application/json') {
      await this.acceptQuestPrompt(req,res,client);
      return;
    }
    if (url.pathname === '/api/overlay/quest-capture') {
      await this.acceptQuestCapture(res,client,url.searchParams.get('token'));
      return;
    }
    if (url.pathname !== '/api/overlay/frame') { res.writeHead(404).end(); return; }
    const id = url.searchParams.get('id');
    const context = url.searchParams.get('context');
    if (!UUID.test(id || '') || !/^[a-z0-9:_-]{1,120}$/i.test(context || '') || req.headers['content-type'] !== 'image/png') {
      res.writeHead(400).end(); return;
    }
    if (this.active !== client) { res.writeHead(409).end(); return; }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_FRAME_BYTES) { res.writeHead(413).end(); return; }
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    if (!bytes.subarray(0, PNG.length).equals(PNG)) { res.writeHead(400).end(); return; }
    if (this.active !== client) { res.writeHead(409).end(); return; }
    this.pending = {id, client, context, bytes};
    this.flush();
    res.writeHead(204).end();
  }
}

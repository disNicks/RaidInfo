import {validateTeamQuests} from '../public/team-quests.mjs';
import {validateTeamMarks} from '../public/team-marks.mjs';
import {ROOM_PREFIX,roomCode,RoomError} from './room-relay.mjs';
export function relayUrl(value){
  let url;try{url=new URL(value);}catch{throw new RoomError(400,'Укажите адрес сервера комнат');}
  if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||!['http:','https:'].includes(url.protocol))throw new RoomError(400,'Нужен адрес вида https://rooms.example.org');
  if(url.protocol!=='https:'&&!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw new RoomError(400,'Для сервера в интернете нужен HTTPS');
  return url.origin;
}
export function outgoingState(snapshot,now=Date.now()){
  const game=snapshot.current,position=game?.position;
  const inRaid=snapshot.enabled===true&&snapshot.state==='watching'&&game?.raidActive===true&&Number.isFinite(game.raidStartedAt)&&now-game.raidStartedAt<21600000;
  const age=now-(position?.timestamp||0),valid=inRaid&&position&&position.timestamp>=game.raidStartedAt&&age>=0&&age<=90000;
  return {mode:game?.mode||null,location:game?.location||null,inRaid,position:valid?{x:position.x,y:position.y,z:position.z,heading:position.heading||0,ageMs:age}:null};
}
function peerPositionsChanged(before,after){
  const peers=room=>room?.members.filter(member=>member.id!==room.selfId&&member.position)||[];
  const previous=peers(before),current=peers(after);
  return previous.length!==current.length||current.some(member=>{
    const old=previous.find(peer=>peer.id===member.id);
    if(!old||old.mode!==member.mode||old.location!==member.location||old.inRaid!==member.inRaid)return true;
    return ['x','y','z','heading'].some(key=>old.position[key]!==member.position[key])
      ||Math.abs(old.position.capturedAt-member.position.capturedAt)>500;
  });
}
export class TeamSync {
  constructor({getGame,defaultUrl,fetcher=fetch,interval=3000,raidInterval=interval,onPosition}={}){this.quests=null;this.marks=[];this.getGame=getGame;this.defaultUrl=defaultUrl;this.fetcher=fetcher;this.interval=interval;this.raidInterval=raidInterval;this.onPosition=onPosition;this.session=null;this.state='disconnected';this.detail=null;this.room=null;this.timer=null;this.pending=false;this.urgent=false;this.lastRequestAt=0;this.operation=false;this.revision=0;}
  snapshot(){return {state:this.state,detail:this.detail,server:this.session?.server||this.defaultUrl,local:/^http:/.test(this.session?.server||this.defaultUrl),room:this.room,receivedAt:this.receivedAt||null};}
  async request(server,route,body,token){let response;try{response=await this.fetcher(server+ROOM_PREFIX+route,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(route==='/rooms'||route.endsWith('/join')?90000:6000)});}catch{throw new RoomError(502,'Сервер комнат недоступен. Проверьте адрес и подключение');}
    let text='',size=0;const decoder=new TextDecoder();for await(const chunk of response.body){size+=chunk.length;if(size>2097152)throw new RoomError(502,'Некорректный ответ сервера');text+=decoder.decode(chunk,{stream:true});}text+=decoder.decode();let data;try{data=JSON.parse(text);}catch{throw new RoomError(502,'Адрес не является сервером RaidInfo');}
    if(!response.ok)throw new RoomError(response.status,typeof data.error==='string'?data.error.slice(0,160):'Ошибка сервера комнат');return data;
  }
  accept(data){if(!data||!Array.isArray(data.members)||data.members.length>5||!Number.isFinite(data.serverTime)||!data.selfId)throw new RoomError(502,'Некорректный ответ сервера');this.room={code:roomCode(data.code),selfId:String(data.selfId),capacity:5,marksVersion:data.marksVersion||0,questsVersion:data.questsVersion||0,serverTime:data.serverTime,members:data.members.map(m=>({id:String(m.id).slice(0,40),name:String(m.name).slice(0,24),slot:Number.isInteger(m.slot)&&m.slot>=0&&m.slot<5?m.slot:0,mode:m.mode,location:m.location,inRaid:m.inRaid===true,lastSeen:m.lastSeen,marks:validateTeamMarks(m.marks||[]),quests:m.quests==null?null:validateTeamQuests(m.quests),position:m.position&&['x','y','z','heading','capturedAt'].every(k=>Number.isFinite(m.position[k]))?{x:m.position.x,y:m.position.y,z:m.position.z,heading:m.position.heading,capturedAt:m.position.capturedAt}:null}))};this.receivedAt=Date.now();this.state='connected';this.detail=null;}
  async connect({action,server,name,code}){
    if(this.operation)throw new RoomError(409,'Подключение уже выполняется');if(this.session)throw new RoomError(409,'Сначала выйдите из текущей комнаты');
    server=relayUrl(server||this.defaultUrl);const revision=this.revision;const route=action==='create'?'/rooms':`/rooms/${roomCode(code)}/join`;this.operation=true;
    try{const data=await this.request(server,route,{name});if(!/^[a-f\d]{64}$/.test(data.token||''))throw new RoomError(502,'Сервер не выдал ключ участника');if(this.revision!==revision){try{await this.request(server,`/rooms/${roomCode(data.code)}/leave`,{},data.token);}catch{}throw new RoomError(409,'Подключение отменено');}this.accept(data);this.session={server,code:this.room.code,token:data.token};this.revision++;await this.tick();return this.snapshot();}finally{this.operation=false;}
  }
  publishPosition(){
    if(!this.session)return;
    this.urgent=true;
    this.schedule();
  }
  schedule(){
    clearTimeout(this.timer);
    if(this.pending||!this.session)return;
    const delay=this.urgent?Math.max(0,this.lastRequestAt+650-Date.now())
      :this.state==='connected'&&outgoingState(this.getGame()).inRaid?this.raidInterval:this.interval;
    this.timer=setTimeout(()=>this.tick(),delay);
    this.timer.unref();
  }
  async tick(){
    if(this.pending||!this.session)return;
    clearTimeout(this.timer);
    this.pending=true;this.urgent=false;this.lastRequestAt=Date.now();
    const session=this.session,revision=this.revision,marks=this.marks,quests=this.quests;
    try{
      const body=outgoingState(this.getGame());
      if(marks!==session.sentMarks)body.marks=marks;
      if(quests&&quests!==session.sentQuests)body.quests=quests;
      const data=await this.request(session.server,`/rooms/${session.code}/sync`,body,session.token);
      if(this.revision!==revision)return;
      const previous=this.room;
      this.accept(data);
      session.sentMarks=marks;session.sentQuests=quests;
      if(peerPositionsChanged(previous,this.room))this.onPosition?.();
    }catch(e){
      if(this.revision!==revision)return;
      this.detail=e.message;
      if([401,404].includes(e.status)){
        const previous=this.room;
        this.session=null;this.room=null;this.state='expired';
        if(peerPositionsChanged(previous,null))this.onPosition?.();
      }else this.state='reconnecting';
    }finally{this.pending=false;this.schedule();}
  }
  async setQuests(quests){this.quests=validateTeamQuests(quests);await this.tick();return this.snapshot();}
  async setMarks(marks){this.marks=validateTeamMarks(marks);await this.tick();return this.snapshot();}
  async leave(){const session=this.session;this.revision++;this.session=null;this.room=null;this.state='disconnected';this.detail=null;this.urgent=false;clearTimeout(this.timer);if(session)try{await this.request(session.server,`/rooms/${session.code}/leave`,{},session.token);}catch{}return this.snapshot();}
  stop(){clearTimeout(this.timer);this.revision++;this.urgent=false;this.session=null;this.room=null;}
}

import {validateTeamQuests} from '../public/team-quests.mjs';
import {validateTeamMarks} from '../public/team-marks.mjs';
import {randomBytes} from 'node:crypto';

const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_PREFIX='/room/v1';
export class RoomError extends Error {constructor(status,message){super(message);this.status=status;}}
const fail=(status,message)=>{throw new RoomError(status,message);};
export function roomCode(value){const code=String(value||'').toUpperCase().replace(/[\s-]/g,'');if(!/^[A-HJ-NP-Z2-9]{12}$/.test(code))fail(400,'Код комнаты должен содержать 12 символов');return code;}
function nickname(value){if(typeof value!=='string')fail(400,'Укажите позывной');const name=value.trim();if(!name||name.length>24||/[\x00-\x1f\x7f]/.test(name))fail(400,'Позывной: от 1 до 24 символов');return name;}
export function playerState(input,now=Date.now()) {
  if(!input||typeof input!=='object'||!['pvp','pve','season',null].includes(input.mode))fail(400,'Некорректный игровой режим');
  const location=input.location??null;if(location!==null&&(typeof location!=='string'||!/^[-\w]{1,64}$/.test(location)))fail(400,'Некорректная карта');
  const inRaid=input.inRaid===true;let position=null;
  if(inRaid&&location&&input.position!=null){const p=input.position;
    if(!['x','y','z','heading','ageMs'].every(k=>Number.isFinite(p[k]))||['x','y','z'].some(k=>Math.abs(p[k])>1e6)||p.ageMs<0||p.ageMs>300000)fail(400,'Некорректные координаты');
    position={x:p.x,y:p.y,z:p.z,heading:((p.heading%360)+360)%360,capturedAt:now-p.ageMs};
  }
  let marks,quests;try{if(input.marks!==undefined)marks=validateTeamMarks(input.marks);if(input.quests!==undefined)quests=validateTeamQuests(input.quests);}catch(e){fail(400,e.message);}
  return {mode:input.mode,location,inRaid,position,...(marks?{marks}:{}),...(quests?{quests}:{})};
}
export class RoomRelay {
  constructor({now=Date.now,maxRooms=1000,capacity=5}={}){this.now=now;this.maxRooms=maxRooms;this.capacity=capacity;this.rooms=new Map();this.rates=new Map();}
  sweep(){const now=this.now();for(const [code,room]of this.rooms){for(const [id,m]of room.members)if(now-m.lastSeen>45000)room.members.delete(id);if(!room.members.size||now-room.createdAt>21600000)this.rooms.delete(code);}for(const [ip,r]of this.rates)if(now-r.at>=60000)this.rates.delete(ip);}
  rate(ip){this.sweep();if(!this.rates.has(ip)&&this.rates.size>=4096)fail(503,'Сервер занят');let r=this.rates.get(ip);if(!r)this.rates.set(ip,r={at:this.now(),count:0,changes:0});if(++r.count>300)fail(429,'Слишком много запросов');return r;}
  addMember(room,name){if(room.members.size>=this.capacity)fail(409,'В комнате уже 5 участников');const slot=[0,1,2,3,4].find(i=>![...room.members.values()].some(m=>m.slot===i));const member={id:randomBytes(12).toString('hex'),token:randomBytes(32).toString('hex'),name:nickname(name),slot,lastSeen:this.now(),mode:null,location:null,inRaid:false,position:null,marks:[],quests:null};room.members.set(member.id,member);return member;}
  snapshot(room,self){return {code:room.code,selfId:self.id,capacity:this.capacity,marksVersion:1,questsVersion:1,serverTime:this.now(),members:[...room.members.values()].map(({token,...m})=>m)};}
  create(name){this.sweep();if(this.rooms.size>=this.maxRooms)fail(503,'Сервер комнат заполнен');let code;do{code=[...randomBytes(12)].map(b=>alphabet[b%32]).join('');}while(this.rooms.has(code));const room={code,createdAt:this.now(),members:new Map()};const m=this.addMember(room,name);this.rooms.set(code,room);return {token:m.token,...this.snapshot(room,m)};}
  room(code){this.sweep();const room=this.rooms.get(roomCode(code));if(!room)fail(404,'Комната не найдена или закрыта');return room;}
  join(code,name){const room=this.room(code),m=this.addMember(room,name);return {token:m.token,...this.snapshot(room,m)};}
  member(room,token){if(typeof token!=='string'||!/^\w{64}$/.test(token))fail(401,'Нужно заново войти в комнату');const m=[...room.members.values()].find(m=>m.token===token);if(!m)fail(401,'Нужно заново войти в комнату');return m;}
  sync(code,token,input){const room=this.room(code),m=this.member(room,token),next=playerState(input,this.now());m.lastSeen=this.now();Object.assign(m,next);return this.snapshot(room,m);}
  leave(code,token){const room=this.room(code),m=this.member(room,token);room.members.delete(m.id);if(!room.members.size)this.rooms.delete(room.code);return {left:true};}
  async handle(req,res){
    const send=(status,data)=>res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(JSON.stringify(data));
    try{
      if(req.headers.origin||req.headers['sec-fetch-site']==='cross-site')fail(403,'Подключение доступно через локальный RaidInfo');
      const route=new URL(req.url,'http://relay').pathname;if(route===ROOM_PREFIX+'/health'&&req.method==='GET'){send(200,{service:'raidinfo-rooms',version:3});return;}
      if(req.method!=='POST')fail(405,'Метод не поддерживается');
      const rate=this.rate(req.socket.remoteAddress||'unknown');
      let size=0,body='';for await(const chunk of req){size+=chunk.length;if(size>262144)fail(413,'Слишком большой запрос');body+=chunk;}
      let input;try{input=JSON.parse(body);}catch{fail(400,'Некорректный JSON');}
      if(!input||typeof input!=='object'||Array.isArray(input))fail(400,'Некорректный запрос');
      if(route===ROOM_PREFIX+'/rooms'){if(++rate.changes>15)fail(429,'Слишком много новых подключений');send(201,this.create(input.name));return;}
      const match=route.match(/^\/room\/v1\/rooms\/([A-Z2-9]{12})\/(join|sync|leave)$/);if(!match)fail(404,'Неизвестный адрес');
      const [,code,action]=match,token=req.headers.authorization?.match(/^Bearer (\w{64})$/)?.[1];
      if(action==='join'){if(++rate.changes>15)fail(429,'Слишком много новых подключений');send(200,this.join(code,input.name));}
      else send(200,action==='sync'?this.sync(code,token,input):this.leave(code,token));
    }catch(e){send(e instanceof RoomError?e.status:500,{error:e instanceof RoomError?e.message:'Ошибка сервера комнат'});}
  }
}

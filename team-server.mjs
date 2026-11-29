import http from 'node:http';
import {RoomRelay,ROOM_PREFIX} from './integration/room-relay.mjs';
const relay=new RoomRelay(),port=Number(process.env.PORT||process.env.TEAM_PORT||4318),host=process.env.TEAM_HOST||'127.0.0.1';
const server=http.createServer((req,res)=>{if(!req.url.startsWith(ROOM_PREFIX+'/')){res.writeHead(404).end();return;}return relay.handle(req,res);});
server.requestTimeout=10000;server.headersTimeout=10000;server.maxHeadersCount=30;
server.on('error',e=>{console.error('Room server:',e.message);process.exitCode=1;});
server.listen(port,host,()=>console.log(`RaidInfo rooms: http://${host}:${port}\nInternet hosting: put this service behind an HTTPS reverse proxy. Rooms live in memory.`));

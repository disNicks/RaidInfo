export const MODES = ['pvp', 'pve', 'season'];
export const STATUSES = ['not-started', 'active', 'completed', 'failed'];
export const freshProfile = () => ({level:1, faction:'USEC', tasks:{}, objectives:{}, plan:[], packed:{}, pins:{}, player:null});
export function sanitizeProfile(input, tasks) {
  const p=freshProfile();
  if(!input || typeof input !== 'object')return p;
  const ids=new Set(tasks.map(t=>t.id)), objectives=new Map(tasks.flatMap(t=>t.objectives.map(o=>[o.id,o.count])));
  p.level=Math.max(1,Math.min(79,Number(input.level)||1));
  p.faction=input.faction==='BEAR'?'BEAR':'USEC';
  for(const [id,status] of Object.entries(input.tasks||{}))if(ids.has(id)&&STATUSES.includes(status))p.tasks[id]=status;
  for(const [id,count] of Object.entries(input.objectives||{}))if(objectives.has(id)&&Number.isFinite(count))p.objectives[id]=Math.max(0,Math.min(objectives.get(id),Math.floor(count)));
  p.plan=[...new Set((Array.isArray(input.plan)?input.plan:[]).filter(id=>ids.has(id)))];
  for(const [id,value] of Object.entries(input.packed||{}))if(/^[a-z\d-]+$/i.test(id))p.packed[id]=!!value;
  for(const [id,pins] of Object.entries(input.pins||{}))if(Array.isArray(pins))p.pins[id]=pins.filter(x=>Number.isFinite(x.x)&&Number.isFinite(x.z)).slice(0,100).map(x=>({id:String(x.id).slice(0,80),x:x.x,y:Number(x.y)||0,z:x.z,label:String(x.label||'Метка').slice(0,80)}));
  if(input.player && ['x','y','z'].every(k=>Number.isFinite(input.player[k])))p.player={...input.player,heading:Number(input.player.heading)||0,map:String(input.player.map),source:String(input.player.source||'manual'),at:String(input.player.at||'')};
  return p;
}
export function project(position,map) {
  const a=map.rotation*Math.PI/180, c=Math.cos(a),s=Math.sin(a);
  const rotate=([x,z])=>[x*c-z*s,x*s+z*c];
  const corners=map.bounds.map(rotate),p=rotate([position.x,position.z]);
  const minX=Math.min(...corners.map(p=>p[0])),maxX=Math.max(...corners.map(p=>p[0])),minZ=Math.min(...corners.map(p=>p[1])),maxZ=Math.max(...corners.map(p=>p[1]));
  return {x:map.viewBox[0]+(p[0]-minX)/(maxX-minX)*map.viewBox[2],y:map.viewBox[1]+(maxZ-p[1])/(maxZ-minZ)*map.viewBox[3]};
}
export function unproject(point,map) {
  const a=map.rotation*Math.PI/180,c=Math.cos(a),s=Math.sin(a),rot=([x,z])=>[x*c-z*s,x*s+z*c];
  const corners=map.bounds.map(rot),xs=corners.map(p=>p[0]),zs=corners.map(p=>p[1]);
  const x=Math.min(...xs)+(point.x-map.viewBox[0])/map.viewBox[2]*(Math.max(...xs)-Math.min(...xs));
  const z=Math.max(...zs)-(point.y-map.viewBox[1])/map.viewBox[3]*(Math.max(...zs)-Math.min(...zs));
  return {x:x*c+z*s,y:0,z:-x*s+z*c};
}
export function floorFor(position,map) {
  for(const layer of [...map.layers].reverse())for(const extent of layer.extents){
    if(extent.height&&(position.y<extent.height[0]||position.y>=extent.height[1]))continue;
    if(!extent.bounds || extent.bounds.some(([a,b])=>position.x>=Math.min(a[0],b[0])&&position.x<=Math.max(a[0],b[0])&&position.z>=Math.min(a[1],b[1])&&position.z<=Math.max(a[1],b[1])))return layer.id;
  }
  return map.baseLayer;
}
export function objectiveCount(o,p){return Math.min(o.count,Math.max(0,p.objectives[o.id]||0));}
export function taskProgress(t,p){const obs=t.objectives.filter(o=>!o.optional);return {done:obs.filter(o=>objectiveCount(o,p)>=o.count).length,total:obs.length};}
export function taskStatus(t,p){return p.tasks[t.id]||'not-started';}
export function prerequisiteMet(req,p){const state=p.tasks[req.task]||'not-started';return (req.status||['complete']).some(s=>({complete:'completed',completed:'completed',active:'active',started:'active',failed:'failed'}[s]||s)===state);}
export function availability(t,p){
  return t.level<=p.level && (!t.faction||t.faction==='Any'||t.faction===p.faction) && t.requirements.every(r=>prerequisiteMet(r,p));
}
export function supplies(tasks,profile,mapId){
  const result=new Map();
  const add=(i,t)=>{const key=i.kind+'-'+i.id;const entry=result.get(key)||{...i,count:0,tasks:new Set()};if(i.kind==='key')entry.count=1;else entry.count+=i.count;entry.tasks.add(t.id);result.set(key,entry);};
  for(const t of tasks.filter(t=>taskStatus(t,profile)!=='completed')){
    const seenKeys=new Set();
    const attachedKeys=new Set(t.objectives.flatMap(o=>o.requiredItems.filter(i=>i.kind==='key').map(i=>i.id)));
    for(const o of t.objectives){if(objectiveCount(o,profile)>=o.count|| (mapId&&o.maps.length&&!o.maps.includes(mapId)))continue;
      for(const i of o.requiredItems){if(i.kind==='key'){if(seenKeys.has(i.id))continue;seenKeys.add(i.id);}add({...i,count:i.kind==='key'?1:Math.max(0,i.count-objectiveCount(o,profile))},t);}
    }
    for(const k of t.keys||[])if((!mapId||k.map===mapId)&&!seenKeys.has(k.id)&&!attachedKeys.has(k.id)&&t.objectives.some(o=>objectiveCount(o,profile)<o.count&&(!o.maps.length||o.maps.includes(k.map)))){add({id:k.id,count:1,kind:'key'},t);seenKeys.add(k.id);}
  }
  return [...result.values()].map(r=>({...r,tasks:[...r.tasks]}));
}
export function nearestRoute(points,start){
  const pending=[...points],route=[];let cursor=start||pending[0]?.position;
  while(pending.length){let best=0,dist=Infinity;for(let i=0;i<pending.length;i++){const d=Math.hypot(pending[i].position.x-cursor.x,pending[i].position.z-cursor.z);if(d<dist){dist=d;best=i;}}const next=pending.splice(best,1)[0];route.push({...next,distance:dist});cursor=next.position;}
  return route;
}
export function planRoutePoints(tasks,profile,mapId){
  return tasks.filter(t=>taskStatus(t,profile)!=='completed').flatMap(t=>t.objectives.filter(o=>!o.optional&&objectiveCount(o,profile)<o.count).flatMap(o=>{
    const locations=o.locations.filter(l=>l.map===mapId);
    if(!locations.length)return [];
    const origin=profile.player?.map===mapId?profile.player:locations[0].position;
    const selected=[...locations].sort((a,b)=>Math.hypot(a.position.x-origin.x,a.position.z-origin.z)-Math.hypot(b.position.x-origin.x,b.position.z-origin.z))[0];
    return [{id:o.id,taskId:t.id,objectiveId:o.id,position:selected.position,description:o.description+(locations.length>1?` · одна из ${locations.length} точек`:''),taskName:t.name}];
  }));
}
export function parseScreenshotName(name){
  const number='(-?\\d+(?:\\.\\d+)?)';
  const match=String(name).match(new RegExp('(?:\\]|^|_)'+number+',\\s*'+number+',\\s*'+number+'(?:_('+number+',\\s*'+number+',\\s*'+number+',\\s*'+number+'))?'));
  if(!match)return null;
  const [x,y,z]=match.slice(1,4).map(Number);let heading=0;
  if(match[4]){const [qx,qy,qz,qw]=match[4].split(',').map(Number);heading=Math.atan2(2*(qw*qy+qx*qz),1-2*(qy*qy+qz*qz))*180/Math.PI;}
  return {x,y,z,heading};
}
// Extract complete JSON objects, respecting escaped strings and nested braces.
export function jsonObjects(text){
  const out=[];let start=-1,depth=0,string=false,escape=false;
  for(let i=0;i<text.length;i++){const ch=text[i];if(start<0){if(ch==='{'){start=i;depth=1;}continue;}
    if(string){if(escape)escape=false;else if(ch==='\\')escape=true;else if(ch==='"')string=false;continue;}
    if(ch==='"')string=true;else if(ch==='{')depth++;else if(ch==='}'&&--depth===0){try{out.push(JSON.parse(text.slice(start,i+1)));}catch{}start=-1;}
  }return out;
}
export function parseLog(text,knownIds){
  const events=[];
  for(const obj of jsonObjects(text)){
    const m=obj.message||obj.data?.message;
    if(!m||![10,11,12].includes(Number(m.type)))continue;
    const id=m.questId||m.templateId?.match(/^[a-f\d]{24}/i)?.[0];
    if(!knownIds.has(id))continue;
    events.push({id,status:{10:'active',11:'failed',12:'completed'}[Number(m.type)],eventId:String(m._id||m.id||'')});
  }
  const mapMatches=[...text.matchAll(/(?:Location:\s*|location["']?\s*:\s*["'])([\w-]+)/g)];
  const sceneMatches=[...text.matchAll(/scene preset path:(maps\/[\w_]+\.bundle)/g)];
  const modeMatches=[...text.matchAll(/Session mode:\s*(\w+)/gi)];
  return {events,location:mapMatches.at(-1)?.[1],scene:sceneMatches.at(-1)?.[1],sessionMode:modeMatches.at(-1)?.[1]};
}

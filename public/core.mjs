export const MODES = ['pvp', 'pve', 'season'];
export const STATUSES = ['unknown', 'not-started', 'active', 'ready', 'completed', 'failed'];
export const freshProfile = () => ({level:1, faction:'USEC', tasks:{}, objectives:{}, packed:{}, pins:{}, player:null,syncAccount:null});
export function sanitizeProfile(input, tasks) {
  const p=freshProfile();
  if(!input || typeof input !== 'object')return p;
  const ids=new Set(tasks.map(t=>t.id)), objectives=new Map(tasks.flatMap(t=>t.objectives.map(o=>[o.id,o.count])));
  p.level=Math.max(1,Math.min(79,Number(input.level)||1));
  p.faction=input.faction==='BEAR'?'BEAR':'USEC';
  if(/^[a-f\d]{24}$/i.test(input.syncAccount||''))p.syncAccount=input.syncAccount;
  for(const [id,status] of Object.entries(input.tasks||{}))if(ids.has(id)&&STATUSES.includes(status))p.tasks[id]=status;
  for(const [id,count] of Object.entries(input.objectives||{}))if(objectives.has(id)&&Number.isFinite(count))p.objectives[id]=Math.max(0,Math.min(objectives.get(id),Math.floor(count)));
  for(const [id,value] of Object.entries(input.packed||{}))if(/^[a-z\d-]+$/i.test(id))p.packed[id]=!!value;
  for(const [id,pins] of Object.entries(input.pins||{}))if(Array.isArray(pins))p.pins[id]=pins.filter(x=>Number.isFinite(x.x)&&Number.isFinite(x.z)).slice(0,100).map(x=>({id:String(x.id).slice(0,80),x:x.x,y:Number(x.y)||0,z:x.z,kind:x.kind==='enemy'?'enemy':'pin',label:String(x.label||'Метка').slice(0,80)}));
  if(input.player?.source==='screenshot'&&['x','y','z'].every(k=>Number.isFinite(input.player[k])))p.player={...input.player,heading:Number(input.player.heading)||0,map:String(input.player.map),at:String(input.player.at||'')};
  return p;
}
export function project(position,map) {
  const a=map.rotation*Math.PI/180, c=Math.cos(a),s=Math.sin(a);
  const rotate=([x,z])=>[x*c-z*s,x*s+z*c];
  const corners=map.bounds.map(rotate),p=rotate([position.x,position.z]);
  const minX=Math.min(...corners.map(p=>p[0])),maxX=Math.max(...corners.map(p=>p[0])),minZ=Math.min(...corners.map(p=>p[1])),maxZ=Math.max(...corners.map(p=>p[1]));
  return {x:map.viewBox[0]+(p[0]-minX)/(maxX-minX)*map.viewBox[2],y:map.viewBox[1]+(maxZ-p[1])/(maxZ-minZ)*map.viewBox[3]};
}
export function mergeNearbyQuestGoals(goals,map,{alternatives=false,radius=6}={}) {
  const byTask=new Map(),sites=[];
  for(const goal of goals){
    if(goal.type&&goal.type!=='quest'){sites.push({goals:[goal]});continue;}
    const {x,y=0,z}=goal.position;
    const floor=map.layers?.length?floorFor(goal.position,map):null;
    const groups=byTask.get(goal.taskId)||[];
    const site=groups.find(group=>{
      const first=group.goals[0];
      return floor===group.floor&&(alternatives||first.objectiveIndex!==goal.objectiveIndex)&&
        Math.abs((first.position.y??0)-y)<=2&&Math.hypot(first.position.x-x,first.position.z-z)<=radius;
    });
    if(site){site.goals.push(goal);continue;}
    const next={floor,goals:[goal]};
    groups.push(next);
    sites.push(next);
    byTask.set(goal.taskId,groups);
  }
  return sites.map(({goals:members})=>{
    if(members.length===1)return members[0];
    const goals=members.flatMap(member=>member.goals||[member]);
    const owners=[...new Map(members.flatMap(member=>(member.owners||[]).map(owner=>[owner.id,owner]))).values()];
    const average=key=>members.reduce((total,member)=>total+(member.position[key]??0),0)/members.length;
    return {...members[0],goals,position:{x:average('x'),y:average('y'),z:average('z')},
      selected:members.some(member=>member.selected),...(owners.length?{owners}:{})};
  });
}

function questZone(marker){
  if(marker.type!=='quest'||!marker.goals)return marker;
  const originals=[];
  for(const goal of marker.goals){
    const {x,y=0,z}=goal.position;
    if(!originals.some(other=>Math.hypot(other.position.x-x,(other.position.y??0)-y,other.position.z-z)<=.2))originals.push(goal);
  }
  if(originals.length<2)return marker;
  return {...marker,originals};
}

export function groupMapMarkers(points,map,distance,{revealSelected=false}={}) {
  const sites=[];
  const questSites=new Map();
  for(const marker of points){
    const point=project(marker.position,map);
    if(marker.type==='quest'){
      const key=JSON.stringify([marker.taskId,marker.objectiveIndex]);
      const sameObjective=questSites.get(key)||[];
      const duplicate=sameObjective.some(site=>{
        const a=site.marker.position,b=marker.position;
        return Math.hypot(a.x-b.x,(a.y??0)-(b.y??0),a.z-b.z)<=.2;
      });
      if(duplicate)continue;
      sameObjective.push({marker,point});
      questSites.set(key,sameObjective);
    }
    sites.push({marker,point});
  }
  const projections=new Map(sites.map(({marker,point})=>[marker,point]));
  const visibleSites=mergeNearbyQuestGoals(sites.map(site=>site.marker),map,{alternatives:true,radius:14});
  const groups=[],expanded=[];
  for(const site of visibleSites){
    const marker=questZone(site);
    if(revealSelected&&marker.selected&&marker.originals){
      for(const original of marker.originals){
        expanded.push({...project(original.position,map),type:'quest',members:[{...original,expanded:true}],selected:true,expanded:true});
      }
      continue;
    }
    const point=projections.get(marker)||project(marker.position,map);
    const group=marker.type.startsWith('spawn-')?null:groups.find(g=>
      g.type===marker.type&&Math.hypot(g.x-point.x,g.y-point.y)<distance);
    if(!group){
      groups.push({...point,type:marker.type,members:[marker],selected:marker.selected});
      continue;
    }
    const duplicate=marker.type==='quest'&&group.members.some(member=>
      member.taskId===marker.taskId&&member.objectiveIndex===marker.objectiveIndex);
    if(!duplicate)group.members.push(marker);
    group.selected||=marker.selected;
  }
  return [...groups,...expanded];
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
export function matchesRaidLocation(map, location) {
  if (typeof location !== 'string' || !location) return false;
  const name = location.toLowerCase();
  return name === map.nameId?.toLowerCase() || (map.slug === 'ground-zero' && name === 'sandbox_high');
}
export function objectiveCount(o,p){return Math.min(o.count,Math.max(0,p.objectives[o.id]||0));}
export function taskProgress(t,p){const obs=t.objectives.filter(o=>!o.optional);return {done:obs.filter(o=>objectiveCount(o,p)>=o.count).length,total:obs.length};}
export function taskStatus(t,p){return p.tasks[t.id]||(p.syncAccount?'unknown':'not-started');}
export function prerequisiteMet(req,p){const state=p.tasks[req.task]||'not-started';return (req.status||['complete']).some(s=>({complete:'completed',completed:'completed',active:'active',started:'active',failed:'failed'}[s]||s)===state);}
export function availability(t,p){
  return t.level<=p.level && (!t.faction||t.faction==='Any'||t.faction===p.faction) && t.requirements.every(r=>prerequisiteMet(r,p));
}
function objectiveOnMap(objective,mapId){
  if(!mapId)return true;
  if(objective.maps?.length)return objective.maps.includes(mapId);
  return !objective.locations?.length||objective.locations.some(location=>location.map===mapId);
}
export function supplies(tasks,profile,mapId){
  const result=new Map();
  const add=(i,t)=>{const key=i.kind+'-'+i.id;const entry=result.get(key)||{...i,count:0,tasks:new Set()};if(i.kind==='key')entry.count=1;else entry.count+=i.count;entry.tasks.add(t.id);result.set(key,entry);};
  for(const t of tasks.filter(t=>!['completed','ready'].includes(taskStatus(t,profile)))){
    const seenKeys=new Set();
    const attachedKeys=new Set(t.objectives.flatMap(o=>o.requiredItems.filter(i=>i.kind==='key').map(i=>i.id)));
    for(const o of t.objectives){if(objectiveCount(o,profile)>=o.count||!objectiveOnMap(o,mapId))continue;
      for(const i of o.requiredItems){if(i.kind==='key'){if(seenKeys.has(i.id))continue;seenKeys.add(i.id);}add({...i,count:i.kind==='key'?1:Math.max(0,i.count-objectiveCount(o,profile))},t);}
    }
    for(const k of t.keys||[])if((!mapId||k.map===mapId)&&!seenKeys.has(k.id)&&!attachedKeys.has(k.id)&&t.objectives.some(o=>objectiveCount(o,profile)<o.count&&objectiveOnMap(o,k.map))){add({id:k.id,count:1,kind:'key'},t);seenKeys.add(k.id);}
  }
  return [...result.values()].map(r=>({...r,tasks:[...r.tasks]}));
}
export function orderQuestCards(tasks,profile,mapId){
  return tasks.map(task=>{
    const hasPoint=task.objectives.some(objective=>objectiveCount(objective,profile)<objective.count&&
      objective.locations.some(location=>!mapId||location.map===mapId));
    const priority=hasPoint?(supplies([task],profile,mapId).some(item=>item.count>0)?0:1):2;
    return {task,priority,active:taskStatus(task,profile)==='active'};
  }).sort((a,b)=>a.priority-b.priority||
    Number(b.active)-Number(a.active)||a.task.level-b.task.level||a.task.name.localeCompare(b.task.name,'ru'))
    .map(entry=>entry.task);
}
export function nearestRoute(points,start){
  const pending=[...points],route=[];let cursor=start||pending[0]?.position;
  while(pending.length){let best=0,dist=Infinity;for(let i=0;i<pending.length;i++){const d=Math.hypot(pending[i].position.x-cursor.x,pending[i].position.z-cursor.z);if(d<dist){dist=d;best=i;}}const next=pending.splice(best,1)[0];route.push({...next,distance:dist});cursor=next.position;}
  return route;
}
const raidObjectiveTypes=new Set(['shoot','extract','experience','findQuestItem','mark','plantItem','plantQuestItem']);

export function activeRaidTasks(tasks,profile,mapId){
  return tasks.filter(task=>{
    if(taskStatus(task,profile)!=='active')return false;
    if(task.maps?.includes(mapId))return true;
    return task.objectives.some(objective=>{
      if(objective.maps?.length||objective.locations?.length)return objectiveOnMap(objective,mapId);
      return !task.maps?.length&&!/на арене|\bin (?:the )?arena\b/i.test(objective.description)&&
        (raidObjectiveTypes.has(objective.type)||(objective.type==='findItem'||objective.type==='giveItem')&&objective.foundInRaid);
    });
  });
}

const gearCondition=/брон(?:я|и|ю|ёй|ей|ежилет|еразгруз|еплит)|шлем|разгруз|противогаз|респиратор|балаклав|экипировк|жилет|термовизор|тепловизор|пнв|наушник|форм[ауе] |body armor|helmet|rig\b|night vision/i;
const wearingCondition=/оде(?:в|ть)|над(?:ев|еть)|в экипировке|не используя|в форме|wearing/i;
const weaponCondition=/оружи|винтов|пистолет|автомат|дробовик|карабин|ружь[её]|пулем[её]т|глушител|калибр|гранат|прицел|патрон|weapon|rifle|shotgun|pistol|grenade|suppressor/i;
const weaponModel=/(?:\sиз\s|\sиспользуя\s)(?:[A-ZА-ЯЁ][A-ZА-ЯЁ0-9-]{1,}|[A-Z][a-z]+\s+[A-Z])/u;
const raidTimeCondition=/\b\d{1,2}:\d{2}\b|ночн(?:ой|ое|ом|ых)|дневн(?:ой|ое|ом|ых)|ночью|дн[её]м|at night|daytime|nighttime/i;
const otherRaidCondition=/с расстояния|в (?:тот же|одном|один) рейд|за (?:тот же|один) рейд|за одну жизнь|в (?:голову|ноги|руки)|под эффектом|без медицин|не используя медицин|не получив|при (?:боли|треморе)|same raid|single raid|distance of|headshots?/i;

export function raidQuestConditions(tasks,profile,mapId){
  return activeRaidTasks(tasks,profile,mapId).flatMap(task=>{
    const conditions=[];
    for(const objective of task.objectives){
      if(objectiveCount(objective,profile)>=objective.count||!objectiveOnMap(objective,mapId))continue;
      const {description}=objective,types=[];
      const shooting=objective.type==='shoot';
      const gear=gearCondition.test(description)&&(shooting||wearingCondition.test(description));
      if(gear)types.push('Экипировка');
      if(shooting&&(weaponCondition.test(description)||!gear&&weaponModel.test(description)))types.push('Оружие');
      if(raidTimeCondition.test(description))types.push('Время рейда');
      if(!types.length&&otherRaidCondition.test(description))types.push('Особое условие');
      if(types.length&&!conditions.some(condition=>condition.description===description))conditions.push({description,types});
    }
    return conditions.length?[{task,conditions}]:[];
  });
}

export function observedRaid(snapshot){
  const game=snapshot?.current;
  return snapshot?.enabled&&snapshot.state==='watching'&&game?.raidActive&&game.location?game:null;
}

export function raidRouteStart(profile,map,mode,snapshot){
  const raid=observedRaid(snapshot);
  if(!raid||raid.mode!==mode||!matchesRaidLocation(map,raid.location))return null;
  const player=profile.player;
  const timestamp=player?.timestamp??Date.parse(player?.at);
  return {position:player?.map===map.id&&Number.isFinite(raid.raidStartedAt)&&timestamp>=raid.raidStartedAt?player:null};
}

export function markedRaidGoals(tasks,profile,mapId){
  return activeRaidTasks(tasks,profile,mapId).flatMap(task=>{
    const requiredSites=task.objectives.filter(objective=>!objective.optional)
      .flatMap(objective=>objective.locations.filter(location=>location.map===mapId));
    return task.objectives.flatMap((objective,objectiveIndex)=>{
      if(objectiveCount(objective,profile)>=objective.count)return [];
      const locations=objective.locations.filter(location=>{
        if(location.map!==mapId)return false;
        if(!objective.optional)return true;
        const {x,y,z}=location.position;
        // Optional visits can repeat every alternative of one mandatory objective.
        return !requiredSites.some(({position})=>Math.hypot(position.x-x,(position.y??0)-(y??0),position.z-z)<=1);
      });
      return locations.length?[{id:objective.id,taskId:task.id,name:task.name,description:objective.description,objectiveIndex,locations}]:[];
    });
  });
}

export function raidQuestRoute(tasks,profile,map,mode,snapshot){
  const raid=raidRouteStart(profile,map,mode,snapshot);
  if(!raid)return {start:null,stops:[]};
  const start=raid.position;
  const points=markedRaidGoals(tasks,profile,map.id).map(({id,taskId,objectiveIndex,locations})=>{
      const origin=start||locations[0].position;
      const distance=({position})=>Math.hypot(position.x-origin.x,position.z-origin.z);
      const selected=locations.sort((a,b)=>distance(a)-distance(b))[0];
      return {id,taskId,objectiveIndex,position:selected.position};
  });
  return {start,stops:nearestRoute(mergeNearbyQuestGoals(points,map),start)};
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

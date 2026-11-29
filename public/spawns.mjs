export function spawnLayerSettings(saved={}){
  const legacy=saved.spawns===true;
  return {pmcSpawns:typeof saved.pmcSpawns==='boolean'?saved.pmcSpawns:legacy,scavSpawns:typeof saved.scavSpawns==='boolean'?saved.scavSpawns:legacy};
}

export function spawnMarkers(spawns,layers){
  const out=[];
  for(const spawn of spawns||[]){
    const sides=new Set(spawn.sides||[]),pmc=sides.has('pmc')||sides.has('all'),scav=sides.has('scav')||sides.has('all');
    const showPmc=pmc&&layers.pmcSpawns,showScav=scav&&layers.scavSpawns;
    if(!showPmc&&!showScav)continue;
    const shared=pmc&&scav;
    out.push({...spawn,type:showPmc&&showScav?'spawn-shared':showPmc?'spawn-pmc':'spawn-scav',name:showPmc&&showScav?'Общий спавн ЧВК и диких':showPmc?'Спавн ЧВК':'Спавн дикого',description:shared?'Возможная точка появления игроков за ЧВК и за дикого.':showPmc?'Возможная точка появления игрока за ЧВК.':'Возможная точка появления игрока за дикого.'});
  }
  return out;
}
import {floorFor} from './core.mjs';


export function groupSpawnMarkers(markers,map,{maxDistance=15,maxHeight=3}={}){
  const ordered=[...markers].sort((a,b)=>a.type.localeCompare(b.type)||a.position.x-b.position.x||a.position.z-b.position.z||a.position.y-b.position.y||String(a.id).localeCompare(String(b.id)));
  const groups=ordered.map(marker=>({type:marker.type,floor:map?floorFor(marker.position,map):null,members:[marker],x:marker.position.x,y:marker.position.y,z:marker.position.z}));
  const distances=groups.map((group,i)=>groups.map((other,j)=>i===j||group.type!==other.type||group.floor!==other.floor||Math.abs(group.y-other.y)>maxHeight?Infinity:Math.hypot(group.x-other.x,group.z-other.z)));
  // Merge the closest whole groups first. Complete-link distance prevents chains joining separate areas.
  for(;;){
    let left=-1,right=-1,best=Infinity;
    for(let i=0;i<groups.length;i++)if(groups[i])for(let j=i+1;j<groups.length;j++)if(groups[j]&&distances[i][j]<best){best=distances[i][j];left=i;right=j;}
    if(best>maxDistance||left<0)break;
    const a=groups[left],b=groups[right];a.members.push(...b.members);a.x+=b.x;a.y+=b.y;a.z+=b.z;
    for(let k=0;k<groups.length;k++)if(groups[k]&&k!==left&&k!==right)distances[left][k]=distances[k][left]=Math.max(distances[left][k],distances[right][k]);
    groups[right]=null;
  }
  return groups.filter(Boolean).map(group=>({...group.members[0],position:{x:group.x/group.members.length,y:group.y/group.members.length,z:group.z/group.members.length},spawnCount:group.members.length,spawnFloor:group.floor}));
}

const groupedByMap=new WeakMap();
export function mapSpawnMarkers(map,layers){
  let cache=groupedByMap.get(map);if(!cache){cache=new Map();groupedByMap.set(map,cache);}
  const key=Number(!!layers.pmcSpawns)+':'+Number(!!layers.scavSpawns);
  if(!cache.has(key))cache.set(key,groupSpawnMarkers(spawnMarkers(map.spawns,layers),map));
  return cache.get(key);
}

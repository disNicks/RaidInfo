import {markedRaidGoals,mergeNearbyQuestGoals,raidRouteStart} from './core.mjs';
import {memberQuestProfile} from './team-quests.mjs';
import {visibleTeamMembers} from './team.mjs';

const colors=['#59d3ff','#ffe371','#cbaaff','#ff91b6'];
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

export function routeOwnerColor(member,room){
  if(member.id===room.selfId)return '#c1aa6a';
  const selfSlot=room.members.find(candidate=>candidate.id===room.selfId)?.slot;
  return colors[member.slot>=selfSlot?member.slot-1:member.slot]||colors[0];
}

export function planTeamQuestRoute(tasks,profile,map,mode,snapshot,team){
  const room=team?.room;
  if(!room)return {start:null,stops:[],markers:[]};
  const byGoal=new Map();
  for(const member of [...room.members].sort((a,b)=>a.slot-b.slot)){
    const self=member.id===room.selfId;
    const owner={id:member.id,name:member.name,self,color:routeOwnerColor(member,room)};
    for(const goal of markedRaidGoals(tasks,self?profile:memberQuestProfile(member,mode),map.id)){
      const key=goal.taskId+':'+goal.id;
      if(!byGoal.has(key))byGoal.set(key,{...goal,owners:[]});
      byGoal.get(key).owners.push(owner);
    }
  }
  const pending=[...byGoal.values()];
  const markers=pending.flatMap(goal=>goal.locations.map(({position})=>({...goal,position})));
  const raid=raidRouteStart(profile,map,mode,snapshot);
  if(!raid||!pending.length){
    return {start:null,stops:[],markers};
  }
  const positions=visibleTeamMembers({...team,room:{...room,selfId:null}},map,mode).map(member=>member.position);
  const start=positions.length?{
    x:positions.reduce((sum,p)=>sum+p.x,0)/positions.length,
    z:positions.reduce((sum,p)=>sum+p.z,0)/positions.length,
  }:raid.position;
  let cursor=start||pending[0].locations[0].position;
  const ordered=[];
  while(pending.length){
    let best=Infinity, goalIndex=0, position;
    for(const [index,goal] of pending.entries()){
      for(const location of goal.locations){
        const length=distance(cursor,location.position);
        if(length<best){best=length;goalIndex=index;position=location.position;}
      }
    }
    const [goal]=pending.splice(goalIndex,1);
    ordered.push({...goal,position});
    cursor=position;
  }
  const stops=mergeNearbyQuestGoals(ordered,map);
  // Reverse shorter sections of the open route while keeping the start fixed.
  for(let pass=0;pass<3;pass++){
    let improved=false;
    for(let i=start?0:1;i<stops.length-1;i++)for(let j=i+1;j<stops.length;j++){
      const previous=i?stops[i-1].position:start;
      const first=stops[i].position,last=stops[j].position,next=stops[j+1]?.position;
      const before=distance(previous,first)+(next?distance(last,next):0);
      const after=distance(previous,last)+(next?distance(first,next):0);
      if(after+0.001<before){
        stops.splice(i,j-i+1,...stops.slice(i,j+1).reverse());
        improved=true;
      }
    }
    if(!improved)break;
  }
  return {start,stops,markers};
}

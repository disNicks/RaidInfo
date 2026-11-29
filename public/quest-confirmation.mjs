import {floorFor,markedRaidGoals,matchesRaidLocation,observedRaid} from './core.mjs';

const maxAgeMs=30_000;
const maxDistance=12;
const noticeWindow=180_000;

function raidIdentity(raid){
  return JSON.stringify([raid.key,raid.mode,raid.session,raid.raidStartedAt,raid.location]);
}

export function confirmationShot(snapshot,maps,now=Date.now()){
  const raid=observedRaid(snapshot),position=raid?.manualPosition;
  if(!position||!Number.isFinite(raid.raidStartedAt)||!Number.isFinite(position.timestamp)||
    position.timestamp<raid.raidStartedAt||now-position.timestamp>maxAgeMs||position.timestamp>now+1000||
    ![position.x,position.y,position.z].every(Number.isFinite))return null;
  const map=maps.find(candidate=>matchesRaidLocation(candidate,raid.location));
  if(!map)return null;
  return {raid,map,position,key:JSON.stringify([raid.key,raid.mode,raid.session,raid.raidStartedAt,map.id,position.timestamp])};
}

export function nearbyQuestObjectives(tasks,profile,shot){
  const {map,position}=shot,floor=floorFor(position,map);
  return markedRaidGoals(tasks,profile,map.id).flatMap(goal=>{
    let closest=Infinity;
    for(const {position:target} of goal.locations){
      if(Math.abs(target.y-position.y)>3||floorFor(target,map)!==floor)continue;
      closest=Math.min(closest,Math.hypot(target.x-position.x,target.z-position.z));
    }
    return closest<=maxDistance?[{id:goal.id,taskId:goal.taskId,objectiveIndex:goal.objectiveIndex,
      task:goal.name,description:goal.description,distance:closest}]:[];
  }).sort((a,b)=>a.distance-b.distance||a.task.localeCompare(b.task,'ru')||a.objectiveIndex-b.objectiveIndex);
}

export function createQuestNoticeTracker(maps){
  let pending=null;
  return {
    reset(){pending=null;},
    async receive({snapshot,count,at},capture,find,complete){
      const raid=observedRaid(snapshot);
      if(!raid||snapshot.questNoticeEnabled===false){pending=null;return;}
      const key=raidIdentity(raid);
      if(pending){
        const latest=raid.position,previous=pending.shot.position;
        const moved=latest?.timestamp>previous.timestamp&&
          (Math.hypot(latest.x-previous.x,latest.z-previous.z)>maxDistance||Math.abs(latest.y-previous.y)>3||
          floorFor(latest,pending.shot.map)!==floorFor(previous,pending.shot.map));
        const repeated=pending.raid===key&&at>=pending.at&&at-pending.at<=noticeWindow&&!moved;
        const first=pending;
        pending=null;
        if(repeated){await complete(first.shot,first.goals.slice(0,2),snapshot);return;}
      }
      const captured=await capture();
      const confirmedRaid=observedRaid(captured?.snapshot);
      if(!confirmedRaid||raidIdentity(confirmedRaid)!==key)return;
      const shot=confirmationShot({...captured.snapshot,current:{...captured.snapshot.current,manualPosition:captured.position}},maps);
      if(!shot)return;
      const goals=await find(shot,captured.snapshot);
      if(!goals.length)return;
      if(goals.length===1||count>=2){await complete(shot,goals.slice(0,2),captured.snapshot);return;}
      pending={raid:key,at,shot,goals};
    },
  };
}

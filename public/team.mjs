import {matchesRaidLocation} from './core.mjs';

export const TEAM_COLORS=['#8cd5f4','#e6bb79','#c5a1f0','#8ed4ad','#ef9fae'];
export function roomClock(team,now=Date.now()){return (team?.room?.serverTime||now)+Math.max(0,now-(team?.receivedAt||now));}
export function memberAge(member,team,now=Date.now()){return member.position?Math.max(0,Math.floor((roomClock(team,now)-member.position.capturedAt)/1000)):null;}
export function visibleTeamMembers(team,map,mode,now=Date.now()){
  if(!team?.room||!['connected','reconnecting'].includes(team.state))return [];
  const clock=roomClock(team,now);
  return team.room.members.filter(m=>m.id!==team.room.selfId&&m.inRaid&&m.mode===mode&&matchesRaidLocation(map,m.location)&&m.position&&clock-m.lastSeen<=45000&&memberAge(m,team,now)<=90).map(m=>({...m,age:memberAge(m,team,now),stale:team.state!=='connected'||memberAge(m,team,now)>30,color:TEAM_COLORS[m.slot]||TEAM_COLORS[0]}));
}

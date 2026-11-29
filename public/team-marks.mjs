export const MAX_TEAM_MARKS=100;
export function validateTeamMarks(input){
  if(!Array.isArray(input)||input.length>MAX_TEAM_MARKS)throw new RangeError('Можно передать до 100 своих меток');
  const ids=new Set();
  return input.map(mark=>{
    if(!mark||typeof mark.id!=='string'||!/^[-a-zA-Z0-9_]{1,64}$/.test(mark.id)||ids.has(mark.id)||!['pin','enemy'].includes(mark.kind)||!['pvp','pve','season'].includes(mark.mode)||typeof mark.location!=='string'||!/^[-\w]{1,64}$/.test(mark.location)||typeof mark.label!=='string'||!mark.label.trim()||mark.label.length>80||/[\x00-\x1f\x7f]/.test(mark.label)||!mark.position||!['x','y','z'].every(key=>Number.isFinite(mark.position[key])&&Math.abs(mark.position[key])<=1e6))throw new RangeError('Некорректная метка команды');
    ids.add(mark.id);
    return {id:mark.id,kind:mark.kind,mode:mark.mode,location:mark.location,label:mark.label,position:{x:mark.position.x,y:mark.position.y,z:mark.position.z}};
  });
}
export function collectTeamMarks(profiles,maps){
  const names=new Map(maps.map(map=>[map.id,map.nameId]));
  const marks=[];
  for(const mode of ['pvp','pve','season'])for(const [map,pins] of Object.entries(profiles[mode]?.pins||{})){
    const location=names.get(map);if(!location)continue;
    for(const pin of pins)marks.push({id:pin.id,kind:pin.kind==='enemy'?'enemy':'pin',mode,location,label:pin.label,position:{x:pin.x,y:pin.y,z:pin.z}});
  }
  return validateTeamMarks(marks);
}
export function visibleTeamMarks(team,map,mode,now=Date.now()){
  if(!team?.room||!['connected','reconnecting'].includes(team.state))return [];
  const clock=team.room.serverTime+Math.max(0,now-(team.receivedAt||now));
  return team.room.members.filter(member=>member.id!==team.room.selfId&&clock-member.lastSeen<=45000).flatMap(member=>(member.marks||[]).filter(mark=>mark.mode===mode&&mark.location.toLowerCase()===map.nameId?.toLowerCase()).map(mark=>({...mark,ownerId:member.id,ownerName:member.name,slot:member.slot})));
}

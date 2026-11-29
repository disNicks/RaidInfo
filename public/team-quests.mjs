import {activeRaidTasks} from './core.mjs';

const modes=['pvp','pve','season'];
const idPattern=/^[a-f\d]{24}$/i;
export function validateTeamQuests(input){
  if(!Array.isArray(input)||input.length>3)throw new RangeError('Некорректные задания команды');
  const seenModes=new Set();let counters=0;
  return input.map(profile=>{
    if(!profile||!modes.includes(profile.mode)||seenModes.has(profile.mode)||!Array.isArray(profile.active)||profile.active.length>600)throw new RangeError('Некорректный список активных заданий');
    seenModes.add(profile.mode);const seenTasks=new Set();
    const active=profile.active.map(task=>{
      if(!task||(task.status!==undefined&&!['active','ready'].includes(task.status))||typeof task.id!=='string'||!idPattern.test(task.id)||seenTasks.has(task.id)||!task.objectives||typeof task.objectives!=='object'||Array.isArray(task.objectives)||Object.keys(task.objectives).length>64)throw new RangeError('Некорректное активное задание');
      seenTasks.add(task.id);const objectives={};
      for(const [id,count] of Object.entries(task.objectives)){
        if(!idPattern.test(id)||!Number.isInteger(count)||count<0||count>1e6||++counters>2000)throw new RangeError('Некорректный прогресс цели задания');
        objectives[id]=count;
      }
      return {id:task.id,objectives,...(task.status==='ready'?{status:'ready'}:{})};
    });
    return {mode:profile.mode,active};
  });
}
export function collectTeamQuests(profiles,catalogs){
  return validateTeamQuests(modes.filter(mode=>profiles[mode]&&catalogs[mode]).map(mode=>{
    const profile=profiles[mode];
    return {mode,active:catalogs[mode].filter(task=>['active','ready'].includes(profile.tasks?.[task.id])).map(task=>({id:task.id,...(profile.tasks[task.id]==='ready'?{status:'ready'}:{}),objectives:Object.fromEntries(task.objectives.filter(o=>Number.isFinite(profile.objectives?.[o.id])).map(o=>[o.id,Math.min(o.count,Math.max(0,Math.floor(profile.objectives[o.id])))]))}))};
  }));
}
export function memberQuestProfile(member,mode){
  const shared=member?.quests?.find(profile=>profile.mode===mode);
  const profile={level:1,faction:'USEC',tasks:{},objectives:{},packed:{},pins:{},player:null,syncAccount:member?.id||'team'};
  for(const task of shared?.active||[]){profile.tasks[task.id]=task.status==='ready'?'ready':'active';Object.assign(profile.objectives,task.objectives);}
  return profile;
}
export function activeMemberTasks(tasks,profile,map=null){
  if(map)return activeRaidTasks(tasks,profile,map);
  return tasks.filter(task=>['active','ready'].includes(profile.tasks?.[task.id]));
}

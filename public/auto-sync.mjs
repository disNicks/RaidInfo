export function startAutoSync(onSnapshot,onError) {
  let pending,positionQueued=false,stopped=false;
  const load=async(positionUpdate)=>{
    try{const r=await fetch('/api/sync',{cache:'no-store'});if(!r.ok)throw new Error('Сервис синхронизации недоступен');await onSnapshot(await r.json(),positionUpdate);}
    catch(e){onError(e);}
  };
  const poll=(positionUpdate=false)=>{
    if(stopped)return;
    if(pending){positionQueued||=positionUpdate;return pending;}
    pending=load(positionUpdate).finally(()=>{
      pending=undefined;
      if(positionQueued){positionQueued=false;return poll(true);}
    });
    return pending;
  };
  const events=new EventSource('/api/sync/events');
  events.addEventListener('position',()=>void poll(true));
  poll();const timer=setInterval(()=>void poll(),2500);
  return {poll,stop:()=>{stopped=true;events.close();clearInterval(timer);}};
}
export async function configureAutoSync(settings) {
  const r=await fetch('/api/sync/config',{method:'POST',headers:{'Content-Type':'application/json','X-RaidInfo':'1'},body:JSON.stringify(settings)});
  if(!r.ok)throw new Error('Не удалось изменить настройки синхронизации');
  return r.json();
}

export async function teamAction(settings){const r=await fetch('/api/team/action',{method:'POST',headers:{'Content-Type':'application/json','X-RaidInfo':'1'},body:JSON.stringify(settings)});const data=await r.json();if(!r.ok)throw new Error(data.error||'Не удалось подключить команду');return data;}

export async function checkEftFolders(){const response=await fetch('/api/sync/folders',{cache:'no-store'});if(!response.ok)throw new Error('Не удалось проверить папки. Убедитесь, что запущена обновлённая версия RaidInfo');return response.json();}

export async function syncTeamMarks(marks){const r=await fetch('/api/team/marks',{method:'POST',headers:{'Content-Type':'application/json','X-RaidInfo':'1'},body:JSON.stringify({marks})});const data=await r.json();if(!r.ok)throw new Error(data.error||'Не удалось передать метки команды');return data;}

export async function syncTeamQuests(quests){const r=await fetch('/api/team/quests',{method:'POST',headers:{'Content-Type':'application/json','X-RaidInfo':'1'},body:JSON.stringify({quests})});const data=await r.json();if(!r.ok)throw new Error(data.error||'Не удалось передать задания команды');return data;}

import {MODES,freshProfile,sanitizeProfile,project,groupMapMarkers,unproject,floorFor,objectiveCount,taskProgress,taskStatus,availability,prerequisiteMet,supplies,orderQuestCards,activeRaidTasks,raidQuestConditions,observedRaid,raidQuestRoute,matchesRaidLocation} from './core.mjs';
import {startAutoSync,configureAutoSync,teamAction,checkEftFolders,syncTeamMarks,syncTeamQuests} from './auto-sync.mjs';
import {teamPanel,teamDialog,teamMarkers,teamRoster,teamMapMarks} from './team-ui.mjs';
import {visibleTeamMembers} from './team.mjs';
import {planTeamQuestRoute} from './team-route.mjs';
import {confirmationShot,nearbyQuestObjectives,createQuestNoticeTracker} from './quest-confirmation.mjs';
import {SCREENSHOT_KEYS,screenshotKeyLabel} from './screenshot-keys.mjs';
import {DEFAULT_SCREENSHOT_INTERVAL,SCREENSHOT_INTERVALS} from './screenshot-intervals.mjs';
import {folderCheckHtml} from './folder-check-ui.mjs';
import {shouldShowFirstRun,firstRunDialog} from './first-run.mjs';
import {spawnLayerSettings,mapSpawnMarkers} from './spawns.mjs';
import {extractMarkers,extractLayerSettings} from './extracts.mjs';
import {transitMarkers} from './transits.mjs';
import {blackDivisionLayer,blackDivisionRoutes} from './bd.mjs';
import {middleMarks} from './map-shortcuts.mjs';
import {overlayViewport,startMapOverlay} from './map-overlay.mjs';
import {collectTeamMarks,visibleTeamMarks,MAX_TEAM_MARKS} from './team-marks.mjs';
import {collectTeamQuests,memberQuestProfile,activeMemberTasks} from './team-quests.mjs';
import {gunsmithPage} from './gunsmith-ui.mjs';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons={coffee:'<path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 9h2a2.5 2.5 0 0 1 0 5h-2M2 22h18M8 2v3M13 2v3"/>',map:'<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16M15 5v16"/>',quests:'<rect x="5" y="4" width="15" height="17" rx="2"/><path d="M9 4V2h7v2M9 9h6M9 13h6M9 17h4"/>',settings:'<path d="m9 3 1-1h4l1 3 3 1 3 1v4l-2 2v3l-2 3h-4l-2 2H7l-1-3-3-2v-4l2-2V7l4-1z"/><circle cx="12" cy="12" r="3"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',check:'<path d="m5 12 4 4L20 5"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2"/>',target:'<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/>',key:'<circle cx="8" cy="8" r="4"/><path d="m11 11 9 9M16 16l3-3M18 18l3-3"/>',box:'<path d="m3 6 9-4 9 4v12l-9 4-9-4zM3 6l9 4 9-4M12 10v12M7 4l10 4"/>',link:'<path d="m10 13 4-4M8 15l-2 2a4 4 0 0 1-5-5l5-5a4 4 0 0 1 6 0m0 2 2-2a4 4 0 0 1 5 5l-5 5a4 4 0 0 1-6 0"/>',compass:'<path d="m12 2 7 19-7-4-7 4zM12 2v15"/>',chevron:'<path d="m9 5 7 7-7 7"/>',exit:'<path d="M9 3H4v18h5M14 7l5 5-5 5M8 12h12"/>',person:'<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',flag:'<path d="M5 21V3c5-5 9 5 14 0v11c-5 5-9-5-14 0"/>',warning:'<path d="m12 3 10 18H2zM12 9v5M12 17v1"/>',folder:'<path d="M3 5h7l2 3h9v12H3z"/>',trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7v1"/>'};
const icon=(name,cls='')=>`<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${icons[name]||icons.info}</svg>`;
const statuses={unknown:'Нет данных','not-started':'Не принято',active:'В работе',ready:'Готово к сдаче',completed:'Завершено',failed:'Провалено'};
const modes={pvp:'PvP',pve:'PvE',season:'Сезон'};
const floorNames={Ground_Level:'Земля',Ground_Floor:'1 этаж',First_Floor:'1 этаж',Second_Floor:'2 этаж',Third_Floor:'3 этаж',Fourth_Floor:'4 этаж',Fifth_Floor:'5 этаж',Underground_Level:'Подземелье',Basement:'Подвал',Bunkers:'Бункеры'};
const state={questOwner:'',page:'map',mode:'pvp',map:null,selected:null,search:'',filter:'all',trader:'',kappa:false,available:false,mobileOpen:false,floor:'all',layers:{quests:true,pmcExtracts:true,scavExtracts:true,sharedExtracts:true,transits:false,pmcSpawns:false,scavSpawns:false,buriedBarrels:false,bd:false,bosses:false,labels:true},profiles:{},cache:{},manifest:null};
let tasks=[],taskById=new Map(),mapById=new Map(),storageWarning=false,toastTimer;
let folderCheckData=null,folderCheckBusy=false,firstRunShown=false,firstRunBusy=false;
let teamData=null,teamBusy=false,marksPublishing=false,lastMarkSignature=null,lastMarkError=null,questsPublishing=false,lastQuestSignature=null,lastQuestError=null,lastQuestViewSignature=null;
let teamRouteEnabled=false,teamRouteCache;
let autoSyncData=null,syncApplied={},syncArchives={},lastAutoContext=null,lastAutoLocation=null;
let appVersion='';
const mapCache=new Map();
let updateOverlay;
let questConfirmation=null,lastQuestConfirmShot=null,questNoticeTracker;
let gunsmithCatalog,gunsmithRequest,gunsmithSelected,gunsmithLoadFailed=false;
const profile=()=>state.profiles[state.mode];
const currentMap=()=>mapById.get(state.map);
const questMember=()=>teamData?.room?.members.find(member=>member.id===state.questOwner&&member.id!==teamData.room.selfId)||null;
const questProfile=()=>questMember()?memberQuestProfile(questMember(),state.mode):profile();

const traderName=id=>state.manifest.traders.find(t=>t.id===id)?.name||'Торговец';
const itemName=id=>state.manifest.items[id]?.name?.replace(/^\w{24} Name$/,'Предмет '+id.slice(0,6))||id;
const mapName=id=>mapById.get(id)?.name||'Другая локация';
function save(){teamRouteCache=null;try{localStorage.setItem('raidinfo.v1',JSON.stringify({schemaVersion:1,profiles:state.profiles,mode:state.mode,map:state.map,layers:state.layers,teamRouteEnabled,lastQuestConfirmShot,syncApplied,syncArchives}));}catch{if(!storageWarning){storageWarning=true;toast('Не удалось сохранить прогресс в браузере.');}}void publishTeamQuests();void updateOverlay?.();}
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3500);}
async function fetchJson(url){const response=await fetch(url);if(!response.ok)throw new Error(`Не удалось загрузить ${url}`);return response.json();}
async function loadMode(mode){state.cache[mode]??=await fetchJson(`/data/${mode}.json`);return state.cache[mode];}
function useTasks(){tasks=state.cache[state.mode];taskById=new Map(tasks.map(t=>[t.id,t]));}
function filteredTasks(page=state.page){const p=questProfile(),ownCatalog=page==='quests'&&!questMember(),list=ownCatalog?tasks:activeMemberTasks(tasks,p,page==='map'?state.map:null);return list.filter(t=>{
  if(ownCatalog){const status=taskStatus(t,p);if(state.filter==='active'&&!['active','ready'].includes(status))return false;if(state.filter==='completed'&&status!=='completed')return false;if(state.questMap&&state.questMap!=='all'&&!t.maps.includes(state.questMap))return false;}
  if(state.trader&&state.trader!==t.trader)return false;
  if(state.kappa&&!t.kappa)return false;
  const haystack=[t.name,traderName(t.trader),...t.objectives.map(o=>o.description),...t.objectives.flatMap(o=>o.items.map(itemName))].join(' ').toLocaleLowerCase('ru');
  return !state.search||haystack.includes(state.search.toLocaleLowerCase('ru'));
}).sort((a,b)=>(taskStatus(b,p)==='active')-(taskStatus(a,p)==='active')||a.level-b.level||a.name.localeCompare(b.name,'ru'));}
function nav(){return `<aside class="sidebar"><div class="brand" title="RaidInfo">R</div><nav class="nav" aria-label="Разделы">${[['map','map','Карта'],['quests','quests','Задания'],['gunsmith','box','Оружейник']].map(([id,i,name])=>`<button data-action="nav" data-page="${id}" class="${state.page===id?'active':''}" ${state.page===id?'aria-current="page"':''}>${icon(i)}<span>${name}</span></button>`).join('')}</nav><div class="sidebar-bottom nav"><button type="button" data-action="support" aria-label="Поддержать RaidInfo" title="Поддержать RaidInfo" aria-haspopup="dialog">${icon('coffee')}<span>Поддержать</span></button><button data-action="settings">${icon('settings')}<span>Настройки</span></button></div></aside>`;}
function render(){
  $('#app').innerHTML=`<div class="shell">${nav()}<header class="app-header"><div class="header-left"><div class="wordmark">RAID<span>INFO</span><small>ПОЛЕВОЙ КОМПАНЬОН</small></div><div class="mode-switch" aria-label="Режим игры">${MODES.map(m=>`<button class="${state.mode===m?'active':''}" data-action="mode" data-mode="${m}" aria-pressed="${state.mode===m}">${modes[m]}</button>`).join('')}</div></div><div class="header-right"><div class="local-status" id="auto-sync-status"><i class="status-dot"></i>${autoSyncData?.enabled&&autoSyncData?.state==='watching'?'Автосинхронизация':'Локальное сохранение'}</div></div></header><main class="main" id="main"></main><footer class="statusbar"><span>RAIDINFO <span class="muted">/</span> ${modes[state.mode]} <span class="muted">/</span> ${tasks.length} заданий · ${state.manifest.maps.length} карт</span><span>Данные: ${new Date(state.manifest.updatedAt).toLocaleDateString('ru-RU')} · <a href="https://tarkov.dev" target="_blank" rel="noopener">Tarkov.dev</a> · карты Shebuka</span><span>Команда · метки и активные квесты</span></footer></div>`;
  renderContent();
}
function taskPanel(){const list=filteredTasks(),member=questMember();return `<section class="task-panel ${state.mobileOpen?'mobile-open':''}" aria-label="Список заданий"><div class="panel-heading between"><h2>${state.page==='map'?'Активные задания на карте':member?'Активные задания':'Каталог заданий'}</h2><span class="count" id="task-count">${list.length}</span></div><div class="search">${icon('search')}<input id="task-search" type="search" placeholder="Название, цель или предмет…" aria-label="Поиск заданий" value="${esc(state.search)}"></div><div class="filters">${state.page==='quests'&&!member?`<div class="tabs" aria-label="Фильтр заданий">${[['all','Все'],['active','В работе'],['completed','Готово']].map(([id,name])=>`<button class="${state.filter===id?'active':''}" data-action="filter" data-filter="${id}" aria-pressed="${state.filter===id}">${name}</button>`).join('')}</div>`:''}<div class="filter-row"><select id="trader-filter" aria-label="Торговец"><option value="">Все торговцы</option>${state.manifest.traders.map(t=>`<option value="${esc(t.id)}" ${state.trader===t.id?'selected':''}>${esc(t.name)}</option>`).join('')}</select><label class="check-label"><input type="checkbox" id="kappa-filter" ${state.kappa?'checked':''}> Каппа</label></div></div><div id="task-list" class="task-list">${questCards(list)}</div>${member?`<div class="team-quest-readonly">Квесты: ${esc(member.name)} · просмотр</div>`:state.page==='map'?`<div class="task-panel-footer"><button class="primary" data-action="raid-preparation">Собрать ${icon('chevron')}</button></div>`:''}</section>`;}
function questCards(list){const member=questMember(),view=questProfile();
  const mapId=state.page==='map'?state.map:state.questMap==='all'?null:state.questMap;
  list=orderQuestCards(list,view,mapId);
  if(!list.length){const shared=member?.quests?.find(p=>p.mode===state.mode);return `<div class="empty-state">${icon('quests')}<strong>${state.page==='quests'&&!member?'Заданий не найдено':'Активных заданий не найдено'}</strong>${member&&!shared?'Участник ещё не передал задания этого режима. Ему нужна обновлённая версия RaidInfo.':state.page==='map'?'На этой карте нет активных заданий выбранного участника.':member?'Нет подтверждённых активных заданий по выбранным фильтрам.':'Попробуйте другую карту или измените фильтры.'}<br><button class="ghost" data-action="reset-filters" style="margin-top:12px">Сбросить фильтры</button></div>`;}
  return list.map(t=>{const p=taskProgress(t,view),status=taskStatus(t,view);return `<article class="quest-card ${state.selected===t.id?'selected':''} ${status==='completed'?'completed':''}" tabindex="0" role="button" aria-label="Открыть: ${esc(t.name)}" data-action="select-task" data-id="${t.id}"><div class="trader-row"><i class="trader-dot"></i><span>${esc(traderName(t.trader))}</span>${t.kappa?'<span class="tag" style="margin-left:auto;padding:1px 4px;font-size:8px">КАППА</span>':''}</div><h3>${esc(t.name)}</h3><div class="quest-meta"><span>${view.syncAccount?'Подтверждено: ':''}${p.done}/${p.total} целей</span><span class="tiny-status">${status==='active'?'● В работе':status==='completed'?'✓ Завершено':statuses[status]}</span></div><div class="progress-line"><i style="width:${100*p.done/Math.max(p.total,1)}%"></i></div></article>`;}).join('');
}
function mapOptions(any=false){return `${any?'<option value="all">Все локации</option>':''}${[...state.manifest.maps].sort((a,b)=>a.name.localeCompare(b.name,'ru')).map(m=>`<option value="${m.id}" ${(any?state.questMap:state.map)===m.id?'selected':''}>${esc(m.name)}</option>`).join('')}`;}
function restrictMapSelection(){if(!state.selected)return;const t=taskById.get(state.selected),status=t?taskStatus(t,questProfile()):null;if(!t||(state.page==='map'?status!=='active':questMember()&&!['active','ready'].includes(status)))state.selected=null;}
function renderContent(){restrictMapSelection();const main=$('#main');
  if(state.page==='gunsmith'){renderGunsmith();return;}
  if(state.page==='map'||state.page==='quests'){
    const map=currentMap();const qPage=state.page==='quests';
    main.innerHTML=`<div class="workspace ${qPage?'task-workspace':''}"><div class="workspace-title"><div class="workspace-controls flex"><button data-action="team" id="team-button" class="button-icon">Команда</button>${qPage?(questMember()?'':`<select class="map-select" id="quest-map-select" aria-label="Выбор карты">${mapOptions(true)}</select>`):`<select class="map-select" id="map-select" aria-label="Выбор карты">${mapOptions()}</select>`}</div><div class="map-title-row"><div><div class="eyebrow">ОПЕРАЦИИ / ${qPage?'ЗАДАНИЯ':'КАРТЫ'}</div><h1>${qPage?(questMember()?'Активные задания':'Журнал заданий'):'Карта рейда'}</h1><p>${qPage?'Цели, условия и цепочки торговцев':'Ориентируйтесь. Выполняйте задачи. Возвращайтесь.'}</p></div></div></div>${taskPanel()}${qPage?`<section class="details-page ${state.selected?'has-task':' '}" id="quest-detail">${state.selected?detailHtml(taskById.get(state.selected),false):`<div class="empty-state">${icon('quests')}<strong>Ваш следующий шаг</strong>Выберите задание слева: здесь появятся цели, требования, нужные предметы и цепочка квестов.</div>`}</section>`:`<section class="map-area" id="map-area" aria-label="Интерактивная карта ${esc(map.name)}"><svg class="map-canvas" id="map-canvas" role="group" aria-label="${esc(map.name)}: карта с целями заданий, выходами и метками"></svg><div class="map-top"><div class="map-badge">${icon('map')}<div><strong>${esc(map.name)}</strong><small>${map.duration} мин · ${esc(map.players)} игроков · ${modes[state.mode]}</small></div></div><div class="map-top-actions"><button class="button-icon" data-action="position" title="Моё местоположение" aria-label="Моё местоположение">${icon('target')}</button><select id="floor-select" aria-label="Этаж" style="max-width:133px;font-size:11px;padding:9px 7px;background:#1b271deb"><option value="all" ${state.floor==='all'?'selected':''}>Все этажи</option>${[...new Set([map.baseLayer,...map.layers.map(l=>l.id)])].map(id=>`<option value="${id}" ${state.floor===id?'selected':''}>${floorNames[id]||esc(id)}</option>`).join('')}</select></div></div><button class="mobile-tasks" data-action="mobile-tasks">${icon('quests')} Задания · ${filteredTasks().length}</button><div class="map-bottom"><div class="map-layers"><span class="eyebrow">СЛОИ КАРТЫ</span><div class="layer-buttons">${[['quests','Цели'],['pmcExtracts','Выходы ЧВК'],['scavExtracts','Выходы диких'],['sharedExtracts','Общие / совместные'],['transits','Переходы'],['pmcSpawns','Спавны ЧВК'],['scavSpawns','Спавны диких'],['buriedBarrels','Тайники'],['bd','BD'],['bosses','Боссы'],['labels','Подписи']].map(([id,name])=>`<button class="${state.layers[id]?'active':''}" data-action="layer" data-layer="${id}" aria-pressed="${state.layers[id]}"><i class="dot"></i>${name}</button>`).join('')}</div><p id="map-bd-note" class="map-bd-note" aria-live="polite"></p></div><div class="map-zoom"><div class="compass">${icon('compass')}N</div><button data-action="zoom-in" aria-label="Приблизить">+</button><small id="zoom-level">100%</small><button data-action="zoom-out" aria-label="Отдалить">−</button><button data-action="fit-map" title="Вся карта" aria-label="Вся карта">${icon('target')}</button></div></div><div class="map-hint">Колесо — масштаб · двойной клик — центр на себе · нажатие колёсика — метка · два нажатия — враг · M — оверлей в EFT · Delete — удалить свои метки</div><div id="team-map-panel">${teamPanel(teamData,map,state.mode,state.questOwner,teamRouteEnabled)}</div><div id="map-detail">${state.selected?detailHtml(taskById.get(state.selected),true):''}</div><div id="map-popup"></div><div class="map-loading" id="map-loading">Загрузка векторной карты…</div></section>`}</div>`;
    if(!qPage)mountMap();
  }
}
function renderGunsmith(){
  const main=$('#main');
  if(!gunsmithCatalog){
    main.innerHTML=`<section class="gunsmith-page"><header class="gunsmith-header"><h1>Оружейник</h1></header><div class="gunsmith-load">${gunsmithLoadFailed?'<p>Не удалось загрузить каталог сборок.</p><button data-action="gunsmith-retry">Повторить</button>':'<p role="status">Загрузка сборок…</p>'}</div></section>`;
    if(!gunsmithRequest&&!gunsmithLoadFailed){
      gunsmithRequest=fetchJson('/data/gunsmith.json').then(data=>{gunsmithCatalog=data;}).catch(()=>{gunsmithLoadFailed=true;}).finally(()=>{
        gunsmithRequest=null;
        if(state.page==='gunsmith')renderGunsmith();
      });
    }
    return;
  }
  const {html,selectedId}=gunsmithPage(gunsmithCatalog,state.mode,tasks,profile(),gunsmithSelected,traderName);
  const layout=$('.gunsmith-layout'),listTop=$('.gunsmith-list')?.scrollTop||0,detailTop=$('.gunsmith-detail')?.scrollTop||0;
  const sameBuild=layout?.dataset.selected===selectedId&&layout?.dataset.mode===state.mode;
  const expanded=sameBuild?[...layout.querySelectorAll('.gunsmith-alternatives[open]')].map(details=>details.parentElement.id):[];
  const focused=document.activeElement?.closest('.gunsmith-task')?.dataset.id;
  gunsmithSelected=selectedId;
  main.innerHTML=html;
  if(layout&&$('.gunsmith-layout')){
    $('.gunsmith-list').scrollTop=listTop;
    if(sameBuild){
      for(const id of expanded){
        const details=document.getElementById(id)?.querySelector('.gunsmith-alternatives');
        if(details)details.open=true;
      }
      $('.gunsmith-detail').scrollTop=detailTop;
    }
  }
  if(focused)$('.gunsmith-task[data-id="'+CSS.escape(focused)+'"]')?.focus({preventScroll:true});
}
function detailHtml(t,floating){if(!t)return '';const p=questProfile(),readOnly=!!questMember(),progress=taskProgress(t,p),status=taskStatus(t,p);
  return `<${floating?'aside':'div'} class="${floating?'inspector':'full-detail'}" aria-label="Детали задания"><div class="detail-header"><button class="close ghost" data-action="close-detail" aria-label="Закрыть задание">${icon('close')}</button><div class="eyebrow">${esc(traderName(t.trader))} · УРОВЕНЬ ${t.level}</div><h2>${esc(t.name)}</h2><div class="detail-meta"><span class="tag grey">${t.xp.toLocaleString('ru-RU')} XP</span>${t.kappa?'<span class="tag">КАППА</span>':''}<span class="tag ${status==='active'?'blue':status==='completed'?'green':'grey'}">${statuses[status]}</span></div><div class="progress-line" style="margin-top:15px"><i style="width:${status==='completed'?100:100*progress.done/Math.max(progress.total,1)}%"></i></div></div><div class="detail-scroll"><h3>Цели · ${progress.done}/${progress.total}</h3>${p.syncAccount?`<p class="sync-note">${readOnly?'Показан прогресс, переданный участником. «?» — счётчик неизвестен.':'«?» — нет данных о счётчике. Прогресс отдельных целей отмечается вручную.'}</p>`:''}${t.objectives.map((o,index)=>{const done=objectiveCount(o,p)>=o.count;return `<div class="objective ${done?'done':''}"><input type="checkbox" aria-label="${esc(o.description)}" data-objective="${o.id}" ${readOnly?'disabled':''} ${done?'checked':''}><div class="objective-text">${esc(o.description)}<div class="objective-info">${p.syncAccount&&!Object.hasOwn(p.objectives,o.id)?'<span class="tag grey">Нет данных</span>':''}${o.optional?'<span class="tag grey">Необязательно</span>':''}${o.foundInRaid?'<span class="tag">Найдено в рейде</span>':''}${o.count>1?`<span class="counter"><button data-action="counter" data-id="${o.id}" data-delta="-1" ${readOnly?'disabled':''} aria-label="Уменьшить счётчик">−</button><span>${objectiveDisplay(o,p)}/${o.count}</span><button data-action="counter" data-id="${o.id}" data-delta="1" ${readOnly?'disabled':''} aria-label="Увеличить счётчик">+</button></span>`:''}${o.locations.length?`<button data-action="focus-objective" data-id="${t.id}" data-index="${index}">${icon('pin')} На карте</button>`:''}</div></div></div>`;}).join('')}<div class="detail-section"><h3>Взять с собой</h3>${supplies([t],p).length?supplies([t],p).map(i=>`<div class="item-chip">${icon(i.kind==='key'?'key':'box')} ${esc(itemName(i.id))} ${i.count>1?'× '+i.count:''}${i.alternative?' · альтернатива':''}</div>`).join(''):'<p>В базе нет дополнительных ключей и предметов для закладки.</p>'}</div><div class="detail-section"><h3>Условия и цепочка</h3><ul class="requirements"><li><span class="tag ${p.level>=t.level?'green':'grey'}">Уровень ${t.level} ${p.level>=t.level?'✓':''}</span>${t.faction!=='Any'?` <span class="tag grey">${esc(t.faction)}</span>`:''}</li>${t.requirements.map(r=>`<li><button data-action="select-task" data-id="${esc(r.task)}">${icon(prerequisiteMet(r,p)?'check':'quests')} ${esc(taskById.get(r.task)?.name||'Предыдущее задание')} <span class="muted">${r.status.includes('failed')?'· провалить':r.status.includes('active')?'· принять':'· завершить'}</span></button></li>`).join('')}</ul>${t.traderRequirements.length?`<p style="margin-top:9px">${t.traderRequirements.map(r=>`${esc(traderName(r.trader))}: ${r.requirementType==='level'?'уровень лояльности':'репутация'} ${esc(r.compareMethod)} ${r.value}`).join('<br>')}</p>`:''}${t.otherRequirements.length?'<p style="margin-top:9px">Есть дополнительные условия игры (диалоги или скрытый прогресс). Доступность уточняйте у торговца.</p>':''}${tasks.some(q=>q.requirements.some(r=>r.task===t.id))?`<div class="detail-section"><h3>Следующие задания</h3><ul class="requirements">${tasks.filter(q=>q.requirements.some(r=>r.task===t.id)).map(q=>`<li><button data-action="select-task" data-id="${q.id}">${icon('chevron')}${esc(q.name)}</button></li>`).join('')}</ul></div>`:''}</div><div class="detail-section"><a class="page-link" href="${esc(t.wiki)}" target="_blank" rel="noopener">Открыть руководство в Wiki ↗</a></div></div><div class="detail-actions">${readOnly?`<span class="sync-note">Квесты ${esc(questMember().name)} · только просмотр</span>`:`<select data-task-status="${t.id}" aria-label="Статус задания">${Object.entries(statuses).map(([s,label])=>`<option value="${s}" ${status===s?'selected':''}>${label}</option>`).join('')}</select>${status!=='completed'?`<button data-action="complete-task" data-id="${t.id}" title="Завершить задание" aria-label="Завершить задание">${icon('check')}</button>`:''}`}</div></${floating?'aside':'div'}>`;
}
function raidKey(snapshot){
  const raid=observedRaid(snapshot);
  return raid?JSON.stringify([raid.key,raid.mode,raid.location,raid.raidStartedAt]):'';
}
function raidPreparationHtml(){
  const map=currentMap(),p=profile();
  const items=supplies(activeRaidTasks(tasks,p,map.id),p,map.id).filter(item=>item.count>0);
  const conditions=raidQuestConditions(tasks,p,map.id);
  const packing=items.map(item=>{
    const key=item.kind+'-'+item.id,packed=!!p.packed[key];
    const kind={key:'Ключ',marker:'Маркер',plant:'Для закладки'}[item.kind];
    return `<li class="supply-row ${packed?'packed':''}"><input type="checkbox" data-packed="${esc(key)}" aria-label="Упаковано: ${esc(itemName(item.id))}" ${packed?'checked':''}><span class="item-icon">${icon(item.kind==='key'?'key':'box')}</span><div><strong>${esc(itemName(item.id))}</strong><small>${esc(kind)}${item.alternative?' · один из вариантов':''}</small></div><span class="quantity">×${item.count}</span></li>`;
  }).join('');
  const requirements=conditions.map(({task,conditions})=>
    `<li class="raid-condition"><strong>${esc(task.name)}</strong>${conditions.map(({description,types})=>
      `<div><span class="muted">${types.map(esc).join(' · ')}</span><p>${esc(description)}</p></div>`).join('')}</li>`).join('');
  return `<div class="raid-preparation"><section><h3>Что взять с собой</h3>${packing?`<ul class="raid-preparation-list">${packing}</ul>`:'<p>Для активных заданий здесь нет предметов для подготовки.</p>'}</section><section><h3>Особые условия</h3>${requirements?`<ul class="raid-preparation-list">${requirements}</ul>`:'<p>В описаниях активных заданий для этой карты не указаны особые условия.</p>'}</section></div>`;
}
function openRaidPreparation(){
  modal(`Подготовка к рейду · ${esc(currentMap().name)}`,raidPreparationHtml());
  $('#modal').dataset.view='raid-preparation';
}
const camera={view:null,mapId:null,fit:null,svg:null,token:0,markers:[],grouped:[],drag:null,pointers:new Map(),pinch:null};
const canExpandQuestZone=()=>camera.view&&camera.fit&&camera.view.w<=camera.fit.w*.4;
function clearQuestSelection(){
  if(!state.selected){$('#map-popup')?.replaceChildren();return;}
  state.selected=null;
  refreshPanels({selectionOnly:true});
}
function fitView(map){const area=$('#map-area'),w=area?.clientWidth||900,h=area?.clientHeight||600;let width=map.viewBox[2]*1.13,height=map.viewBox[3]*1.13;if(width/height<w/h)width=height*w/h;else height=width*h/w;return {x:map.viewBox[0]+map.viewBox[2]/2-width/2,y:map.viewBox[1]+map.viewBox[3]/2-height/2,w:width,h:height};}
async function mountMap(){const token=++camera.token,map=currentMap();camera.svg=$('#map-canvas');
  if(camera.mapId!==map.id){camera.mapId=map.id;camera.fit=fitView(map);camera.view={...camera.fit};}
  else{const old=camera.view;camera.fit=fitView(map);if(old)camera.view={...old,h:old.w*camera.fit.h/camera.fit.w};else camera.view={...camera.fit};}
  try {
    const markup = await loadMapSvg(map);
    if (token !== camera.token || state.page !== 'map') return;
    const drawing = mapDrawing(markup);
    camera.svg.replaceChildren(drawing);
    for (const id of ['map-labels','map-bd-routes','map-route','map-markers','map-teammates','map-shared-marks']) {
      const layer = document.createElementNS('http://www.w3.org/2000/svg','g');
      layer.id = id;
      camera.svg.appendChild(layer);
    }
    applyFloor();attachMapEvents();updateCamera();$('#map-loading')?.remove();
  }catch(e){if(token===camera.token&&$('#map-loading'))$('#map-loading').textContent=e.message;}
}
async function loadMapSvg(map) {
  if (!mapCache.has(map.id)) {
    const response = await fetch('/maps/'+map.slug+'.svg');
    if (!response.ok) throw new Error('Карта недоступна');
    mapCache.set(map.id,await response.text());
  }
  return mapCache.get(map.id);
}
function mapDrawing(markup) {
  const doc = new DOMParser().parseFromString(markup,'image/svg+xml');
  const drawing = document.createElementNS('http://www.w3.org/2000/svg','g');
  drawing.classList.add('map-drawing');
  for (const child of doc.documentElement.children) drawing.appendChild(document.importNode(child,true));
  return drawing;
}
function applyFloor(drawing=camera.svg?.querySelector('.map-drawing'),map=currentMap(),floor=state.floor) {
  for (const group of drawing?.children ?? []) {
    if (group.localName !== 'g') continue;
    const visible = floor==='all' || group.id===map.baseLayer || group.dataset.keepWithGroup===map.baseLayer || group.id===floor || group.id==='Stairs_Common';
    group.style.display = visible ? '' : 'none';
  }
}
function updateCamera(){if(!camera.svg?.isConnected||!camera.view)return;const v=camera.view;camera.svg.setAttribute('viewBox',`${v.x} ${v.y} ${v.w} ${v.h}`);renderMarkers();const zoom=$('#zoom-level');if(zoom)zoom.textContent=Math.round(camera.fit.w/v.w*100)+'%';}
function zoomMap(factor,center){const v=camera.view;if(!v)return;const map=currentMap(),c=center||{x:v.x+v.w/2,y:v.y+v.h/2};const nw=Math.max(camera.fit.w/15,Math.min(camera.fit.w*2.5,v.w/factor)),scale=nw/v.w;camera.view={x:c.x+(v.x-c.x)*scale,y:c.y+(v.y-c.y)*scale,w:nw,h:v.h*scale};clampCamera(map);updateCamera();}
function clampCamera(map){const v=camera.view;v.x=Math.max(map.viewBox[0]-v.w*.8,Math.min(map.viewBox[0]+map.viewBox[2]-v.w*.2,v.x));v.y=Math.max(map.viewBox[1]-v.h*.8,Math.min(map.viewBox[1]+map.viewBox[3]-v.h*.2,v.y));}
function clientToSvg(e){const rect=camera.svg.getBoundingClientRect(),v=camera.view;return {x:v.x+(e.clientX-rect.left)/rect.width*v.w,y:v.y+(e.clientY-rect.top)/rect.height*v.h};}
function attachMapEvents(){const svg=camera.svg;
  const mode=state.mode,map=currentMap();
  const marks = middleMarks((point,kind) => {
    if (svg.isConnected && camera.svg===svg && state.mode===mode && state.map===map.id) addPin(point,kind);
  });
  svg.addEventListener('auxclick',e=>{if(e.button===1)e.preventDefault();});
  svg.addEventListener('wheel',e=>{e.preventDefault();zoomMap(e.deltaY<0?1.18:1/1.18,clientToSvg(e));},{passive:false});
  svg.addEventListener('pointerdown',e=>{if(e.button===1){e.preventDefault();return;}if(e.button!==0)return;camera.pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(e.target.closest('[data-marker],[data-action="team-focus"],[data-action="team-mark"]'))return;svg.setPointerCapture(e.pointerId);camera.drag={x:e.clientX,y:e.clientY,view:{...camera.view},moved:false};if(camera.pointers.size===2){const [a,b]=[...camera.pointers.values()];camera.pinch={distance:Math.hypot(a.x-b.x,a.y-b.y)};}});
  svg.addEventListener('pointermove',e=>{if(!camera.pointers.has(e.pointerId))return;camera.pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});if(camera.pointers.size===2&&camera.pinch){const [a,b]=[...camera.pointers.values()],distance=Math.hypot(a.x-b.x,a.y-b.y);if(distance>0){zoomMap(distance/camera.pinch.distance);camera.pinch.distance=distance;}return;}if(!camera.drag)return;const d=camera.drag,rect=svg.getBoundingClientRect();if(Math.abs(e.clientX-d.x)+Math.abs(e.clientY-d.y)>4)d.moved=true;camera.view={...d.view,x:d.view.x-(e.clientX-d.x)/rect.width*d.view.w,y:d.view.y-(e.clientY-d.y)/rect.height*d.view.h};clampCamera(currentMap());updateCamera();});
  svg.addEventListener('pointerup',e=>{
    if (e.button===1) {
      e.preventDefault();
      marks.click(clientToSvg(e),e.clientX,e.clientY,e.timeStamp);
      return;
    }
    camera.pointers.delete(e.pointerId);camera.pinch=null;camera.lastMoved=camera.drag?.moved;camera.drag=null;
  });
  svg.addEventListener('pointercancel',e=>{marks.cancel();camera.pointers.delete(e.pointerId);camera.pinch=null;camera.drag=null;});
  svg.addEventListener('dblclick',e=>{
    if(e.button!==0||e.ctrlKey||e.shiftKey||e.altKey||e.metaKey||e.target.closest('[data-marker],[data-action="team-focus"],[data-action="team-mark"]'))return;
    e.preventDefault();
    centerPlayer();
  });
  svg.addEventListener('click',e=>{const marker=e.target.closest('[data-marker],[data-action="team-focus"],[data-action="team-mark"]');if(!camera.lastMoved){if(marker)openMarker(Number(marker.dataset.marker));else clearQuestSelection();}camera.lastMoved=false;});
  svg.addEventListener('keydown',e=>{const marker=e.target.closest('[data-marker],[data-action="team-focus"],[data-action="team-mark"]');if(marker&&['Enter',' '].includes(e.key)){e.preventDefault();openMarker(Number(marker.dataset.marker));}if(e.key==='+'||e.key==='=')zoomMap(1.3);if(e.key==='-')zoomMap(1/1.3);});
}
function currentTeamRoute(map){
  if(!teamRouteEnabled||!teamData?.room)return null;
  if(teamRouteCache?.map!==map.id||teamRouteCache?.mode!==state.mode){
    teamRouteCache={map:map.id,mode:state.mode,plan:planTeamQuestRoute(tasks,profile(),map,state.mode,autoSyncData,teamData)};
  }
  return teamRouteCache.plan;
}
function allMapMarkers(teamRoute){const map=currentMap(),p=questProfile(),out=[];
  if(state.layers.quests&&teamRoute){
    const selectedOwner=state.questOwner||teamData.room.selfId;
    for(const goal of teamRoute.markers)out.push({...goal,type:'quest',
      selected:goal.taskId===state.selected&&goal.owners.some(owner=>owner.id===selectedOwner)});
  }else if(state.layers.quests)for(const t of filteredTasks('map'))for(const [oi,o] of t.objectives.entries())if(objectiveCount(o,p)<o.count&&taskStatus(t,p)!=='completed')for(const [i,l] of o.locations.entries())if(l.map===state.map)out.push({id:o.id+'-'+i,type:'quest',taskId:t.id,objectiveIndex:oi,description:o.description,name:t.name,position:l.position,selected:t.id===state.selected,active:taskStatus(t,p)==='active'});
  out.push(...extractMarkers(map.extracts,state.layers));
  out.push(...transitMarkers(map.transits,state.layers));
  out.push(...mapSpawnMarkers(map,state.layers));
  if (state.layers.buriedBarrels) {
    for (const position of map.buriedBarrels ?? []) {
      out.push({
        type:'buried-barrel',
        name:'Вкопанная бочка',
        description:'Возможное место появления тайника в рейде.',
        position,
      });
    }
  }
  if (state.layers.bosses) {
    for (const b of map.bosses) {
      if (!/^(blackDivision|pmcBotBlackDiv(?:Season)?|bossBullyBlackDiv)-/.test(b.id)) out.push({...b,type:'boss'});
    }
  }
  for(const pin of profile().pins[state.map]||[])out.push({id:pin.id,type:pin.kind==='enemy'?'enemy':'pin',name:pin.label,position:pin});
  return out.filter(m=>state.floor==='all'||(m.spawnFloor||floorFor(m.position,map))===state.floor);
}
function mapScene(map,unit,revealSelected=false) {
  const radius = 11*unit;
  const bd = blackDivisionLayer(map,state.mode,state.floor,state.layers.bd);
  const teamRoute=currentTeamRoute(map);
  const grouped=groupMapMarkers(allMapMarkers(teamRoute),map,radius*1.9,{revealSelected});
  let markers=grouped.map((group,index)=>{
    const colors={quest:group.selected?'#b5ff56':'#c1aa6a','extract-pmc':'#86bda5','extract-scav':'#e8b472','extract-shared':'#c7a4e8',transit:'#83d4e2','spawn-pmc':'#82bdec','spawn-scav':'#e8b472','spawn-shared':'#c7a4e8',boss:'#d6947f','buried-barrel':'#6cdec2',pin:'#b9a2d6',enemy:'#ef7272'};
    const {x,y,selected,members}=group;
    const markerRadius=group.expanded?radius*.65:radius;
    const owners=[...new Map(members.flatMap(marker=>(marker.owners||[]).map(owner=>[owner.id,owner]))).values()];
    const color=(owners.length&&!owners.some(owner=>owner.self)?owners[0].color:colors[group.type]);
    const ownerDots=owners.length>1?owners.map((owner,i)=>
      `<circle cx="${x+(i-(owners.length-1)/2)*radius*.47}" cy="${y+radius*.88}" r="${radius*.21}" fill="${owner.color}" stroke="#15231b"/>`).join(''):'';
    const glyph=members.length>1?members.length:{quest:'◆','extract-pmc':'↗','extract-scav':'↗','extract-shared':'⇄',transit:'⇢','spawn-pmc':'▲','spawn-scav':'●','spawn-shared':'◇',boss:'!','buried-barrel':'▤',pin:'⚑',enemy:'×'}[group.type];
    const label=(members.length>1?`${members.length} точек: ${members[0].name}`:members[0].name)+
      (owners.length?' · '+owners.map(owner=>owner.self?'Вы':owner.name).join(', '):'');
    const zoneClass=group.expanded?' quest-site-expanded':members.length===1&&members[0].originals?' quest-site-zone':'';
    return `<g class="map-marker${selected?' selected':''}${zoneClass}" data-marker="${index}" data-marker-type="${group.type}" role="button" tabindex="0" aria-label="${esc(label)}">`+
      `<circle cx="${x}" cy="${y}" r="${markerRadius*(selected?1.65:1.35)}" fill="${color}" opacity="${selected?.32:.1}"/>`+
      `<circle class="marker-ring" cx="${x}" cy="${y}" r="${markerRadius}" fill="#15231b" stroke="${color}" stroke-width="${group.expanded?1.5:selected?3:1.3}"/>`+
      `<text class="marker-text" x="${x}" y="${y}" fill="${color}" font-size="${markerRadius*(members.length>1?1:1.15)}">${glyph}</text>${ownerDots}</g>`;
  }).join('');
  const player=teamData?.room?null:profile().player;if(player?.map===map.id){const p=project(player,map),angle=player.heading+map.rotation;markers+=`<g aria-label="Ваша позиция"><circle cx="${p.x}" cy="${p.y}" r="${radius*2}" fill="#87c7e4" opacity=".13"/><circle cx="${p.x}" cy="${p.y}" r="${radius*1.25}" fill="#162b31" stroke="#96d5ed" stroke-width="1.5"/><path d="M ${p.x} ${p.y-radius*.9} L ${p.x+radius*.65} ${p.y+radius*.7} L ${p.x} ${p.y+radius*.4} L ${p.x-radius*.65} ${p.y+radius*.7} Z" fill="#b5e4f5" transform="rotate(${angle} ${p.x} ${p.y})"/></g>`;}
  const labels=state.layers.labels?map.labels.map(l=>{const p=project({x:l.position[0],z:l.position[1]},map);return `<text class="map-label" x="${p.x}" y="${p.y}" font-size="${10*unit}" text-anchor="middle">${esc(l.text)}</text>`;}).join(''):'';
  const route=teamRoute?(state.layers.quests?teamRoute:{start:null,stops:[]}):
    (questMember()?{start:null,stops:[]}:raidQuestRoute(tasks,profile(),map,state.mode,autoSyncData));
  const stops=route.stops.map(stop=>project(stop.position,map));
  const path=stops.length&&route.start?[project(route.start,map),...stops]:stops;
  const line=path.length>1?`<polyline points="${path.map(({x,y})=>x+','+y).join(' ')}" fill="none" stroke="${teamRoute?'#b7dba9':'#e2d29a'}" stroke-width="${2*unit}" stroke-dasharray="${6*unit} ${5*unit}" opacity=".8"/>`:'';
  const goalKey=({taskId,objectiveIndex,position:{x,y,z}})=>[taskId,objectiveIndex,x,y,z].join(':');
  const expandedGoals=new Set(grouped.filter(group=>group.expanded).flatMap(group=>group.members.map(goalKey)));
  const questRoute=line+stops.map(({x,y},index)=>{
    const stop=route.stops[index],owners=stop.owners;
    if((stop.goals||[stop]).some(goal=>expandedGoals.has(goalKey(goal))))return '';
    const color=owners&&!owners.some(owner=>owner.self)?owners[0].color:'#e8dba9';
    return `<circle cx="${x}" cy="${y}" r="${4*unit}" fill="${color}"/><text class="marker-text" x="${x+radius*1.5}" y="${y-radius*1.5}" fill="${color}" stroke="#152316" paint-order="stroke" stroke-width="${2*unit}" font-size="${11*unit}">${index+1}</text>`;
  }).join('');
  return {grouped, note:bd.note, parts:{
    'map-labels':labels,
    'map-bd-routes':blackDivisionRoutes(bd.routes,map,unit),
    'map-route':questRoute,
    'map-markers':markers,
    'map-teammates':teamMarkers(teamData,map,state.mode,state.floor,unit,radius),
    'map-shared-marks':teamMapMarks(teamData,map,state.mode,state.floor,unit,radius),
  }};
}
function renderMarkers() {
  if (!$('#map-markers') || !camera.view) return;
  const unit = camera.view.w/(camera.svg.clientWidth||1000);
  const {grouped,note,parts} = mapScene(currentMap(),unit,canExpandQuestZone());
  camera.grouped = grouped;
  const legend = $('#map-bd-note');
  if (legend.textContent !== note) legend.textContent = note;
  for (const [id,markup] of Object.entries(parts)) document.getElementById(id).innerHTML=markup;
}
async function getOverlayFrame() {
  const map = currentMap();
  const markup = await loadMapSvg(map);
  if (map !== currentMap()) return getOverlayFrame();
  const mode = state.mode, floor = state.floor;
  const viewport = overlayViewport(map);
  const {parts} = mapScene(map,viewport.view.w/viewport.width);
  const context = [map.id,mode,floor].join(':');
  return {...viewport, map:map.id, mode, floor, context, parts,
    signature:context+'|'+Object.values(parts).join('|'),
    drawing:() => {
      const drawing = mapDrawing(markup);
      applyFloor(drawing,map,floor);
      return drawing;
    },
  };
}
function openMarker(index){const g=camera.grouped[index];if(!g)return;
  if(g.members.length>1){$('#map-popup').innerHTML=`<div class="map-tooltip"><button class="ghost close" data-action="close-popup" aria-label="Закрыть">${icon('close')}</button><h3>${g.members.length} точек рядом</h3><div class="marker-list">${g.members.map((m,i)=>`<button data-action="marker-member" data-cluster="${index}" data-index="${i}">${esc(m.name)}${m.description?`<br><span class="muted">${esc(m.description)}</span>`:''}</button>`).join('')}</div><button data-action="cluster-zoom" data-index="${index}">Приблизить область</button></div>`;return;}
  showMarker(g.members[0]);
}
function showMarker(m){
  if(!m)return;
  if(m.type==='quest'){
    if(!m.owners||m.owners.length===1&&m.owners[0].id===(state.questOwner||teamData?.room?.selfId)){selectTask(m.taskId);return;}
    const descriptions=[...new Set((m.goals||[m]).map(goal=>goal.description))];
    $('#map-popup').innerHTML=`<div class="map-tooltip"><button class="ghost close" data-action="close-popup" aria-label="Закрыть">${icon('close')}</button><h3>${esc(m.name)}</h3>${descriptions.map(description=>`<p>${esc(description)}</p>`).join('')}<div class="marker-list">${m.owners.map(owner=>`<button data-action="team-quests" data-id="${esc(owner.id)}" data-task="${esc(m.taskId)}"><i class="team-quest-color" style="background:${owner.color}"></i>${esc(owner.self?'Ваше задание':owner.name)}</button>`).join('')}</div></div>`;
    return;
  }
  const subtitle=m.type==='transit'?`Переход в локацию «${m.destination}».${m.conditions?' Условия: '+m.conditions:''}`:m.type.startsWith('extract-')?`Выход · ${m.faction==='scav'?'Дикий':m.faction==='pmc'?'ЧВК':'ЧВК и дикие (общий / совместный)'}. Доступность и условия проверяйте в текущем рейде.`:m.type==='boss'?`Место возможного появления · шанс по данным базы ${Math.round(m.chance*100)}%`:m.type==='enemy'?'Враг · ваша отметка':m.type==='pin'?'Ваша сохранённая метка':m.description||'Возможная точка появления игрока.';
  $('#map-popup').innerHTML=`<div class="map-tooltip"><button class="ghost close" data-action="close-popup" aria-label="Закрыть">${icon('close')}</button><h3>${esc(m.name)}</h3><p>${esc(subtitle)}</p><p>X ${m.position.x.toFixed(1)} · Z ${m.position.z.toFixed(1)}</p>${['pin','enemy'].includes(m.type)?`<button class="danger" data-action="delete-pin" data-id="${esc(m.id)}">Удалить метку</button>`:''}</div>`;
}
function focusPosition(position,{horizontalAnchor=.38,zoom=true}={}){
  if(!camera.view)return;
  const point=project(position,currentMap());
  if(zoom){
    camera.view.w=Math.min(camera.view.w,camera.fit.w*.4);
    camera.view.h=camera.view.w*camera.fit.h/camera.fit.w;
  }
  camera.view.x=point.x-camera.view.w*horizontalAnchor;
  camera.view.y=point.y-camera.view.h*.5;
  updateCamera();
}
function centerPlayer(){
  const player=profile().player;
  if(player?.map!==state.map){toast('На этой карте ещё нет позиции из игрового скриншота');return;}
  focusPosition(player,{horizontalAnchor:.5,zoom:false});
}

function showQuestLocation(id,location,horizontalAnchor){
  if(!location||!mapById.has(location.map)){toast('У этой цели нет точки на доступной карте');return;}
  const change=state.page!=='map'||state.map!==location.map;
  state.page='map';
  state.map=location.map;
  state.floor='all';
  state.selected=id;
  state.mobileOpen=false;
  if(change)render();
  else{
    $('#floor-select').value=state.floor;
    applyFloor();
    refreshPanels({selectionOnly:true});
  }
  focusPosition(location.position,{horizontalAnchor});
}
function addPin(point,kind='pin',mode=state.mode,map=currentMap()) {
  const target = state.profiles[mode];
  if (!target || !map) return;
  const count = Object.values(state.profiles).reduce((n,p)=>n+Object.values(p.pins||{}).reduce((sum,pins)=>sum+pins.length,0),0);
  if (teamData?.room && count>=MAX_TEAM_MARKS) {
    toast('В команде можно передать до 100 своих меток. Удалите лишние.');
    return;
  }
  const position = unproject(point,map);
  const pins = target.pins[map.id] ??= [];
  const number = pins.filter(pin=>pin.kind===kind).length+1;
  pins.push({...position,id:crypto.randomUUID(),kind,label:(kind==='enemy'?'Враг':'Метка')+' '+number});
  save();
  renderMarkers();
  void publishTeamMarks();
  toast(kind==='enemy'?'Враг отмечен':'Метка сохранена');
}
function refreshPanels({selectionOnly=false}={}){
  if(!['map','quests'].includes(state.page)){renderContent();return;}
  restrictMapSelection();
  const list=$('#task-list');
  if(selectionOnly){
    list.querySelector('.quest-card.selected')?.classList.remove('selected');
    if(state.selected)list.querySelector(`.quest-card[data-id="${CSS.escape(state.selected)}"]`)?.classList.add('selected');
  }else{
    const scrollTop=list.scrollTop;
    const filtered=filteredTasks();
    list.innerHTML=questCards(filtered);
    list.scrollTop=scrollTop;
    $('#task-count').textContent=filtered.length;
  }
  $('.task-panel').classList.toggle('mobile-open',state.mobileOpen);
  const onMap=state.page==='map';
  const target=onMap?$('#map-detail'):$('#quest-detail');
  target.innerHTML=state.selected?detailHtml(taskById.get(state.selected),onMap):'';
  target.classList.toggle('has-task',!!state.selected);
  if(selectionOnly)target.scrollTop=0;
  if(onMap){renderMarkers();$('#map-popup').innerHTML='';}
}
function selectTask(id){
  if(!taskById.has(id)){toast('Это задание отсутствует в базе выбранного режима');return;}
  state.selected=id;
  state.mobileOpen=false;
  if(['map','quests'].includes(state.page)){refreshPanels({selectionOnly:true});return;}
  state.page='quests';
  renderContent();
}
function setTaskStatus(id,status){if(questMember())return;const t=taskById.get(id);if(!t||!Object.hasOwn(statuses,status))return;profile().tasks[id]=status;if(['completed','ready'].includes(status))for(const o of t.objectives.filter(o=>!o.optional))profile().objectives[o.id]=o.count;save();refreshPanels();}
function setObjective(id,count){if(questMember())return;const o=tasks.flatMap(t=>t.objectives).find(o=>o.id===id);if(!o)return;profile().objectives[id]=Math.max(0,Math.min(o.count,count));const t=tasks.find(t=>t.objectives.some(o=>o.id===id));if(t&&['completed','ready'].includes(taskStatus(t,profile()))&&count<o.count)profile().tasks[t.id]='active';save();refreshPanels();}

function modal(title,body,foot=''){const d=$('#modal');delete d.dataset.view;d.setAttribute('aria-labelledby','modal-title');d.innerHTML=`<div class="modal-head"><h2 id="modal-title">${title}</h2><button class="ghost button-icon" data-action="close-modal" aria-label="Закрыть">${icon('close')}</button></div><div class="modal-body">${body}</div>${foot?`<div class="modal-foot">${foot}</div>`:''}`;if(!d.open)d.showModal();}
function openFirstRun(){
  firstRunShown=true;const content=firstRunDialog(autoSyncData,folderCheckData,{busy:folderCheckBusy});modal('Первый запуск RaidInfo',content.body,content.foot);$('#modal').dataset.view='first-run';
  const button=$('[data-action="check-eft-folders"]');if(button&&!folderCheckBusy)void runFolderCheck(button);
}
async function saveFirstRun(button){
  if(firstRunBusy)return;firstRunBusy=true;button.disabled=true;const select=$('#setup-screenshot-key'),key=select.value;select.disabled=true;
  const status=$('#first-run-status');if(status)status.textContent='Сохраняю настройку и проверяю клавишу EFT…';
  try{const data=await configureAutoSync({screenshotKey:key,setupCompleted:true});await acceptAutoSnapshot(data);
    if(!data.setupCompleted||data.setupKeyVerified!==true){const result=$('#first-run-status');if(result)result.textContent=data.autoScreenshot?.detail||'Не удалось подтвердить клавишу EFT. Проверьте назначение в игре или выберите «Позже».';return;}
    if($('#modal').dataset.view==='first-run'){$('#modal').close();state.page='map';state.selected=null;render();}toast('Первоначальная настройка сохранена');
  }catch(e){const result=$('#first-run-status');if(result)result.textContent=e.message;else toast(e.message);}
  finally{firstRunBusy=false;button.disabled=false;select.disabled=false;}
}
function supportDialog(){
  modal('Поддержать RaidInfo',
    '<p>Если хотите поддержать проект, спасибо! Ваши пожертвования помогут мне оплачивать сервер и дальше поддерживать онлайн-функции RaidInfo.</p>',
    '<a class="support-link" href="https://www.donationalerts.com/r/disnicks" target="_blank" rel="noopener noreferrer">Поддержать</a>');
  $('#modal').dataset.view='support';
}
function settings(){
  modal('Настройки',`<div id="auto-sync-summary">${autoStatusHtml()}</div><section class="settings-section"><button data-action="check-eft-folders" ${folderCheckBusy?'disabled':''}>${folderCheckBusy?'Проверяю папки…':'Проверить папки EFT'}</button><div id="eft-folder-check" aria-live="polite">${folderCheckHtml(folderCheckData)}</div></section><p id="settings-version" class="settings-version"${appVersion?'':' hidden'}>${appVersion?'Версия RaidInfo '+esc(appVersion):''}</p>`);
  $('#modal').dataset.view='settings';
  if(!folderCheckData&&!folderCheckBusy)void runFolderCheck($('[data-action="check-eft-folders"]'));
}
async function runFolderCheck(button){
  if(folderCheckBusy)return;folderCheckBusy=true;button.disabled=true;button.textContent='Проверяю папки…';
  const target=$('#eft-folder-check');if(target)target.innerHTML='<p role="status">Проверяю доступ к папкам EFT…</p>';
  try{folderCheckData=await checkEftFolders();const result=$('#eft-folder-check');if(result)result.innerHTML=folderCheckHtml(folderCheckData);}
  catch(e){const result=$('#eft-folder-check');if(result)result.innerHTML=`<p class="notice">${esc(e.message)}</p>`;else toast(e.message);}
  finally{folderCheckBusy=false;const current=$('[data-action="check-eft-folders"]');if(current){current.disabled=false;current.textContent='Проверить папки EFT';}}
}
function positionModal(){const player=profile().player;modal('Ваша позиция',`<p>Текущая карта: <strong>${esc(currentMap().name)}</strong>.</p>${player?.map===state.map?`<div class="notice">X ${player.x.toFixed(2)} · Y ${player.y.toFixed(2)} · Z ${player.z.toFixed(2)}<br>Из игрового скриншота · ${player.at?new Date(player.at).toLocaleTimeString('ru-RU'):''}</div>`:'<p>Позиция появится после игрового скриншота. Автоматическое сохранение позиции включается в настройках.</p>'}`,`<button data-action="settings">Настройки</button>${player?.map===state.map?'<button data-action="center-player">К моей точке</button><button data-action="clear-player" class="danger">Убрать позицию</button>':''}`);}
function autoScreenshotHtml(data){
  const shot=data?.autoScreenshot||{};
  const label={disabled:'Выключено','waiting-raid':'Ожидание начала рейда',scheduled:'Ожидание следующего снимка','waiting-file':'Ожидание игрового PNG','waiting-game':'Tarkov должен быть на переднем плане','modifiers-held':'Ожидание отпускания Shift / Ctrl / Alt','focus-changed':'Окно игры потеряло фокус','context-changed':'Игровая сессия изменилась',ambiguous:'Несколько новых файлов — удаление отменено','no-file':'Игра не создала ожидаемый PNG','cleanup-warning':'Снимок сохранён на диске · автоскриншоты продолжаются','cleanup-error':'Не удалось безопасно обработать файл','not-saved':'Не удалось сохранить координаты','input-error':'Не удалось передать игровую клавишу','unsupported-binding':'Проверьте клавишу скриншота в Tarkov','capture-error':'Автоскриншоты остановлены'}[shot.state]||'Подготовка';
  return `<div class="auto-shot-settings"><h3>Автоматическое сохранение позиции</h3><p>${esc(label)}${shot.hotkey?' · клавиша '+esc(shot.hotkey):''}</p><div class="button-row"><label for="auto-shot-interval" class="check-label">Случайный интервал <select id="auto-shot-interval">${Object.entries(SCREENSHOT_INTERVALS).map(([value,[min,max]])=>`<option value="${value}" ${(shot.screenshotInterval||DEFAULT_SCREENSHOT_INTERVAL)===value?'selected':''}>${min}–${max} сек</option>`).join('')}</select></label><label for="auto-shot-key" class="check-label">Клавиша в EFT <select id="auto-shot-key">${SCREENSHOT_KEYS.map(key=>`<option value="${key}" ${(shot.screenshotKey||'auto')===key?'selected':''}>${esc(screenshotKeyLabel(key))}</option>`).join('')}</select></label><button data-action="auto-shot-toggle">${shot.enabled?'Выключить':'Включить'} автоскриншоты</button></div><p>Укажите клавишу, назначенную для скриншота в EFT. Только в рейде и при активном окне Tarkov. Сначала сохраняются координаты, затем удаляется PNG этого цикла. Если Windows блокирует удаление, снимок остаётся на диске, а автоскриншоты продолжаются. Прежние снимки остаются.</p>${shot.detail?`<p class="notice">${esc(shot.detail)}</p>`:''}</div>`;
}
function autoStatusHtml(){
  const data=autoSyncData;
  const status=!data?'Подключение к локальному сервису…':!data.enabled?'Автонаблюдение выключено':data.state==='watching'?'Автоматическое наблюдение включено':data.state==='game-not-found'?'Папка игры пока не найдена':data.state==='waiting-profile'?'Ожидание входа в игровой профиль':data.state==='offline'?'Локальный сервис недоступен':'Не удалось прочитать игровые логи';
  return `<section class="sync-info"><div class="between"><h3>Автосинхронизация</h3><span class="tag ${data?.state==='watching'?'green':'grey'}">${data?.current?modes[data.current.mode]:'Ожидание'}</span></div><p>${status}</p><p>Подтверждено состояний квестов: <strong>${Object.keys(data?.profile?.tasks||{}).length}</strong> · счётчиков целей: <strong>${Object.keys(data?.profile?.objectives||{}).length}</strong></p><p>Статусы принятия, завершения и провала обновляются из логов. Отметки целей можно менять в карточке задания.</p><p class="muted">История, отсутствующая в логах, остаётся неизвестной. Неизвестные счётчики показываются знаком «?».</p><div class="button-row"><button data-action="auto-sync-toggle">${data?.enabled?'Выключить':'Включить'} автонаблюдение</button></div></section>${autoScreenshotHtml(data)}<div class="auto-shot-settings"><h3>Подтверждение целей</h3><div class="button-row"><label class="check-label" for="quest-confirmation-mode">Способ <select id="quest-confirmation-mode"><option value="automatic" ${data?.questNoticeEnabled!==false?'selected':''}>Автоматически по уведомлению EFT</option><option value="manual" ${data?.questNoticeEnabled===false?'selected':''}>Вручную по скриншоту и F8</option></select></label></div><p>${data?.questNoticeEnabled===false?'Рядом с выполненной целью сделай ручной скриншот и нажми F8.':'Плашка выполнения в правом нижнем углу EFT запускает игровой скриншот для определения ближайшей цели.'}</p></div>`;
}
function objectiveDisplay(o,p){return p.syncAccount&&!Object.hasOwn(p.objectives,o.id)?'?':objectiveCount(o,p);}
function commitQuestGoals(shot,goals){
  const mode=shot.raid.mode,p=state.profiles[mode],catalog=state.cache[mode];
  if(!p||!catalog||p.syncAccount!==shot.raid.key)return 0;
  const nearby=nearbyQuestObjectives(catalog,p,shot);
  let total=0;
  for(const goal of goals){
    if(!nearby.some(candidate=>candidate.id===goal.id&&candidate.taskId===goal.taskId))continue;
    const objective=catalog.find(task=>task.id===goal.taskId).objectives[goal.objectiveIndex];
    p.objectives[objective.id]=objective.count;
    total++;
  }
  if(total){
    save();
    if(mode===state.mode)refreshPanels();
  }
  return total;
}
async function onQuestNotice(notice,capture){
  if(autoSyncData?.questNoticeEnabled===false||notice.snapshot?.questNoticeEnabled===false)return;
  questNoticeTracker??=createQuestNoticeTracker(state.manifest.maps);
  await questNoticeTracker.receive(notice,capture,async(shot,snapshot)=>{
    await acceptAutoSnapshot(snapshot);
    const p=state.profiles[shot.raid.mode],catalog=state.cache[shot.raid.mode];
    return p?.syncAccount===shot.raid.key&&catalog?nearbyQuestObjectives(catalog,p,shot):[];
  },async(shot,goals,snapshot)=>{
    if(autoSyncData?.questNoticeEnabled===false||snapshot.questNoticeEnabled===false)return;
    await acceptAutoSnapshot(snapshot);
    const total=commitQuestGoals(shot,goals);
    if(total)toast(total===1?'Цель зачтена по уведомлению EFT':'Цели зачтены по уведомлениям EFT');
  });
}
async function confirmNearbyQuest({id,index,snapshot}){
  if(autoSyncData?.questNoticeEnabled===true||snapshot.questNoticeEnabled===true)return {message:''};
  const shot=confirmationShot(snapshot,state.manifest.maps);
  if(!shot)return {message:'Сделай свежий скриншот рядом с целью'};
  if(shot.key===lastQuestConfirmShot)return {message:'Для следующей цели сделай новый скриншот'};
  const selection=questConfirmation;
  questConfirmation=null;
  if(index!==null&&(selection?.id!==id||selection.shot!==shot.key)){
    return {message:'Позиция изменилась · нажми F8 ещё раз'};
  }
  await acceptAutoSnapshot(snapshot);
  if(autoSyncData?.questNoticeEnabled===true)return {message:''};
  const mode=shot.raid.mode,p=state.profiles[mode],catalog=state.cache[mode];
  if(!p||!catalog||p.syncAccount!==shot.raid.key)return {message:'Ожидание синхронизации игрового профиля'};
  const candidates=nearbyQuestObjectives(catalog,p,shot).slice(0,40);
  if(index===null&&candidates.length>1){
    questConfirmation={id,shot:shot.key,goals:candidates};
    return {items:candidates.map(({task,description})=>({task:task.slice(0,200),description:description.slice(0,520)}))};
  }
  const selected=index===null?candidates[0]:selection.goals[index];
  const valid=selected&&candidates.find(goal=>goal.id===selected.id&&goal.taskId===selected.taskId);
  if(!valid)return {message:index===null?'Рядом нет незавершённых целей с меткой':'Эта цель уже недоступна · нажми F8 ещё раз'};
  lastQuestConfirmShot=shot.key;
  commitQuestGoals(shot,[valid]);
  const message='Цель зачтена · '+valid.task;
  toast(message);
  return {message:message.slice(0,180)};
}
async function acceptAutoSnapshot(data){
  if(typeof data.appVersion==='string'&&data.appVersion&&data.appVersion!==appVersion){
    appVersion=data.appVersion;
    const label=$('#settings-version');
    if(label){label.textContent='Версия RaidInfo '+appVersion;label.hidden=false;}
  }
  const raidChanged=raidKey(autoSyncData)!==raidKey(data);
  if(raidChanged)teamRouteCache=null;
  if(raidChanged||data.questNoticeEnabled===false)questNoticeTracker?.reset();
  if(raidChanged||data.questNoticeEnabled===true)questConfirmation=null;
  autoSyncData=data;if(shouldShowFirstRun(data,{shown:firstRunShown,modalOpen:$('#modal').open}))openFirstRun();if(data.team){teamData=data.team;refreshTeam();}
  const badge=$('#auto-sync-status');if(badge)badge.innerHTML=`<i class="status-dot"></i>${data.enabled&&data.state==='watching'?'Автосинхронизация · '+modes[data.current.mode]:data.enabled?'Ожидание Tarkov':'Автосинхронизация выключена'}`;
  const game=data.current,observed=data.profile;
  if(!game||!observed||!data.enabled){
    if(raidChanged){if(state.page==='map')renderMarkers();void updateOverlay?.();}
    void publishTeamMarks();void publishTeamQuests();return;
  }
  const mode=game.mode;if(!MODES.includes(mode)||!/^[a-f\d]{24}$/.test(game.key))return;
  await loadMode(mode);let p=state.profiles[mode],changed=false,rebuild=false;
  if(p.syncAccount!==game.key){if(p.syncAccount){syncArchives[p.syncAccount]=p;p=syncArchives[game.key]?sanitizeProfile(syncArchives[game.key],state.cache[mode]):freshProfile();state.profiles[mode]=p;}p.syncAccount=game.key;changed=true;}
  syncApplied[game.key]??={tasks:{},objectives:{}};const applied=syncApplied[game.key],db=new Map(state.cache[mode].map(t=>[t.id,t]));
  for(const [id,entry] of Object.entries(observed.tasks||{})){
    const t=db.get(id);if(!t||!['active','ready','completed','failed'].includes(entry.status)||applied.tasks[id]===entry.receipt)continue;
    p.tasks[id]=entry.status;applied.tasks[id]=entry.receipt;changed=true;
    if(['completed','ready'].includes(entry.status))for(const o of t.objectives.filter(o=>!o.optional))p.objectives[o.id]=o.count;
  }
  for(const [id,entry]of Object.entries(observed.objectives||{})){
    const t=db.get(entry.taskId),o=t?.objectives.find(o=>o.id===id);if(!o||!Number.isInteger(entry.count)||applied.objectives[id]===entry.receipt||p.tasks[t.id]==='completed')continue;
    p.objectives[id]=Math.min(o.count,Math.max(0,entry.count));applied.objectives[id]=entry.receipt;changed=true;
  }
  const context=game.key+':'+game.session;if(context!==lastAutoContext){lastAutoContext=context;if(state.mode!==mode){state.mode=mode;state.questOwner='';useTasks();state.selected=null;rebuild=true;}}
  const map=state.manifest.maps.find(m=>matchesRaidLocation(m,game.location));
  const location=context+':'+game.location;
  if(map&&(location!==lastAutoLocation||raidChanged&&observedRaid(data))){lastAutoLocation=location;if(state.map!==map.id){state.map=map.id;state.floor='all';rebuild=true;}}
  if(map&&game.position&&game.position.timestamp>(p.player?.timestamp||0)){p.player={...game.position,map:map.id,source:'screenshot',at:new Date(game.position.timestamp).toISOString()};changed=true;}
  if(changed)save();
  const refreshCurrent=changed&&mode===state.mode;
  if(rebuild){render();}else if(refreshCurrent){refreshPanels();}
  if(raidChanged){
    if(!rebuild&&!refreshCurrent&&state.page==='map')renderMarkers();
    void updateOverlay?.();
  }
  if((changed||rebuild)&&$('#modal').open&&$('#modal').dataset.view==='raid-preparation'){
    $('#modal .modal-body').innerHTML=raidPreparationHtml();
    $('#modal h2').textContent='Подготовка к рейду · '+currentMap().name;
  }
  const summary=$('#auto-sync-summary');if(summary&&!summary.contains(document.activeElement))summary.innerHTML=autoStatusHtml();
  void publishTeamMarks();void publishTeamQuests();
}
async function publishTeamMarks(){
  if(marksPublishing||!teamData?.room)return;
  let signature;marksPublishing=true;
  try{const marks=collectTeamMarks(state.profiles,state.manifest.maps);signature=JSON.stringify([teamData.room.code,teamData.room.selfId,marks]);if(signature===lastMarkSignature)return;teamData=await syncTeamMarks(marks);lastMarkSignature=signature;lastMarkError=null;refreshTeam();}
  catch(e){if(lastMarkError!==e.message){lastMarkError=e.message;toast(e.message);}}
  finally{marksPublishing=false;}
}
async function publishTeamQuests(){
  if(questsPublishing||!teamData?.room||!state.manifest)return;questsPublishing=true;
  try{const quests=collectTeamQuests(state.profiles,state.cache),signature=JSON.stringify([teamData.room.code,teamData.room.selfId,quests]);if(signature===lastQuestSignature)return;teamData=await syncTeamQuests(quests);lastQuestSignature=signature;lastQuestError=null;refreshTeam();}
  catch(e){if(lastQuestError!==e.message){lastQuestError=e.message;toast(e.message);}}
  finally{questsPublishing=false;}
}
function refreshQuestView(){
  if(!['map','quests'].includes(state.page))return;
  if(state.questOwner&&!questMember()){state.questOwner='';state.selected=null;renderContent();}
  const signature=JSON.stringify([state.mode,state.questOwner,questMember()?.quests||null]);if(signature!==lastQuestViewSignature){lastQuestViewSignature=signature;refreshPanels();}
}
function refreshTeam(){teamRouteCache=null;refreshQuestView();const panel=$('#team-map-panel');if(panel)panel.innerHTML=teamPanel(teamData,currentMap(),state.mode,state.questOwner,teamRouteEnabled);const button=$('#team-button');if(button)button.textContent=teamData?.room?'Команда · '+teamData.room.members.length+'/5':'Команда';const roster=$('#team-dialog-roster');if(roster){if(teamData?.room)roster.innerHTML=teamRoster(teamData,currentMap(),state.mode,state.questOwner);else teamModal();}if(state.page==='map')renderMarkers();if(teamRouteEnabled)void updateOverlay?.();}
function teamModal(){let preferences={};try{preferences=JSON.parse(localStorage.getItem('raidinfo.team')||'{}');}catch{}const dialog=teamDialog(teamData,currentMap(),state.mode,preferences,state.questOwner);modal('Команда',dialog.body,dialog.foot);}
async function changeTeam(action){if(teamBusy)return;teamBusy=true;const inputs=action==='leave'?{action}:{action,name:$('#team-name')?.value?.trim(),code:$('#team-code')?.value};const status=$('#team-action-status');if(status)status.textContent='Подключение к серверу команды…';for(const b of $('#modal').querySelectorAll('button'))b.disabled=true;try{teamData=await teamAction(inputs);if(action!=='leave')try{localStorage.setItem('raidinfo.team',JSON.stringify({name:inputs.name}));}catch{}refreshTeam();if(action!=='leave'){await publishTeamMarks();await publishTeamQuests();}teamModal();toast(action==='leave'?'Вы вышли из комнаты':'Команда подключена');}catch(e){if(status)status.textContent=e.message;else toast(e.message);}finally{teamBusy=false;for(const b of $('#modal').querySelectorAll('button'))b.disabled=false;}}
function autoSyncError(){
  const lostRaid=!!observedRaid(autoSyncData);
  autoSyncData={...autoSyncData,state:'offline'};
  if(teamData?.room){teamData.state='reconnecting';refreshTeam();}
  else if(lostRaid&&state.page==='map')renderMarkers();
  if(lostRaid)void updateOverlay?.();
  const badge=$('#auto-sync-status');if(badge)badge.innerHTML='<i class="status-dot"></i>Сервис синхронизации недоступен';
}
document.addEventListener('click',async e=>{const button=e.target.closest('[data-action]');if(!button)return;const {action,id}=button.dataset;
  switch(action){
    case 'open-first-run':openFirstRun();break;
    case 'save-first-run':await saveFirstRun(button);break;
    case 'check-eft-folders':await runFolderCheck(button);break;
    case 'team':teamModal();break;
    case 'team-route':{
      if(!teamData?.room)break;
      teamRouteEnabled=!teamRouteEnabled;
      if(!teamRouteEnabled&&state.questOwner){
        state.questOwner='';state.selected=null;renderContent();
      }
      save();refreshTeam();
      $('#map-popup')?.replaceChildren();
      $('[data-action="team-route"]')?.focus({preventScroll:true});
      break;
    }
    case 'team-quests':{const room=teamData?.room,member=room?.members.find(member=>member.id===id);if(!member)break;state.questOwner=id===room.selfId?'':id;state.selected=taskById.has(button.dataset.task)?button.dataset.task:null;state.search='';state.trader='';state.kappa=false;state.filter='all';state.questMap='all';lastQuestViewSignature=null;if(!['map','quests'].includes(state.page))state.page='map';$('#modal').close();renderContent();refreshTeam();break;}
    case 'team-mark':{const mark=visibleTeamMarks(teamData,currentMap(),state.mode).find(mark=>mark.id===id&&mark.ownerId===button.dataset.owner);if(mark)showMarker({type:'team-'+mark.kind,name:mark.label,description:(mark.kind==='enemy'?'Отметка врага':'Метка')+' · '+mark.ownerName,position:mark.position});break;}
    case 'team-create':await changeTeam('create');break;
    case 'team-join':await changeTeam('join');break;
    case 'team-leave':await changeTeam('leave');break;
    case 'team-copy':try{await navigator.clipboard.writeText(teamData.room.code);toast('Приглашение скопировано');}catch{toast('Скопируйте код из окна команды');}break;
    case 'team-focus':{const member=visibleTeamMembers(teamData?.room?{...teamData,room:{...teamData.room,selfId:null}}:teamData,currentMap(),state.mode).find(m=>m.id===id);if(member){$('#modal').close();focusPosition(member.position);}break;}

    case 'auto-shot-toggle':try{await acceptAutoSnapshot(await configureAutoSync({autoScreenshotEnabled:!autoSyncData?.autoScreenshot?.enabled}));settings();}catch(e){toast(e.message);}break;
    case 'auto-sync-toggle':try{await acceptAutoSnapshot(await configureAutoSync({enabled:!autoSyncData?.enabled}));settings();}catch(e){toast(e.message);}break;
    case 'nav':state.page=button.dataset.page;state.mobileOpen=false;state.selected=null;state.search='';render();break;
    case 'gunsmith-task':gunsmithSelected=id;renderGunsmith();break;
    case 'gunsmith-part':{const part=document.getElementById(id);part?.focus({preventScroll:true});part?.scrollIntoView({block:'nearest'});break;}
    case 'gunsmith-retry':gunsmithLoadFailed=false;renderGunsmith();break;
    case 'mode':{state.questOwner='';const mode=button.dataset.mode;if(mode===state.mode)break;await loadMode(mode);state.mode=mode;useTasks();state.selected=null;state.search='';save();render();break;}
    case 'support':supportDialog();break;
    case 'settings':settings();break;case 'close-modal':$('#modal').close();break;
    case 'filter':state.filter=button.dataset.filter;renderContent();break;
    case 'reset-filters':state.search='';state.trader='';state.kappa=false;state.available=false;state.filter='all';renderContent();break;
    case 'select-task':selectTask(id);break;
    case 'close-detail':clearQuestSelection();break;
    case 'complete-task':setTaskStatus(id,'completed');toast('Задание завершено');break;
    case 'counter':{const o=tasks.flatMap(t=>t.objectives).find(o=>o.id===id);if(o)setObjective(id,objectiveCount(o,profile())+Number(button.dataset.delta));break;}
    case 'layer':state.layers[button.dataset.layer]=!state.layers[button.dataset.layer];button.classList.toggle('active',state.layers[button.dataset.layer]);button.setAttribute('aria-pressed',state.layers[button.dataset.layer]);$('#map-popup').replaceChildren();save();renderMarkers();break;
    case 'zoom-in':zoomMap(1.35);break;case 'zoom-out':zoomMap(1/1.35);break;case 'fit-map':camera.view={...camera.fit};updateCamera();break;
    case 'mobile-tasks':state.mobileOpen=!state.mobileOpen;$('.task-panel').classList.toggle('mobile-open',state.mobileOpen);break;
    case 'focus-objective':{const t=taskById.get(id),o=t?.objectives[Number(button.dataset.index)],loc=o?.locations.find(l=>l.map===state.map)||o?.locations.find(l=>mapById.has(l.map));showQuestLocation(id,loc);break;}
    case 'raid-preparation':openRaidPreparation();break;
    case 'position':positionModal();break;
    case 'center-player':$('#modal').close();centerPlayer();break;
    case 'clear-player':profile().player=null;save();$('#modal').close();renderMarkers();toast('Позиция убрана');break;
    case 'close-popup':$('#map-popup').innerHTML='';break;
    case 'marker-member':showMarker(camera.grouped[Number(button.dataset.cluster)]?.members[Number(button.dataset.index)]);break;
    case 'cluster-zoom':{const group=camera.grouped[Number(button.dataset.index)];if(group){zoomMap(2,{x:group.x,y:group.y});$('#map-popup').innerHTML='';}break;}
    case 'delete-pin':profile().pins[state.map]=profile().pins[state.map].filter(p=>p.id!==id);save();$('#map-popup').innerHTML='';renderMarkers();void publishTeamMarks();void publishTeamQuests();break;
  }
});
document.addEventListener('dblclick',event=>{
  const card=event.target.closest('#task-list .quest-card');
  if(!card||event.button!==0||event.target.closest('[data-action]')!==card)return;
  const task=taskById.get(card.dataset.id);
  if(!task)return;
  const profile=questProfile();
  const locations=task.objectives.flatMap(objective=>objective.locations).filter(location=>mapById.has(location.map));
  const remaining=task.objectives.filter(objective=>objectiveCount(objective,profile)<objective.count)
    .flatMap(objective=>objective.locations).filter(location=>mapById.has(location.map));
  const location=remaining.find(item=>item.map===state.map)||remaining[0]||
    locations.find(item=>item.map===state.map)||locations[0];
  showQuestLocation(task.id,location,.5);
});
document.addEventListener('input',e=>{if(e.target.id==='task-search'){state.search=e.target.value;$('#task-list').innerHTML=questCards(filteredTasks());$('#task-count').textContent=filteredTasks().length;if(state.page==='map')renderMarkers();}});
document.addEventListener('change',async e=>{const el=e.target;if(el.matches('#auto-shot-key,#auto-shot-interval,#quest-confirmation-mode')){const key={'auto-shot-key':'screenshotKey','auto-shot-interval':'screenshotInterval','quest-confirmation-mode':'questNoticeEnabled'}[el.id];const value=key==='questNoticeEnabled'?el.value==='automatic':el.value;el.disabled=true;try{await acceptAutoSnapshot(await configureAutoSync({[key]:value}));}catch(error){toast(error.message);}finally{el.disabled=false;if($('#modal').open&&$('#modal').dataset.view==='settings')settings();}return;}if(el.id==='map-select'){state.map=el.value;state.floor='all';state.selected=null;save();renderContent();}if(el.id==='quest-map-select'){state.questMap=el.value;renderContent();}if(el.id==='trader-filter'){state.trader=el.value;refreshPanels();}if(el.id==='kappa-filter'){state.kappa=el.checked;refreshPanels();}if(el.id==='available-filter'){state.available=el.checked;refreshPanels();}if(el.id==='floor-select'){state.floor=el.value;applyFloor();renderMarkers();void updateOverlay?.();}if(el.dataset.taskStatus)setTaskStatus(el.dataset.taskStatus,el.value);if(el.dataset.objective){const o=tasks.flatMap(t=>t.objectives).find(o=>o.id===el.dataset.objective);if(o)setObjective(o.id,el.checked?o.count:0);}if(el.dataset.packed){profile().packed[el.dataset.packed]=el.checked;save();el.closest('.supply-row')?.classList.toggle('packed',el.checked);}});
document.addEventListener('keydown',e=>{if(e.target.closest('input,textarea,select,[contenteditable="true"]'))return;if(e.key==='Delete'&&state.page==='map'&&!$('#modal').open&&!e.ctrlKey&&!e.shiftKey&&!e.altKey&&!e.metaKey){e.preventDefault();if(profile().pins[state.map]?.length){profile().pins[state.map]=[];save();$('#map-popup').innerHTML='';renderMarkers();toast('Все ваши метки на этой карте удалены');void publishTeamMarks();void publishTeamQuests();}return;}if(['Enter',' '].includes(e.key)&&e.target.matches('.team-marker,.team-map-mark')){e.preventDefault();e.target.dispatchEvent(new MouseEvent('click',{bubbles:true}));return;}if(e.key==='Escape'){state.selected=null;state.mobileOpen=false;if($('.task-panel'))$('.task-panel').classList.remove('mobile-open');if($('#map-popup'))$('#map-popup').innerHTML='';refreshPanels();}if((e.key==='Enter'||e.key===' ')&&e.target.matches('.quest-card')){e.preventDefault();selectTask(e.target.dataset.id);}});
window.addEventListener('resize',()=>{if(state.page==='map'&&camera.view){const fit=fitView(currentMap());camera.fit=fit;camera.view.h=camera.view.w*fit.h/fit.w;updateCamera();}});
async function init(){try{state.manifest=await fetchJson('/data/manifest.json');mapById=new Map(state.manifest.maps.map(m=>[m.id,m]));let saved;try{saved=JSON.parse(localStorage.getItem('raidinfo.v1'));}catch{}teamRouteEnabled=saved?.teamRouteEnabled===true;lastQuestConfirmShot=saved?.lastQuestConfirmShot||null;syncApplied=saved?.syncApplied||{};syncArchives=saved?.syncArchives||{};state.mode=MODES.includes(saved?.mode)?saved.mode:'pvp';for(const mode of MODES){await loadMode(mode);state.profiles[mode]=sanitizeProfile(saved?.profiles?.[mode],state.cache[mode]);}useTasks();state.map=mapById.has(saved?.map)?saved.map:state.manifest.maps.find(m=>m.slug==='customs').id;if(saved?.layers){const layers={...saved.layers,...spawnLayerSettings(saved.layers),...extractLayerSettings(saved.layers)};for(const key of Object.keys(state.layers))if(typeof layers[key]==='boolean')state.layers[key]=layers[key];}save();render();
  startAutoSync(async(data,positionUpdate)=>{
    await acceptAutoSnapshot(data);
    if(positionUpdate)void updateOverlay?.();
  },autoSyncError);
  updateOverlay = startMapOverlay({getFrame:getOverlayFrame,onQuestConfirm:confirmNearbyQuest,onQuestToast:onQuestNotice,onMark:(frame,point,kind)=>{
    addPin(point,kind,frame.mode,mapById.get(frame.map));
  }});}catch(e){$('#app').innerHTML=`<div class="page-empty"><h2>Не удалось загрузить RaidInfo</h2><p>${esc(e.message)}</p><p>Запустите Start-RaidInfo.cmd и откройте адрес http://127.0.0.1:4317.</p></div>`;}}
init();





import {readFile, writeFile, mkdir, access} from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const read = async name => JSON.parse(await readFile(path.join(root, 'data/raw', name + '.json'), 'utf8'));
const config = await read('map-config');
const mapData = (await read('maps')).data.maps;
const translations = {...(await read('maps-ru')).data, ...(await read('items-ru')).data, ...(await read('traders-ru')).data, ...(await read('tasks-ru')).data};
const translate = value => translations[value] || value;
const rawItems = (await read('items')).data.items;
const traders = Object.values((await read('traders')).data).filter(t => t.id).map(t=>({id:t.id,name:translate(t.name),slug:t.normalizedName}));
const maps = [];
const aliases = {};
for (const entry of config) {
  const cfg = entry.maps.find(m=>m.projection === 'interactive' && m.svgPath);
  if (!cfg) continue;
  try {await access(path.join(root, 'public/maps', entry.normalizedName+'.svg'));} catch {continue;}
  const m = Object.values(mapData).find(m=>m.normalizedName === entry.normalizedName);
  if (!m) continue;
  const ids = Object.values(mapData).filter(x=>x.id===m.id || cfg.altMaps?.includes(x.normalizedName) || x.normalizedName === m.normalizedName+'-21').map(x=>x.id);
  for (const id of ids) aliases[id] = m.id;
  const svg = await readFile(path.join(root,'public/maps',entry.normalizedName+'.svg'),'utf8');
  const viewBox = svg.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
  let depth=0; const groupIds=[];
  for (const tag of svg.matchAll(/<g\b[^>]*>|<\/g>/g)) {
    if (tag[0].startsWith('</')) depth--;
    else {if(depth===0){const id=tag[0].match(/\bid="([^"]+)"/); if(id)groupIds.push(id[1]);}if(!tag[0].endsWith('/>'))depth++;}
  }
  maps.push({id:m.id,slug:m.normalizedName,name:translate(m.name),nameId:m.nameId,scenePath:m.scenePath,description:translate(m.description),duration:m.raidDuration,players:m.players,viewBox,bounds:cfg.svgBounds||cfg.bounds,rotation:cfg.coordinateRotation||0,baseLayer:cfg.svgLayer,groups:groupIds,layers:(cfg.layers||[]).filter(l=>l.svgLayer&&groupIds.includes(l.svgLayer)).map(l=>({id:l.svgLayer,name:l.name,extents:l.extents||[]})),labels:cfg.labels||[],extracts:(m.extracts||[]).filter(e=>e.position).map(e=>({id:e.id,name:translate(e.name),faction:e.faction,position:e.position,requirements: e.requirements||[],chance:e.chance})),spawns:(m.spawns||[]).filter(s=>s.categories?.includes('player')&&s.position).map((s,i)=>({id:`${m.id}-${i}`,position:s.position,sides:s.sides})),bosses:(m.bosses||[]).flatMap(b=>(b.spawnLocations||[]).flatMap(l=>(l.positions||[]).slice(0,1).map((p,i)=>({id:b.mob+'-'+l.name+'-'+i,name:translate(b.mob),chance:b.spawnChance,position:p}))))});
}
const items={};
const addItem = id => {
  if(!id||items[id])return;
  const i=rawItems[id];
  items[id]={id,name:i?translate(i.name):translate(id+' Name'),shortName:i?translate(i.shortName):translate(id+' ShortName')};
};
await mkdir(path.join(root,'public/data'),{recursive:true});
for(const [mode,file] of [['pvp','tasks'],['pve','tasks-pve'],['season','tasks-season']]) {
  if(mode!=='pvp')Object.assign(translations,(await read(file+'-ru')).data);
  const raw=(await read(file)).data;
  const tasks=Object.values(raw.tasks).map(t=>{
    const objectives=t.objectives.map(o=>{
      const locations=[];
      for(const zone of o.zones||[]) if(zone.position)locations.push({map:aliases[zone.map]||zone.map,position:zone.position});
      for(const loc of o.possibleLocations||[]) for(const position of loc.positions||[])locations.push({map:aliases[loc.map]||loc.map,position,possible:true});
      const seen=new Set();
      const locs=locations.filter(l=>{const key=l.map+JSON.stringify(l.position);if(seen.has(key))return false;seen.add(key);return true;});
      const requiredItems=[];
      if(o.markerItem)requiredItems.push({id:o.markerItem,count:o.count||1,kind:'marker'});
      if(o.type==='plantItem')for(const id of o.items||[])requiredItems.push({id,count:o.count||1,kind:'plant'});
      for(const ids of o.requiredKeys||[]) for(const id of ids)requiredItems.push({id,count:1,kind:'key',alternative:ids.length>1});
      const itemIds=o.items||[];
      [...requiredItems.map(i=>i.id),...itemIds].forEach(addItem);
      return {id:o.id,type:o.type,description:translate(o.description),count:o.count||1,optional:!!o.optional,foundInRaid:!!o.foundInRaid,items:itemIds,requiredItems,maps:[...new Set([...(o.maps||[]).map(id=>aliases[id]||id),...locs.map(l=>l.map)])],locations:locs};
    });
    const keys=(t.neededKeys||[]).flatMap(k=>k.keys.map(id=>{addItem(id);return {id,map:aliases[k.map]||k.map};}));
    return {id:t.id,name:translate(t.name),slug:t.normalizedName,trader:t.trader,level:t.minPlayerLevel||1,xp:t.experience||0,kappa:!!t.kappaRequired,lightkeeper:!!t.lightkeeperRequired,faction:t.factionName,wiki:t.wikiLink,requirements:t.taskRequirements||[],otherRequirements:t.otherRequirements||[],traderRequirements:t.traderRequirements||[],maps:[...new Set([...(t.map?[aliases[t.map]||t.map]:[]),...objectives.flatMap(o=>o.maps)])],keys,objectives};
  });
  await writeFile(path.join(root,'public/data',mode+'.json'),JSON.stringify(tasks));
  console.log(`${mode}: ${tasks.length} tasks, ${tasks.reduce((s,t)=>s+t.objectives.reduce((s,o)=>s+o.locations.length,0),0)} positions`);
}
const manifest={version:1,updatedAt:new Date().toISOString(),sources:[{name:'Tarkov.dev',url:'https://tarkov.dev/api/'},{name:'SVG maps · Shebuka / The Hideout',url:'https://github.com/the-hideout/tarkov-dev-svg-maps',license:'CC BY-NC-SA 4.0'}],maps,traders,items};
await writeFile(path.join(root,'public/data/manifest.json'),JSON.stringify(manifest));
console.log(`${maps.length} maps, ${Object.keys(items).length} referenced items`);

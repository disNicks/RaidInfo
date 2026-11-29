import {access, mkdir, readFile, stat, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {gunsmithAlternatives} from './gunsmith-alternatives.mjs';

const root = path.resolve(import.meta.dirname, '..');
const cache = path.join(root, '.local', 'gunsmith-source');
const output = path.join(root, 'public', 'data');
const api = 'https://json.tarkov.dev';
const wikiCommit = 'e40c42d2753a8299664a3ab2ec6eaee671d4e078';
const wikiExport = `https://raw.githubusercontent.com/M1NDLE55/eft-toolset/${wikiCommit}/data/wiki/pages`;
const refresh = process.argv.includes('--refresh');
const fetchImages = process.argv.includes('--images');
const readJson = async file => JSON.parse(await readFile(file, 'utf8'));
const gameModes = {pvp:'regular', pve:'pve', season:'pvp-season'};
const assetDir = path.join(root,'public','gunsmith-assets');

function marketSnapshot({data}) {
  const items = Object.fromEntries(Object.entries(data.items).map(([id,item])=>{
    const {types,minLevelForFlea,avg24hPrice,lastLowPrice,lastScan,lastOfferCount,buyFromTrader}=item;
    return [id,{types,minLevelForFlea,avg24hPrice,lastLowPrice,lastScan,lastOfferCount,buyFromTrader}];
  }));
  return {items,fleaMarket:data.fleaMarket};
}

function fleaOffer(item, market) {
  if (market?.enabled===false||item?.types?.includes('noFlea')) return {blocked:true};
  if (!item) return;
  return {
    price:item.avg24hPrice||item.lastLowPrice||null,
    average:!!item.avg24hPrice,
    level:Math.max(market?.minPlayerLevel||0,item.minLevelForFlea||0),
    at:item.lastScan||null,
    listings:item.lastOfferCount??null,
  };
}

async function useImage(id, suffix, url) {
  if (!/^[a-f\d]{24}$/.test(id)||!url?.startsWith('https://assets.tarkov.dev/')) return;
  const fileName = `${id}-${suffix}.webp`, target = path.join(assetDir,fileName);
  try {
    await access(target);
    return '/gunsmith-assets/'+fileName;
  } catch (error) {
    if (error.code!=='ENOENT') throw error;
  }
  if (!fetchImages) return;
  try {
    const response = await fetch(url,{signal:AbortSignal.timeout(15000)});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP') throw new Error('Expected a WebP image');
    await writeFile(target,bytes);
    return '/gunsmith-assets/'+fileName;
  } catch (error) {
    console.warn(`Image ${fileName}: ${error.message}`);
  }
}

async function cached(name, url, transform = data => data) {
  const file = path.join(cache, name + '.json');
  if (!refresh) {
    try { return await readJson(file); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const response = await fetch(url, {signal:AbortSignal.timeout(45000)});
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const data = transform(await response.json());
  await writeFile(file, JSON.stringify(data));
  return data;
}

const normalize = value => value.normalize('NFKD').toLowerCase().replace(/[^a-z\d]+/g, '');
const blackNames = new Set(['AR-15 Magpul CTR Carbine stock','AR-15 Magpul PRS GEN3 stock','AR-15 KRISS Defiance DS150 stock']);
const notes = {
  'gunsmith-aks-74u':['Сложи приклад перед сдачей.'],
  'gunsmith-hk-mp5':['Перенеси целик со штатной ствольной коробки при смене комплектации в редакторе.'],
  'gunsmith-master-part-1':['Освободи патронник перед проверкой веса.'],
  'gunsmith-master-part-2':['Сними магазин перед сдачей.'],
  'gunsmith-master-part-5':['Выбирай чёрные варианты модулей.'],
  'gunsmith-master-part-13':['Базовый ПКП можно добыть у Кабана на Улицах Таркова.', 'Сними сошки перед сдачей.'],
};

function shoppingTables(page) {
  return page.sections.flatMap(section => {
    const tables = [];
    for (const match of section.text.matchAll(/(?:^\|[^\n]+\|\r?\n?)+/gm)) {
      const rows = match[0].trimEnd().split('\n').map(row => row.split('|').slice(1, -1).map(cell => cell.trim()));
      const attachment = rows[0].indexOf('Attachment');
      if (attachment < 0) continue;
      const title = section.text.slice(0, match.index).trimEnd().split('\n').at(-1);
      tables.push({rows:rows.slice(1), title, attachment, icon:rows[0].indexOf('Icon')});
    }
    return tables;
  });
}

function shoppingParts(table, itemsByName) {
  const parts = [], choices = [];
  let group = parts;
  for (const row of table.rows) {
    if (row.length === 1 && row[0].startsWith('colspan:')) {
      if (/You only need one/i.test(row[0])) {
        const title = /magazines/i.test(row[0])?'Магазин':'Крепление тактического блока';
        group = [];
        choices.push({title,parts:group});
      }
      continue;
    }
    const name = row[table.attachment], iconName = row[table.icon];
    const ids = [name, iconName, blackNames.has(name)?name+' (Black)':null]
      .filter(Boolean).map(label => itemsByName.get(normalize(label)));
    const id = ids.find(Boolean);
    if (!id) throw new Error(`Unknown attachment: ${name} (${table.title})`);
    group.push(id);
  }
  return {parts, choices};
}

await mkdir(cache, {recursive:true});
const [{data:itemData},{data:en},{data:ru}] = await Promise.all([
  cached('items', api+'/regular/items'),
  cached('items-en', api+'/regular/items_en'),
  cached('items-ru', api+'/regular/items_ru'),
]);
const {items,itemCategories} = itemData;
const itemsByName = new Map(Object.values(items).map(item => [normalize(en[item.name]||item.normalizedName), item.id]));
const allQuests = await Promise.all(Object.keys(gameModes).map(mode => readJson(path.join(output, mode+'.json'))));
const slugs = [...new Set(allQuests.flatMap(tasks => tasks.filter(t=>t.slug.startsWith('gunsmith-')).map(t=>t.slug.replace(/-(?:bear|usec)$/,''))))];
const references = new Map();
for (let n=0;n<slugs.length;n+=6) {
  await Promise.all(slugs.slice(n,n+6).map(async slug => {
    const page = await cached(slug, `${wikiExport}/${slug}.json`);
    references.set(slug, {url:page.url, revision:page.revisionId, tables:shoppingTables(page)});
  }));
}

const knownItems = {}, moduleImages = new Set(), weaponImages = new Map();
function itemLabel(key, id) {
  return ru[key]||en[key]||key||id;
}
function includeItem(id) {
  if (knownItems[id]) return;
  const item = items[id];
  if (!item) throw new Error(`Missing item ${id}`);
  knownItems[id] = {name:itemLabel(item.name,id), short:itemLabel(item.shortName,id)};
}

const modes = {};
for (const [index, [mode, endpoint]] of Object.entries(gameModes).entries()) {
  const [{data:source},{data:barters},{data:traders},market] = await Promise.all([
    cached(mode+'-tasks', `${api}/${endpoint}/tasks`),
    cached(mode+'-barters', `${api}/${endpoint}/barters`),
    cached(mode+'-traders', `${api}/${endpoint}/traders`),
    cached(mode+'-market', `${api}/${endpoint}/items`, marketSnapshot),
  ]);
  const traderIds = new Set(Object.values(traders).map(trader=>trader.id));
  const questBuilds = {}, offers = {}, flea = {}, used = new Set();
  for (const quest of allQuests[index].filter(t=>t.slug.startsWith('gunsmith-'))) {
    const task = source.tasks[quest.id];
    if (!task) throw new Error(`Missing ${mode} quest ${quest.slug}`);
    const slug = quest.slug.replace(/-(?:bear|usec)$/,'');
    const reference = references.get(slug);
    const objectives = task.objectives.filter(o=>o.type==='buildWeapon');
    const builds = objectives.map(objective => {
      const base = items[objective.item];
      const short = (en[base.shortName]||base.normalizedName).replace(/^M1911A1$/,'M1911');
      const table = objectives.length===1?reference.tables[0]:reference.tables.find(t=>normalize(t.title).startsWith(normalize(short)));
      if (!table) throw new Error(`No example for ${quest.slug} / ${short}`);
      const {parts,choices} = shoppingParts(table,itemsByName);
      const required = objective.containsAll??[];
      const factoryPreset = base.properties.defaultPreset;
      const stockParts = new Set((items[factoryPreset]?.containsItems??[]).map(part=>part.item));
      const presetIncludes = required.filter(id=>stockParts.has(id)&&!parts.includes(id));
      const additional = required.filter(id=>!parts.includes(id)&&!presetIncludes.includes(id)&&!choices.some(group=>group.parts.includes(id)));
      const installed = [...parts,...required,...choices.flatMap(group=>group.parts)];
      const alternatives = slug==='gunsmith-master-part-5'?{}:gunsmithAlternatives({
        items,names:en,base:base.id,preset:factoryPreset,installed:[...new Set(installed)],required,
        weight:objective.buildAttributes.weight,
        price:id=>{
          const record=market.items[id];
          return Math.min(fleaOffer(record,market.fleaMarket)?.price||Infinity,
            ...(record?.buyFromTrader||[]).filter(offer=>traderIds.has(offer.trader)).map(offer=>offer.priceRUB||Infinity));
        },
      });
      const mods = [...installed,...Object.values(alternatives).flat()];
      for (const id of [base.id,...mods]) {
        includeItem(id);
        used.add(id);
      }
      mods.forEach(id=>moduleImages.add(id));
      weaponImages.set(base.id,items[factoryPreset]?.image512pxLink||base.image512pxLink);
      if (factoryPreset) used.add(factoryPreset);
      if (additional.length) console.log(mode,quest.slug,'required beyond guide:',additional.map(id=>en[items[id].name]).join(', '));
      return {
        id:objective.id, base:base.id, preset:factoryPreset,
        starter:(task.startRewards?.items??[]).some(reward=>[base.id,factoryPreset].includes(reward.item)),
        parts, choices, alternatives, required, presetIncludes, additional,
        categories:(objective.containsCategory??[]).map(id=>itemLabel(itemCategories[id]?.name,id)),
        stats:Object.fromEntries(Object.entries(objective.buildAttributes).filter(([,stat])=>stat.value!==0||stat.compareMethod!=='>=')),
        notes:notes[slug]||[],
      };
    });
    questBuilds[quest.id] = {builds, wiki:reference.url, revision:reference.revision};
  }
  for (const id of used) {
    const record = market.items[id];
    const cashOffers = (record?.buyFromTrader||[])
      .filter(offer=>traderIds.has(offer.trader))
      .map(offer=>({trader:offer.trader, level:offer.minTraderLevel, unlock:offer.taskUnlock, price:offer.price, currency:offer.currency}));
    const exchanges = barters.filter(offer=>offer.offeredItem.item===id&&traderIds.has(offer.trader))
      .map(offer=>({trader:offer.trader, level:offer.minTraderLevel, unlock:offer.taskUnlock,
        barter:offer.requiredItems.map(requirement=>{
          includeItem(requirement.item);
          return {id:requirement.item,count:requirement.count};
        }),
      }));
    const all = [...cashOffers,...exchanges];
    if (all.length) offers[id] = all.sort((a,b)=>a.level-b.level);
    const marketOffer = fleaOffer(record,market.fleaMarket);
    if (marketOffer) flea[id] = marketOffer;
  }
  const [cashFile,barterFile] = await Promise.all([
    stat(path.join(cache,mode+'-market.json')),
    stat(path.join(cache,mode+'-barters.json')),
  ]);
  const offersUpdatedAt = new Date(Math.min(cashFile.mtimeMs,barterFile.mtimeMs)).toISOString();
  modes[mode] = {quests:questBuilds,offers,flea,offersUpdatedAt};
  console.log(`${mode}: ${Object.keys(questBuilds).length} quests and ${Object.values(questBuilds).reduce((count,quest)=>count+quest.builds.length,0)} builds`);
}
if (fetchImages) await mkdir(assetDir,{recursive:true});
const assetJobs = [
  ...[...moduleImages].map(id=>({id,field:'icon',url:items[id].iconLink})),
  ...[...weaponImages].map(([id,url])=>({id,field:'preview',url})),
];
for (let n=0;n<assetJobs.length;n+=10) {
  await Promise.all(assetJobs.slice(n,n+10).map(async ({id,field,url})=>{
    const asset=await useImage(id,field,url);
    if (asset) knownItems[id][field]=asset;
  }));
}
const catalog = {updatedAt:new Date().toISOString(),wikiExport:'https://github.com/M1NDLE55/eft-toolset/tree/'+wikiCommit+'/data/wiki/pages',items:knownItems,modes};
await writeFile(path.join(output,'gunsmith.json'),JSON.stringify(catalog));

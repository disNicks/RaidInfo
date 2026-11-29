import {taskStatus} from './core.mjs';

const esc = value => String(value??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const statusLabels = {active:'В работе',ready:'Готово к сдаче',completed:'Завершено',failed:'Провалено'};
const statLabels = {
  durability:'Прочность', ergonomics:'Эргономика', recoil:'Суммарная отдача',
  magazineCapacity:'Ёмкость магазина', effectiveDistance:'Прицельная дальность',
  weight:'Вес', width:'Ширина в ячейках', height:'Высота в ячейках',
  accuracy:'Точность', muzzleVelocity:'Начальная скорость',
};
const units = {weight:' кг',effectiveDistance:' м',magazineCapacity:' патр.',muzzleVelocity:' м/с'};
const operators = {'>=':'≥','<=':'≤','==':'=','>':'>','<':'<'};
const starterOrder = ['gunsmith-mp-133','gunsmith-aks-74u','gunsmith-hk-mp5','gunsmith-op-sks','gunsmith-model-870'];
const master = task => task.slug.startsWith('gunsmith-master-');
const currencySigns = {RUB:'₽',USD:'$',EUR:'€'};
const money = (price, currency='RUB') => price.toLocaleString('ru-RU')+' '+(currencySigns[currency]||currency);
const briefPrice = price => '≈ '+money(price>=1000?Math.round(price/100)*100:price);
const partAnchor = (build,id) => 'gunsmith-part-'+build.id+'-'+id;

function taskOrder(a,b) {
  if(master(a)&&master(b))return Number(a.slug.split('-').at(-1))-Number(b.slug.split('-').at(-1));
  const early = task => starterOrder.includes(task.slug)?starterOrder.indexOf(task.slug):starterOrder.length;
  return early(a)-early(b)||a.level-b.level||a.name.localeCompare(b.name,'ru');
}

function buildCard(build, context) {
  const {items,offers,flea,traderName,taskNames} = context;
  const name = id => items[id]?.name||id;
  const icon = id => items[id]?.icon?`<img class="gunsmith-icon" src="${esc(items[id].icon)}" width="38" height="38" alt="" loading="lazy">`:'';
  const fleaData = ids => {
    const values=ids.map(id=>flea[id]).filter(Boolean);
    return values.find(offer=>offer.price&&offer.listings!==0)||values.find(offer=>!offer.blocked)||values[0];
  };
  const marketLine = quote => {
    if(!quote)return '<p class="gunsmith-market gunsmith-muted"><span>Барахолка</span> · нет данных</p>';
    if(quote.blocked)return '<p class="gunsmith-market gunsmith-muted"><span>Барахолка</span> · предмет запрещён к продаже</p>';
    const access=quote.level?` · с ур. ${quote.level}`:'';
    const price=quote.price?`<strong>${briefPrice(quote.price)}</strong>`:'<span>Нет оценки цены</span>';
    const date=quote.at?new Date(quote.at).toLocaleDateString('ru-RU',{day:'numeric',month:'short'}):'';
    const scan=quote.listings===0?'В последней проверке предложений нет':quote.price?(quote.average?'Средняя за 24 ч':'Последняя найденная цена'):'';
    return `<p class="gunsmith-market"><span>Барахолка${access}</span>${price}${scan?`<small>${scan}${date?' · '+esc(date):''}</small>`:''}</p>`;
  };
  const offerList = (ids, starter=false) => {
    const options = ids.flatMap(id=>offers[id]||[]);
    if(!starter&&!options.length)return '<p class="gunsmith-offer-empty">В справочнике нет предложения торговца.</p>';
    return `<ul class="gunsmith-offers">
      ${starter?'<li>Механик присылает после принятия задания.</li>':''}
      ${options.map(({trader,level,barter,unlock,price,currency})=>{
        const payment=barter?`Бартер · ${barter.map(({id,count})=>esc(name(id))+' ×'+count).join(', ')}`:
          (Number.isFinite(price)&&price>0?esc(money(price,currency)):'Покупка');
        const condition=unlock?` · после задания${taskNames.has(unlock)?` «${esc(taskNames.get(unlock))}»`:''}`:'';
        return `<li><b>${esc(traderName(trader))} · ур. ${level}</b><span>${payment}${condition}</span></li>`;
      }).join('')}
    </ul>`;
  };
  const partRow = (id, {inPreset=false, alternate=false}={}) => {
    const alternatives=alternate?[]:(build.alternatives?.[id]||[]);
    return `<li class="gunsmith-part" ${alternate?'':`id="${esc(partAnchor(build,id))}" tabindex="-1"`}>
      <div class="gunsmith-part-name">${icon(id)}<div><strong>${esc(name(id))}</strong>
        ${build.required.includes(id)?'<span class="gunsmith-required">Обязательный модуль</span>':''}
      </div></div>
      <div class="gunsmith-part-shop">${marketLine(fleaData([id]))}
        ${inPreset?'<p class="gunsmith-offer-empty">Входит в базовую комплектацию.</p>':offerList([id])}
      </div>
      ${alternatives.length?`<details class="gunsmith-alternatives"><summary>Совместимые замены <span>${alternatives.length}</span></summary>
        <ul class="gunsmith-parts">${alternatives.map(part=>partRow(part,{alternate:true})).join('')}</ul>
      </details>`:''}
    </li>`;
  };
  const baseIds=[build.base,build.preset].filter(Boolean);
  const modules=[...new Set([...build.parts,...build.additional])];
  const around=[...modules.filter(id=>build.required.includes(id)),...modules.filter(id=>!build.required.includes(id))].slice(0,6);
  const split=Math.ceil(around.length/2);
  const node = id => {
    const price=fleaData([id])?.price;
    return `<button type="button" class="gunsmith-node" data-action="gunsmith-part" data-id="${esc(partAnchor(build,id))}" title="${esc(name(id))}">
      ${icon(id)}<span><strong>${esc(items[id]?.short||name(id))}</strong>${price?`<small>${briefPrice(price)}</small>`:''}</span>
    </button>`;
  };
  const preview=items[build.base]?.preview;
  const categoryLabel = category => category==='Комбин. такт. уст-во'?'Тактическое устройство':category;
  return `<article class="gunsmith-build">
    <header class="gunsmith-build-head">
      <div><h3>${esc(name(build.base))}</h3>${offerList(baseIds,build.starter)}</div>
      ${marketLine(fleaData(baseIds))}
    </header>
    <div class="gunsmith-preview" aria-label="Схема модулей">
      <figure class="gunsmith-weapon">
        ${preview?`<img src="${esc(preview)}" alt="${esc(name(build.base))}" loading="lazy">`:`<strong>${esc(items[build.base]?.short||name(build.base))}</strong>`}
        <figcaption>Базовая комплектация</figcaption>
      </figure>
      <div class="gunsmith-nodes gunsmith-nodes-left">${around.slice(0,split).map(node).join('')}</div>
      <div class="gunsmith-nodes gunsmith-nodes-right">${around.slice(split).map(node).join('')}</div>
    </div>
    ${build.notes.length?`<ul class="gunsmith-notes">${build.notes.map(note=>`<li>${esc(note)}</li>`).join('')}</ul>`:''}
    <section class="gunsmith-requirements" aria-label="Требования Механика">
      <h4>Параметры для сдачи</h4>
      <dl>${Object.entries(build.stats).map(([key,{value,compareMethod}])=>
        `<div><dt>${esc(statLabels[key]||key)}</dt><dd>${esc(operators[compareMethod]||compareMethod)} ${value.toLocaleString('ru-RU')}${units[key]||''}</dd></div>`).join('')}</dl>
      ${build.categories.length?`<p>Обязательные типы модулей · ${build.categories.map(category=>esc(categoryLabel(category))).join(', ')}</p>`:''}
    </section>
    <section>
      <h4>Модули для сборки</h4>
      <ul class="gunsmith-parts">${modules.map(id=>partRow(id)).join('')}${build.presetIncludes.map(id=>partRow(id,{inPreset:true})).join('')}</ul>
      ${build.choices.map(({title,parts})=>`<div class="gunsmith-choice"><h4>${esc(title)} · один из вариантов</h4><ul class="gunsmith-parts">${parts.map(id=>partRow(id)).join('')}</ul></div>`).join('')}
    </section>
  </article>`;
}

export function gunsmithPage(catalog,mode,tasks,profile,selectedId,traderName) {
  const {quests,offers,flea={},offersUpdatedAt} = catalog.modes[mode];
  const list = tasks.filter(task=>Object.hasOwn(quests,task.id)).sort(taskOrder);
  const basic = list.filter(task=>!master(task)), advanced = list.filter(master);
  const selected = list.find(task=>task.id===selectedId)||list.find(task=>taskStatus(task,profile)==='active')||basic[0]||advanced[0];
  if(!selected)return {html:'<div class="page page-empty"><p>В этом режиме пока нет сборок «Оружейника».</p></div>'};
  const taskNames = new Map(tasks.map(task=>[task.id,task.name]));
  const {builds,wiki,revision} = quests[selected.id];
  const taskList = (label, entries) => entries.length?`<section><h2>${label}</h2>${entries.map(task=>{
    const active = task.id===selected.id, status=statusLabels[taskStatus(task,profile)];
    return `<button class="gunsmith-task" data-action="gunsmith-task" data-id="${esc(task.id)}" ${active?'aria-current="true"':''}>
      <strong>${esc(task.name)}</strong>${status?`<small>${status}</small>`:''}
    </button>`;
  }).join('')}</section>`:'';
  const entryRules = selected.traderRequirements.filter(r=>r.requirementType==='level')
    .map(r=>`${traderName(r.trader)} · ур. ${r.value}`);
  const meta = [selected.level>1?`Уровень персонажа ${selected.level}`:'',...entryRules, selected.faction!=='Any'?selected.faction:''].filter(Boolean);
  const date = new Date(offersUpdatedAt).toLocaleDateString('ru-RU');
  return {selectedId:selected.id, html:`<section class="gunsmith-page">
    <header class="gunsmith-header"><h1>Оружейник</h1></header>
    <div class="gunsmith-layout" data-mode="${esc(mode)}" data-selected="${esc(selected.id)}">
      <nav class="gunsmith-list" aria-label="Квесты Оружейника">${taskList('Основные',basic)}${taskList('Мастер',advanced)}</nav>
      <div class="gunsmith-detail">
        <header class="gunsmith-detail-header">
          <h2>${esc(selected.name)}</h2>
          ${meta.length?`<p>${meta.map(esc).join(' · ')}</p>`:''}
          <p>В редакторе пресетов EFT возьми базовую комплектацию, установи детали из списка и проверь параметры перед сдачей Механику.</p>
        </header>
        ${builds.map(build=>buildCard(build,{items:catalog.items,offers,flea,traderName,taskNames})).join('')}
        <p class="gunsmith-sources">Снимок торговцев и Барахолки на ${esc(date)} · <a href="https://tarkov.dev/api/" target="_blank" rel="noopener">Tarkov.dev</a><br>
        Пример сборки · <a href="${esc(wiki+'?oldid='+revision)}" target="_blank" rel="noopener">Escape from Tarkov Wiki</a> · <a href="https://www.eft-toolset.com/credits" target="_blank" rel="noopener">CC BY-NC-SA</a></p>
      </div>
    </div>
  </section>`};
}

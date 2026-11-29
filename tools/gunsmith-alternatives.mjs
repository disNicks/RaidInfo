const tacticalCategory = '55818b164bdc2ddc698b456c';
const finish = /\s*\((?:black|fde|tan|brown|gray|grey|green|white|olive(?: drab)?|stealth gr[ae]y|plum|banana|od|ranger green|woodland)\)\s*$/i;
const visibleTactical = /flashlight|laser/i;
const infrared = /\bIR\b|infrared/i;

function accepts({filters}, item) {
  if (!filters) return false;
  const {allowedItems=[], allowedCategories=[], excludedItems=[], excludedCategories=[]}=filters;
  return !excludedItems.includes(item.id)&&!excludedCategories.some(id=>item.categories.includes(id))&&
    (allowedItems.includes(item.id)||allowedCategories.some(id=>item.categories.includes(id)));
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value&&typeof value==='object') return Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])]));
  return value;
}

function equivalentProperties(part) {
  const {slots, ...properties} = part.properties;
  return JSON.stringify(stable([properties,(slots||[]).map(({nameId,required,filters})=>({nameId,required,filters}))]));
}

export function gunsmithAlternatives({items, names, base, preset, installed, required, weight, price}) {
  const occupied=new Set([base,...(items[preset]?.containsItems||[]).map(part=>part.item),...installed]);
  const parents=[...occupied].map(id=>items[id]).filter(Boolean);
  const slots=parents.flatMap(parent=>parent.properties?.slots||[]);
  const modules=Object.values(items).filter(item=>item.types?.includes('mods')&&item.properties&&item.categories?.length);
  const choices={};
  for(const id of installed){
    const original=items[id], title=names[original?.name];
    if(!original?.properties||!title||required.includes(id))continue;
    const mounts=slots.filter(slot=>accepts(slot,original));
    if(!mounts.length)continue;
    const model=title.replace(finish,'');
    const signature=equivalentProperties(original);
    const tactical=original.categories.includes(tacticalCategory)&&visibleTactical.test(title)&&!infrared.test(title);
    const candidates=modules.filter(candidate=>{
      if(occupied.has(candidate.id)||candidate.categories[0]!==original.categories[0])return false;
      const name=names[candidate.name]||'';
      const sameModel=name.replace(finish,'')===model;
      const equivalentDevice=tactical&&visibleTactical.test(name)&&!infrared.test(name)&&!candidate.properties.slots?.length;
      if((!sameModel&&!equivalentDevice)||!mounts.every(slot=>accepts(slot,candidate)))return false;
      if(candidate.width!==original.width||candidate.height!==original.height||candidate.velocity!==original.velocity)return false;
      if(weight?.value>0&&candidate.weight!==original.weight&&
        (!['<','<='].includes(weight.compareMethod)||candidate.weight>original.weight))return false;
      if(parents.some(part=>part.id!==id&&(part.conflictingItems?.includes(candidate.id)||
        candidate.conflictingItems?.includes(part.id)||candidate.conflictingCategories?.some(category=>part.categories?.includes(category))||
        part.conflictingCategories?.some(category=>candidate.categories.includes(category)))))return false;
      if(candidate.conflictingSlotIds?.length||original.conflictingSlotIds?.length)return false;
      return equivalentProperties(candidate)===signature;
    }).sort((a,b)=>price(a.id)-price(b.id)||names[a.name].localeCompare(names[b.name]));
    if(candidates.length)choices[id]=candidates.slice(0,4).map(candidate=>candidate.id);
  }
  return choices;
}

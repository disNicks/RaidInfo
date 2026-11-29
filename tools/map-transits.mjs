export function mapTransits(map,allMaps,translations={}){
  const text=key=>key&&translations[key]&&translations[key]!==key?translations[key]:null;
  const destinations=new Map(allMaps.map(m=>[m.id,m]));
  return (map.transits||[]).filter(t=>t.position&&['x','y','z'].every(key=>Number.isFinite(t.position[key]))).map(t=>{
    const destination=destinations.get(t.map),destinationName=text(destination?.name)||'Другая локация';
    return {id:`transit-${map.id}-${t.id}`,name:text(t.description)||`Переход: ${destinationName}`,targetMap:t.map,destination:destinationName,description:text(t.description),conditions:text(t.conditions),position:t.position};
  });
}

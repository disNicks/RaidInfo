export function transitMarkers(transits,layers){
  if(!layers.transits)return [];
  return (transits||[]).map(transit=>({...transit,type:'transit'}));
}

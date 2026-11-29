const layersByFaction={pmc:'pmcExtracts',scav:'scavExtracts',shared:'sharedExtracts'};

export function extractLayerSettings(saved={}){
  const legacy=saved.extracts!==false;
  return Object.fromEntries(Object.values(layersByFaction).map(key=>[key,typeof saved[key]==='boolean'?saved[key]:legacy]));
}

export function extractMarkers(extracts,layers){
  return (extracts||[]).filter(extract=>layersByFaction[extract.faction]&&layers[layersByFaction[extract.faction]]).map(extract=>({...extract,type:'extract-'+extract.faction}));
}

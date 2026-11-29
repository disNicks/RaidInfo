// Tarkov.dev /maps lists loot-container types separately from their world positions.
const BURIED_BARREL_ID = '5d6d2bb386f774785b07a77a';

export function buriedBarrelPositions(map) {
  const positions = [];
  const seen = new Set();
  for (const {lootContainer, position} of map.lootContainers ?? []) {
    if (lootContainer !== BURIED_BARREL_ID || !position) continue;
    const {x, y, z} = position;
    if (![x, y, z].every(Number.isFinite)) continue;
    const key = [x, y, z].join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    positions.push({x, y, z});
  }
  return positions;
}

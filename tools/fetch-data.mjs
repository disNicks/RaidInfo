import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
await mkdir(path.join(root, 'data', 'raw'), { recursive: true });
const files = {
  'map-config': 'https://raw.githubusercontent.com/the-hideout/tarkov-dev/main/src/data/maps.json',
  maps: 'https://json.tarkov.dev/regular/maps',
  'maps-ru': 'https://json.tarkov.dev/regular/maps_ru',
  tasks: 'https://json.tarkov.dev/regular/tasks',
  'tasks-ru': 'https://json.tarkov.dev/regular/tasks_ru',
  items: 'https://json.tarkov.dev/regular/items',
  'items-ru': 'https://json.tarkov.dev/regular/items_ru',
  traders: 'https://json.tarkov.dev/regular/traders',
  'traders-ru': 'https://json.tarkov.dev/regular/traders_ru',
  'tasks-pve': 'https://json.tarkov.dev/pve/tasks',
  'tasks-season': 'https://json.tarkov.dev/pvp-season/tasks',
  'tasks-pve-ru': 'https://json.tarkov.dev/pve/tasks_ru',
  'tasks-season-ru': 'https://json.tarkov.dev/pvp-season/tasks_ru',
};
for (const [name, url] of Object.entries(files)) {
  const { existsSync } = await import('node:fs');
  if (!process.argv.includes('--refresh') && existsSync(path.join(root, 'data', 'raw', `${name}.json`))) continue;
  const response = await fetch(url, {signal: AbortSignal.timeout(60000)});
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  const data = await response.json();
  await writeFile(path.join(root, 'data', 'raw', `${name}.json`), JSON.stringify(data));
  console.log(`${name}: ${JSON.stringify(data).length} bytes`);
}
const config = JSON.parse(await (await import('node:fs/promises')).readFile(path.join(root, 'data/raw/map-config.json')));
await mkdir(path.join(root, 'public', 'maps'), {recursive:true});
for (const entry of config) {
  const map = entry.maps.find(m => m.projection === 'interactive' && m.svgPath);
  if (!map) continue;
  if (!process.argv.includes('--refresh') && (await import('node:fs')).existsSync(path.join(root, 'public/maps', `${entry.normalizedName}.svg`))) continue;
  const response = await fetch(map.svgPath, {signal:AbortSignal.timeout(60000)});
  if (!response.ok) { console.log(`Map ${entry.normalizedName}: unavailable (${response.status})`); continue; }
  const svg = await response.text();
  if (!svg.includes('<svg') || /<script|<foreignObject|\bon\w+\s*=/i.test(svg)) throw new Error('Unsafe SVG');
  await writeFile(path.join(root, 'public/maps', `${entry.normalizedName}.svg`), svg);
  console.log(`Map ${entry.normalizedName}: ${svg.length} bytes`);
}
const license=await fetch('https://raw.githubusercontent.com/the-hideout/tarkov-dev-svg-maps/main/LICENSE.md');
if(license.ok)await writeFile(path.join(root,'public/maps/LICENSE.md'),await license.text());

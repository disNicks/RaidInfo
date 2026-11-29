import {project} from './core.mjs';
import {seasonalBdRoutes} from './bd-data.mjs';

const BD_COLOR = '#ff91c0';

export function blackDivisionLayer(map, mode, floor, enabled) {
  if (!enabled) return {routes:[], note:''};

  const routes = seasonalBdRoutes[map.slug];
  if (!routes) return {routes:[], note:'BD · для этой карты нет схемы патрулей'};
  if (mode !== 'season') return {routes:[], note:'BD · данные этой карты относятся к сезону'};

  const groundZero = map.slug === 'ground-zero';
  const floorVisible = floor === 'all' || (!groundZero && floor === map.baseLayer);
  if (!floorVisible) {
    const note = groundZero ? 'BD · выбери «Все этажи» для схемы Эпицентра 21+' : 'BD · выбери уровень земли или все этажи';
    return {routes:[], note};
  }
  return {routes, note:'BD · пунктир — примерный патруль'+(groundZero ? ' (21+)' : '')};
}

export function blackDivisionRoutes(routes, map, unit) {
  if (!routes.length) return '';
  const lines = routes.map(route => {
    const points = route.map(([x,z]) => {
      const {x:svgX,y:svgY} = project({x,z},map);
      return `${svgX},${svgY}`;
    }).join(' ');
    return `<polyline points="${points}" stroke="#141a17" stroke-width="${5*unit}"/>
      <polyline data-bd-route points="${points}" stroke="${BD_COLOR}" stroke-width="${2.5*unit}"
        stroke-dasharray="${7*unit} ${4*unit}" marker-end="url(#bd-arrow)"/>`;
  });
  return `<defs><marker id="bd-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4" markerHeight="4" orient="auto">
      <path d="M0 0 10 5 0 10z" fill="${BD_COLOR}"/>
    </marker></defs>
    <g role="img" aria-label="Примерные маршруты Black Division" fill="none"
      stroke-linejoin="round" stroke-linecap="round" pointer-events="none">${lines.join('')}</g>`;
}

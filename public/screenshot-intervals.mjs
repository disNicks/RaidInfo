export const DEFAULT_SCREENSHOT_INTERVAL='40-60';
export const SCREENSHOT_INTERVALS={
  '10-15':[10,15],
  '20-30':[20,30],
  '40-60':[40,60],
  '60-90':[60,90],
  '90-120':[90,120],
};

export function validateScreenshotInterval(interval){
  if(typeof interval!=='string'||!Object.hasOwn(SCREENSHOT_INTERVALS,interval))throw new RangeError('Выберите интервал автоскриншотов из списка');
  return interval;
}

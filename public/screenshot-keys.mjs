export const SCREENSHOT_KEYS=['auto','Pause','PrintScreen',...Array.from({length:12},(_,i)=>'F'+(i+1))];
export const screenshotKeyLabel=key=>key==='auto'?'Как в EFT (автоматически)':key==='PrintScreen'?'Print Screen':key;
export function validateScreenshotKey(key){if(!SCREENSHOT_KEYS.includes(key))throw new RangeError('Выберите клавишу из списка: Pause, Print Screen или F1–F12');return key;}

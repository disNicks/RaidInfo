import {folderCheckHtml} from './folder-check-ui.mjs';
import {SCREENSHOT_KEYS,screenshotKeyLabel} from './screenshot-keys.mjs';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function shouldShowFirstRun(snapshot,{shown=false,modalOpen=false}={}){
  return !!snapshot&&snapshot.state!=='starting'&&snapshot.setupCompleted!==true&&!shown&&!modalOpen;
}
export function firstRunDialog(snapshot,folders,{busy=false}={}){
  const selected=snapshot?.autoScreenshot?.screenshotKey||'auto';
  return {body:`<p>Проверьте, что RaidInfo находит данные EFT, и выберите клавишу скриншота. После сохранения это окно больше не будет открываться при запуске.</p><h3>1. Папки EFT</h3><div class="button-row"><button data-action="check-eft-folders" ${busy?'disabled':''}>${busy?'Проверяю папки…':'Проверить папки EFT'}</button></div><div id="eft-folder-check" aria-live="polite">${folderCheckHtml(folders)}</div><h3>2. Клавиша скриншота в EFT</h3><label for="setup-screenshot-key">Клавиша, назначенная в игре</label><select id="setup-screenshot-key">${SCREENSHOT_KEYS.map(key=>`<option value="${key}" ${selected===key?'selected':''}>${esc(screenshotKeyLabel(key))}</option>`).join('')}</select><p>«Как в EFT» определяет клавишу автоматически. Ручной выбор должен совпадать с назначением «Скриншот» в игре.</p><p class="muted">Автоскриншоты можно включить отдельно в настройках. Их интервал случайный: 40–60 секунд.</p><p id="first-run-status" role="status"></p>`,foot:'<button data-action="close-modal">Позже</button><button class="primary" data-action="save-first-run">Сохранить и открыть карту</button>'};
}

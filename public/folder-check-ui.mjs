const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function folderCard(title,item){
  const found=item?.state==='found';
  const label=found?'Найдена':item?.state==='unreadable'?'Нет доступа':item?.state==='not-directory'?'Это файл, а не папка':'Не найдена';
  let note='';
  if(found&&item.kind==='screenshots')note=item.files?`Скриншотов PNG: ${item.files}. Папка доступна для чтения.`:'Папка доступна для чтения. Скриншотов пока нет — это нормально.';
  if(found&&item.kind==='logs')note=item.questLogReadable===false?'Путь найден, но открыть лог заданий не удалось. Проверьте доступ к файлам.':item.questLogs?`Логов заданий: ${item.questLogs}. Доступ к чтению подтверждён.`:'Папка доступна. Логи заданий пока не появились — запустите EFT и войдите в профиль.';
  if(found&&item.scanIncomplete)note+=' Часть папок сессий недоступна для проверки.';
  if(!found)note=item?.state==='unreadable'?'Не удалось прочитать папку. Проверьте права доступа.':item?.state==='not-directory'?'По этому адресу находится файл. Нужна папка.':title==='Скриншоты'?'По этому адресу папки пока нет. Сделайте первый игровой скриншот и повторите проверку.':'Запустите EFT и повторите проверку. При нестандартной установке проверьте путь к логам.';
  return `<div class="folder-check-card"><div class="between"><strong>${title}</strong><span class="tag ${found?'green':'grey'}">${label}</span></div>${item?.path?`<code class="folder-check-path">${esc(item.path)}</code>`:''}<p>${esc(note)}</p></div>`;
}
export function folderCheckHtml(report){
  if(!report)return '<p class="muted">Проверка покажет пути к логам квестов и скриншотам. Пустая папка скриншотов тоже считается найденной.</p>';
  return `<p class="${report.ready?'folder-check-ok':'folder-check-warning'}"><strong>${report.ready?'Папки EFT найдены':'Найдены не все папки — проверьте результат ниже'}</strong></p>${report.logs.length?report.logs.map(item=>folderCard('Логи квестов',item)).join(''):folderCard('Логи квестов',null)}${folderCard('Скриншоты',report.screenshots)}<p class="muted">Проверено: ${esc(new Date(report.checkedAt).toLocaleTimeString('ru-RU'))}. Проверка читает только список файлов, не создаёт скриншоты и не меняет игровые папки.</p>`;
}

<p align="center"><img src="public/icon.svg" width="72" height="72" alt="Логотип RaidInfo"></p>

<h1 align="center">RaidInfo</h1>
<p align="center">Интерактивные карты, журнал заданий и план рейда для Escape from Tarkov</p>
<p align="center"><a href="https://github.com/disNicks/RaidInfo/releases/download/v0.1.0/RaidInfo-v0.1.0-windows-x64.zip"><strong>Скачать для Windows x64</strong></a> · <a href="https://github.com/disNicks/RaidInfo/releases">Все релизы</a> · <a href="docs/guide.md">Руководство</a></p>

![Карта Таможни в RaidInfo с целями заданий, выходами и панелью фильтров](docs/raidinfo.jpg)

## Быстрый запуск

1. Скачайте `RaidInfo-v0.1.0-windows-x64.zip` из [релиза v0.1.0](https://github.com/disNicks/RaidInfo/releases/tag/v0.1.0).
2. Распакуйте архив целиком и откройте папку `RaidInfo`.
3. Дважды нажмите **Start-RaidInfo.cmd**. Приложение откроется в браузере по адресу `http://127.0.0.1:4317`.

Комплект рассчитан на Windows x64 и уже содержит среду запуска. Оставьте окно запуска открытым, пока пользуетесь RaidInfo. Для автонаблюдения за папками с логами и скриншотами используйте Chrome или Edge.

## Возможности

| Раздел | Что доступно |
| --- | --- |
| **Карты** | 10 офлайн-карт с этажами и слоями целей, выходов, спавнов и возможных мест появления боссов. |
| **Задания** | Отдельный прогресс в PvP, PvE и сезоне. Поиск по целям и предметам, фильтры по торговцу и Каппе, цепочки квестов. |
| **План рейда** | Ключи, расходники, отметки собранных предметов и порядок посещения ближайших точек. |
| **Импорт** | Предпросмотр событий из логов, позиция из имени скриншота, резервная копия профиля в JSON. |

Карты и каталог заданий входят в комплект и работают офлайн. Прогресс хранится в браузере. Логи и имена скриншотов читаются локально.

## Запуск из исходников

Нужен Node.js 22 или новее. Установка npm-пакетов не требуется.

```powershell
node launcher/local.mjs
node --test
```

Интерфейс и логика находятся в `public/`, тесты в `tests/`, скрипты обновления справочников в `tools/`. Как обновлять снимки данных и пользоваться импортом, описано в [руководстве](docs/guide.md).

## Источники и атрибуция

- Задания, локализация, предметы и координаты получены из [Tarkov.dev API](https://tarkov.dev/api/). Настройки проекций взяты из [репозитория The Hideout](https://github.com/the-hideout/tarkov-dev/blob/main/src/data/maps.json).
- SVG-карты созданы Shebuka и The Hideout. Карты распространяются по [CC BY-NC-SA 4.0](public/maps/LICENSE.md), а авторы указывают [ограничения на использование в читах](https://github.com/the-hideout/tarkov-dev-svg-maps#-license--use-restrictions). Исходные SVG сохранены, цвета в приложении задаёт CSS.
- RaidInfo — независимый проект. Escape from Tarkov и игровые материалы принадлежат Battlestate Games и соответствующим правообладателям.

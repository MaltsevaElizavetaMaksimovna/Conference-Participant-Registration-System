# PhotoCraft в Regsys

Здесь лежит статическая web-сборка [PhotoCraft](https://github.com/storytold/photocraft)
версии **0.23.1** (release archive `photocraft-web-0.23.1.zip`,
sha256 `3a498eb517bca6cec89f9c6b1fc6448269a05428c8a3a4637c16817da157f03c`).
Regsys отдаёт её с того же домена по адресу `/photocraft/` и открывает отдельной вкладкой.

## Почему 0.23.1

Web-сборки 0.24.x нестабильны: приложение может падать при старте или при открытии
предпросмотра. 0.23.1 проверена в Chrome: открывает `.ora`, сохраняет `.psd`.

## Отличия от архива

- Добавлена копия `snippets/` в `app/snippets/`: eframe запрашивает snippet по пути
  `/app/snippets/…`, хотя в архиве он лежит только в корне. Без этой копии приложение
  зависает на «Loading PhotoCraft…».
- Встроенный `<script type="module">` из `index.html` вынесен в `photocraft-boot.js`:
  строгий CSP Regsys (`script-src 'self' 'wasm-unsafe-eval'`) не разрешает inline-скрипты.
  Содержимое скрипта не менялось. При обновлении PhotoCraft перенесите новый inline-скрипт
  в этот файл.
- `test.ora` из архива не входит (это не часть релиза).
- Всё остальное — файлы релиза без изменений; лицензии и NOTICE лежат рядом.

## Как обновить

1. Скачать `photocraft-web-<версия>.zip` из release-страницы upstream, сверить sha256.
2. Распаковать, заменить файлы в этой папке, сохранив `README.regsys.md`.
3. Скопировать `snippets/` в `app/snippets/`.
4. Проверить `app/parts.txt`, хеши в `index.html` и `_headers`; при смене имён обновить
   `deploy/Caddyfile` (правила кеширования и `Content-Type: application/wasm`).

## Как это работает

PhotoCraft — целиком клиентский редактор (Rust/WASM). У web-сборки нет API, MCP или
скриптов, поэтому Regsys обменивается с ним файлами:

1. `GET …/templates/{id}/photocraft` собирает OpenRaster `.ora`: наклейка, по слою на
   элемент шаблона и палитра свободных полей.
2. Пользователь открывает `.ora` в PhotoCraft, двигает/масштабирует слои, сохраняет
   `Ctrl+S` → `.psd`.
3. `POST …/templates/{id}/photocraft` читает `.psd` и обновляет шаблон.

Ассеты нельзя сжимать повторно (`app/…part-aa` уже gzip), поэтому Caddy отдаёт
`/photocraft/*` без `encode`. Тяжёлые файлы имеют хеш в имени и кешируются надолго;
`index.html`, `app/parts.txt` и `app/photocraft-web.js` перепроверяются при каждом открытии.

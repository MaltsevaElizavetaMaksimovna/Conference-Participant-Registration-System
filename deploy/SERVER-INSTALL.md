# Установка на Linux-сервер

> Первый раз на сервере и в SSH? Начните с [FIRST-TIME.md](FIRST-TIME.md): пошагово,
> с нуля, с объяснением каждой команды. Этот документ — справочник для тех,
> кто уже понимает, что делает.

Инструкция для production. Код проверен на `d59aa47` (CI зелёный на всех пяти job'ах);
изменения после него — только документы и скрипт сборки поставки, код приложения не менялся.
Все команды выполняются на сервере из каталога поставки, если не указано иное.
`<sha>` в именах файлов — короткий хеш коммита поставки.

## 1. Что понадобится

| Что | Требование |
|---|---|
| Сервер | Linux x86_64 (Ubuntu 22.04/24.04 LTS), 2 vCPU, 2 ГБ RAM, 20 ГБ диска |
| ПО | Docker Engine 24+ и плагин `docker compose` v2 |
| Сеть | Порты 80 и 443 доступны с панели, терминалов, телефонов и агента печати |
| DNS | Имя вида `reg.example.ru` уже указывает на сервер |
| Доступ | `root` или пользователь в группе `docker`, SSH по ключу |

Система работает в LAN или в интернете. Для LAN сертификат выпускает сам шлюз,
для публичного имени — Let's Encrypt (нужны порты 80 и 443 из интернета).

## 2. Что в поставке

```
backend/            API, миграции, скрипты бэкапа
client/             SPA (собирается внутри образа edge)
agent/              агент печати для Windows-терминала
deploy/             Caddyfile, конфигурация киосков, эта инструкция, build-release.sh
docker-compose.prod.yml            production: db, api, backup, edge
docker-compose.backup-mirror.yml   зеркало резервных копий на второй носитель
docker-compose.kiosk.yml           HTTPS-вход киосков по сертификату устройства
VERSION             короткий и полный хеш коммита и дата сборки поставки
scripts/verify.sh   полная проверка проекта (для разработки)
```

## 3. Подготовка сервера

```bash
# обновление и базовые пакеты
apt update && apt upgrade -y
apt install -y ca-certificates curl gnupg git

# Docker Engine и compose v2 (официальный репозиторий)
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" \
  > /etc/apt/sources.list.d/docker.list
apt update
apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
docker compose version

# время и часовой пояс площадки
timedatectl set-timezone Asia/Tomsk
timedatectl set-ntp true

# файрвол: SSH, HTTP, HTTPS
ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable
```

Каталог установки — `/opt/regsys`. Он не должен лежать на сетевой шаре:
там тома PostgreSQL, фото участников и резервные копии.

## 4. Доставка и распаковка

На своей машине:

```bash
scp regsys-<sha>.tar.gz root@server:/tmp/
```

На сервере:

```bash
cd /opt
sha256sum /tmp/regsys-<sha>.tar.gz     # сверьте с файлом .sha256 из поставки
tar -xzf /tmp/regsys-<sha>.tar.gz
mv regsys-<sha> regsys                 # если каталог уже есть — см. раздел «Обновление»
cd /opt/regsys
```

## 5. Переменные окружения

```bash
cp deploy/prod.env.example .env.prod
chmod 600 .env.prod
# отредактируйте: RS_PUBLIC_HOST, POSTGRES_PASSWORD, RS_SECRET_KEY,
# RS_BOOTSTRAP_ADMIN_* (логин и пароль первого администратора)
openssl rand -hex 24     # значение для POSTGRES_PASSWORD
openssl rand -hex 32     # значение для RS_SECRET_KEY
```

Пароль PostgreSQL передаётся в контейнер и попадает в URI базы. Если в пароле есть
символы вроде `@ : / ?`, дополнительно задайте URL-кодированную копию в
`POSTGRES_PASSWORD_URI`.

`RS_TLS_ISSUER`: `internal` — для LAN (Caddy выпускает свой корневой сертификат),
`acme` — для публичного домена. Публичный домен вроде `regsys.red.tpu.ru`, открытый
снаружи на 80 и 443, ставится на `acme`: сертификат настоящий, продлевается сам,
корневой сертификат по устройствам раздавать не нужно. Если порт 80 снаружи закрыт,
Let's Encrypt домен не подтвердит — тогда остаётся `internal`.
`RS_TIMEZONE` — часовой пояс площадки.

## 6. Сборка образов

```bash
cd /opt/regsys
set -a; . ./.env.prod; set +a          # переменные нужны compose и сборке
./deploy/build-release.sh              # сборка + проверка конфигурации и Caddyfile
```

Скрипт собирает три образа (`api`, `backup`, `edge`), проверяет `docker compose config`,
прогоняет `caddy validate` и ставит метки `regsys/api:<sha>`, `regsys/backup:<sha>`,
`regsys/edge:<sha>`. Тег берётся из файла `VERSION` (на сервере нет git) или из git;
свой тег задаётся флагом `--tag=v1.0.0`. Сведения о сборке — `dist/build-info-<sha>.txt`.

Сборка **требует интернета**: внутри образа ставятся pip- и npm-зависимости.
Если сервер без доступа в интернет, соберите образы на машине с Docker и интернетом
и перенесите их архивом:

```bash
# на машине сборки
set -a; . ./.env.prod; set +a
./deploy/build-release.sh --save
scp dist/regsys-images-<sha>.tar.gz root@server:/opt/regsys/dist/

# на сервере
cd /opt/regsys
sha256sum -c dist/regsys-images-<sha>.tar.gz.sha256
docker load -i dist/regsys-images-<sha>.tar.gz
```

## 7. Первый запуск

```bash
cd /opt/regsys
set -a; . ./.env.prod; set +a

# 1. база
docker compose -f docker-compose.prod.yml up -d --wait db

# 2. схема
docker compose -f docker-compose.prod.yml run --rm --no-deps api python -m app.cli migrate

# 3. первый администратор (только на пустой базе)
docker compose -f docker-compose.prod.yml run --rm --no-deps \
  -e RS_BOOTSTRAP_ADMIN_LOGIN="$RS_BOOTSTRAP_ADMIN_LOGIN" \
  -e RS_BOOTSTRAP_ADMIN_PASSWORD="$RS_BOOTSTRAP_ADMIN_PASSWORD" \
  api python -m app.cli bootstrap

# 4. всё остальное
docker compose -f docker-compose.prod.yml up -d

# 5. состояние
docker compose -f docker-compose.prod.yml ps
curl -k "https://$RS_PUBLIC_HOST/health"
```

Ожидается `{"status":"ok","db":"ok"}`. Панель: `https://<имя>/login` — вход логином
и паролем администратора из `bootstrap`.

Если сервис `api` не поднимается, смотрите `docker compose logs api`:
чаще всего это `RS_SECRET_KEY` по умолчанию или недоступная база.

## 8. TLS и доверие устройств

При `RS_TLS_ISSUER=acme` сертификат выдаётся автоматически при первом запросе:
убедитесь, что имя резолвится в этот сервер, порт 80 доступен из интернета, а сам
сервер может исходяще открыть `acme-v02.api.letsencrypt.org:443`. Выпуск виден в
`docker compose logs -f edge`; продление идёт само, том `caddy_data` хранит сертификаты.

Для `RS_TLS_ISSUER=internal` браузеры и телефоны должны доверять корневому
сертификату шлюза:

```bash
docker compose -f docker-compose.prod.yml cp \
  edge:/data/caddy/pki/authorities/local/root.crt ./regsys-root.crt
```

Установите `regsys-root.crt` в доверенные корневые центры на панели, телефонах
и киосках. Для агента печати укажите путь к PEM-файлу в `SSL_CERT_FILE`.
Сохраняйте том `caddy_data`: при его потере сертификат придётся раздавать заново.

Для `RS_TLS_ISSUER=acme` выпуск идёт автоматически; проверьте, что имя резолвится
и порты 80/443 доступны из интернета.

## 9. Настройка в панели

Порядок важен: терминал подключается к конкретной конференции по её коду.

1. **Конференция** — «Настройки → Конференции → + Создать конференцию»: название,
   даты, время начала и окончания (оба или ни одного) и место. Выберите её в
   селекторе «Рабочая конференция» в шапке панели: участники, счётчик, журнал,
   импорт и SSE работают строго по выбранной конференции.
2. **Код подключения** — у конференции нажмите «Код подключения». Код из 8 символов
   показывается один раз и живёт до следующей выдачи; предыдущий код сразу
   перестаёт работать.
3. **Терминал** — на киоске откройте `https://<имя>/` (обычный браузер, клиентский
   сертификат не нужен). Введите код конференции и имя терминала. Терминал
   сгенерирует секрет, создаст заявку и будет ждать подтверждения.
4. **Подтверждение** — «Настройки → Подключение терминалов»: заявка со статусом
   «Ожидает». Нажмите «Подтвердить», выберите существующий принтер или создайте
   новый (название и имя очереди Windows). При необходимости перепривяжите
   существующий терминал. После подтверждения терминал сам получит токен и начнёт
   работу; он появится в «Терминалы и принтеры».
5. **Отклонение и повтор** — «Отклонить» даёт на терминале экран «Заявка отклонена»,
   через 15 минут заявка истекает. В обоих случаях нужен новый код.
6. **Шаблоны** — лицевая и, для двустороннего бейджа, оборотная сторона.
   Пробная печать не регистрирует участника.
7. **Импорт** — «Импорт данных»: файл `.xlsx`/`.csv` до 10 МБ и 5000 строк.
   История загрузок и шаблон — по выбранной конференции; в шаблоне уже есть её
   дополнительные поля. Загрузка из Битрикс24 пока недоступна.
8. **Сотрудники** — учётные записи регистраторов с ролью без прав администратора.

## 10. Терминалы-киоски: подключение по коду и необязательный mTLS

**Основной путь.** Терминал — обычный браузер на `https://<имя>/`. Клиентский
сертификат и токен в конфиге шлюза не нужны: терминал вводит код конференции и
имя, администратор подтверждает заявку (раздел 9), после чего терминал хранит
свой токен в `localStorage` и отправляет его сам. Секрет заявки генерирует
терминал; в URL и журналы он не попадает.

**Необязательное усиление — mTLS.** Если киоск стоит в людном месте и нужен
отдельный DNS-адрес с клиентским сертификатом, можно включить вход по mTLS
дополнительным compose-файлом. В поставке `deploy/kiosk-site.caddy.example` и
`deploy/kiosk.caddy` — **legacy-вариант**: шлюз проверяет сертификат устройства и
сам подставляет токен терминала из `secrets/*.token`. Он остаётся для
существующих установок, но больше не единственный способ подключения.

Если mTLS нужен вместе с подключением по коду (без токена в шлюзе), адаптируйте
пример: в `regsys_kiosk_api` уберите строку
`header_up Authorization "Terminal {args[0]}"` — заголовок терминала должен
проходить как есть; добавьте `/api/pairing/terminal` и
`/api/pairing/terminal/status` в `@write`, иначе браузер не отправит заявку; в
`sites/kiosk-a.caddy` оставьте authority, цепочку CA и PEM устройства без файла
токена. Не оставляйте оба способа одновременно.

Legacy-вариант с токеном шлюза:

```bash
mkdir -p /opt/regsys-kiosk/{sites,trust,secrets}
chmod 700 /opt/regsys-kiosk /opt/regsys-kiosk/secrets
cp deploy/kiosk-site.caddy.example /opt/regsys-kiosk/sites/kiosk-a.caddy
# в файле: имя устройства kiosk-a.example.ru и пути внутри контейнера
#   trust/<ca>.pem, trust/<device>.pem, secrets/kiosk-a.token
chmod 600 /opt/regsys-kiosk/secrets/kiosk-a.token
```

Сертификат устройства выпускает администратор: назначение `Client Authentication`,
закрытый ключ остаётся на киоске, на шлюз кладутся публичная цепочка CA и
публичный сертификат устройства. Токен терминала (если он используется в шлюзе) —
ровно значение из панели, без перевода строки и BOM.

Для сертификата самого киоска есть отдельная настройка `RS_KIOSK_TLS_ISSUER`
(по умолчанию `internal`): имя киоска обычно не публикуется в интернете, поэтому
киоску проще выдать сертификат внутреннего CA. Тогда `regsys-root.crt` из раздела 8
нужно поставить и на каждый киоск. Если у киосков есть публичные DNS-имена и они
доступны на 80/443 — задайте `RS_KIOSK_TLS_ISSUER=acme`, и сертификаты будут
настоящими.

```bash
cd /opt/regsys
export RS_KIOSK_CONFIG_DIR=/opt/regsys-kiosk
docker compose -f docker-compose.prod.yml -f docker-compose.kiosk.yml config --quiet
docker compose -f docker-compose.prod.yml -f docker-compose.kiosk.yml run --rm --no-deps \
  edge caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
docker compose -f docker-compose.prod.yml -f docker-compose.kiosk.yml up -d --no-deps --force-recreate edge
```

Отзыв доступа: отключить терминал в панели (или отклонить/отозвать его заявку),
удалить файл сайта, пересоздать `edge`. Замена сертификата — новый ключ на киоске,
новый PEM на шлюзе, пересоздать `edge`.

## 11. Агент печати на терминале (Windows)

1. Возьмите `regsys-agent.exe` из артефакта CI (`regsys-agent-windows`) или соберите
   на Windows: `powershell -File agent\build.ps1`.
2. В панели у нужного принтера нажмите «Код агента»: одноразовый код на 30 минут.
   Принтер уже привязан к терминалу при подтверждении заявки; отдельный принтер
   «сам по себе» больше не заводится.
3. На терминале обменяйте код на токен (запрос без входа сотрудника):

   ```powershell
   $code = Read-Host 'Код агента из панели'
   $r = Invoke-RestMethod -Method Post -Uri 'https://<имя>/api/pairing/agent' `
     -ContentType 'application/json' -Body (@{code = $code} | ConvertTo-Json)
   $r.token
   ```

   Код одноразовый; после обмена агент сохраняет токен `agt_…` у себя, старый
   токен перестаёт работать. Токен не передавайте в URL и не пишите в журналы.
4. Установите агента: `Set-PrintAgent.ps1 -Action Install ...`; на запрос токена
   вставьте полученный `agt_…`. Скрипт запишет его в защищённый `agent.ini` и
   настроит задачу `Regsys Print Agent`.
5. Установите корневой сертификат шлюза (раздел 8) и задайте `SSL_CERT_FILE`.
6. Проверьте: в панели принтер становится «на связи» после первого heartbeat,
   задание печати доходит до принтера, наклейка выходит.
7. Автозапуск и режим киоска — `agent/kiosk/Set-PrintAgent.ps1`,
   `agent/kiosk/Set-TerminalKiosk.ps1` (Assigned Access, выбор сертификата
   устройства — `agent/kiosk/AutoSelectCertificateForUrls.reg.example`).

## 12. Резервное копирование

Сервис `backup` работает постоянно: первая копия при старте, далее каждые 30 минут
(`RS_BACKUP_INTERVAL_MIN`), хранятся последние 48 комплектов (дамп БД + ZIP фото)
в томе `appdata`.

```bash
docker compose -f docker-compose.prod.yml logs --tail 50 backup
docker compose -f docker-compose.prod.yml exec backup python -m scripts.backup list
docker compose -f docker-compose.prod.yml exec backup python -m scripts.backup verify
```

Второй носитель (флешка, сетевой диск) — отдельным compose-файлом:

```bash
export RS_BACKUP_MIRROR_HOST_DIR=/mnt/backup/regsys
install -d -m 0700 -o 1000 -g 1000 "$RS_BACKUP_MIRROR_HOST_DIR"
docker compose -f docker-compose.prod.yml -f docker-compose.backup-mirror.yml up -d backup
docker compose -f docker-compose.prod.yml -f docker-compose.backup-mirror.yml exec backup \
  python -m scripts.backup verify --file /backup-mirror/<имя>.dump
```

Восстановление: остановить `api` и `backup`, распаковать фото в `RS_PHOTO_DIR`
(volume `appdata`, каталог `/home/app/photos`), залить дамп
`pg_restore --clean --if-exists --no-owner -d <БД> <файл>.dump`, поднять сервисы.
В копиях персональные данные — храните их так же, как базу.

## 13. Проверка после выкладки

- `https://<имя>/` открывается, HTTP редиректит на HTTPS, есть `Strict-Transport-Security`.
- `/health` отвечает `ok`, БД доступна.
- Вход администратора, `Secure` и `HttpOnly` у cookie `rs_session`.
- Запрос на изменение без `X-Requested-With: rs` отклоняется (CSRF).
- Выбор рабочей конференции в шапке сохраняется после перезагрузки страницы;
  участники, счётчик, журнал, импорт и SSE показывают только её данные.
- Терминал подключается по коду: ввод кода и имени → заявка в панели →
  подтверждение → терминал сам начинает работу. Отклонение и истечение заявки
  дают разные понятные экраны; отозванный токен возвращает экран подключения.
- Два терминала разных конференций видят только своих участников; переключение
  конференции в панели не меняет их поведение.
- Импорт файла в выбранную конференцию, история загрузок и шаблон с её
  дополнительными полями.
- Терминал: скан → данные → «Да, всё верно» → наклейка на принтере этого терминала.
- Две панели видят регистрацию не позже 5 секунд (SSE).
- Профиль по QR с наклейки открывается на телефоне.
- `python -m scripts.backup verify` успешен, зеркало на втором носителе появилось.
- Полный сценарий приёмки — `deploy/acceptance.md`.

## 14. Обновление

```bash
cd /opt
tar -xzf /tmp/regsys-<новый-sha>.tar.gz
rsync -a --exclude .env.prod --exclude dist --exclude .git \
  regsys-<новый-sha>/ regsys/
cd regsys
set -a; . ./.env.prod; set +a
./deploy/build-release.sh
docker compose -f docker-compose.prod.yml up -d --wait db
docker compose -f docker-compose.prod.yml run --rm --no-deps api python -m app.cli migrate
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml ps
```

При первом обновлении на конфигурацию с `RS_PROXY_IP_RANGE` пересоздайте сеть
`proxy_api`. После проверки резервной копии, до замены файлов, выполните
`docker compose down` с теми же Compose-файлами, настройками и именем проекта,
с которыми запущен сервер. Не передавайте `--volumes`: данные нужны для миграции.

Перед обновлением сделайте внеплановую копию:
`docker compose -f docker-compose.prod.yml exec backup python -m scripts.backup now`
(плановый контейнер на это время остановите, чтобы два процесса не писали в каталог).

## 15. Откат

```bash
cd /opt/regsys
docker compose -f docker-compose.prod.yml down          # тома сохраняются
docker compose -f docker-compose.prod.yml up -d         # предыдущие образы
```

Образы предыдущей сборки остаются в `regsys/{api,backup,edge}:<старый-sha>`.
Если миграция меняла схему и нужен полный откат — восстановите дамп, снятый
перед обновлением, и поднимите контейнеры на тех же томах.

## 16. Диагностика

| Симптом | Что проверить |
|---|---|
| `api` перезапускается | `docker compose logs api`; `RS_SECRET_KEY`, `RS_DATABASE_URL`, доступность `db` |
| 502 от шлюза | `docker compose ps`, healthcheck `api`, логи `edge` |
| Браузер не доверяет сертификату | корневой сертификат из раздела 8 установлен на клиенте |
| Терминал «Ожидайте подтверждения» | заявка в «Настройки → Подключение терминалов», статус «Ожидает»; подтвердите её |
| Терминал «Не подключён» | выдайте новый код конференции; проверьте, что терминал не отключён в панели |
| Терминал «Нет связи с сервером» | DNS, порт 443, `docker compose logs edge`, сеть киоска |
| Киоск получает 403 | Origin и DNS-имя киоска, `Sec-Fetch-Site`; для legacy mTLS — файл токена |
| Наклейка не печатается | агент запущен, принтер в панели «на связи», задание в очереди, USB |
| «Участник не найден» | рабочая конференция в панели или привязка терминала, список загружен, формат QR (regex у конференции) |

Журналы HTTP-запросов Caddy и Uvicorn отключены намеренно: в URL профиля и
параметрах могут быть персональные данные. Диагностика — по состояниям контейнеров
и журналу событий в панели.

## 17. Безопасность

- `RS_SECRET_KEY`, `POSTGRES_PASSWORD`, токены устройств — только в окружении,
  `localStorage` терминала или защищённом `agent.ini`; в git и в переписке их не
  хранить. Коды подключения показываются один раз, в БД лежат только их хеши.
- SSH — только по ключу, вход root по паролю выключен; порты 80/443 нужны,
  остальные закрыты файрволом.
- Панель доступна только по HTTPS; пароли сотрудников — argon2-хеши в базе.
- Резервные копии и каталог фото содержат персональные данные: доступ к ним
  ограничить так же, как к базе.
- Legacy-вход киосков по mTLS (если включён): каталог `/opt/regsys-kiosk` — `0700`,
  файл токена — `0600`, монтируется только в `edge` и только на чтение. При
  подключении по коду файл токена в шлюзе не нужен.

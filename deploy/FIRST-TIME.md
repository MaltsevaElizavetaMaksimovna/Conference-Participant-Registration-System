# Первый раз на сервере: пошагово, без предположений

Эта инструкция — для случая «я впервые подключился по SSH и ничего не знаю».
Делайте шаги по порядку, не пропуская. Каждый блок команд копируется целиком,
вставляется в окно терминала и выполняется по Enter.

## Что мы делаем

На сервере (обычный Linux) поднимаются четыре контейнера Docker:

- `db` — база данных PostgreSQL (внутри, наружу не открыта);
- `api` — сам сервер приложения;
- `backup` — резервные копии каждые 30 минут;
- `edge` — веб-сервер Caddy: отдаёт сайт, HTTPS и проксирует API.

Снаружи открыты только порты 80 и 443. Всё остальное — внутри Docker.

---

## Шаг 0. Что переносить на свой компьютер

**Один файл** — архив поставки `regsys-<sha>.tar.gz`. В нём уже есть весь код,
Dockerfile'ы, compose-файлы, конфиг Caddy, миграции и инструкции. Больше ничего
копировать не нужно.

Дополнительно (по желанию) — файл `regsys-<sha>.tar.gz.sha256`, чтобы проверить,
что архив не побился при передаче. Это необязательно.

Отдельно, **не для сервера**: `regsys-agent.exe` нужен на Windows-терминале
с принтером. На сервер его не кладём.

Исключение: если сервер **без интернета**, понадобится второй файл —
архив собранных образов `regsys-images-<sha>.tar.gz` (см. раздел «Если сервер без интернета»).

---

## Шаг 1. Что нужно знать заранее

Запишите на листочек:

| Что | Пример | Где взять |
|---|---|---|
| IP сервера | `10.10.0.15` | у администратора / панель хостинга |
| Логин | `root` | там же |
| Пароль или ключ | `~/.ssh/id_rsa` или `server.ppk` | там же |
| Имя сайта | `reg.university.ru` | DNS, указывает на IP сервера |

Если своего домена нет, можно работать по IP — тогда `RS_PUBLIC_HOST` = этот IP.

---

## Шаг 2. Подключение к серверу

На **своём компьютере** (Windows) откройте PowerShell: Пуск → наберите `powershell` → Enter.

```powershell
ssh root@10.10.0.15
```

Если вход по ключу-файлу:

```powershell
ssh -i C:\Users\root\Downloads\server.ppk root@10.10.0.15
```

Что произойдёт:

1. Первый раз спросит `Are you sure you want to continue connecting (yes/no)?` —
   напишите `yes` и Enter. Это нормально: компьютер запоминает сервер.
2. Попросит пароль — **при вводе пароль не виден**: ни звёздочек, ни точек.
   Просто наберите и нажмите Enter.
3. Появится приглашение вида `root@server:~#`. Это значит, что вы **на сервере**.
   Дальше все команды выполняются там, пока не сказано «на своём компьютере».

Проверка, что вы там, где нужно:

```bash
whoami && hostname
```

Должно вывести `root` и имя сервера. Если вывело имя вашего ноутбука — вы всё ещё
на своём компьютере.

---

## Шаг 3. Проверка сервера

```bash
cat /etc/os-release | head -3
free -h
df -h /
```

Что смотреть: Ubuntu/Debian в первой строке, памяти хотя бы 2 ГБ, места на `/`
хотя бы 15 ГБ свободно.

Проверка Docker:

```bash
docker --version && docker compose version
```

Если выводит версии — Docker есть, переходите к шагу 5.
Если пишет `command not found` — выполняйте шаг 4.

### 3а. Если вы не root (в приглашении `$`, а не `#`)

Всё, что ниже, в инструкции написано для root. Проще всего один раз переключиться:

```bash
sudo -i
```

Спросит ваш пароль (тот, которым заходили по SSH), после этого приглашение станет
`root@…#` и все команды из инструкции выполняются как есть, без `sudo` перед каждой.
Выйти обратно в обычного пользователя — `exit`.

Если `sudo -i` пишет, что вас нет в sudoers, — нужен доступ администратора сервера.

### 3б. Если мало памяти — добавьте swap

1.9 ГБ оперативной памяти системе хватает, но сборка образов (Node + Python внутри
Docker) любит съесть больше и может упасть с `Killed`/`out of memory`.
Добавьте файл подкачки на 2 ГБ — это страховка, а не костыль:

```bash
fallocate -l 2G /swapfile
chmod 600 /swapfile
mkswap /swapfile
swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
free -h
```

В строке `Swap` должно появиться `2.0Gi`. После перезагрузки swap подключится сам.

Проверка процессора (для сборки желательно 2 ядра, на одном всё работает, но медленно):

```bash
nproc
```


---

## Шаг 4. Установка Docker (если его нет)

Копируйте **весь блок целиком** — это одна последовательность команд:

```bash
apt update && apt upgrade -y
apt install -y ca-certificates curl gnupg

install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc

echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" > /etc/apt/sources.list.d/docker.list

apt update
apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

Проверка:

```bash
docker --version && docker compose version
```

Ставьте именно `docker-ce` из репозитория Docker, как в блоке выше. Версию из snap
(`snap install docker`) лучше не брать: она медленнее, хуже работает с монтированием
каталогов и создаёт лишние проблемы с правами на тома.

Если сервер не Ubuntu, а Debian — те же команды подходят (репозиторий `debian`).
Если совсем другой дистрибутив — скажите мне, дам вариант.

---

## Шаг 5. Файрвол и часовой пояс

```bash
timedatectl set-timezone Asia/Tomsk
timedatectl set-ntp true

ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable
```

`22` — SSH (чтобы не потерять доступ), `80` и `443` — сайт.
На вопрос про SSH в `ufw --force enable` отвечать не придётся: флаг `--force` уже дан.

Проверка:

```bash
ufw status
```

Должны быть строки `22/tcp ALLOW`, `80/tcp ALLOW`, `443/tcp ALLOW`.

### 5а. Про порт 22 (SSH)

`22` — это SSH, по нему вы сейчас и работаете. К сайту он отношения не имеет:
для Let's Encrypt и для браузера нужны только 80 и 443.

- `22` открывается **до** `ufw enable` (в блоке выше так и сделано), иначе вы
  потеряете доступ к серверу и придётся идти в консоль хостинга.
- Проверять изменения файрвола надёжнее вторым окном: не закрывая текущую сессию,
  подключитесь заново (`ssh root@...`). Если пускает — всё в порядке.
- Если сервер виден из интернета целиком, `22` — единственная «лишняя» дверь.
  Тогда либо разрешите SSH только своей подсети/VPN, либо оставьте ключи вместо
  пароля и поставьте `fail2ban`.
- Docker публикует свои порты в обход `ufw` — наружу смотрят только 80 и 443,
  потому что в compose их публикует единственный сервис `edge`.


---

## Шаг 6. Как перенести архив на сервер

Есть два окна: **PowerShell на вашем компьютере** и **окно SSH с сервером**.
`scp` выполняется в PowerShell (не в SSH!) — это отдельная команда, которая
копирует файл по сети.

В PowerShell:

```powershell
cd C:\Users\root\Documents\deepseek-harness\default-workspace\release
scp .\regsys-XXXXXXX.tar.gz root@10.10.0.15:/tmp/
```

Вместо `XXXXXXX` — тот хеш, который есть в имени файла (посмотрите `dir` в этой папке).
Пароль спросит тот же, что и для SSH. Прогресс показывается процентами.

Если путь к файлу содержит пробелы, берите его в кавычки:

```powershell
scp "C:\Users\root\Desktop\новая папка\regsys-XXXXXXX.tar.gz" root@10.10.0.15:/tmp/
```

Вернитесь в окно SSH и убедитесь, что файл на месте:

```bash
ls -lh /tmp/regsys-*.tar.gz
```

Должна быть строка с размером около `1.2M`.

---

## Шаг 7. Распаковка

В окне SSH:

```bash
cd /opt
tar -xzf /tmp/regsys-XXXXXXX.tar.gz
ls
```

Появится каталог с именем архива, например `regsys-f7d7826`.
Переименуйте его в `regsys` (так проще в дальнейшем):

```bash
mv /opt/regsys-XXXXXXX /opt/regsys
cd /opt/regsys
ls
```

Вы должны увидеть `backend  client  deploy  docker-compose.prod.yml  VERSION` и т.д.

---

## Шаг 8. Настройки (файл `.env.prod`)

Создаём файл настроек из шаблона и открываем редактор:

```bash
cd /opt/regsys
cp deploy/prod.env.example .env.prod
chmod 600 .env.prod
nano .env.prod
```

В редакторе `nano`:

- стрелками перемещайтесь по тексту, обычным набором — правите;
- **сохранить**: `Ctrl+O`, затем Enter;
- **выйти**: `Ctrl+X`;
- на сервере вставка из буфера — правая кнопка мыши (в Windows-терминале).

Что заполнить (строки с `#` — комментарии, их не трогаем):

1. `RS_PUBLIC_HOST=` — ваше имя сайта, без `https://` и без слэша на конце,
   например `reg.university.ru`. Если домена нет — IP сервера.
2. `POSTGRES_PASSWORD=` — пароль базы. Сгенерируйте отдельным окном SSH:
   ```bash
   openssl rand -hex 24
   ```
   Скопируйте вывод (одна строка из букв и цифр) и вставьте после `=`.
3. `RS_SECRET_KEY=` — ключ шифрования:
   ```bash
   openssl rand -hex 32
   ```
   Так же вставьте вывод.
4. `RS_BOOTSTRAP_ADMIN_LOGIN=admin` — оставьте.
5. `RS_BOOTSTRAP_ADMIN_PASSWORD=` — придумайте пароль администратора панели
   (не короче 8 символов) и впишите.
6. `RS_TLS_ISSUER=` — выберите одно:
   - **`acme`** — если у домена публичная DNS-запись и сервер доступен из интернета
     на портах 80 и 443. Пример: `regsys.red.tpu.ru`. Тогда сертификат настоящий,
     продлевается сам, шаг 12 пропускается, а на телефонах и терминалах ничего
     устанавливать не нужно.
   - **`internal`** — если домен (или IP) виден только внутри сети: шлюз выпустит
     свой сертификат, его нужно поставить на все устройства (шаг 12).
7. `RS_TIMEZONE=Asia/Tomsk` — поменяйте на свой город, если нужно.

Сохраните (`Ctrl+O`, Enter) и выйдите (`Ctrl+X`).

Проверка, что ничего не потерялось:

```bash
grep -E "RS_PUBLIC_HOST|RS_SECRET_KEY|POSTGRES_PASSWORD|RS_BOOTSTRAP_ADMIN_LOGIN" .env.prod
```

Пароли в выводе будут видны — это ваш сервер, нормально. Никому этот вывод не пересылайте.

---

## Шаг 9. Сборка

```bash
cd /opt/regsys
set -a; . ./.env.prod; set +a
./deploy/build-release.sh
```

Что происходит: скачиваются зависимости Python и Node, собираются три образа.
Это занимает **5–15 минут**, в это время в окне бегут строки — так и должно быть.
Прерывать (`Ctrl+C`) не нужно.

Успешный конец выглядит примерно так:

```
== Метки образов
  regsys/api:XXXXXXX  ... МБ
  regsys/backup:XXXXXXX  ... МБ
  regsys/edge:XXXXXXX  ... МБ

Сведения о сборке: dist/build-info-XXXXXXX.txt
```

Если появилось слово `Ошибка` — не паникуйте, смотрите раздел «Если что-то сломалось».

После успешной сборки освободите место от временных слоёв — они больше не нужны:

```bash
docker builder prune -f
df -h /
```

Если сборка упала с `Killed` или `out of memory` — это нехватка памяти:
добавьте swap (шаг 3б) и повторите сборку либо соберите образы на другой машине
с Docker (раздел «Если сервер без интернета», `--save`) и загрузите их на сервер.

---

## Шаг 10. Первый запуск

Выполняйте по одной команде, дожидаясь окончания каждой:

```bash
cd /opt/regsys
set -a; . ./.env.prod; set +a
```

1. База:

```bash
docker compose -f docker-compose.prod.yml up -d --wait db
```

2. Схема базы:

```bash
docker compose -f docker-compose.prod.yml run --rm --no-deps api python -m app.cli migrate
```

Ожидаемый конец вывода: `Миграции применены`.

3. Первый администратор (создаётся один раз на пустой базе):

```bash
docker compose -f docker-compose.prod.yml run --rm --no-deps \
  -e RS_BOOTSTRAP_ADMIN_LOGIN="$RS_BOOTSTRAP_ADMIN_LOGIN" \
  -e RS_BOOTSTRAP_ADMIN_PASSWORD="$RS_BOOTSTRAP_ADMIN_PASSWORD" \
  api python -m app.cli bootstrap
```

Ожидаемо: `Создан администратор: admin`.

4. Всё остальное:

```bash
docker compose -f docker-compose.prod.yml up -d
```

5. Проверка, что всё живо:

```bash
docker compose -f docker-compose.prod.yml ps
curl -k "https://$RS_PUBLIC_HOST/health"
```

В `ps` все четыре сервиса должны быть `running` (у `db` — ещё и `healthy`).
`curl` должен вернуть `{"status":"ok","db":"ok"}`.

---

## Шаг 11. Вход в панель

Откройте в браузере на своём компьютере:

```
https://reg.university.ru/login
```

(подставьте своё имя из `RS_PUBLIC_HOST`).

Первый раз браузер пожалуется на сертификат — это ожидаемо, пока вы не установили
корневой сертификат (шаг 12). Нажмите «Дополнительно» → «Перейти на сайт».

Войдите логином и паролем из шага 8 (`admin` и ваш пароль). Должна открыться панель
с разделом «Участники».

---

## Шаг 12. Сертификат, чтобы браузер не ругался

**Если на шаге 8 вы выбрали `acme` — этот шаг пропускается.** Сертификат настоящий,
браузеры и телефоны ему доверяют.

Для `acme` полезно один раз убедиться, что домен смотрит на сервер и порт 80 открыт
снаружи:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' "http://$RS_PUBLIC_HOST/health"
```

`301` или `200` — всё в порядке. `000` или таймаут — домен не резолвится или порт 80
закрыт, тогда Let's Encrypt не подтвердит домен и нужен `internal`.

Дальше — только для `RS_TLS_ISSUER=internal` (локальная сеть или IP).

На сервере:

```bash
cd /opt/regsys
docker compose -f docker-compose.prod.yml cp \
  edge:/data/caddy/pki/authorities/local/root.crt /tmp/regsys-root.crt
ls -lh /tmp/regsys-root.crt
```

В PowerShell на своём компьютере:

```powershell
scp root@10.10.0.15:/tmp/regsys-root.crt C:\Users\root\Downloads\
```

Установка на Windows: двойной клик по `regsys-root.crt` → «Установить сертификат» →
«Локальный компьютер» → «Далее» → «Поместить сертификат в следующее хранилище» →
«Обзор» → «Доверенные корневые центры сертификации» → «ОК» → «Далее» → «Готово».

После этого закройте и откройте браузер — предупреждение исчезнет.
То же самое нужно сделать на телефонах и на терминалах, иначе QR-профиль не откроется.

Если `RS_TLS_ISSUER=acme` — ничего делать не нужно, сертификат настоящий.

---

## Шаг 13. Проверка, что всё работает

1. `https://<имя>/health` — `{"status":"ok","db":"ok"}`.
2. Вход в панель работает.
3. «Импорт данных» — загрузите тестовый `.xlsx` (шаблон скачивается там же).
4. «Настройки → Терминалы и принтеры» — добавьте принтер и терминал.
5. Резервная копия:

```bash
docker compose -f docker-compose.prod.yml exec backup python -m scripts.backup list
docker compose -f docker-compose.prod.yml exec backup python -m scripts.backup verify
```

Должен быть список файлов и строка об успешной проверке.

Дальше — настройка терминалов, киосков и агента печати: см. `deploy/SERVER-INSTALL.md`,
разделы 9–11.

---

## Если что-то сломалось

Сначала — три команды, которые показывают причину:

```bash
cd /opt/regsys
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs --tail 50 api
docker compose -f docker-compose.prod.yml logs --tail 50 edge
```

| Что видите | Что это | Что делать |
|---|---|---|
| `api` перезапускается, в логах `RS_SECRET_KEY` | не заполнен ключ | вернуться к шагу 8 |
| `api` перезапускается, в логах `connection refused` к `db` | база не поднялась | `docker compose ... up -d db`, подождать минуту |
| В браузере `502 Bad Gateway` | `api` не работает | `docker compose ... ps`, смотреть логи `api` |
| Браузер: «Соединение не защищено» | не установлен сертификат | шаг 12 |
| `docker: command not found` | Docker не установлен | шаг 4 |
| `port is already allocated` для 80/443 | порты заняты другим веб-сервером | `systemctl stop apache2 nginx` (или удалить их) |
| `caddy validate`/сборка падает с `No files matching` | повреждён образ edge | пересоберите: `./deploy/build-release.sh` |
| Сайт открывается, но панель пустая | нет активной конференции | панель → «Настройки → Конференции» → создать и активировать |

Если совсем непонятно — пришлите мне вывод этих трёх команд, разберу.

---

## Чего делать нельзя

- Удалять `/opt/regsys` — там база и фотографии.
- Выполнять `docker system prune -a --volumes` — это удалит тома с данными.
- Менять `POSTGRES_PASSWORD` в `.env.prod` после первого запуска «наугад» —
  база перестанет открываться (пароль уже записан внутри неё).
- Публиковать `.env.prod` и `dist/` куда-либо.
- Запускать `docker compose down -v` — флаг `-v` удаляет тома с данными.

---

## Полезные мелочи

Выйти с сервера:

```bash
exit
```

Скопировать файл с сервера на компьютер — в PowerShell:

```powershell
scp root@10.10.0.15:/tmp/regsys-root.crt C:\Users\root\Downloads\
```

Скопировать файл с компьютера на сервер:

```powershell
scp C:\Users\root\Downloads\file.txt root@10.10.0.15:/tmp/
```

Посмотреть, сколько места заняли данные:

```bash
docker system df
```

Перезагрузить сервер (контейнеры поднимутся сами, у них `restart: unless-stopped`):

```bash
reboot
```

---

## Если сервер без интернета

Сборка образов требует скачивания зависимостей. Тогда собираем на машине с Docker
и интернетом (ваш ноутбук или другая Linux-машина), а на сервер переносим **два файла**:

1. `regsys-<sha>.tar.gz` — исходники и конфиги;
2. `regsys-images-<sha>.tar.gz` — уже собранные образы.

На машине сборки:

```bash
set -a; . ./.env.prod; set +a
./deploy/build-release.sh --save
```

На сервере:

```bash
cd /opt/regsys
docker load -i /tmp/regsys-images-<sha>.tar.gz
```

Дальше — с шага 10. Сборку (`build-release.sh`) в этом случае не запускаем.

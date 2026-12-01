# Переход на миграции через GitHub Releases

Процедура для единственного перехода с ревизии `0001` на `0002`, в котором
требуется также пересоздать Docker-сеть `proxy_api`. Выполняется через SSH из
сети ТПУ в окно обслуживания. После перехода автообновлятор сможет принимать
подписанные миграции без подключения к ВМ.

## До окна обслуживания

1. Слейте PR и проверьте зелёный CI на `main`, включая проверку восстановления.
2. Создайте новый стабильный тег на проверенном коммите, запустите **Server
   release** из `main` с этим тегом. Для разового ручного перехода оставьте
   поля автоматической миграции пустыми.
3. Сверьте SHA-256 архива с журналом сборки, подпишите и добавьте подпись к
   релизу по [инструкции публикации](README.md#подпись-релиза-и-установка-сразу-после-обнаружения).
4. Подготовьте копию исходников этого тега. Понадобится доступ к
   `/etc/regsys/update.json` и к Docker на ВМ. Если настроена собственная
   подсеть прокси, заранее подберите в ней диапазон API вне адреса Caddy.

## Подготовка на ВМ

1. Запустите команды под администратором ВМ. Остановите таймер
   `systemctl stop regsys-update.timer`. Если `regsys-update.service` ещё
   активен, дождитесь завершения его текущего запуска.
2. Сохраните копию `/opt/regsys-updater`, настроек и файла
   `state.json` из каталога `state_dir` (если он есть). Если в нём указан
   `pending`, сначала завершите прерванное обновление.
3. Из каталога проверенных исходников установите новый код.

```sh
install -m 0600 deploy/autoupdate/release_bundle.py deploy/autoupdate/github_release.py \
  deploy/autoupdate/compose_update.py deploy/autoupdate/migration.py \
  deploy/autoupdate/update.py deploy/autoupdate/release_report.py \
  deploy/autoupdate/release_signature.py /opt/regsys-updater/
```

4. Задайте `TAG` равным подготовленному тегу. Загрузите подписанный пакет
   до остановки приложения. Команда выводит путь к проверенным файлам.

```sh
python3 -B /opt/regsys-updater/update.py --config /etc/regsys/update.json --stage-release "$TAG"
```

## Переключение

`old` и `new` ниже обозначают вызовы `docker compose` для текущего и нового
комплекта соответственно. Оба используют `--project-name regsys-prod`,
прежний абсолютный путь `--env-file` и прежний порядок overlay-файлов.
Текущий каталог берётся из поля `active_dir` в `state.json` или из
`initial_dir`, если состояния ещё нет. Новый каталог напечатала
`--stage-release`. Для каждого вызова передайте собственный
`--project-directory`, `-f docker-compose.prod.yml` с абсолютным путём и
файлы из `overlays`. Последним передайте `-f release-images.json`, если
файл присутствует в соответствующем каталоге.

Следующий блок определяет обе команды в текущей сессии Bash. Он читает
только пути и список overlay из настроек установленного автообновлятора.

```bash
mapfile -t plan < <(python3 - "$TAG" <<'PY'
import json
import sys
from pathlib import Path

settings = json.loads(Path("/etc/regsys/update.json").read_text())
root = Path(settings["state_dir"])
state_file = root / "state.json"
state = json.loads(state_file.read_text()) if state_file.exists() else {}
print(state.get("active_dir", settings["initial_dir"]))
print(root / sys.argv[1])
print(settings["env_file"])
for name in settings.get("overlays", []):
    print(name)
PY
)
test "${#plan[@]}" -ge 3 && test -f "${plan[1]}/release-images.json"
compose_release() {
  local dir=$1
  shift
  local file
  local -a options=(--project-name regsys-prod --project-directory "$dir"
    --env-file "${plan[2]}" -f "$dir/docker-compose.prod.yml")
  for file in "${plan[@]:3}"; do
    options+=(-f "$dir/$file")
  done
  if [[ -f "$dir/release-images.json" ]]; then
    options+=(-f "$dir/release-images.json")
  fi
  docker compose "${options[@]}" "$@"
}
old() { compose_release "${plan[0]}" "$@"; }
new() { compose_release "${plan[1]}" "$@"; }
```

1. Загрузите подготовленный архив командой
   `docker image load --input "${plan[1]}/images.tar"`.
   Убедитесь, что предыдущие образы и проверенная копия конфигурации доступны.
2. Выполните `old stop edge api backup`. Снимите резервную копию
   `old run -T --rm --no-deps --pull never backup python -m scripts.backup now`.
   Скопируйте имя нового дампа из вывода и проверьте именно его командой
   `old run -T --rm --no-deps --pull never backup python -m scripts.backup verify --file /home/app/backups/<дамп>`.
   Убедитесь, что ZIP с фотографиями читается и зеркало содержит оба файла.
3. Выполните `old down` с сохранением всех томов. Поднимите PostgreSQL
   командой `new up -d --no-build --pull never --wait db`. Для первого перехода важно, чтобы сеть
   `proxy_api` создалась заново с диапазоном из конфигурации нового релиза.
4. Выполните `new run -T --rm --no-deps --pull never api python -m app.cli migrate`.
   Убедитесь, что ревизия в таблице `alembic_version` стала `0002`. Запустите
   API командой `new up -d --no-build --pull never --wait api` и дождитесь состояния `healthy`.
   Перед открытием HTTPS выполните
   `new exec -T api python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=5).read().decode())"`.
   Ожидается `{"status":"ok","db":"ok"}`.
5. Откройте HTTPS командой `new up -d --no-build --pull never --wait edge backup`. Проверьте
   публичный `/health`, загрузку панели, вход и связь терминала.
6. Зарегистрируйте текущую поставку в автообновляторе. Он сверит подпись,
   фактические образы, ревизию и HTTPS.

```sh
python3 -B /opt/regsys-updater/update.py --config /etc/regsys/update.json --adopt-release "$TAG"
```

7. Укажите в `/etc/regsys/update.json` окно обслуживания с полями
   `timezone`, `start`, `end` или задайте `maintenance: {"mode":"immediate"}`
   для установки сразу после обнаружения. Сохраните настроенный открытый ключ и почту.
   Проверьте команду с `--check`, затем включите
   `systemctl enable --now regsys-update.timer`.

До открытия HTTPS при сбое используйте проверенный исходный дамп и прежний
комплект образов и Compose. После открытия HTTPS сначала выясните, успели ли
появиться новые регистрации. Восстановление старого дампа может их потерять.

## Следующие выпуски

Для релиза с миграцией задайте в **Server release** точную установленную
ревизию в `migration_from` и ревизию нового образа в `migration_to`. Подпишите
пакет. Автообновлятор проверит исходную схему, сделает резервную копию и
применит миграцию в окно обслуживания или сразу в режиме `immediate`. Изменения сети и томов по-прежнему
требуют доступа администратора ВМ.

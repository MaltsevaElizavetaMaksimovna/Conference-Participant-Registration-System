# Проверки перед выпуском

Для проверок интерфейса соберите и запустите клиент из каталога `client`:

```sh
npm ci
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

Из корня репозитория в отдельном Python-окружении:

```sh
python -m pip install playwright
python -m playwright install chromium
python deploy/tests/browser_regression.py
```

Если Edge уже установлен, вместо установки Chromium можно запустить `python deploy/tests/browser_regression.py --channel msedge`. Скрипт использует локальную сборку, подставляет ответы API и передаёт QR-код клавишами. Сценарии включают подтверждение, повторный и неизвестный код, сообщение об ошибке в данных, тайм-аут, сбой печати, потерю и восстановление связи, поиск и фильтрацию в панели, обновление согласия при онлайн-записи и выдачу QR без писем.

Проверки с реальной тестовой БД запускаются из `backend` после установки `.[dev]`:

```sh
python -m pytest -q tests/test_terminal_scan.py tests/test_registration.py tests/test_registration_concurrency.py tests/test_report_error.py
python -m pytest -q tests/test_import.py tests/test_import_reupload.py tests/test_participant_edit.py tests/test_desk.py
python -m pytest -q tests/test_signup.py tests/test_public_profile.py tests/test_render.py tests/test_print_queue.py
python -m pytest -q tests/test_backup.py
```

Для полного прогона используйте `python -m pytest -q`. Если задаёте `RS_DATABASE_URL`, укажите отдельный тестовый сервер PostgreSQL. Набор запускает миграции и создаёт временные базы. Используйте локаль с преобразованием регистра кириллицы, например `C.UTF-8` на Linux, как в Compose. Для копирования и восстановления нужны `pg_dump` и `pg_restore` в `PATH` либо в `RS_PG_BIN_DIR`.

Браузерные проверки с подменой API и серверные проверки на синтетических данных дополняют друг друга. Для приёмки на площадке отдельно проверьте реальные QR-приглашения, физическую печать, считывание камерой и USB-сканером, а также работу нескольких терминалов на общем стенде.

"""Тесты резервного копирования БД и фото (B1-14, NF-05)."""

import os
import subprocess
import time
import zipfile
from pathlib import Path
from typing import Any

import psycopg
import pytest
from PIL import Image
from sqlalchemy.engine import make_url

from app.cli import migrate
from app.core.config import Settings
from scripts.backup import (
    BackupError,
    DbTarget,
    main,
    make_backup,
    pg_tool,
    rotate,
    verify_backup,
)


def _admin_conninfo(sa_url: str) -> str:
    """Формирует строку подключения psycopg к БД postgres."""
    url = make_url(sa_url)
    return url.set(drivername="postgresql", database="postgres").render_as_string(
        hide_password=False
    )


def test_make_backup_success(database_url: str, tmp_path: Path) -> None:
    """make_backup создаёт непустые файлы .dump и -photos.zip; в zip есть фото."""
    photo_dir = tmp_path / "photos"
    sample_file = photo_dir / "3" / "17-abc.jpg"
    sample_file.parent.mkdir(parents=True, exist_ok=True)
    sample_file.write_bytes(b"test-photo-data")

    backup_dir = tmp_path / "b"
    settings = Settings(
        database_url=database_url,
        backup_dir=backup_dir,
        photo_dir=photo_dir,
        backup_keep=3,
    )
    files = make_backup(settings)

    assert files.dump.is_file()
    assert files.dump.stat().st_size > 0
    assert files.photos.is_file()
    assert files.photos.stat().st_size > 0
    assert files.size == files.dump.stat().st_size + files.photos.stat().st_size

    # Проверка отсутствия временных файлов
    tmp_files = list(backup_dir.glob("*.tmp"))
    assert tmp_files == []

    # В zip присутствует файл 3/17-abc.jpg
    with zipfile.ZipFile(files.photos) as zf:
        assert "3/17-abc.jpg" in zf.namelist()
        assert zf.read("3/17-abc.jpg") == b"test-photo-data"


def test_verify_backup(database_url: str, tmp_path: Path) -> None:
    """verify_backup возвращает словарь со всеми таблицами, временная БД удаляется."""
    settings = Settings(
        database_url=database_url,
        backup_dir=tmp_path / "b",
        photo_dir=tmp_path / "photos",
        backup_keep=3,
    )
    files = make_backup(settings)

    counts = verify_backup(settings, files.dump)
    expected_tables = {
        "conference",
        "participant",
        "staff_user",
        "change_log",
        "event_log",
        "import_batch",
        "alembic_version",
    }
    assert expected_tables.issubset(counts.keys())
    for tbl in expected_tables:
        assert counts[tbl] >= 0
    assert counts["alembic_version"] == 1

    # Проверка отсутствия временных БД regsys_verify_*
    with psycopg.connect(_admin_conninfo(database_url), autocommit=True) as conn:
        rows = conn.execute(
            "SELECT datname FROM pg_database WHERE datname LIKE 'regsys_verify_%'"
        ).fetchall()
        assert rows == []


def test_restore_preserves_attendance_and_linked_photo(
    temp_database_url: str, tmp_path: Path
) -> None:
    migrate(temp_database_url)
    settings = Settings(
        database_url=temp_database_url,
        backup_dir=tmp_path / "backup",
        photo_dir=tmp_path / "photos",
    )
    source = DbTarget.from_url(temp_database_url)
    photo_path = "qa/portrait.jpg"
    photo = settings.photo_dir / photo_path
    photo.parent.mkdir(parents=True)
    Image.new("RGB", (12, 12), "blue").save(photo, "JPEG")
    with psycopg.connect(source.conninfo(), password=source.password) as connection:
        conference = connection.execute(
            "INSERT INTO conference (title, date_from, date_to, badge_type) "
            "VALUES ('QA recovery', '2026-12-08', '2026-12-08', 'none') RETURNING id"
        ).fetchone()
        assert conference is not None
        connection.execute(
            "INSERT INTO participant (conference_id, external_id, last_name, first_name, "
            "search_norm, status, registered_at, reg_source, photo_path) VALUES "
            "(%s, 'QA-RESTORE', 'Иванова', 'Анна', 'иванова анна', 'registered_no_sticker', "
            "'2026-12-08T03:02:01Z', 'terminal', %s)",
            (conference[0], photo_path),
        )

    backup = make_backup(settings)
    restored_db = f"{source.database}_restored"
    with psycopg.connect(
        source.conninfo("postgres"), password=source.password, autocommit=True
    ) as db:
        db.execute(
            psycopg.sql.SQL("CREATE DATABASE {}").format(psycopg.sql.Identifier(restored_db))
        )
        try:
            subprocess.run(
                [
                    str(pg_tool("pg_restore", settings)),
                    "--no-owner",
                    "--no-privileges",
                    "--exit-on-error",
                    *source.args(),
                    "-d",
                    restored_db,
                    str(backup.dump),
                ],
                env=source.env(),
                check=True,
                timeout=60,
            )
            with psycopg.connect(
                source.conninfo(restored_db), password=source.password
            ) as restored:
                row = restored.execute(
                    "SELECT c.title, p.last_name, p.first_name, p.status, "
                    "p.registered_at = '2026-12-08T03:02:01Z', p.reg_source, p.photo_path "
                    "FROM participant p JOIN conference c ON c.id = p.conference_id "
                    "WHERE p.external_id = 'QA-RESTORE'"
                ).fetchone()
            assert row == (
                "QA recovery",
                "Иванова",
                "Анна",
                "registered_no_sticker",
                True,
                "terminal",
                photo_path,
            )
            with zipfile.ZipFile(backup.photos) as archive:
                assert archive.read(row[-1]) == photo.read_bytes()
        finally:
            db.execute(
                psycopg.sql.SQL("DROP DATABASE {} WITH (FORCE)").format(
                    psycopg.sql.Identifier(restored_db)
                )
            )


def test_make_backup_nonexistent_db(database_url: str, tmp_path: Path) -> None:
    """DbTarget на несуществующую БД вызывает BackupError, мусор не остаётся."""
    bad_url = (
        make_url(database_url).set(database="no_such_db").render_as_string(hide_password=False)
    )
    backup_dir = tmp_path / "b"
    settings = Settings(
        database_url=bad_url,
        backup_dir=backup_dir,
        photo_dir=tmp_path / "photos",
        backup_keep=3,
    )

    with pytest.raises(BackupError):
        make_backup(settings)

    if backup_dir.is_dir():
        dumps = list(backup_dir.glob("*.dump"))
        tmps = list(backup_dir.glob("*.tmp"))
        assert dumps == []
        assert tmps == []


def test_password_only_in_child_environment_and_masked_in_error(
    database_url: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Пароль передаётся только через PGPASSWORD и отсутствует в args и текстах ошибок."""
    url = make_url(database_url)
    # У локального pgserver может быть trust, а в CI пароль должен совпадать с паролем сервиса.
    secret = url.password or "regsys-synthetic-backup-test"
    auth_url = url.set(password=secret).render_as_string(hide_password=False)
    settings = Settings(
        database_url=auth_url,
        backup_dir=tmp_path / "b",
        photo_dir=tmp_path / "photos",
        backup_keep=3,
    )

    recorded_calls: list[tuple[list[str], str | None]] = []
    real_run = subprocess.run

    def wrapped_run(cmd: Any, *args: Any, **kwargs: Any) -> Any:
        env = kwargs.get("env") or {}
        recorded_calls.append((list(cmd), env.get("PGPASSWORD")))
        return real_run(cmd, *args, **kwargs)

    monkeypatch.setattr(subprocess, "run", wrapped_run)

    files = make_backup(settings)
    assert files.dump.is_file()
    assert len(recorded_calls) >= 1

    for cmd, pgpassword in recorded_calls:
        for arg in cmd:
            assert secret not in arg
        assert pgpassword == secret

    # Даже если утилита вернула пароль в stderr, сообщение приложения его скрывает.
    def failed_run(cmd: list[str], **_kwargs: Any) -> subprocess.CompletedProcess[str]:
        return subprocess.CompletedProcess(cmd, 1, stderr=f"pg_dump failed: {secret}")

    monkeypatch.setattr(subprocess, "run", failed_run)
    with pytest.raises(BackupError) as exc_info:
        make_backup(settings)
    assert secret not in str(exc_info.value)
    assert "pg_dump failed: ******" in str(exc_info.value)


def test_rotate(tmp_path: Path) -> None:
    """Ротация удаляет старые наборы и сохраняет чужие файлы."""
    bdir = tmp_path / "backups"
    bdir.mkdir(parents=True, exist_ok=True)

    # 5 наборов-пустышек regsys-2026110{1..5}-120000.dump + -photos.zip
    for day in range(1, 6):
        (bdir / f"regsys-2026110{day}-120000.dump").write_bytes(b"dump")
        (bdir / f"regsys-2026110{day}-120000-photos.zip").write_bytes(b"photos")

    # Чужой файл
    notes = bdir / "notes.txt"
    notes.write_text("заметки", encoding="utf-8")

    deleted = rotate(bdir, 3)

    # Удалены два самых старых набора (дни 01 и 02)
    assert len(deleted) == 4
    deleted_names = {p.name for p in deleted}
    assert deleted_names == {
        "regsys-20261101-120000.dump",
        "regsys-20261101-120000-photos.zip",
        "regsys-20261102-120000.dump",
        "regsys-20261102-120000-photos.zip",
    }

    # notes.txt на месте
    assert notes.is_file()

    # Оставшиеся наборы на месте
    for day in (3, 4, 5):
        assert (bdir / f"regsys-2026110{day}-120000.dump").is_file()
        assert (bdir / f"regsys-2026110{day}-120000-photos.zip").is_file()

    # Висящий .tmp старше 1 часа удаляется, свежий остаётся
    old_tmp = bdir / "regsys-old.dump.tmp"
    old_tmp.write_bytes(b"old")
    past_time = time.time() - 7200
    os.utime(old_tmp, (past_time, past_time))

    fresh_tmp = bdir / "regsys-fresh.dump.tmp"
    fresh_tmp.write_bytes(b"fresh")

    deleted_extra = rotate(bdir, 3)
    assert old_tmp in deleted_extra
    assert not old_tmp.exists()
    assert fresh_tmp.is_file()


def test_backup_mirror(database_url: str, tmp_path: Path) -> None:
    """Копирование на второй носитель дублирует файлы дампа и фото."""
    mirror_dir = tmp_path / "m"
    settings = Settings(
        database_url=database_url,
        backup_dir=tmp_path / "b",
        backup_mirror_dir=mirror_dir,
        photo_dir=tmp_path / "photos",
        backup_keep=3,
    )

    files = make_backup(settings)

    assert (mirror_dir / files.dump.name).is_file()
    assert (mirror_dir / files.photos.name).is_file()
    assert (mirror_dir / files.dump.name).stat().st_size == files.dump.stat().st_size
    assert (mirror_dir / files.photos.name).stat().st_size == files.photos.stat().st_size
    assert list(mirror_dir.glob("*.tmp")) == []


def test_main_cli(database_url: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Команды CLI now, list, verify завершаются с ожидаемым кодом возврата."""
    settings = Settings(
        database_url=database_url,
        backup_dir=tmp_path / "b",
        photo_dir=tmp_path / "photos",
        backup_keep=3,
    )
    monkeypatch.setattr("scripts.backup.get_settings", lambda: settings)

    assert main(["now"]) == 0
    assert main(["list"]) == 0
    assert main(["verify"]) == 0
    assert main(["verify", "--file", str(tmp_path / "nope.dump")]) == 1


def test_pg_tool(database_url: str, tmp_path: Path) -> None:
    """pg_tool находит исполняемые файлы pg_dump и pg_restore."""
    settings = Settings(
        database_url=database_url,
        backup_dir=tmp_path / "b",
        photo_dir=tmp_path / "photos",
        backup_keep=3,
    )
    assert pg_tool("pg_dump", settings).is_file()
    assert pg_tool("pg_restore", settings).is_file()

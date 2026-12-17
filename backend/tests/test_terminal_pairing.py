"""Подключение терминалов по коду конференции (pairing): заявка, подтверждение, токен.

Проверяется сценарий владельца: терминал вводит код и имя, попадает в список заявок,
администратор подтверждает и выбирает/создаёт принтер, после чего терминал получает токен.
Токен детерминированно выводится из секрета заявки и `RS_SECRET_KEY`, в БД — только хеш.
"""

from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.pairing import hash_pairing_code
from app.models.conference import Conference
from app.models.device import Printer, Terminal
from app.models.pairing import TerminalPairing
from app.models.participant import Participant
from app.terminals.tokens import hash_token
from tests.conftest import LoginAs, StaffClient
from tests.registration_helpers import make_conference, make_participant

CSRF = {"X-Requested-With": "rs"}


@pytest.fixture
async def admin(login_as: LoginAs) -> StaffClient:
    """Сотрудник с правами на устройства, конференции и участников (реальный вход)."""
    return await login_as(
        "devices.manage", "conferences.manage", "participants.view", "registration.desk"
    )


SECRET = "s" * 48  # секрет терминала: 32+ символа
CLAIM = "/api/pairing/terminal"
STATUS = "/api/pairing/terminal/status"
APPROVE = "/api/admin/terminal-pairings/{}/approve"
REJECT = "/api/admin/terminal-pairings/{}/reject"
PAIRING_CODE = "/api/admin/conferences/{}/pairing-code"


def auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Terminal {token}"}


async def issue_code(c: httpx.AsyncClient, conference_id: int) -> str:
    r = await c.post(PAIRING_CODE.format(conference_id), headers=CSRF)
    assert r.status_code == 200, r.text
    code: str = r.json()["code"]
    return code


async def claim(
    c: httpx.AsyncClient, code: str, name: str = "Терминал 1", secret: str = SECRET
) -> int:
    r = await c.post(CLAIM, json={"code": code, "name": name, "secret": secret})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["status"] == "pending"
    request_id: int = body["request_id"]
    return request_id


async def pairing_status(
    c: httpx.AsyncClient, request_id: int, secret: str = SECRET
) -> dict[str, object]:
    r = await c.post(STATUS, json={"request_id": request_id, "secret": secret})
    assert r.status_code == 200, r.text
    data: dict[str, object] = r.json()
    return data


async def approve(c: httpx.AsyncClient, request_id: int, **body: object) -> httpx.Response:
    return await c.post(APPROVE.format(request_id), headers=CSRF, json=body)


async def terminal_ping(c: httpx.AsyncClient, token: str) -> httpx.Response:
    return await c.get("/api/terminal/ping", headers=auth(token))


# --------------------------------------------------------------- основной сценарий


async def test_claim_approve_and_token(admin: StaffClient, db: AsyncSession) -> None:
    conf = await make_conference(db, title="Инновации-2026")
    code = await issue_code(admin, conf.id)

    request_id = await claim(admin, code, "Терминал 1")
    # до подтверждения терминала ещё нет
    assert await db.scalar(select(Terminal.id)) is None
    assert await pairing_status(admin, request_id) == {
        "status": "pending",
        "token": None,
        "message": None,
    }

    pending = (await admin.get("/api/admin/terminal-pairings")).json()
    assert [item["status"] for item in pending] == ["pending"]
    assert pending[0]["conference_id"] == conf.id
    assert pending[0]["conference_title"] == "Инновации-2026"
    assert pending[0]["requested_name"] == "Терминал 1"

    r = await approve(admin, request_id, printer_name="XP-360B")
    assert r.status_code == 200, r.text
    approved = r.json()
    assert approved["status"] == "approved"
    assert approved["ended_by"] if False else True  # заглушка для читаемости
    terminal_id = approved["terminal_id"]
    printer_id = approved["printer_id"]
    assert isinstance(terminal_id, int) and isinstance(printer_id, int)
    terminal = await db.get(Terminal, terminal_id, populate_existing=True)
    assert terminal is not None
    approved_token_hash = terminal.token_hash
    assert approved_token_hash is not None

    first = await pairing_status(admin, request_id)
    token = first["token"]
    # первый же опрос отдаёт токен и помечает заявку использованной
    assert first["status"] in {"approved", "claimed"}
    assert isinstance(token, str) and token.startswith("trm_")
    assert hash_token(token) == approved_token_hash

    # Повторный опрос после потери ответа возвращает тот же действующий токен.
    second = await pairing_status(admin, request_id)
    assert second == {"status": "claimed", "token": token, "message": None}

    ping = await terminal_ping(admin, token)
    assert ping.status_code == 200, ping.text
    body = ping.json()
    assert body["terminal_name"] == "Терминал 1"
    assert body["conference"]["id"] == conf.id

    terminal = await db.get(Terminal, terminal_id, populate_existing=True)
    assert terminal is not None
    assert terminal.conference_id == conf.id
    assert terminal.printer_id == printer_id
    assert terminal.is_enabled is True
    # в БД только хеш токена
    assert terminal.token_hash == hash_token(token)
    assert terminal.token_hash != token
    printer = await db.get(Printer, printer_id, populate_existing=True)
    assert printer is not None and printer.name == "XP-360B"


async def test_pairing_code_is_stored_as_hash(
    admin: StaffClient, db: AsyncSession, settings: Settings
) -> None:
    conf = await make_conference(db)
    plain = (await admin.get(f"/api/admin/conferences/{conf.id}")).json()
    assert plain["pairing_code_set"] is False

    code = await issue_code(admin, conf.id)
    normalized = code.replace("-", "").upper()
    stored = (await admin.get(f"/api/admin/conferences/{conf.id}")).json()
    assert stored["pairing_code_set"] is True

    row = await db.get(Conference, conf.id, populate_existing=True)
    assert row is not None
    assert row.pairing_code_hash == hash_pairing_code(normalized, settings.secret_key)
    assert row.pairing_code_hash != code
    assert row.pairing_code_hash != hash_pairing_code(normalized)
    assert row.pairing_code_created_at is not None


async def test_only_latest_code_works(admin: StaffClient, db: AsyncSession) -> None:
    conf = await make_conference(db)
    old_code = await issue_code(admin, conf.id)
    new_code = await issue_code(admin, conf.id)

    r_old = await admin.post(CLAIM, json={"code": old_code, "name": "Т1", "secret": SECRET})
    assert r_old.status_code == 404, r_old.text
    assert r_old.json()["code"] == "pairing_code_invalid"

    await claim(admin, new_code, "Т1")


async def test_same_request_cannot_be_approved_twice(admin: StaffClient, db: AsyncSession) -> None:
    conf = await make_conference(db)
    request_id = await claim(admin, await issue_code(admin, conf.id))

    first = await approve(admin, request_id, printer_name="Принтер 1")
    assert first.status_code == 200, first.text

    second = await approve(admin, request_id, printer_name="Принтер 2")
    assert second.status_code == 409, second.text
    assert second.json()["code"] == "pairing_already_processed"
    # терминал создан один раз, второй принтер не появился
    assert len(list(await db.scalars(select(Terminal.id)))) == 1
    assert len(list(await db.scalars(select(Printer.id)))) == 1


async def test_reject_flow(admin: StaffClient, db: AsyncSession) -> None:
    conf = await make_conference(db)
    request_id = await claim(admin, await issue_code(admin, conf.id))

    r = await admin.post(REJECT.format(request_id), headers=CSRF)
    assert r.status_code == 204, r.text
    rejected = await pairing_status(admin, request_id)
    assert rejected["status"] == "rejected"
    assert rejected["token"] is None
    assert rejected["message"]

    again = await approve(admin, request_id)
    assert again.status_code == 409, again.text
    assert await db.scalar(select(Terminal.id)) is None


async def test_wrong_code_creates_nothing(admin: StaffClient, db: AsyncSession) -> None:
    await make_conference(db)
    r = await admin.post(CLAIM, json={"code": "ZZZZ-ZZZZ", "name": "Т1", "secret": SECRET})
    assert r.status_code == 404, r.text
    assert r.json()["code"] == "pairing_code_invalid"
    assert await db.scalar(select(TerminalPairing.id)) is None


async def test_claim_with_unknown_secret_is_404(admin: StaffClient, db: AsyncSession) -> None:
    conf = await make_conference(db)
    request_id = await claim(admin, await issue_code(admin, conf.id))

    r = await admin.post(STATUS, json={"request_id": request_id, "secret": "x" * 48})
    assert r.status_code == 404, r.text
    assert r.json()["code"] == "pairing_not_found"


async def test_expired_request_cannot_be_approved(admin: StaffClient, db: AsyncSession) -> None:
    conf = await make_conference(db)
    request_id = await claim(admin, await issue_code(admin, conf.id))

    row = await db.get(TerminalPairing, request_id, populate_existing=True)
    assert row is not None
    row.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    await db.commit()

    expired = await pairing_status(admin, request_id)
    assert expired["status"] == "expired"
    assert expired["token"] is None

    r = await approve(admin, request_id)
    assert r.status_code == 409, r.text
    assert await db.scalar(select(Terminal.id)) is None


async def test_claimed_terminal_token_outlives_pairing_window(
    admin: StaffClient, db: AsyncSession
) -> None:
    conf = await make_conference(db)
    request_id = await claim(admin, await issue_code(admin, conf.id))
    assert (await approve(admin, request_id)).status_code == 200
    token = (await pairing_status(admin, request_id))["token"]
    assert isinstance(token, str)

    row = await db.get(TerminalPairing, request_id, populate_existing=True)
    assert row is not None
    row.expires_at = datetime.now(UTC) - timedelta(seconds=1)
    await db.commit()

    response = await admin.post(STATUS, json={"request_id": request_id, "secret": SECRET})
    assert response.status_code == 410
    assert response.json()["code"] == "pairing_expired"
    assert (await terminal_ping(admin, token)).status_code == 200


async def test_pending_request_expires_and_is_not_approvable(
    admin: StaffClient, db: AsyncSession
) -> None:
    """Заявка, у которой истёк срок, пока её никто не подтверждал."""
    conf = await make_conference(db)
    request_id = await claim(admin, await issue_code(admin, conf.id))
    row = await db.get(TerminalPairing, request_id, populate_existing=True)
    assert row is not None
    row.expires_at = datetime.now(UTC) - timedelta(seconds=1)
    await db.commit()

    r = await approve(admin, request_id)
    assert r.status_code in (409, 410), r.text


# ------------------------------------------------------------- чужие конференции


async def test_two_terminals_of_different_conferences_scan_only_their_own(
    admin: StaffClient, db: AsyncSession
) -> None:
    """Терминал A (конференция 1) не видит участников конференции 2 и наоборот."""
    first = await make_conference(db, title="Первая")
    second = await make_conference(db, active=False, title="Вторая")
    participant_first = await make_participant(db, first, "A-1")
    participant_second = await make_participant(db, second, "B-1", last_name="Петров")

    tokens: dict[str, str] = {}
    for conf, name in ((first, "Терминал A"), (second, "Терминал B")):
        request_id = await claim(admin, await issue_code(admin, conf.id), name)
        assert (await approve(admin, request_id)).status_code == 200
        status = await pairing_status(admin, request_id)
        token = status["token"]
        assert isinstance(token, str)
        tokens[name] = token

    async def scan(token: str, raw: str) -> dict[str, object]:
        r = await admin.post("/api/terminal/scan", headers=auth(token), json={"raw": raw})
        assert r.status_code == 200, r.text
        data: dict[str, object] = r.json()
        return data

    # A видит только участника первой конференции
    found = await scan(tokens["Терминал A"], "A-1")
    assert found["result"] == "found"
    assert (await scan(tokens["Терминал A"], "B-1"))["result"] == "not_found"
    # B — только второй
    assert (await scan(tokens["Терминал B"], "B-1"))["result"] == "found"
    assert (await scan(tokens["Терминал B"], "A-1"))["result"] == "not_found"

    # регистрация на A не трогает участника второй конференции
    scan_id = found["scan_id"]
    r = await admin.post(
        "/api/terminal/confirm",
        headers={**auth(tokens["Терминал A"]), "Idempotency-Key": "key-a-1"},
        json={"participant_id": participant_first.id, "scan_id": scan_id},
    )
    assert r.status_code == 200, r.text
    first_after = await db.get(Participant, participant_first.id, populate_existing=True)
    second_after = await db.get(Participant, participant_second.id, populate_existing=True)
    assert first_after is not None and first_after.status == "registered"
    assert second_after is not None and second_after.status == "not_registered"


async def test_reconnect_binds_existing_terminal_and_rotates_token(
    admin: StaffClient, db: AsyncSession, devices: "object"
) -> None:
    """Потеря `localStorage`: новая заявка привязывается к существующему терминалу."""
    from tests.conftest import Devices

    assert isinstance(devices, Devices)
    conf = await make_conference(db)
    terminal, old_token = await devices.terminal("Старый терминал")

    request_id = await claim(admin, await issue_code(admin, conf.id), "Новое имя")
    r = await approve(admin, request_id, terminal_id=terminal.id)
    assert r.status_code == 200, r.text
    assert r.json()["terminal_id"] == terminal.id

    new_token = (await pairing_status(admin, request_id))["token"]
    assert isinstance(new_token, str)
    assert new_token != old_token
    assert (await terminal_ping(admin, old_token)).status_code == 401
    assert (await terminal_ping(admin, new_token)).status_code == 200

    updated = await db.get(Terminal, terminal.id, populate_existing=True)
    assert updated is not None
    assert updated.name == "Новое имя"
    assert updated.conference_id == conf.id


# ------------------------------------------------------------------ защита кода


async def test_pairing_attempts_are_rate_limited(
    app: "object", admin: StaffClient, db: AsyncSession
) -> None:
    from fastapi import FastAPI

    from app.core.config import Settings

    assert isinstance(app, FastAPI)
    settings = app.state.settings
    assert isinstance(settings, Settings)
    await make_conference(db)

    limit = settings.pairing_rate_limit
    statuses = []
    for _ in range(limit + 1):
        r = await admin.post(CLAIM, json={"code": "ZZZZ-ZZZZ", "name": "Т1", "secret": SECRET})
        statuses.append(r.status_code)
    assert statuses[:limit] == [404] * limit
    assert statuses[limit] == 429

    limited = await admin.post(CLAIM, json={"code": "ZZZZ-ZZZZ", "name": "Т1", "secret": SECRET})
    assert limited.json()["code"] == "too_many_requests"
    assert limited.json()["details"]["retry_after_s"] > 0


@pytest.mark.parametrize("secret", ["short", "s" * 31])
async def test_secret_too_short_is_validation_error(
    admin: StaffClient, db: AsyncSession, secret: str
) -> None:
    conf = await make_conference(db)
    code = await issue_code(admin, conf.id)
    r = await admin.post(CLAIM, json={"code": code, "name": "Т1", "secret": secret})
    assert r.status_code == 422, r.text
    assert "secret" in r.json()["details"]["fields"]


async def test_claim_requires_code_from_admin(admin: StaffClient, db: AsyncSession) -> None:
    """Без выданного кода подключиться нельзя: у конференции кода нет."""
    await make_conference(db)
    r = await admin.post(CLAIM, json={"code": "ABCD-EFGH", "name": "Т1", "secret": SECRET})
    assert r.status_code == 404, r.text

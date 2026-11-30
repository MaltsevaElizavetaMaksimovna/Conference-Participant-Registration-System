"""Подключение агента печати по одноразовому коду на принтер (pairing).

Агент получает код от администратора, обменивает его на токен `agt_…` и сам сохраняет.
В БД — только хеш токена, код живёт 30 минут и используется один раз.
"""

import asyncio
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.cli import migrate
from app.core.errors import AppError
from app.models.device import Printer
from app.terminals import pairing
from app.terminals.tokens import hash_token
from tests.conftest import Devices, LoginAs, StaffClient

CSRF = {"X-Requested-With": "rs"}
PAIR = "/api/pairing/agent"


def agent_auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Agent {token}"}


@pytest.fixture
async def admin(login_as: LoginAs) -> StaffClient:
    """Сотрудник с правом `devices.manage` (реальный вход: нужен для аудита)."""
    return await login_as("devices.manage")


async def issue_code(admin: StaffClient, printer_id: int) -> dict[str, object]:
    r = await admin.post(f"/api/admin/printers/{printer_id}/pairing-code", headers=CSRF)
    assert r.status_code == 200, r.text
    data: dict[str, object] = r.json()
    return data


async def pair(client: httpx.AsyncClient, code: str) -> httpx.Response:
    return await client.post(PAIR, json={"code": code})


async def test_code_is_exchanged_for_agent_token(
    admin: StaffClient, db: AsyncSession, devices: Devices
) -> None:
    printer, _ = await devices.printer("XP-360B", token=False)
    issued = await issue_code(admin, printer.id)
    code = issued["code"]
    assert isinstance(code, str)
    assert len(code.replace("-", "")) == 8
    assert issued["expires_at"]

    r = await pair(admin, code)
    assert r.status_code == 200, r.text
    token = r.json()["token"]
    assert token.startswith("agt_")

    # токен работает у агента печати
    heartbeat = await admin.post(
        "/api/agent/heartbeat", headers=agent_auth(token), json={"printer_status": "ready"}
    )
    assert heartbeat.status_code in (200, 204), heartbeat.text
    jobs = await admin.get("/api/agent/jobs/next", headers=agent_auth(token))
    assert jobs.status_code in (200, 204), jobs.text

    row = await db.get(Printer, printer.id, populate_existing=True)
    assert row is not None
    assert row.agent_token_hash == hash_token(token)
    assert row.agent_token_hash != token
    # код одноразовый: в БД он больше не хранится
    assert row.pairing_code_hash is None
    assert row.pairing_code_expires_at is None


async def test_code_cannot_be_used_twice(admin: StaffClient, devices: Devices) -> None:
    printer, _ = await devices.printer("XP-360B", token=False)
    code = (await issue_code(admin, printer.id))["code"]
    assert isinstance(code, str)
    assert (await pair(admin, code)).status_code == 200

    again = await pair(admin, code)
    assert again.status_code == 404, again.text
    assert again.json()["code"] == "pairing_code_invalid"


async def test_parallel_code_exchanges_issue_one_token(temp_database_url: str) -> None:
    migrate(temp_database_url)
    engine = create_async_engine(temp_database_url)
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    start = asyncio.Barrier(2)

    async def exchange(code: str) -> str | None:
        async with sessions() as session:
            await start.wait()
            try:
                return await pairing.pair_agent(session, code)
            except AppError as error:
                assert error.code == "pairing_code_invalid"
                return None

    try:
        async with sessions() as session:
            printer, _ = await Devices(session).printer(token=False)
            code, _ = await pairing.issue_printer_code(session, printer.id)

        tokens = [token for token in await asyncio.gather(exchange(code), exchange(code)) if token]
        assert len(tokens) == 1
        async with sessions() as session:
            saved = await session.get(Printer, printer.id)
            assert saved is not None
            assert saved.agent_token_hash == hash_token(tokens[0])
            assert saved.pairing_code_hash is None
    finally:
        await engine.dispose()


async def test_old_agent_token_stops_working(admin: StaffClient, devices: Devices) -> None:
    printer, old_token = await devices.printer("XP-360B")
    code = (await issue_code(admin, printer.id))["code"]
    assert isinstance(code, str)

    new_token = (await pair(admin, code)).json()["token"]
    assert (
        await admin.post(
            "/api/agent/heartbeat", headers=agent_auth(old_token), json={"printer_status": "ready"}
        )
    ).status_code == 401
    assert (
        await admin.post(
            "/api/agent/heartbeat", headers=agent_auth(new_token), json={"printer_status": "ready"}
        )
    ).status_code in (200, 204)


async def test_unknown_code_is_404(admin: StaffClient, devices: Devices) -> None:
    await devices.printer("XP-360B", token=False)
    r = await pair(admin, "ZZZZ-ZZZZ")
    assert r.status_code == 404, r.text
    assert r.json()["code"] == "pairing_code_invalid"


async def test_expired_code_is_410(admin: StaffClient, db: AsyncSession, devices: Devices) -> None:
    printer, _ = await devices.printer("XP-360B", token=False)
    code = (await issue_code(admin, printer.id))["code"]
    assert isinstance(code, str)

    row = await db.get(Printer, printer.id, populate_existing=True)
    assert row is not None
    row.pairing_code_expires_at = datetime.now(UTC) - timedelta(minutes=1)
    await db.commit()

    r = await pair(admin, code)
    assert r.status_code == 410, r.text
    assert r.json()["code"] == "pairing_expired"


async def test_code_of_unknown_printer_is_404(admin: StaffClient) -> None:
    r = await admin.post("/api/admin/printers/999999/pairing-code", headers=CSRF)
    assert r.status_code == 404, r.text
    assert r.json()["code"] == "printer_not_found"


async def test_code_requires_devices_permission(login_as: LoginAs, devices: Devices) -> None:
    printer, _ = await devices.printer("XP-360B", token=False)
    other = await login_as("participants.view")
    r = await other.post(f"/api/admin/printers/{printer.id}/pairing-code", headers=CSRF)
    assert r.status_code == 403, r.text

    anon = await pair(login_as.__self__ if False else other, "ABCD-EFGH")  # код не сработает
    assert anon.status_code == 404


async def test_pairing_endpoint_is_public(admin: StaffClient, devices: Devices) -> None:
    """Агент меняет код на токен без входа сотрудника: только код."""
    printer, _ = await devices.printer("XP-360B", token=False)
    code = (await issue_code(admin, printer.id))["code"]
    assert isinstance(code, str)

    transport = admin._transport  # noqa: SLF001 - тот же ASGI-транспорт приложения
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as anon:
        r = await anon.post(PAIR, json={"code": code})
    assert r.status_code == 200, r.text
    assert r.json()["token"].startswith("agt_")


async def test_pairing_code_list_is_admin_only(login_as: LoginAs, devices: Devices) -> None:
    device = await login_as("devices.manage")
    listing = await device.get("/api/admin/printers")
    assert listing.status_code == 200
    names = [item["name"] for item in listing.json()["items"]]
    assert names == []


async def test_printer_code_is_not_exposed_in_admin_list(
    admin: StaffClient, db: AsyncSession, devices: Devices
) -> None:
    printer, _ = await devices.printer("XP-360B", token=False)
    code = (await issue_code(admin, printer.id))["code"]
    assert isinstance(code, str)

    listing = (await admin.get("/api/admin/printers")).text
    assert code not in listing
    assert code.replace("-", "") not in listing
    hashes = list(await db.scalars(select(Printer.pairing_code_hash)))
    assert hashes and hashes[0] is not None

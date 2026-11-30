"""Счётчик участников: `GET /api/participants/stats` (B1-10, RG-04, контекст конференции)."""

import httpx
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.conference import Conference
from app.models.participant import Participant
from tests.conftest import LoginAs
from tests.registration_helpers import make_conference, make_participant, utc

URL = "/api/participants/stats"
PARTICIPANTS_URL = "/api/participants"


async def _seed_stats_dataset(db: AsyncSession) -> tuple[Conference, Conference]:
    """(выбранная конференция, вторая параллельная); у каждой свои участники."""
    conf = await make_conference(db)
    other = await make_conference(db, active=False, title="Вторая")

    # Выбранная конференция: 2 registered, 1 registered_no_sticker, 2 not_registered
    await make_participant(db, conf, "ACT-1", registered_at=utc(2026, 11, 20, 9, 0))
    await make_participant(db, conf, "ACT-2", registered_at=utc(2026, 11, 20, 9, 1))
    await make_participant(
        db,
        conf,
        "ACT-3",
        registered_at=utc(2026, 11, 20, 9, 2),
        status="registered_no_sticker",
    )
    await make_participant(db, conf, "ACT-4")
    await make_participant(db, conf, "ACT-5")

    # Вторая конференция: 3 registered
    await make_participant(db, other, "OLD-1", registered_at=utc(2026, 11, 20, 8, 0))
    await make_participant(db, other, "OLD-2", registered_at=utc(2026, 11, 20, 8, 1))
    await make_participant(db, other, "OLD-3", registered_at=utc(2026, 11, 20, 8, 2))
    return conf, other


async def _stats(c: httpx.AsyncClient, conf: Conference) -> dict[str, int]:
    r: httpx.Response = await c.get(URL, params={"conference_id": conf.id})
    assert r.status_code == 200, r.text
    data: dict[str, int] = r.json()
    return data


async def test_stats_without_participants(login_as: LoginAs, db: AsyncSession) -> None:
    c = await login_as("participants.view")
    conf = await make_conference(db)
    assert await _stats(c, conf) == {"registered": 0, "total": 0}


async def test_stats_of_selected_inactive_conference(login_as: LoginAs, db: AsyncSession) -> None:
    """Конференция не активна, но выбрана в панели — счётчик считает её участников."""
    c = await login_as("participants.view")
    inactive = await make_conference(db, active=False)
    await make_participant(db, inactive, "OLD-1", registered_at=utc(2026, 11, 20, 9, 0))
    assert await _stats(c, inactive) == {"registered": 1, "total": 1}


async def test_counts_are_per_conference(login_as: LoginAs, db: AsyncSession) -> None:
    c = await login_as("participants.view")
    conf, other = await _seed_stats_dataset(db)
    assert await _stats(c, conf) == {"registered": 3, "total": 5}
    assert await _stats(c, other) == {"registered": 3, "total": 3}


async def test_filter_registered_matches_stats_counter(login_as: LoginAs, db: AsyncSession) -> None:
    c = await login_as("participants.view")
    conf, _ = await _seed_stats_dataset(db)
    stats = await _stats(c, conf)

    r_reg: httpx.Response = await c.get(
        PARTICIPANTS_URL,
        params={"conference_id": conf.id, "filter": "registered", "limit": 200},
    )
    assert r_reg.status_code == 200, r_reg.text
    reg_page = r_reg.json()

    assert reg_page["total"] == stats["registered"]
    assert len(reg_page["items"]) == stats["registered"]
    for item in reg_page["items"]:
        assert item["status"] != "not_registered"

    r_all: httpx.Response = await c.get(
        PARTICIPANTS_URL, params={"conference_id": conf.id, "filter": "all"}
    )
    assert r_all.status_code == 200, r_all.text
    all_page = r_all.json()
    assert all_page["total"] == stats["total"]


async def test_registration_increments_stats_counter(login_as: LoginAs, db: AsyncSession) -> None:
    c = await login_as("participants.view")
    conf = await make_conference(db)
    participant = await make_participant(db, conf, "P-1")

    stats_before = await _stats(c, conf)

    # объект отсоединён от сессии после запроса (см. app_db), поэтому UPDATE напрямую
    await db.execute(
        update(Participant)
        .where(Participant.id == participant.id)
        .values(status="registered", registered_at=utc(2026, 11, 20, 9, 0), reg_source="terminal")
    )
    await db.commit()

    stats_after = await _stats(c, conf)
    assert stats_after["registered"] == stats_before["registered"] + 1
    assert stats_after["total"] == stats_before["total"]


async def test_conference_id_is_required(login_as: LoginAs) -> None:
    c = await login_as("participants.view")
    r: httpx.Response = await c.get(URL)
    assert r.status_code == 422, r.text
    assert "conference_id" in r.json()["details"]["fields"]


async def test_stats_forbidden_without_participants_view(login_as: LoginAs) -> None:
    c = await login_as("users.manage")
    r: httpx.Response = await c.get(URL, params={"conference_id": 1})
    assert r.status_code == 403, r.text
    assert r.json()["code"] == "forbidden"

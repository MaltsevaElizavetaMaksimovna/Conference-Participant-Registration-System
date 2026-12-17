"""Необязательные поля участника (включая английское дублирование) сохраняются в БД."""

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.participant import Participant
from tests.conftest import LoginAs
from tests.registration_helpers import make_conference

CSRF = {"X-Requested-With": "rs"}
EN = {
    "last_name_en": "Kuznetsov",
    "first_name_en": "Alexey",
    "middle_name_en": "Ivanovich",
    "position_en": "Engineer",
    "organization_en": "TPU",
}


async def test_add_and_edit_anglicized_fields(login_as: LoginAs, db: AsyncSession) -> None:
    staff = await login_as("participants.view", "participants.add", "participants.edit")
    conference = await make_conference(db)
    await db.commit()
    r = await staff.post(
        "/api/participants",
        json={
            "conference_id": conference.id,
            "last_name": "Кузнецов",
            "first_name": "Алексей",
            **EN,
        },
        headers=CSRF,
    )
    assert r.status_code == 201, r.text
    created = r.json()["participant"]
    assert created["last_name"] == "Кузнецов"
    assert all(created[key] == value for key, value in EN.items())
    participant = await db.get(Participant, created["id"])
    assert participant is not None
    assert all(getattr(participant, key) == value for key, value in EN.items())

    changed = {**EN, "last_name_en": "Kuznetsov-Changed", "position_en": "Lead engineer"}
    r = await staff.patch(f"/api/participants/{participant.id}", json=changed, headers=CSRF)
    assert r.status_code == 200, r.text
    assert r.json()["last_name_en"] == "Kuznetsov-Changed"
    db.expire_all()
    participant = await db.get(Participant, created["id"])
    assert participant is not None
    assert participant.last_name_en == "Kuznetsov-Changed"
    assert participant.position_en == "Lead engineer"


async def test_add_participant_without_anglicized_fields(
    login_as: LoginAs, db: AsyncSession
) -> None:
    staff = await login_as("participants.view", "participants.add")
    conference = await make_conference(db)
    await db.commit()
    r = await staff.post(
        "/api/participants",
        json={
            "conference_id": conference.id,
            "last_name": "Иванов",
            "first_name": "Иван",
            "last_name_en": "   ",
        },
        headers=CSRF,
    )
    assert r.status_code == 201, r.text
    assert r.json()["participant"]["last_name_en"] is None

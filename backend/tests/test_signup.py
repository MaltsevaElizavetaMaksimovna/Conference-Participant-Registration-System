import asyncio
from base64 import b64decode
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from hashlib import sha256
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.badges.ratelimit import PublicRateLimiter
from app.cli import migrate
from app.core.config import Settings
from app.core.db import make_engine
from app.core.errors import AppError
from app.models.participant import Participant
from app.models.signup import ParticipantSignup
from app.signup import service, worker
from app.signup.invitation import PREFIX
from app.signup.schemas import SignupIn, SignupOut
from tests.conftest import Devices
from tests.registration_helpers import (
    confirm,
    events,
    make_conference,
    make_participant,
    print_jobs,
    scan,
)


@pytest.fixture
def signup_settings(settings: Settings) -> Settings:
    settings.signup_consent_text = "Согласие для тестовой конференции"
    settings.signup_smtp_host = "smtp.example.test"
    settings.signup_mail_from = "conference@example.test"
    return settings


def _form(revision: str = "0" * 64) -> dict[str, str | bool]:
    return {
        "request_id": str(uuid4()),
        "last_name": "Иванова",
        "first_name": "Анна",
        "last_name_en": "Ivanova",
        "first_name_en": "Anna",
        "middle_name_en": "Sergeevna",
        "position_en": "Engineer",
        "organization_en": "TPU",
        "email": "anna@example.test",
        "consent": True,
        "consent_revision": revision,
    }


async def test_signup_daily_limit_per_conference(
    admin_client: httpx.AsyncClient,
    db: AsyncSession,
    app: FastAPI,
    signup_settings: Settings,
) -> None:
    conference = await make_conference(db)
    await db.commit()
    url = f"/api/public/signup/{conference.id}"
    settings_url = f"/api/admin/conferences/{conference.id}/signup"
    consent = "Согласие для тестовой конференции"
    r = await admin_client.put(
        settings_url,
        json={"enabled": True, "consent_text": consent},
        headers={"X-Requested-With": "rs"},
    )
    assert r.status_code == 200, r.text
    info = await admin_client.get(url)
    form = _form(info.json()["consent_revision"])

    app.state.signup_daily_limiter = PublicRateLimiter(1, 24 * 60 * 60)
    assert (await admin_client.post(url, json=form)).status_code == 200

    second = _form(info.json()["consent_revision"])
    second["email"] = "other@example.test"
    r = await admin_client.post(url, json=second)
    assert r.status_code == 429
    assert r.json()["code"] == "signup_rate_limited"


async def test_signup_without_smtp(
    admin_client: httpx.AsyncClient, db: AsyncSession, settings: Settings
) -> None:
    conference = await make_conference(db)
    await db.commit()
    url = f"/api/public/signup/{conference.id}"
    settings_url = f"/api/admin/conferences/{conference.id}/signup"
    headers = {"X-Requested-With": "rs"}
    settings.signup_smtp_host = ""
    settings.signup_consent_text = ""
    update = await admin_client.put(settings_url, json={"enabled": True}, headers=headers)
    assert update.status_code == 409

    consent_text = "Согласие для тестовой конференции"
    update = await admin_client.put(
        settings_url, json={"enabled": True, "consent_text": consent_text}, headers=headers
    )
    assert update.status_code == 200
    assert (await admin_client.get(settings_url)).json() == {
        "enabled": True,
        "consent_text": consent_text,
    }
    info = await admin_client.get(url)
    assert info.status_code == 200
    assert info.json()["consent_text"] == consent_text
    form = _form(info.json()["consent_revision"])
    revised_text = f"{consent_text}\nНовая редакция."
    update = await admin_client.put(
        settings_url, json={"enabled": True, "consent_text": revised_text}, headers=headers
    )
    assert update.status_code == 200
    assert (await admin_client.post(url, json=form)).json()["code"] == "signup_consent_changed"
    info = await admin_client.get(url)
    form["consent_revision"] = info.json()["consent_revision"]
    response = await admin_client.post(url, json=form)
    assert response.status_code == 200
    assert b64decode(response.json()["qr_png_base64"]).startswith(b"\x89PNG")
    assert response.json()["mail_status"] == "skipped"
    signup = (await db.scalars(select(ParticipantSignup))).one()
    assert signup.mail_status == "skipped"
    assert signup.consent_text == revised_text
    assert (await admin_client.post(url, json=form)).json() == response.json()


async def test_signup_to_terminal_and_mail(
    admin_client: httpx.AsyncClient,
    db: AsyncSession,
    devices: Devices,
    signup_settings: Settings,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    conference = await make_conference(db)
    conference.invite_id_regex = r"id=(IMPORT-\d+)"
    await db.commit()
    cid = conference.id
    printer, _ = await devices.printer()
    _, terminal_token = await devices.terminal(conference=conference, printer=printer)
    other_conference = await make_conference(db, active=False)
    _, other_terminal_token = await devices.terminal(conference=other_conference)
    await make_participant(db, conference, "IMPORT-1")

    url = f"/api/public/signup/{cid}"
    form = _form()
    assert (await admin_client.post(url, json=form)).status_code == 404
    settings_url = f"/api/admin/conferences/{cid}/signup"
    update = await admin_client.put(
        settings_url, json={"enabled": True}, headers={"X-Requested-With": "rs"}
    )
    assert update.json() == {"enabled": True, "consent_text": signup_settings.signup_consent_text}
    info = await admin_client.get(url)
    assert info.json()["consent_text"] == signup_settings.signup_consent_text
    assert (await admin_client.post(url, json=form)).json()["code"] == "signup_consent_changed"
    form["consent_revision"] = info.json()["consent_revision"]
    assert (await admin_client.post(url, json={**form, "email": "bad"})).status_code == 422
    response = await admin_client.post(url, json=form)
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    qr = b64decode(response.json()["qr_png_base64"])
    assert qr.startswith(b"\x89PNG")
    assert response.json()["mail_status"] == "pending"
    assert (await admin_client.post(url, json=form)).json() == response.json()
    duplicate = await admin_client.post(
        url, json={**form, "request_id": str(uuid4()), "email": "ANNA@example.test"}
    )
    assert duplicate.status_code == 409
    assert await db.scalar(select(func.count()).select_from(Participant)) == 2
    signup = (await db.scalars(select(ParticipantSignup))).one()
    code = PREFIX + signup.token
    found = await scan(admin_client, terminal_token, code.upper())
    assert found["result"] == "found"
    assert (await scan(admin_client, other_terminal_token, code))["result"] == "not_found"
    assert (await scan(admin_client, terminal_token, code + "0"))["result"] == "not_found"
    assert (await scan(admin_client, terminal_token, "https://example.test/?id=IMPORT-1"))[
        "result"
    ] == "found"
    failures = await events(db, "scan_not_found")
    assert all(signup.token not in str(event.raw_code) for event in failures)
    participant = await db.get(Participant, signup.participant_id)
    assert participant is not None
    assert (participant.status, participant.is_manual_added) == ("not_registered", False)
    assert (
        participant.last_name_en,
        participant.first_name_en,
        participant.middle_name_en,
        participant.position_en,
        participant.organization_en,
    ) == ("Ivanova", "Anna", "Sergeevna", "Engineer", "TPU")
    checked_in = await confirm(admin_client, terminal_token, participant.id, found["scan_id"])
    assert checked_in.status_code == 200 and checked_in.json()["result"] == "registered"
    assert (await scan(admin_client, terminal_token, code))["result"] == "already_registered"
    (job,) = await print_jobs(db, participant.id)
    assert (job.printer_id, job.status) == (printer.id, "pending")

    deliveries: list[EmailMessage] = []

    def smtp(_settings: Settings, message: EmailMessage) -> None:
        deliveries.append(message)
        if len(deliveries) == 1:
            raise OSError("Temporary SMTP error")

    monkeypatch.setattr(worker, "send_message", smtp)
    # Имитируем запись, срок которой наступил уже после начала транзакции.
    # now() всё ещё возвращает время начала, несмотря на истекший срок.
    tx_started = await db.scalar(select(func.transaction_timestamp()))
    assert tx_started is not None
    signup.mail_next_at = tx_started + timedelta(milliseconds=10)
    await db.execute(select(func.pg_sleep(0.02)))
    await db.commit()
    assert db.bind is not None
    sessions = async_sessionmaker(bind=db.bind, join_transaction_mode="create_savepoint")
    assert await worker.SignupMailWorker(sessions, signup_settings).deliver_one()
    await db.refresh(signup)
    assert signup.mail_status == "pending"
    assert signup.mail_attempts == 1
    signup.mail_next_at = datetime.now(UTC) - timedelta(seconds=1)
    await db.commit()
    assert await worker.SignupMailWorker(sessions, signup_settings).deliver_one()
    await db.refresh(signup)
    assert signup.mail_status == "accepted"
    attachments = list(deliveries[-1].iter_attachments())
    assert [part.get_payload(decode=True) for part in attachments] == [qr]


async def test_concurrent_signups_use_one_participant(
    temp_database_url: str, signup_settings: Settings
) -> None:
    await asyncio.to_thread(migrate, temp_database_url)
    engine = make_engine(temp_database_url)
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with sessions() as session:
            conference = await make_conference(session)
            conference.signup_enabled = True
            await session.commit()
            conference_id = conference.id

        revision = sha256(signup_settings.signup_consent_text.encode()).hexdigest()
        request = SignupIn.model_validate(_form(revision))
        other_request = SignupIn.model_validate(_form(revision))

        async def submit(body: SignupIn) -> SignupOut | str:
            async with sessions() as session:
                try:
                    return await service.create_signup(
                        session, conference_id, body, signup_settings
                    )
                except AppError as error:
                    return error.code

        first, second = await asyncio.wait_for(
            asyncio.gather(submit(request), submit(other_request)), timeout=10
        )
        successful = [item for item in (first, second) if isinstance(item, SignupOut)]
        assert len(successful) == 1
        assert "signup_duplicate" in (first, second)
        planned_request = request if isinstance(first, SignupOut) else other_request
        assert await submit(planned_request) == successful[0]
        async with sessions() as session:
            assert await session.scalar(select(func.count()).select_from(Participant)) == 1
            assert await session.scalar(select(func.count()).select_from(ParticipantSignup)) == 1
    finally:
        await engine.dispose()

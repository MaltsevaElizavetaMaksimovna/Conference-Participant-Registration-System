"""Удаление сущностей из админки: терминалы, принтеры, конференции, сотрудники."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import PrintJobKind
from app.models.conference import Conference, ExtraFieldDef, LabelTemplate
from app.models.device import Printer, Terminal
from app.models.imports import ImportBatch
from app.models.pairing import TerminalPairing
from app.models.participant import BadgeToken, ChangeLog, EventLog, Participant
from app.models.printing import PrintJob
from app.models.signup import ParticipantSignup
from app.models.staff import RolePermission, StaffSession, StaffUser
from tests.conftest import Devices, LoginAs, create_role, create_user
from tests.registration_helpers import make_conference, make_participant

CSRF = {"X-Requested-With": "rs"}


async def _pairing(db: AsyncSession, **fields: object) -> TerminalPairing:
    row = TerminalPairing(
        requested_name="Заявка",
        secret_hash="secret-hash",
        status="claimed",
        expires_at=datetime.now(UTC) + timedelta(minutes=15),
        **fields,
    )
    db.add(row)
    return row


# --------------------------------------------------------------------- терминалы


async def test_delete_disabled_terminal_clears_history_references(
    admin_client: httpx.AsyncClient,
    db: AsyncSession,
    devices: Devices,
) -> None:
    conf = await make_conference(db, active=False)
    printer, _ = await devices.printer("Принтер для удаления")
    terminal, _ = await devices.terminal(
        "Отключённый терминал", enabled=False, printer=printer, conference=conf
    )
    terminal_id = terminal.id
    participant = await make_participant(db, conf, "T-1")
    participant.reg_terminal_id = terminal.id
    event = EventLog(
        conference_id=conf.id,
        participant_id=participant.id,
        type="scan_not_found",
        terminal_id=terminal.id,
    )
    pairing = await _pairing(db, conference_id=conf.id, terminal_id=terminal.id)
    job = PrintJob(
        conference_id=conf.id,
        participant_id=participant.id,
        printer_id=printer.id,
        kind=PrintJobKind.TEST,
        sides=1,
        status="pending",
        created_by_terminal_id=terminal.id,
    )
    db.add_all([event, job])
    await db.commit()

    r = await admin_client.delete(f"/api/admin/terminals/{terminal_id}", headers=CSRF)
    assert r.status_code == 204, r.text

    assert await db.get(Terminal, terminal_id) is None
    await db.refresh(participant)
    assert participant.reg_terminal_id is None
    await db.refresh(event)
    assert event.terminal_id is None
    await db.refresh(job)
    assert job.created_by_terminal_id is None
    await db.refresh(pairing)
    assert pairing.terminal_id is None


async def test_enabled_terminal_is_disabled_and_deleted(
    admin_client: httpx.AsyncClient, db: AsyncSession, devices: Devices
) -> None:
    terminal, _ = await devices.terminal("Включённый терминал", enabled=True)
    terminal_id = terminal.id
    r = await admin_client.delete(f"/api/admin/terminals/{terminal_id}", headers=CSRF)
    assert r.status_code == 204, r.text
    assert await db.get(Terminal, terminal_id) is None


async def test_delete_unknown_terminal_is_404(admin_client: httpx.AsyncClient) -> None:
    r = await admin_client.delete("/api/admin/terminals/999999", headers=CSRF)
    assert r.status_code == 404
    assert r.json()["code"] == "terminal_not_found"


# ---------------------------------------------------------------------- принтеры


async def test_delete_printer_detaches_terminals_and_staff(
    admin_client: httpx.AsyncClient,
    db: AsyncSession,
    devices: Devices,
) -> None:
    conf = await make_conference(db, active=False)
    printer, _ = await devices.printer("Удаляемый принтер")
    terminal, _ = await devices.terminal("Терминал с принтером", printer=printer)
    printer_id = printer.id
    terminal_id = terminal.id
    role = await create_role(db, None, "participants.view")
    user = await create_user(db, role)
    user.panel_printer_id = printer.id
    user_id = user.id
    pairing = await _pairing(
        db, conference_id=conf.id, terminal_id=terminal.id, printer_id=printer.id
    )
    await db.commit()
    pairing_id = pairing.id

    r = await admin_client.delete(f"/api/admin/printers/{printer_id}", headers=CSRF)
    assert r.status_code == 204, r.text

    assert await db.get(Printer, printer_id) is None
    terminal = await db.get(Terminal, terminal_id)
    assert terminal is not None
    assert terminal.printer_id is None
    db.expire_all()
    user = await db.get(StaffUser, user_id)
    assert user is not None
    assert user.panel_printer_id is None
    pairing = await db.get(TerminalPairing, pairing_id)
    assert pairing is not None
    assert pairing.printer_id is None


async def test_printer_with_print_jobs_is_deleted_and_jobs_keep_history(
    admin_client: httpx.AsyncClient, db: AsyncSession, devices: Devices
) -> None:
    conf = await make_conference(db, active=False)
    printer, _ = await devices.printer("Принтер с заданиями")
    printer_id = printer.id
    job = PrintJob(
        conference_id=conf.id,
        printer_id=printer.id,
        kind=PrintJobKind.TEST,
        sides=1,
        status="pending",
    )
    db.add(job)
    await db.commit()
    job_id = job.id

    r = await admin_client.delete(f"/api/admin/printers/{printer_id}", headers=CSRF)
    assert r.status_code == 204, r.text
    assert await db.get(Printer, printer_id) is None
    db.expire_all()
    saved = await db.get(PrintJob, job_id)
    assert saved is not None and saved.printer_id is None


async def test_delete_unknown_printer_is_404(admin_client: httpx.AsyncClient) -> None:
    r = await admin_client.delete("/api/admin/printers/999999", headers=CSRF)
    assert r.status_code == 404
    assert r.json()["code"] == "printer_not_found"


# ------------------------------------------------------------------- конференции


async def test_delete_empty_conference_cleans_configuration(
    admin_client: httpx.AsyncClient, db: AsyncSession
) -> None:
    conf = await make_conference(db, active=False)
    conf_id = conf.id
    template = LabelTemplate(
        conference_id=conf.id, name="Лицевая", kind="front", width_mm=60, height_mm=40
    )
    db.add(template)
    await db.flush()
    conf.front_template_id = template.id
    extra = ExtraFieldDef(conference_id=conf.id, key="section", label="Секция")
    terminal = Terminal(name="Терминал конференции", conference_id=conf.id, is_enabled=False)
    pairing = await _pairing(db, conference_id=conf.id)
    db.add_all([extra, terminal, pairing])
    await db.commit()
    template_id, extra_id, pairing_id, terminal_id = (
        template.id,
        extra.id,
        pairing.id,
        terminal.id,
    )

    r = await admin_client.delete(f"/api/admin/conferences/{conf_id}", headers=CSRF)
    assert r.status_code == 204, r.text

    assert await db.get(Conference, conf_id) is None
    assert await db.get(LabelTemplate, template_id) is None
    assert await db.get(ExtraFieldDef, extra_id) is None
    assert await db.get(TerminalPairing, pairing_id) is None
    db.expire_all()
    terminal = await db.get(Terminal, terminal_id)
    assert terminal is not None
    assert terminal.conference_id is None


async def test_active_conference_with_participants_is_deleted(
    admin_client: httpx.AsyncClient, db: AsyncSession
) -> None:
    conf = await make_conference(db, active=True)
    await make_participant(db, conf, "ACTIVE-1")
    conf_id = conf.id
    r = await admin_client.delete(f"/api/admin/conferences/{conf_id}", headers=CSRF)
    assert r.status_code == 204, r.text
    assert await db.get(Conference, conf_id) is None


async def test_conference_with_participants_is_deleted(
    admin_client: httpx.AsyncClient, db: AsyncSession
) -> None:
    conf = await make_conference(db, active=False)
    conf_id = conf.id
    await make_participant(db, conf, "C-1")
    r = await admin_client.delete(f"/api/admin/conferences/{conf_id}", headers=CSRF)
    assert r.status_code == 204, r.text
    assert await db.get(Conference, conf_id) is None
    assert (
        await db.scalar(select(Participant.id).where(Participant.conference_id == conf_id)) is None
    )


async def test_delete_unknown_conference_is_404(admin_client: httpx.AsyncClient) -> None:
    r = await admin_client.delete("/api/admin/conferences/999999", headers=CSRF)
    assert r.status_code == 404
    assert r.json()["code"] == "conference_not_found"


async def test_delete_conference_cascades_participants_and_history(
    admin_client: httpx.AsyncClient, db: AsyncSession, devices: Devices
) -> None:
    conf = await make_conference(db, active=True)
    conf_id = conf.id
    participant = await make_participant(db, conf, "CASCADE-1")
    printer, _ = await devices.printer("Принтер истории")
    template = LabelTemplate(
        conference_id=conf_id, name="Лицевая", kind="front", width_mm=60, height_mm=40
    )
    db.add(template)
    await db.flush()
    conf.front_template_id = template.id
    batch = ImportBatch(conference_id=conf_id, source="file", status="done")
    extra = ExtraFieldDef(conference_id=conf_id, key="section", label="Секция")
    db.add_all([batch, extra])
    await db.flush()
    event = EventLog(conference_id=conf_id, participant_id=participant.id, type="registered")
    badge = BadgeToken(participant_id=participant.id, token="cascade-badge")
    db.add_all([event, badge])
    await db.flush()
    change = ChangeLog(
        participant_id=participant.id,
        field="last_name",
        source="import",
        import_batch_id=batch.id,
    )
    signup = ParticipantSignup(
        participant_id=participant.id,
        conference_id=conf_id,
        email="cascade@example.test",
        request_id=uuid4(),
        request_digest="digest",
        token="cascade-invite",
        consent_text="Согласие",
    )
    job = PrintJob(
        conference_id=conf_id,
        participant_id=participant.id,
        printer_id=printer.id,
        kind=PrintJobKind.FIRST,
        sides=1,
    )
    db.add_all([change, signup, job])
    await db.commit()
    rows = [
        (Conference, conf_id),
        (Participant, participant.id),
        (LabelTemplate, template.id),
        (ExtraFieldDef, extra.id),
        (ImportBatch, batch.id),
        (EventLog, event.id),
        (BadgeToken, badge.id),
        (ChangeLog, change.id),
        (ParticipantSignup, participant.id),
        (PrintJob, job.id),
    ]

    r = await admin_client.delete(f"/api/admin/conferences/{conf_id}", headers=CSRF)
    assert r.status_code == 204, r.text
    db.expire_all()
    for model, row_id in rows:
        assert await db.get(model, row_id) is None, model.__name__


# --------------------------------------------------------------------- сотрудники


async def test_admin_deletes_employee_and_clears_references(
    login_as: LoginAs, db: AsyncSession
) -> None:
    admin = await login_as("users.manage")
    role = await create_role(db, None, "participants.view")
    target = await create_user(db, role, login="target-user")
    session = StaffSession(
        id="target-session-hash",
        user_id=target.id,
        permissions=["participants.view"],
        expires_at=datetime.now(UTC) + timedelta(hours=1),
    )
    db.add(session)
    conf = await make_conference(db, active=False)
    participant = await make_participant(db, conf, "U-1")
    participant.reg_user_id = target.id
    event = EventLog(
        conference_id=conf.id,
        participant_id=participant.id,
        type="data_changed",
        user_id=target.id,
    )
    db.add(event)
    await db.commit()
    target_id, participant_id, event_id, session_id = (
        target.id,
        participant.id,
        event.id,
        session.id,
    )

    r = await admin.delete(f"/api/admin/users/{target_id}")
    assert r.status_code == 204, r.text

    assert await db.get(StaffUser, target_id) is None
    assert await db.get(StaffSession, session_id) is None
    db.expire_all()
    participant = await db.get(Participant, participant_id)
    assert participant is not None
    assert participant.reg_user_id is None
    event = await db.get(EventLog, event_id)
    assert event is not None
    assert event.user_id is None
    # остальные учётные записи и их права не затронуты
    admin_id = admin.user_id
    assert await db.get(StaffUser, admin_id) is not None
    assert (await db.scalars(select(RolePermission.permission))).all()


async def test_admin_cannot_delete_self(login_as: LoginAs, db: AsyncSession) -> None:
    admin = await login_as("users.manage")
    r = await admin.delete(f"/api/admin/users/{admin.user_id}")
    assert r.status_code == 409, r.text
    assert r.json()["code"] == "cannot_delete_self"
    assert await db.get(StaffUser, admin.user_id) is not None


async def test_delete_unknown_user_is_404(login_as: LoginAs) -> None:
    admin = await login_as("users.manage")
    r = await admin.delete("/api/admin/users/999999")
    assert r.status_code == 404
    assert r.json()["code"] == "user_not_found"

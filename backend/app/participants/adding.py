"""Добавление участника в список конференции (B1-13, RG-07).

По умолчанию участник только добавляется (`not_registered`) — его можно зарегистрировать
потом на стойке или на терминале. С `register=true` участник сразу регистрируется на стойке
в той же транзакции: `registration.service.register` коммитит всё вместе, а при ошибке
откатывает и самого участника. Пометка «Добавлен вручную» (`is_manual_added`) включает и
«Данные изменены»: наклейка печатается по шаблону «Данные изменены» (ER-02).
"""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import CurrentStaff
from app.core.enums import EventType, RegSource
from app.core.errors import AppError
from app.core.permissions import Permission
from app.models.conference import Conference
from app.models.participant import EventLog, Participant
from app.models.staff import StaffUser
from app.participants.schemas import ParticipantCreateIn
from app.participants.service import compute_search_norm
from app.registration.service import register


async def add_participant(
    session: AsyncSession, body: ParticipantCreateIn, staff: CurrentStaff
) -> tuple[int, int | None]:
    """(id участника, id задания печати); печати нет при `register=false`."""
    if body.register_now and not staff.has(Permission.REGISTRATION_DESK):
        raise AppError(
            "forbidden", "Недостаточно прав", 403, {"missing": [str(Permission.REGISTRATION_DESK)]}
        )
    if body.register_now and body.with_sticker and not staff.has(Permission.STICKERS_PRINT):
        raise AppError(
            "forbidden", "Недостаточно прав", 403, {"missing": [str(Permission.STICKERS_PRINT)]}
        )
    if await session.get(Conference, body.conference_id) is None:
        raise AppError("conference_not_found", "Конференция не найдена", 404)
    printer_id = (
        await session.scalar(
            select(StaffUser.panel_printer_id).where(StaffUser.id == staff.user_id)
        )
        if body.register_now and body.with_sticker
        else None
    )

    participant = Participant(
        conference_id=body.conference_id,
        external_id=None,
        last_name=body.last_name,
        first_name=body.first_name,
        middle_name=body.middle_name,
        position=body.position,
        organization=body.organization,
        last_name_en=body.last_name_en,
        first_name_en=body.first_name_en,
        middle_name_en=body.middle_name_en,
        position_en=body.position_en,
        organization_en=body.organization_en,
        is_manual_added=True,
        search_norm=compute_search_norm(body.last_name, body.first_name, body.middle_name),
    )
    session.add(participant)
    await session.flush()
    session.add(
        EventLog(
            conference_id=body.conference_id,
            participant_id=participant.id,
            type=EventType.MANUAL_ADDED,
            user_id=staff.user_id,
        )
    )
    if not body.register_now:
        await session.commit()
        return participant.id, None

    result = await register(
        session,
        participant.id,
        source=RegSource.DESK,
        terminal_id=None,
        user_id=staff.user_id,
        with_sticker=body.with_sticker,
        printer_id=printer_id,
    )
    # register меняет строку UPDATE-ом мимо сессии: карточку читаем заново
    session.expire_all()
    return result.participant_id, result.print_job_id

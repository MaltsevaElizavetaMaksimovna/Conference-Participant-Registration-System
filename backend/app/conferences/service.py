"""Конференции (AD-01): CRUD, привязка шаблонов, активация, код подключения терминалов.

Одновременно активна одна конференция (частичный уникальный индекс `uq_conference_single_active`);
это legacy-флаг: панель работает с выбранной конференцией, а терминалы привязываются к своей
при подключении. Данные прошлых конференций не удаляются: DELETE в API нет.
"""

from typing import Any

from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.conferences.schemas import (
    ActiveConferenceOut,
    ConferenceIn,
    ConferenceOut,
    ConferencePairingCodeOut,
    ConferenceShort,
)
from app.core.enums import TemplateKind
from app.core.errors import AppError
from app.core.pairing import generate_pairing_code, hash_pairing_code
from app.models.base import utcnow
from app.models.conference import Conference, ExtraFieldDef, LabelTemplate
from app.models.device import Terminal
from app.models.imports import ImportBatch
from app.models.pairing import TerminalPairing
from app.models.participant import EventLog, Participant
from app.models.printing import PrintJob

# Ключ advisory-lock активации (произвольная константа проекта)
_ACTIVATE_LOCK = 0x52_53_43_46  # "RSCF"

# Поле конференции -> вид шаблона, который в него можно привязать
TEMPLATE_FIELDS: dict[str, TemplateKind] = {
    "front_template_id": TemplateKind.FRONT,
    "back_template_id": TemplateKind.BACK,
    "changed_template_id": TemplateKind.CHANGED,
    "changed_back_template_id": TemplateKind.CHANGED_BACK,
}


def conference_not_found() -> AppError:
    return AppError("conference_not_found", "Конференция не найдена", 404)


def _out(conf: Conference, participants_total: int) -> ConferenceOut:
    return ConferenceOut(
        id=conf.id,
        title=conf.title,
        date_from=conf.date_from,
        date_to=conf.date_to,
        time_from=conf.time_from,
        time_to=conf.time_to,
        venue=conf.venue,
        badge_type=conf.badge_type,  # type: ignore[arg-type]
        front_template_id=conf.front_template_id,
        back_template_id=conf.back_template_id,
        changed_template_id=conf.changed_template_id,
        changed_back_template_id=conf.changed_back_template_id,
        invite_id_regex=conf.invite_id_regex,
        is_active=conf.is_active,
        participants_total=participants_total,
        pairing_code_set=conf.pairing_code_hash is not None,
        created_at=conf.created_at,
    )


async def _participants_total(session: AsyncSession, conference_id: int) -> int:
    return (
        await session.scalar(
            select(func.count())
            .select_from(Participant)
            .where(Participant.conference_id == conference_id)
        )
        or 0
    )


async def list_conferences(
    session: AsyncSession, limit: int, offset: int
) -> tuple[list[ConferenceOut], int]:
    total = await session.scalar(select(func.count()).select_from(Conference)) or 0
    confs = list(
        await session.scalars(
            select(Conference).order_by(Conference.id.desc()).limit(limit).offset(offset)
        )
    )
    counts: dict[int, int] = {}
    if confs:
        rows = await session.execute(
            select(Participant.conference_id, func.count())
            .where(Participant.conference_id.in_([c.id for c in confs]))
            .group_by(Participant.conference_id)
        )
        counts = {cid: n for cid, n in rows}
    return [_out(c, counts.get(c.id, 0)) for c in confs], total


async def list_for_staff(session: AsyncSession) -> list[ConferenceShort]:
    """Все конференции для выбора в панели: сначала ближайшие по дате начала."""
    confs = list(await session.scalars(select(Conference).order_by(Conference.date_from.desc())))
    counts: dict[int, int] = {}
    if confs:
        rows = await session.execute(
            select(Participant.conference_id, func.count())
            .where(Participant.conference_id.in_([c.id for c in confs]))
            .group_by(Participant.conference_id)
        )
        counts = {cid: n for cid, n in rows}
    return [
        ConferenceShort(
            id=c.id,
            title=c.title,
            date_from=c.date_from,
            date_to=c.date_to,
            time_from=c.time_from,
            time_to=c.time_to,
            venue=c.venue,
            is_active=c.is_active,
            participants_total=counts.get(c.id, 0),
        )
        for c in confs
    ]


async def _check_templates(
    session: AsyncSession, conference_id: int | None, body: ConferenceIn
) -> None:
    """Шаблон должен существовать, принадлежать этой конференции и иметь нужный `kind`."""
    wanted = {f: v for f in TEMPLATE_FIELDS if (v := getattr(body, f)) is not None}
    if not wanted:
        return
    if conference_id is None:
        raise AppError(
            "validation_error",
            "Некорректные данные запроса",
            422,
            {"fields": {f: "Шаблоны можно привязать после создания конференции" for f in wanted}},
        )
    found = {
        t.id: t
        for t in await session.scalars(
            select(LabelTemplate).where(LabelTemplate.id.in_(set(wanted.values())))
        )
    }
    fields: dict[str, str] = {}
    for field, tid in wanted.items():
        tpl = found.get(tid)
        if tpl is None or tpl.conference_id != conference_id:
            fields[field] = "Шаблон не найден в этой конференции"
        elif tpl.kind != TEMPLATE_FIELDS[field].value:
            fields[field] = f"Нужен шаблон вида «{TEMPLATE_FIELDS[field].value}»"
    if fields:
        raise AppError("validation_error", "Некорректные данные запроса", 422, {"fields": fields})


def _apply(conf: Conference, body: ConferenceIn) -> None:
    data: dict[str, Any] = body.model_dump()
    for key, value in data.items():
        setattr(conf, key, value)


async def create_conference(session: AsyncSession, body: ConferenceIn) -> ConferenceOut:
    await _check_templates(session, None, body)
    conf = Conference(is_active=False)
    _apply(conf, body)
    session.add(conf)
    await session.commit()
    return _out(conf, 0)


async def _get(session: AsyncSession, conference_id: int) -> Conference:
    conf = await session.get(Conference, conference_id, populate_existing=True)
    if conf is None:
        await session.rollback()
        raise conference_not_found()
    return conf


async def get_conference(session: AsyncSession, conference_id: int) -> ConferenceOut:
    conf = await session.get(Conference, conference_id, populate_existing=True)
    if conf is None:
        raise conference_not_found()
    return _out(conf, await _participants_total(session, conference_id))


async def get_active(session: AsyncSession) -> ActiveConferenceOut | None:
    """Активная конференция или None (legacy; терминалы используют свою привязку)."""
    conf = await session.scalar(select(Conference).where(Conference.is_active.is_(True)))
    if conf is None:
        return None
    return ActiveConferenceOut(
        id=conf.id,
        title=conf.title,
        date_from=conf.date_from,
        date_to=conf.date_to,
        time_from=conf.time_from,
        time_to=conf.time_to,
        venue=conf.venue,
        badge_type=conf.badge_type,  # type: ignore[arg-type]
    )


async def update_conference(
    session: AsyncSession, conference_id: int, body: ConferenceIn
) -> ConferenceOut:
    conf = await _get(session, conference_id)
    try:
        await _check_templates(session, conference_id, body)
    except AppError:
        await session.rollback()
        raise
    _apply(conf, body)
    conf.updated_at = utcnow()
    await session.commit()
    return _out(conf, await _participants_total(session, conference_id))


async def delete_conference(session: AsyncSession, conference_id: int) -> None:
    """Удалить неактивную конференцию без участников вместе с её настройками.

    Конференция с участниками — это рабочие данные и история, её удалять нельзя.
    Пустую конференцию можно удалить: шаблоны, доп. поля, заявки терминалов и
    служебные журналы без участников очищаются, а терминалы от неё отвязываются.
    """
    conf = await session.get(Conference, conference_id, with_for_update=True)
    if conf is None:
        raise conference_not_found()
    if conf.is_active:
        await session.rollback()
        raise AppError(
            "conference_active",
            "Нельзя удалить активную конференцию. Сначала сделайте активной другую",
            409,
        )
    participants_count = await _participants_total(session, conference_id)
    if participants_count:
        await session.rollback()
        raise AppError(
            "conference_in_use",
            "В конференции есть участники — удалить её нельзя",
            409,
            {"participants_count": participants_count},
        )

    # Всё, что зависит от конференции и не является участниками/их историей.
    await session.execute(
        update(Terminal).where(Terminal.conference_id == conference_id).values(conference_id=None)
    )
    await session.execute(delete(PrintJob).where(PrintJob.conference_id == conference_id))
    await session.execute(delete(EventLog).where(EventLog.conference_id == conference_id))
    await session.execute(delete(ImportBatch).where(ImportBatch.conference_id == conference_id))
    await session.execute(
        delete(TerminalPairing).where(TerminalPairing.conference_id == conference_id)
    )
    await session.execute(delete(ExtraFieldDef).where(ExtraFieldDef.conference_id == conference_id))
    # Сначала снимаем циклические ссылки conference -> label_template.
    await session.execute(
        update(Conference)
        .where(Conference.id == conference_id)
        .values(
            front_template_id=None,
            back_template_id=None,
            changed_template_id=None,
            changed_back_template_id=None,
        )
    )
    await session.execute(delete(LabelTemplate).where(LabelTemplate.conference_id == conference_id))
    await session.execute(delete(Conference).where(Conference.id == conference_id))
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise AppError(
            "conference_in_use",
            "К конференции привязаны данные — удалить её нельзя",
            409,
        ) from None


async def activate_conference(session: AsyncSession, conference_id: int) -> ConferenceOut:
    """Атомарно: снимает активность с остальных и включает эту (одна транзакция)."""
    await session.execute(select(func.pg_advisory_xact_lock(_ACTIVATE_LOCK)))
    conf = await _get(session, conference_id)
    # Сначала снимаем: уникальный индекс проверяется после каждого оператора
    await session.execute(
        update(Conference)
        .where(Conference.is_active.is_(True), Conference.id != conference_id)
        .values(is_active=False, updated_at=utcnow())
    )
    if not conf.is_active:
        conf.is_active = True
        conf.updated_at = utcnow()
    await session.commit()
    return _out(conf, await _participants_total(session, conference_id))


async def issue_pairing_code(
    session: AsyncSession, conference_id: int, secret_key: str | None = None
) -> ConferencePairingCodeOut:
    """Новый код подключения терминалов. Старый код сразу перестаёт работать."""
    conf = await _get(session, conference_id)
    code = generate_pairing_code()
    conf.pairing_code_hash = hash_pairing_code(code, secret_key)
    conf.pairing_code_created_at = utcnow()
    await session.commit()
    return ConferencePairingCodeOut(
        code=f"{code[:4]}-{code[4:]}", created_at=conf.pairing_code_created_at
    )


async def find_by_pairing_code(
    session: AsyncSession, code: str, secret_key: str | None = None
) -> Conference | None:
    from app.core.pairing import normalize_pairing_code

    normalized = normalize_pairing_code(code)
    if len(normalized) != 8:
        return None
    # Новый (HMAC) и legacy (SHA-256) хеши: старые коды продолжают работать до замены.
    hashes = {hash_pairing_code(normalized, secret_key), hash_pairing_code(normalized)}
    return await session.scalar(select(Conference).where(Conference.pairing_code_hash.in_(hashes)))

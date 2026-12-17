"""Конференции (AD-01, B1-04)."""

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.common import Limit, Offset, Page, err
from app.api.deps import staff
from app.conferences import service
from app.conferences.schemas import (
    ActiveConferenceOut,
    ConferenceIn,
    ConferenceOut,
    ConferencePairingCodeOut,
    ConferenceShort,
)
from app.core.db import get_session

router = APIRouter(prefix="/admin/conferences", tags=["admin: conferences"])
active_router = APIRouter(prefix="/conferences", tags=["conferences"])

_NOT_FOUND = (404, "`conference_not_found`: конференции нет")
_TEMPLATES = (
    "Шаблон привязывается только после создания конференции, должен принадлежать ей и иметь "
    "вид `front`/`back`/`changed`/`changed_back` соответственно полю."
)


@router.get(
    "",
    operation_id="conferences_list",
    summary="Список конференций",
    description="Разрешение: `conferences.manage`. Сначала новые.",
    response_model=Page[ConferenceOut],
    dependencies=staff("conferences.manage"),
    responses=err(401, 403),
)
async def conferences_list(
    limit: Limit = 50, offset: Offset = 0, session: AsyncSession = Depends(get_session)
) -> Page[ConferenceOut]:
    items, total = await service.list_conferences(session, limit, offset)
    return Page[ConferenceOut](items=items, total=total)


@router.get(
    "/{conference_id}",
    operation_id="conferences_get",
    summary="Конференция",
    description="Разрешение: `conferences.manage`. Одна конференция по id, как в списке.",
    response_model=ConferenceOut,
    dependencies=staff("conferences.manage"),
    responses=err(401, 403, _NOT_FOUND),
)
async def conferences_get(
    conference_id: int, session: AsyncSession = Depends(get_session)
) -> ConferenceOut:
    return await service.get_conference(session, conference_id)


@router.post(
    "",
    operation_id="conferences_create",
    summary="Создать конференцию",
    description=(
        "Разрешение: `conferences.manage`. Новая конференция неактивна; шаблоны к ней "
        "привязываются после создания (`PUT`)."
    ),
    status_code=201,
    response_model=ConferenceOut,
    dependencies=staff("conferences.manage", write=True),
    responses=err(401, 403, 422),
)
async def conferences_create(
    body: ConferenceIn, session: AsyncSession = Depends(get_session)
) -> ConferenceOut:
    return await service.create_conference(session, body)


@router.put(
    "/{conference_id}",
    operation_id="conferences_update",
    summary="Изменить конференцию",
    description=f"Разрешение: `conferences.manage`. {_TEMPLATES}",
    response_model=ConferenceOut,
    dependencies=staff("conferences.manage", write=True),
    responses=err(401, 403, _NOT_FOUND, 422),
)
async def conferences_update(
    conference_id: int, body: ConferenceIn, session: AsyncSession = Depends(get_session)
) -> ConferenceOut:
    return await service.update_conference(session, conference_id, body)


@router.post(
    "/{conference_id}/activate",
    operation_id="conferences_activate",
    summary="Сделать конференцию активной",
    description=(
        "Разрешение: `conferences.manage`. Атомарно: предыдущая активная становится неактивной. "
        "Legacy-флаг: панель работает с выбранной конференцией, терминалы — со своей привязкой. "
        "Данные прошлых конференций сохраняются."
    ),
    response_model=ConferenceOut,
    dependencies=staff("conferences.manage", write=True),
    responses=err(401, 403, _NOT_FOUND),
)
async def conferences_activate(
    conference_id: int, session: AsyncSession = Depends(get_session)
) -> ConferenceOut:
    return await service.activate_conference(session, conference_id)


@router.delete(
    "/{conference_id}",
    operation_id="conferences_delete",
    summary="Удалить конференцию",
    description=(
        "Разрешение: `conferences.manage`. Удалить можно только неактивную конференцию "
        "без участников. Её шаблоны, доп. поля, заявки терминалов и служебные журналы "
        "очищаются, терминалы отвязываются. Конференция с участниками — `409 "
        "conference_in_use`; активная — `409 conference_active`."
    ),
    status_code=204,
    response_class=Response,
    dependencies=staff("conferences.manage", write=True),
    responses=err(
        401,
        403,
        _NOT_FOUND,
        (409, "`conference_active`: конференция активна; `conference_in_use`: есть участники"),
    ),
)
async def conferences_delete(
    conference_id: int, session: AsyncSession = Depends(get_session)
) -> None:
    await service.delete_conference(session, conference_id)


@router.post(
    "/{conference_id}/pairing-code",
    operation_id="conferences_pairing_code",
    summary="Выдать код подключения терминалов",
    description=(
        "Разрешение: `conferences.manage`. Код показывается **один раз**; предыдущий "
        "перестаёт работать. По коду терминал создаёт заявку, которую подтверждает "
        "администратор в разделе «Терминалы»."
    ),
    response_model=ConferencePairingCodeOut,
    dependencies=staff("conferences.manage", write=True),
    responses=err(401, 403, _NOT_FOUND),
)
async def conferences_pairing_code(
    conference_id: int, request: Request, session: AsyncSession = Depends(get_session)
) -> ConferencePairingCodeOut:
    return await service.issue_pairing_code(
        session, conference_id, request.app.state.settings.secret_key
    )


@active_router.get(
    "",
    operation_id="conferences_staff_list",
    summary="Конференции для выбора в панели",
    description=(
        "Любой вошедший сотрудник. Все конференции, новые сверху; для выбора рабочей "
        "конференции в шапке панели. Без шаблонов и служебных полей."
    ),
    response_model=list[ConferenceShort],
    dependencies=staff(),
    responses=err(401),
)
async def conferences_staff_list(
    session: AsyncSession = Depends(get_session),
) -> list[ConferenceShort]:
    return await service.list_for_staff(session)


@active_router.get(
    "/active",
    operation_id="conferences_active",
    summary="Активная конференция",
    description=(
        "Любой вошедший сотрудник (разрешения не нужны). Название, даты и тип бейджа "
        "активной конференции для шапки панели; `null`, если ни одна не активирована."
    ),
    response_model=ActiveConferenceOut | None,
    dependencies=staff(),
    responses=err(401),
)
async def conferences_active(
    session: AsyncSession = Depends(get_session),
) -> ActiveConferenceOut | None:
    return await service.get_active(session)

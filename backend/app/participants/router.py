"""Участники: список, поиск, счётчик, карточка, фото, правка, добавление (B1-09..B1-13)."""

from typing import Annotated

from fastapi import APIRouter, Depends, File, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.common import Limit, Offset, Page, err
from app.api.deps import staff
from app.auth.deps import CurrentStaff, get_current_staff
from app.badges.service import resolve_photo
from app.core.db import get_session
from app.core.errors import AppError
from app.participants import adding, duplicates, editing, search
from app.participants import card as cards
from app.participants.photo_upload import attach_uploaded_photo
from app.participants.schemas import (
    CheckDuplicatesIn,
    DuplicatesOut,
    ParticipantCard,
    ParticipantCreatedOut,
    ParticipantCreateIn,
    ParticipantFilter,
    ParticipantShort,
    ParticipantSort,
    ParticipantStats,
    ParticipantUpdateIn,
)

router = APIRouter(prefix="/participants", tags=["participants"])


@router.get(
    "",
    operation_id="participants_list",
    summary="Список и поиск участников",
    description=(
        "Разрешение: `participants.view`. Участники выбранной конференции (`conference_id`). "
        "Поиск `q` — по ФИО, начиная с 2 символов (RG-02): регистр "
        "и ё/е не различаются, каждое слово ищется как часть слова, слова в любом порядке "
        "объединяются по И; более короткий `q` игнорируется. `filter=flagged` — участники "
        "с пометками. Сортировка `sort`: `name` (по умолчанию, по ФИО), `registered_at` "
        "(раньше зарегистрированные выше), `-registered_at` (позже выше); "
        "незарегистрированные всегда в конце."
    ),
    response_model=Page[ParticipantShort],
    dependencies=staff("participants.view"),
    responses=err(401, 403, 422),
)
async def participants_list(
    request: Request,
    conference_id: Annotated[int, Query(description="Конференция", examples=[3])],
    q: Annotated[str | None, Query(description="Поиск по ФИО", examples=["иван"])] = None,
    filter: Annotated[ParticipantFilter, Query(description="Фильтр списка")] = "all",
    sort: Annotated[ParticipantSort, Query(description="Порядок списка")] = "name",
    limit: Limit = 50,
    offset: Offset = 0,
    session: AsyncSession = Depends(get_session),
) -> Page[ParticipantShort]:
    items, total = await search.list_participants(
        session,
        conference_id,
        q=q,
        filter=filter,
        sort=sort,
        limit=limit,
        offset=offset,
        min_chars=request.app.state.settings.search_min_chars,
    )
    return Page[ParticipantShort](items=items, total=total)


@router.get(
    "/stats",
    operation_id="participants_stats",
    summary="Счётчик «зарегистрировано / всего»",
    description=(
        "Разрешение: `participants.view`. Участники выбранной конференции (RG-04); "
        "`registered` — все, кроме `not_registered`, и совпадает с `total` списка при "
        "`filter=registered`. Живое обновление — `GET /api/events/stream`."
    ),
    response_model=ParticipantStats,
    dependencies=staff("participants.view"),
    responses=err(401, 403),
)
async def participants_stats(
    conference_id: Annotated[int, Query(description="Конференция", examples=[3])],
    session: AsyncSession = Depends(get_session),
) -> ParticipantStats:
    return await search.participant_stats(session, conference_id)


@router.post(
    "/check-duplicates",
    operation_id="participants_check_duplicates",
    summary="Поиск дубликатов перед добавлением",
    description=(
        "Разрешение: `participants.add`. Участники указанной конференции с похожими фамилией и "
        "именем (RG-07): регистр и ё/е не различаются, опечатки и перестановка фамилии с именем "
        "находятся, отчество не учитывается. Самые похожие первыми, не больше 10. Пустой список — "
        "дублей нет, можно добавлять."
    ),
    response_model=DuplicatesOut,
    dependencies=staff("participants.add", write=True),
    responses=err(401, 403, 422),
)
async def participants_check_duplicates(
    body: CheckDuplicatesIn, request: Request, session: AsyncSession = Depends(get_session)
) -> DuplicatesOut:
    settings = request.app.state.settings
    items = await duplicates.find_duplicates(
        session,
        body.conference_id,
        body.last_name,
        body.first_name,
        threshold=settings.duplicate_similarity,
        limit=settings.duplicate_limit,
    )
    return DuplicatesOut(items=items)


@router.post(
    "",
    operation_id="participants_create",
    summary="Добавить участника и зарегистрировать",
    description=(
        "Разрешение: `participants.add`. Участник добавляется в указанную конференцию с "
        "пометкой «Добавлен вручную». По умолчанию статус `not_registered` и печати нет; "
        "`register=true` сразу регистрирует на стойке (нужно `registration.desk`, при "
        "`with_sticker` — ещё и `stickers.print`) и печатает наклейку на принтер панели "
        "сотрудника по шаблону «Данные изменены» (RG-07, ER-02). Если принтер в панели не "
        "выбран — регистрация проходит, пометка «Наклейка не напечатана», `print_job_id = null`."
    ),
    status_code=201,
    response_model=ParticipantCreatedOut,
    dependencies=staff("participants.add", write=True),
    responses=err(401, 403, (404, "`conference_not_found`"), 422),
)
async def participants_create(
    body: ParticipantCreateIn,
    request: Request,
    current: CurrentStaff = Depends(get_current_staff),
    session: AsyncSession = Depends(get_session),
) -> ParticipantCreatedOut:
    participant_id, print_job_id = await adding.add_participant(session, body, current)
    card = await cards.get_card(session, participant_id, current, request.app.state.settings)
    return ParticipantCreatedOut(participant=card, print_job_id=print_job_id)


@router.get(
    "/{participant_id}",
    operation_id="participants_get",
    summary="Карточка участника",
    description=(
        "Разрешение: `participants.view`. Участник активной конференции (RG-03): данные, статус, "
        "место и время регистрации, пометки с временем и автором, доп. поля, фото и ссылка на "
        "профиль, счётчики печати и повторных сканов, история изменений и события. Поле "
        "`actions` бэкенд вычисляет сам: кнопка неактивна, если флаг `false`, подсказка — в "
        "`actions.reasons`."
    ),
    response_model=ParticipantCard,
    dependencies=staff("participants.view"),
    responses=err(401, 403, (404, "`participant_not_found`: участник не найден")),
)
async def participants_get(
    participant_id: int,
    request: Request,
    current: CurrentStaff = Depends(get_current_staff),
    session: AsyncSession = Depends(get_session),
) -> ParticipantCard:
    return await cards.get_card(session, participant_id, current, request.app.state.settings)


@router.get(
    "/{participant_id}/photo",
    operation_id="participants_photo",
    summary="Фото участника",
    description="Разрешение: `participants.view`. JPEG из каталога фото.",
    response_class=Response,
    responses={
        200: {
            "description": "Фото в формате JPEG",
            "content": {"image/jpeg": {"schema": {"type": "string", "format": "binary"}}},
        },
        **err(
            401,
            403,
            (404, "`participant_not_found`: участник не найден; `photo_not_found`: нет фото"),
        ),
    },
    dependencies=staff("participants.view"),
)
async def participants_photo(
    participant_id: int, request: Request, session: AsyncSession = Depends(get_session)
) -> Response:
    p, _ = await cards.find_participant(session, participant_id)
    path = resolve_photo(request.app.state.settings.photo_dir, p.photo_path)
    if path is None:
        raise AppError("photo_not_found", "Фото не найдено", 404)
    return FileResponse(path, media_type="image/jpeg")


@router.post(
    "/{participant_id}/photo",
    operation_id="participants_upload_photo",
    summary="Загрузить или заменить фото участника",
    description=(
        "Разрешение: `participants.edit`. multipart/form-data, поле `file` — JPEG, PNG или "
        "WebP до `RS_PHOTO_MAX_MB` (по умолчанию 5 МБ). Фото пересохраняется в JPEG без "
        "метаданных и используется на бейдже элементом типа `photo`, а также в профиле и "
        "карточке участника. Ответ — обновлённая карточка."
    ),
    response_model=ParticipantCard,
    dependencies=staff("participants.edit", write=True),
    responses=err(
        401,
        403,
        (404, "`participant_not_found`: участник не найден"),
        (413, "`photo_too_large`: файл больше допустимого размера"),
        (422, "`invalid_photo`: файл не является подходящим изображением"),
    ),
)
async def participants_upload_photo(
    participant_id: int,
    request: Request,
    current: CurrentStaff = Depends(get_current_staff),
    session: AsyncSession = Depends(get_session),
    file: UploadFile = File(description="Фото: JPEG, PNG или WebP"),
) -> ParticipantCard:
    settings = request.app.state.settings
    limit = settings.photo_max_mb * 1024 * 1024
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise AppError(
            "photo_too_large",
            f"Фото больше {settings.photo_max_mb} МБ. Выберите файл меньшего размера.",
            413,
        )
    participant, _ = await cards.find_participant(session, participant_id)
    await attach_uploaded_photo(session, settings, participant, data)
    return await cards.get_card(session, participant_id, current, settings)


@router.patch(
    "/{participant_id}",
    operation_id="participants_update",
    summary="Исправить данные участника",
    description=(
        "Разрешение: `participants.edit`. Передавайте только изменённые поля (RG-06): значение "
        "из пробелов считается пустым, фамилия и имя обязательны. Каждое изменённое поле "
        "попадает в историю (ER-03) и включает пометку «Данные изменены» (ER-02); регистрация "
        "не отменяется. Ответ — обновлённая карточка."
    ),
    response_model=ParticipantCard,
    dependencies=staff("participants.edit", write=True),
    responses=err(401, 403, (404, "`participant_not_found`: участник не найден"), 422),
)
async def participants_update(
    participant_id: int,
    body: ParticipantUpdateIn,
    request: Request,
    current: CurrentStaff = Depends(get_current_staff),
    session: AsyncSession = Depends(get_session),
) -> ParticipantCard:
    await editing.update_participant(
        session, participant_id, body.model_dump(exclude_unset=True), current
    )
    return await cards.get_card(session, participant_id, current, request.app.state.settings)

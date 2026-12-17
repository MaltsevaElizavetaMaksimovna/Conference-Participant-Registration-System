"""Шаблоны наклеек (PR-01, PR-04, ER-02): поля шаблона, CRUD и копирование (B2-07)."""

from fastapi import APIRouter, Depends, File, Request, Response, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.common import Limit, Offset, Page, err
from app.api.deps import staff
from app.core.config import Settings
from app.core.db import get_session
from app.core.errors import AppError
from app.templates import fields, photocraft, preview, preview_router, service
from app.templates.schemas import (
    ResizeIn,
    TemplateFieldOut,
    TemplateIn,
    TemplateOut,
    TemplateSaveOut,
)

# заглушек в модуле не осталось; пустой `router` оставлен для app.main
router = APIRouter()
# Реальные эндпоинты модуля (без тега `stub`)
fields_router = APIRouter(prefix="/admin/conferences", tags=["admin: templates"])
# Предпросмотр, переполнение и пробная печать (B2-09)
fields_router.include_router(preview_router.router)

_PERM = "conferences.manage"
_BASE = "/{conference_id}/templates"


@fields_router.get(
    "/{conference_id}/template-fields",
    operation_id="templates_fields",
    summary="Поля, доступные в шаблоне",
    description=(
        "Разрешение: `conferences.manage`. Что можно поставить в `elements[].field`: "
        "стандартные поля участника (`standard`), их английские версии (`english`), "
        "дополнительные поля конференции из загруженного файла (`extra`, ключ "
        "`extra.<ключ>`) и особые значения (`special`: `full_name`, `qr`, `text`). "
        "Порядок: standard, english, extra, special."
    ),
    response_model=list[TemplateFieldOut],
    dependencies=staff(_PERM),
    responses=err(401, 403, (404, "`conference_not_found`: конференции нет")),
)
async def templates_fields(
    conference_id: int, session: AsyncSession = Depends(get_session)
) -> list[TemplateFieldOut]:
    return await fields.list_template_fields(session, conference_id)


_TPL_404 = (404, "`conference_not_found`: конференции нет; `template_not_found`: шаблона нет")
_KINDS = (
    "Виды: `front`/`back` — лицевая и оборотная сторона (PR-04), `changed`/`changed_back` — "
    "для участников с пометкой «Данные изменены» (ER-02). Элементы — в мм от левого верхнего "
    "угла, целиком внутри наклейки, иначе `422`, ключ ошибки `elements.<индекс>`. Элемент "
    "ближе `RS_TEMPLATE_SAFE_MARGIN_MM` (3 мм) к краю — предупреждение в `warnings`, "
    "сохранение проходит."
)


def _margin(request: Request) -> float:
    settings: Settings = request.app.state.settings
    return settings.template_safe_margin_mm


@fields_router.get(
    _BASE,
    operation_id="templates_list",
    summary="Шаблоны конференции",
    description="Разрешение: `conferences.manage`. По возрастанию `id`.",
    response_model=Page[TemplateOut],
    dependencies=staff(_PERM),
    responses=err(401, 403, (404, "`conference_not_found`: конференции нет")),
)
async def templates_list(
    request: Request,
    conference_id: int,
    limit: Limit = 50,
    offset: Offset = 0,
    session: AsyncSession = Depends(get_session),
) -> Page[TemplateOut]:
    rows, total = await service.list_templates(session, conference_id, limit, offset)
    margin = _margin(request)
    return Page[TemplateOut](items=[service.template_out(t, margin) for t in rows], total=total)


@fields_router.post(
    _BASE,
    operation_id="templates_create",
    summary="Создать шаблон",
    description="Разрешение: `conferences.manage`. " + _KINDS,
    status_code=201,
    response_model=TemplateOut,
    dependencies=staff(_PERM, write=True),
    responses=err(401, 403, (404, "`conference_not_found`: конференции нет"), 422),
)
async def templates_create(
    request: Request,
    conference_id: int,
    body: TemplateIn,
    session: AsyncSession = Depends(get_session),
) -> TemplateOut:
    tpl = await service.create_template(session, conference_id, body)
    return service.template_out(tpl, _margin(request))


@fields_router.get(
    _BASE + "/{template_id}",
    operation_id="templates_get",
    summary="Шаблон",
    description="Разрешение: `conferences.manage`.",
    response_model=TemplateOut,
    dependencies=staff(_PERM),
    responses=err(401, 403, _TPL_404),
)
async def templates_get(
    request: Request,
    conference_id: int,
    template_id: int,
    session: AsyncSession = Depends(get_session),
) -> TemplateOut:
    tpl = await service.get_template(session, conference_id, template_id)
    return service.template_out(tpl, _margin(request))


@fields_router.put(
    _BASE + "/{template_id}",
    operation_id="templates_update",
    summary="Сохранить шаблон",
    description=(
        "Разрешение: `conferences.manage`. Полная замена; `version` растёт, изменения "
        "применяются со следующей печати. В ответе поля шаблона и `overflow` — участники, "
        "которые не помещаются даже минимальным кеглем (PR-03); тот же список отдаёт "
        "`GET .../overflow`. " + _KINDS
    ),
    response_model=TemplateSaveOut,
    dependencies=staff(_PERM, write=True),
    responses=err(401, 403, _TPL_404, 422),
)
async def templates_update(
    request: Request,
    conference_id: int,
    template_id: int,
    body: TemplateIn,
    session: AsyncSession = Depends(get_session),
) -> TemplateSaveOut:
    tpl = await service.update_template(session, conference_id, template_id, body)
    out = service.template_out(tpl, _margin(request))
    overflow = await preview.spec_overflow(session, conference_id, out)
    return TemplateSaveOut(**out.model_dump(), overflow=overflow)


@fields_router.get(
    _BASE + "/{template_id}/photocraft",
    operation_id="templates_photocraft_workbench",
    summary="Получить макет для PhotoCraft",
    description=(
        "Разрешение: `conferences.manage`. OpenRaster `.ora`: подложка, рамка наклейки, "
        "по слою на каждый элемент (`@el:<номер>`) и палитра свободных полей, QR и фото "
        "справа от рамки. Веб-интерфейс загружает его во встроенный PhotoCraft автоматически; "
        "файл также можно открыть в PhotoCraft вручную, сохранить PSD и применить через "
        "`POST .../photocraft`. Слои вне рамки и скрытые слои в шаблон не попадут."
    ),
    response_class=Response,
    responses={
        200: {
            "description": "Макет наклейки для PhotoCraft",
            "content": {"image/openraster": {"schema": {"type": "string", "format": "binary"}}},
        },
        **err(401, 403, _TPL_404),
    },
    dependencies=staff(_PERM),
)
async def templates_photocraft_workbench(
    conference_id: int,
    template_id: int,
    session: AsyncSession = Depends(get_session),
) -> Response:
    data = await service.photocraft_workbench(session, conference_id, template_id)
    return Response(
        content=data,
        media_type="image/openraster",
        headers={
            "Content-Disposition": f'attachment; filename="regsys-template-{template_id}.ora"',
            "Cache-Control": "no-store",
        },
    )


@fields_router.post(
    _BASE + "/{template_id}/photocraft",
    operation_id="templates_apply_photocraft",
    summary="Применить макет из PhotoCraft",
    description=(
        "Разрешение: `conferences.manage`. multipart/form-data, поле `file` — PSD, сохранённый "
        "в PhotoCraft (Ctrl+S), до 10 МБ; встроенный редактор отправляет его сюда автоматически. "
        "Размер холста должен совпадать с выданным `.ora`. "
        "Видимые слои внутри рамки: `@el:<номер>` обновляют геометрию и кегли существующих "
        "элементов (стиль сохраняется), `@add:field:<ключ>` добавляют поле, `@add:qr` и "
        "`@add:photo` — QR/фото, текстовый слой инструмента T становится постоянным текстом. "
        "Слои вне рамки и скрытые удаляются из шаблона; фон и подсказки (`__…`) не учитываются. "
        "`422 photocraft_invalid` — не PSD, другой размер холста, неизвестный слой внутри рамки; "
        "`413 photocraft_too_large` — файл больше 10 МБ. Ответ — как у сохранения шаблона: "
        "`version` выросла, в `overflow` участники, которые не помещаются."
    ),
    response_model=TemplateSaveOut,
    dependencies=staff(_PERM, write=True),
    responses=err(
        401,
        403,
        _TPL_404,
        (413, "`photocraft_too_large`: файл больше 10 МБ"),
        (
            422,
            "`photocraft_invalid`: не PSD, другой размер холста, неизвестный слой внутри рамки "
            "или слишком много элементов",
        ),
    ),
)
async def templates_apply_photocraft(
    request: Request,
    conference_id: int,
    template_id: int,
    session: AsyncSession = Depends(get_session),
    file: UploadFile = File(description="PSD из PhotoCraft"),
) -> TemplateSaveOut:
    data = await file.read(photocraft.MAX_IMPORT_BYTES + 1)
    if len(data) > photocraft.MAX_IMPORT_BYTES:
        limit_mb = photocraft.MAX_IMPORT_BYTES // (1024 * 1024)
        raise AppError(
            "photocraft_too_large",
            f"Файл из PhotoCraft больше {limit_mb} МБ. Уменьшите холст или число слоёв.",
            413,
        )
    tpl = await service.apply_photocraft(session, conference_id, template_id, data)
    out = service.template_out(tpl, _margin(request))
    overflow = await preview.spec_overflow(session, conference_id, out)
    return TemplateSaveOut(**out.model_dump(), overflow=overflow)


@fields_router.delete(
    _BASE + "/{template_id}",
    operation_id="templates_delete",
    summary="Удалить шаблон",
    description=(
        "Разрешение: `conferences.manage`. Шаблон, привязанный к конференции (`front_template_id` "
        "и др.), удалить нельзя: `409 template_in_use`, `details.conference_id`; сначала "
        "отвяжите его."
    ),
    status_code=204,
    response_class=Response,
    dependencies=staff(_PERM, write=True),
    responses=err(
        401,
        403,
        _TPL_404,
        (409, "`template_in_use`: шаблон привязан к конференции, сначала отвяжите его"),
    ),
)
async def templates_delete(
    conference_id: int, template_id: int, session: AsyncSession = Depends(get_session)
) -> Response:
    await service.delete_template(session, conference_id, template_id)
    return Response(status_code=204)


@fields_router.post(
    _BASE + "/{template_id}/copy-to/{target_conference_id}",
    operation_id="templates_copy_to",
    summary="Скопировать шаблон в другую конференцию",
    description=(
        "Разрешение: `conferences.manage`. Копия с теми же настройками и `version = 1` в "
        "конференции `target_conference_id` (PR-01). Нет целевой конференции — "
        "`404 conference_not_found`."
    ),
    status_code=201,
    response_model=TemplateOut,
    dependencies=staff(_PERM, write=True),
    responses=err(401, 403, _TPL_404),
)
async def templates_copy_to(
    request: Request,
    conference_id: int,
    template_id: int,
    target_conference_id: int,
    session: AsyncSession = Depends(get_session),
) -> TemplateOut:
    copy = await service.copy_template(session, conference_id, template_id, target_conference_id)
    return service.template_out(copy, _margin(request))


@fields_router.post(
    _BASE + "/{template_id}/resize",
    operation_id="templates_resize",
    summary="Изменить размер наклейки",
    description=(
        "Разрешение: `conferences.manage`. Новый размер ленты; все элементы пропорционально "
        "масштабируются, кегли — по меньшему из коэффициентов, не меньше 6 pt (PR-05). "
        "`version` растёт, терминалы печатают по новому размеру со следующей наклейки."
    ),
    response_model=TemplateOut,
    dependencies=staff(_PERM, write=True),
    responses=err(401, 403, _TPL_404, 422),
)
async def templates_resize(
    request: Request,
    conference_id: int,
    template_id: int,
    body: ResizeIn,
    session: AsyncSession = Depends(get_session),
) -> TemplateOut:
    tpl = await service.resize_template(session, conference_id, template_id, body)
    return service.template_out(tpl, _margin(request))

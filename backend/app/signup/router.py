from typing import Annotated

from fastapi import APIRouter, Depends, File, Header, Request, Response, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.common import err
from app.api.deps import staff
from app.badges.ratelimit import PublicRateLimiter
from app.core.db import get_session
from app.core.errors import AppError
from app.models.conference import Conference
from app.signup import service
from app.signup.schemas import (
    SignupConferenceOut,
    SignupIn,
    SignupOut,
    SignupPhotoOut,
    SignupSettings,
    SignupSettingsUpdate,
)

router = APIRouter()
_CLOSED = (404, "Запись закрыта или конференция не найдена")


def _limit(limiter: PublicRateLimiter, key: str) -> None:
    if limiter.hit(key) is not None:
        raise AppError("signup_rate_limited", "Слишком много попыток. Попробуйте позже.", 429)


@router.get(
    "/public/signup/{conference_id}",
    tags=["signup"],
    operation_id="signup_info",
    responses=err(_CLOSED),
)
async def signup_info(
    conference_id: int, request: Request, session: AsyncSession = Depends(get_session)
) -> SignupConferenceOut:
    return await service.conference_info(session, conference_id, request.app.state.settings)


@router.post(
    "/public/signup/{conference_id}",
    tags=["signup"],
    operation_id="signup_create",
    responses=err(_CLOSED, (409, "Заявка не создана"), (429, "Слишком много попыток")),
)
async def signup_create(
    conference_id: int,
    body: SignupIn,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session),
) -> SignupOut:
    state = request.app.state
    _limit(state.signup_ip_limiter, request.client.host if request.client else "unknown")
    _limit(state.signup_email_limiter, body.email)
    _limit(state.signup_daily_limiter, str(conference_id))
    response.headers["Cache-Control"] = "no-store"
    return await service.create_signup(session, conference_id, body, state.settings)


@router.post(
    "/public/signup/{conference_id}/photo",
    tags=["signup"],
    operation_id="signup_photo",
    summary="Загрузить фото участника после онлайн-записи",
    description=(
        "Секрет заявки передаётся в заголовке `X-Signup-Token` (его возвращает "
        "`POST /api/public/signup/{conference_id}`). multipart/form-data, поле `file` — JPEG, "
        "PNG или WebP до `RS_PHOTO_MAX_MB`. Фото привязывается к созданному участнику и "
        "будет использовано на бейдже, если в шаблоне есть элемент типа `photo`."
    ),
    responses=err(
        _CLOSED,
        (404, "`signup_not_found`: заявка не найдена"),
        (413, "`photo_too_large`: файл больше допустимого размера"),
        (422, "`invalid_photo`: файл не является подходящим изображением"),
    ),
)
async def signup_photo(
    conference_id: int,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session),
    file: UploadFile = File(description="Фото: JPEG, PNG или WebP"),
    x_signup_token: Annotated[str | None, Header(alias="X-Signup-Token")] = None,
) -> SignupPhotoOut:
    state = request.app.state
    settings = state.settings
    limit = settings.photo_max_mb * 1024 * 1024
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise AppError(
            "photo_too_large",
            f"Фото больше {settings.photo_max_mb} МБ. Выберите файл меньшего размера.",
            413,
        )
    response.headers["Cache-Control"] = "no-store"
    return await service.upload_photo(session, conference_id, x_signup_token, data, settings)


@router.get(
    "/admin/conferences/{conference_id}/signup",
    tags=["admin: conferences"],
    operation_id="signup_settings_get",
    dependencies=staff("conferences.manage"),
    responses=err(401, 403, 404),
)
async def signup_settings_get(
    conference_id: int, request: Request, session: AsyncSession = Depends(get_session)
) -> SignupSettings:
    conference = await session.get(Conference, conference_id)
    if conference is None:
        raise AppError("conference_not_found", "Конференция не найдена", 404)
    return SignupSettings(
        enabled=conference.signup_enabled,
        consent_text=service.consent_text_for(conference, request.app.state.settings),
    )


@router.put(
    "/admin/conferences/{conference_id}/signup",
    tags=["admin: conferences"],
    operation_id="signup_settings_put",
    dependencies=staff("conferences.manage", write=True),
    responses=err(401, 403, 404, (409, "Текст согласия на обработку данных не настроен")),
)
async def signup_settings_put(
    conference_id: int,
    body: SignupSettingsUpdate,
    request: Request,
    session: AsyncSession = Depends(get_session),
) -> SignupSettings:
    conference = await session.get(Conference, conference_id, with_for_update=True)
    if conference is None:
        raise AppError("conference_not_found", "Конференция не найдена", 404)
    if body.consent_text is not None:
        conference.signup_consent_text = body.consent_text
    consent_text = service.consent_text_for(conference, request.app.state.settings)
    if body.enabled and consent_text is None:
        raise AppError(
            "signup_not_configured",
            "Укажите текст согласия на обработку персональных данных в настройках онлайн-записи",
            409,
        )
    conference.signup_enabled = body.enabled
    await session.commit()
    return SignupSettings(enabled=body.enabled, consent_text=consent_text)

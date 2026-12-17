"""Загрузка фото участника через интерфейс (регистрация и карточка участника).

Файл проверяется и пересохраняется тем же конвейером, что и фото из импорта: JPEG без
метаданных, ограничение по пикселям и длинной стороне, атомарная запись в `photo_dir`.
"""

import asyncio

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.eventlog.notify import notify_participant_updated
from app.imports.photo_image import PhotoImageError, normalize_photo
from app.imports.photo_store import store_photo
from app.models.participant import Participant

PHOTO_ERROR_MESSAGES: dict[str, str] = {
    "too_many_pixels": "Слишком большое изображение. Выберите фото меньшего размера.",
    "not_image": "Файл не является изображением.",
    "unsupported_format": "Поддерживаются фото в формате JPEG, PNG или WebP.",
    "broken": "Не удалось открыть изображение. Выберите другой файл.",
}


def photo_invalid(reason: str) -> AppError:
    return AppError(
        "invalid_photo",
        PHOTO_ERROR_MESSAGES.get(reason, "Не удалось обработать фото. Выберите другой файл."),
        422,
        {"reason": reason},
    )


async def normalize_upload(data: bytes, settings: Settings) -> bytes:
    """Проверить загруженный файл и вернуть очищенный JPEG; ошибки — `invalid_photo` 422."""
    try:
        return await asyncio.to_thread(
            normalize_photo,
            data,
            max_pixels=settings.photo_max_pixels,
            max_side_px=settings.photo_max_side_px,
            quality=settings.photo_jpeg_quality,
        )
    except PhotoImageError as exc:
        raise photo_invalid(exc.reason) from None


async def store_and_attach_photo(
    session: AsyncSession, settings: Settings, participant: Participant, jpeg: bytes
) -> None:
    """Записать JPEG в каталог фото, привязать к участнику и уведомить панель. Коммитит."""
    path, sha = await asyncio.to_thread(
        store_photo, settings.photo_dir, participant.conference_id, participant.id, jpeg
    )
    participant.photo_path = path
    participant.photo_sha256 = sha
    await notify_participant_updated(session, participant.id, participant.conference_id)
    await session.commit()


async def attach_uploaded_photo(
    session: AsyncSession, settings: Settings, participant: Participant, data: bytes
) -> None:
    """Проверить загруженный файл и сохранить его участнику."""
    jpeg = await normalize_upload(data, settings)
    await store_and_attach_photo(session, settings, participant, jpeg)

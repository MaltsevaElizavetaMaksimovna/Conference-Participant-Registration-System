"""Загрузка фото участника (регистрация и карточка) и печать фото на наклейке."""

import io
from base64 import b64decode
from pathlib import Path
from uuid import uuid4

import httpx
from PIL import Image
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.badges.render.data import LabelData, label_data
from app.badges.render.label import render_label, to_png
from app.core.config import Settings
from app.models.conference import LabelTemplate
from app.models.participant import Participant
from app.models.signup import ParticipantSignup
from app.templates.preview import preview_png
from app.templates.service import template_spec
from tests.registration_helpers import make_conference, make_participant


def _image_bytes(
    size: tuple[int, int] = (240, 320), color: tuple[int, int, int] = (30, 60, 90)
) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, color).save(out, format="PNG")
    return out.getvalue()


def _jpeg_bytes() -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (64, 48), (200, 30, 30)).save(out, format="JPEG")
    return out.getvalue()


async def test_participant_photo_upload_and_replace(
    admin_client: httpx.AsyncClient,
    db: AsyncSession,
    settings: Settings,
    tmp_path: Path,
) -> None:
    settings.photo_dir = tmp_path
    conference = await make_conference(db)
    participant = await make_participant(db, conference)
    user = Participant(
        conference_id=conference.id,
        last_name="Петров",
        first_name="Иван",
        search_norm="петров иван",
    )
    db.add(user)
    await db.commit()

    response = await admin_client.post(
        f"/api/participants/{participant.id}/photo",
        files={"file": ("photo.png", _image_bytes(), "image/png")},
    )
    assert response.status_code == 200, response.text
    card = response.json()
    first_url = card["photo_url"]

    await db.refresh(participant)
    assert participant.photo_path is not None
    # Версия URL — хэш содержимого: после замены фото адрес изменится.
    assert first_url == (
        f"/api/participants/{participant.id}/photo?v={participant.photo_sha256[:16]}"
    )
    stored = tmp_path / participant.photo_path
    assert stored.is_file()
    with Image.open(stored) as img:
        assert img.format == "JPEG"

    first = await admin_client.get(first_url)
    assert first.status_code == 200
    assert first.headers["content-type"] == "image/jpeg"
    assert first.content.startswith(b"\xff\xd8")

    # Повторная загрузка заменяет файл и обновляет ссылку в карточке.
    second = await admin_client.post(
        f"/api/participants/{participant.id}/photo",
        files={"file": ("other.jpg", _jpeg_bytes(), "image/jpeg")},
    )
    assert second.status_code == 200, second.text
    second_card = second.json()
    # Новый URL с версией: браузер не отдаст старое фото из кэша.
    assert second_card["photo_url"] != first_url
    assert second_card["photo_url"].startswith(f"/api/participants/{participant.id}/photo?v=")
    await db.refresh(participant)
    assert participant.photo_path is not None
    assert (tmp_path / participant.photo_path).is_file()
    assert participant.photo_path != stored.relative_to(tmp_path).as_posix()


async def test_participant_photo_upload_rejects_bad_file_and_over_limit(
    admin_client: httpx.AsyncClient,
    db: AsyncSession,
    settings: Settings,
    tmp_path: Path,
) -> None:
    settings.photo_dir = tmp_path
    conference = await make_conference(db)
    participant = await make_participant(db, conference)
    bad = await admin_client.post(
        f"/api/participants/{participant.id}/photo",
        files={"file": ("note.txt", b"not an image", "text/plain")},
    )
    assert bad.status_code == 422
    assert bad.json()["code"] == "invalid_photo"

    settings.photo_max_mb = 0
    too_large = await admin_client.post(
        f"/api/participants/{participant.id}/photo",
        files={"file": ("photo.jpg", _jpeg_bytes(), "image/jpeg")},
    )
    assert too_large.status_code == 413
    assert too_large.json()["code"] == "photo_too_large"
    await db.refresh(participant)
    assert participant.photo_path is None


async def test_signup_photo_upload_by_invitation_token(
    admin_client: httpx.AsyncClient,
    db: AsyncSession,
    settings: Settings,
    tmp_path: Path,
) -> None:
    settings.photo_dir = tmp_path
    settings.signup_smtp_host = ""
    settings.signup_smtp_user = ""
    settings.signup_mail_from = ""
    settings.signup_consent_text = ""
    conference = await make_conference(db)
    conference.signup_enabled = True
    conference.signup_consent_text = "Согласие на обработку данных"
    await db.commit()
    url = f"/api/public/signup/{conference.id}"
    info = await admin_client.get(url)
    assert info.status_code == 200, info.text
    form = {
        "request_id": str(uuid4()),
        "last_name": "Иванова",
        "first_name": "Анна",
        "email": "anna@example.test",
        "consent": True,
        "consent_revision": info.json()["consent_revision"],
    }
    created = await admin_client.post(url, json=form)
    assert created.status_code == 200, created.text
    token = created.json()["photo_upload_token"]
    assert token

    denied = await admin_client.post(
        f"{url}/photo",
        headers={"X-Signup-Token": "wrong-token"},
        files={"file": ("photo.png", _image_bytes(), "image/png")},
    )
    assert denied.status_code == 404

    uploaded = await admin_client.post(
        f"{url}/photo",
        headers={"X-Signup-Token": token},
        files={"file": ("photo.png", _image_bytes(), "image/png")},
    )
    assert uploaded.status_code == 200, uploaded.text
    assert uploaded.json() == {"photo_uploaded": True}

    signup = await db.scalar(select(ParticipantSignup))
    assert signup is not None
    participant = await db.get(Participant, signup.participant_id)
    assert participant is not None
    assert participant.photo_path is not None
    assert (tmp_path / participant.photo_path).is_file()
    # QR-приглашение по-прежнему декодируется (ответ create не сломан).
    assert b64decode(created.json()["qr_png_base64"]).startswith(b"\x89PNG")


async def test_photo_rendered_on_label(
    admin_client: httpx.AsyncClient,
    db: AsyncSession,
    settings: Settings,
    tmp_path: Path,
) -> None:
    settings.photo_dir = tmp_path
    conference = await make_conference(db)
    participant = await make_participant(db, conference)
    uploaded = await admin_client.post(
        f"/api/participants/{participant.id}/photo",
        files={"file": ("photo.png", _image_bytes((240, 320), (0, 0, 0)), "image/png")},
    )
    assert uploaded.status_code == 200
    await db.refresh(participant)
    assert participant.photo_path
    photo_file = tmp_path / participant.photo_path

    # Прямой рендер: фото заполняет рамку, без фото рамка остаётся пустой.
    template = LabelTemplate(
        conference_id=conference.id,
        name="С фото",
        kind="front",
        width_mm=60,
        height_mm=40,
        gap_mm=2,
        elements=[
            {
                "type": "photo",
                "x_mm": 4,
                "y_mm": 4,
                "w_mm": 30,
                "h_mm": 30,
                "font_size": 14,
                "min_font_size": 8,
                "max_lines": 1,
                "align": "left",
                "bold": False,
            }
        ],
    )
    db.add(template)
    await db.commit()

    with_photo = await preview_png(db, settings, conference.id, template.id, participant.id)
    data_with = label_data(participant, None, photo_path=photo_file)
    assert data_with.photo_path == photo_file
    spec = template_spec(template)
    direct = to_png(render_label(spec, data_with).image)
    assert with_photo == direct
    with Image.open(io.BytesIO(with_photo)) as img:
        assert img.convert("L").getextrema() == (0, 255)

    no_photo = to_png(render_label(spec, LabelData()).image)
    with Image.open(io.BytesIO(no_photo)) as img:
        assert img.convert("L").getextrema() == (255, 255)

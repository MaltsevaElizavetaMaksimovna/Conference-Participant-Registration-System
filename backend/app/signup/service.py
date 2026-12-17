from base64 import b64encode
from hashlib import sha256

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.models.conference import Conference
from app.models.participant import Participant
from app.models.signup import MailStatus, ParticipantSignup
from app.participants.photo_upload import attach_uploaded_photo
from app.participants.service import compute_search_norm
from app.signup.invitation import invitation_png, new_token
from app.signup.schemas import SignupConferenceOut, SignupIn, SignupOut, SignupPhotoOut


def consent_text_for(conference: Conference, settings: Settings) -> str | None:
    fallback = settings.signup_consent_text
    return conference.signup_consent_text or (fallback if fallback.strip() else None)


async def conference_info(
    session: AsyncSession, conference_id: int, settings: Settings
) -> SignupConferenceOut:
    conference = await session.get(Conference, conference_id)
    if conference is None or not conference.signup_enabled:
        raise _closed()
    consent_text = consent_text_for(conference, settings)
    if consent_text is None:
        raise _closed()
    return SignupConferenceOut(
        title=conference.title,
        date_from=conference.date_from,
        date_to=conference.date_to,
        venue=conference.venue,
        consent_text=consent_text,
        consent_revision=_consent_revision(consent_text),
    )


async def create_signup(
    session: AsyncSession, conference_id: int, body: SignupIn, settings: Settings
) -> SignupOut:
    digest = sha256(body.model_dump_json().encode()).hexdigest()
    previous = await _retry(session, conference_id, body, digest)
    if previous is not None:
        return previous

    conference = await session.get(Conference, conference_id, with_for_update={"read": True})
    if conference is None or not conference.signup_enabled:
        raise _closed()
    consent_text = consent_text_for(conference, settings)
    if consent_text is None:
        raise _closed()
    if body.consent_revision != _consent_revision(consent_text):
        raise AppError(
            "signup_consent_changed",
            "Текст согласия изменился. Обновите страницу и прочитайте его перед отправкой.",
            409,
        )

    mail_status: MailStatus = "pending" if settings.signup_mail_ready else "skipped"
    async with session.begin_nested() as savepoint:
        participant = Participant(
            conference_id=conference_id,
            last_name=body.last_name,
            first_name=body.first_name,
            middle_name=body.middle_name,
            organization=body.organization,
            position=body.position,
            last_name_en=body.last_name_en,
            first_name_en=body.first_name_en,
            middle_name_en=body.middle_name_en,
            organization_en=body.organization_en,
            position_en=body.position_en,
            search_norm=compute_search_norm(body.last_name, body.first_name, body.middle_name),
        )
        session.add(participant)
        await session.flush()
        token = new_token()
        inserted = await session.scalar(
            insert(ParticipantSignup)
            .values(
                participant_id=participant.id,
                conference_id=conference_id,
                email=body.email,
                request_id=body.request_id,
                request_digest=digest,
                token=token,
                consent_text=consent_text,
                mail_status=mail_status,
            )
            .on_conflict_do_nothing()
            .returning(ParticipantSignup.participant_id)
        )
        if inserted is None:
            await savepoint.rollback()

    if inserted is None:
        previous = await _retry(session, conference_id, body, digest)
        if previous is not None:
            return previous
        raise _duplicate()

    await session.commit()
    return SignupOut(
        qr_png_base64=_encode_qr(token), mail_status=mail_status, photo_upload_token=token
    )


async def _retry(
    session: AsyncSession, conference_id: int, body: SignupIn, digest: str
) -> SignupOut | None:
    existing = await session.scalar(
        select(ParticipantSignup).where(
            ParticipantSignup.conference_id == conference_id,
            ParticipantSignup.request_id == body.request_id,
        )
    )
    if existing is None:
        return None
    if existing.request_digest != digest:
        raise _duplicate()
    return SignupOut(
        qr_png_base64=_encode_qr(existing.token),
        mail_status=existing.mail_status,
        photo_upload_token=existing.token,
    )


async def upload_photo(
    session: AsyncSession,
    conference_id: int,
    token: str | None,
    data: bytes,
    settings: Settings,
) -> SignupPhotoOut:
    """Загрузить фото по секрету заявки (он же код приглашения из QR)."""
    signup = None
    if token:
        signup = await session.scalar(
            select(ParticipantSignup).where(
                ParticipantSignup.conference_id == conference_id,
                ParticipantSignup.token == token,
            )
        )
    if signup is None:
        raise AppError("signup_not_found", "Заявка не найдена", 404)
    participant = await session.get(Participant, signup.participant_id)
    if participant is None or participant.conference_id != conference_id:
        raise AppError("signup_not_found", "Заявка не найдена", 404)
    await attach_uploaded_photo(session, settings, participant, data)
    return SignupPhotoOut()


def _encode_qr(token: str) -> str:
    return b64encode(invitation_png(token)).decode("ascii")


def _consent_revision(consent_text: str) -> str:
    return sha256(consent_text.encode()).hexdigest()


def _closed() -> AppError:
    return AppError("signup_closed", "Запись на эту конференцию закрыта", 404)


def _duplicate() -> AppError:
    return AppError(
        "signup_duplicate",
        "Не удалось создать заявку. Если вы уже записались, используйте полученный QR-код.",
        409,
    )

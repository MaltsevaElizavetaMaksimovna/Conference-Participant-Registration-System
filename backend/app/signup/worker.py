import asyncio
import logging
import smtplib
from contextlib import suppress
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.models.conference import Conference
from app.models.signup import ParticipantSignup
from app.signup.mail import build_message, send_message

log = logging.getLogger(__name__)
_RETRY_DELAYS = (60, 300, 900, 3600, 14400)


class SignupMailWorker:
    def __init__(self, sessions: async_sessionmaker[AsyncSession], settings: Settings) -> None:
        self.sessions = sessions
        self.settings = settings
        self.stopping = asyncio.Event()
        self.task: asyncio.Task[None] | None = None

    def start(self) -> None:
        if self.settings.signup_mail_ready and self.task is None:
            self.stopping.clear()
            self.task = asyncio.create_task(self.run())

    async def stop(self) -> None:
        if self.task is not None:
            self.stopping.set()
            await self.task
            self.task = None

    async def run(self) -> None:
        while not self.stopping.is_set():
            try:
                if await self.deliver_one():
                    continue
            except SQLAlchemyError:
                log.warning("Не удалось обновить очередь приглашений")
            except Exception:
                # Ошибка одного письма не должна навсегда останавливать очередь.
                log.exception("Не удалось обработать очередь приглашений")
            with suppress(TimeoutError):
                await asyncio.wait_for(self.stopping.wait(), timeout=3)

    async def deliver_one(self) -> bool:
        async with self.sessions() as session, session.begin():
            # Блокируем только письмо, чтобы другой процесс не отправлял его одновременно.
            statement = (
                select(ParticipantSignup, Conference)
                .join(Conference, Conference.id == ParticipantSignup.conference_id)
                .where(
                    ParticipantSignup.mail_status == "pending",
                    ParticipantSignup.mail_next_at <= func.statement_timestamp(),
                )
                .order_by(ParticipantSignup.mail_next_at, ParticipantSignup.participant_id)
                .limit(1)
                .with_for_update(of=ParticipantSignup, skip_locked=True)
            )
            result = (await session.execute(statement)).first()
            if result is None:
                return False
            signup, conference = result
            try:
                message = build_message(
                    self.settings.signup_mail_from, signup.email, conference, signup.token
                )
                await asyncio.to_thread(send_message, self.settings, message)
            except (OSError, smtplib.SMTPException, ValueError) as error:
                signup.mail_attempts += 1
                log.warning(
                    "Отправка приглашения не удалась (участник %s, попытка %s, %s: %s)",
                    signup.participant_id,
                    signup.mail_attempts,
                    type(error).__name__,
                    error,
                )
                if signup.mail_attempts > len(_RETRY_DELAYS):
                    signup.mail_status = "failed"
                else:
                    delay = _RETRY_DELAYS[signup.mail_attempts - 1]
                    signup.mail_next_at = datetime.now(UTC) + timedelta(seconds=delay)
            else:
                signup.mail_status = "accepted"
            return True

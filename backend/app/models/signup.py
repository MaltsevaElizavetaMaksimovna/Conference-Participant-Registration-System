"""Онлайн-заявка и очередь отправки её единственного письма."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from sqlalchemy import Index, Text, UniqueConstraint, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.models.base import ZERO, created_at, fk

MailStatus = Literal["pending", "accepted", "failed", "skipped"]


class ParticipantSignup(Base):
    __tablename__ = "participant_signup"
    __table_args__ = (
        UniqueConstraint("conference_id", "email", name="uq_signup_conference_email"),
        UniqueConstraint("conference_id", "request_id", name="uq_signup_conference_request"),
        Index(
            "ix_signup_pending_mail",
            "mail_next_at",
            postgresql_where=text("mail_status = 'pending'"),
        ),
    )

    participant_id: Mapped[int] = fk("participant.id", primary_key=True, ondelete="CASCADE")
    conference_id: Mapped[int] = fk("conference.id")
    email: Mapped[str]
    request_id: Mapped[UUID]
    request_digest: Mapped[str]
    token: Mapped[str] = mapped_column(unique=True)
    consent_text: Mapped[str]
    created_at: Mapped[datetime] = created_at()
    mail_status: Mapped[MailStatus] = mapped_column(Text, server_default=text("'pending'"))
    mail_attempts: Mapped[int] = mapped_column(server_default=ZERO)
    mail_next_at: Mapped[datetime] = mapped_column(server_default=func.now())

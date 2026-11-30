"""Заявки терминалов на подключение (pairing с подтверждением администратора)."""

from datetime import datetime

from sqlalchemy import Index, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.core.enums import TerminalPairingStatus
from app.models.base import created_at, fk, in_check, pk


class TerminalPairing(Base):
    """Заявка терминала: код конференции + имя + секрет, затем подтверждение админом.

    Секрет генерирует терминал и хранит у себя; в БД только sha256. Токен терминала
    выводится из секрета при выдаче (`app.terminals.pairing`), поэтому открытый токен
    в базе не хранится.
    """

    __tablename__ = "terminal_pairing"
    __table_args__ = (
        in_check("status", TerminalPairingStatus, "status"),
        Index("ix_terminal_pairing_conference_status", "conference_id", "status", "created_at"),
        Index("ix_terminal_pairing_expires_at", "expires_at"),
    )

    id: Mapped[int] = pk()
    conference_id: Mapped[int] = fk("conference.id")
    # Заполняется при подтверждении
    terminal_id: Mapped[int | None] = fk("terminal.id", nullable=True)
    printer_id: Mapped[int | None] = fk("printer.id", nullable=True)
    requested_name: Mapped[str]
    secret_hash: Mapped[str]
    status: Mapped[str] = mapped_column(server_default=text("'pending'"))
    ip: Mapped[str | None]
    user_agent: Mapped[str | None]
    created_at: Mapped[datetime] = created_at()
    expires_at: Mapped[datetime]
    approved_at: Mapped[datetime | None]
    approved_by_user_id: Mapped[int | None] = fk("staff_user.id", nullable=True)
    claimed_at: Mapped[datetime | None]

"""Подключение терминалов по короткому коду конференции (pairing).

Терминал присылает код конференции, имя и свой секрет. Заявка ждёт подтверждения
администратора; после подтверждения терминал забирает токен, выведенный из хеша секрета и
`RS_SECRET_KEY` (в БД — только хеш токена). Агент печати получает токен принтера в
админке и не использует отдельный код подключения.
"""

import base64
import hashlib
import hmac
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.conferences.service import find_by_pairing_code
from app.core.config import Settings
from app.core.errors import AppError
from app.models.base import utcnow
from app.models.conference import Conference
from app.models.device import Printer, Terminal
from app.models.pairing import TerminalPairing
from app.terminals.tokens import TERMINAL_PREFIX, hash_token

PAIRING_TTL_S = 15 * 60


def _hash_secret(secret: str) -> str:
    return hashlib.sha256(secret.encode("utf-8")).hexdigest()


def _terminal_token(settings: Settings, context: str, request_id: int, proof: str) -> str:
    """Детерминированный токен, который сервер не хранит в открытом виде."""
    digest = hmac.new(
        settings.secret_key.encode("utf-8"),
        f"{context}:{request_id}:{proof}".encode(),
        hashlib.sha256,
    ).digest()
    return f"{TERMINAL_PREFIX}_{base64.urlsafe_b64encode(digest).rstrip(b'=').decode()}"


def _not_found() -> AppError:
    return AppError("pairing_not_found", "Заявка не найдена", 404)


def _invalid_code() -> AppError:
    return AppError("pairing_code_invalid", "Код подключения не подходит", 404)


def _expired() -> AppError:
    return AppError("pairing_expired", "Срок действия заявки истёк", 410)


# --------------------------------------------------------------------- терминал


async def claim(
    session: AsyncSession,
    *,
    code: str,
    name: str,
    secret: str,
    ip: str | None,
    user_agent: str | None,
    secret_key: str | None = None,
) -> TerminalPairing:
    """Создать заявку по коду конференции. Код проверяется по хешу."""
    conference = await find_by_pairing_code(session, code, secret_key)
    if conference is None:
        raise _invalid_code()
    now = datetime.now(UTC)
    pairing = TerminalPairing(
        conference_id=conference.id,
        requested_name=name.strip(),
        secret_hash=_hash_secret(secret),
        status="pending",
        ip=ip,
        user_agent=(user_agent or "")[:500] or None,
        expires_at=now + timedelta(seconds=PAIRING_TTL_S),
    )
    session.add(pairing)
    await session.commit()
    return pairing


async def status(
    session: AsyncSession, settings: Settings, *, request_id: int, secret: str
) -> tuple[TerminalPairing, str | None]:
    """Статус заявки и (если подтверждена) токен терминала. Секрет обязателен."""
    pairing = await session.get(TerminalPairing, request_id, with_for_update=True)
    if pairing is None or not hmac.compare_digest(pairing.secret_hash, _hash_secret(secret)):
        raise _not_found()

    if pairing.status == "pending" and pairing.expires_at <= datetime.now(UTC):
        pairing.status = "expired"
        await session.commit()

    if pairing.status in {"approved", "claimed"}:
        if pairing.terminal_id is None:
            raise _expired()
        terminal = await session.get(Terminal, pairing.terminal_id, with_for_update=True)
        if (
            terminal is None
            or not terminal.is_enabled
            or terminal.token_hash is None
            or pairing.expires_at <= datetime.now(UTC)
        ):
            raise _expired()
        token = _terminal_token(settings, "terminal-pairing-v2", pairing.id, pairing.secret_hash)
        if pairing.status == "claimed" and not hmac.compare_digest(
            terminal.token_hash, hash_token(token)
        ):
            # Заявки, получившие токен до обновления, используют прежний формат.
            token = _terminal_token(settings, "terminal-pairing", pairing.id, secret)
        if not hmac.compare_digest(terminal.token_hash, hash_token(token)):
            raise _expired()
        if pairing.status == "approved":
            pairing.status = "claimed"
            pairing.claimed_at = utcnow()
            await session.commit()
        return pairing, token
    return pairing, None


# ---------------------------------------------------------------------- админ


async def _conference_titles(session: AsyncSession, ids: set[int]) -> dict[int, str]:
    if not ids:
        return {}
    rows = await session.execute(
        select(Conference.id, Conference.title).where(Conference.id.in_(ids))
    )
    return {cid: title for cid, title in rows}


def admin_out(pairing: TerminalPairing, conference_title: str) -> dict[str, object]:
    return {
        "id": pairing.id,
        "conference_id": pairing.conference_id,
        "conference_title": conference_title,
        "requested_name": pairing.requested_name,
        "status": pairing.status,
        "ip": pairing.ip,
        "user_agent": pairing.user_agent,
        "created_at": pairing.created_at,
        "expires_at": pairing.expires_at,
        "terminal_id": pairing.terminal_id,
        "printer_id": pairing.printer_id,
    }


async def list_pairings(
    session: AsyncSession, *, conference_id: int | None, status: str | None, limit: int
) -> list[dict[str, object]]:
    query = select(TerminalPairing).order_by(TerminalPairing.created_at.desc()).limit(limit)
    if conference_id is not None:
        query = query.where(TerminalPairing.conference_id == conference_id)
    if status is not None:
        query = query.where(TerminalPairing.status == status)
    rows = list(await session.scalars(query))
    titles = await _conference_titles(session, {p.conference_id for p in rows})
    return [admin_out(p, titles.get(p.conference_id, "")) for p in rows]


async def _pick_printer(
    session: AsyncSession,
    *,
    printer_id: int | None,
    printer_name: str | None,
    windows_printer_name: str | None,
) -> int | None:
    if printer_id is not None:
        if await session.get(Printer, printer_id) is None:
            raise AppError(
                "printer_not_found",
                "Принтер не найден",
                422,
                {"fields": {"printer_id": "Принтер не найден"}},
            )
        return printer_id
    name = (printer_name or windows_printer_name or "").strip()
    if not name:
        return None
    printer = Printer(name=name, windows_printer_name=(windows_printer_name or None))
    session.add(printer)
    try:
        await session.flush()
    except IntegrityError:
        await session.rollback()
        raise AppError("name_taken", "Принтер с таким названием уже есть", 409) from None
    return printer.id


async def approve(
    session: AsyncSession,
    settings: Settings,
    pairing_id: int,
    *,
    name: str | None,
    terminal_id: int | None,
    printer_id: int | None,
    printer_name: str | None,
    windows_printer_name: str | None,
    user_id: int,
) -> dict[str, object]:
    """Подтвердить заявку: создать/перепривязать терминал и, при желании, принтер."""
    pairing = await session.get(TerminalPairing, pairing_id, with_for_update=True)
    if pairing is None:
        raise _not_found()
    if pairing.status != "pending":
        raise AppError("pairing_already_processed", "Заявка уже обработана", 409)
    if pairing.expires_at <= datetime.now(UTC):
        pairing.status = "expired"
        await session.commit()
        raise _expired()

    printer = await _pick_printer(
        session,
        printer_id=printer_id,
        printer_name=printer_name,
        windows_printer_name=windows_printer_name,
    )
    terminal_name = (name or pairing.requested_name).strip()

    if terminal_id is not None:
        terminal = await session.get(Terminal, terminal_id, with_for_update=True)
        if terminal is None:
            raise AppError("terminal_not_found", "Терминал не найден", 404)
        clash = await session.scalar(
            select(Terminal.id).where(Terminal.name == terminal_name, Terminal.id != terminal_id)
        )
        if clash is not None:
            raise AppError("name_taken", "Терминал с таким названием уже есть", 409)
        terminal.name = terminal_name
        terminal.conference_id = pairing.conference_id
        terminal.printer_id = printer
        terminal.is_enabled = True
    else:
        clash = await session.scalar(select(Terminal.id).where(Terminal.name == terminal_name))
        if clash is not None:
            raise AppError("name_taken", "Терминал с таким названием уже есть", 409)
        terminal = Terminal(
            name=terminal_name,
            conference_id=pairing.conference_id,
            printer_id=printer,
            is_enabled=True,
        )
        session.add(terminal)
        await session.flush()

    if pairing.expires_at <= datetime.now(UTC):
        await session.rollback()
        raise _expired()

    # Только подтверждение устанавливает токен: опрос заявки не может его заменить.
    token = _terminal_token(settings, "terminal-pairing-v2", pairing.id, pairing.secret_hash)
    terminal.token_hash = hash_token(token)
    pairing.terminal_id = terminal.id
    pairing.printer_id = printer
    pairing.status = "approved"
    pairing.approved_at = utcnow()
    pairing.approved_by_user_id = user_id
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise AppError("name_taken", "Такое название уже занято", 409) from None

    title = await session.scalar(
        select(Conference.title).where(Conference.id == pairing.conference_id)
    )
    return admin_out(pairing, title or "")


async def reject(session: AsyncSession, pairing_id: int) -> None:
    pairing = await session.get(TerminalPairing, pairing_id, with_for_update=True)
    if pairing is None:
        raise _not_found()
    if pairing.status != "pending":
        raise AppError("pairing_already_processed", "Заявка уже обработана", 409)
    pairing.status = "rejected"
    await session.commit()


# ------------------------------------------------------------------ мелочи

__all__ = [
    "PAIRING_TTL_S",
    "approve",
    "claim",
    "list_pairings",
    "reject",
    "status",
]

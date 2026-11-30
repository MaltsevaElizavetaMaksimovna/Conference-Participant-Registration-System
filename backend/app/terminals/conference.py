"""Конференция, которую обслуживает терминал: своя привязка или legacy-активная."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.conference import Conference
from app.terminals.deps import CurrentTerminal


async def terminal_conference_id(session: AsyncSession, terminal: CurrentTerminal) -> int | None:
    """id конференции терминала; None — терминал не привязан и активной конференции нет."""
    if terminal.conference_id is not None:
        return terminal.conference_id
    return await session.scalar(select(Conference.id).where(Conference.is_active))

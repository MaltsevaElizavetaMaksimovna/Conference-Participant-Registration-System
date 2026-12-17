"""Лимит попыток подключения устройств по коду (в памяти процесса)."""

from fastapi import FastAPI

from app.badges.ratelimit import PublicRateLimiter


def get_pairing_limiter(app: FastAPI) -> PublicRateLimiter:
    limiter: PublicRateLimiter | None = getattr(app.state, "pairing_limiter", None)
    if limiter is None:
        settings = app.state.settings
        limiter = PublicRateLimiter(settings.pairing_rate_limit, settings.pairing_rate_window_s)
        app.state.pairing_limiter = limiter
    return limiter


def get_terminal_write_limiter(app: FastAPI) -> PublicRateLimiter:
    """Лимит scan/confirm/report-error на терминал: украденный токен не забивает БД."""
    limiter: PublicRateLimiter | None = getattr(app.state, "terminal_write_limiter", None)
    if limiter is None:
        settings = app.state.settings
        limiter = PublicRateLimiter(
            settings.terminal_write_rate_limit, settings.terminal_write_rate_window_s
        )
        app.state.terminal_write_limiter = limiter
    return limiter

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

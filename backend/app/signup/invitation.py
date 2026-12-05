import io
from secrets import token_hex

import segno

PREFIX = "rs-invite:"


def new_token() -> str:
    return token_hex(24)


def invitation_png(token: str) -> bytes:
    buffer = io.BytesIO()
    segno.make_qr(PREFIX + token).save(buffer, kind="png", scale=8)
    return buffer.getvalue()

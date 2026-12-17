"""Коды подключения устройств: короткий код для человека, в БД — только хеш."""

import hashlib
import hmac
import secrets

# Без похожих символов: 0/O, 1/I/L, 5/S, 8/B
ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
CODE_LENGTH = 8


def generate_pairing_code() -> str:
    """8 символов из `ALPHABET`, например `K7F2QMX9`."""
    return "".join(secrets.choice(ALPHABET) for _ in range(CODE_LENGTH))


def normalize_pairing_code(raw: str) -> str:
    """Ввод человека: без пробелов/дефисов, в верхнем регистре."""
    return "".join(ch for ch in raw.upper() if ch.isalnum())


def hash_pairing_code(code: str, secret_key: str | None = None) -> str:
    """Хеш кода; с ключом — HMAC, чтобы утечка БД не давала офлайн-перебор.

    Без ключа остаётся legacy SHA-256: так читаются коды, выданные до обновления.
    """
    if secret_key:
        return hmac.new(
            secret_key.encode("utf-8"), code.encode("utf-8"), hashlib.sha256
        ).hexdigest()
    return hashlib.sha256(code.encode("utf-8")).hexdigest()


def format_pairing_code(code: str) -> str:
    """`K7F2QMX9` -> `K7F2-QMX9` для показа и ввода."""
    return f"{code[:4]}-{code[4:]}"

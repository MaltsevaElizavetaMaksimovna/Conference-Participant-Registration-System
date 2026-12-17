"""Схемы терминала самообслуживания и админки терминалов (TR-01..TR-09, NF-05, AD-02)."""

from datetime import date, datetime, time
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.api.common import BadgeType, PrintJobStatus


class PingConference(BaseModel):
    id: int = Field(examples=[3])
    title: str = Field(examples=["Конференция «Инновации-2026»"])
    date_from: date
    date_to: date
    time_from: time | None
    time_to: time | None
    venue: str | None = Field(examples=["Корпус 1, ауд. 234"])
    badge_type: BadgeType


class TerminalSettings(BaseModel):
    idle_timeout_s: int = Field(description="Возврат на экран ожидания, с", examples=[60])
    result_screen_s: int = Field(
        description="Сколько показывать экран результата, с", examples=[10]
    )


class PingOut(BaseModel):
    terminal_name: str = Field(examples=["Терминал 2"])
    enabled: bool
    conference: PingConference | None = Field(
        description="Конференция терминала; null, если не привязан"
    )
    printer_online: bool
    server_time: datetime
    settings: TerminalSettings


class ScanIn(BaseModel):
    raw: str = Field(
        min_length=1,
        max_length=2000,
        description="Строка от сканера как есть: бэкенд сам исправляет раскладку и достаёт токен",
        examples=["https://reg.example.ru/p/Zk3x9QnS7Vb2LmT4"],
    )


class ScanParticipant(BaseModel):
    id: int = Field(examples=[17])
    full_name: str = Field(examples=["Иванов Пётр Сергеевич"])
    position: str = Field(description="«не указано», если пусто", examples=["не указано"])
    organization: str = Field(examples=["ООО Ромашка"])


class ScanFound(BaseModel):
    result: Literal["found"]
    scan_id: str = Field(
        description="Передайте в confirm и report-error", examples=["scan_8f14e45f"]
    )
    participant: ScanParticipant


class ScanNotFound(BaseModel):
    result: Literal["not_found"]
    message: str = Field(examples=["Участник не найден. Обратитесь к стойке регистрации"])


class ScanAlreadyRegistered(BaseModel):
    result: Literal["already_registered"]
    message: str = Field(
        examples=[
            "Вы уже зарегистрированы (20.11, 09:15). "
            "Если вы не получили бейдж — обратитесь к стойке регистрации"
        ]
    )


ScanOut = Annotated[ScanFound | ScanNotFound | ScanAlreadyRegistered, Field(discriminator="result")]


class ConfirmIn(BaseModel):
    participant_id: int = Field(examples=[17])
    scan_id: str = Field(examples=["scan_8f14e45f"])


class ConfirmOut(BaseModel):
    result: Literal["registered", "already_registered"]
    print_job_id: int | None = Field(
        default=None, description="Есть только при result=registered", examples=[501]
    )
    message: str = Field(examples=["Заберите наклейку из принтера"])


class ReportErrorIn(BaseModel):
    participant_id: int = Field(examples=[17])
    scan_id: str = Field(examples=["scan_8f14e45f"])


class ReportErrorOut(BaseModel):
    message: str = Field(examples=["Спасибо, мы передали информацию. Обратитесь к стойке"])


class TerminalPrintJobOut(BaseModel):
    status: PrintJobStatus
    message: str = Field(description="Текст для экрана терминала (в т.ч. TR-08)")


class TerminalOut(BaseModel):
    id: int = Field(examples=[2])
    name: str = Field(examples=["Терминал 2"])
    enabled: bool
    conference_id: int | None = Field(description="Конференция терминала", examples=[3])
    conference_title: str | None = Field(examples=["Конференция «Инновации-2026»"])
    printer_id: int | None = Field(description="Принтер, привязанный к терминалу", examples=[1])
    printer_name: str | None = Field(examples=["XP-360B"])
    printer_status: str | None = Field(description="ready | offline | error | unknown")
    printer_last_seen_at: datetime | None
    last_seen_at: datetime | None
    token_set: bool = Field(description="Выдан ли токен терминалу")


class TerminalIn(BaseModel):
    """Создание и изменение. В `PUT` меняются только переданные поля (кроме `name`)."""

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(
        min_length=1,
        max_length=100,
        description="Название терминала; попадает в отметку о регистрации. Уникально",
        examples=["Терминал 2"],
    )
    enabled: bool = Field(
        default=True, description="false — терминал не принимает коды (423 terminal_disabled)"
    )
    conference_id: int | None = Field(
        default=None,
        description=(
            "Конференция, которую обслуживает терминал; null — терминал ни к какой "
            "конференции не привязан (ping вернёт conference=null)"
        ),
    )
    printer_id: int | None = Field(
        default=None,
        description="Принтер терминала: терминал печатает только на него. null — не привязан",
    )


class TerminalTokenOut(BaseModel):
    id: int = Field(examples=[2])
    token: str = Field(
        description="Токен для `Authorization: Terminal <token>`. Показывается один раз!",
        examples=["trm_Zk3x9QnS7Vb2LmT4Zk3x9QnS7Vb2LmT4"],
    )


# --------------------------------------------------------------- pairing терминала


class TerminalPairingIn(BaseModel):
    """Заявка терминала по коду конференции."""

    code: str = Field(
        min_length=4,
        max_length=32,
        description="Код подключения из панели (можно с дефисом)",
        examples=["K7F2-QMX9"],
    )
    name: str = Field(
        min_length=1, max_length=100, description="Как назвать терминал", examples=["Терминал 1"]
    )
    secret: str = Field(
        min_length=32,
        max_length=128,
        description="Секрет, который терминал сгенерировал и хранит у себя",
    )


class TerminalPairingClaimOut(BaseModel):
    request_id: int = Field(examples=[7])
    status: Literal["pending"]
    expires_at: datetime


class TerminalPairingStatusIn(BaseModel):
    request_id: int = Field(examples=[7])
    secret: str = Field(min_length=32, max_length=128)


class TerminalPairingStatusOut(BaseModel):
    status: Literal["pending", "approved", "rejected", "claimed", "expired"]
    token: str | None = Field(
        default=None, description="Токен терминала при status=approved/claimed"
    )
    message: str | None = Field(default=None, examples=["Заявка отклонена администратором"])


class TerminalPairingAdminOut(BaseModel):
    id: int = Field(examples=[7])
    conference_id: int = Field(examples=[3])
    conference_title: str = Field(examples=["Конференция «Инновации-2026»"])
    requested_name: str = Field(examples=["Терминал 1"])
    status: Literal["pending", "approved", "rejected", "claimed", "expired"]
    ip: str | None = Field(examples=["10.0.0.15"])
    user_agent: str | None
    created_at: datetime
    expires_at: datetime
    terminal_id: int | None = Field(examples=[2])
    printer_id: int | None = Field(examples=[1])


class TerminalPairingApproveIn(BaseModel):
    """Подтверждение заявки. Принтер можно выбрать или создать на месте."""

    name: str | None = Field(
        default=None, max_length=100, description="Переименовать терминал при подтверждении"
    )
    terminal_id: int | None = Field(
        default=None, description="Привязать к существующему терминалу (переподключение)"
    )
    printer_id: int | None = Field(default=None, description="Существующий принтер")
    printer_name: str | None = Field(
        default=None, max_length=100, description="Создать принтер с таким названием"
    )
    windows_printer_name: str | None = Field(
        default=None, max_length=200, description="Имя очереди Windows для нового принтера"
    )


# --------------------------------------------------------------- pairing агента


class AgentPairIn(BaseModel):
    code: str = Field(min_length=4, max_length=32, examples=["K7F2-QMX9"])


class AgentPairOut(BaseModel):
    token: str = Field(description="Токен агента печати для `Authorization: Agent <token>`")

"""Схемы конференций (AD-01)."""

import re
from datetime import date, datetime, time

from pydantic import BaseModel, Field, ValidationInfo, field_validator, model_validator

from app.api.common import BadgeType


class ConferenceIn(BaseModel):
    title: str = Field(min_length=1, max_length=200, examples=["Конференция «Инновации-2026»"])
    date_from: date = Field(examples=["2026-11-20"])
    date_to: date = Field(examples=["2026-11-21"])
    time_from: time | None = Field(
        default=None, description="Время начала в день `date_from`", examples=["09:00:00"]
    )
    time_to: time | None = Field(
        default=None, description="Время окончания в день `date_to`", examples=["18:00:00"]
    )
    venue: str | None = Field(
        default=None,
        max_length=300,
        description="Место проведения: корпус, аудитория, адрес",
        examples=["Корпус 1, ауд. 234"],
    )
    badge_type: BadgeType = Field(
        default="single",
        description="`single` — односторонний бейдж, `double` — двусторонний, `none` — без бейджа",
    )
    front_template_id: int | None = Field(default=None, description="Шаблон лицевой стороны")
    back_template_id: int | None = Field(default=None, description="Шаблон оборотной стороны")
    changed_template_id: int | None = Field(
        default=None, description="Шаблон лица для флага «Данные изменены»"
    )
    changed_back_template_id: int | None = Field(
        default=None, description="Шаблон оборота для флага «Данные изменены»"
    )
    invite_id_regex: str | None = Field(
        default=None,
        description="Регулярка для извлечения ID из ссылки приглашения; null — общая настройка",
        examples=[r"id=(B\d+-\d+)"],
    )

    @field_validator("title")
    @classmethod
    def _title_not_blank(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Укажите название конференции")
        return v

    @field_validator("venue")
    @classmethod
    def _venue_blank(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        return v or None

    @field_validator("invite_id_regex")
    @classmethod
    def _regex_valid(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        if len(v) > 500:
            raise ValueError("Регулярка длиннее 500 символов")
        try:
            groups = re.compile(v).groups
        except re.error as e:
            raise ValueError(f"Некорректная регулярка: {e}") from e
        if groups < 1:
            raise ValueError("В регулярке нужна группа (...), которая выделяет ID")
        return v

    @field_validator("date_to")
    @classmethod
    def _dates_order(cls, v: date, info: ValidationInfo) -> date:
        start = info.data.get("date_from")
        if start is not None and v < start:
            raise ValueError("Дата окончания раньше даты начала")
        return v

    @field_validator("time_to")
    @classmethod
    def _times_order(cls, v: time | None, info: ValidationInfo) -> time | None:
        start = info.data.get("time_from")
        if v is None or start is None:
            return v
        date_from = info.data.get("date_from")
        date_to = info.data.get("date_to")
        if date_from is not None and date_to is not None and date_from == date_to and v < start:
            raise ValueError("Время окончания раньше времени начала")
        return v

    @model_validator(mode="after")
    def _times_together(self) -> "ConferenceIn":
        if (self.time_from is None) != (self.time_to is None):
            raise ValueError("Укажите и время начала, и время окончания (или ни одного)")
        return self


class ConferenceOut(ConferenceIn):
    id: int = Field(examples=[3])
    is_active: bool = Field(
        description="Legacy-флаг; панель работает с выбранной конференцией", examples=[True]
    )
    participants_total: int = Field(examples=[300])
    pairing_code_set: bool = Field(
        description="Сгенерирован ли код подключения терминалов", examples=[True]
    )
    created_at: datetime = Field(examples=["2026-10-01T12:00:00+03:00"])


class ConferenceShort(BaseModel):
    """Конференция для выбора в панели: без шаблонов и служебных полей."""

    id: int = Field(examples=[3])
    title: str = Field(examples=["Конференция «Инновации-2026»"])
    date_from: date
    date_to: date
    time_from: time | None
    time_to: time | None
    venue: str | None
    is_active: bool
    participants_total: int = Field(examples=[300])


class ConferencePairingCodeOut(BaseModel):
    code: str = Field(
        description="Код для экрана подключения терминала. Показывается один раз",
        examples=["K7F2-9QMX"],
    )
    created_at: datetime


class ActiveConferenceOut(BaseModel):
    """Краткие данные активной конференции (legacy; шапка панели больше не использует)."""

    id: int = Field(examples=[3])
    title: str = Field(examples=["Конференция «Инновации-2026»"])
    date_from: date = Field(examples=["2026-11-20"])
    date_to: date = Field(examples=["2026-11-21"])
    time_from: time | None
    time_to: time | None
    venue: str | None
    badge_type: BadgeType = Field(
        description="`single` — односторонний бейдж, `double` — двусторонний, `none` — без бейджа"
    )

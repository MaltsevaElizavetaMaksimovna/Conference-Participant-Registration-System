import re
from datetime import date
from typing import Annotated, Literal

from pydantic import UUID4, BaseModel, ConfigDict, StringConstraints, field_validator

from app.models.signup import MailStatus

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Detail = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]
_LOCAL = re.compile(r"[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*")
_DOMAIN = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")


class SignupIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    last_name: Name
    first_name: Name
    middle_name: Detail | None = None
    organization: Detail | None = None
    position: Detail | None = None
    last_name_en: Name | None = None
    first_name_en: Name | None = None
    middle_name_en: Name | None = None
    position_en: Detail | None = None
    organization_en: Detail | None = None
    email: Annotated[str, StringConstraints(max_length=254)]
    consent: Literal[True]
    consent_revision: Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]
    request_id: UUID4

    @field_validator("consent", mode="before")
    @classmethod
    def explicit_consent(cls, value: object) -> object:
        if value is not True:
            raise ValueError("Подтвердите согласие на обработку данных")
        return value

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        value = value.strip().lower()
        local, _, domain = value.rpartition("@")
        labels = domain.split(".")
        if (
            len(local) > 64
            or not _LOCAL.fullmatch(local)
            or len(labels) < 2
            or not all(_DOMAIN.fullmatch(label) for label in labels)
        ):
            raise ValueError("Укажите действительный адрес электронной почты")
        return value

    @field_validator(
        "first_name",
        "last_name",
        "middle_name",
        "organization",
        "position",
        "last_name_en",
        "first_name_en",
        "middle_name_en",
        "organization_en",
        "position_en",
    )
    @classmethod
    def clean_text(cls, value: str | None) -> str | None:
        if value and any(ord(char) < 32 or ord(char) == 127 for char in value):
            raise ValueError("Уберите управляющие символы")
        return value or None


class SignupConferenceOut(BaseModel):
    title: str
    date_from: date
    date_to: date
    venue: str | None
    consent_text: str
    consent_revision: str


class SignupOut(BaseModel):
    qr_png_base64: str
    mail_status: MailStatus
    # Одноразовый секрет этой заявки: по нему страница записи может загрузить фото участника.
    photo_upload_token: str


class SignupPhotoOut(BaseModel):
    photo_uploaded: bool = True


class SignupSettings(BaseModel):
    enabled: bool
    consent_text: str | None = None


class SignupSettingsUpdate(SignupSettings):
    consent_text: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
        | None
    ) = None

    @field_validator("consent_text")
    @classmethod
    def clean_consent_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.replace("\r\n", "\n").replace("\r", "\n")
        if any((ord(char) < 32 and char not in "\n\t") or ord(char) == 127 for char in value):
            raise ValueError("Уберите управляющие символы")
        return value

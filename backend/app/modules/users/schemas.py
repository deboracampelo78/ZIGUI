from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.core.domain import Limits, Plan, UserRole, UserStatus
from app.db.ids import IdField, ObjectIdField
from app.db.models import InputModel


class UserOut(BaseModel):
    id: ObjectIdField = IdField()
    email: str  # já verificado pelo Google no login
    status: UserStatus
    roles: list[UserRole]
    created_at: datetime
    last_login_at: datetime | None = None
    plan: Plan = Plan.FREE


class ProfileOut(BaseModel):
    display_name: str | None = None
    bio: str | None = None
    avatar_url: str | None = None
    avatar_file_id: ObjectIdField | None = None
    birth_date: datetime | None = None
    locale: str | None = None
    timezone: str | None = None
    updated_at: datetime


class ProfileUpdate(InputModel):
    display_name: str | None = Field(default=None, max_length=Limits.NAME)
    bio: str | None = Field(default=None, max_length=Limits.SHORT_TEXT)
    avatar_file_id: ObjectIdField | None = None
    birth_date: date | None = None
    locale: str | None = Field(default=None, max_length=10)
    timezone: str | None = Field(default=None, max_length=64)


class NotificationPrefs(InputModel):
    email: bool = True
    push: bool = True
    reminders: bool = True


class PreferencesOut(BaseModel):
    theme: Literal["system", "light", "dark"] | None = None
    language: str | None = None
    notifications: dict = Field(default_factory=dict)
    updated_at: datetime


class PreferencesUpdate(InputModel):
    theme: Literal["system", "light", "dark"] | None = None
    language: str | None = Field(default=None, max_length=10)
    notifications: NotificationPrefs | None = None


class DeleteAccountIn(InputModel):
    confirm: Literal["EXCLUIR"] = Field(description='Digite "EXCLUIR" para confirmar')

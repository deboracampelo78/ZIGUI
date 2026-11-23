from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query, status
from pydantic import BaseModel, Field, field_validator

from app.core.deps import CurrentUser, Db, require_role
from app.core.domain import Limits, TemplateStatus, UserRole
from app.db.ids import IdField, ObjectIdField, parse_object_id
from app.db.models import InputModel
from app.db.pagination import Page, PageQuery
from app.modules.journey_templates.repository import TemplatesRepository

router = APIRouter(prefix="/journey-templates", tags=["journey-templates"])

SLUG = r"^[a-z0-9]+(?:-[a-z0-9]+)*$"
Tag = Annotated[str, Field(min_length=1, max_length=Limits.TAG)]


def _ensure_unique_keys(steps: list) -> list:
    keys = [s.key for s in steps]
    if len(keys) != len(set(keys)):
        raise ValueError("As chaves (key) dos passos devem ser únicas.")
    return steps


class TemplateStepIn(InputModel):
    key: str = Field(pattern=SLUG, max_length=Limits.SLUG)
    title: str = Field(min_length=1, max_length=Limits.TITLE)
    description: str | None = Field(default=None, max_length=Limits.DESCRIPTION)
    estimated_days: int | None = Field(default=None, ge=0, le=3650)


class TemplateStep(BaseModel):
    key: str
    title: str
    description: str | None = None
    order: int
    estimated_days: int | None = None


class TemplateCreate(InputModel):
    slug: str = Field(pattern=SLUG, max_length=Limits.SLUG)
    title: str = Field(min_length=1, max_length=Limits.TITLE)
    description: str | None = Field(default=None, max_length=Limits.DESCRIPTION)
    category: str | None = Field(default=None, max_length=Limits.NAME)
    status: TemplateStatus = TemplateStatus.DRAFT
    tags: list[Tag] = Field(default_factory=list, max_length=Limits.MAX_TAGS)
    steps: list[TemplateStepIn] = Field(default_factory=list, max_length=Limits.MAX_TEMPLATE_STEPS)

    @field_validator("steps")
    @classmethod
    def _unique_keys(cls, steps: list[TemplateStepIn]) -> list[TemplateStepIn]:
        return _ensure_unique_keys(steps)


class TemplateUpdate(InputModel):
    title: str | None = Field(default=None, min_length=1, max_length=Limits.TITLE)
    description: str | None = Field(default=None, max_length=Limits.DESCRIPTION)
    category: str | None = Field(default=None, max_length=Limits.NAME)
    status: TemplateStatus | None = None
    tags: list[Tag] | None = Field(default=None, max_length=Limits.MAX_TAGS)
    steps: list[TemplateStepIn] | None = Field(default=None, max_length=Limits.MAX_TEMPLATE_STEPS)

    @field_validator("steps")
    @classmethod
    def _unique_keys(cls, steps: list[TemplateStepIn] | None) -> list[TemplateStepIn] | None:
        return _ensure_unique_keys(steps) if steps else steps


class TemplateSummaryOut(BaseModel):
    id: ObjectIdField = IdField()
    slug: str
    title: str
    description: str | None = None
    category: str | None = None
    status: TemplateStatus
    version: int
    tags: list[str] = []
    updated_at: datetime


class TemplateOut(TemplateSummaryOut):
    steps: list[TemplateStep] = []


def _with_order(data: dict) -> dict:
    if data.get("steps") is not None:
        data["steps"] = [{**s, "order": i} for i, s in enumerate(data["steps"])]
    return data


def _is_admin(user: dict) -> bool:
    return UserRole.ADMIN in user.get("roles", [])


@router.get("", response_model=Page[TemplateSummaryOut])
async def list_templates(db: Db, user: CurrentUser, page: PageQuery,
                         category: Annotated[str | None, Query(max_length=Limits.NAME)] = None):
    items, cursor = await TemplatesRepository(db).list_page(page, include_unpublished=_is_admin(user), category=category)
    return Page(items=items, next_cursor=cursor, limit=page.limit)


@router.get("/{template_id}", response_model=TemplateOut)
async def get_template(template_id: str, db: Db, user: CurrentUser):
    return await TemplatesRepository(db).get(parse_object_id(template_id), include_unpublished=_is_admin(user))


@router.post("", response_model=TemplateOut, status_code=status.HTTP_201_CREATED)
async def create_template(body: TemplateCreate, db: Db, admin: dict = require_role(UserRole.ADMIN)):
    return await TemplatesRepository(db).create(_with_order(body.model_dump(mode="json")), admin["_id"])


@router.patch("/{template_id}", response_model=TemplateOut)
async def update_template(template_id: str, body: TemplateUpdate, db: Db, _: dict = require_role(UserRole.ADMIN)):
    changes = _with_order(body.model_dump(mode="json", exclude_unset=True))
    return await TemplatesRepository(db).update(parse_object_id(template_id), changes)

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Query, status
from pydantic import Field

from app.core.deps import CurrentUser, Db
from app.core.domain import Limits, Mood
from app.db.collections import Col
from app.db.ids import ObjectIdField, parse_object_id
from app.db.models import InputModel, OutputModel
from app.db.pagination import Page, PageQuery
from app.db.repository import UserScopedRepository
from app.modules.journeys.repository import JourneysRepository

router = APIRouter(prefix="/journal", tags=["journal"])
Tag = Annotated[str, Field(min_length=1, max_length=Limits.TAG)]


class JournalRepository(UserScopedRepository):
    collection_name = Col.JOURNAL_ENTRIES
    entity_label = "Registro do diário"


class EntryCreate(InputModel):
    title: str | None = Field(default=None, max_length=Limits.TITLE)
    content: str = Field(min_length=1, max_length=Limits.JOURNAL_CONTENT)
    mood: Mood | None = None
    tags: list[Tag] = Field(default_factory=list, max_length=Limits.MAX_TAGS)
    journey_id: ObjectIdField | None = None
    entry_date: datetime | None = None


class EntryUpdate(InputModel):
    title: str | None = Field(default=None, max_length=Limits.TITLE)
    content: str | None = Field(default=None, min_length=1, max_length=Limits.JOURNAL_CONTENT)
    mood: Mood | None = None
    tags: list[Tag] | None = Field(default=None, max_length=Limits.MAX_TAGS)
    journey_id: ObjectIdField | None = None
    entry_date: datetime | None = None


class EntryOut(OutputModel):
    title: str | None = None
    content: str
    mood: Mood | None = None
    tags: list[str] = []
    journey_id: ObjectIdField | None = None
    entry_date: datetime | None = None


@router.post("", response_model=EntryOut, status_code=status.HTTP_201_CREATED)
async def create_entry(body: EntryCreate, db: Db, user: CurrentUser):
    if body.journey_id:
        await JourneysRepository(db, user["_id"]).ensure_exists(body.journey_id)
    return await JournalRepository(db, user["_id"]).insert(body.model_dump())


@router.get("", response_model=Page[EntryOut])
async def list_entries(db: Db, user: CurrentUser, page: PageQuery,
                       journey_id: Annotated[str | None, Query()] = None,
                       tag: Annotated[str | None, Query(max_length=Limits.TAG)] = None):
    filter_: dict[str, Any] = {}
    if journey_id:
        filter_["journey_id"] = parse_object_id(journey_id)
    if tag:
        filter_["tags"] = tag
    items, cursor = await JournalRepository(db, user["_id"]).list_page(page, filter_)
    return Page(items=items, next_cursor=cursor, limit=page.limit)


@router.get("/{entry_id}", response_model=EntryOut)
async def get_entry(entry_id: str, db: Db, user: CurrentUser):
    return await JournalRepository(db, user["_id"]).get(parse_object_id(entry_id))


@router.patch("/{entry_id}", response_model=EntryOut)
async def update_entry(entry_id: str, body: EntryUpdate, db: Db, user: CurrentUser):
    changes = body.model_dump(exclude_unset=True)
    if changes.get("journey_id"):
        await JourneysRepository(db, user["_id"]).ensure_exists(changes["journey_id"])
    return await JournalRepository(db, user["_id"]).update(parse_object_id(entry_id), changes)


@router.delete("/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_entry(entry_id: str, db: Db, user: CurrentUser) -> None:
    await JournalRepository(db, user["_id"]).delete(parse_object_id(entry_id))

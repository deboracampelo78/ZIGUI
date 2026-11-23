from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query, status
from pydantic import Field

from app.core.deps import CurrentUser, Db
from app.core.domain import Limits, MilestoneKind
from app.core.time import utcnow
from app.db.ids import ObjectIdField, parse_object_id
from app.db.models import InputModel, OutputModel
from app.db.pagination import Page, PageQuery
from app.modules.journeys.repository import JourneysRepository
from app.modules.milestones.repository import MilestonesRepository

router = APIRouter(prefix="/milestones", tags=["milestones"])


class MilestoneCreate(InputModel):
    title: str = Field(min_length=1, max_length=Limits.TITLE)
    description: str | None = Field(default=None, max_length=Limits.SHORT_TEXT)
    journey_id: ObjectIdField | None = None
    achieved_at: datetime | None = None


class MilestoneOut(OutputModel):
    kind: MilestoneKind
    title: str
    description: str | None = None
    journey_id: ObjectIdField | None = None
    step_id: ObjectIdField | None = None
    achieved_at: datetime


@router.get("", response_model=Page[MilestoneOut])
async def list_milestones(db: Db, user: CurrentUser, page: PageQuery,
                          journey_id: Annotated[str | None, Query()] = None):
    filter_ = {"journey_id": parse_object_id(journey_id)} if journey_id else {}
    items, cursor = await MilestonesRepository(db, user["_id"]).list_page(page, filter_)
    return Page(items=items, next_cursor=cursor, limit=page.limit)


@router.post("", response_model=MilestoneOut, status_code=status.HTTP_201_CREATED)
async def create_milestone(body: MilestoneCreate, db: Db, user: CurrentUser):
    if body.journey_id:
        await JourneysRepository(db, user["_id"]).ensure_exists(body.journey_id)
    data = body.model_dump()
    data.update(kind=MilestoneKind.CUSTOM.value, step_id=None, achieved_at=body.achieved_at or utcnow())
    return await MilestonesRepository(db, user["_id"]).insert(data)


@router.delete("/{milestone_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_milestone(milestone_id: str, db: Db, user: CurrentUser) -> None:
    await MilestonesRepository(db, user["_id"]).delete(parse_object_id(milestone_id))

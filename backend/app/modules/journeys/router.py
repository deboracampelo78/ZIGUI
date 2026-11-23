from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query, Request, status
from pydantic import BaseModel, Field

from app.core.deps import CurrentUser, Db
from app.core.domain import JourneyStatus, Limits, StepStatus
from app.core.time import utcnow
from app.db.collections import Col
from app.db.ids import ObjectIdField, parse_object_id
from app.db.models import InputModel, OutputModel
from app.db.pagination import Page, PageQuery
from app.modules.audit.service import record_audit
from app.modules.journeys.repository import JourneysRepository, StepsRepository
from app.modules.journeys.service import JourneyService

router = APIRouter(prefix="/journeys", tags=["journeys"])


# ---------- Schemas ----------
class JourneyCreate(InputModel):
    template_id: ObjectIdField | None = None
    title: str | None = Field(default=None, min_length=1, max_length=Limits.TITLE)
    description: str | None = Field(default=None, max_length=Limits.DESCRIPTION)
    target_date: datetime | None = None


class JourneyUpdate(InputModel):
    title: str | None = Field(default=None, min_length=1, max_length=Limits.TITLE)
    description: str | None = Field(default=None, max_length=Limits.DESCRIPTION)
    status: JourneyStatus | None = None
    target_date: datetime | None = None


class Progress(BaseModel):
    total_steps: int
    completed_steps: int
    percent: float


class JourneyOut(OutputModel):
    template_id: ObjectIdField | None = None
    template_version: int | None = None
    title: str
    description: str | None = None
    status: JourneyStatus
    progress: Progress
    current_step_id: ObjectIdField | None = None
    started_at: datetime | None = None
    completed_at: datetime | None = None
    target_date: datetime | None = None


class StepCreate(InputModel):
    title: str = Field(min_length=1, max_length=Limits.TITLE)
    description: str | None = Field(default=None, max_length=Limits.DESCRIPTION)
    due_date: datetime | None = None


class StepUpdate(InputModel):
    title: str | None = Field(default=None, min_length=1, max_length=Limits.TITLE)
    description: str | None = Field(default=None, max_length=Limits.DESCRIPTION)
    status: StepStatus | None = None
    due_date: datetime | None = None


class StepOut(OutputModel):
    journey_id: ObjectIdField
    template_step_key: str | None = None
    title: str
    description: str | None = None
    order: int
    status: StepStatus
    started_at: datetime | None = None
    completed_at: datetime | None = None
    due_date: datetime | None = None


# ---------- Jornadas ----------
@router.post("", response_model=JourneyOut, status_code=status.HTTP_201_CREATED)
async def create_journey(body: JourneyCreate, db: Db, user: CurrentUser, request: Request):
    journey = await JourneyService(db, user["_id"]).create(body.model_dump(exclude_unset=True))
    await record_audit(db, action="journey.created", user_id=user["_id"], entity_type="journey",
                       entity_id=journey["_id"], request=request)
    return journey


@router.get("", response_model=Page[JourneyOut])
async def list_journeys(db: Db, user: CurrentUser, page: PageQuery,
                        status_: Annotated[JourneyStatus | None, Query(alias="status")] = None):
    filter_ = {"status": status_.value} if status_ else {}
    items, cursor = await JourneysRepository(db, user["_id"]).list_page(page, filter_)
    return Page(items=items, next_cursor=cursor, limit=page.limit)


@router.get("/{journey_id}", response_model=JourneyOut)
async def get_journey(journey_id: str, db: Db, user: CurrentUser):
    return await JourneysRepository(db, user["_id"]).get(parse_object_id(journey_id))


@router.patch("/{journey_id}", response_model=JourneyOut)
async def update_journey(journey_id: str, body: JourneyUpdate, db: Db, user: CurrentUser):
    return await JourneysRepository(db, user["_id"]).update(parse_object_id(journey_id), body.model_dump(exclude_unset=True))


@router.delete("/{journey_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_journey(journey_id: str, db: Db, user: CurrentUser, request: Request) -> None:
    jid = parse_object_id(journey_id)
    await JourneyService(db, user["_id"]).delete(jid)
    await record_audit(db, action="journey.deleted", user_id=user["_id"], entity_type="journey", entity_id=jid, request=request)


# ---------- Passos ----------
@router.get("/{journey_id}/steps", response_model=Page[StepOut])
async def list_steps(journey_id: str, db: Db, user: CurrentUser, page: PageQuery):
    jid = parse_object_id(journey_id)
    await JourneysRepository(db, user["_id"]).ensure_exists(jid)
    items, cursor = await StepsRepository(db, user["_id"]).list_page(page, {"journey_id": jid}, sort_field="order", direction=1)
    return Page(items=items, next_cursor=cursor, limit=page.limit)


@router.post("/{journey_id}/steps", response_model=StepOut, status_code=status.HTTP_201_CREATED)
async def add_step(journey_id: str, body: StepCreate, db: Db, user: CurrentUser):
    jid = parse_object_id(journey_id)
    service = JourneyService(db, user["_id"])
    await service.journeys.ensure_exists(jid)
    step = await service.steps.insert(
        {**body.model_dump(), "journey_id": jid, "template_step_key": None, "order": await service.steps.next_order(jid),
         "status": StepStatus.PENDING.value, "started_at": None, "completed_at": None}
    )
    await service.recalculate_progress(jid)
    return step


@router.patch("/{journey_id}/steps/{step_id}", response_model=StepOut)
async def update_step(journey_id: str, step_id: str, body: StepUpdate, db: Db, user: CurrentUser):
    return await JourneyService(db, user["_id"]).update_step(
        parse_object_id(journey_id), parse_object_id(step_id), body.model_dump(exclude_unset=True)
    )


@router.delete("/{journey_id}/steps/{step_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_step(journey_id: str, step_id: str, db: Db, user: CurrentUser) -> None:
    jid, sid = parse_object_id(journey_id), parse_object_id(step_id)
    service = JourneyService(db, user["_id"])
    if not await service.steps.delete_many({"_id": sid, "journey_id": jid}):
        raise service.steps._not_found()
    await db[Col.TASKS].update_many({"user_id": user["_id"], "step_id": sid}, {"$set": {"step_id": None, "updated_at": utcnow()}})
    await service.recalculate_progress(jid)

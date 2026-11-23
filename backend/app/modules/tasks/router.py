from datetime import datetime
from typing import Annotated, Any

from bson import ObjectId
from fastapi import APIRouter, Query, status
from pydantic import Field

from app.core.deps import CurrentUser, Db
from app.core.domain import Limits, Priority, TaskStatus
from app.core.errors import InvalidInputError
from app.core.time import utcnow
from app.db.collections import Col
from app.db.ids import ObjectIdField, parse_object_id
from app.db.models import InputModel, OutputModel
from app.db.pagination import Page, PageQuery
from app.db.repository import UserScopedRepository
from app.modules.journeys.repository import JourneysRepository, StepsRepository

router = APIRouter(prefix="/tasks", tags=["tasks"])
Tag = Annotated[str, Field(min_length=1, max_length=Limits.TAG)]


class TasksRepository(UserScopedRepository):
    collection_name = Col.TASKS
    entity_label = "Tarefa"


class TaskCreate(InputModel):
    title: str = Field(min_length=1, max_length=Limits.TITLE)
    notes: str | None = Field(default=None, max_length=Limits.DESCRIPTION)
    priority: Priority = Priority.MEDIUM
    due_at: datetime | None = None
    journey_id: ObjectIdField | None = None
    step_id: ObjectIdField | None = None
    tags: list[Tag] = Field(default_factory=list, max_length=Limits.MAX_TAGS)


class TaskUpdate(InputModel):
    title: str | None = Field(default=None, min_length=1, max_length=Limits.TITLE)
    notes: str | None = Field(default=None, max_length=Limits.DESCRIPTION)
    status: TaskStatus | None = None
    priority: Priority | None = None
    due_at: datetime | None = None
    journey_id: ObjectIdField | None = None
    step_id: ObjectIdField | None = None
    tags: list[Tag] | None = Field(default=None, max_length=Limits.MAX_TAGS)


class TaskOut(OutputModel):
    title: str
    notes: str | None = None
    status: TaskStatus
    priority: Priority
    due_at: datetime | None = None
    completed_at: datetime | None = None
    journey_id: ObjectIdField | None = None
    step_id: ObjectIdField | None = None
    tags: list[str] = []


async def _validate_refs(db, user_id: ObjectId, journey_id: ObjectId | None, step_id: ObjectId | None) -> None:
    """Referências só podem apontar para documentos do próprio usuário."""
    if journey_id:
        await JourneysRepository(db, user_id).ensure_exists(journey_id)
    if step_id:
        step = await StepsRepository(db, user_id).get(step_id, {"journey_id": 1})
        if journey_id and step["journey_id"] != journey_id:
            raise InvalidInputError("O passo não pertence à jornada informada.")


@router.post("", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
async def create_task(body: TaskCreate, db: Db, user: CurrentUser):
    await _validate_refs(db, user["_id"], body.journey_id, body.step_id)
    return await TasksRepository(db, user["_id"]).insert(
        {**body.model_dump(), "status": TaskStatus.TODO.value, "completed_at": None}
    )


@router.get("", response_model=Page[TaskOut])
async def list_tasks(db: Db, user: CurrentUser, page: PageQuery,
                     status_: Annotated[TaskStatus | None, Query(alias="status")] = None,
                     journey_id: Annotated[str | None, Query()] = None):
    filter_: dict[str, Any] = {}
    if status_:
        filter_["status"] = status_.value
    if journey_id:
        filter_["journey_id"] = parse_object_id(journey_id)
    items, cursor = await TasksRepository(db, user["_id"]).list_page(page, filter_)
    return Page(items=items, next_cursor=cursor, limit=page.limit)


@router.get("/{task_id}", response_model=TaskOut)
async def get_task(task_id: str, db: Db, user: CurrentUser):
    return await TasksRepository(db, user["_id"]).get(parse_object_id(task_id))


@router.patch("/{task_id}", response_model=TaskOut)
async def update_task(task_id: str, body: TaskUpdate, db: Db, user: CurrentUser):
    changes = body.model_dump(exclude_unset=True)
    if "journey_id" in changes or "step_id" in changes:
        await _validate_refs(db, user["_id"], changes.get("journey_id"), changes.get("step_id"))
    if "status" in changes:
        changes["completed_at"] = utcnow() if changes["status"] == TaskStatus.DONE else None
    return await TasksRepository(db, user["_id"]).update(parse_object_id(task_id), changes)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_task(task_id: str, db: Db, user: CurrentUser) -> None:
    await TasksRepository(db, user["_id"]).delete(parse_object_id(task_id))

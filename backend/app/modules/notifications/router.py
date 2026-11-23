from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import BaseModel

from app.core.deps import CurrentUser, Db
from app.core.domain import NotificationKind
from app.db.ids import parse_object_id
from app.db.models import OutputModel
from app.db.pagination import Page, PageQuery
from app.modules.notifications.repository import NotificationsRepository

router = APIRouter(prefix="/notifications", tags=["notifications"])


class NotificationOut(OutputModel):
    kind: NotificationKind
    title: str
    body: str | None = None
    link: str | None = None
    read_at: datetime | None = None


class UnreadCount(BaseModel):
    unread: int


class MarkedCount(BaseModel):
    marked: int


@router.get("", response_model=Page[NotificationOut])
async def list_notifications(db: Db, user: CurrentUser, page: PageQuery,
                             unread_only: Annotated[bool, Query()] = False):
    filter_ = {"read_at": None} if unread_only else {}
    items, cursor = await NotificationsRepository(db, user["_id"]).list_page(page, filter_)
    return Page(items=items, next_cursor=cursor, limit=page.limit)


@router.get("/unread-count", response_model=UnreadCount)
async def unread_count(db: Db, user: CurrentUser):
    return UnreadCount(unread=await NotificationsRepository(db, user["_id"]).count({"read_at": None}))


@router.post("/{notification_id}/read", response_model=NotificationOut)
async def mark_read(notification_id: str, db: Db, user: CurrentUser):
    return await NotificationsRepository(db, user["_id"]).mark_read(parse_object_id(notification_id))


@router.post("/read-all", response_model=MarkedCount)
async def mark_all_read(db: Db, user: CurrentUser):
    return MarkedCount(marked=await NotificationsRepository(db, user["_id"]).mark_all_read())

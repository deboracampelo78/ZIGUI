"""Sessões de ZIGUI (micro-respiro de 45s a 120s).

O app funciona sem login guardando as sessões no aparelho. Ao entrar com Google, o aparelho
envia as sessões para cá por `POST /zigui/sessions/sync`. Cada sessão tem um `client_id`
gerado no aparelho, então reenviar a mesma sessão (rede instável, migração repetida)
nunca cria duplicatas: só atualiza os campos que mudam depois (check-in, micro-passo).

Privacidade: o texto escrito no Despejo Relâmpago não é aceito nem salvo.
"""

from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field
from pymongo import DESCENDING, UpdateOne

from app.core.deps import CurrentUser, Db
from app.core.domain import Limits, ZiguiCheckin, ZiguiMode, ZiguiState
from app.core.time import utcnow
from app.db.collections import Col
from app.db.models import InputModel
from app.db.repository import UserScopedRepository

router = APIRouter(prefix="/zigui", tags=["zigui"])

ClientId = Annotated[str, Field(min_length=8, max_length=Limits.ZIGUI_CLIENT_ID, pattern=r"^[A-Za-z0-9-]+$")]
Seconds = Annotated[int, Field(ge=0, le=Limits.ZIGUI_MAX_SECONDS)]

# Campos definidos uma única vez, quando a sessão é criada.
IMMUTABLE_FIELDS = ("state", "mode", "started_at", "planned_seconds")
# Campos que podem mudar depois (ex.: o check-in chega alguns segundos após o fim do timer).
MUTABLE_FIELDS = ("duration_seconds", "completed", "checkin", "next_step")


class ZiguiSessionsRepository(UserScopedRepository):
    collection_name = Col.ZIGUI_SESSIONS
    entity_label = "Sessão"


def _as_utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


class SessionIn(InputModel):
    client_id: ClientId
    state: ZiguiState | None = None
    mode: ZiguiMode
    started_at: datetime
    planned_seconds: Annotated[int, Field(ge=1, le=Limits.ZIGUI_MAX_SECONDS)]
    duration_seconds: Seconds
    completed: bool
    checkin: ZiguiCheckin | None = None
    next_step: str | None = Field(default=None, max_length=Limits.ZIGUI_NEXT_STEP)


class SyncIn(InputModel):
    sessions: list[SessionIn] = Field(min_length=1, max_length=Limits.ZIGUI_SYNC_BATCH)


class SyncOut(BaseModel):
    received: int
    created: int


class SessionOut(BaseModel):
    client_id: str
    state: ZiguiState | None = None
    mode: ZiguiMode
    started_at: datetime
    planned_seconds: int
    duration_seconds: int
    completed: bool
    checkin: ZiguiCheckin | None = None
    next_step: str | None = None


class SessionList(BaseModel):
    items: list[SessionOut]


@router.post("/sessions/sync", response_model=SyncOut)
async def sync_sessions(body: SyncIn, db: Db, user: CurrentUser):
    repo = ZiguiSessionsRepository(db, user["_id"])
    now = utcnow()
    ops = []
    for s in body.sessions:
        data: dict[str, Any] = s.model_dump()
        data["started_at"] = _as_utc(s.started_at)
        data["next_step"] = s.next_step or None
        ops.append(UpdateOne(
            repo._scoped({"client_id": s.client_id}),
            {
                "$set": {**{k: data[k] for k in MUTABLE_FIELDS}, "updated_at": now},
                "$setOnInsert": {
                    **{k: data[k] for k in IMMUTABLE_FIELDS},
                    "created_at": now,
                    "schema_version": repo.schema_version,
                },
            },
            upsert=True,
        ))
    result = await repo.col.bulk_write(ops, ordered=False)
    return SyncOut(received=len(ops), created=result.upserted_count)


@router.get("/sessions", response_model=SessionList)
async def list_sessions(db: Db, user: CurrentUser,
                        since: Annotated[datetime | None, Query(description="Só sessões a partir desta data")] = None,
                        limit: Annotated[int, Query(ge=1, le=Limits.ZIGUI_LIST_MAX)] = 200):
    repo = ZiguiSessionsRepository(db, user["_id"])
    filter_: dict[str, Any] = {"started_at": {"$gte": _as_utc(since)}} if since else {}
    cursor = repo.col.find(repo._scoped(filter_)).sort([("started_at", DESCENDING), ("_id", DESCENDING)]).limit(limit)
    return SessionList(items=[doc async for doc in cursor])

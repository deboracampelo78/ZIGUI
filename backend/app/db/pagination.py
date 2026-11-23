"""Paginação por cursor (keyset).

Em vez de skip/offset (que fica lento em coleções grandes e "pula" itens quando há
inserções), usamos o par (campo_de_ordenação, _id) do último item como cursor opaco.
Cada consulta paginada deve ter um índice que comece por user_id e termine em
(campo_de_ordenação, _id) — ver app/db/indexes.py.
"""

import base64
import binascii
import json
from datetime import UTC, datetime
from typing import Annotated, Any, Generic, TypeVar

from bson import ObjectId, json_util
from fastapi import Depends, Query
from pydantic import BaseModel
from pymongo import ASCENDING, DESCENDING
from pymongo.asynchronous.collection import AsyncCollection

from app.core.config import get_settings
from app.core.errors import InvalidInputError

T = TypeVar("T")

_ALLOWED_CURSOR_TYPES = (int, float, str, datetime, ObjectId, type(None))
_JSON_OPTS = json_util.CANONICAL_JSON_OPTIONS.with_options(tz_aware=True, tzinfo=UTC)


class PageParams(BaseModel):
    limit: int
    cursor: str | None = None


def page_params(
    limit: Annotated[int | None, Query(ge=1, description="Itens por página")] = None,
    cursor: Annotated[str | None, Query(max_length=512, description="Cursor de `next_cursor`")] = None,
) -> PageParams:
    settings = get_settings()
    effective = min(limit or settings.pagination_default_limit, settings.pagination_max_limit)
    return PageParams(limit=effective, cursor=cursor)


PageQuery = Annotated[PageParams, Depends(page_params)]


class Page(BaseModel, Generic[T]):
    items: list[T]
    next_cursor: str | None = None
    limit: int


def encode_cursor(value: Any, doc_id: ObjectId) -> str:
    raw = json_util.dumps({"v": value, "id": doc_id}, json_options=_JSON_OPTS)
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def decode_cursor(cursor: str) -> tuple[Any, ObjectId]:
    try:
        padded = cursor + "=" * (-len(cursor) % 4)
        data = json_util.loads(base64.urlsafe_b64decode(padded).decode(), json_options=_JSON_OPTS)
        value, doc_id = data["v"], data["id"]
    except (ValueError, KeyError, TypeError, binascii.Error, json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise InvalidInputError("Cursor de paginação inválido.") from exc
    # Rejeita tipos inesperados (ex.: regex, code) para que o cursor não injete operadores.
    if not isinstance(doc_id, ObjectId) or not isinstance(value, _ALLOWED_CURSOR_TYPES):
        raise InvalidInputError("Cursor de paginação inválido.")
    return value, doc_id


async def paginate(
    collection: AsyncCollection,
    filter_: dict[str, Any],
    params: PageParams,
    *,
    sort_field: str = "_id",
    direction: int = DESCENDING,
    projection: dict[str, Any] | None = None,
) -> tuple[list[dict[str, Any]], str | None]:
    if direction not in (ASCENDING, DESCENDING):
        raise ValueError("direction deve ser ASCENDING ou DESCENDING")
    op = "$lt" if direction == DESCENDING else "$gt"
    query = dict(filter_)

    if params.cursor:
        value, last_id = decode_cursor(params.cursor)
        if sort_field == "_id":
            keyset: dict[str, Any] = {"_id": {op: last_id}}
        else:
            keyset = {"$or": [{sort_field: {op: value}}, {sort_field: value, "_id": {op: last_id}}]}
        query = {"$and": [query, keyset]}

    sort = [("_id", direction)] if sort_field == "_id" else [(sort_field, direction), ("_id", direction)]
    docs = await collection.find(query, projection).sort(sort).limit(params.limit + 1).to_list(params.limit + 1)

    next_cursor = None
    if len(docs) > params.limit:
        docs = docs[: params.limit]
        last = docs[-1]
        next_cursor = encode_cursor(last.get(sort_field) if sort_field != "_id" else last["_id"], last["_id"])
    return docs, next_cursor

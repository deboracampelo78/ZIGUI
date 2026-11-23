from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query, status
from pydantic import Field

from app.core.deps import CurrentUser, Db
from app.core.domain import ConversationStatus, Limits, MessageRole
from app.core.time import utcnow
from app.db.collections import Col
from app.db.ids import ObjectIdField, parse_object_id
from app.db.models import InputModel, OutputModel
from app.db.pagination import Page, PageQuery
from app.db.repository import UserScopedRepository
from app.modules.journeys.repository import JourneysRepository

router = APIRouter(prefix="/conversations", tags=["conversations"])


class ConversationsRepository(UserScopedRepository):
    collection_name = Col.CONVERSATIONS
    entity_label = "Conversa"


class MessagesRepository(UserScopedRepository):
    """Mensagens ficam em collection própria (NÃO embutidas na conversa): crescem sem
    limite e embuti-las levaria a documentos enormes (limite de 16 MB) e reescritas caras."""

    collection_name = Col.CONVERSATION_MESSAGES
    entity_label = "Mensagem"


class ConversationCreate(InputModel):
    title: str = Field(default="Nova conversa", min_length=1, max_length=Limits.TITLE)
    journey_id: ObjectIdField | None = None


class ConversationUpdate(InputModel):
    title: str | None = Field(default=None, min_length=1, max_length=Limits.TITLE)
    status: ConversationStatus | None = None


class ConversationOut(OutputModel):
    title: str
    status: ConversationStatus
    journey_id: ObjectIdField | None = None
    message_count: int
    last_message_at: datetime | None = None
    last_message_preview: str | None = None


class MessageCreate(InputModel):
    content: str = Field(min_length=1, max_length=Limits.MESSAGE_CONTENT)


class MessageOut(OutputModel):
    conversation_id: ObjectIdField
    role: MessageRole
    content: str


@router.post("", response_model=ConversationOut, status_code=status.HTTP_201_CREATED)
async def create_conversation(body: ConversationCreate, db: Db, user: CurrentUser):
    if body.journey_id:
        await JourneysRepository(db, user["_id"]).ensure_exists(body.journey_id)
    return await ConversationsRepository(db, user["_id"]).insert(
        {**body.model_dump(), "status": ConversationStatus.ACTIVE.value, "message_count": 0,
         # Inicializado (nunca nulo) para manter a paginação por last_message_at consistente.
         "last_message_at": utcnow(), "last_message_preview": None}
    )


@router.get("", response_model=Page[ConversationOut])
async def list_conversations(db: Db, user: CurrentUser, page: PageQuery,
                             status_: Annotated[ConversationStatus | None, Query(alias="status")] = None):
    filter_ = {"status": status_.value} if status_ else {}
    items, cursor = await ConversationsRepository(db, user["_id"]).list_page(page, filter_, sort_field="last_message_at")
    return Page(items=items, next_cursor=cursor, limit=page.limit)


@router.get("/{conversation_id}", response_model=ConversationOut)
async def get_conversation(conversation_id: str, db: Db, user: CurrentUser):
    return await ConversationsRepository(db, user["_id"]).get(parse_object_id(conversation_id))


@router.patch("/{conversation_id}", response_model=ConversationOut)
async def update_conversation(conversation_id: str, body: ConversationUpdate, db: Db, user: CurrentUser):
    return await ConversationsRepository(db, user["_id"]).update(parse_object_id(conversation_id), body.model_dump(exclude_unset=True))


@router.delete("/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_conversation(conversation_id: str, db: Db, user: CurrentUser) -> None:
    cid = parse_object_id(conversation_id)
    await ConversationsRepository(db, user["_id"]).delete(cid)
    await MessagesRepository(db, user["_id"]).delete_many({"conversation_id": cid})


@router.get("/{conversation_id}/messages", response_model=Page[MessageOut])
async def list_messages(conversation_id: str, db: Db, user: CurrentUser, page: PageQuery):
    """Mensagens em ordem cronológica (mais antigas primeiro)."""
    cid = parse_object_id(conversation_id)
    await ConversationsRepository(db, user["_id"]).ensure_exists(cid)
    items, cursor = await MessagesRepository(db, user["_id"]).list_page(page, {"conversation_id": cid}, direction=1)
    return Page(items=items, next_cursor=cursor, limit=page.limit)


@router.post("/{conversation_id}/messages", response_model=MessageOut, status_code=status.HTTP_201_CREATED)
async def add_message(conversation_id: str, body: MessageCreate, db: Db, user: CurrentUser):
    cid = parse_object_id(conversation_id)
    conversations = ConversationsRepository(db, user["_id"])
    await conversations.ensure_exists(cid)
    message = await MessagesRepository(db, user["_id"]).insert(
        {"conversation_id": cid, "role": MessageRole.USER.value, "content": body.content}
    )
    # Resumo desnormalizado na conversa (atualização atômica com $inc).
    await conversations.col.update_one(
        {"_id": cid, "user_id": user["_id"]},
        {"$inc": {"message_count": 1},
         "$set": {"last_message_at": message["created_at"], "updated_at": message["created_at"],
                  "last_message_preview": body.content[: Limits.MESSAGE_PREVIEW]}},
    )
    # Ponto de integração: gerar resposta do assistente e gravá-la com role="assistant".
    return message

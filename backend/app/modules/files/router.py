"""Metadados de arquivos pessoais.

O conteúdo binário NÃO é guardado no MongoDB (evita documentos grandes e backups
pesados): fica em um object storage (S3, GCS, Azure Blob…) sob `storage_key`.
O fluxo previsto é: POST cria o registro (pending_upload) -> cliente envia o binário via
URL pré-assinada -> POST /complete marca como available.
"""

import re
import uuid
from datetime import datetime

from fastapi import APIRouter, status
from pydantic import Field

from app.core.deps import CurrentUser, Db
from app.core.domain import FileStatus, Limits
from app.db.collections import Col
from app.db.ids import ObjectIdField, parse_object_id
from app.db.models import InputModel, OutputModel
from app.db.pagination import Page, PageQuery
from app.db.repository import UserScopedRepository
from app.modules.journeys.repository import JourneysRepository

router = APIRouter(prefix="/files", tags=["files"])


class FilesRepository(UserScopedRepository):
    collection_name = Col.PERSONAL_FILES
    entity_label = "Arquivo"


class FileCreate(InputModel):
    file_name: str = Field(min_length=1, max_length=Limits.FILE_NAME)
    content_type: str = Field(pattern=r"^[\w.+-]+/[\w.+-]+$", max_length=127)
    size_bytes: int = Field(ge=0, le=Limits.MAX_FILE_SIZE_BYTES)
    checksum_sha256: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")
    journey_id: ObjectIdField | None = None
    description: str | None = Field(default=None, max_length=Limits.SHORT_TEXT)


class FileOut(OutputModel):
    file_name: str
    content_type: str
    size_bytes: int
    checksum_sha256: str | None = None
    status: FileStatus
    journey_id: ObjectIdField | None = None
    description: str | None = None


def _storage_key(user_id, file_name: str) -> str:
    safe = re.sub(r"[^A-Za-z0-9._-]", "_", file_name)[-100:]
    return f"users/{user_id}/{uuid.uuid4().hex}/{safe}"


@router.post("", response_model=FileOut, status_code=status.HTTP_201_CREATED)
async def register_file(body: FileCreate, db: Db, user: CurrentUser):
    if body.journey_id:
        await JourneysRepository(db, user["_id"]).ensure_exists(body.journey_id)
    return await FilesRepository(db, user["_id"]).insert(
        {**body.model_dump(), "status": FileStatus.PENDING_UPLOAD.value,
         "storage_key": _storage_key(user["_id"], body.file_name)}
    )


@router.post("/{file_id}/complete", response_model=FileOut)
async def complete_upload(file_id: str, db: Db, user: CurrentUser):
    # TODO: confirmar no object storage que o objeto existe (HEAD) antes de marcar.
    return await FilesRepository(db, user["_id"]).update(parse_object_id(file_id), {"status": FileStatus.AVAILABLE.value})


@router.get("", response_model=Page[FileOut])
async def list_files(db: Db, user: CurrentUser, page: PageQuery):
    items, cursor = await FilesRepository(db, user["_id"]).list_page(page)
    return Page(items=items, next_cursor=cursor, limit=page.limit)


@router.get("/{file_id}", response_model=FileOut)
async def get_file(file_id: str, db: Db, user: CurrentUser):
    return await FilesRepository(db, user["_id"]).get(parse_object_id(file_id))


@router.delete("/{file_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_file(file_id: str, db: Db, user: CurrentUser) -> None:
    # TODO: remover também o objeto no storage (storage_key).
    await FilesRepository(db, user["_id"]).delete(parse_object_id(file_id))

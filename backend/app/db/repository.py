"""Repositórios base.

`UserScopedRepository` é a peça central do isolamento de dados: TODA leitura e escrita
passa por `_scoped()`, que força `user_id` no filtro. Não existe caminho no repositório
para consultar documentos de outro usuário.
"""

from collections.abc import Mapping
from typing import Any, ClassVar

from bson import ObjectId
from pymongo import DESCENDING, ReturnDocument
from pymongo.asynchronous.collection import AsyncCollection
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import DuplicateKeyError

from app.core.errors import NotFoundError
from app.core.time import utcnow
from app.db.pagination import PageParams, paginate

# Campos que nunca podem ser alterados via update genérico.
PROTECTED_FIELDS = frozenset({"_id", "user_id", "created_at", "updated_at", "schema_version"})


class BaseRepository:
    collection_name: ClassVar[str]
    entity_label: ClassVar[str] = "Registro"
    # Versão do formato do documento. Incremente ao mudar o formato e trate
    # documentos antigos com uma migration (ou leitura tolerante).
    schema_version: ClassVar[int] = 1

    def __init__(self, db: AsyncDatabase) -> None:
        self.db = db
        self.col: AsyncCollection = db[self.collection_name]

    def _not_found(self) -> NotFoundError:
        return NotFoundError(f"{self.entity_label} não encontrado(a).")

    @staticmethod
    def _clean_changes(changes: Mapping[str, Any]) -> dict[str, Any]:
        return {k: v for k, v in changes.items() if k not in PROTECTED_FIELDS and not k.startswith("$")}

    def _stamp_new(self, data: Mapping[str, Any]) -> dict[str, Any]:
        now = utcnow()
        doc = self._clean_changes(data)
        doc.update(created_at=now, updated_at=now, schema_version=self.schema_version)
        return doc


class UserScopedRepository(BaseRepository):
    def __init__(self, db: AsyncDatabase, user_id: ObjectId) -> None:
        if not isinstance(user_id, ObjectId):
            raise TypeError("user_id deve ser ObjectId")
        super().__init__(db)
        self.user_id = user_id

    def _scoped(self, filter_: Mapping[str, Any] | None = None) -> dict[str, Any]:
        scoped = dict(filter_ or {})
        scoped["user_id"] = self.user_id  # sobrescreve qualquer user_id vindo de fora
        return scoped

    async def get(self, doc_id: ObjectId, projection: dict[str, Any] | None = None) -> dict[str, Any]:
        doc = await self.col.find_one(self._scoped({"_id": doc_id}), projection)
        if doc is None:
            raise self._not_found()
        return doc

    async def find_one(self, filter_: Mapping[str, Any]) -> dict[str, Any] | None:
        return await self.col.find_one(self._scoped(filter_))

    async def exists(self, doc_id: ObjectId) -> bool:
        return await self.col.count_documents(self._scoped({"_id": doc_id}), limit=1) > 0

    async def ensure_exists(self, doc_id: ObjectId) -> None:
        if not await self.exists(doc_id):
            raise self._not_found()

    async def list_page(
        self,
        params: PageParams,
        filter_: Mapping[str, Any] | None = None,
        *,
        sort_field: str = "_id",
        direction: int = DESCENDING,
    ) -> tuple[list[dict[str, Any]], str | None]:
        return await paginate(self.col, self._scoped(filter_), params, sort_field=sort_field, direction=direction)

    async def count(self, filter_: Mapping[str, Any] | None = None) -> int:
        return await self.col.count_documents(self._scoped(filter_))

    async def insert(self, data: Mapping[str, Any]) -> dict[str, Any]:
        doc = self._stamp_new(data)
        doc["user_id"] = self.user_id
        result = await self.col.insert_one(doc)
        doc["_id"] = result.inserted_id
        return doc

    async def insert_many(self, items: list[Mapping[str, Any]]) -> list[ObjectId]:
        if not items:
            return []
        docs = [{**self._stamp_new(item), "user_id": self.user_id} for item in items]
        result = await self.col.insert_many(docs, ordered=True)
        return list(result.inserted_ids)

    async def update(
        self, doc_id: ObjectId, changes: Mapping[str, Any], extra_filter: Mapping[str, Any] | None = None
    ) -> dict[str, Any]:
        clean = self._clean_changes(changes)
        if not clean:
            return await self.get(doc_id)
        clean["updated_at"] = utcnow()
        doc = await self.col.find_one_and_update(
            self._scoped({**(extra_filter or {}), "_id": doc_id}),
            {"$set": clean},
            return_document=ReturnDocument.AFTER,
        )
        if doc is None:
            raise self._not_found()
        return doc

    async def upsert_one(self, filter_: Mapping[str, Any], changes: Mapping[str, Any]) -> dict[str, Any]:
        """Atualiza ou cria o documento único que casa com o filtro (ex.: perfil 1:1)."""
        now = utcnow()
        clean = self._clean_changes(changes)
        if clean:
            update = {
                "$set": {**clean, "updated_at": now},
                "$setOnInsert": {"created_at": now, "schema_version": self.schema_version},
            }
        else:  # apenas garante que o documento exista, sem alterar updated_at
            update = {"$setOnInsert": {"created_at": now, "updated_at": now, "schema_version": self.schema_version}}
        for attempt in range(2):
            try:
                return await self.col.find_one_and_update(
                    self._scoped(filter_), update, upsert=True, return_document=ReturnDocument.AFTER
                )
            except DuplicateKeyError:
                # Dois upserts simultâneos: o segundo colide no índice único; repetir vira update.
                if attempt == 1:
                    raise
        raise AssertionError("inalcançável")

    async def delete(self, doc_id: ObjectId) -> None:
        result = await self.col.delete_one(self._scoped({"_id": doc_id}))
        if result.deleted_count == 0:
            raise self._not_found()

    async def delete_many(self, filter_: Mapping[str, Any]) -> int:
        result = await self.col.delete_many(self._scoped(filter_))
        return result.deleted_count

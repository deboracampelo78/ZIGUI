from typing import Any

from bson import ObjectId
from pymongo import ReturnDocument

from app.core.domain import TemplateStatus
from app.core.time import utcnow
from app.db.collections import Col
from app.db.pagination import PageParams, paginate
from app.db.repository import BaseRepository

# Listagem não traz os passos (mantém a resposta pequena).
SUMMARY_PROJECTION = {"steps": 0}


class TemplatesRepository(BaseRepository):
    """Catálogo global (não pertence a um usuário). Passos ficam EMBUTIDOS no template:
    lista limitada, lida sempre junto e alterada raramente (por admins)."""

    collection_name = Col.JOURNEY_TEMPLATES
    entity_label = "Modelo de jornada"

    async def list_page(self, params: PageParams, *, include_unpublished: bool, category: str | None):
        filter_: dict[str, Any] = {} if include_unpublished else {"status": TemplateStatus.PUBLISHED.value}
        if category:
            filter_["category"] = category
        return await paginate(self.col, filter_, params, projection=SUMMARY_PROJECTION)

    async def get(self, template_id: ObjectId, *, include_unpublished: bool = False) -> dict[str, Any]:
        filter_: dict[str, Any] = {"_id": template_id}
        if not include_unpublished:
            filter_["status"] = TemplateStatus.PUBLISHED.value
        doc = await self.col.find_one(filter_)
        if doc is None:
            raise self._not_found()
        return doc

    async def create(self, data: dict[str, Any], created_by: ObjectId) -> dict[str, Any]:
        doc = self._stamp_new({**data, "version": 1, "created_by": created_by})
        result = await self.col.insert_one(doc)
        doc["_id"] = result.inserted_id
        return doc

    async def update(self, template_id: ObjectId, changes: dict[str, Any]) -> dict[str, Any]:
        clean = self._clean_changes(changes)
        clean.pop("version", None)
        update: dict[str, Any] = {"$set": {**clean, "updated_at": utcnow()}}
        if "steps" in clean:
            # Jornadas já criadas guardam template_version e não são afetadas.
            update["$inc"] = {"version": 1}
        doc = await self.col.find_one_and_update({"_id": template_id}, update, return_document=ReturnDocument.AFTER)
        if doc is None:
            raise self._not_found()
        return doc

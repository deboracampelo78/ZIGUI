from typing import TYPE_CHECKING, Any

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.core.errors import ConflictError

from app.core.domain import UserRole, UserStatus
from app.core.time import utcnow
from app.db.collections import USER_OWNED, Col
from app.db.repository import BaseRepository, UserScopedRepository

if TYPE_CHECKING:
    from app.core.security import GoogleIdentity


def normalize_email(email: str) -> str:
    return email.strip().lower()


class UsersRepository(BaseRepository):
    """Collection `users`: identidade e acesso apenas (documento enxuto). Sem senha:
    o login é feito com Google (`google_sub` = id permanente da conta Google).
    Perfil e preferências ficam em collections 1:1 separadas."""

    collection_name = Col.USERS
    entity_label = "Usuário"

    async def upsert_from_google(self, identity: "GoogleIdentity") -> tuple[dict[str, Any], bool]:
        """Encontra o usuário pela conta Google (sub) ou pelo e-mail verificado; senão cria.
        Retorna (usuário, criado_agora)."""
        now = utcnow()
        email = normalize_email(identity.email)
        for _ in range(2):
            user = await self.col.find_one_and_update(
                {"google_sub": identity.sub},
                {"$set": {"email": email, "last_login_at": now, "updated_at": now}},
                return_document=ReturnDocument.AFTER,
            )
            if user:
                return user, False
            doc = self._stamp_new({
                "email": email,
                "google_sub": identity.sub,
                "status": UserStatus.ACTIVE.value,
                "roles": [UserRole.USER.value],
                "last_login_at": now,
            })
            try:
                result = await self.col.insert_one(doc)
            except DuplicateKeyError:
                # Primeiro login simultâneo (duas abas): a outra requisição criou; tenta de novo.
                # Se persistir, o e-mail pertence a outra conta Google -> conflito.
                continue
            doc["_id"] = result.inserted_id
            return doc, True
        raise ConflictError("Este e-mail já está vinculado a outra conta Google.")

    async def find_by_email(self, email: str) -> dict[str, Any] | None:
        return await self.col.find_one({"email": normalize_email(email)})

    async def get_by_id(self, user_id: ObjectId) -> dict[str, Any]:
        doc = await self.col.find_one({"_id": user_id})
        if doc is None:
            raise self._not_found()
        return doc

    async def purge_user(self, user_id: ObjectId) -> dict[str, int]:
        """Remove todos os dados do usuário (direito de exclusão – LGPD).
        audit_logs são mantidos até expirar pelo TTL (obrigação legal/segurança)."""
        deleted: dict[str, int] = {}
        for col in USER_OWNED:
            result = await self.db[col].delete_many({"user_id": user_id})
            deleted[col.value] = result.deleted_count
        result = await self.col.delete_one({"_id": user_id})
        deleted[Col.USERS.value] = result.deleted_count
        return deleted


class ProfilesRepository(UserScopedRepository):
    collection_name = Col.USER_PROFILES
    entity_label = "Perfil"

    async def get_or_create(self) -> dict[str, Any]:
        return await self.upsert_one({}, {})

    async def update_profile(self, changes: dict[str, Any]) -> dict[str, Any]:
        return await self.upsert_one({}, changes)


class PreferencesRepository(UserScopedRepository):
    collection_name = Col.USER_PREFERENCES
    entity_label = "Preferências"

    async def get_or_create(self) -> dict[str, Any]:
        return await self.upsert_one({}, {})

    async def update_preferences(self, changes: dict[str, Any]) -> dict[str, Any]:
        return await self.upsert_one({}, changes)

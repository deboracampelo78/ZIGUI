from datetime import timedelta
from typing import Any

from bson import ObjectId

from app.core.config import get_settings
from app.core.domain import NotificationKind
from app.core.time import utcnow
from app.db.collections import Col
from app.db.repository import UserScopedRepository


class NotificationsRepository(UserScopedRepository):
    """Notificações expiram automaticamente via índice TTL em `expires_at`."""

    collection_name = Col.NOTIFICATIONS
    entity_label = "Notificação"

    async def notify(self, kind: NotificationKind, title: str, body: str | None = None,
                     link: str | None = None) -> dict[str, Any]:
        expires = utcnow() + timedelta(days=get_settings().notification_retention_days)
        return await self.insert(
            {"kind": kind.value, "title": title, "body": body, "link": link, "read_at": None, "expires_at": expires}
        )

    async def mark_read(self, notification_id: ObjectId) -> dict[str, Any]:
        return await self.update(notification_id, {"read_at": utcnow()})

    async def mark_all_read(self) -> int:
        now = utcnow()
        result = await self.col.update_many(
            self._scoped({"read_at": None}), {"$set": {"read_at": now, "updated_at": now}}
        )
        return result.modified_count

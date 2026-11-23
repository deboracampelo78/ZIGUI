"""Trilha de auditoria (append-only, com expiração via TTL).

Falhas ao gravar auditoria são logadas mas não derrubam a operação do usuário.
Nunca registre conteúdo sensível (senhas, textos do diário, mensagens) em metadata.
"""

import logging
from datetime import timedelta
from typing import Any

from bson import ObjectId
from fastapi import Request
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import PyMongoError

from app.core.config import get_settings
from app.core.time import utcnow
from app.db.collections import Col

logger = logging.getLogger("zigui.audit")


async def record_audit(
    db: AsyncDatabase,
    *,
    action: str,
    user_id: ObjectId | None,
    entity_type: str | None = None,
    entity_id: ObjectId | None = None,
    metadata: dict[str, Any] | None = None,
    request: Request | None = None,
) -> None:
    now = utcnow()
    entry = {
        "user_id": user_id,
        "action": action,
        "entity_type": entity_type,
        "entity_id": entity_id,
        "metadata": metadata or {},
        "ip": request.client.host if request and request.client else None,
        "user_agent": (request.headers.get("user-agent") or "")[:500] if request else None,
        "created_at": now,
        "expires_at": now + timedelta(days=get_settings().audit_log_retention_days),
        "schema_version": 1,
    }
    try:
        await db[Col.AUDIT_LOGS].insert_one(entry)
    except PyMongoError:
        logger.exception("Falha ao registrar auditoria (action=%s)", action)

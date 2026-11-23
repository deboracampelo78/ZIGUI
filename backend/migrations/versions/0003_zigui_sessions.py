"""ZIGUI V1: collection de sessões de micro-respiro e campo `plan` (free/pro) nos usuários."""

from app.db.schema_sync import sync_schema

description = "Cria zigui_sessions (validador + índices) e aceita users.plan"


async def up(db) -> None:
    # sync_schema é idempotente: cria o que falta e reaplica os validadores.
    await sync_schema(db)


async def down(db) -> None:
    from app.core.config import get_settings

    if get_settings().environment == "production":
        raise RuntimeError("Reverter esta migration em produção apagaria as sessões dos usuários.")
    await db.drop_collection("zigui_sessions")

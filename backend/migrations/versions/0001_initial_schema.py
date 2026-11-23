"""Cria collections, validadores e índices iniciais do Zigui."""

from app.db.schema_sync import sync_schema

description = "Schema inicial: collections, validadores $jsonSchema e índices"


async def up(db) -> None:
    await sync_schema(db)


async def down(db) -> None:
    # Reversão do schema inicial = remover as collections. Só em desenvolvimento!
    from app.core.config import get_settings

    if get_settings().environment == "production":
        raise RuntimeError("Reverter o schema inicial em produção não é permitido.")
    for name in await db.list_collection_names():
        if name != "schema_migrations":
            await db.drop_collection(name)

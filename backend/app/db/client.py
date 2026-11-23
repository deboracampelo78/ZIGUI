"""Ciclo de vida da conexão com o MongoDB (um único AsyncMongoClient por processo)."""

import logging

from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from app.core.config import Settings
from app.core.errors import ServiceUnavailableError

logger = logging.getLogger("zigui.db")

_client: AsyncMongoClient | None = None
_db: AsyncDatabase | None = None


def build_client(settings: Settings) -> AsyncMongoClient:
    return AsyncMongoClient(
        settings.mongodb_uri.get_secret_value(),
        appname=settings.mongodb_app_name,
        maxPoolSize=settings.mongodb_max_pool_size,
        minPoolSize=settings.mongodb_min_pool_size,
        serverSelectionTimeoutMS=settings.mongodb_server_selection_timeout_ms,
        timeoutMS=settings.mongodb_timeout_ms,
        tz_aware=True,  # datetimes voltam com tzinfo=UTC
        uuidRepresentation="standard",
        retryWrites=True,
        retryReads=True,
    )


async def connect(settings: Settings) -> AsyncDatabase:
    global _client, _db
    if _db is not None:
        return _db
    client = build_client(settings)
    try:
        await client.admin.command("ping")
    except Exception:
        await client.close()
        raise
    _client, _db = client, client[settings.mongodb_database]
    logger.info("Conectado ao MongoDB (database=%s)", settings.mongodb_database)
    return _db


async def disconnect() -> None:
    global _client, _db
    if _client is not None:
        await _client.close()
    _client, _db = None, None


def get_database() -> AsyncDatabase:
    if _db is None:
        raise ServiceUnavailableError("Banco de dados não inicializado.")
    return _db


def get_client() -> AsyncMongoClient:
    if _client is None:
        raise ServiceUnavailableError("Banco de dados não inicializado.")
    return _client

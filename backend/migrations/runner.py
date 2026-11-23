"""Runner de migrations versionadas do Zigui.

Cada arquivo em migrations/versions/NNNN_descricao.py define:
    description: str
    async def up(db) -> None
    async def down(db) -> None   (opcional)

Estado: collection `schema_migrations` (_id = versão). Um documento de lock impede que
duas execuções rodem ao mesmo tempo (ex.: dois pods subindo juntos).
Após aplicar as pendentes, `sync_schema` converge validadores e índices declarativos.

Uso (a partir de backend/):
    python -m migrations status
    python -m migrations up
    python -m migrations down --to 0001
    python -m migrations sync
"""

import argparse
import asyncio
import importlib
import logging
import pkgutil
import re
import socket
from dataclasses import dataclass
from datetime import timedelta
from types import ModuleType

from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import DuplicateKeyError

from app.core.config import get_settings
from app.core.time import utcnow
from app.db.client import build_client
from app.db.collections import Col
from app.db.schema_sync import sync_schema

logger = logging.getLogger("zigui.migrations")

VERSION_RE = re.compile(r"^(\d{4})_[a-z0-9_]+$")
LOCK_ID = "__lock__"
LOCK_TTL = timedelta(minutes=30)


@dataclass(frozen=True)
class Migration:
    version: str
    name: str
    module: ModuleType

    @property
    def description(self) -> str:
        return getattr(self.module, "description", self.name)


def discover() -> list[Migration]:
    import migrations.versions as pkg

    found = []
    for info in pkgutil.iter_modules(pkg.__path__):
        match = VERSION_RE.match(info.name)
        if not match:
            continue
        module = importlib.import_module(f"{pkg.__name__}.{info.name}")
        if not callable(getattr(module, "up", None)):
            raise RuntimeError(f"Migration {info.name} não define up(db)")
        found.append(Migration(match.group(1), info.name, module))
    versions = [m.version for m in found]
    if len(versions) != len(set(versions)):
        raise RuntimeError(f"Versões de migration duplicadas: {versions}")
    return sorted(found, key=lambda m: m.version)


async def applied_versions(db: AsyncDatabase) -> set[str]:
    cursor = db[Col.SCHEMA_MIGRATIONS].find({"_id": {"$ne": LOCK_ID}}, {"_id": 1})
    return {doc["_id"] async for doc in cursor}


async def _acquire_lock(db: AsyncDatabase) -> None:
    col = db[Col.SCHEMA_MIGRATIONS]
    now = utcnow()
    # Lock expirado (processo morreu) pode ser retomado.
    await col.delete_one({"_id": LOCK_ID, "acquired_at": {"$lt": now - LOCK_TTL}})
    try:
        await col.insert_one({"_id": LOCK_ID, "owner": socket.gethostname(), "acquired_at": now})
    except DuplicateKeyError as exc:
        raise RuntimeError("Outra execução de migrations está em andamento (lock ativo).") from exc


async def _release_lock(db: AsyncDatabase) -> None:
    await db[Col.SCHEMA_MIGRATIONS].delete_one({"_id": LOCK_ID})


async def migrate_up(db: AsyncDatabase, target: str | None = None) -> list[str]:
    await _acquire_lock(db)
    try:
        done = await applied_versions(db)
        applied: list[str] = []
        for m in discover():
            if m.version in done or (target and m.version > target):
                continue
            logger.info("Aplicando %s — %s", m.name, m.description)
            started = utcnow()
            await m.module.up(db)
            await db[Col.SCHEMA_MIGRATIONS].insert_one(
                {"_id": m.version, "name": m.name, "description": m.description,
                 "applied_at": utcnow(), "duration_ms": int((utcnow() - started).total_seconds() * 1000)}
            )
            applied.append(m.name)
        report = await sync_schema(db)
        logger.info("Schema sincronizado: %s", report)
        return applied
    finally:
        await _release_lock(db)


async def migrate_down(db: AsyncDatabase, target: str) -> list[str]:
    await _acquire_lock(db)
    try:
        done = await applied_versions(db)
        reverted: list[str] = []
        for m in reversed(discover()):
            if m.version not in done or m.version <= target:
                continue
            down = getattr(m.module, "down", None)
            if not callable(down):
                raise RuntimeError(f"Migration {m.name} não é reversível (sem down).")
            logger.info("Revertendo %s", m.name)
            await down(db)
            await db[Col.SCHEMA_MIGRATIONS].delete_one({"_id": m.version})
            reverted.append(m.name)
        return reverted
    finally:
        await _release_lock(db)


async def _main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m migrations")
    sub = parser.add_subparsers(dest="cmd", required=True)
    up = sub.add_parser("up", help="aplica migrations pendentes e sincroniza schema")
    up.add_argument("--to", help="versão alvo (inclusiva)")
    down = sub.add_parser("down", help="reverte até a versão alvo (exclusiva)")
    down.add_argument("--to", required=True)
    sub.add_parser("status")
    sub.add_parser("sync", help="apenas sincroniza validadores e índices")
    args = parser.parse_args(argv)

    settings = get_settings()
    client = build_client(settings)
    db = client[settings.mongodb_database]
    try:
        if args.cmd == "up":
            print("Aplicadas:", await migrate_up(db, args.to) or "nenhuma pendente")
        elif args.cmd == "down":
            print("Revertidas:", await migrate_down(db, args.to) or "nada a reverter")
        elif args.cmd == "sync":
            print(await sync_schema(db))
        else:
            done = await applied_versions(db)
            for m in discover():
                print(f"[{'x' if m.version in done else ' '}] {m.name} — {m.description}")
    finally:
        await client.close()


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    asyncio.run(_main())

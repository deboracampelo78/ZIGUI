"""Converge o banco para o estado declarado em validators.py e indexes.py.

Idempotente e não destrutivo: cria collections ausentes, (re)aplica validadores e cria
índices ausentes. NÃO remove índices — remoções e renomeações devem ser feitas por uma
migration versionada explícita (migrations/versions). Índices sobrando são reportados.
"""

import logging
from dataclasses import dataclass, field

from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import OperationFailure

from app.db.collections import Col
from app.db.indexes import INDEXES
from app.db.validators import VALIDATORS

logger = logging.getLogger("zigui.schema")


@dataclass
class SyncReport:
    created_collections: list[str] = field(default_factory=list)
    created_indexes: list[str] = field(default_factory=list)
    unmanaged_indexes: list[str] = field(default_factory=list)


async def sync_schema(db: AsyncDatabase) -> SyncReport:
    report = SyncReport()
    existing = set(await db.list_collection_names())

    for col in Col:
        if col == Col.SCHEMA_MIGRATIONS:
            continue
        validator = VALIDATORS.get(col)
        opts = {"validator": validator, "validationLevel": "strict", "validationAction": "error"} if validator else {}
        if col.value not in existing:
            await db.create_collection(col.value, **opts)
            report.created_collections.append(col.value)
        elif validator:
            await db.command({"collMod": col.value, **opts})

        models = INDEXES.get(col, [])
        current = await db[col.value].index_information()
        missing = [m for m in models if m.document["name"] not in current]
        if missing:
            try:
                names = await db[col.value].create_indexes(missing)
            except OperationFailure as exc:
                # Ex.: índice com mesmo nome e definição diferente -> exige migration explícita.
                raise RuntimeError(f"Falha ao criar índices em {col.value}: {exc}") from exc
            report.created_indexes += [f"{col.value}.{n}" for n in names]
        declared = {m.document["name"] for m in models} | {"_id_"}
        report.unmanaged_indexes += [f"{col.value}.{n}" for n in current if n not in declared]

    if report.unmanaged_indexes:
        logger.warning("Índices não declarados em indexes.py: %s", report.unmanaged_indexes)
    return report

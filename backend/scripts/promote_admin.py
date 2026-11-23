"""Concede o papel admin a um usuário existente.  Uso: python scripts/promote_admin.py email@exemplo.com"""

import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings  # noqa: E402
from app.core.time import utcnow  # noqa: E402
from app.db.client import build_client  # noqa: E402
from app.modules.users.repository import normalize_email  # noqa: E402


async def main(email: str) -> int:
    settings = get_settings()
    client = build_client(settings)
    try:
        result = await client[settings.mongodb_database].users.update_one(
            {"email": normalize_email(email)},
            {"$addToSet": {"roles": "admin"}, "$set": {"updated_at": utcnow()}},
        )
    finally:
        await client.close()
    print("Promovido." if result.matched_count else "Usuário não encontrado.")
    return 0 if result.matched_count else 1


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__)
        raise SystemExit(2)
    raise SystemExit(asyncio.run(main(sys.argv[1])))

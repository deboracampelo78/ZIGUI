"""Backup lógico do banco do Zigui com mongodump (MongoDB Database Tools).

- Lê MONGODB_URI / MONGODB_DATABASE do ambiente (.env); a URI é passada ao mongodump por
  um arquivo --config temporário, para não aparecer na lista de processos.
- Gera um único arquivo compactado: <BACKUP_DIR>/zigui-<db>-<UTC>.archive.gz
- Remove backups mais antigos que BACKUP_RETENTION_DAYS.

Em produção no Atlas, a estratégia PRIMÁRIA é o Cloud Backup com Point-in-Time Recovery
(ver docs/database.md); este script é complementar (cópia offsite, dev, self-hosted).

Uso (a partir de backend/):  python scripts/backup.py [--out DIR] [--keep-days N]
"""

import argparse
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import UTC, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings  # noqa: E402


def write_config(uri: str) -> str:
    fd, path = tempfile.mkstemp(prefix="zigui-mongo-", suffix=".yaml")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write(f'uri: "{uri}"\n')
    os.chmod(path, 0o600)
    return path


def prune(directory: Path, keep_days: int) -> list[Path]:
    limit = datetime.now(UTC) - timedelta(days=keep_days)
    removed = []
    for file in directory.glob("zigui-*.archive.gz"):
        if datetime.fromtimestamp(file.stat().st_mtime, UTC) < limit:
            file.unlink()
            removed.append(file)
    return removed


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", default=os.getenv("BACKUP_DIR", "./backups"))
    parser.add_argument("--keep-days", type=int, default=int(os.getenv("BACKUP_RETENTION_DAYS", "14")))
    args = parser.parse_args()

    if not shutil.which("mongodump"):
        print("mongodump não encontrado. Instale o MongoDB Database Tools.", file=sys.stderr)
        return 2

    settings = get_settings()
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    archive = out_dir / f"zigui-{settings.mongodb_database}-{stamp}.archive.gz"

    config = write_config(settings.mongodb_uri.get_secret_value())
    try:
        cmd = ["mongodump", f"--config={config}", f"--db={settings.mongodb_database}",
               f"--archive={archive}", "--gzip"]
        # --oplog garante snapshot consistente, mas só vale para dump da instância inteira.
        result = subprocess.run(cmd, check=False)
    finally:
        os.remove(config)

    if result.returncode != 0:
        archive.unlink(missing_ok=True)
        print("Falha no backup.", file=sys.stderr)
        return result.returncode

    print(f"Backup criado: {archive} ({archive.stat().st_size / 1024:.1f} KiB)")
    for old in prune(out_dir, args.keep_days):
        print(f"Removido por retenção: {old}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

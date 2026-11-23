"""Restaura um backup gerado por scripts/backup.py (mongorestore).

Por segurança, restaura por padrão em um banco NOVO (<db>_restore_<UTC>), para validar
os dados antes de qualquer troca. Sobrescrever o banco configurado exige
--target igual ao MONGODB_DATABASE, --drop e --yes.

Uso (a partir de backend/):
    python scripts/restore.py backups/zigui-zigui_dev-20261122T030000Z.archive.gz
    python scripts/restore.py <arquivo> --target zigui_dev --drop --yes
"""

import argparse
import re
import shutil
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings  # noqa: E402
from scripts.backup import write_config  # noqa: E402

ARCHIVE_RE = re.compile(r"^zigui-(?P<db>[A-Za-z0-9_-]+)-\d{8}T\d{6}Z\.archive\.gz$")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--target", help="banco de destino (padrão: <db>_restore_<UTC>)")
    parser.add_argument("--drop", action="store_true", help="apaga collections existentes no destino")
    parser.add_argument("--yes", action="store_true", help="confirma operação destrutiva")
    args = parser.parse_args()

    if not shutil.which("mongorestore"):
        print("mongorestore não encontrado. Instale o MongoDB Database Tools.", file=sys.stderr)
        return 2
    match = ARCHIVE_RE.match(args.archive.name)
    if not args.archive.is_file() or not match:
        print("Arquivo de backup inválido.", file=sys.stderr)
        return 2

    settings = get_settings()
    source_db = match.group("db")
    target = args.target or f"{settings.mongodb_database}_restore_{datetime.now(UTC):%Y%m%dT%H%M%S}"
    if args.drop and not args.yes:
        print("--drop exige --yes.", file=sys.stderr)
        return 2
    if target == settings.mongodb_database and not (args.drop and args.yes):
        print("Restaurar sobre o banco ativo exige --drop --yes.", file=sys.stderr)
        return 2

    config = write_config(settings.mongodb_uri.get_secret_value())
    try:
        cmd = ["mongorestore", f"--config={config}", f"--archive={args.archive}", "--gzip",
               f"--nsInclude={source_db}.*", f"--nsFrom={source_db}.*", f"--nsTo={target}.*"]
        if args.drop:
            cmd.append("--drop")
        result = subprocess.run(cmd, check=False)
    finally:
        Path(config).unlink(missing_ok=True)

    if result.returncode == 0:
        print(f"Restaurado em '{target}'. Rode `python -m migrations status` apontando para ele para conferir.")
    return result.returncode


if __name__ == "__main__":
    raise SystemExit(main())

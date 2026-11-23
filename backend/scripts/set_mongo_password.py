"""Grava a senha do MongoDB no backend/.env sem exibi-la na tela.

Uso (a partir da pasta backend):  python scripts/set_mongo_password.py
"""

import getpass
from pathlib import Path
from urllib.parse import quote

ENV = Path(__file__).resolve().parents[1] / ".env"


def main() -> int:
    lines = ENV.read_text(encoding="utf-8").splitlines()
    idx = next((i for i, line in enumerate(lines) if line.startswith("MONGODB_URI=")), None)
    if idx is None:
        print("Linha MONGODB_URI não encontrada no .env.")
        return 1

    uri = lines[idx].split("=", 1)[1]
    scheme, sep, rest = uri.partition("://")
    creds, at, host = rest.partition("@")
    if not sep or not at:
        print("O endereço do MongoDB no .env está em formato inesperado.")
        return 1
    user = creds.split(":", 1)[0]

    password = getpass.getpass(f"Cole a senha do usuário {user} e aperte Enter (ela não aparece): ").strip()
    if not password:
        print("Nenhuma senha informada. Nada foi alterado.")
        return 1

    lines[idx] = f"MONGODB_URI={scheme}://{user}:{quote(password, safe='')}@{host}"
    ENV.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("Senha gravada no .env com sucesso.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

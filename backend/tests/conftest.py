import os
import uuid

# Configuração de teste ANTES de importar a aplicação. Nunca aponte para produção.
os.environ["MONGODB_URI"] = os.getenv("TEST_MONGODB_URI", "mongodb://localhost:27017/?directConnection=true")
os.environ["MONGODB_DATABASE"] = f"zigui_test_{uuid.uuid4().hex[:8]}"
os.environ["MONGODB_SERVER_SELECTION_TIMEOUT_MS"] = os.getenv("TEST_MONGODB_TIMEOUT_MS", "10000")
os.environ["JWT_SECRET"] = "test-secret-" + "x" * 40
os.environ["GOOGLE_CLIENT_ID"] = "1234567890-teste.apps.googleusercontent.com"
os.environ["SESSION_COOKIE_SECURE"] = "false"
os.environ["ENVIRONMENT"] = "test"

import pytest  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.core.errors import UnauthorizedError  # noqa: E402
from app.core.security import GoogleIdentity  # noqa: E402
from app.db import client as mongo  # noqa: E402


async def fake_google_verifier(credential: str, _settings) -> GoogleIdentity:
    """Simula o Google: credencial no formato 'fake|<sub>|<email>'."""
    parts = credential.split("|")
    if len(parts) != 3 or parts[0] != "fake":
        raise UnauthorizedError("Login com Google inválido ou expirado.")
    return GoogleIdentity(sub=parts[1], email=parts[2], name="Pessoa Teste", picture="https://exemplo.com/foto.png")


@pytest.fixture(scope="session")
async def db():
    settings = get_settings()
    try:
        database = await mongo.connect(settings)
    except Exception as exc:  # noqa: BLE001
        pytest.skip(f"MongoDB indisponível para testes de integração: {exc!r}")
    from migrations.runner import migrate_up

    await migrate_up(database)
    yield database
    await mongo.get_client().drop_database(settings.mongodb_database)
    await mongo.disconnect()


@pytest.fixture(scope="session")
async def app(db):
    from app.main import app as fastapi_app
    from app.modules.auth.router import get_google_verifier

    fastapi_app.dependency_overrides[get_google_verifier] = lambda: fake_google_verifier
    yield fastapi_app
    fastapi_app.dependency_overrides.clear()


def new_client(app) -> AsyncClient:
    """Cada usuário de teste tem o próprio cliente (e, portanto, o próprio cookie de sessão)."""
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test/api/v1",
                       headers={"X-Zigui-Client": "tests"})


@pytest.fixture
async def anon(app):
    async with new_client(app) as client:
        yield client


@pytest.fixture
async def login(app):
    clients: list[AsyncClient] = []

    async def _login(email: str | None = None, sub: str | None = None) -> AsyncClient:
        client = new_client(app)
        clients.append(client)
        sub = sub or uuid.uuid4().hex
        email = email or f"user-{sub[:10]}@zigui.test"
        resp = await client.post("/auth/google", json={"credential": f"fake|{sub}|{email}"})
        assert resp.status_code == 200, resp.text
        client.user = resp.json()  # type: ignore[attr-defined]
        return client

    yield _login
    for client in clients:
        await client.aclose()

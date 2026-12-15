"""Testes que não precisam de MongoDB."""

import base64
import pytest
from bson import ObjectId, Regex, json_util

from app.core.config import get_settings
from app.core.errors import InvalidInputError, NotFoundError, UnauthorizedError
from app.core.security import create_session_token, decode_session_token
from app.core.time import utcnow
from app.db.collections import USER_OWNED, Col
from app.db.ids import parse_object_id
from app.db.indexes import CROSS_USER_INDEXES, INDEXES
from app.db.pagination import decode_cursor, encode_cursor
from app.db.repository import UserScopedRepository
from app.db.validators import VALIDATORS


def test_cursor_roundtrip_preserves_types():
    oid, now = ObjectId(), utcnow()
    assert decode_cursor(encode_cursor(now, oid)) == (now, oid)
    assert decode_cursor(encode_cursor(7, oid)) == (7, oid)


@pytest.mark.parametrize("bad", ["", "%%%", "bm90LWpzb24", base64.urlsafe_b64encode(b'{"v": 1}').decode()])
def test_invalid_cursor_rejected(bad):
    with pytest.raises(InvalidInputError):
        decode_cursor(bad)


def test_cursor_cannot_inject_operators():
    raw = json_util.dumps({"v": Regex(".*"), "id": ObjectId()}, json_options=json_util.CANONICAL_JSON_OPTIONS)
    with pytest.raises(InvalidInputError):
        decode_cursor(base64.urlsafe_b64encode(raw.encode()).decode())


def test_parse_object_id():
    oid = ObjectId()
    assert parse_object_id(str(oid)) == oid
    with pytest.raises(NotFoundError):
        parse_object_id("nao-e-um-id")


def test_jwt_roundtrip_and_tamper():
    settings = get_settings()
    uid = ObjectId()
    token = create_session_token(uid, settings)
    assert decode_session_token(token, settings) == uid
    with pytest.raises(UnauthorizedError):
        decode_session_token(token[:-2] + "xx", settings)


def test_scoped_repository_forces_user_id():
    class Repo(UserScopedRepository):
        collection_name = "x"

    owner, intruder = ObjectId(), ObjectId()
    repo = Repo({"x": None}, owner)  # type: ignore[arg-type]
    assert repo._scoped({"user_id": intruder, "a": 1}) == {"user_id": owner, "a": 1}
    assert "user_id" not in repo._clean_changes({"user_id": intruder, "_id": 1, "$where": "x", "ok": 1})


def test_every_collection_has_validator_and_indexes():
    managed = {c for c in Col if c != Col.SCHEMA_MIGRATIONS}
    assert set(VALIDATORS) == managed
    assert set(INDEXES) == managed


def test_user_owned_collections_require_user_id_and_index_it_first():
    for col in USER_OWNED:
        assert "user_id" in VALIDATORS[col]["$jsonSchema"]["required"], col
        query_indexes = [m for m in INDEXES[col] if "expireAfterSeconds" not in m.document
                         and (col, m.document["name"]) not in CROSS_USER_INDEXES]
        for model in query_indexes:
            assert next(iter(model.document["key"])) == "user_id", f"{col}.{model.document['name']}"


def test_users_validator_forbids_passwords():
    props = VALIDATORS[Col.USERS]["$jsonSchema"]["properties"]
    assert props["password"] == {"not": {}} and props["password_hash"] == {"not": {}}
    assert "google_sub" in VALIDATORS[Col.USERS]["$jsonSchema"]["required"]


def test_spa_serves_files_index_fallback_and_never_api(tmp_path):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.core.errors import register_error_handlers
    from app.main import mount_spa

    (tmp_path / "index.html").write_text("<html>zigui</html>", encoding="utf-8")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "app-abc123.js").write_text("console.log(1)", encoding="utf-8")
    (tmp_path.parent / "segredo.env").write_text("SENHA=1", encoding="utf-8")

    app = FastAPI()
    register_error_handlers(app)
    mount_spa(app, tmp_path)
    client = TestClient(app)

    js = client.get("/assets/app-abc123.js")
    assert js.status_code == 200 and js.headers["content-type"].startswith("text/javascript")
    assert "immutable" in js.headers["cache-control"]
    page = client.get("/pulso")  # rota do React -> index.html
    assert page.status_code == 200 and "zigui" in page.text and page.headers["cache-control"] == "no-cache"
    assert client.get("/api/v1/nao-existe").status_code == 404  # API nunca vira tela
    assert "SENHA" not in client.get("/..%2fsegredo.env").text  # sem sair da pasta


def test_share_preview_has_state_title_and_absolute_image(tmp_path):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.main import mount_spa

    (tmp_path / "index.html").write_text(
        '<html><head><meta property="og:title" content="ZIGUI" />'
        '<meta property="og:image" content="/pwa-512x512.png" /><title>Zigui</title>'
        '<meta name="description" content="Zigui padrão" /></head><body></body></html>',
        encoding="utf-8",
    )
    app = FastAPI()
    mount_spa(app, tmp_path)
    client = TestClient(app, base_url="https://zigui.exemplo")

    gift = client.get("/pulso?estado=eyes&presente=1").text
    assert 'content="Um ZIGUI para você: Descansar a vista"' in gift
    assert 'content="https://zigui.exemplo/pwa-512x512.png"' in gift
    assert "<title>Um ZIGUI para você: Descansar a vista</title>" in gift  # Teams usa o <title>
    assert "Zigui padrão" not in gift
    assert 'property="og:url" content="https://zigui.exemplo/pulso?estado=eyes&amp;presente=1"' in gift
    assert 'content="ZIGUI"' in client.get("/pulso?estado=nao-existe").text  # sem situação: título padrão
    assert "<script>" not in client.get('/pulso?estado=eyes&x="><script>').text  # sem injeção de HTML
    assert "ZIGUI · Descansar a vista" in client.get("/pulso?estado=eyes").text
    short = client.get("/z/meditate").text  # link curto de envio
    assert "<title>Um ZIGUI para você: Meditação</title>" in short
    assert "<title>Zigui</title>" in client.get("/z/nao-existe").text


def test_share_labels_cover_every_state_and_match_frontend():
    import re
    from pathlib import Path

    from app.core.domain import ZiguiState
    from app.modules.zigui.preview import STATE_LABELS

    source = (Path(__file__).resolve().parents[2] / "frontend" / "src" / "zigui.ts").read_text(encoding="utf-8")
    front = dict(re.findall(r'id: "([a-z]+)", group: "[a-z]+", label: "([^"]+)"', source))
    # Situações retiradas do app continuam no enum só para validar sessões antigas.
    assert set(STATE_LABELS) == set(ZiguiState) - {ZiguiState.STUCK, ZiguiState.CONFIDENCE}
    assert {k.value: v for k, v in STATE_LABELS.items()} == front

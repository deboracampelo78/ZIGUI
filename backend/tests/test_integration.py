"""Testes contra um MongoDB real (pulados se não houver um acessível).

Rodar:  TEST_MONGODB_URI="mongodb://localhost:27017/?directConnection=true" pytest
O Google é simulado (ver conftest.fake_google_verifier).
"""

import pytest
from bson import ObjectId
from pymongo.errors import WriteError

from app.core.time import utcnow
from app.db.collections import Col
from tests.conftest import new_client

pytestmark = pytest.mark.integration


async def test_google_login_creates_user_and_session(app, login, db):
    client = await login(email="Maria@Gmail.com", sub="google-123")
    me = (await client.get("/auth/me")).json()
    assert me["email"] == "maria@gmail.com" and "google_sub" not in me
    profile = (await client.get("/me/profile")).json()
    assert profile["display_name"] == "Pessoa Teste" and profile["avatar_url"].startswith("https://")

    # Segundo login com a mesma conta Google não duplica o usuário.
    again = await login(email="maria@gmail.com", sub="google-123")
    assert again.user["id"] == me["id"]
    assert await db[Col.USERS].count_documents({"google_sub": "google-123"}) == 1

    # Mesmo e-mail com OUTRA conta Google é recusado.
    async with new_client(app) as other:
        resp = await other.post("/auth/google", json={"credential": "fake|outro-sub|maria@gmail.com"})
        assert resp.status_code == 409


async def test_no_password_is_ever_stored(db, login):
    client = await login()
    doc = await db[Col.USERS].find_one({"_id": ObjectId(client.user["id"])})
    assert "password" not in doc and "password_hash" not in doc and doc["google_sub"]


async def test_invalid_google_credential_rejected(anon):
    resp = await anon.post("/auth/google", json={"credential": "token-falsificado-qualquer"})
    assert resp.status_code == 401


async def test_unauthenticated_csrf_and_logout(anon, login):
    assert (await anon.get("/journeys")).status_code == 401
    client = await login()
    # Sem o cabeçalho X-Zigui-Client, alterações são recusadas (proteção CSRF).
    resp = await client.post("/tasks", json={"title": "x"}, headers={"X-Zigui-Client": ""})
    assert resp.status_code == 403
    assert (await client.post("/auth/logout")).status_code == 204
    assert (await client.get("/auth/me")).status_code == 401


async def test_data_is_isolated_between_users(login):
    alice, bob = await login(), await login()
    journey = (await alice.post("/journeys", json={"title": "Jornada da Alice"})).json()
    url = f"/journeys/{journey['id']}"

    assert (await bob.get(url)).status_code == 404
    assert (await bob.patch(url, json={"title": "x"})).status_code == 404
    assert (await bob.delete(url)).status_code == 404
    assert (await bob.get("/journeys")).json()["items"] == []
    # Bob não pode referenciar a jornada da Alice.
    assert (await bob.post("/tasks", json={"title": "t", "journey_id": journey["id"]})).status_code == 404
    # A jornada da Alice continua intacta.
    assert (await alice.get(url)).json()["title"] == "Jornada da Alice"


async def test_journey_from_template_progress_and_completion(login):
    user = await login()
    templates = (await user.get("/journey-templates")).json()["items"]
    template = next(t for t in templates if t["slug"] == "primeiros-passos")

    journey = (await user.post("/journeys", json={"template_id": template["id"]})).json()
    assert journey["progress"] == {"total_steps": 4, "completed_steps": 0, "percent": 0}
    assert journey["template_version"] == 1

    steps = (await user.get(f"/journeys/{journey['id']}/steps")).json()["items"]
    assert [s["order"] for s in steps] == [0, 1, 2, 3]
    assert journey["current_step_id"] == steps[0]["id"]

    for step in steps:
        resp = await user.patch(f"/journeys/{journey['id']}/steps/{step['id']}", json={"status": "completed"})
        assert resp.status_code == 200 and resp.json()["completed_at"]

    done = (await user.get(f"/journeys/{journey['id']}")).json()
    assert done["status"] == "completed" and done["progress"]["percent"] == 100 and done["current_step_id"] is None

    kinds = [m["kind"] for m in (await user.get("/milestones")).json()["items"]]
    assert sorted(kinds) == ["journey_completed", "journey_started"]
    assert (await user.get("/notifications/unread-count")).json()["unread"] == 1


async def test_cursor_pagination_walks_all_items_without_duplicates(login):
    user = await login()
    for i in range(25):
        assert (await user.post("/tasks", json={"title": f"Tarefa {i}"})).status_code == 201

    seen, cursor, pages = [], None, 0
    while True:
        params = {"limit": 10, **({"cursor": cursor} if cursor else {})}
        page = (await user.get("/tasks", params=params)).json()
        seen += [t["title"] for t in page["items"]]
        pages += 1
        cursor = page["next_cursor"]
        if not cursor:
            break
    assert pages == 3 and len(seen) == 25 == len(set(seen))
    assert seen[0] == "Tarefa 24"  # mais recentes primeiro

    assert (await user.get("/tasks", params={"cursor": "invalido"})).status_code == 422
    assert (await user.get("/tasks", params={"limit": 5000})).json()["limit"] == 100


async def test_conversation_messages_live_in_own_collection(login):
    user = await login()
    conv = (await user.post("/conversations", json={"title": "Dúvidas"})).json()
    for text in ("Olá", "Tudo bem?"):
        await user.post(f"/conversations/{conv['id']}/messages", json={"content": text})
    conv = (await user.get(f"/conversations/{conv['id']}")).json()
    assert conv["message_count"] == 2 and conv["last_message_preview"] == "Tudo bem?"
    msgs = (await user.get(f"/conversations/{conv['id']}/messages")).json()["items"]
    assert [m["content"] for m in msgs] == ["Olá", "Tudo bem?"]


async def test_onboarding_upsert_is_idempotent(login):
    user = await login()
    body = {"questionnaire_version": 1, "answers": [{"question_id": "objetivo", "value": "foco"}]}
    first = (await user.put("/onboarding/inicial", json=body)).json()
    body["answers"][0]["value"] = "saude"
    body["completed"] = True
    second = (await user.put("/onboarding/inicial", json=body)).json()
    assert first["id"] == second["id"] and second["answers"][0]["value"] == "saude" and second["completed_at"]


async def test_database_validator_rejects_invalid_documents(db):
    now = utcnow()
    base = {"created_at": now, "updated_at": now, "schema_version": 1}
    with pytest.raises(WriteError) as exc:  # senha nunca pode ser gravada
        await db[Col.USERS].insert_one({"email": "x@y.z", "google_sub": "s", "password_hash": "x",
                                         "status": "active", "roles": ["user"], **base})
    assert exc.value.code == 121
    with pytest.raises(WriteError):  # documento de usuário sem dono
        await db[Col.TASKS].insert_one({"title": "sem dono", "status": "todo", "priority": "low", **base})


async def test_oversized_payload_rejected_by_api(login):
    user = await login()
    assert (await user.post("/journal", json={"content": "x" * 50_001})).status_code == 422


async def test_delete_account_purges_user_data(db, login):
    user = await login()
    await user.post("/journal", json={"content": "segredo"})
    await user.post("/tasks", json={"title": "t"})
    user_id = ObjectId(user.user["id"])

    assert (await user.post("/me/delete-account", json={"confirm": "sim"})).status_code == 422
    assert (await user.post("/me/delete-account", json={"confirm": "EXCLUIR"})).status_code == 204
    for col in (Col.USERS, Col.JOURNAL_ENTRIES, Col.TASKS, Col.USER_PROFILES):
        key = "_id" if col == Col.USERS else "user_id"
        assert await db[col].count_documents({key: user_id}) == 0, col
    assert (await user.get("/auth/me")).status_code == 401


async def test_migrations_are_idempotent(db):
    from migrations.runner import applied_versions, migrate_up

    assert await migrate_up(db) == []
    assert {"0001", "0002", "0003", "0004", "0005", "0006", "0007", "0008", "0009"} <= await applied_versions(db)
    indexes = await db[Col.JOURNEYS].index_information()
    assert {"user_id", "user_status_id", "user_template"} <= set(indexes)
    assert "uniq_google_sub" in await db[Col.USERS].index_information()


# ---------- ZIGUI ----------

def _zigui(client_id: str, **extra) -> dict:
    return {"client_id": client_id, "state": "racing", "mode": "pulse", "started_at": "2026-11-22T13:00:00Z",
            "planned_seconds": 60, "duration_seconds": 60, "completed": True, **extra}


async def test_new_user_plan_is_free(login):
    user = await login()
    assert (await user.get("/auth/me")).json()["plan"] == "free"


async def test_zigui_sync_is_idempotent_and_updates_checkin(db, login):
    user = await login()
    first = await user.post("/zigui/sessions/sync", json={"sessions": [_zigui("aaaa-1111"), _zigui("bbbb-2222")]})
    assert first.status_code == 200 and first.json() == {"received": 2, "created": 2}

    # Reenviar (ex.: migração repetida) não duplica; o check-in que chegou depois é atualizado.
    again = await user.post("/zigui/sessions/sync",
                            json={"sessions": [_zigui("aaaa-1111", checkin="lighter", state="tired")]})
    assert again.json() == {"received": 1, "created": 0}
    assert await db[Col.ZIGUI_SESSIONS].count_documents({"user_id": ObjectId(user.user["id"])}) == 2

    items = (await user.get("/zigui/sessions")).json()["items"]
    synced = next(i for i in items if i["client_id"] == "aaaa-1111")
    assert synced["checkin"] == "lighter"
    assert synced["state"] == "racing"  # campos de criação não mudam
    since = (await user.get("/zigui/sessions", params={"since": "2026-11-23T00:00:00Z"})).json()["items"]
    assert since == []


async def test_zigui_sessions_isolated_and_validated(login, anon):
    alice, bob = await login(), await login()
    await alice.post("/zigui/sessions/sync", json={"sessions": [_zigui("mesmo-id-123")]})
    # Mesmo client_id em outra conta é outra sessão (o índice único é por usuário).
    created = await bob.post("/zigui/sessions/sync", json={"sessions": [_zigui("mesmo-id-123", checkin="same")]})
    assert created.json()["created"] == 1
    assert (await alice.get("/zigui/sessions")).json()["items"][0]["checkin"] is None

    # O texto do Despejo não é aceito; campos inválidos são recusados.
    assert (await alice.post("/zigui/sessions/sync",
                             json={"sessions": [_zigui("cccc-3333", dump_text="segredo")]})).status_code == 422
    assert (await alice.post("/zigui/sessions/sync",
                             json={"sessions": [_zigui("cccc-3333", checkin="feliz")]})).status_code == 422
    assert (await anon.post("/zigui/sessions/sync", json={"sessions": [_zigui("dddd-4444")]})).status_code == 401


async def test_delete_account_purges_zigui_sessions(db, login):
    user = await login()
    await user.post("/zigui/sessions/sync", json={"sessions": [_zigui("eeee-5555")]})
    assert (await user.post("/me/delete-account", json={"confirm": "EXCLUIR"})).status_code == 204
    assert await db[Col.ZIGUI_SESSIONS].count_documents({"user_id": ObjectId(user.user["id"])}) == 0


async def test_zigui_accepts_every_state(login):
    from app.core.domain import ZiguiState

    user = await login()
    sessions = [_zigui(f"state-{s.value}", state=s.value) for s in ZiguiState]
    resp = await user.post("/zigui/sessions/sync", json={"sessions": sessions})
    assert resp.status_code == 200 and resp.json()["created"] == len(ZiguiState)
    # Ritmos com ciclos diferentes geram durações diferentes de 60s (ex.: respiração quadrada = 64s).
    assert (await user.post("/zigui/sessions/sync",
                            json={"sessions": [_zigui("box-64s-1", state="switch", planned_seconds=64)]})).status_code == 200

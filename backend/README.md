# Zigui — Backend

API do Zigui em **FastAPI + MongoDB** (PyMongo async + Pydantic v2).
As decisões de modelagem, índices, migrations e backup estão em [../docs/database.md](../docs/database.md).

## Estrutura

```
backend/
  app/
    core/        config (env), erros, segurança (login Google + sessão), domínio (enums/limites), deps
    db/          cliente Mongo, collections, ids, paginação, repositório base,
                 validadores $jsonSchema, índices, sync de schema
    modules/     auth, users, journey_templates, journeys, tasks, onboarding,
                 conversations, journal, files, milestones, notifications, audit
    main.py
  migrations/    runner + versions/NNNN_*.py
  scripts/       backup.py, restore.py, promote_admin.py
  tests/
```

## Rodando localmente

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate            # Windows  (Linux/macOS: source .venv/bin/activate)
pip install -r requirements-dev.txt
copy .env.example .env            # e ajuste os valores (JWT_SECRET!)

docker compose up -d              # MongoDB local (replica set rs0) — ou use uma URI do Atlas
python -m migrations up           # cria collections, validadores, índices e o seed
uvicorn app.main:app --reload     # http://localhost:8000/docs
```

## Testes

```bash
pytest                            # unitários; integração é pulada se não houver Mongo
set TEST_MONGODB_URI=mongodb://localhost:27017/?directConnection=true
pytest                            # inclui integração (cria e apaga um banco zigui_test_*)
```

## Variáveis de ambiente

Veja [.env.example](.env.example). As obrigatórias são `MONGODB_URI`, `MONGODB_DATABASE`, `GOOGLE_CLIENT_ID` e `JWT_SECRET` (mínimo de 32 caracteres).

O login é exclusivamente com Google — veja o passo a passo no [README principal](../README.md).

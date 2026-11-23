# Zigui — Arquitetura de dados (MongoDB)

**Decisão:** o MongoDB é o banco de dados principal do Zigui. Não usar PostgreSQL, MySQL ou outro banco relacional como banco principal.

| Item | Escolha |
|---|---|
| Banco | MongoDB 7+/8 (Atlas em staging/produção; replica set local em dev) |
| Driver | PyMongo ≥ 4.13 com `AsyncMongoClient` nativo (o Motor foi descontinuado) |
| API | FastAPI + Pydantic v2 |
| Conexão | `MONGODB_URI` e `MONGODB_DATABASE` (variáveis de ambiente, nunca no código) |

---

## 1. Collections

| Collection | Dono | Conteúdo | Observações |
|---|---|---|---|
| `users` | — | e-mail, `google_sub` (id da conta Google), status, papéis | Documento enxuto, só identidade. **Sem senha** (login com Google). Índices únicos em e-mail e `google_sub`. |
| `user_profiles` | usuário (1:1) | nome, bio, avatar, fuso | Criado sob demanda (upsert). |
| `user_preferences` | usuário (1:1) | tema, idioma, notificações | Criado sob demanda (upsert). |
| `journey_templates` | global | modelo de jornada + **passos embutidos** | Catálogo gerenciado por admins; `version` incrementa quando os passos mudam. |
| `journeys` | usuário | jornada + resumo `progress` | `template_id` + `template_version` registram a origem. |
| `journey_steps` | usuário | passos de uma jornada | Collection própria (ver §2). |
| `tasks` | usuário | tarefas, opcionalmente ligadas a jornada/passo | |
| `onboarding_responses` | usuário | respostas **embutidas** por questionário/versão | Único por (usuário, questionário, versão). |
| `conversations` | usuário | metadados + resumo (contagem, prévia) | |
| `conversation_messages` | usuário | mensagens | **Adicionada** à lista sugerida (ver §2). |
| `journal_entries` | usuário | diário: texto, humor, tags | |
| `personal_files` | usuário | **apenas metadados** de arquivos | Binário vai para object storage (`storage_key`). |
| `milestones` | usuário | marcos/conquistas | Gerados automaticamente (início/fim de jornada) ou manuais. |
| `notifications` | usuário | notificações in-app | Expiram por TTL (`expires_at`). |
| `zigui_sessions` | usuário | sessões de micro-respiro: modo, estado, duração, check-in, micro-passo | Único por (`user_id`, `client_id`): o id vem do aparelho e torna a sincronização idempotente. O texto do Despejo **nunca** é salvo. |
| `audit_logs` | sistema | trilha de auditoria append-only | Expira por TTL (`AUDIT_LOG_RETENTION_DAYS`). |
| `schema_migrations` | sistema | controle de migrations + lock | |

## 2. Embutir × referenciar

Critério usado: **embutir** quando a lista é limitada, lida sempre junto com o pai e alterada em conjunto; **referenciar** quando cresce sem limite, é atualizada individualmente ou é referenciada por outros documentos.

| Dado | Decisão | Motivo |
|---|---|---|
| Passos do **modelo** de jornada | Embutido | Lista limitada (≤ 200), somente leitura, sempre lida com o modelo. |
| Passos da **jornada do usuário** | Collection `journey_steps` | Atualizados um a um (status, datas), referenciados por `tasks.step_id`, o usuário pode adicionar passos. |
| Progresso da jornada | Embutido (desnormalizado) | Evita ler os passos ao listar jornadas. Recalculado a partir de `journey_steps` (fonte da verdade) sempre que um passo muda. |
| Tarefas | Collection `tasks` | Consultadas de forma independente (por status, vencimento) e podem existir sem jornada. |
| Respostas do onboarding | Embutidas | Lista limitada (≤ 200), gravada e lida como um todo. |
| Mensagens das conversas | Collection `conversation_messages` | Crescem sem limite: embutir levaria ao limite de 16 MB e a reescritas caras. A conversa guarda só `message_count`, `last_message_at` e uma prévia. |
| Diário, arquivos, marcos | Collections próprias com `journey_id` opcional | Conteúdo pessoal que sobrevive à exclusão da jornada (é apenas desvinculado). |
| Perfil e preferências | Collections 1:1 | Mantém `users` pequeno e restrito à autenticação; podem evoluir sem tocar na conta. |

**Exclusão de jornada:** remove passos, tarefas e marcos da jornada; diário, conversas e arquivos são **desvinculados** (`journey_id = null`), não apagados.

## 3. Identificadores

- Todo `_id` é `ObjectId`. Toda referência (`user_id`, `journey_id`, `step_id`…) é gravada como `ObjectId`, **nunca** como string. Isso evita consultas que falham por tipo diferente.
- Na API, ids trafegam como string hexadecimal de 24 caracteres no campo `id` (`app/db/ids.py`).
- Id malformado em URL responde **404** (não revela formato interno).
- Todo documento tem `created_at`, `updated_at` (UTC) e `schema_version`.

## 4. Isolamento por usuário

1. Todo documento de usuário tem `user_id` **obrigatório** (garantido pelo validador do banco).
2. Todo acesso passa por `UserScopedRepository` (`app/db/repository.py`), que **força** `user_id` em todo filtro — inclusive sobrescrevendo um `user_id` vindo de fora. Não há método para consultar dados de outro usuário.
3. `user_id`, `_id`, `created_at`, `updated_at` e `schema_version` não podem ser alterados por update.
4. Referências enviadas pelo cliente (`journey_id`, `step_id`) são verificadas no escopo do próprio usuário antes de gravar.
5. Recurso de outro usuário responde **404** (não 403), para não revelar sua existência.
6. Todo índice consultado pela API começa por `user_id`. As únicas exceções estão em `CROSS_USER_INDEXES` (jobs internos).

Os testes de integração cobrem leitura, alteração, exclusão e referência cruzada entre usuários.

## 5. Validação

Em duas camadas, com os **mesmos limites** (`app/core/domain.py`):

- **API (Pydantic):** `extra="forbid"`, tamanhos, enums, padrões.
- **Banco (`$jsonSchema`, `app/db/validators.py`):** campos obrigatórios, tipos BSON, enums, `maxLength`/`maxItems`. `validationLevel: strict`, `validationAction: error`. Pega erros de scripts, migrations e integrações que não passam pela API. Ex.: em `users`, os campos `password` e `password_hash` são **proibidos** pelo validador: o banco recusa qualquer tentativa de gravar senha.

`additionalProperties` fica liberado para permitir evolução gradual do schema.

## 6. Tamanho dos documentos

- Limites de texto: diário 50 mil caracteres, mensagem 20 mil, descrições 5 mil; listas embutidas limitadas (tags ≤ 20, passos ≤ 200, respostas ≤ 200).
- Listas sem limite natural (mensagens, passos do usuário) ficam em collections próprias.
- Arquivos binários **nunca** vão para o MongoDB: ficam no object storage; o banco guarda metadados.
- Listagens de modelos não trazem os passos (projeção).

## 7. Índices

Definidos em `app/db/indexes.py`, com nomes explícitos. Destaques:

- Únicos: `users.email`, `journey_templates.slug`, `user_profiles.user_id`, `user_preferences.user_id`, `(user_id, journey_id, order)` em passos, `(user_id, questionnaire_key, questionnaire_version)` no onboarding, `personal_files.storage_key`.
- Paginação: `(user_id, [filtro], _id desc)` em cada listagem; `(user_id, last_message_at, _id)` nas conversas.
- TTL: `notifications.expires_at` e `audit_logs.expires_at` (`expireAfterSeconds: 0` — cada documento traz sua data de expiração).
- Parcial: `tasks (status, due_at)` só para tarefas abertas com vencimento (job de lembretes).

## 8. Paginação

Por **cursor (keyset)**, não por `skip`: o desempenho não piora com o tamanho da coleção e nada é pulado ou repetido quando há inserções no meio.

```
GET /api/v1/tasks?limit=20
→ { "items": [...], "next_cursor": "eyJ2Ijp7...", "limit": 20 }
GET /api/v1/tasks?limit=20&cursor=eyJ2Ijp7...
```

- `limit` padrão 20, máximo 100 (`PAGINATION_*`).
- O cursor é opaco (base64 de `{valor_de_ordenação, _id}`). Cursor adulterado responde 422; tipos que poderiam injetar operadores (regex, code) são rejeitados. Como o filtro sempre inclui `user_id`, um cursor nunca expõe dados de outro usuário.

## 9. Tratamento de erros

`app/core/errors.py` traduz exceções do PyMongo em respostas padronizadas `{"error": {"code", "message"}}`:

| Situação | HTTP | `code` |
|---|---|---|
| `DuplicateKeyError` | 409 | `conflict` |
| Documento rejeitado pelo validador (código 121) | 422 | `invalid_document` |
| Falha de conexão / timeout / seleção de servidor | 503 | `database_unavailable` |
| Outro erro do driver | 500 | `database_error` |

Detalhes internos vão só para o log. O cliente usa `timeoutMS` (CSOT), `retryWrites` e `retryReads`. `GET /health` faz ping no banco e responde 503 se ele estiver indisponível.

**Consistência sem transações:** operações de várias etapas (criar jornada + passos) usam ação compensatória em caso de falha. Como o Atlas e o replica set local suportam transações, fluxos que exigirem atomicidade estrita podem usar `client.start_session()` + `session.start_transaction()`.

## 10. Migrations

Há duas peças em `backend/migrations/`:

1. **Schema declarativo** (`app/db/validators.py` + `app/db/indexes.py`): o `sync_schema` cria collections ausentes, reaplica validadores e cria índices ausentes. É idempotente e **não remove nada**; índices não declarados são apenas reportados.
2. **Migrations versionadas** (`migrations/versions/NNNN_descricao.py`, com `up(db)` e `down(db)` opcional): para transformações de dados e mudanças destrutivas (renomear campo, remover índice, backfill, `schema_version`). Ficam registradas em `schema_migrations`, e um lock impede execuções simultâneas.

```bash
python -m migrations status
python -m migrations up            # aplica pendentes + sync_schema
python -m migrations down --to 0001
python -m migrations sync          # só validadores/índices
```

Rode `up` no deploy, **antes** de subir a nova versão da API. Para mudar o formato de um documento: (a) a leitura passa a tolerar os dois formatos, (b) uma migration converte os documentos antigos e incrementa `schema_version`, (c) a tolerância é removida.

## 11. Backup e recuperação

| Ambiente | Estratégia principal | Complementar |
|---|---|---|
| Produção (Atlas, M10+) | **Atlas Cloud Backup** com snapshots diários e **Point-in-Time Recovery** (janela ≥ 7 dias) | `scripts/backup.py` diário para um storage em outra conta/região (cópia offsite), retenção de 30 dias |
| Staging | Snapshots do Atlas | — |
| Dev / self-hosted | `scripts/backup.py` (mongodump, gzip) + agendamento (cron / Agendador de Tarefas) | — |

Metas iniciais: **RPO ≤ 1 h** (com PITR, minutos) e **RTO ≤ 4 h**.

```bash
python scripts/backup.py                      # gera backups/zigui-<db>-<UTC>.archive.gz
python scripts/restore.py <arquivo>           # restaura em <db>_restore_<UTC> (seguro)
python scripts/restore.py <arquivo> --target zigui_prod --drop --yes   # sobrescreve (destrutivo)
```

- Os scripts passam a URI ao `mongodump`/`mongorestore` por um arquivo de configuração temporário (permissão 600), para que ela não apareça na lista de processos.
- O restore vai, por padrão, para um banco **novo**, para validação antes da troca.
- **Teste de restauração mensal:** restaurar o último backup em um banco temporário, rodar `python -m migrations status` e conferir as contagens das principais collections.
- O usuário de banco usado no backup deve ter apenas o papel `backup` (ou leitura).

## 12. Segurança

- **Login exclusivamente com Google.** O Zigui não guarda senhas. O PWA obtém um ID token do Google; o backend valida assinatura, emissor, audiência (`GOOGLE_CLIENT_ID`), expiração e e-mail verificado, e o usuário é identificado pelo `sub` (id permanente da conta Google).
- Sessão própria do Zigui (JWT assinado com `JWT_SECRET`, validade `SESSION_TTL_HOURS`) em **cookie httpOnly**, `SameSite=Lax`, `Secure` em produção — o JavaScript não tem acesso ao token.
- Proteção CSRF: requisições que alteram dados exigem o cabeçalho `X-Zigui-Client`, que um site de terceiros não consegue enviar.
- Credenciais só em variáveis de ambiente / gerenciador de segredos; `.env` está no `.gitignore`.
- Usuário do banco da aplicação com papel `readWrite` **apenas** no database do Zigui. Migrations podem usar um usuário com `dbAdmin`.
- Atlas: TLS obrigatório, IP Access List / Private Endpoint, criptografia em repouso.
- Exclusão de conta (`POST /me/delete-account`) remove os dados de todas as collections do usuário. `audit_logs` expiram pelo TTL.

## 13. Evolução

- Novo módulo = nova pasta em `app/modules/<nome>`, um repositório que herda de `UserScopedRepository`, uma entrada em `Col`/`USER_OWNED`, um validador e os índices. O `sync_schema` aplica tudo no próximo `migrations up`.
- Escala horizontal: as chaves de índice começam por `user_id`, o que faz de `{ user_id: "hashed" }` uma shard key natural se um dia for necessário fazer sharding.
- Busca textual: Atlas Search sobre `journal_entries`/`tasks`, sem trocar de banco.
- Eventos em tempo real: change streams (disponíveis em replica set/Atlas).

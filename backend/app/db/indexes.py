"""Índices declarativos de cada collection.

Regra geral: em collections de usuário, TODO índice usado por consultas da API começa
por `user_id` (isolamento + seletividade) e termina pelo campo de ordenação + `_id`
(suporte à paginação por cursor). Nomes explícitos facilitam migrations futuras.
"""

from pymongo import ASCENDING as ASC
from pymongo import DESCENDING as DESC
from pymongo import IndexModel

from app.db.collections import Col

# Exceções deliberadas à regra "começa por user_id": índices usados por jobs internos
# que varrem todos os usuários (nunca expostos diretamente pela API).
CROSS_USER_INDEXES: frozenset[tuple[Col, str]] = frozenset({
    (Col.TASKS, "open_due_at"),
    (Col.PERSONAL_FILES, "uniq_storage_key"),
})

INDEXES: dict[Col, list[IndexModel]] = {
    Col.USERS: [
        IndexModel([("email", ASC)], name="uniq_email", unique=True),
        IndexModel([("google_sub", ASC)], name="uniq_google_sub", unique=True),
        IndexModel([("status", ASC), ("_id", DESC)], name="status_id"),
    ],
    Col.USER_PROFILES: [
        IndexModel([("user_id", ASC)], name="uniq_user", unique=True),
    ],
    Col.USER_PREFERENCES: [
        IndexModel([("user_id", ASC)], name="uniq_user", unique=True),
    ],
    Col.JOURNEY_TEMPLATES: [
        IndexModel([("slug", ASC)], name="uniq_slug", unique=True),
        IndexModel([("status", ASC), ("category", ASC), ("_id", DESC)], name="status_category_id"),
    ],
    Col.JOURNEYS: [
        IndexModel([("user_id", ASC), ("_id", DESC)], name="user_id"),
        IndexModel([("user_id", ASC), ("status", ASC), ("_id", DESC)], name="user_status_id"),
        IndexModel([("user_id", ASC), ("template_id", ASC)], name="user_template"),
    ],
    Col.JOURNEY_STEPS: [
        # Ordem única dentro de uma jornada.
        IndexModel([("user_id", ASC), ("journey_id", ASC), ("order", ASC)], name="uniq_user_journey_order", unique=True),
        IndexModel([("user_id", ASC), ("journey_id", ASC), ("status", ASC)], name="user_journey_status"),
    ],
    Col.TASKS: [
        IndexModel([("user_id", ASC), ("_id", DESC)], name="user_id"),
        IndexModel([("user_id", ASC), ("status", ASC), ("_id", DESC)], name="user_status_id"),
        IndexModel([("user_id", ASC), ("journey_id", ASC), ("_id", DESC)], name="user_journey_id"),
        IndexModel([("user_id", ASC), ("step_id", ASC)], name="user_step"),
        # Lembretes de tarefas a vencer.
        IndexModel(
            [("status", ASC), ("due_at", ASC)],
            name="open_due_at",
            partialFilterExpression={"due_at": {"$type": "date"}, "status": {"$in": ["todo", "in_progress"]}},
        ),
    ],
    Col.ONBOARDING_RESPONSES: [
        IndexModel(
            [("user_id", ASC), ("questionnaire_key", ASC), ("questionnaire_version", ASC)],
            name="uniq_user_questionnaire_version",
            unique=True,
        ),
    ],
    Col.CONVERSATIONS: [
        IndexModel([("user_id", ASC), ("last_message_at", DESC), ("_id", DESC)], name="user_last_message"),
        IndexModel([("user_id", ASC), ("journey_id", ASC), ("_id", DESC)], name="user_journey_id"),
    ],
    Col.CONVERSATION_MESSAGES: [
        IndexModel([("user_id", ASC), ("conversation_id", ASC), ("_id", ASC)], name="user_conversation_id"),
    ],
    Col.JOURNAL_ENTRIES: [
        IndexModel([("user_id", ASC), ("_id", DESC)], name="user_id"),
        IndexModel([("user_id", ASC), ("journey_id", ASC), ("_id", DESC)], name="user_journey_id"),
        IndexModel([("user_id", ASC), ("tags", ASC), ("_id", DESC)], name="user_tags_id"),
    ],
    Col.PERSONAL_FILES: [
        IndexModel([("user_id", ASC), ("_id", DESC)], name="user_id"),
        IndexModel([("storage_key", ASC)], name="uniq_storage_key", unique=True),
    ],
    Col.MILESTONES: [
        IndexModel([("user_id", ASC), ("_id", DESC)], name="user_id"),
        IndexModel([("user_id", ASC), ("journey_id", ASC), ("_id", DESC)], name="user_journey_id"),
    ],
    Col.NOTIFICATIONS: [
        IndexModel([("user_id", ASC), ("_id", DESC)], name="user_id"),
        IndexModel([("user_id", ASC), ("read_at", ASC), ("_id", DESC)], name="user_read_id"),
        IndexModel([("expires_at", ASC)], name="ttl_expires_at", expireAfterSeconds=0),
    ],
    Col.ZIGUI_SESSIONS: [
        # Id gerado no aparelho: torna a sincronização idempotente (reenviar não duplica).
        IndexModel([("user_id", ASC), ("client_id", ASC)], name="uniq_user_client_id", unique=True),
        IndexModel([("user_id", ASC), ("started_at", DESC), ("_id", DESC)], name="user_started_at"),
    ],
    Col.AUDIT_LOGS: [
        IndexModel([("user_id", ASC), ("_id", DESC)], name="user_id"),
        IndexModel([("entity_type", ASC), ("entity_id", ASC), ("_id", DESC)], name="entity_id"),
        IndexModel([("action", ASC), ("_id", DESC)], name="action_id"),
        IndexModel([("expires_at", ASC)], name="ttl_expires_at", expireAfterSeconds=0),
    ],
}

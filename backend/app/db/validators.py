"""Validadores $jsonSchema de cada collection (validação no próprio MongoDB).

São a segunda linha de defesa: a API valida com Pydantic, e o banco rejeita qualquer
documento fora do formato mesmo que venha de um script, migration ou outro serviço.
`additionalProperties` fica liberado para permitir evolução incremental do schema;
os campos essenciais, tipos, enums e tamanhos máximos são obrigatórios.

Aplicados por app/db/schema_sync.py (executado pelo runner de migrations).
"""

from typing import Any

from app.core.domain import (
    ConversationStatus,
    FileStatus,
    JourneyStatus,
    Limits,
    MessageRole,
    MilestoneKind,
    Mood,
    NotificationKind,
    Plan,
    Priority,
    StepStatus,
    TaskStatus,
    TemplateStatus,
    UserRole,
    UserStatus,
    ZiguiCheckin,
    ZiguiMode,
    ZiguiState,
    values,
)
from app.db.collections import Col

OID: dict[str, Any] = {"bsonType": "objectId"}
OID_OR_NULL: dict[str, Any] = {"bsonType": ["objectId", "null"]}
DATE: dict[str, Any] = {"bsonType": "date"}
DATE_OR_NULL: dict[str, Any] = {"bsonType": ["date", "null"]}
BOOL: dict[str, Any] = {"bsonType": "bool"}
INT_GE0: dict[str, Any] = {"bsonType": ["int", "long"], "minimum": 0}


def string(max_length: int, min_length: int = 0, *, nullable: bool = False, pattern: str | None = None) -> dict:
    schema: dict[str, Any] = {"bsonType": ["string", "null"] if nullable else "string", "maxLength": max_length}
    if min_length:
        schema["minLength"] = min_length
    if pattern:
        schema["pattern"] = pattern
    return schema


def enum(values_: list[str], *, nullable: bool = False) -> dict:
    return {"enum": [*values_, None] if nullable else values_}


def array(items: dict, max_items: int) -> dict:
    return {"bsonType": "array", "maxItems": max_items, "items": items}


TAGS = array(string(Limits.TAG, 1), Limits.MAX_TAGS)
BASE_PROPS = {"_id": OID, "created_at": DATE, "updated_at": DATE, "schema_version": {"bsonType": "int", "minimum": 1}}
BASE_REQUIRED = ["created_at", "updated_at", "schema_version"]


def doc(required: list[str], props: dict[str, Any], *, owned: bool = True) -> dict[str, Any]:
    """Monta o $jsonSchema de um documento (owned=True exige user_id)."""
    all_props = {**BASE_PROPS, **({"user_id": OID} if owned else {}), **props}
    all_required = [*BASE_REQUIRED, *(["user_id"] if owned else []), *required]
    return {"$jsonSchema": {"bsonType": "object", "required": all_required, "properties": all_props}}


VALIDATORS: dict[Col, dict[str, Any]] = {
    Col.USERS: doc(
        ["email", "google_sub", "status", "roles"],
        {
            "email": string(Limits.EMAIL, 3, pattern=r"^[^A-Z\s@]+@[^A-Z\s@]+$"),  # sempre minúsculo
            "google_sub": string(255, 1),  # id permanente da conta Google
            # O Zigui não armazena senhas (login com Google): esses campos são proibidos.
            "password": {"not": {}},
            "password_hash": {"not": {}},
            "status": enum(values(UserStatus)),
            "roles": array(enum(values(UserRole)), 10),
            "last_login_at": DATE_OR_NULL,
            # Ausente = "free".
            "plan": enum(values(Plan)),
        },
        owned=False,
    ),
    Col.USER_PROFILES: doc(
        [],
        {
            "display_name": string(Limits.NAME, nullable=True),
            "bio": string(Limits.SHORT_TEXT, nullable=True),
            "avatar_url": string(Limits.URL, nullable=True, pattern=r"^https://"),
            "avatar_file_id": OID_OR_NULL,
            "birth_date": DATE_OR_NULL,
            "locale": string(10, nullable=True),
            "timezone": string(64, nullable=True),
        },
    ),
    Col.USER_PREFERENCES: doc(
        [],
        {
            "theme": enum(["system", "light", "dark"], nullable=True),
            "language": string(10, nullable=True),
            "notifications": {"bsonType": "object"},
        },
    ),
    Col.JOURNEY_TEMPLATES: doc(
        ["slug", "title", "status", "version", "steps"],
        {
            "slug": string(Limits.SLUG, 1, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$"),
            "title": string(Limits.TITLE, 1),
            "description": string(Limits.DESCRIPTION, nullable=True),
            "category": string(Limits.NAME, nullable=True),
            "status": enum(values(TemplateStatus)),
            "version": {"bsonType": "int", "minimum": 1},
            "tags": TAGS,
            # Passos EMBUTIDOS: lista limitada, somente leitura, copiada ao criar a jornada.
            "steps": array(
                {
                    "bsonType": "object",
                    "required": ["key", "title", "order"],
                    "properties": {
                        "key": string(Limits.SLUG, 1),
                        "title": string(Limits.TITLE, 1),
                        "description": string(Limits.DESCRIPTION, nullable=True),
                        "order": INT_GE0,
                        "estimated_days": {"bsonType": ["int", "null"], "minimum": 0},
                    },
                },
                Limits.MAX_TEMPLATE_STEPS,
            ),
            "created_by": OID_OR_NULL,
        },
        owned=False,
    ),
    Col.JOURNEYS: doc(
        ["title", "status", "progress"],
        {
            "template_id": OID_OR_NULL,
            "template_version": {"bsonType": ["int", "null"]},
            "title": string(Limits.TITLE, 1),
            "description": string(Limits.DESCRIPTION, nullable=True),
            "status": enum(values(JourneyStatus)),
            # Resumo desnormalizado, recalculado a partir de journey_steps.
            "progress": {
                "bsonType": "object",
                "required": ["total_steps", "completed_steps", "percent"],
                "properties": {
                    "total_steps": INT_GE0,
                    "completed_steps": INT_GE0,
                    "percent": {"bsonType": ["int", "double"], "minimum": 0, "maximum": 100},
                },
            },
            "current_step_id": OID_OR_NULL,
            "started_at": DATE_OR_NULL,
            "completed_at": DATE_OR_NULL,
            "target_date": DATE_OR_NULL,
        },
    ),
    Col.JOURNEY_STEPS: doc(
        ["journey_id", "title", "order", "status"],
        {
            "journey_id": OID,
            "template_step_key": string(Limits.SLUG, nullable=True),
            "title": string(Limits.TITLE, 1),
            "description": string(Limits.DESCRIPTION, nullable=True),
            "order": INT_GE0,
            "status": enum(values(StepStatus)),
            "started_at": DATE_OR_NULL,
            "completed_at": DATE_OR_NULL,
            "due_date": DATE_OR_NULL,
        },
    ),
    Col.TASKS: doc(
        ["title", "status", "priority"],
        {
            "journey_id": OID_OR_NULL,
            "step_id": OID_OR_NULL,
            "title": string(Limits.TITLE, 1),
            "notes": string(Limits.DESCRIPTION, nullable=True),
            "status": enum(values(TaskStatus)),
            "priority": enum(values(Priority)),
            "due_at": DATE_OR_NULL,
            "completed_at": DATE_OR_NULL,
            "tags": TAGS,
        },
    ),
    Col.ONBOARDING_RESPONSES: doc(
        ["questionnaire_key", "questionnaire_version", "answers"],
        {
            "questionnaire_key": string(Limits.SLUG, 1),
            "questionnaire_version": {"bsonType": "int", "minimum": 1},
            "answers": array(
                {
                    "bsonType": "object",
                    "required": ["question_id"],
                    "properties": {
                        "question_id": string(Limits.SLUG, 1),
                        "value": {"bsonType": ["string", "int", "double", "bool", "array", "null"]},
                    },
                },
                Limits.MAX_ONBOARDING_ANSWERS,
            ),
            "completed_at": DATE_OR_NULL,
        },
    ),
    Col.CONVERSATIONS: doc(
        ["title", "status", "message_count"],
        {
            "journey_id": OID_OR_NULL,
            "title": string(Limits.TITLE, 1),
            "status": enum(values(ConversationStatus)),
            "message_count": INT_GE0,
            "last_message_at": DATE_OR_NULL,
            "last_message_preview": string(Limits.MESSAGE_PREVIEW, nullable=True),
        },
    ),
    Col.CONVERSATION_MESSAGES: doc(
        ["conversation_id", "role", "content"],
        {
            "conversation_id": OID,
            "role": enum(values(MessageRole)),
            "content": string(Limits.MESSAGE_CONTENT, 1),
        },
    ),
    Col.JOURNAL_ENTRIES: doc(
        ["content"],
        {
            "journey_id": OID_OR_NULL,
            "title": string(Limits.TITLE, nullable=True),
            "content": string(Limits.JOURNAL_CONTENT, 1),
            "mood": enum(values(Mood), nullable=True),
            "tags": TAGS,
            "entry_date": DATE_OR_NULL,
        },
    ),
    Col.PERSONAL_FILES: doc(
        ["file_name", "content_type", "size_bytes", "storage_key", "status"],
        {
            "file_name": string(Limits.FILE_NAME, 1),
            "content_type": string(127, 3),
            "size_bytes": {"bsonType": ["int", "long"], "minimum": 0, "maximum": Limits.MAX_FILE_SIZE_BYTES},
            # Binário fica no object storage; aqui só metadados.
            "storage_key": string(512, 1),
            "checksum_sha256": string(64, nullable=True, pattern=r"^[0-9a-f]{64}$"),
            "status": enum(values(FileStatus)),
            "journey_id": OID_OR_NULL,
            "description": string(Limits.SHORT_TEXT, nullable=True),
        },
    ),
    Col.MILESTONES: doc(
        ["kind", "title", "achieved_at"],
        {
            "journey_id": OID_OR_NULL,
            "step_id": OID_OR_NULL,
            "kind": enum(values(MilestoneKind)),
            "title": string(Limits.TITLE, 1),
            "description": string(Limits.SHORT_TEXT, nullable=True),
            "achieved_at": DATE,
        },
    ),
    Col.NOTIFICATIONS: doc(
        ["kind", "title", "expires_at"],
        {
            "kind": enum(values(NotificationKind)),
            "title": string(Limits.TITLE, 1),
            "body": string(Limits.NOTIFICATION_BODY, nullable=True),
            "link": string(Limits.SHORT_TEXT, nullable=True),
            "read_at": DATE_OR_NULL,
            "expires_at": DATE,  # TTL
        },
    ),
    Col.ZIGUI_SESSIONS: doc(
        ["client_id", "mode", "started_at", "planned_seconds", "duration_seconds", "completed"],
        {
            "client_id": string(Limits.ZIGUI_CLIENT_ID, 8, pattern=r"^[A-Za-z0-9-]+$"),
            "state": enum(values(ZiguiState), nullable=True),
            "mode": enum(values(ZiguiMode)),
            "started_at": DATE,
            "planned_seconds": {"bsonType": ["int", "long"], "minimum": 1, "maximum": Limits.ZIGUI_MAX_SECONDS},
            "duration_seconds": {"bsonType": ["int", "long"], "minimum": 0, "maximum": Limits.ZIGUI_MAX_SECONDS},
            "completed": BOOL,
            "checkin": enum(values(ZiguiCheckin), nullable=True),
            # O texto do Despejo Relâmpago NUNCA é salvo; só o micro-passo escolhido.
            "next_step": string(Limits.ZIGUI_NEXT_STEP, nullable=True),
        },
    ),
    Col.AUDIT_LOGS: {
        # Append-only. user_id pode ser nulo (ex.: tentativa de login com e-mail inexistente).
        "$jsonSchema": {
            "bsonType": "object",
            "required": ["action", "created_at", "expires_at", "schema_version"],
            "properties": {
                "_id": OID,
                "user_id": OID_OR_NULL,
                "action": string(Limits.NAME, 1),
                "entity_type": string(Limits.NAME, nullable=True),
                "entity_id": OID_OR_NULL,
                "metadata": {"bsonType": "object"},
                "ip": string(64, nullable=True),
                "user_agent": string(Limits.SHORT_TEXT, nullable=True),
                "created_at": DATE,
                "expires_at": DATE,  # TTL
                "schema_version": {"bsonType": "int", "minimum": 1},
            },
        }
    },
}

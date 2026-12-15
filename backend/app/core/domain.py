"""Enums e limites do domínio do Zigui.

Fonte única de verdade usada por:
  - modelos Pydantic (validação na API) e
  - validadores $jsonSchema (validação no banco, app/db/validators.py).
Os limites de tamanho também evitam documentos excessivamente grandes (limite do
MongoDB é 16 MB; miramos documentos de poucos KB).
"""

from enum import StrEnum


class Limits:
    NAME = 120
    TITLE = 200
    SLUG = 80
    SHORT_TEXT = 500
    DESCRIPTION = 5_000
    JOURNAL_CONTENT = 50_000
    MESSAGE_CONTENT = 20_000
    MESSAGE_PREVIEW = 200
    NOTIFICATION_BODY = 1_000
    TAG = 50
    MAX_TAGS = 20
    MAX_TEMPLATE_STEPS = 200
    MAX_ONBOARDING_ANSWERS = 200
    ANSWER_VALUE = 5_000
    FILE_NAME = 255
    MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024
    URL = 2_048
    EMAIL = 254
    ZIGUI_CLIENT_ID = 64
    ZIGUI_NEXT_STEP = 200
    ZIGUI_MAX_SECONDS = 3_600
    ZIGUI_SYNC_BATCH = 200
    ZIGUI_LIST_MAX = 500


class UserStatus(StrEnum):
    ACTIVE = "active"
    SUSPENDED = "suspended"


class UserRole(StrEnum):
    USER = "user"
    ADMIN = "admin"


class TemplateStatus(StrEnum):
    DRAFT = "draft"
    PUBLISHED = "published"
    ARCHIVED = "archived"


class JourneyStatus(StrEnum):
    ACTIVE = "active"
    PAUSED = "paused"
    COMPLETED = "completed"
    ARCHIVED = "archived"


class StepStatus(StrEnum):
    PENDING = "pending"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    SKIPPED = "skipped"


class TaskStatus(StrEnum):
    TODO = "todo"
    IN_PROGRESS = "in_progress"
    DONE = "done"
    CANCELED = "canceled"


class Priority(StrEnum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"


class ConversationStatus(StrEnum):
    ACTIVE = "active"
    ARCHIVED = "archived"


class MessageRole(StrEnum):
    USER = "user"
    ASSISTANT = "assistant"
    SYSTEM = "system"


class FileStatus(StrEnum):
    PENDING_UPLOAD = "pending_upload"
    AVAILABLE = "available"


class Mood(StrEnum):
    GREAT = "great"
    GOOD = "good"
    NEUTRAL = "neutral"
    BAD = "bad"
    AWFUL = "awful"


class MilestoneKind(StrEnum):
    JOURNEY_STARTED = "journey_started"
    JOURNEY_COMPLETED = "journey_completed"
    STEP_COMPLETED = "step_completed"
    CUSTOM = "custom"


class NotificationKind(StrEnum):
    SYSTEM = "system"
    REMINDER = "reminder"
    MILESTONE = "milestone"
    TASK_DUE = "task_due"


class Plan(StrEnum):
    FREE = "free"
    PRO = "pro"


class ZiguiState(StrEnum):
    """Como a pessoa está no início do ZIGUI."""

    RACING = "racing"  # Desacelerar
    ANXIOUS = "anxious"  # Ansiedade
    PANIC = "panic"  # Acalmar a mente
    OVERWHELMED = "overwhelmed"  # Limpar a alma
    ANGRY = "angry"  # Irritação
    TIRED = "tired"  # Recarregar energias
    LOW = "low"  # Te alegrar
    SWITCH = "switch"  # Mudança de tarefa
    STUCK = "stuck"  # Travado / Sem foco
    HEADACHE = "headache"  # Aliviar dor de cabeça
    HUNGRY = "hungry"  # Tomar água
    BREATHE = "breathe"  # Respirar
    EYES = "eyes"  # Descansar a vista
    SLEEP = "sleep"  # Boa noite
    CHEER = "cheer"  # Te animar
    COURAGE = "courage"  # Coragem
    LONGING = "longing"  # Saudades
    SELFCARE = "selfcare"  # Carinho
    GRATITUDE = "gratitude"  # Gratidão
    FOCUS = "focus"  # Foco
    CREATIVE = "creative"  # Criatividade
    DECIDE = "decide"  # Decisão
    MEDITATE = "meditate"  # Meditação
    MORNING = "morning"  # Bom dia
    RAIN = "rain"  # Chuva que acalma
    CONFIDENCE = "confidence"  # Confiança (retirada do app; fica para sessões antigas)
    LOVE = "love"  # Te amo


class ZiguiMode(StrEnum):
    PULSE = "pulse"  # Pulso Visual
    DUMP = "dump"  # Despejo Relâmpago


class ZiguiCheckin(StrEnum):
    LIGHTER = "lighter"  # Mais leve
    SAME = "same"  # Igual
    READY = "ready"  # Pronto para seguir


def values(enum: type[StrEnum]) -> list[str]:
    return [e.value for e in enum]

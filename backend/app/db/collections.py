"""Nomes das collections do Zigui. Sempre referencie por aqui, nunca por string solta."""

from enum import StrEnum


class Col(StrEnum):
    USERS = "users"
    USER_PROFILES = "user_profiles"
    USER_PREFERENCES = "user_preferences"
    JOURNEY_TEMPLATES = "journey_templates"
    JOURNEYS = "journeys"
    JOURNEY_STEPS = "journey_steps"
    TASKS = "tasks"
    ONBOARDING_RESPONSES = "onboarding_responses"
    CONVERSATIONS = "conversations"
    CONVERSATION_MESSAGES = "conversation_messages"
    JOURNAL_ENTRIES = "journal_entries"
    PERSONAL_FILES = "personal_files"
    MILESTONES = "milestones"
    NOTIFICATIONS = "notifications"
    ZIGUI_SESSIONS = "zigui_sessions"
    AUDIT_LOGS = "audit_logs"
    SCHEMA_MIGRATIONS = "schema_migrations"


# Collections cujos documentos pertencem a um usuário (campo user_id obrigatório).
# Usado para isolamento e para exclusão completa de conta (LGPD).
USER_OWNED: tuple[Col, ...] = (
    Col.USER_PROFILES,
    Col.USER_PREFERENCES,
    Col.JOURNEYS,
    Col.JOURNEY_STEPS,
    Col.TASKS,
    Col.ONBOARDING_RESPONSES,
    Col.CONVERSATIONS,
    Col.CONVERSATION_MESSAGES,
    Col.JOURNAL_ENTRIES,
    Col.PERSONAL_FILES,
    Col.MILESTONES,
    Col.NOTIFICATIONS,
    Col.ZIGUI_SESSIONS,
)

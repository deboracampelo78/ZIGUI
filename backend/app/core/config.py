"""Configuração do Zigui, lida exclusivamente de variáveis de ambiente / .env.

Nenhuma credencial possui valor padrão: MONGODB_URI e JWT_SECRET são obrigatórios.
"""

from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Zigui"
    environment: Literal["development", "test", "staging", "production"] = "development"

    # MongoDB
    mongodb_uri: SecretStr
    mongodb_database: str = Field(min_length=1, max_length=63, pattern=r"^[A-Za-z0-9_-]+$")
    mongodb_app_name: str = "zigui-api"
    mongodb_max_pool_size: int = Field(default=50, ge=1)
    mongodb_min_pool_size: int = Field(default=0, ge=0)
    mongodb_server_selection_timeout_ms: int = Field(default=5000, ge=100)
    # Timeout total por operação (Client-Side Operation Timeout).
    mongodb_timeout_ms: int = Field(default=10000, ge=100)

    # Autenticação (login exclusivamente com Google)
    google_client_id: str = Field(min_length=10, pattern=r"\.apps\.googleusercontent\.com$")
    jwt_secret: SecretStr
    jwt_algorithm: Literal["HS256", "HS384", "HS512"] = "HS256"
    jwt_issuer: str = "zigui"
    session_ttl_hours: int = Field(default=24 * 7, ge=1, le=24 * 30)
    session_cookie_name: str = "zigui_session"
    # Em produção o cookie só trafega via HTTPS. Pode ser desligado em dev (http://localhost).
    session_cookie_secure: bool = True

    # Retenção
    audit_log_retention_days: int = Field(default=365, ge=1)
    notification_retention_days: int = Field(default=90, ge=1)

    # Telas (PWA) já compiladas. Em produção o próprio servidor entrega as telas, no mesmo
    # domínio da API (necessário para o cookie de login). Vazio = não entrega (dev usa o Vite).
    static_dir: str | None = None

    # Paginação
    pagination_default_limit: int = Field(default=20, ge=1)
    pagination_max_limit: int = Field(default=100, ge=1)

    @field_validator("jwt_secret")
    @classmethod
    def _strong_secret(cls, v: SecretStr) -> SecretStr:
        if len(v.get_secret_value()) < 32:
            raise ValueError("JWT_SECRET deve ter pelo menos 32 caracteres")
        return v


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]

"""Modelos Pydantic base compartilhados pelos módulos."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict

from app.db.ids import IdField, ObjectIdField


class InputModel(BaseModel):
    """Entrada da API: rejeita campos desconhecidos e remove espaços nas pontas."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class OutputModel(BaseModel):
    """Saída da API a partir de um documento do Mongo (`_id` -> `id`).
    Campos não declarados (ex.: password_hash, user_id) nunca saem na resposta."""

    model_config = ConfigDict(populate_by_name=True)

    id: ObjectIdField = IdField()
    created_at: datetime
    updated_at: datetime

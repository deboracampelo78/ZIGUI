"""Identificadores: todo _id e toda referência entre documentos é ObjectId no banco
e string hexadecimal de 24 caracteres na API."""

from typing import Annotated, Any

from bson import ObjectId
from pydantic import AliasChoices, Field, PlainSerializer, PlainValidator, WithJsonSchema

from app.core.errors import NotFoundError


def _to_object_id(value: Any) -> ObjectId:
    if isinstance(value, ObjectId):
        return value
    if isinstance(value, str) and ObjectId.is_valid(value):
        return ObjectId(value)
    raise ValueError("Identificador inválido (esperado ObjectId de 24 caracteres hexadecimais).")


ObjectIdField = Annotated[
    ObjectId,
    PlainValidator(_to_object_id),
    PlainSerializer(str, return_type=str, when_used="json"),
    WithJsonSchema({"type": "string", "pattern": "^[0-9a-fA-F]{24}$", "example": "665f1c2e9b1e8a3d4c5b6a79"}),
]


def IdField(**kwargs: Any) -> Any:  # noqa: N802 - estilo de "Field"
    """Campo `id` dos modelos de saída: lê `_id` do documento e expõe como `id`."""
    return Field(validation_alias=AliasChoices("_id", "id"), **kwargs)


def parse_object_id(value: str) -> ObjectId:
    """Converte id vindo de path param. Id malformado vira 404 (não revela formato interno)."""
    if not ObjectId.is_valid(value):
        raise NotFoundError("Recurso não encontrado.")
    return ObjectId(value)

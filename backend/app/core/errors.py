"""Erros de domínio e tradução de erros do MongoDB para respostas HTTP.

Detalhes internos do banco nunca são devolvidos ao cliente; vão apenas para o log.
"""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pymongo.errors import (
    ConnectionFailure,
    DuplicateKeyError,
    ExecutionTimeout,
    NetworkTimeout,
    PyMongoError,
    WriteError,
)

logger = logging.getLogger("zigui.errors")

# Código do servidor para "Document failed validation" ($jsonSchema).
MONGO_DOCUMENT_VALIDATION_FAILED = 121


class AppError(Exception):
    status_code = 500
    code = "internal_error"

    def __init__(self, message: str = "Erro interno.") -> None:
        super().__init__(message)
        self.message = message


class NotFoundError(AppError):
    status_code = 404
    code = "not_found"


class ConflictError(AppError):
    status_code = 409
    code = "conflict"


class InvalidInputError(AppError):
    status_code = 422
    code = "invalid_input"


class UnauthorizedError(AppError):
    status_code = 401
    code = "unauthorized"


class ForbiddenError(AppError):
    status_code = 403
    code = "forbidden"


class ServiceUnavailableError(AppError):
    status_code = 503
    code = "service_unavailable"


def _error(status: int, code: str, message: str, headers: dict | None = None) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": {"code": code, "message": message}}, headers=headers)


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(_: Request, exc: AppError) -> JSONResponse:
        headers = {"WWW-Authenticate": "Bearer"} if isinstance(exc, UnauthorizedError) else None
        return _error(exc.status_code, exc.code, exc.message, headers)

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        fields = [".".join(str(p) for p in e.get("loc", ()) if p != "body") for e in exc.errors()]
        return JSONResponse(
            status_code=422,
            content={"error": {"code": "invalid_input", "message": "Verifique os dados informados.",
                               "fields": [f for f in fields if f]}},
        )

    @app.exception_handler(PyMongoError)
    async def _mongo_error(request: Request, exc: PyMongoError) -> JSONResponse:
        if isinstance(exc, DuplicateKeyError):
            return _error(409, "conflict", "Registro duplicado.")
        if isinstance(exc, WriteError) and exc.code == MONGO_DOCUMENT_VALIDATION_FAILED:
            logger.warning("Documento rejeitado pelo validador em %s: %s", request.url.path, exc.details)
            return _error(422, "invalid_document", "Os dados não passaram na validação do banco.")
        if isinstance(exc, (ConnectionFailure, NetworkTimeout, ExecutionTimeout)) or exc.timeout:
            logger.error("Banco indisponível/timeout em %s: %r", request.url.path, exc)
            return _error(503, "database_unavailable", "Serviço temporariamente indisponível. Tente novamente.")
        logger.exception("Erro inesperado do MongoDB em %s", request.url.path)
        return _error(500, "database_error", "Erro interno ao acessar os dados.")

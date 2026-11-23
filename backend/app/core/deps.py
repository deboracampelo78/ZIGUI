"""Dependências FastAPI compartilhadas: banco, usuário autenticado e papéis."""

from typing import Annotated, Any

from fastapi import Depends, Request
from pymongo.asynchronous.database import AsyncDatabase

from app.core.config import Settings, get_settings
from app.core.domain import UserRole, UserStatus
from app.core.errors import ForbiddenError, UnauthorizedError
from app.core.security import decode_session_token
from app.db.client import get_database
from app.db.collections import Col

Db = Annotated[AsyncDatabase, Depends(get_database)]
SettingsDep = Annotated[Settings, Depends(get_settings)]

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
# Proteção CSRF: requisições que alteram dados precisam deste cabeçalho. Um site de terceiros
# não consegue enviá-lo sem permissão de CORS (que o Zigui não concede).
CSRF_HEADER = "x-zigui-client"


def require_csrf_header(request: Request) -> None:
    if request.method not in SAFE_METHODS and not request.headers.get(CSRF_HEADER):
        raise ForbiddenError("Requisição sem cabeçalho de origem do Zigui.")


async def get_current_user(request: Request, db: Db, settings: SettingsDep) -> dict[str, Any]:
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        raise UnauthorizedError("Faça login para continuar.")
    require_csrf_header(request)
    user_id = decode_session_token(token, settings)
    user = await db[Col.USERS].find_one({"_id": user_id})
    if user is None or user.get("status") != UserStatus.ACTIVE:
        raise UnauthorizedError("Usuário inválido ou inativo.")
    return user


CurrentUser = Annotated[dict[str, Any], Depends(get_current_user)]


def require_role(role: UserRole):
    async def _check(user: CurrentUser) -> dict[str, Any]:
        if role not in user.get("roles", []):
            raise ForbiddenError("Permissão insuficiente.")
        return user

    return Depends(_check)

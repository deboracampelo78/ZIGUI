"""Login com Google e sessão do Zigui.

Fluxo:
  1. O PWA usa o botão "Entrar com Google" (Google Identity Services) e recebe um ID token.
  2. O backend valida o token com as chaves públicas do Google (assinatura, emissor,
     audiência = GOOGLE_CLIENT_ID, expiração e e-mail verificado).
  3. O backend emite a própria sessão (JWT assinado) em um cookie httpOnly.

O Zigui não guarda senhas: a autenticação é delegada ao Google.
"""

from dataclasses import dataclass
from datetime import timedelta

import jwt
from bson import ObjectId
from fastapi.concurrency import run_in_threadpool
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token

from app.core.config import Settings
from app.core.errors import UnauthorizedError
from app.core.time import utcnow

GOOGLE_ISSUERS = {"accounts.google.com", "https://accounts.google.com"}
_google_request = google_requests.Request()  # reaproveita o cache das chaves públicas


@dataclass(frozen=True)
class GoogleIdentity:
    sub: str  # identificador permanente da conta Google
    email: str
    name: str | None
    picture: str | None


def _verify_google_sync(credential: str, client_id: str) -> GoogleIdentity:
    try:
        claims = google_id_token.verify_oauth2_token(credential, _google_request, client_id)
    except ValueError as exc:  # assinatura, audiência ou expiração inválidas
        raise UnauthorizedError("Login com Google inválido ou expirado.") from exc
    if claims.get("iss") not in GOOGLE_ISSUERS:
        raise UnauthorizedError("Emissor do token inválido.")
    if not claims.get("email") or not claims.get("email_verified"):
        raise UnauthorizedError("A conta Google precisa ter um e-mail verificado.")
    return GoogleIdentity(sub=str(claims["sub"]), email=claims["email"].lower(),
                          name=claims.get("name"), picture=claims.get("picture"))


async def verify_google_credential(credential: str, settings: Settings) -> GoogleIdentity:
    # A biblioteca do Google é síncrona (pode buscar as chaves via HTTP): roda em thread.
    return await run_in_threadpool(_verify_google_sync, credential, settings.google_client_id)


def create_session_token(user_id: ObjectId, settings: Settings) -> str:
    now = utcnow()
    payload = {
        "sub": str(user_id),
        "iss": settings.jwt_issuer,
        "iat": now,
        "exp": now + timedelta(hours=settings.session_ttl_hours),
        "typ": "session",
    }
    return jwt.encode(payload, settings.jwt_secret.get_secret_value(), algorithm=settings.jwt_algorithm)


def decode_session_token(token: str, settings: Settings) -> ObjectId:
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret.get_secret_value(),
            algorithms=[settings.jwt_algorithm],
            issuer=settings.jwt_issuer,
            options={"require": ["sub", "exp", "iat", "iss"]},
        )
    except jwt.PyJWTError as exc:
        raise UnauthorizedError("Sessão inválida ou expirada.") from exc
    if payload.get("typ") != "session" or not ObjectId.is_valid(payload["sub"]):
        raise UnauthorizedError("Sessão inválida.")
    return ObjectId(payload["sub"])

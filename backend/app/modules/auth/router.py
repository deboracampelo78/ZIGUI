"""Login exclusivamente com Google. A sessão vai em cookie httpOnly (inacessível ao JavaScript)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from pydantic import Field

from app.core.config import Settings
from app.core.deps import CurrentUser, Db, SettingsDep, require_csrf_header
from app.core.domain import UserStatus
from app.core.errors import UnauthorizedError
from app.core.security import GoogleIdentity, create_session_token, verify_google_credential
from app.db.models import InputModel
from app.modules.audit.service import record_audit
from app.modules.users.repository import ProfilesRepository, UsersRepository
from app.modules.users.schemas import UserOut

router = APIRouter(prefix="/auth", tags=["auth"])


class GoogleLoginIn(InputModel):
    credential: str = Field(min_length=20, max_length=8192, description="ID token devolvido pelo Google")


async def get_google_verifier():
    """Injetável para permitir substituir a verificação nos testes."""
    return verify_google_credential


GoogleVerifier = Annotated[object, Depends(get_google_verifier)]


def _set_session_cookie(response: Response, token: str, settings: Settings) -> None:
    response.set_cookie(
        settings.session_cookie_name,
        token,
        max_age=settings.session_ttl_hours * 3600,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
        path="/api",
    )


@router.post("/google", response_model=UserOut, dependencies=[Depends(require_csrf_header)])
async def login_with_google(body: GoogleLoginIn, response: Response, request: Request,
                            db: Db, settings: SettingsDep, verify: GoogleVerifier):
    identity: GoogleIdentity = await verify(body.credential, settings)  # type: ignore[operator]
    users = UsersRepository(db)
    user, created = await users.upsert_from_google(identity)
    if user.get("status") != UserStatus.ACTIVE:
        await record_audit(db, action="auth.login_blocked", user_id=user["_id"], request=request)
        raise UnauthorizedError("Esta conta está suspensa.")

    profiles = ProfilesRepository(db, user["_id"])
    profile = await profiles.get_or_create()
    # Preenche nome e foto do Google só se o usuário ainda não personalizou.
    defaults = {k: v for k, v in (("display_name", identity.name), ("avatar_url", identity.picture))
                if v and not profile.get(k)}
    if defaults:
        await profiles.update_profile(defaults)

    _set_session_cookie(response, create_session_token(user["_id"], settings), settings)
    await record_audit(db, action="auth.signup" if created else "auth.login", user_id=user["_id"],
                       metadata={"provider": "google"}, request=request)
    return user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_csrf_header)])
async def logout(response: Response, settings: SettingsDep) -> None:
    response.delete_cookie(settings.session_cookie_name, path="/api")


@router.get("/me", response_model=UserOut)
async def me(user: CurrentUser):
    return user

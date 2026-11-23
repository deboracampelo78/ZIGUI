from datetime import UTC, date, datetime, time
from typing import Any

from fastapi import APIRouter, Request, Response, status

from app.core.deps import CurrentUser, Db, SettingsDep
from app.modules.audit.service import record_audit
from app.modules.users.repository import PreferencesRepository, ProfilesRepository, UsersRepository
from app.modules.users.schemas import (
    DeleteAccountIn,
    PreferencesOut,
    PreferencesUpdate,
    ProfileOut,
    ProfileUpdate,
)

router = APIRouter(prefix="/me", tags=["me"])


def _to_mongo(changes: dict[str, Any]) -> dict[str, Any]:
    # BSON não tem tipo "date" puro: convertemos para datetime UTC à meia-noite.
    return {k: datetime.combine(v, time.min, UTC) if type(v) is date else v for k, v in changes.items()}


@router.get("/profile", response_model=ProfileOut)
async def get_profile(db: Db, user: CurrentUser):
    return await ProfilesRepository(db, user["_id"]).get_or_create()


@router.patch("/profile", response_model=ProfileOut)
async def update_profile(body: ProfileUpdate, db: Db, user: CurrentUser):
    changes = _to_mongo(body.model_dump(exclude_unset=True))
    return await ProfilesRepository(db, user["_id"]).update_profile(changes)


@router.get("/preferences", response_model=PreferencesOut)
async def get_preferences(db: Db, user: CurrentUser):
    return await PreferencesRepository(db, user["_id"]).get_or_create()


@router.patch("/preferences", response_model=PreferencesOut)
async def update_preferences(body: PreferencesUpdate, db: Db, user: CurrentUser):
    return await PreferencesRepository(db, user["_id"]).update_preferences(body.model_dump(exclude_unset=True))


@router.post("/delete-account", status_code=status.HTTP_204_NO_CONTENT)
async def delete_account(body: DeleteAccountIn, db: Db, user: CurrentUser, request: Request,
                         response: Response, settings: SettingsDep) -> None:
    users = UsersRepository(db)
    # TODO: ao integrar o object storage, remover também os binários de personal_files.
    deleted = await users.purge_user(user["_id"])
    await record_audit(db, action="user.deleted", user_id=user["_id"], entity_type="user",
                       entity_id=user["_id"], metadata={"deleted": deleted}, request=request)
    response.delete_cookie(settings.session_cookie_name, path="/api")

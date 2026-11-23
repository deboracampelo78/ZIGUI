from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Path
from pydantic import BaseModel, Field, field_validator

from app.core.deps import CurrentUser, Db
from app.core.domain import Limits
from app.core.time import utcnow
from app.db.collections import Col
from app.db.models import InputModel, OutputModel
from app.db.pagination import Page, PageQuery
from app.db.repository import UserScopedRepository

router = APIRouter(prefix="/onboarding", tags=["onboarding"])

SLUG = r"^[a-z0-9]+(?:[-_][a-z0-9]+)*$"
AnswerValue = str | int | float | bool | list[str] | None


class OnboardingRepository(UserScopedRepository):
    """Uma resposta por (usuário, questionário, versão). Respostas embutidas no documento:
    lista limitada (MAX_ONBOARDING_ANSWERS), sempre lida e gravada em conjunto."""

    collection_name = Col.ONBOARDING_RESPONSES
    entity_label = "Resposta de onboarding"


class Answer(InputModel):
    question_id: str = Field(pattern=SLUG, max_length=Limits.SLUG)
    value: AnswerValue = None

    @field_validator("value")
    @classmethod
    def _bounded(cls, v: AnswerValue) -> AnswerValue:
        if isinstance(v, str) and len(v) > Limits.ANSWER_VALUE:
            raise ValueError("Resposta muito longa.")
        if isinstance(v, list) and (len(v) > 50 or any(len(i) > Limits.SHORT_TEXT for i in v)):
            raise ValueError("Lista de respostas muito grande.")
        return v


class OnboardingSubmit(InputModel):
    questionnaire_version: int = Field(ge=1)
    answers: list[Answer] = Field(max_length=Limits.MAX_ONBOARDING_ANSWERS)
    completed: bool = False


class AnswerOut(BaseModel):
    question_id: str
    value: AnswerValue = None


class OnboardingOut(OutputModel):
    questionnaire_key: str
    questionnaire_version: int
    answers: list[AnswerOut]
    completed_at: datetime | None = None


@router.put("/{questionnaire_key}", response_model=OnboardingOut)
async def submit(body: OnboardingSubmit, db: Db, user: CurrentUser,
                 questionnaire_key: Annotated[str, Path(pattern=SLUG, max_length=Limits.SLUG)]):
    """Salva (ou substitui) as respostas — idempotente, permite salvar rascunho."""
    return await OnboardingRepository(db, user["_id"]).upsert_one(
        {"questionnaire_key": questionnaire_key, "questionnaire_version": body.questionnaire_version},
        {"answers": [a.model_dump() for a in body.answers], "completed_at": utcnow() if body.completed else None},
    )


@router.get("", response_model=Page[OnboardingOut])
async def list_responses(db: Db, user: CurrentUser, page: PageQuery):
    items, cursor = await OnboardingRepository(db, user["_id"]).list_page(page)
    return Page(items=items, next_cursor=cursor, limit=page.limit)

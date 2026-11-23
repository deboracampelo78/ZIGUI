import logging
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.responses import JSONResponse

from app.core.config import get_settings
from app.core.errors import register_error_handlers
from app.db import client as mongo
from app.modules.auth.router import router as auth_router
from app.modules.conversations.router import router as conversations_router
from app.modules.files.router import router as files_router
from app.modules.journal.router import router as journal_router
from app.modules.journey_templates.router import router as templates_router
from app.modules.journeys.router import router as journeys_router
from app.modules.milestones.router import router as milestones_router
from app.modules.notifications.router import router as notifications_router
from app.modules.onboarding.router import router as onboarding_router
from app.modules.tasks.router import router as tasks_router
from app.modules.users.router import router as users_router
from app.modules.zigui.router import router as zigui_router

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(_: FastAPI):
    # O schema (collections, validadores, índices) é aplicado pelas migrations
    # (`python -m migrations up`), não no startup da API.
    await mongo.connect(get_settings())
    yield
    await mongo.disconnect()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=f"{settings.app_name} API",
        version="0.1.0",
        lifespan=lifespan,
        docs_url=None if settings.environment == "production" else "/docs",
    )
    register_error_handlers(app)

    api = APIRouter(prefix="/api/v1")
    for router in (
        auth_router, users_router, templates_router, journeys_router, tasks_router, onboarding_router,
        conversations_router, journal_router, files_router, milestones_router, notifications_router, zigui_router,
    ):
        api.include_router(router)
    app.include_router(api)

    @app.get("/health", tags=["health"])
    async def health():
        try:
            await mongo.get_database().command("ping")
            return {"status": "ok", "database": "ok"}
        except Exception:
            return JSONResponse(status_code=503, content={"status": "degraded", "database": "unavailable"})

    return app


app = create_app()

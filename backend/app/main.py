import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse

from app.core.config import get_settings
from app.core.errors import NotFoundError, register_error_handlers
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
from app.modules.zigui.preview import page_meta, render_index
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

    if settings.static_dir:
        mount_spa(app, Path(settings.static_dir))

    return app


# Arquivos com nome fixo que precisam ser revalidados a cada visita (o PWA se atualiza por eles).
NO_CACHE = {"index.html", "sw.js", "registerSW.js", "manifest.webmanifest"}
# Tipos fixos: não depender da tabela de tipos do sistema (no Windows, .js pode virar text/plain
# e o navegador recusa scripts de módulo assim).
MEDIA_TYPES = {
    ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".html": "text/html",
    ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
    ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2", ".txt": "text/plain",
}


def mount_spa(app: FastAPI, dist: Path) -> None:
    """Entrega as telas do PWA. Deve ser registrada DEPOIS das rotas da API.

    Arquivo existente -> é entregue; qualquer outro caminho -> index.html (o React Router
    resolve a rota no navegador). Caminhos /api/... nunca caem aqui como tela.
    """
    root = dist.resolve()
    index = root / "index.html"
    if not index.is_file():
        logging.getLogger("zigui").warning("STATIC_DIR sem index.html: %s", root)
        return

    template = index.read_text(encoding="utf-8")

    def index_page(request: Request, full_path: str) -> HTMLResponse:
        # Prévia do link (WhatsApp, Teams…): título e imagem conforme a página.
        meta = page_meta(full_path, dict(request.query_params), str(request.base_url), str(request.url))
        return HTMLResponse(render_index(template, meta), headers={"Cache-Control": "no-cache"})

    @app.get("/{full_path:path}", include_in_schema=False)
    async def spa(full_path: str, request: Request):
        if full_path == "api" or full_path.startswith("api/"):
            raise NotFoundError("Rota não encontrada.")
        target = (root / full_path).resolve()
        if full_path and target.is_file() and root in target.parents:  # bloqueia "../"
            if target.name in NO_CACHE:
                headers = {"Cache-Control": "no-cache"}
            elif target.parent.name == "assets":  # nomes com hash: podem ficar em cache para sempre
                headers = {"Cache-Control": "public, max-age=31536000, immutable"}
            else:
                headers = {"Cache-Control": "public, max-age=86400"}
            return FileResponse(target, headers=headers, media_type=MEDIA_TYPES.get(target.suffix.lower()))
        return index_page(request, full_path)


app = create_app()

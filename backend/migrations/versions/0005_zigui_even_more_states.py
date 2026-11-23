"""ZIGUI: mais 12 situações (respirar, vista, dormir, animar, coragem, saudades, carinho,
gratidão, foco, ideias, decidir, meditar). Reaplica o validador de zigui_sessions."""

from app.db.schema_sync import sync_schema

description = "Amplia zigui_sessions.state com mais 12 situações"


async def up(db) -> None:
    await sync_schema(db)


async def down(db) -> None:
    # Nada a desfazer com segurança: sessões já gravadas com estados novos continuariam válidas.
    return None

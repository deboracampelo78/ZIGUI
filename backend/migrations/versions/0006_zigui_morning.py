"""ZIGUI: nova situação "Bom dia" (morning). Reaplica o validador de zigui_sessions."""

from app.db.schema_sync import sync_schema

description = "Acrescenta a situação Bom dia em zigui_sessions.state"


async def up(db) -> None:
    await sync_schema(db)


async def down(db) -> None:
    # Nada a desfazer com segurança: sessões já gravadas como "morning" continuariam válidas.
    return None

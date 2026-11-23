"""ZIGUI: novas situações (ansiedade, pânico, sobrecarga, irritação, desânimo, mudança de
tarefa, dor de cabeça, fome). Reaplica o validador de zigui_sessions com o enum ampliado."""

from app.db.schema_sync import sync_schema

description = "Amplia zigui_sessions.state com novas situações"


async def up(db) -> None:
    await sync_schema(db)


async def down(db) -> None:
    # Não há o que desfazer com segurança: sessões já gravadas com estados novos continuariam válidas.
    return None

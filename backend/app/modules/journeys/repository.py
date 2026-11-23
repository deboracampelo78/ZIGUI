from bson import ObjectId

from app.db.collections import Col
from app.db.repository import UserScopedRepository


class JourneysRepository(UserScopedRepository):
    collection_name = Col.JOURNEYS
    entity_label = "Jornada"


class StepsRepository(UserScopedRepository):
    """Passos ficam em collection própria (não embutidos na jornada) porque:
    - são atualizados individualmente e com frequência (status, datas);
    - são referenciados por tarefas (tasks.step_id) e marcos;
    - o usuário pode adicionar passos, então a lista não é limitada por natureza.
    A jornada guarda apenas um resumo desnormalizado (`progress`)."""

    collection_name = Col.JOURNEY_STEPS
    entity_label = "Passo"

    async def next_order(self, journey_id: ObjectId) -> int:
        last = await self.col.find_one(self._scoped({"journey_id": journey_id}), {"order": 1}, sort=[("order", -1)])
        return (last["order"] + 1) if last else 0

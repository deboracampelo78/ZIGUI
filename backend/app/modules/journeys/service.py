"""Regras de negócio de jornadas: criação a partir de modelo, progresso e exclusão em cascata."""

from typing import Any

from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase

from app.core.domain import JourneyStatus, MilestoneKind, NotificationKind, StepStatus
from app.core.time import utcnow
from app.db.collections import Col
from app.modules.journey_templates.repository import TemplatesRepository
from app.modules.journeys.repository import JourneysRepository, StepsRepository
from app.modules.milestones.repository import MilestonesRepository
from app.modules.notifications.repository import NotificationsRepository

DONE_STATUSES = [StepStatus.COMPLETED.value, StepStatus.SKIPPED.value]


class JourneyService:
    def __init__(self, db: AsyncDatabase, user_id: ObjectId) -> None:
        self.db = db
        self.user_id = user_id
        self.journeys = JourneysRepository(db, user_id)
        self.steps = StepsRepository(db, user_id)

    async def create(self, data: dict[str, Any]) -> dict[str, Any]:
        template_id: ObjectId | None = data.pop("template_id", None)
        template = await TemplatesRepository(self.db).get(template_id) if template_id else None
        now = utcnow()
        journey = await self.journeys.insert(
            {
                "template_id": template_id,
                "template_version": template["version"] if template else None,
                "title": data.get("title") or (template["title"] if template else "Minha jornada"),
                "description": data.get("description", template.get("description") if template else None),
                "status": JourneyStatus.ACTIVE.value,
                "progress": {"total_steps": 0, "completed_steps": 0, "percent": 0},
                "current_step_id": None,
                "started_at": now,
                "completed_at": None,
                "target_date": data.get("target_date"),
            }
        )
        if template and template.get("steps"):
            steps = [
                {
                    "journey_id": journey["_id"],
                    "template_step_key": s["key"],
                    "title": s["title"],
                    "description": s.get("description"),
                    "order": s["order"],
                    "status": StepStatus.PENDING.value,
                    "started_at": None,
                    "completed_at": None,
                    "due_date": None,
                }
                for s in template["steps"]
            ]
            try:
                await self.steps.insert_many(steps)
            except Exception:
                # Ação compensatória: não deixar jornada "órfã" sem os passos.
                await self.steps.delete_many({"journey_id": journey["_id"]})
                await self.journeys.delete(journey["_id"])
                raise
            journey = await self.recalculate_progress(journey["_id"])

        await MilestonesRepository(self.db, self.user_id).insert(
            {"kind": MilestoneKind.JOURNEY_STARTED.value, "title": f"Início: {journey['title']}"[:200],
             "journey_id": journey["_id"], "step_id": None, "description": None, "achieved_at": now}
        )
        return journey

    async def recalculate_progress(self, journey_id: ObjectId) -> dict[str, Any]:
        """Recalcula o resumo de progresso a partir de journey_steps (fonte da verdade)."""
        pipeline = [
            {"$match": {"user_id": self.user_id, "journey_id": journey_id}},
            {"$group": {
                "_id": None,
                "total": {"$sum": 1},
                "done": {"$sum": {"$cond": [{"$in": ["$status", DONE_STATUSES]}, 1, 0]}},
            }},
        ]
        rows = await (await self.steps.col.aggregate(pipeline)).to_list(1)
        total, done = (rows[0]["total"], rows[0]["done"]) if rows else (0, 0)
        current = await self.steps.col.find_one(
            {"user_id": self.user_id, "journey_id": journey_id, "status": {"$nin": DONE_STATUSES}},
            {"_id": 1}, sort=[("order", 1)],
        )
        changes: dict[str, Any] = {
            "progress": {"total_steps": total, "completed_steps": done, "percent": round(done * 100 / total) if total else 0},
            "current_step_id": current["_id"] if current else None,
        }
        before = await self.journeys.get(journey_id, {"status": 1, "title": 1})
        just_completed = total > 0 and done == total and before["status"] == JourneyStatus.ACTIVE
        if just_completed:
            changes.update(status=JourneyStatus.COMPLETED.value, completed_at=utcnow())
        journey = await self.journeys.update(journey_id, changes)

        if just_completed:
            title = f"Jornada concluída: {journey['title']}"[:200]
            await MilestonesRepository(self.db, self.user_id).insert(
                {"kind": MilestoneKind.JOURNEY_COMPLETED.value, "title": title, "journey_id": journey_id,
                 "step_id": None, "description": None, "achieved_at": journey["completed_at"]}
            )
            await NotificationsRepository(self.db, self.user_id).notify(
                NotificationKind.MILESTONE, title, link=f"/journeys/{journey_id}"
            )
        return journey

    async def update_step(self, journey_id: ObjectId, step_id: ObjectId, changes: dict[str, Any]) -> dict[str, Any]:
        status = changes.get("status")
        if status:
            now = utcnow()
            current = await self.steps.get(step_id, {"started_at": 1})
            if status == StepStatus.IN_PROGRESS and not current.get("started_at"):
                changes["started_at"] = now
            changes["completed_at"] = now if status == StepStatus.COMPLETED else None
        step = await self.steps.update(step_id, changes, extra_filter={"journey_id": journey_id})
        if status:
            await self.recalculate_progress(journey_id)
        return step

    async def delete(self, journey_id: ObjectId) -> None:
        """Remove a jornada e o que só existe por causa dela (passos, tarefas, marcos).
        Conteúdo pessoal (diário, conversas, arquivos) é preservado e apenas desvinculado."""
        await self.journeys.ensure_exists(journey_id)
        scope = {"user_id": self.user_id, "journey_id": journey_id}
        for col in (Col.JOURNEY_STEPS, Col.TASKS, Col.MILESTONES):
            await self.db[col].delete_many(scope)
        for col in (Col.JOURNAL_ENTRIES, Col.CONVERSATIONS, Col.PERSONAL_FILES):
            await self.db[col].update_many(scope, {"$set": {"journey_id": None, "updated_at": utcnow()}})
        await self.journeys.delete(journey_id)

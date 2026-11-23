"""Exemplo de migration de dados: semeia um modelo de jornada inicial.

Modelo para futuras migrations de dados: idempotente (upsert por chave natural)
e reversível.
"""

from app.core.time import utcnow

description = "Semeia o modelo de jornada 'primeiros-passos'"

SLUG = "primeiros-passos"
STEPS = [
    ("boas-vindas", "Boas-vindas ao Zigui", "Conheça o app e defina seu objetivo."),
    ("perfil", "Complete seu perfil", "Conte um pouco sobre você."),
    ("primeira-tarefa", "Crie sua primeira tarefa", "Um pequeno passo para começar."),
    ("diario", "Escreva no diário", "Registre como você está se sentindo."),
]


async def up(db) -> None:
    now = utcnow()
    await db.journey_templates.update_one(
        {"slug": SLUG},
        {"$setOnInsert": {
            "slug": SLUG,
            "title": "Primeiros passos",
            "description": "Jornada introdutória para novos usuários do Zigui.",
            "category": "onboarding",
            "status": "published",
            "version": 1,
            "tags": ["inicio"],
            "steps": [{"key": k, "title": t, "description": d, "order": i, "estimated_days": 1}
                      for i, (k, t, d) in enumerate(STEPS)],
            "created_by": None,
            "created_at": now,
            "updated_at": now,
            "schema_version": 1,
        }},
        upsert=True,
    )


async def down(db) -> None:
    await db.journey_templates.delete_one({"slug": SLUG, "created_by": None})

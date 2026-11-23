from app.db.collections import Col
from app.db.repository import UserScopedRepository


class MilestonesRepository(UserScopedRepository):
    collection_name = Col.MILESTONES
    entity_label = "Marco"

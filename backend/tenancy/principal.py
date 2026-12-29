from dataclasses import dataclass
from uuid import UUID


@dataclass(frozen=True)
class VerifiedSchoolIdentity:
    tenant_id: UUID
    subject: UUID
    session_id: UUID | None = None
    epoch: int = 0

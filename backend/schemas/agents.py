from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from backend.core.canonical import MAX_NUMBER
from backend.core.crypto import load_public

Identifier = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")]
Scope = Annotated[str, Field(pattern=r"^[a-z]{1,24}:[a-z_]{1,32}$")]
Hash = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
Positive = Annotated[int, Field(ge=1, le=MAX_NUMBER)]
Signature = Annotated[str, Field(min_length=1, max_length=128)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Identity(Strict):
    agent_id: Identifier
    owner_id: Identifier
    public_key_ed25519: str = Field(min_length=44, max_length=44)

    @field_validator("public_key_ed25519")
    @classmethod
    def check_key(cls, key: str) -> str:
        load_public(key)
        return key


class Declaration(Strict):
    capability_name: Scope
    input_schema_hash: Hash
    output_schema_hash: Hash


class Intent(Identity):
    display_name: str = Field(min_length=1, max_length=80, pattern=r"^[^\p{C}]+$")
    capabilities: list[Declaration] = Field(min_length=1, max_length=16)

    @field_validator("capabilities")
    @classmethod
    def unique(cls, items: list[Declaration]) -> list[Declaration]:
        if len({c.capability_name for c in items}) != len(items):
            raise ValueError("Duplicate capability")
        return items


class Statement(Intent):
    purpose: Literal["aegismesh.register.v1"]
    challenge: Hash
    expires_at: Positive


class Registration(Strict):
    statement: Statement
    signature: Signature


class AgentView(Identity):
    display_name: str
    status: str
    key_epoch: int
    created_at: int
    updated_at: int
    revoked_at: int | None
    reputation: float
    stake_total: int
    stake_locked: int
    last_accepted_nonce: int


class CapabilityView(Declaration):
    agent_id: str
    capability_id: str
    created_at: int


class LeaseView(Strict):
    lease_id: str
    agent_id: str
    allowed_scope: str
    issued_at: int
    expires_at: int
    revoked_at: int | None
    key_epoch: int

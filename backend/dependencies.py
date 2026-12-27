from collections.abc import Iterator
from typing import Annotated, cast

from fastapi import Depends, Query, Request
from sqlalchemy import Engine
from sqlalchemy.orm import Session

from backend.config import Settings
from backend.database.session import transaction


def engine(request: Request) -> Engine:
    return cast(Engine, request.app.state.engine)


def settings(request: Request) -> Settings:
    return cast(Settings, request.app.state.settings)


Database = Annotated[Engine, Depends(engine)]
Config = Annotated[Settings, Depends(settings)]


def read(db: Database) -> Iterator[Session]:
    with transaction(db) as session:
        yield session


Reader = Annotated[Session, Depends(read, scope="function")]
Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0, le=2**53 - 1)]

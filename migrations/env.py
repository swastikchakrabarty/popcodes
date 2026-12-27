from alembic import context
from sqlalchemy import Connection

from backend.config import Settings
from backend.database.models import Base
from backend.database.session import make_engine


def run(connection: Connection) -> None:
    context.configure(connection=connection, target_metadata=Base.metadata, render_as_batch=True)
    with context.begin_transaction():
        context.run_migrations()


provided = context.config.attributes.get("connection")
if provided is not None:
    run(provided)
else:
    engine = make_engine(Settings())
    try:
        with engine.begin() as connection:
            run(connection)
    finally:
        engine.dispose()

from alembic import context
from sqlalchemy import event
from sqlalchemy.schema import CreateSchema

from app.config import Settings
from app.database import Database


if context.is_offline_mode():
    raise RuntimeError("DealMind's data migrations require a database connection.")

database = Database(context.config.attributes.get("settings") or Settings())
try:
    if not database.schema:
        # Follow SQLite's documented migration sequence so rebuilding parent tables
        # with foreign keys does not trip deferred DROP TABLE counters; verify below.
        event.remove(database.engine, "connect", Database._enable_foreign_keys)
    with database.engine.begin() as connection:
        if database.schema:
            connection.execute(CreateSchema(database.schema, if_not_exists=True))
        else:
            # SQLite's legacy transaction mode does not start a transaction for DDL.
            connection.exec_driver_sql("BEGIN IMMEDIATE")
        context.configure(
            connection=connection,
            target_metadata=database.metadata,
            version_table_schema=database.schema,
            include_schemas=bool(database.schema),
            include_name=lambda name, kind, parents: kind != "schema" or name == database.schema,
            include_object=lambda item, name, kind, reflected, other: (
                kind != "table" or item.schema == database.schema
            ),
        )
        with context.begin_transaction():
            context.run_migrations()
        if not database.schema:
            violations = connection.exec_driver_sql("PRAGMA foreign_key_check").fetchall()
            if violations:
                raise RuntimeError(f"Foreign key integrity check failed after migration: {violations}")
finally:
    database.engine.dispose()

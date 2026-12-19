from alembic import context
from sqlalchemy.schema import CreateSchema

from app.config import Settings
from app.database import Database


if context.is_offline_mode():
    raise RuntimeError("DealMind's data migrations require a database connection.")

database = Database(context.config.attributes.get("settings") or Settings())
try:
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
finally:
    database.engine.dispose()

"""Idempotent backfill CLI for persisted concerns and objections."""

import argparse
from uuid import UUID

from .config import Settings
from .database import Database
from .services.commitment_service import backfill_all_commitments
from .services.signal_service import BackfillSummary, backfill_all_workspaces


def run_backfill(database: Database, workspace_id: UUID | None = None) -> BackfillSummary:
    summary = backfill_all_workspaces(database, workspace_id=workspace_id)
    backfill_all_commitments(database, workspace_id=workspace_id)
    return summary


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--workspace-id",
        type=UUID,
        default=None,
        help="Optional workspace UUID to limit the backfill.",
    )
    args = parser.parse_args(argv)
    database = Database(Settings())
    try:
        summary = run_backfill(database, workspace_id=args.workspace_id)
    finally:
        database.engine.dispose()
    print(
        f"Processed {summary.processed_interactions} interactions: "
        f"{summary.concerns_created} concerns created, "
        f"{summary.objections_created} objections created, "
        f"{summary.signals_resolved} signals resolved, "
        f"{summary.skipped_existing} existing signals skipped."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

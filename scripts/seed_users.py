"""Provision workspace accounts from scripts/users.csv."""

import argparse
import csv
import json
import os
import re
import subprocess
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from tempfile import NamedTemporaryFile
from time import sleep
from urllib.parse import urlsplit
from uuid import UUID, uuid4

import httpx
from sqlalchemy import select, text
from sqlalchemy.exc import SQLAlchemyError

from backend.app.config import Settings
from backend.app.database import Database
from backend.app.schemas.deal import DealCreate
from backend.app.schemas.interaction import InteractionCreate


HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
CSV_PATH = HERE / "users.csv"
LINKS_PATH = HERE / "account-links.csv"
FIELDS = {"name", "email", "company", "role"}
ALLOWED_ROLES = {"owner", "manager", "rep"}
EMAIL = re.compile(r"[a-z0-9][a-z0-9._%+\-]*@[a-z0-9][a-z0-9.\-]*\.[a-z0-9]+", re.IGNORECASE)


class ProvisionError(Exception):
    pass


@dataclass(frozen=True)
class Person:
    name: str
    email: str
    company: str
    role: str


def read_users(path: Path) -> list[Person]:
    people = []
    emails = set()
    with path.open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        if len(reader.fieldnames or []) != 4 or set(reader.fieldnames or []) != FIELDS:
            raise ProvisionError("CSV headers must be name,email,company,role.")
        for row in reader:
            if None in row or any(row[field] is None for field in FIELDS):
                raise ProvisionError(f"Check the number of fields on CSV line {reader.line_num}.")
            name, email, company, role = (row[field].strip() for field in ("name", "email", "company", "role"))
            email, role = email.lower(), role.lower()
            if not (
                name and len(name) <= 200 and company and len(company) <= 200
                and len(email) <= 320 and EMAIL.fullmatch(email) and role in ALLOWED_ROLES
            ):
                raise ProvisionError(f"Check the name, email, company, and role on CSV line {reader.line_num}.")
            if email in emails:
                raise ProvisionError(f"Duplicate account on CSV line {reader.line_num}.")
            people.append(Person(name, email, company, role))
            emails.add(email)
    if not people:
        raise ProvisionError("The CSV has no account rows.")
    return people


def load_samples():
    result = subprocess.run(
        ["node", "--input-type=module", "-e",
         "import {samplePortfolio} from './frontend/src/services/demo.js'; "
         "console.log(JSON.stringify(samplePortfolio()))"],
        cwd=ROOT, capture_output=True, encoding="utf-8", check=True, timeout=20,
    )
    samples = json.loads(result.stdout)
    deals = {
        deal["id"]: (
            DealCreate(
                company=deal["company"], value=deal["value"], stage=deal["stage"],
                status=deal["status"], industry=deal.get("industry"), location=deal.get("location"),
                employees=deal.get("employees"), website=deal.get("website"),
                summary=deal.get("summary"), health_score=deal.get("healthScore"),
            ),
            datetime.fromisoformat(deal["createdAt"]),
        )
        for deal in samples["deals"]
    }
    interactions = [
        (note["dealId"], InteractionCreate.model_validate({
            key: note[key] for key in ("type", "title", "content", "date")
        }))
        for note in samples["interactions"]
    ]
    if not deals or not interactions or any(deal_id not in deals for deal_id, _ in interactions):
        raise ProvisionError("The sample portfolio is incomplete.")
    return deals, interactions


def provision_workspace(database: Database, user_id: UUID, person: Person, samples) -> bool:
    deals, interactions = samples
    now = datetime.now(UTC)
    with database.engine.begin() as connection:
        if database.schema:
            # Make retries and simultaneous scripts for the same user serialize.
            auth_user = connection.scalar(
                text("SELECT id FROM auth.users WHERE id = :id FOR UPDATE"), {"id": user_id}
            )
            if auth_user is None:
                raise ProvisionError("The database and Auth API must use the same Supabase project.")
        if connection.scalar(select(database.profiles.c.id).where(database.profiles.c.id == user_id)):
            return False

        workspace_id = uuid4()
        connection.execute(database.workspaces.insert().values(
            id=workspace_id, name=person.company, created_at=now,
        ))
        connection.execute(database.profiles.insert().values(
            id=user_id, workspace_id=workspace_id, full_name=person.name, email=person.email,
            role=person.role, active=True, created_at=now,
        ))
        deal_ids = {sample_id: uuid4() for sample_id in deals}
        connection.execute(database.deals.insert(), [
            {
                **deal.model_dump(), "id": deal_ids[sample_id], "workspace_id": workspace_id,
                "owner_id": user_id, "created_at": created_at, "updated_at": created_at,
            }
            for sample_id, (deal, created_at) in deals.items()
        ])
        connection.execute(database.interactions.insert(), [
            {
                **note.model_dump(exclude={"date"}), "id": uuid4(), "workspace_id": workspace_id,
                "deal_id": deal_ids[sample_id], "timestamp": note.date or now,
                "created_at": note.date or now, "memory_sync_status": "not_configured",
            }
            for sample_id, note in interactions
        ])
    return True


def listed_accounts(client: httpx.Client) -> dict[str, UUID]:
    accounts = {}
    page = 1
    while True:
        response = client.get("admin/users", params={"page": page, "per_page": 100})
        response.raise_for_status()
        users = response.json()["users"]
        accounts.update({
            entry["email"].strip().lower(): UUID(entry["id"]) for entry in users if entry.get("email")
        })
        if len(users) < 100:
            return accounts
        page += 1


def ensure_auth_user(client: httpx.Client, accounts: dict[str, UUID], person: Person) -> UUID:
    existing = accounts.get(person.email)
    if existing is not None:
        return existing
    response = client.post("admin/users", json={"email": person.email, "email_confirm": True})
    if response.status_code in (409, 422):
        accounts.update(listed_accounts(client))
        if person.email in accounts:
            return accounts[person.email]
    response.raise_for_status()
    user_id = UUID(response.json()["id"])
    accounts[person.email] = user_id
    return user_id


def read_links(path: Path) -> dict[str, str]:
    if not path.exists():
        return {}
    with path.open(encoding="utf-8", newline="") as file:
        return {row["email"]: row["recovery_link"] for row in csv.DictReader(file)}


def save_links(path: Path, links: dict[str, str]) -> None:
    file = NamedTemporaryFile(
        mode="w", encoding="utf-8", newline="", prefix=".account-links-", dir=path.parent, delete=False,
    )
    temporary_path = Path(file.name)
    try:
        with file:
            writer = csv.writer(file)
            writer.writerow(("email", "recovery_link"))
            writer.writerows(links.items())
        # File scanners can briefly hold the existing CSV open on Windows.
        for delay in (0.05, 0.1, 0.2, 0.4, 0):
            try:
                temporary_path.replace(path)
                break
            except PermissionError:
                if not delay:
                    raise
                sleep(delay)
    finally:
        temporary_path.unlink(missing_ok=True)


def run(people, database, client, redirect_to, refresh_links=False, links_path=LINKS_PATH):
    samples = load_samples()
    response = client.get("settings")
    response.raise_for_status()
    auth_settings = response.json()
    providers = auth_settings.get("external", {})
    if auth_settings.get("disable_signup") is not True or providers.get("anonymous_users"):
        raise ProvisionError("Disable public signup and anonymous sign-ins in Supabase Auth before provisioning.")
    if providers.get("email") is not True:
        raise ProvisionError("Enable the email provider in Supabase Auth before provisioning.")
    auth_accounts = listed_accounts(client)
    links = read_links(links_path)
    provisioned = generated = 0
    for person in people:
        user_id = ensure_auth_user(client, auth_accounts, person)
        provisioned += provision_workspace(database, user_id, person, samples)
        if refresh_links or person.email not in links:
            response = client.post(
                "admin/generate_link", params={"redirect_to": redirect_to},
                json={"type": "recovery", "email": person.email},
            )
            response.raise_for_status()
            links[person.email] = response.json()["action_link"]
            save_links(links_path, links)
            generated += 1
    return provisioned, generated


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh-links", action="store_true", help="Replace the local setup links for these accounts.")
    args = parser.parse_args()
    required = ("SUPABASE_URL", "SUPABASE_DB_URL", "SUPABASE_SERVICE_ROLE_KEY", "DEALMIND_RESET_URL")
    missing = [name for name in required if not os.environ.get(name)]
    if missing:
        parser.exit(1, "Set the required environment variables: " + ", ".join(missing) + "\n")
    database = None
    try:
        people = read_users(CSV_PATH)
        if any(person.email.endswith(".invalid") for person in people):
            raise ProvisionError("Replace the sample addresses before provisioning accounts.")
        redirect_to = os.environ["DEALMIND_RESET_URL"]
        redirect = urlsplit(redirect_to)
        if (
            not redirect.hostname or redirect.username or redirect.password
            or redirect.path != "/reset-password" or redirect.fragment or redirect.query
            or not (redirect.scheme == "https" or (
                redirect.scheme == "http" and redirect.hostname in {"localhost", "127.0.0.1"}
            ))
        ):
            raise ProvisionError("Set DEALMIND_RESET_URL to the app's /reset-password URL.")
        settings = Settings(
            _env_file=None, supabase_url=os.environ["SUPABASE_URL"],
            supabase_db_url=os.environ["SUPABASE_DB_URL"],
        )
        auth_url = f"{str(settings.supabase_url).rstrip('/')}/auth/v1/"
        if not auth_url.startswith("https://"):
            raise ProvisionError("Use an HTTPS Supabase project URL when provisioning accounts.")
        database = Database(settings)
        with database.engine.connect() as connection:
            connection.execute(select(database.profiles.c.id).limit(0))
        service_role = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
        with httpx.Client(
            base_url=auth_url, headers={"apikey": service_role, "Authorization": f"Bearer {service_role}"},
            timeout=15, follow_redirects=False,
        ) as client:
            created, generated = run(people, database, client, redirect_to, args.refresh_links)
        print(f"Processed {len(people)} accounts. Created {created} workspaces and saved {generated} setup links.")
    except ProvisionError as error:
        parser.exit(1, f"{error}\n")
    except httpx.HTTPStatusError as error:
        parser.exit(1, f"Supabase Auth returned HTTP {error.response.status_code}. Check project settings and retry.\n")
    except (OSError, ValueError, KeyError, subprocess.SubprocessError, httpx.RequestError, SQLAlchemyError):
        parser.exit(1, "Provisioning could not finish. Check the CSV, Node.js, and database and Auth settings.\n")
    finally:
        if database is not None:
            database.engine.dispose()


if __name__ == "__main__":
    main()

import calendar
import hashlib
import re
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Literal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from ..database import Database, WorkspaceDatabase
from ..schemas.commitment import CommitmentDirection
from ..schemas.contact import Contact, DealContact, normalize_text
from ..schemas.interaction import Interaction
from .contact_service import _match_contact, is_generic_speaker


SENTENCE_SPLIT = re.compile(r"(?:[!?;\n]|\.(?!\d))+")
SPEAKER_PREFIX = re.compile(
    r"^\s*(?P<label>[A-Za-z][A-Za-z0-9 .'\-]{0,40}?)(?:\s*\((?P<tag>[^)]{0,40})\))?\s*:\s*(?P<body>.*)$"
)
EXTERNAL_SPEAKER_TAG = re.compile(r"\b(?:customer|client|prospect)\b", re.I)
EXTERNAL_SPEAKER_LABEL = re.compile(r"^(?:customer|client|prospect)$", re.I)
DETAIL_MAX_LENGTH = 1000

# Ambiguous timing phrases that must leave due_date = None.
VAGUE_DATE = re.compile(
    r"\b(?:soon|asap|as soon as possible|next week|next month|next quarter|"
    r"later this week|later this month|later this quarter|sometime|eventually|"
    r"shortly|when possible|when ready|at some point|in a few days|in a bit)\b",
    re.I,
)

# Explicit ISO date: 2026-05-12
ISO_DATE = re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b")

_MONTHS = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}
_MONTH_PATTERN = "|".join(sorted(_MONTHS.keys(), key=len, reverse=True))
# "12 May" or "May 12" (with optional ordinal suffix and optional year)
DAY_MONTH = re.compile(
    rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s+({_MONTH_PATTERN})(?:\s+(\d{{4}}))?\b", re.I
)
MONTH_DAY = re.compile(
    rf"\b({_MONTH_PATTERN})\s+(\d{{1,2}})(?:st|nd|rd|th)?(?:,?\s+(\d{{4}}))?\b", re.I
)

_WEEKDAYS = {
    "monday": 0, "mon": 0,
    "tuesday": 1, "tue": 1, "tues": 1,
    "wednesday": 2, "wed": 2,
    "thursday": 3, "thu": 3, "thur": 3, "thurs": 3,
    "friday": 4, "fri": 4,
    "saturday": 5, "sat": 5,
    "sunday": 6, "sun": 6,
}
_WEEKDAY_PATTERN = "|".join(sorted(_WEEKDAYS.keys(), key=len, reverse=True))
WEEKDAY_RE = re.compile(rf"\b(?:by|on|before|this)\s+({_WEEKDAY_PATTERN})\b", re.I)

TODAY_RE = re.compile(r"\b(?:today|eod|end of (?:the )?day|tonight)\b", re.I)
TOMORROW_RE = re.compile(r"\btomorrow\b", re.I)
EOW_RE = re.compile(r"\b(?:end of (?:the )?week|eow)\b", re.I)
EOM_RE = re.compile(r"\b(?:end of (?:the )?month|eom)\b", re.I)

# Commitment patterns (intentionally conservative; implied promises go to eval fixture).
_ACTION_VERBS = (
    r"send|share|deliver|provide|forward|email|follow[\s-]+up|schedule|book|set up|"
    r"review|sign|approve|confirm|complete|prepare|draft|return|submit|upload|walk through|get\s+you"
)
_COMMIT_ADVERB = r"(?:\s+(?:definitely|gladly|promptly|also|quickly|happily|certainly))?"
OURS_COMMITMENT = re.compile(
    rf"\b(?:(?:i|we)(?:\s+will|'ll|’ll|\s+am going to|\s+are going to){_COMMIT_ADVERB}|let\s+(?:me|us))\s+(?:{_ACTION_VERBS})\b",
    re.I,
)
_THEIRS_ACTOR = (
    r"(?:they|customer|prospect|client|buyer|team|legal|security|procurement|finance|"
    r"the\s+(?:CFO|CTO|CEO|COO|CISO|VP|SVP|EVP|director|manager|customer|client|buyer|team|legal|security|procurement|finance)|"
    r"[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)"
)
THEIRS_COMMITMENT = re.compile(
    rf"\b{_THEIRS_ACTOR}(?:\s+will|'ll|’ll|\s+agreed to|\s+promised to){_COMMIT_ADVERB}\s+(?:{_ACTION_VERBS})\b",
)


def _ensure_utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def _resolve_tz(workspace_timezone: str) -> ZoneInfo:
    try:
        return ZoneInfo(workspace_timezone or "UTC")
    except ZoneInfoNotFoundError:
        return ZoneInfo("UTC")


def _safe_date(year: int, month: int, day: int) -> date | None:
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _nearest_future_yearless(local_today: date, month: int, day: int) -> date | None:
    candidate = _safe_date(local_today.year, month, day)
    if candidate is not None and candidate >= local_today:
        return candidate
    for offset in range(1, 5):
        next_candidate = _safe_date(local_today.year + offset, month, day)
        if next_candidate is not None:
            return next_candidate
    return None


def extract_due_date(
    text: str,
    interaction_timestamp: datetime,
    workspace_timezone: str = "UTC",
) -> date | None:
    if not text:
        return None
    local_today = _ensure_utc(interaction_timestamp).astimezone(_resolve_tz(workspace_timezone)).date()

    # 1. Explicit ISO date (YYYY-MM-DD)
    iso_match = ISO_DATE.search(text)
    if iso_match:
        parsed = _safe_date(int(iso_match.group(1)), int(iso_match.group(2)), int(iso_match.group(3)))
        if parsed is not None:
            return parsed

    # 2. Explicit Day Month [Year]
    dm_match = DAY_MONTH.search(text)
    if dm_match:
        day = int(dm_match.group(1))
        month = _MONTHS[dm_match.group(2).casefold()]
        if dm_match.group(3):
            parsed = _safe_date(int(dm_match.group(3)), month, day)
        else:
            parsed = _nearest_future_yearless(local_today, month, day)
        if parsed is not None:
            return parsed

    # 3. Explicit Month Day [Year]
    md_match = MONTH_DAY.search(text)
    if md_match:
        month = _MONTHS[md_match.group(1).casefold()]
        day = int(md_match.group(2))
        if md_match.group(3):
            parsed = _safe_date(int(md_match.group(3)), month, day)
        else:
            parsed = _nearest_future_yearless(local_today, month, day)
        if parsed is not None:
            return parsed

    # 4. Vague phrases leave due_date = None
    if VAGUE_DATE.search(text):
        return None

    # 5. Relative unambiguous phrases (check tomorrow before today so "tomorrow EOD" parses as tomorrow)
    if TOMORROW_RE.search(text):
        return local_today + timedelta(days=1)
    if TODAY_RE.search(text):
        return local_today

    wd_match = WEEKDAY_RE.search(text)
    if wd_match:
        target = _WEEKDAYS[wd_match.group(1).casefold()]
        # Same-day weekday means today (delta == 0)
        delta = (target - local_today.weekday()) % 7
        return local_today + timedelta(days=delta)

    if EOW_RE.search(text):
        # End of week = Friday (weekday 4). On Friday -> today; on Sat/Sun -> next Friday.
        delta = (4 - local_today.weekday()) % 7
        return local_today + timedelta(days=delta)

    if EOM_RE.search(text):
        last_day = calendar.monthrange(local_today.year, local_today.month)[1]
        return date(local_today.year, local_today.month, last_day)

    return None


@dataclass(frozen=True)
class CommitmentCandidate:
    direction: CommitmentDirection
    label: str
    detail: str
    quote: str
    due_date: date | None
    source_interaction_id: UUID
    fingerprint: str


@dataclass
class CommitmentSyncSummary:
    commitments_created: int = 0
    commitments_skipped: int = 0

    def add(self, other: "CommitmentSyncSummary") -> None:
        self.commitments_created += other.commitments_created
        self.commitments_skipped += other.commitments_skipped


def commitment_fingerprint(quote: str) -> str:
    normalized = " ".join(quote.casefold().split())
    return hashlib.sha256(f"commitment:{normalized}".encode("utf-8")).hexdigest()


def _label_for_quote(quote: str) -> str:
    cleaned = " ".join(quote.split()).strip()
    if len(cleaned) <= 140:
        return cleaned
    return cleaned[:137].rsplit(" ", 1)[0].strip() + "..."


def _split_sentence_spans(text: str) -> list[tuple[int, int, str]]:
    spans: list[tuple[int, int, str]] = []
    pos = 0
    for match in SENTENCE_SPLIT.finditer(text):
        segment = text[pos:match.start()]
        stripped = segment.strip()
        if stripped:
            leading_ws = len(segment) - len(segment.lstrip())
            start = pos + leading_ws
            spans.append((start, start + len(stripped), stripped))
        pos = match.end()
    segment = text[pos:]
    stripped = segment.strip()
    if stripped:
        leading_ws = len(segment) - len(segment.lstrip())
        start = pos + leading_ws
        spans.append((start, start + len(stripped), stripped))
    return spans


def _context_for_sentence(
    text: str,
    spans: list[tuple[int, int, str]],
    index: int,
    max_length: int = DETAIL_MAX_LENGTH,
) -> str:
    start_idx = max(0, index - 1)
    end_idx = min(len(spans) - 1, index + 1)
    ctx_start = spans[start_idx][0]
    ctx_end = spans[end_idx][1]
    if ctx_end < len(text) and text[ctx_end] in ".!?":
        ctx_end += 1
    context = text[ctx_start:ctx_end].strip()
    if len(context) > max_length:
        sent_start, sent_end, sent_text = spans[index]
        if sent_end < len(text) and text[sent_end] in ".!?":
            sent_end += 1
        if len(sent_text) >= max_length:
            return sent_text[: max_length - 3].rstrip() + "..."
        padding = (max_length - (sent_end - sent_start)) // 2
        win_start = max(ctx_start, sent_start - padding)
        win_end = min(ctx_end, sent_end + padding)
        context = text[win_start:win_end].strip()
    return context


def _parse_speaker_prefix(sentence: str) -> tuple[str | None, str | None, str]:
    match = SPEAKER_PREFIX.match(sentence)
    if not match:
        return None, None, sentence.strip()
    label = match.group("label").strip()
    raw_tag = match.group("tag")
    tag = raw_tag.strip() if raw_tag else None
    return label, tag, match.group("body").strip()


def _matches_member_name(label: str, member_names: list[str]) -> bool:
    if not member_names or is_generic_speaker(label):
        return False
    normalized = normalize_text(label)
    if not normalized:
        return False
    exact = [name for name in member_names if normalize_text(name) == normalized]
    if len(exact) == 1:
        return True
    if " " not in normalized:
        first_matches = [
            name for name in member_names if (normalize_text(name) or "").split(" ", 1)[0] == normalized
        ]
        if len(first_matches) == 1:
            return True
    return False


def _resolve_speaker_direction(
    label: str | None,
    tag: str | None,
    deal_contacts: list[DealContact] | list[Contact] | None,
    workspace_member_names: list[str] | None,
) -> CommitmentDirection:
    if not label:
        return "ours"
    if tag and EXTERNAL_SPEAKER_TAG.search(tag):
        return "theirs"
    if EXTERNAL_SPEAKER_LABEL.match(normalize_text(label) or ""):
        return "theirs"
    if deal_contacts and _match_contact(label, deal_contacts) is not None:
        return "theirs"
    if workspace_member_names and _matches_member_name(label, workspace_member_names):
        return "ours"
    if is_generic_speaker(label):
        return "ours"
    return "theirs"


def extract_interaction_commitments(
    interaction: Interaction,
    workspace_timezone: str = "UTC",
    deal_contacts: list[DealContact] | list[Contact] | None = None,
    workspace_member_names: list[str] | None = None,
) -> list[CommitmentCandidate]:
    text = interaction.content
    candidates: dict[str, CommitmentCandidate] = {}
    spans = _split_sentence_spans(text)
    active_label: str | None = None
    active_tag: str | None = None

    for idx, (_start, _end, quote) in enumerate(spans):
        speaker_label, speaker_tag, body = _parse_speaker_prefix(quote)
        if speaker_label is not None:
            active_label = speaker_label
            active_tag = speaker_tag
        direction: CommitmentDirection | None = None
        if OURS_COMMITMENT.search(body):
            direction = _resolve_speaker_direction(
                active_label, active_tag, deal_contacts, workspace_member_names
            )
        elif THEIRS_COMMITMENT.search(body):
            # Guard against "I will" / "We will" matching capitalized start
            first_word = body.split()[0].casefold() if body.split() else ""
            if first_word not in {"i", "we", "i'll", "we'll", "i’ll", "we’ll"}:
                direction = "theirs"
        if direction is None:
            continue

        fp = commitment_fingerprint(quote)
        due = extract_due_date(quote, interaction.timestamp, workspace_timezone)
        detail = _context_for_sentence(text, spans, idx)
        candidates[fp] = CommitmentCandidate(
            direction=direction,
            label=_label_for_quote(body),
            detail=detail,
            quote=quote,
            due_date=due,
            source_interaction_id=interaction.id,
            fingerprint=fp,
        )

    return list(candidates.values())


def _apply_commitments(
    connection,
    database: WorkspaceDatabase,
    deal_id: UUID,
    candidates: list[CommitmentCandidate],
    now: datetime,
) -> CommitmentSyncSummary:
    summary = CommitmentSyncSummary()
    if not candidates:
        return summary
    table = database.commitments
    workspace_id = database.workspace_id
    fingerprints = [c.fingerprint for c in candidates]
    existing_fps = set(
        connection.scalars(
            select(table.c.fingerprint).where(
                table.c.workspace_id == workspace_id,
                table.c.deal_id == deal_id,
                table.c.fingerprint.in_(fingerprints),
            )
        ).all()
    )
    for candidate in candidates:
        if candidate.fingerprint in existing_fps:
            summary.commitments_skipped += 1
            continue
        try:
            with connection.begin_nested():
                connection.execute(
                    table.insert().values(
                        id=uuid4(),
                        workspace_id=workspace_id,
                        deal_id=deal_id,
                        direction=candidate.direction,
                        status="open",
                        label=candidate.label,
                        detail=candidate.detail,
                        quote=candidate.quote,
                        source_interaction_id=candidate.source_interaction_id,
                        owner_id=None,
                        contact_id=None,
                        due_date=candidate.due_date,
                        fingerprint=candidate.fingerprint,
                        created_at=now,
                        updated_at=now,
                    )
                )
            summary.commitments_created += 1
            existing_fps.add(candidate.fingerprint)
        except IntegrityError:
            summary.commitments_skipped += 1
    return summary


def persist_interaction_commitments(
    database: WorkspaceDatabase,
    interaction: Interaction,
) -> CommitmentSyncSummary:
    tz = database.get_workspace_timezone()
    deal_contacts = database.list_deal_contacts(interaction.deal_id)
    member_names = database.list_workspace_member_names()
    candidates = extract_interaction_commitments(
        interaction,
        workspace_timezone=tz,
        deal_contacts=deal_contacts,
        workspace_member_names=member_names,
    )
    if not candidates:
        return CommitmentSyncSummary()
    now = datetime.now(UTC)
    with database.engine.begin() as connection:
        return _apply_commitments(connection, database, interaction.deal_id, candidates, now)


def backfill_workspace_commitments(database: WorkspaceDatabase) -> CommitmentSyncSummary:
    total = CommitmentSyncSummary()
    tz = database.get_workspace_timezone()
    member_names = database.list_workspace_member_names()
    contacts_by_deal: dict[UUID, list[DealContact]] = {}
    history = sorted(
        database.list_portfolio_interactions(),
        key=lambda record: (record.timestamp, record.id),
    )
    now = datetime.now(UTC)
    with database.engine.begin() as connection:
        for interaction in history:
            deal_contacts = contacts_by_deal.get(interaction.deal_id)
            if deal_contacts is None:
                deal_contacts = database.list_deal_contacts(interaction.deal_id)
                contacts_by_deal[interaction.deal_id] = deal_contacts
            candidates = extract_interaction_commitments(
                interaction,
                workspace_timezone=tz,
                deal_contacts=deal_contacts,
                workspace_member_names=member_names,
            )
            if candidates:
                total.add(_apply_commitments(connection, database, interaction.deal_id, candidates, now))
    return total


def backfill_all_commitments(
    database: Database, workspace_id: UUID | None = None
) -> CommitmentSyncSummary:
    total = CommitmentSyncSummary()
    workspace_ids = [workspace_id] if workspace_id is not None else database.list_all_workspace_ids()
    for ws_id in workspace_ids:
        total.add(backfill_workspace_commitments(WorkspaceDatabase(database, ws_id)))
    return total

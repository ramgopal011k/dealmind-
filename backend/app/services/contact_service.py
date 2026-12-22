import re
from dataclasses import dataclass
from uuid import UUID

from ..schemas.contact import Contact, DealContact, normalize_text
from ..schemas.interaction import Interaction


GENERIC_SPEAKER = re.compile(
    r"^(?:"
    r"speaker\s*\d*"
    r"|participant\s*\d*"
    r"|attendee\s*\d*"
    r"|panelist\s*\d*"
    r"|host|co-host|moderator|narrator|interviewer|interviewee"
    r"|me|myself|you|i|we|user|assistant|agent|rep|sales|caller\s*\d*|guest\s*\d*"
    r"|customer|prospect|client|unknown|notes?|summary|action items?|next steps?|agenda"
    r"|date|time|subject|title|from|to|cc|bcc|topic|status|risk|note|email|call|meeting"
    r")$",
    re.I,
)

LINE_SPEAKER = re.compile(r"^\s*([A-Za-z][A-Za-z .'\-]{0,48}?)\s*:\s*(.*)$")

ATTRIBUTION_VERB = re.compile(
    r"\b([A-Z][A-Za-z.'\-]+(?:\s+[A-Z][A-Za-z.'\-]+){0,2})\s+"
    r"(?:said|asked|mentioned|noted|flagged|raised|confirmed|stated|replied|wrote|"
    r"emailed|added|explained|warned|shared|called|pushed back)\b"
)


@dataclass(frozen=True)
class SpeakerAttribution:
    contact_id: UUID
    contact_name: str


def is_generic_speaker(label: str) -> bool:
    normalized = normalize_text(label)
    if not normalized or len(normalized) < 2:
        return True
    return bool(GENERIC_SPEAKER.match(normalized))


def _match_contact(label: str, contacts: list[DealContact] | list[Contact]) -> SpeakerAttribution | None:
    if not contacts or is_generic_speaker(label):
        return None
    normalized = normalize_text(label)
    if not normalized:
        return None

    exact = [c for c in contacts if normalize_text(c.name) == normalized]
    if len(exact) == 1:
        return SpeakerAttribution(contact_id=exact[0].id, contact_name=exact[0].name)

    # Allow first-name-only match only when unambiguous among linked contacts on this deal.
    if " " not in normalized:
        first_matches = [
            c for c in contacts if (normalize_text(c.name) or "").split(" ", 1)[0] == normalized
        ]
        if len(first_matches) == 1:
            return SpeakerAttribution(
                contact_id=first_matches[0].id,
                contact_name=first_matches[0].name,
            )
    return None


def attribute_quote_speaker(
    content: str | None,
    quote: str | None,
    contacts: list[DealContact] | list[Contact],
) -> SpeakerAttribution | None:
    """Attribute a quote to a linked Contact only when explicitly named in the source text."""
    if not content or not quote or not contacts:
        return None
    raw_quote = quote.strip()
    if not raw_quote:
        return None

    start = content.find(raw_quote)
    if start == -1:
        start = content.casefold().find(raw_quote.casefold())
    if start == -1:
        return None

    # 1. Check line-prefix speaker label on the quote's line (or immediately preceding label-only line).
    line_start = content.rfind("\n", 0, start) + 1
    line_end = content.find("\n", start)
    if line_end == -1:
        line_end = len(content)
    line = content[line_start:line_end]

    prefix_match = LINE_SPEAKER.match(line)
    if prefix_match:
        matched = _match_contact(prefix_match.group(1), contacts)
        if matched is not None:
            return matched

    if line_start > 0:
        prev_end = line_start - 1
        prev_start = content.rfind("\n", 0, prev_end) + 1
        prev_line = content[prev_start:prev_end].strip()
        if prev_line.endswith(":"):
            label = prev_line[:-1].strip()
            matched = _match_contact(label, contacts)
            if matched is not None:
                return matched

    # 2. Check explicit speech/attribution verb within the same sentence as the quote.
    pre_start = max(line_start, start - 80)
    prefix_text = content[pre_start:start]
    # Do not scan across an earlier sentence boundary (e.g. "Alice said hi. Bob replied '...'").
    for sep in (". ", "! ", "? "):
        boundary = prefix_text.rfind(sep)
        if boundary != -1:
            pre_start = pre_start + boundary + len(sep)
            prefix_text = content[pre_start:start]
    window_end = min(line_end, start + len(raw_quote) + 20)
    window = content[pre_start:window_end]
    candidates: list[SpeakerAttribution] = []
    seen_ids: set[UUID] = set()
    for match in ATTRIBUTION_VERB.finditer(window):
        matched = _match_contact(match.group(1), contacts)
        if matched is not None and matched.contact_id not in seen_ids:
            seen_ids.add(matched.contact_id)
            candidates.append(matched)
    if len(candidates) == 1:
        return candidates[0]

    return None


def find_unrecognized_speakers(
    interactions: list[Interaction],
    linked_contacts: list[DealContact] | list[Contact],
) -> list[str]:
    """Extract distinct non-generic speaker labels from interaction lines not yet linked to the deal."""
    found: dict[str, str] = {}
    for interaction in interactions:
        for raw_line in interaction.content.splitlines():
            match = LINE_SPEAKER.match(raw_line)
            if not match:
                continue
            label = " ".join(match.group(1).strip().split())
            if is_generic_speaker(label):
                continue
            # Require at least one uppercase letter and avoid overly long phrases
            if not any(ch.isupper() for ch in label) or len(label.split()) > 4:
                continue
            if _match_contact(label, linked_contacts) is not None:
                continue
            key = normalize_text(label)
            if key and key not in found:
                found[key] = label
    return list(found.values())

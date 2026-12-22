import re
from pathlib import Path


MAX_TRANSCRIPT_BYTES = 256 * 1024  # 256 KB
ALLOWED_TRANSCRIPT_EXTENSIONS = frozenset({".txt", ".md", ".vtt", ".srt"})

_TIMESTAMP_LINE = re.compile(
    r"^\s*(?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3}\s*-->\s*(?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3}.*$"
)
_CUE_NUMBER = re.compile(r"^\s*\d+\s*$")
_VTT_VOICE_TAG = re.compile(r"<v(?:\.[^>\s]+)*\s+([^>]+)>", re.I)
_HTML_TAG = re.compile(r"</?[^>]+>")


class TranscriptTooLargeError(ValueError):
    """Raised when a transcript exceeds the 256 KB limit."""


class UnsupportedTranscriptFormatError(ValueError):
    """Raised when a transcript filename uses an unsupported extension."""


class EmptyTranscriptError(ValueError):
    """Raised when no dialogue content remains after stripping headers/timestamps."""


def validate_transcript_extension(filename: str | None) -> str:
    if not filename or not filename.strip():
        return ".txt"
    ext = Path(filename.strip()).suffix.casefold()
    if ext and ext not in ALLOWED_TRANSCRIPT_EXTENSIONS:
        allowed = ", ".join(sorted(ALLOWED_TRANSCRIPT_EXTENSIONS))
        raise UnsupportedTranscriptFormatError(
            f"Unsupported transcript format '{ext}'. Allowed formats: {allowed}."
        )
    return ext or ".txt"


def validate_transcript_size(raw_bytes: bytes) -> None:
    if len(raw_bytes) > MAX_TRANSCRIPT_BYTES:
        raise TranscriptTooLargeError(
            f"Transcript exceeds maximum size of {MAX_TRANSCRIPT_BYTES // 1024} KB "
            f"({MAX_TRANSCRIPT_BYTES} bytes)."
        )


def _clean_cue_line(line: str) -> str:
    # Convert WebVTT voice tags: "<v Priya Sharma>Hello</v>" -> "Priya Sharma: Hello"
    voice_match = _VTT_VOICE_TAG.match(line.strip())
    if voice_match:
        speaker = voice_match.group(1).strip()
        rest = _VTT_VOICE_TAG.sub("", line, count=1)
        rest = _HTML_TAG.sub("", rest).strip()
        return f"{speaker}: {rest}" if rest else ""
    cleaned = _HTML_TAG.sub("", line).strip()
    return cleaned


def _parse_timed_subtitles(raw_text: str) -> str:
    lines = raw_text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    out: list[str] = []
    skip_block = False
    for raw_line in lines:
        stripped = raw_line.strip()
        if not stripped:
            skip_block = False
            continue
        upper = stripped.upper()
        if upper.startswith("WEBVTT") or upper.startswith("KIND:") or upper.startswith("LANGUAGE:"):
            continue
        if upper.startswith("NOTE") or upper.startswith("STYLE") or upper.startswith("REGION"):
            skip_block = True
            continue
        if skip_block:
            continue
        if _TIMESTAMP_LINE.match(stripped) or _CUE_NUMBER.match(stripped):
            continue
        cleaned = _clean_cue_line(raw_line)
        if cleaned:
            out.append(cleaned)
    return "\n".join(out).strip()


def _parse_plain_transcript(raw_text: str) -> str:
    lines = raw_text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    cleaned = [line.strip() for line in lines if line.strip()]
    return "\n".join(cleaned).strip()


def parse_transcript(raw_text: str, *, filename: str | None = None) -> str:
    ext = validate_transcript_extension(filename)
    raw_bytes = raw_text.encode("utf-8")
    validate_transcript_size(raw_bytes)

    stripped = raw_text.lstrip("\ufeff")
    if ext in {".vtt", ".srt"} or stripped.upper().startswith("WEBVTT") or _TIMESTAMP_LINE.search(stripped):
        parsed = _parse_timed_subtitles(stripped)
    else:
        parsed = _parse_plain_transcript(stripped)

    if not parsed:
        raise EmptyTranscriptError("Transcript contains no readable dialogue after parsing.")
    return parsed

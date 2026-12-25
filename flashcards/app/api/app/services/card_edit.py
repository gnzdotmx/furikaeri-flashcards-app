"""Validate card front/back JSON patches and best-effort sync into note fields for CSV export.

Limitation (documented): editing one card updates that card's templates and overlapping note
fields used by export. Sibling cards generated from the same note are not regenerated.
"""

from __future__ import annotations

import json
from typing import Any

from ..cards.types import json_dumps

_MAX_TEMPLATE_KEYS = 40
_MAX_EXAMPLES = 20
_MAX_STRING_LIST_ITEMS = 40


def validate_template_object(obj: dict[str, Any], *, max_chars: int, label: str) -> dict[str, Any]:
    """Validate a front/back template dict; raise ValueError on bad input."""
    if not isinstance(obj, dict):
        raise ValueError(f"{label} must be a JSON object")
    if len(obj) > _MAX_TEMPLATE_KEYS:
        raise ValueError(f"{label} has too many keys")
    out: dict[str, Any] = {}
    for key, value in obj.items():
        if not isinstance(key, str) or not key.strip():
            raise ValueError(f"{label} keys must be non-empty strings")
        if len(key) > 64:
            raise ValueError(f"{label} key too long")
        out[key] = _validate_value(value, max_chars=max_chars, path=f"{label}.{key}")
    return out


def _validate_value(value: Any, *, max_chars: int, path: str) -> Any:
    if value is None or isinstance(value, bool):
        return value
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return value
    if isinstance(value, str):
        if len(value) > max_chars:
            raise ValueError(f"{path} too long")
        return value
    if isinstance(value, list):
        if len(value) > _MAX_STRING_LIST_ITEMS:
            raise ValueError(f"{path} has too many items")
        items: list[Any] = []
        for i, item in enumerate(value):
            if item is None or isinstance(item, bool):
                items.append(item)
            elif isinstance(item, (int, float)) and not isinstance(item, bool):
                items.append(item)
            elif isinstance(item, str):
                if len(item) > max_chars:
                    raise ValueError(f"{path}[{i}] too long")
                items.append(item)
            else:
                raise ValueError(f"{path}[{i}] must be a string, number, bool, or null")
        return items
    raise ValueError(f"{path} must be a string, number, bool, null, or string list")


def dumps_template(obj: dict[str, Any]) -> str:
    return json_dumps(obj)


def template_payload_size_ok(front: dict[str, Any] | None, back: dict[str, Any] | None, *, max_chars: int) -> None:
    """Reject oversized serialized payloads (front+back)."""
    size = 0
    if front is not None:
        size += len(dumps_template(front))
    if back is not None:
        size += len(dumps_template(back))
    # Allow two full cells plus JSON overhead.
    if size > max_chars * 3:
        raise ValueError("template payload too large")


def sync_note_fields_from_card(
    *,
    source_type: str,
    fields: dict[str, Any],
    front: dict[str, Any] | None,
    back: dict[str, Any] | None,
) -> dict[str, Any]:
    """Merge overlapping card front/back keys into note.fields_json for CSV export."""
    updated = dict(fields)
    f = front or {}
    b = back or {}

    if source_type == "grammar":
        expr = b.get("expression") if b.get("expression") is not None else f.get("expression")
        if isinstance(expr, str) and expr.strip():
            updated["japanese_expression"] = expr.strip()
        if isinstance(b.get("meaning"), str):
            updated["english_meaning"] = b["meaning"].strip()
        if isinstance(b.get("structure"), str):
            updated["grammar_structure"] = b["structure"].strip()
    elif source_type == "kanji":
        kanji = f.get("kanji") if f.get("kanji") is not None else b.get("kanji")
        if isinstance(kanji, str) and kanji.strip():
            updated["kanji"] = kanji.strip()
        if isinstance(b.get("meaning"), str):
            updated["meaning"] = b["meaning"].strip()
        if isinstance(b.get("onyomi"), str):
            updated["onyomi"] = b["onyomi"].strip()
        if isinstance(b.get("kunyomi"), str):
            updated["kunyomi"] = b["kunyomi"].strip()
    elif source_type == "vocabulary":
        word = b.get("word") if b.get("word") is not None else f.get("word")
        if isinstance(word, str) and word.strip():
            updated["word"] = word.strip()
        reading = b.get("reading_kana") if b.get("reading_kana") is not None else f.get("reading_kana")
        if isinstance(reading, str):
            updated["reading_kana"] = reading.strip()
        if isinstance(b.get("meaning"), str):
            updated["meaning"] = b["meaning"].strip()
        if isinstance(f.get("pos"), str):
            updated["part_of_speech"] = f["pos"].strip()

    if isinstance(b.get("notes"), str):
        updated["notes"] = b["notes"].strip()

    examples = b.get("examples")
    if isinstance(examples, list):
        cleaned: list[str] = []
        for ex in examples[:_MAX_EXAMPLES]:
            if isinstance(ex, str) and ex.strip():
                cleaned.append(ex.strip())
        updated["examples"] = cleaned

    return updated


def parse_note_fields(fields_json: str | None) -> dict[str, Any]:
    if not fields_json or not str(fields_json).strip():
        return {}
    try:
        data = json.loads(fields_json)
    except (json.JSONDecodeError, TypeError):
        return {}
    return data if isinstance(data, dict) else {}

"""Unit tests for card front/back patch validation and note-field sync."""

from app.services.card_edit import (
    sync_note_fields_from_card,
    validate_template_object,
)


def test_validate_template_object_accepts_strings_and_examples() -> None:
    out = validate_template_object(
        {"word": "食べる", "examples": ["a", "b"], "n": 1, "ok": True, "x": None},
        max_chars=1000,
        label="front",
    )
    assert out["word"] == "食べる"
    assert out["examples"] == ["a", "b"]


def test_validate_template_object_rejects_nested_dict() -> None:
    try:
        validate_template_object({"bad": {"nested": 1}}, max_chars=1000, label="front")
        assert False, "expected ValueError"
    except ValueError as e:
        assert "front.bad" in str(e)


def test_validate_template_object_rejects_long_string() -> None:
    try:
        validate_template_object({"word": "x" * 50}, max_chars=10, label="back")
        assert False, "expected ValueError"
    except ValueError as e:
        assert "too long" in str(e)


def test_sync_note_fields_vocab() -> None:
    fields = {"word": "旧", "meaning": "old", "examples": []}
    synced = sync_note_fields_from_card(
        source_type="vocabulary",
        fields=fields,
        front={"word": "新", "pos": "n"},
        back={"word": "新", "reading_kana": "しん", "meaning": "new", "notes": "hint", "examples": ["例"]},
    )
    assert synced["word"] == "新"
    assert synced["reading_kana"] == "しん"
    assert synced["meaning"] == "new"
    assert synced["notes"] == "hint"
    assert synced["examples"] == ["例"]
    assert synced["part_of_speech"] == "n"


def test_sync_note_fields_grammar() -> None:
    synced = sync_note_fields_from_card(
        source_type="grammar",
        fields={},
        front={"expression": "〜たい"},
        back={"expression": "〜たい", "meaning": "want to", "structure": "Vたい"},
    )
    assert synced["japanese_expression"] == "〜たい"
    assert synced["english_meaning"] == "want to"
    assert synced["grammar_structure"] == "Vたい"

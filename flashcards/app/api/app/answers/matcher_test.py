"""Tests for Write-mode fuzzy answer matcher."""

from app.answers.matcher import (
    RATING_FOR_MATCH,
    collect_expected_answers,
    katakana_to_hiragana,
    match_card_typed_answer,
    match_typed_answer,
    normalize_answer,
)


def test_normalize_nfkc_and_strip():
    assert normalize_answer("  ＡＢＣ  ") == "abc"
    assert normalize_answer("ｶﾞ") == normalize_answer("ガ")


def test_normalize_katakana_to_hiragana():
    assert normalize_answer("タベモノ") == normalize_answer("たべもの")
    assert katakana_to_hiragana("ニチ") == "にち"


def test_normalize_casefold_english():
    assert normalize_answer("Day") == normalize_answer("day")
    assert normalize_answer("SUN") == "sun"


def test_exact_english_meaning_correct():
    result = match_typed_answer("day", ["day, sun"])
    assert result.match == "correct"
    assert result.rating == "good"


def test_alternative_meaning_accepted():
    result = match_typed_answer("sun", ["day, sun"])
    assert result.match == "correct"


def test_trailing_spaces_ignored():
    result = match_typed_answer("  day  ", ["day"])
    assert result.match == "correct"


def test_fullwidth_latin_matches():
    result = match_typed_answer("ｄａｙ", ["day"])
    assert result.match == "correct"


def test_kana_reading_katakana_input():
    result = match_typed_answer("ヒ", ["ひ"])
    assert result.match == "correct"
    assert result.rating == RATING_FOR_MATCH["correct"]


def test_halfwidth_katakana_reading():
    # NFKC converts halfwidth katakana; then we map to hiragana
    result = match_typed_answer("ﾋ", ["ひ"])
    assert result.match == "correct"


def test_wrong_answer():
    result = match_typed_answer("night", ["day, sun"])
    assert result.match == "wrong"
    assert result.rating == "again"


def test_partial_substring_english():
    result = match_typed_answer("beauti", ["beautiful"])
    assert result.match == "partial"
    assert result.rating == "hard"


def test_empty_typed_is_wrong():
    result = match_typed_answer("   ", ["day"])
    assert result.match == "wrong"


def test_collect_expected_vocab_meaning():
    expected = collect_expected_answers(
        card_type="vocab_meaning_recall",
        front={"word": "日"},
        back={"meaning": "day, sun", "reading_kana": "ひ"},
    )
    assert "day" in expected
    assert "sun" in expected


def test_collect_expected_vocab_reading():
    expected = collect_expected_answers(
        card_type="vocab_reading_recall",
        front={"word": "日"},
        back={"meaning": "day", "reading_kana": "ひ"},
    )
    assert expected == ["ひ"]


def test_collect_expected_kanji_readings():
    expected = collect_expected_answers(
        card_type="kanji_reading_recall",
        front={"kanji": "日"},
        back={"onyomi": "ニチ, ジツ", "kunyomi": "ひ, か", "meaning": "day"},
    )
    assert "ニチ" in expected
    assert "ひ" in expected


def test_collect_expected_grammar_structure():
    expected = collect_expected_answers(
        card_type="grammar_structure_production",
        front={"meaning": "to be", "expression": "だ"},
        back={"structure": "Noun + だ", "meaning": "to be", "expression": "だ"},
    )
    assert "Noun + だ" in expected


def test_collect_expected_grammar_cloze():
    expected = collect_expected_answers(
        card_type="grammar_cloze",
        front={"blank": "だ", "expression": "だ / です(da / desu)", "sentence_cloze": "これは本____。"},
        back={"expression": "だ / です(da / desu)", "meaning": "to be"},
    )
    assert "だ" in expected
    assert "です" in expected
    assert "da" not in expected
    assert "desu" not in expected


def test_match_card_typed_answer_integration():
    import json

    back = json.dumps({"meaning": "to eat", "reading_kana": "たべる", "word": "食べる"}, ensure_ascii=False)
    front = json.dumps({"word": "食べる", "reading_kana": "たべる"}, ensure_ascii=False)
    result = match_card_typed_answer(
        card_type="vocab_meaning_recall",
        front_template=front,
        back_template=back,
        typed_answer="To Eat",
    )
    assert result.match == "correct"
    assert result.rating == "good"
    assert "to eat" in result.expected_answer.lower()

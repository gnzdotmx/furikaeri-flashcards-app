"""Unit tests for Test mode quiz / distractor generation."""

from __future__ import annotations

import json
import random

import pytest

from app.quiz.generator import (
    MCQ_CHOICE_COUNT,
    apply_quiz_answer,
    build_mcq,
    build_quiz_summary,
    build_true_false,
    extract_card_content,
    generate_question,
    generate_test_questions,
    is_quiz_complete,
    select_distractors,
    QuizSessionState,
)


def _card(
    cid: str,
    *,
    card_type: str = "vocab_meaning_recall",
    word: str = "食べる",
    meaning: str = "to eat",
    reading: str = "たべる",
) -> dict:
    front = {"word": word, "reading_kana": reading, "prompt": "Recall meaning."}
    back = {"word": word, "reading_kana": reading, "meaning": meaning}
    return {
        "id": cid,
        "card_type": card_type,
        "front_template": json.dumps(front, ensure_ascii=False),
        "back_template": json.dumps(back, ensure_ascii=False),
    }


def test_extract_card_content_vocab():
    c = extract_card_content(_card("1"))
    assert c is not None
    assert c.prompt_term == "食べる"
    assert c.meaning == "to eat"
    assert c.reading == "たべる"


def test_select_distractors_prefers_same_card_type():
    target = extract_card_content(_card("t", meaning="to eat", word="食べる"))
    assert target is not None
    pool = [
        extract_card_content(_card("a", meaning="to drink", word="飲む", card_type="vocab_meaning_recall")),
        extract_card_content(_card("b", meaning="to sleep", word="寝る", card_type="vocab_meaning_recall")),
        extract_card_content(_card("c", meaning="to run", word="走る", card_type="vocab_meaning_recall")),
        extract_card_content(
            _card("d", meaning="day", word="日", card_type="kanji_meaning_recall")
        ),
    ]
    pool = [p for p in pool if p is not None]
    rng = random.Random(0)
    distractors = select_distractors(
        target=target, pool=pool, question_type="pick_meaning", count=3, rng=rng
    )
    assert len(distractors) == 3
    assert "to eat" not in distractors
    # All three vocab meanings should be preferred over kanji when enough exist
    assert set(distractors) == {"to drink", "to sleep", "to run"}


def test_select_distractors_small_deck_uses_fewer_options():
    target = extract_card_content(_card("t", meaning="to eat"))
    assert target is not None
    pool = [
        extract_card_content(_card("a", meaning="to drink", word="飲む")),
        extract_card_content(_card("b", meaning="to eat", word="喰う")),  # same meaning — skipped
    ]
    pool = [p for p in pool if p is not None]
    distractors = select_distractors(
        target=target, pool=pool, question_type="pick_meaning", count=3, rng=random.Random(1)
    )
    assert distractors == ["to drink"]


def test_select_distractors_falls_back_to_other_card_types():
    target = extract_card_content(_card("t", meaning="to eat", card_type="vocab_meaning_recall"))
    assert target is not None
    pool = [
        extract_card_content(_card("a", meaning="to drink", word="飲む", card_type="vocab_meaning_recall")),
        extract_card_content(_card("k1", meaning="day", word="日", card_type="kanji_meaning_recall")),
        extract_card_content(_card("k2", meaning="person", word="人", card_type="kanji_meaning_recall")),
    ]
    pool = [p for p in pool if p is not None]
    distractors = select_distractors(
        target=target, pool=pool, question_type="pick_meaning", count=3, rng=random.Random(2)
    )
    assert len(distractors) == 3
    assert "to drink" in distractors
    assert "to eat" not in distractors


def test_build_mcq_has_four_distinct_choices():
    cards = [
        _card("1", word="食べる", meaning="to eat", reading="たべる"),
        _card("2", word="飲む", meaning="to drink", reading="のむ"),
        _card("3", word="寝る", meaning="to sleep", reading="ねる"),
        _card("4", word="走る", meaning="to run", reading="はしる"),
        _card("5", word="書く", meaning="to write", reading="かく"),
    ]
    target = extract_card_content(cards[0])
    pool = [c for c in (extract_card_content(x) for x in cards) if c]
    assert target is not None
    q = build_mcq(
        target=target,
        pool=pool,
        question_type="pick_meaning",
        rng=random.Random(42),
    )
    assert q is not None
    assert len(q.choices) == MCQ_CHOICE_COUNT
    assert len(set(q.choices)) == MCQ_CHOICE_COUNT
    assert q.choices[q.correct_index] == "to eat"
    assert "correct_index" not in q.public_dict()
    assert q.public_dict()["choices"] == q.choices


def test_build_mcq_small_deck_allows_fewer_than_four_choices():
    cards = [
        _card("1", word="食べる", meaning="to eat"),
        _card("2", word="飲む", meaning="to drink"),
    ]
    target = extract_card_content(cards[0])
    pool = [c for c in (extract_card_content(x) for x in cards) if c]
    assert target is not None
    q = build_mcq(target=target, pool=pool, question_type="pick_meaning", rng=random.Random(0))
    assert q is not None
    assert len(q.choices) == 2
    assert q.choices[q.correct_index] == "to eat"


def test_build_true_false_true_and_false():
    cards = [
        _card("1", word="食べる", meaning="to eat"),
        _card("2", word="飲む", meaning="to drink"),
    ]
    target = extract_card_content(cards[0])
    pool = [c for c in (extract_card_content(x) for x in cards) if c]
    assert target is not None
    q_true = build_true_false(target=target, pool=pool, rng=random.Random(0))
    # rng=0 → random() < 0.5 is True for many seeds; try both seeds
    found_true = False
    found_false = False
    for seed in range(50):
        q = build_true_false(target=target, pool=pool, rng=random.Random(seed))
        assert q is not None
        assert q.choices == ["True", "False"]
        if q.correct_index == 0:
            found_true = True
            assert "to eat" in q.prompt
        else:
            found_false = True
            assert "to drink" in q.prompt
        if found_true and found_false:
            break
    assert found_true and found_false
    assert q_true is not None


def test_generate_test_questions_respects_count():
    cards = [_card(str(i), word=f"w{i}", meaning=f"m{i}", reading=f"r{i}") for i in range(10)]
    qs = generate_test_questions(cards, question_count=5, rng=random.Random(7))
    assert len(qs) == 5
    ids = {q.card_id for q in qs}
    assert len(ids) == 5


def test_generate_question_pick_reading():
    cards = [
        _card("1", word="食べる", meaning="to eat", reading="たべる", card_type="vocab_reading_recall"),
        _card("2", word="飲む", meaning="to drink", reading="のむ", card_type="vocab_reading_recall"),
        _card("3", word="寝る", meaning="to sleep", reading="ねる", card_type="vocab_reading_recall"),
        _card("4", word="走る", meaning="to run", reading="はしる", card_type="vocab_reading_recall"),
    ]
    q = generate_question(cards[0], cards, rng=random.Random(3), preferred_type="pick_reading")
    assert q is not None
    assert q.question_type == "pick_reading"
    assert q.choices[q.correct_index] == "たべる"


def test_apply_quiz_answer_and_summary():
    q1 = generate_question(
        _card("1", meaning="to eat"),
        [_card("1", meaning="to eat"), _card("2", word="飲む", meaning="to drink")],
        rng=random.Random(1),
        preferred_type="pick_meaning",
    )
    q2 = generate_question(
        _card("2", word="飲む", meaning="to drink"),
        [_card("1", meaning="to eat"), _card("2", word="飲む", meaning="to drink")],
        rng=random.Random(2),
        preferred_type="pick_meaning",
    )
    assert q1 and q2
    state = QuizSessionState(question_count=2, questions=[q1.to_state(), q2.to_state()], index=0)
    state, fb = apply_quiz_answer(state, card_id="1", selected_option=q1.correct_index)
    assert fb["correct"] is True
    assert state.correct_count == 1
    wrong = 0 if q2.correct_index != 0 else 1
    state, fb2 = apply_quiz_answer(state, card_id="2", selected_option=wrong)
    assert fb2["correct"] is False
    assert is_quiz_complete(state)
    summary = build_quiz_summary(state)
    assert summary["total"] == 2
    assert summary["correct_count"] == 1
    assert summary["percent"] == 50
    assert len(summary["mistakes"]) == 1


def test_apply_quiz_answer_rejects_out_of_range():
    q = generate_question(
        _card("1", meaning="to eat"),
        [_card("1", meaning="to eat"), _card("2", word="飲む", meaning="to drink")],
        rng=random.Random(1),
        preferred_type="pick_meaning",
    )
    assert q is not None
    state = QuizSessionState(question_count=1, questions=[q.to_state()], index=0)
    with pytest.raises(ValueError, match="out of range"):
        apply_quiz_answer(state, card_id="1", selected_option=99)

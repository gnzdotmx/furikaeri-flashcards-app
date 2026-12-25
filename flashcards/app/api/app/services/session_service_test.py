"""Unit tests for learn-mode queue logic in session_service."""

import pytest

from app.services.session_service import (
    apply_learn_answer,
    init_learn_state,
    is_learn_complete,
    learn_progress,
)


def test_init_learn_state_has_shuffled_queue():
    state = init_learn_state(batch_card_ids=["a", "b", "c"], batch_size=3)
    assert sorted(state["queue"]) == ["a", "b", "c"]
    assert state["mastered"] == []
    assert state["retries"] == 0


def test_know_removes_card_from_queue_and_marks_mastered():
    state = init_learn_state(batch_card_ids=["a", "b"], batch_size=2)
    state["queue"] = ["a", "b"]
    state = apply_learn_answer(state, card_id="a", know=True)
    assert state["queue"] == ["b"]
    assert state["mastered"] == ["a"]
    assert state["answers"] == 1
    assert state["retries"] == 0


def test_dont_know_requeues_card_at_end():
    state = init_learn_state(batch_card_ids=["a", "b"], batch_size=2)
    state["queue"] = ["a", "b"]
    state = apply_learn_answer(state, card_id="a", know=False)
    assert state["queue"] == ["b", "a"]
    assert state["mastered"] == []
    assert state["retries"] == 1


def test_all_cards_mastered_completes_session():
    state = init_learn_state(batch_card_ids=["a", "b"], batch_size=2)
    state["queue"] = ["a", "b"]
    state = apply_learn_answer(state, card_id="a", know=True)
    state = apply_learn_answer(state, card_id="b", know=True)
    assert is_learn_complete(state)
    progress = learn_progress(state)
    assert progress["mastered_count"] == 2
    assert progress["batch_total"] == 2


def test_failed_card_must_pass_again_before_complete():
    state = init_learn_state(batch_card_ids=["a", "b"], batch_size=2)
    state["queue"] = ["a", "b"]
    state = apply_learn_answer(state, card_id="a", know=False)
    state = apply_learn_answer(state, card_id="b", know=True)
    assert not is_learn_complete(state)
    state = apply_learn_answer(state, card_id="a", know=True)
    assert is_learn_complete(state)


def test_apply_learn_answer_rejects_wrong_current_card():
    state = init_learn_state(batch_card_ids=["a", "b"], batch_size=2)
    state["queue"] = ["a", "b"]
    with pytest.raises(ValueError, match="current learn card"):
        apply_learn_answer(state, card_id="b", know=True)

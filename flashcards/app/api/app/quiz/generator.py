"""Generate MCQ and true/false questions for Test mode.

Distractors are taken from other cards in the same deck, preferring the same
card type. Correct answer is never included in GET-next payloads — callers
must keep ``correct_index`` server-side only until after submission.
"""

from __future__ import annotations

import json
import random
from dataclasses import dataclass, field
from typing import Any, Literal

from ..cards.types import CardType

QuestionType = Literal["pick_meaning", "pick_reading", "true_false"]

MCQ_CHOICE_COUNT = 4


@dataclass(frozen=True)
class CardContent:
    card_id: str
    card_type: str
    prompt_term: str
    meaning: str
    reading: str


@dataclass
class QuizQuestion:
    card_id: str
    question_type: QuestionType
    prompt: str
    choices: list[str]
    correct_index: int
    card_type: str = ""

    def public_dict(self) -> dict[str, Any]:
        """Payload safe for GET /next (no correct answer)."""
        return {
            "question_type": self.question_type,
            "prompt": self.prompt,
            "choices": list(self.choices),
        }

    def to_state(self) -> dict[str, Any]:
        return {
            "card_id": self.card_id,
            "card_type": self.card_type,
            "question_type": self.question_type,
            "prompt": self.prompt,
            "choices": list(self.choices),
            "correct_index": self.correct_index,
        }

    @classmethod
    def from_state(cls, data: dict[str, Any]) -> QuizQuestion:
        return cls(
            card_id=str(data["card_id"]),
            question_type=data["question_type"],  # type: ignore[arg-type]
            prompt=str(data.get("prompt") or ""),
            choices=[str(c) for c in (data.get("choices") or [])],
            correct_index=int(data["correct_index"]),
            card_type=str(data.get("card_type") or ""),
        )


def _parse_template(raw: str | None) -> dict[str, Any]:
    if not raw:
        return {}
    try:
        data = json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return {}
    return data if isinstance(data, dict) else {}


def extract_card_content(card: dict[str, Any]) -> CardContent | None:
    """Pull prompt term, meaning, and reading from a card row."""
    front = _parse_template(card.get("front_template"))
    back = _parse_template(card.get("back_template"))
    card_type = str(card.get("card_type") or "")
    card_id = str(card.get("id") or "")

    meaning = str(back.get("meaning") or "").strip()
    reading = str(back.get("reading_kana") or front.get("reading_kana") or "").strip()
    if not reading and card_type == CardType.KANJI_READING_RECALL:
        onyomi = str(back.get("onyomi") or "").strip()
        kunyomi = str(back.get("kunyomi") or "").strip()
        reading = ", ".join(p for p in (onyomi, kunyomi) if p)

    term = (
        str(front.get("word") or back.get("word") or "").strip()
        or str(front.get("kanji") or back.get("kanji") or "").strip()
        or str(front.get("expression") or "").strip()
        or reading
    )
    if not term and not meaning and not reading:
        return None
    if not term:
        term = meaning or reading
    return CardContent(
        card_id=card_id,
        card_type=card_type,
        prompt_term=term,
        meaning=meaning,
        reading=reading,
    )


def _answer_for_type(content: CardContent, question_type: QuestionType) -> str | None:
    if question_type == "pick_meaning":
        return content.meaning or None
    if question_type == "pick_reading":
        return content.reading or None
    if question_type == "true_false":
        return content.meaning or content.reading or None
    return None


def available_question_types(content: CardContent) -> list[QuestionType]:
    types: list[QuestionType] = []
    if content.meaning:
        types.append("pick_meaning")
    if content.reading:
        types.append("pick_reading")
    if content.meaning or content.reading:
        types.append("true_false")
    return types


def select_distractors(
    *,
    target: CardContent,
    pool: list[CardContent],
    question_type: QuestionType,
    count: int = 3,
    rng: random.Random | None = None,
) -> list[str]:
    """Pick up to ``count`` distinct wrong answers from the pool.

    Prefers same card type. Falls back to other types when the same-type pool
    is too small (small decks).
    """
    rng = rng or random.Random()
    correct = _answer_for_type(target, question_type)
    if not correct:
        return []

    correct_n = correct.casefold().strip()

    def values_from(cards: list[CardContent]) -> list[str]:
        out: list[str] = []
        seen: set[str] = {correct_n}
        for c in cards:
            if c.card_id == target.card_id:
                continue
            val = _answer_for_type(c, question_type if question_type != "true_false" else "pick_meaning")
            if question_type == "true_false" and not val:
                val = _answer_for_type(c, "pick_reading")
            if not val:
                continue
            key = val.casefold().strip()
            if key in seen:
                continue
            seen.add(key)
            out.append(val)
        return out

    same_type = [c for c in pool if c.card_type == target.card_type]
    other_type = [c for c in pool if c.card_type != target.card_type]
    candidates = values_from(same_type)
    if len(candidates) < count:
        for v in values_from(other_type):
            if v.casefold().strip() not in {x.casefold().strip() for x in candidates}:
                candidates.append(v)
            if len(candidates) >= count:
                break

    if len(candidates) <= count:
        rng.shuffle(candidates)
        return candidates[:count]
    return rng.sample(candidates, count)


def _shuffle_with_correct(correct: str, distractors: list[str], rng: random.Random) -> tuple[list[str], int]:
    choices = [correct, *distractors]
    rng.shuffle(choices)
    correct_index = choices.index(correct)
    return choices, correct_index


def build_mcq(
    *,
    target: CardContent,
    pool: list[CardContent],
    question_type: Literal["pick_meaning", "pick_reading"],
    rng: random.Random | None = None,
) -> QuizQuestion | None:
    rng = rng or random.Random()
    correct = _answer_for_type(target, question_type)
    if not correct:
        return None
    distractors = select_distractors(
        target=target,
        pool=pool,
        question_type=question_type,
        count=MCQ_CHOICE_COUNT - 1,
        rng=rng,
    )
    # Need at least one distractor for a meaningful MCQ; allow fewer than 3 on small decks.
    if not distractors:
        return None
    choices, correct_index = _shuffle_with_correct(correct, distractors, rng)
    if question_type == "pick_meaning":
        prompt = f"What does 「{target.prompt_term}」 mean?"
    else:
        prompt = f"What is the reading of 「{target.prompt_term}」?"
    return QuizQuestion(
        card_id=target.card_id,
        question_type=question_type,
        prompt=prompt,
        choices=choices,
        correct_index=correct_index,
        card_type=target.card_type,
    )


def build_true_false(
    *,
    target: CardContent,
    pool: list[CardContent],
    rng: random.Random | None = None,
) -> QuizQuestion | None:
    rng = rng or random.Random()
    meaning = target.meaning or target.reading
    if not meaning:
        return None

    is_true = rng.random() < 0.5
    statement_answer = meaning
    if not is_true:
        distractors = select_distractors(
            target=target,
            pool=pool,
            question_type="pick_meaning" if target.meaning else "pick_reading",
            count=1,
            rng=rng,
        )
        if not distractors:
            # Cannot make a false statement without a distractor — fall back to true.
            is_true = True
        else:
            statement_answer = distractors[0]

    if target.meaning:
        prompt = f"True or false: 「{target.prompt_term}」 means “{statement_answer}”."
    else:
        prompt = f"True or false: the reading of 「{target.prompt_term}」 is “{statement_answer}”."

    choices = ["True", "False"]
    correct_index = 0 if is_true else 1
    return QuizQuestion(
        card_id=target.card_id,
        question_type="true_false",
        prompt=prompt,
        choices=choices,
        correct_index=correct_index,
        card_type=target.card_type,
    )


def generate_question(
    card: dict[str, Any],
    pool_cards: list[dict[str, Any]],
    *,
    rng: random.Random | None = None,
    preferred_type: QuestionType | None = None,
) -> QuizQuestion | None:
    """Build one quiz question for ``card`` using distractors from ``pool_cards``."""
    rng = rng or random.Random()
    target = extract_card_content(card)
    if not target:
        return None
    pool = [c for c in (extract_card_content(row) for row in pool_cards) if c is not None]
    types = available_question_types(target)
    if not types:
        return None
    if preferred_type and preferred_type in types:
        qtype: QuestionType = preferred_type
    else:
        qtype = rng.choice(types)

    if qtype == "true_false":
        q = build_true_false(target=target, pool=pool, rng=rng)
        if q:
            return q
        # Fall back to MCQ if T/F cannot be built
        types = [t for t in types if t != "true_false"]
        if not types:
            return None
        qtype = rng.choice(types)

    return build_mcq(target=target, pool=pool, question_type=qtype, rng=rng)  # type: ignore[arg-type]


def generate_test_questions(
    cards: list[dict[str, Any]],
    *,
    question_count: int,
    rng: random.Random | None = None,
) -> list[QuizQuestion]:
    """Sample up to ``question_count`` cards and generate one question each."""
    rng = rng or random.Random()
    if question_count < 1 or not cards:
        return []
    usable = [c for c in cards if extract_card_content(c) is not None]
    if not usable:
        return []
    sample_size = min(question_count, len(usable))
    selected = rng.sample(usable, sample_size)
    questions: list[QuizQuestion] = []
    for card in selected:
        q = generate_question(card, usable, rng=rng)
        if q:
            questions.append(q)
    rng.shuffle(questions)
    return questions


@dataclass
class QuizSessionState:
    question_count: int
    questions: list[dict[str, Any]] = field(default_factory=list)
    index: int = 0
    answers: list[dict[str, Any]] = field(default_factory=list)
    correct_count: int = 0

    def to_json_dict(self) -> dict[str, Any]:
        return {
            "mode": "test",
            "question_count": self.question_count,
            "questions": self.questions,
            "index": self.index,
            "answers": self.answers,
            "correct_count": self.correct_count,
        }

    @classmethod
    def from_json_dict(cls, data: dict[str, Any]) -> QuizSessionState:
        return cls(
            question_count=int(data.get("question_count") or 0),
            questions=list(data.get("questions") or []),
            index=int(data.get("index") or 0),
            answers=list(data.get("answers") or []),
            correct_count=int(data.get("correct_count") or 0),
        )


def quiz_progress(state: QuizSessionState) -> dict[str, int]:
    total = len(state.questions)
    return {
        "answered": len(state.answers),
        "total": total,
        "correct_count": state.correct_count,
        "current_index": min(state.index, total),
    }


def is_quiz_complete(state: QuizSessionState) -> bool:
    return len(state.questions) > 0 and state.index >= len(state.questions)


def apply_quiz_answer(
    state: QuizSessionState, *, card_id: str, selected_option: int
) -> tuple[QuizSessionState, dict[str, Any]]:
    """Record an answer for the current question. Returns (state, feedback)."""
    if is_quiz_complete(state):
        raise ValueError("test session already complete")
    if state.index < 0 or state.index >= len(state.questions):
        raise ValueError("no current test question")
    q = QuizQuestion.from_state(state.questions[state.index])
    if q.card_id != card_id:
        raise ValueError("card is not the current test card")
    if selected_option < 0 or selected_option >= len(q.choices):
        raise ValueError("selected_option out of range")

    correct = selected_option == q.correct_index
    if correct:
        state.correct_count += 1
    record = {
        "card_id": q.card_id,
        "question_type": q.question_type,
        "prompt": q.prompt,
        "choices": list(q.choices),
        "selected_option": selected_option,
        "correct_index": q.correct_index,
        "correct": correct,
    }
    state.answers.append(record)
    state.index += 1
    feedback = {
        "correct": correct,
        "correct_index": q.correct_index,
        "selected_option": selected_option,
        "choices": list(q.choices),
    }
    return state, feedback


def build_quiz_summary(state: QuizSessionState) -> dict[str, Any]:
    total = len(state.questions)
    correct_count = state.correct_count
    percent = int(round((correct_count / total) * 100)) if total else 0
    mistakes = [a for a in state.answers if not a.get("correct")]
    return {
        "total": total,
        "correct_count": correct_count,
        "percent": percent,
        "mistakes": mistakes,
        "answers": list(state.answers),
    }

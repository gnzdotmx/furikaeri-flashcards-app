"""Session logic: start session, next card, submit answer. Routes do HTTP and ownership checks."""

import json
import logging
import random
from typing import Any

from ..db import transaction
from ..repositories.cards import CardRepository
from ..repositories.events import EventRepository
from ..repositories.reviews import ReviewRepository
from ..repositories.sessions import SessionRepository
from ..repositories.users import UserRepository
from ..scheduler.clock import isoformat_z, utcnow
from ..scheduler.fsrs import FsrsScheduler, _default_learning_steps_minutes
from ..scheduler.strategy import ScheduleInput
from ..study_config import get_study_config
from ..personalization.bandit import reward_from_outcome
from ..personalization.repository import BanditRepository, FsrsParamsRepository
from ..cards.types import CardType
from ..quiz.generator import (
    QuizQuestion,
    QuizSessionState,
    apply_quiz_answer,
    build_quiz_summary,
    generate_test_questions,
    is_quiz_complete,
    quiz_progress,
)

logger = logging.getLogger(__name__)

LEARN_MODE = "learn"
TEST_MODE = "test"


def _parse_learn_state(raw: str | None) -> dict[str, Any] | None:
    if not raw:
        return None
    try:
        data = json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return None
    return data if isinstance(data, dict) else None


def _serialize_learn_state(state: dict[str, Any]) -> str:
    return json.dumps(state, separators=(",", ":"))


def init_learn_state(*, batch_card_ids: list[str], batch_size: int) -> dict[str, Any]:
    """Build initial learn queue: shuffled batch, empty mastered set."""
    queue = list(batch_card_ids)
    random.shuffle(queue)
    return {
        "batch_size": batch_size,
        "batch_card_ids": batch_card_ids,
        "mastered": [],
        "queue": queue,
        "retries": 0,
        "answers": 0,
    }


def learn_progress(state: dict[str, Any]) -> dict[str, int]:
    batch_total = len(state.get("batch_card_ids") or [])
    mastered = state.get("mastered") or []
    return {
        "mastered_count": len(mastered),
        "batch_total": batch_total,
        "retries": int(state.get("retries") or 0),
        "answers": int(state.get("answers") or 0),
    }


def apply_learn_answer(state: dict[str, Any], *, card_id: str, know: bool) -> dict[str, Any]:
    """Update learn queue after an answer. Returns updated state."""
    queue = list(state.get("queue") or [])
    mastered = list(state.get("mastered") or [])
    if not queue or queue[0] != card_id:
        raise ValueError("card is not the current learn card")

    queue.pop(0)
    state["answers"] = int(state.get("answers") or 0) + 1
    if know:
        if card_id not in mastered:
            mastered.append(card_id)
    else:
        queue.append(card_id)
        state["retries"] = int(state.get("retries") or 0) + 1

    state["queue"] = queue
    state["mastered"] = mastered
    return state


def is_learn_complete(state: dict[str, Any]) -> bool:
    batch_ids = state.get("batch_card_ids") or []
    mastered = state.get("mastered") or []
    return len(batch_ids) > 0 and len(mastered) >= len(batch_ids)


def start_session(
    conn,
    user_id: str,
    deck_id: str,
    mode: str,
    new_limit: int,
    include_listening: bool,
    batch_size: int | None = None,
    question_count: int | None = None,
    starred_only: bool = False,
) -> tuple[str, dict[str, Any] | None]:
    """Create study session. Returns (session_id, mode_meta or None)."""
    learn_state_json = None
    mode_meta = None
    effective_new_limit = new_limit

    if mode == LEARN_MODE:
        if batch_size is None or batch_size < 1:
            raise ValueError("batch_size required for learn mode")
        cards = CardRepository(conn)
        exclude_listening = () if include_listening else (CardType.VOCAB_LISTENING,)
        batch_card_ids = cards.get_learn_batch_card_ids(
            deck_id=deck_id,
            user_id=user_id,
            batch_size=int(batch_size),
            exclude_card_types=exclude_listening,
            starred_only=starred_only,
        )
        if not batch_card_ids:
            raise ValueError(
                "no starred cards available for learn batch"
                if starred_only
                else "no cards available for learn batch"
            )
        actual_batch = len(batch_card_ids)
        learn_state = init_learn_state(batch_card_ids=batch_card_ids, batch_size=actual_batch)
        learn_state_json = _serialize_learn_state(learn_state)
        effective_new_limit = actual_batch
        mode_meta = learn_progress(learn_state)

    elif mode == TEST_MODE:
        if question_count is None or question_count < 1:
            raise ValueError("question_count required for test mode")
        cards = CardRepository(conn)
        exclude_listening = () if include_listening else (CardType.VOCAB_LISTENING,)
        pool = cards.get_test_pool_cards(
            deck_id=deck_id,
            user_id=user_id,
            exclude_card_types=exclude_listening,
            starred_only=starred_only,
        )
        questions = generate_test_questions(pool, question_count=int(question_count))
        if not questions:
            raise ValueError(
                "no starred cards available for test session"
                if starred_only
                else "no cards available for test session"
            )
        test_state = QuizSessionState(
            question_count=len(questions),
            questions=[q.to_state() for q in questions],
            index=0,
            answers=[],
            correct_count=0,
        )
        learn_state_json = _serialize_learn_state(test_state.to_json_dict())
        effective_new_limit = len(questions)
        mode_meta = quiz_progress(test_state)

    with transaction(conn):
        sid = SessionRepository(conn).create_session(
            user_id=user_id,
            deck_id=deck_id,
            mode=mode,
            new_limit=effective_new_limit,
            include_listening=include_listening,
            starred_only=starred_only,
            learn_state_json=learn_state_json,
        )
    return sid, mode_meta


def get_next_card(conn, session_id: str, sess: dict, label: str | None) -> dict:
    """Pick next card or return done. Returns {kind: "done"} or {kind, card, new_remaining, presentation_defaults}."""
    if sess.get("mode") == LEARN_MODE:
        return _get_next_learn_card(conn, session_id, sess)
    if sess.get("mode") == TEST_MODE:
        return _get_next_test_card(conn, session_id, sess)

    sessions = SessionRepository(conn)
    user_id = sess["user_id"]
    deck_id = sess["deck_id"]
    new_remaining = max(0, int(sess["new_limit"]) - int(sess["new_shown"]))
    include_listening = bool(sess.get("include_listening", 1))
    starred_only = bool(sess.get("starred_only", 0))
    cards = CardRepository(conn)
    exclude_listening = () if include_listening else (CardType.VOCAB_LISTENING,)
    now = utcnow()
    now_iso = isoformat_z(now)
    sess_cfg = get_study_config().session
    _BACKLOG_THRESHOLD = sess_cfg.backlog_threshold
    _BACKLOG_VERY_HIGH = sess_cfg.backlog_very_high
    _BACKLOG_OVERWHELMING = sess_cfg.backlog_overwhelming
    furigana_mode = "hover"
    num_learning_steps = len(_default_learning_steps_minutes())
    learning_candidates = (
        cards.get_next_learning_cards(
            deck_id=deck_id,
            user_id=user_id,
            now_iso=now_iso,
            num_steps=num_learning_steps,
            limit=sess_cfg.candidate_limit,
            exclude_card_types=exclude_listening,
            label_tag=label,
            starred_only=starred_only,
        )
        if num_learning_steps else []
    )
    due_now = cards.count_due_now(deck_id=deck_id, user_id=user_id, now_iso=now_iso)
    due_first_order = ["again", "learning", "hard", "good", "new"]
    r = random.random()
    if due_now >= _BACKLOG_OVERWHELMING:
        pool_order = due_first_order
    elif due_now >= _BACKLOG_VERY_HIGH:
        pool_order = due_first_order if r < sess_cfg.pool_due_first_prob_very_high else ["new", "again", "learning", "hard", "good"]
    elif due_now >= _BACKLOG_THRESHOLD:
        pool_order = due_first_order if r < sess_cfg.pool_due_first_prob_high else ["new", "again", "learning", "hard", "good"]
    else:
        if r < sess_cfg.pool_again_prob:
            pool_order = ["again", "learning", "new", "hard", "good"]
        elif r < sess_cfg.pool_again_prob + sess_cfg.pool_learning_prob:
            pool_order = ["learning", "new", "again", "hard", "good"]
        elif r < sess_cfg.pool_again_prob + sess_cfg.pool_learning_prob + sess_cfg.pool_hard_prob:
            pool_order = ["hard", "again", "learning", "new", "good"]
        else:
            pool_order = ["good", "again", "learning", "new", "hard"]

    chosen = None
    kind = None
    for pool in pool_order:
        candidates = []
        if pool == "learning" and learning_candidates:
            candidates = learning_candidates
            kind = "learning"
        elif pool == "again":
            candidates = cards.get_next_due_cards(
                deck_id=deck_id,
                user_id=user_id,
                now_iso=now_iso,
                session_id=session_id,
                limit=sess_cfg.candidate_limit,
                exclude_card_types=exclude_listening,
                label_tag=label,
                starred_only=starred_only,
            )
            kind = "due"
        elif pool == "new" and new_remaining > 0:
            candidates = cards.get_next_new_cards(
                deck_id=deck_id,
                user_id=user_id,
                session_id=session_id,
                limit=sess_cfg.candidate_limit,
                exclude_card_types=exclude_listening,
                label_tag=label,
                starred_only=starred_only,
            )
            kind = "new"
        elif pool == "hard":
            candidates = cards.get_next_due_cards_with_last_rating(
                deck_id=deck_id,
                user_id=user_id,
                now_iso=now_iso,
                session_id=session_id,
                last_ratings=("hard",),
                limit=sess_cfg.candidate_limit,
                exclude_card_types=exclude_listening,
                label_tag=label,
                starred_only=starred_only,
            )
            kind = "due"
        elif pool == "good":
            candidates = cards.get_next_due_cards_with_last_rating(
                deck_id=deck_id,
                user_id=user_id,
                now_iso=now_iso,
                session_id=session_id,
                last_ratings=("good", "easy"),
                limit=sess_cfg.candidate_limit,
                exclude_card_types=exclude_listening,
                label_tag=label,
                starred_only=starred_only,
            )
            kind = "due"
        if candidates:
            chosen = random.choice(candidates)
            break

    if chosen:
        with transaction(conn):
            if kind != "learning":
                sessions.mark_seen(session_id=session_id, card_id=chosen["id"])
            if kind == "new":
                sessions.increment_new_shown(session_id=session_id)
            EventRepository(conn).append_event(
                user_id=user_id,
                session_id=session_id,
                event_type="card_shown",
                payload_json=json.dumps(
                    {"v": 1, "card_id": chosen["id"], "kind": kind, "furigana_mode": furigana_mode},
                    separators=(",", ":"),
                ),
            )
        if kind == "new":
            sess2 = sessions.get_session(session_id) or sess
            new_remaining = max(0, int(sess2["new_limit"]) - int(sess2["new_shown"]))
        return {"kind": kind, "card": chosen, "new_remaining": new_remaining, "presentation_defaults": {"furigana_mode": furigana_mode}}

    with transaction(conn):
        sessions.end_session(session_id=session_id)
    return {"kind": "done"}


def _get_next_learn_card(conn, session_id: str, sess: dict) -> dict:
    sessions = SessionRepository(conn)
    user_id = sess["user_id"]
    state = _parse_learn_state(sess.get("learn_state_json"))
    if not state:
        with transaction(conn):
            sessions.end_session(session_id=session_id)
        return {"kind": "done"}

    if is_learn_complete(state):
        with transaction(conn):
            sessions.end_session(session_id=session_id)
        progress = learn_progress(state)
        return {"kind": "done", "learn_summary": _learn_summary(state, progress, sess)}

    queue = state.get("queue") or []
    if not queue:
        with transaction(conn):
            sessions.end_session(session_id=session_id)
        progress = learn_progress(state)
        return {"kind": "done", "learn_summary": _learn_summary(state, progress, sess)}

    card_id = queue[0]
    cards = CardRepository(conn)
    chosen = cards.get_card_full_by_id(card_id)
    if not chosen:
        with transaction(conn):
            sessions.end_session(session_id=session_id)
        return {"kind": "done"}

    furigana_mode = "hover"
    progress = learn_progress(state)
    with transaction(conn):
        sessions.mark_seen(session_id=session_id, card_id=card_id)
        EventRepository(conn).append_event(
            user_id=user_id,
            session_id=session_id,
            event_type="card_shown",
            payload_json=json.dumps(
                {"v": 1, "card_id": card_id, "kind": "learn", "furigana_mode": furigana_mode},
                separators=(",", ":"),
            ),
        )
    return {
        "kind": "learn",
        "card": chosen,
        "learn_progress": progress,
        "presentation_defaults": {"furigana_mode": furigana_mode},
    }


def _learn_summary(state: dict[str, Any], progress: dict[str, int], sess: dict) -> dict[str, int]:
    return {
        "batch_total": progress["batch_total"],
        "mastered_count": progress["mastered_count"],
        "retries": progress["retries"],
        "answers": progress["answers"],
        "duration_ms": 0,
    }


def _parse_test_state(raw: str | None) -> QuizSessionState | None:
    data = _parse_learn_state(raw)
    if not data or "questions" not in data:
        return None
    try:
        return QuizSessionState.from_json_dict(data)
    except (TypeError, ValueError, KeyError):
        return None


def _get_next_test_card(conn, session_id: str, sess: dict) -> dict:
    sessions = SessionRepository(conn)
    user_id = sess["user_id"]
    state = _parse_test_state(sess.get("learn_state_json"))
    if not state:
        with transaction(conn):
            sessions.end_session(session_id=session_id)
        return {"kind": "done"}

    if is_quiz_complete(state):
        with transaction(conn):
            sessions.end_session(session_id=session_id)
        return {"kind": "done", "test_summary": build_quiz_summary(state)}

    q = QuizQuestion.from_state(state.questions[state.index])
    cards = CardRepository(conn)
    chosen = cards.get_card_full_by_id(q.card_id)
    if not chosen:
        with transaction(conn):
            sessions.end_session(session_id=session_id)
        return {"kind": "done"}

    progress = quiz_progress(state)
    with transaction(conn):
        sessions.mark_seen(session_id=session_id, card_id=q.card_id)
        EventRepository(conn).append_event(
            user_id=user_id,
            session_id=session_id,
            event_type="card_shown",
            payload_json=json.dumps(
                {
                    "v": 1,
                    "card_id": q.card_id,
                    "kind": "test",
                    "question_type": q.question_type,
                },
                separators=(",", ":"),
            ),
        )
    return {
        "kind": "test",
        "card": chosen,
        "question": q.public_dict(),
        "test_progress": progress,
        "presentation_defaults": {"furigana_mode": "hover"},
    }


def process_answer(
    conn,
    sess: dict,
    session_id: str,
    card_id: str,
    rating: str,
    time_ms: int,
    hints_used: int,
    know: bool | None = None,
    typed_answer: str | None = None,
    selected_option: int | None = None,
) -> dict:
    """Record answer, update review state and FSRS, maybe bandit. Returns response dict for POST answer."""
    if sess.get("mode") == TEST_MODE:
        if selected_option is None:
            raise ValueError("selected_option required for test mode")
        return _process_test_answer(
            conn, sess, session_id, card_id, selected_option, time_ms, hints_used
        )

    write_match: dict[str, Any] | None = None
    if typed_answer is not None:
        from ..answers.matcher import match_card_typed_answer

        card_row = CardRepository(conn).get_card_full_by_id(card_id)
        if not card_row:
            raise ValueError("card not found")
        result = match_card_typed_answer(
            card_type=str(card_row.get("card_type") or ""),
            front_template=card_row.get("front_template"),
            back_template=card_row.get("back_template"),
            typed_answer=typed_answer,
        )
        rating = result.rating
        write_match = {
            "match": result.match,
            "expected_answer": result.expected_answer,
        }

    if sess.get("mode") == LEARN_MODE:
        out = _process_learn_answer(conn, sess, session_id, card_id, rating, time_ms, hints_used, know)
        if write_match:
            out.update(write_match)
        return out

    import os

    from ..routes.common import process_token

    user_id = sess["user_id"]
    reviews = ReviewRepository(conn)
    rs = reviews.get_review_state(card_id, user_id)
    is_new = rs is None
    learning_step = int(rs.get("learning_step", -1)) if rs else -1
    if learning_step is None or learning_step < 0:
        learning_step = -1

    fsrs_params = FsrsParamsRepository(conn).get_params(user_id)
    user_settings = UserRepository(conn).get_settings(user_id) or {}
    sched_cfg = get_study_config().scheduler
    target_retention = float(user_settings.get("target_retention", sched_cfg.target_retention))
    raw_steps = fsrs_params.get("learning_steps_minutes")
    if isinstance(raw_steps, (list, tuple)) and len(raw_steps) > 0:
        learning_steps_minutes = tuple(int(x) for x in raw_steps)
    else:
        learning_steps_minutes = sched_cfg.learning_steps_minutes
    scheduler = FsrsScheduler(
        stability_multiplier=float(fsrs_params.get("stability_multiplier", 1.0)),
        target_retention=target_retention,
        learning_steps_minutes=learning_steps_minutes,
    )

    inp = ScheduleInput(
        now=utcnow(),
        is_new=is_new,
        stability=float(rs["stability"]) if rs else 0.0,
        difficulty=float(rs["difficulty"]) if rs else 0.0,
        lapses=int(rs["lapses"]) if rs else 0,
        reps=int(rs["reps"]) if rs else 0,
        avg_time_ms=int(rs["avg_time_ms"]) if rs else 0,
        streak=int(rs["streak"]) if rs else 0,
        learning_step=0 if is_new else learning_step,
    )

    out = scheduler.schedule(inp=inp, rating=rating, time_ms=time_ms)

    with transaction(conn):
        reviews.upsert_review_state(
            card_id=card_id,
            user_id=user_id,
            due_at=isoformat_z(out.due_at),
            stability=out.stability,
            difficulty=out.difficulty,
            last_rating=rating,
            lapses=out.lapses,
            reps=out.reps,
            avg_time_ms=out.avg_time_ms,
            streak=out.streak,
            leech_flag=out.leech_flag,
            learning_step=getattr(out, "learning_step", -1),
        )
        EventRepository(conn).append_event(
            user_id=user_id,
            session_id=session_id,
            event_type="answer_submitted",
            payload_json=json.dumps(
                {"v": 1, "card_id": card_id, "rating": rating, "time_ms": time_ms, "hints_used": hints_used, "is_new": is_new},
                separators=(",", ":"),
            ),
        )
    conn.commit()

    answer_total_row = conn.execute(
        "SELECT COUNT(*) AS cnt FROM events WHERE user_id = ? AND event_type = 'answer_submitted';",
        (user_id,),
    ).fetchone()
    answer_submitted_total = int(answer_total_row["cnt"]) if answer_total_row else 0

    try:
        with transaction(conn):
            row = conn.execute(
                """
                SELECT payload_json
                FROM events
                WHERE user_id = ? AND session_id = ? AND event_type = 'card_shown'
                ORDER BY ts DESC
                LIMIT 50;
                """,
                (user_id, session_id),
            ).fetchall()
            arm = None
            if row:
                for rr in row:
                    try:
                        payload = json.loads(rr["payload_json"])
                        if payload.get("card_id") == card_id:
                            arm = payload.get("furigana_mode")
                            break
                    except (json.JSONDecodeError, TypeError):
                        logger.debug(
                            "Skipping malformed card_shown payload",
                            extra={"session_id": session_id},
                        )
                        continue
            if arm in ("off", "hover", "on"):
                BanditRepository(conn).update_arm(
                    user_id=user_id,
                    experiment_key="furigana_mode",
                    arm_key=arm,
                    reward=reward_from_outcome(rating=rating, time_ms=time_ms),
                )

            last = conn.execute(
                """
                SELECT payload_json
                FROM events
                WHERE user_id = ? AND event_type = 'answer_submitted'
                ORDER BY ts DESC
                LIMIT 200;
                """,
                (user_id,),
            ).fetchall()
            if last and len(last) >= 30:
                n = 0
                again_n = 0
                for rr in last:
                    try:
                        payload = json.loads(rr["payload_json"])
                        if payload.get("rating") == "again":
                            again_n += 1
                        n += 1
                    except (json.JSONDecodeError, TypeError):
                        logger.debug(
                            "Skipping malformed answer_submitted payload",
                            extra={"session_id": session_id},
                        )
                        continue
                again_rate = float(again_n) / float(max(1, n))
                user_settings = UserRepository(conn).get_settings(user_id) or {}
                target = float(user_settings.get("target_retention", get_study_config().scheduler.target_retention))
                mult = float(FsrsParamsRepository(conn).get_params(user_id).get("stability_multiplier", 1.0))
                if again_rate > (1.0 - target) + 0.05:
                    mult = max(0.7, mult - 0.02)
                elif again_rate < (1.0 - target) - 0.05:
                    mult = min(1.3, mult + 0.01)
                FsrsParamsRepository(conn).set_stability_multiplier(user_id, mult)
    except Exception as e:
        logger.warning(
            "Bandit/FSRS update failed (answer still saved): %s",
            type(e).__name__,
            extra={"session_id": session_id, "user_id": user_id, "card_id": card_id},
        )

    response: dict[str, Any] = {
        "ok": True,
        "card_id": card_id,
        "rating": rating,
        "is_new": is_new,
        "next_due_at": isoformat_z(out.due_at),
        "stability": out.stability,
        "difficulty": out.difficulty,
        "lapses": out.lapses,
        "reps": out.reps,
        "leech_flag": out.leech_flag,
        "answer_submitted_total": answer_submitted_total,
        "_pid": os.getpid(),
        "_process_token": process_token,
    }
    if write_match:
        response.update(write_match)
    return response


def _know_from_answer(*, know: bool | None, rating: str) -> bool:
    if know is not None:
        return bool(know)
    return rating in ("good", "easy")


def _process_learn_answer(
    conn,
    sess: dict,
    session_id: str,
    card_id: str,
    rating: str,
    time_ms: int,
    hints_used: int,
    know: bool | None,
) -> dict:
    import os

    from ..routes.common import process_token

    user_id = sess["user_id"]
    sessions = SessionRepository(conn)
    state = _parse_learn_state(sess.get("learn_state_json"))
    if not state:
        raise ValueError("learn session state missing")

    resolved_know = _know_from_answer(know=know, rating=rating)
    try:
        state = apply_learn_answer(state, card_id=card_id, know=resolved_know)
    except ValueError as e:
        raise ValueError(str(e)) from e

    with transaction(conn):
        sessions.set_learn_state(session_id=session_id, learn_state_json=_serialize_learn_state(state))
        EventRepository(conn).append_event(
            user_id=user_id,
            session_id=session_id,
            event_type="answer_submitted",
            payload_json=json.dumps(
                {
                    "v": 1,
                    "card_id": card_id,
                    "rating": rating,
                    "know": resolved_know,
                    "time_ms": time_ms,
                    "hints_used": hints_used,
                    "mode": LEARN_MODE,
                },
                separators=(",", ":"),
            ),
        )
    conn.commit()

    progress = learn_progress(state)
    complete = is_learn_complete(state)
    if complete:
        with transaction(conn):
            sessions.end_session(session_id=session_id)

    answer_total_row = conn.execute(
        "SELECT COUNT(*) AS cnt FROM events WHERE user_id = ? AND event_type = 'answer_submitted';",
        (user_id,),
    ).fetchone()
    answer_submitted_total = int(answer_total_row["cnt"]) if answer_total_row else 0

    result: dict[str, Any] = {
        "ok": True,
        "card_id": card_id,
        "rating": rating,
        "know": resolved_know,
        "mode": LEARN_MODE,
        "learn_progress": progress,
        "session_complete": complete,
        "answer_submitted_total": answer_submitted_total,
        "_pid": os.getpid(),
        "_process_token": process_token,
    }
    if complete:
        result["learn_summary"] = _learn_summary(state, progress, sess)
    return result


def _process_test_answer(
    conn,
    sess: dict,
    session_id: str,
    card_id: str,
    selected_option: int,
    time_ms: int,
    hints_used: int,
) -> dict:
    import os

    from ..routes.common import process_token

    user_id = sess["user_id"]
    sessions = SessionRepository(conn)
    state = _parse_test_state(sess.get("learn_state_json"))
    if not state:
        raise ValueError("test session state missing")

    try:
        state, feedback = apply_quiz_answer(state, card_id=card_id, selected_option=int(selected_option))
    except ValueError as e:
        raise ValueError(str(e)) from e

    rating = "good" if feedback["correct"] else "again"
    complete = is_quiz_complete(state)

    with transaction(conn):
        sessions.set_mode_state(session_id=session_id, state_json=_serialize_learn_state(state.to_json_dict()))
        EventRepository(conn).append_event(
            user_id=user_id,
            session_id=session_id,
            event_type="answer_submitted",
            payload_json=json.dumps(
                {
                    "v": 1,
                    "card_id": card_id,
                    "rating": rating,
                    "correct": feedback["correct"],
                    "selected_option": feedback["selected_option"],
                    "time_ms": time_ms,
                    "hints_used": hints_used,
                    "mode": TEST_MODE,
                },
                separators=(",", ":"),
            ),
        )
        if complete:
            sessions.end_session(session_id=session_id)
    conn.commit()

    answer_total_row = conn.execute(
        "SELECT COUNT(*) AS cnt FROM events WHERE user_id = ? AND event_type = 'answer_submitted';",
        (user_id,),
    ).fetchone()
    answer_submitted_total = int(answer_total_row["cnt"]) if answer_total_row else 0

    result: dict[str, Any] = {
        "ok": True,
        "card_id": card_id,
        "rating": rating,
        "correct": feedback["correct"],
        "correct_index": feedback["correct_index"],
        "selected_option": feedback["selected_option"],
        "choices": feedback["choices"],
        "mode": TEST_MODE,
        "test_progress": quiz_progress(state),
        "session_complete": complete,
        "answer_submitted_total": answer_submitted_total,
        "_pid": os.getpid(),
        "_process_token": process_token,
    }
    if complete:
        result["test_summary"] = build_quiz_summary(state)
    return result

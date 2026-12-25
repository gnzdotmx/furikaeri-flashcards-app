import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { fetchDeckCards } from "../api";
import {
  advanceFalling,
  createFallingTerm,
  DEFAULT_GRAVITY_LIVES,
  findMatchingFalling,
  GRAVITY_SPAWN_INTERVAL_MS,
  MAX_ACTIVE_FALLING,
  scoreForHit,
  selectGravityTerms,
  shouldEndGravity,
  type FallingTerm,
  type GravitySpeed,
  type GravityTerm,
} from "../utils/gravityGame";

export type GravityGameProps = {
  deckId: string;
  speed: GravitySpeed;
  onEnd: () => void;
};

type GamePhase = "loading" | "playing" | "won" | "lost" | "error";

/** Cap dt after tab blur so terms don't teleport. */
const MAX_DT_MS = 48;

function paintTerm(el: HTMLElement, t: FallingTerm, fieldHeight: number) {
  // Drive Y via a CSS variable so React style={{ left }} re-renders don't wipe motion.
  el.style.setProperty("--gravity-y", `${(t.y / 100) * fieldHeight}px`);
}

export function GravityGame({ deckId, speed, onEnd }: GravityGameProps) {
  const [phase, setPhase] = useState<GamePhase>("loading");
  const [error, setError] = useState<string | null>(null);
  /** Membership only — vertical motion is painted via DOM each frame. */
  const [falling, setFalling] = useState<FallingTerm[]>([]);
  const [lives, setLives] = useState(DEFAULT_GRAVITY_LIVES);
  const [score, setScore] = useState(0);
  const [cleared, setCleared] = useState(0);
  const [total, setTotal] = useState(0);
  const [typed, setTyped] = useState("");
  const [roundKey, setRoundKey] = useState(0);
  const [flashMiss, setFlashMiss] = useState(false);

  const queueRef = useRef<GravityTerm[]>([]);
  const fallingRef = useRef<FallingTerm[]>([]);
  const livesRef = useRef(DEFAULT_GRAVITY_LIVES);
  const phaseRef = useRef<GamePhase>("loading");
  const lastSpawnRef = useRef(0);
  const lastTickRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const playfieldRef = useRef<HTMLDivElement>(null);
  const termNodesRef = useRef<Map<string, HTMLElement>>(new Map());
  const missFlashTimerRef = useRef<number | null>(null);

  const paintFalling = useCallback((terms: FallingTerm[]) => {
    const fieldH = playfieldRef.current?.clientHeight ?? 0;
    if (fieldH <= 0) return;
    for (const t of terms) {
      const el = termNodesRef.current.get(t.instanceId);
      if (el) paintTerm(el, t, fieldH);
    }
  }, []);

  const commitFalling = useCallback((next: FallingTerm[]) => {
    fallingRef.current = next;
    setFalling(next);
  }, []);

  const endIfNeeded = useCallback((nextLives: number, nextFalling: FallingTerm[]) => {
    const status = shouldEndGravity({
      lives: nextLives,
      queueLength: queueRef.current.length,
      fallingCount: nextFalling.length,
    });
    if (status === "playing") return;
    phaseRef.current = status;
    setPhase(status);
  }, []);

  const clearLoop = useCallback(() => {
    if (rafRef.current != null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (missFlashTimerRef.current != null) {
      window.clearTimeout(missFlashTimerRef.current);
      missFlashTimerRef.current = null;
    }
  }, []);

  const tick = useCallback(
    (now: number) => {
      if (phaseRef.current !== "playing") return;

      const prevTick = lastTickRef.current;
      lastTickRef.current = now;
      // First frame: dt=0 (spawn only). Thereafter use real frame delta.
      const dt = prevTick === 0 ? 0 : Math.min(MAX_DT_MS, now - prevTick);

      const { remaining, missed } = advanceFalling(fallingRef.current, dt);
      let nextLives = livesRef.current;
      let membershipChanged = missed.length > 0;

      if (missed.length > 0) {
        nextLives = Math.max(0, nextLives - missed.length);
        livesRef.current = nextLives;
        setLives(nextLives);
        setFlashMiss(true);
        if (missFlashTimerRef.current != null) window.clearTimeout(missFlashTimerRef.current);
        missFlashTimerRef.current = window.setTimeout(() => {
          setFlashMiss(false);
          missFlashTimerRef.current = null;
        }, 280);
      }

      let nextFalling = remaining;
      const spawnEvery = GRAVITY_SPAWN_INTERVAL_MS[speed];
      if (
        nextLives > 0 &&
        nextFalling.length < MAX_ACTIVE_FALLING &&
        queueRef.current.length > 0 &&
        now - lastSpawnRef.current >= spawnEvery
      ) {
        const nextTerm = queueRef.current.shift();
        if (nextTerm) {
          nextFalling = [...nextFalling, createFallingTerm(nextTerm, speed)];
          lastSpawnRef.current = now;
          membershipChanged = true;
        }
      }

      fallingRef.current = nextFalling;
      if (membershipChanged) {
        setFalling(nextFalling);
      } else {
        paintFalling(nextFalling);
      }
      endIfNeeded(nextLives, nextFalling);

      if (phaseRef.current === "playing") {
        rafRef.current = window.requestAnimationFrame(tick);
      }
    },
    [endIfNeeded, paintFalling, speed],
  );

  const startLoop = useCallback(() => {
    clearLoop();
    lastTickRef.current = 0;
    lastSpawnRef.current = performance.now() - GRAVITY_SPAWN_INTERVAL_MS[speed];
    rafRef.current = window.requestAnimationFrame(tick);
  }, [clearLoop, speed, tick]);

  const loadRound = useCallback(async () => {
    clearLoop();
    phaseRef.current = "loading";
    setPhase("loading");
    setError(null);
    commitFalling([]);
    termNodesRef.current.clear();
    livesRef.current = DEFAULT_GRAVITY_LIVES;
    setLives(DEFAULT_GRAVITY_LIVES);
    setScore(0);
    setCleared(0);
    setTyped("");
    setFlashMiss(false);
    queueRef.current = [];
    try {
      const res = await fetchDeckCards(deckId);
      const terms = selectGravityTerms(res.cards);
      if (terms.length < 1) {
        setError("Need at least 1 card with a term and reading/meaning to play Gravity.");
        phaseRef.current = "error";
        setPhase("error");
        return;
      }
      queueRef.current = terms;
      setTotal(terms.length);
      phaseRef.current = "playing";
      setPhase("playing");
      startLoop();
      window.setTimeout(() => inputRef.current?.focus(), 0);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load cards");
      phaseRef.current = "error";
      setPhase("error");
    }
  }, [clearLoop, commitFalling, deckId, startLoop]);

  useEffect(() => {
    void loadRound();
    return () => clearLoop();
  }, [loadRound, clearLoop, roundKey]);

  // After React mounts/updates term nodes, paint current y immediately.
  useLayoutEffect(() => {
    paintFalling(fallingRef.current);
  }, [falling, paintFalling]);

  // Shrink the playfield when the soft keyboard opens (visualViewport).
  useEffect(() => {
    if (phase !== "playing") return;
    const playfield = playfieldRef.current;
    if (!playfield) return;
    const vv = window.visualViewport;

    const syncPlayfield = () => {
      const viewportH = vv?.height ?? window.innerHeight;
      const chrome = 150; // stats + sticky input row + gaps
      const next = Math.max(120, Math.min(420, Math.round(viewportH - chrome)));
      playfield.style.setProperty("--gravity-playfield-height", `${next}px`);
      playfield.style.height = `${next}px`;
      paintFalling(fallingRef.current);
    };

    syncPlayfield();
    vv?.addEventListener("resize", syncPlayfield);
    vv?.addEventListener("scroll", syncPlayfield);
    window.addEventListener("resize", syncPlayfield);
    return () => {
      vv?.removeEventListener("resize", syncPlayfield);
      vv?.removeEventListener("scroll", syncPlayfield);
      window.removeEventListener("resize", syncPlayfield);
      playfield.style.removeProperty("--gravity-playfield-height");
      playfield.style.height = "";
    };
  }, [phase, paintFalling]);

  const submitAnswer = useCallback(() => {
    if (phaseRef.current !== "playing") return;
    const hit = findMatchingFalling(typed, fallingRef.current);
    if (!hit) {
      setTyped("");
      inputRef.current?.focus();
      return;
    }
    const nextFalling = fallingRef.current.filter((t) => t.instanceId !== hit.instanceId);
    termNodesRef.current.delete(hit.instanceId);
    commitFalling(nextFalling);
    setScore((s) => s + scoreForHit(hit.y));
    setCleared((n) => n + 1);
    setTyped("");
    endIfNeeded(livesRef.current, nextFalling);
    inputRef.current?.focus();
  }, [commitFalling, endIfNeeded, typed]);

  const playAgain = () => {
    setRoundKey((k) => k + 1);
  };

  if (phase === "loading") {
    return (
      <div className="gravityGame" role="status" aria-live="polite">
        <div className="muted">Loading gravity…</div>
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="gravityGame" role="alert">
        <div className="gravityError">{error}</div>
        <div className="row gravityActions">
          <button type="button" className="button buttonSecondary" onClick={playAgain}>
            Try again
          </button>
          <button type="button" className="button buttonPrimary" onClick={onEnd}>
            Done
          </button>
        </div>
      </div>
    );
  }

  const finished = phase === "won" || phase === "lost";

  return (
    <div className="gravityGame" role="region" aria-label="Gravity game">
      <div className="gravityStats" aria-live="polite">
        <span>
          Score <strong>{score}</strong>
        </span>
        <span className={flashMiss ? "gravityLivesFlash" : undefined}>
          Lives <strong>{lives}</strong>
        </span>
        <span>
          Cleared <strong>{cleared}</strong> / {total}
        </span>
        <span>
          Speed <strong>{speed}</strong>
        </span>
      </div>

      {finished ? (
        <div className="gravityComplete" role="status">
          <div className="gravityCompleteTitle">{phase === "won" ? "Gravity clear!" : "Out of lives"}</div>
          <p className="muted">
            Score {score}. Cleared {cleared} of {total} term{total === 1 ? "" : "s"}.
          </p>
          <div className="row gravityActions">
            <button type="button" className="button buttonPrimary" onClick={playAgain}>
              Play again
            </button>
            <button type="button" className="button buttonSecondary" onClick={onEnd}>
              Done
            </button>
          </div>
        </div>
      ) : null}

      <div
        ref={playfieldRef}
        className={`gravityPlayfield${flashMiss ? " gravityPlayfield-miss" : ""}`}
        aria-hidden={finished}
      >
        {falling.map((t) => (
          <div
            key={t.instanceId}
            className="gravityTerm"
            ref={(el) => {
              if (el) termNodesRef.current.set(t.instanceId, el);
              else termNodesRef.current.delete(t.instanceId);
            }}
            style={{ left: `${t.x}%` }}
          >
            {t.prompt}
          </div>
        ))}
        <div className="gravityFloor" aria-hidden="true" />
      </div>

      {!finished ? (
        <form
          className="gravityInputRow"
          onSubmit={(e) => {
            e.preventDefault();
            submitAnswer();
          }}
        >
          <label className="sr-only" htmlFor="gravity-answer">
            Type reading or meaning
          </label>
          <input
            ref={inputRef}
            id="gravity-answer"
            className="input gravityInput"
            type="text"
            value={typed}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Type reading or meaning…"
            aria-label="Type reading or meaning"
            onChange={(e) => setTyped(e.target.value)}
          />
          <button type="submit" className="button buttonPrimary">
            Enter
          </button>
          <button type="button" className="button buttonSecondary" onClick={onEnd}>
            End game
          </button>
        </form>
      ) : null}
    </div>
  );
}

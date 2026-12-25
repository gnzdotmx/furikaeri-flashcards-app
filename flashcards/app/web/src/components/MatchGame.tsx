import React, { useCallback, useEffect, useRef, useState } from "react";
import { fetchDeckCards } from "../api";
import {
  buildShuffledTiles,
  formatMatchTime,
  selectMatchPairs,
  tilesMatch,
  type MatchPairCount,
  type MatchTile,
} from "../utils/matchGame";

const MISMATCH_FLASH_MS = 550;

export type MatchGameProps = {
  deckId: string;
  pairCount: MatchPairCount;
  onEnd: () => void;
};

type GamePhase = "loading" | "playing" | "complete" | "error";

export function MatchGame({ deckId, pairCount, onEnd }: MatchGameProps) {
  const [phase, setPhase] = useState<GamePhase>("loading");
  const [error, setError] = useState<string | null>(null);
  const [tiles, setTiles] = useState<MatchTile[]>([]);
  const [matchedIds, setMatchedIds] = useState<Set<string>>(() => new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pendingMismatch, setPendingMismatch] = useState<[string, string] | null>(null);
  const [mistakes, setMistakes] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [roundKey, setRoundKey] = useState(0);

  const startMsRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const mismatchTimerRef = useRef<number | null>(null);
  const lockedRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (timerRef.current != null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mismatchTimerRef.current != null) {
      window.clearTimeout(mismatchTimerRef.current);
      mismatchTimerRef.current = null;
    }
  }, []);

  const startTimer = useCallback(() => {
    startMsRef.current = Date.now();
    setElapsedMs(0);
    if (timerRef.current != null) window.clearInterval(timerRef.current);
    timerRef.current = window.setInterval(() => {
      setElapsedMs(Date.now() - startMsRef.current);
    }, 200);
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current != null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setElapsedMs(Date.now() - startMsRef.current);
  }, []);

  const loadRound = useCallback(async () => {
    clearTimers();
    lockedRef.current = false;
    setPhase("loading");
    setError(null);
    setMatchedIds(new Set());
    setSelectedId(null);
    setPendingMismatch(null);
    setMistakes(0);
    setElapsedMs(0);
    setTiles([]);
    try {
      const res = await fetchDeckCards(deckId);
      const pairs = selectMatchPairs(res.cards, pairCount);
      if (pairs.length < 2) {
        setError("Need at least 2 cards with term and definition to play Match.");
        setPhase("error");
        return;
      }
      setTiles(buildShuffledTiles(pairs));
      setPhase("playing");
      startTimer();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load cards");
      setPhase("error");
    }
  }, [clearTimers, deckId, pairCount, startTimer]);

  useEffect(() => {
    void loadRound();
    return () => clearTimers();
  }, [loadRound, clearTimers, roundKey]);

  const onTileSelect = useCallback(
    (tile: MatchTile) => {
      if (phase !== "playing" || lockedRef.current) return;
      if (matchedIds.has(tile.pairId)) return;
      if (pendingMismatch) return;
      if (selectedId === tile.tileId) {
        setSelectedId(null);
        return;
      }

      if (!selectedId) {
        setSelectedId(tile.tileId);
        return;
      }

      const first = tiles.find((t) => t.tileId === selectedId);
      if (!first) {
        setSelectedId(tile.tileId);
        return;
      }

      if (tilesMatch(first, tile)) {
        const nextMatched = new Set(matchedIds);
        nextMatched.add(tile.pairId);
        setMatchedIds(nextMatched);
        setSelectedId(null);
        const totalPairs = tiles.length / 2;
        if (nextMatched.size >= totalPairs) {
          stopTimer();
          setPhase("complete");
        }
        return;
      }

      setMistakes((n) => n + 1);
      setPendingMismatch([first.tileId, tile.tileId]);
      setSelectedId(null);
      lockedRef.current = true;
      mismatchTimerRef.current = window.setTimeout(() => {
        setPendingMismatch(null);
        lockedRef.current = false;
        mismatchTimerRef.current = null;
      }, MISMATCH_FLASH_MS);
    },
    [matchedIds, pendingMismatch, phase, selectedId, stopTimer, tiles],
  );

  const playAgain = () => {
    setRoundKey((k) => k + 1);
  };

  if (phase === "loading") {
    return (
      <div className="matchGame" role="status" aria-live="polite">
        <div className="muted">Loading match board…</div>
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="matchGame" role="alert">
        <div className="matchError">{error}</div>
        <div className="row matchActions">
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

  const totalPairs = tiles.length / 2;
  const matchedCount = matchedIds.size;

  return (
    <div className="matchGame" role="region" aria-label="Match game">
      <div className="matchStats" aria-live="polite">
        <span>
          Time <strong>{formatMatchTime(elapsedMs)}</strong>
        </span>
        <span>
          Mistakes <strong>{mistakes}</strong>
        </span>
        <span>
          Matched <strong>{matchedCount}</strong> / {totalPairs}
        </span>
      </div>

      {phase === "complete" ? (
        <div className="matchComplete" role="status">
          <div className="matchCompleteTitle">Match complete</div>
          <p className="muted">
            Finished in {formatMatchTime(elapsedMs)} with {mistakes} mistake
            {mistakes === 1 ? "" : "s"}.
          </p>
          <div className="row matchActions">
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
        className="matchGrid"
        style={{ "--match-cols": Math.ceil(Math.sqrt(tiles.length)) } as React.CSSProperties}
        role="group"
        aria-label="Match tiles"
      >
        {tiles.map((tile) => {
          const isMatched = matchedIds.has(tile.pairId);
          const isSelected = selectedId === tile.tileId;
          const isMismatch = Boolean(
            pendingMismatch && (pendingMismatch[0] === tile.tileId || pendingMismatch[1] === tile.tileId),
          );
          let stateClass = "";
          if (isMatched) stateClass = "matchTile-matched";
          else if (isMismatch) stateClass = "matchTile-mismatch";
          else if (isSelected) stateClass = "matchTile-selected";

          return (
            <button
              key={tile.tileId}
              type="button"
              className={`matchTile ${stateClass}`.trim()}
              onClick={() => onTileSelect(tile)}
              disabled={isMatched || phase === "complete" || Boolean(pendingMismatch)}
              aria-pressed={isSelected}
              aria-label={`${tile.side}: ${tile.text}${isMatched ? ", matched" : ""}`}
            >
              <span className="matchTileSide">{tile.side === "term" ? "Term" : "Def"}</span>
              <span className="matchTileText">{tile.text}</span>
            </button>
          );
        })}
      </div>

      {phase === "playing" ? (
        <div className="row matchActions">
          <button type="button" className="button buttonSecondary" onClick={onEnd}>
            End match
          </button>
        </div>
      ) : null}
    </div>
  );
}

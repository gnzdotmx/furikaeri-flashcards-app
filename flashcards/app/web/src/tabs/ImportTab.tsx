import React, { useCallback, useEffect, useState } from "react";
import {
  createFolder,
  deleteDeck,
  deleteFolder,
  downloadDeckImportFormatCsv,
  fetchPublicDecks,
  forkDeck,
  patchDeckFolder,
  patchDeckVisibility,
  renameFolder,
  type Deck,
  type DeckVisibility,
  type Folder,
} from "../api";
import { useApp } from "../context/AppContext";
import { deckLevel, deckSourceType } from "../utils";
import type { ImportResult, SyncImportResult, SyncMergeExisting, SyncSourceType } from "../api";

export type ImportTabProps = {
  level: string;
  setLevel: (l: string) => void;
  importResult: ImportResult | null;
  setImportResult: (r: ImportResult | null) => void;
  syncResult: SyncImportResult | null;
  setSyncResult: (r: SyncImportResult | null) => void;
  syncDeckId: string;
  setSyncDeckId: (id: string) => void;
  syncLevel: string;
  setSyncLevel: (l: string) => void;
  syncSourceType: SyncSourceType;
  setSyncSourceType: (t: SyncSourceType) => void;
  syncFormat: string;
  setSyncFormat: (f: string) => void;
  syncMergeExisting: SyncMergeExisting;
  setSyncMergeExisting: (m: SyncMergeExisting) => void;
  deckName: string;
  setDeckName: (name: string) => void;
  onImportGrammar: (ev: React.FormEvent<HTMLFormElement>) => Promise<void>;
  onImportGenericVocab: (ev: React.FormEvent<HTMLFormElement>) => Promise<void>;
  onImportKanji: (ev: React.FormEvent<HTMLFormElement>) => Promise<void>;
  onSyncImport: (ev: React.FormEvent<HTMLFormElement>) => Promise<void>;
};

export function ImportTab(props: ImportTabProps) {
  const {
    level,
    setLevel,
    importResult,
    syncResult,
    syncDeckId,
    setSyncDeckId,
    syncLevel,
    setSyncLevel,
    syncSourceType,
    setSyncSourceType,
    syncFormat,
    setSyncFormat,
    syncMergeExisting,
    setSyncMergeExisting,
    deckName,
    setDeckName,
    onImportGrammar,
    onImportGenericVocab,
    onImportKanji,
    onSyncImport,
  } = props;
  const { decks, folders, busy, setError, onRefreshDecks, onRefreshFolders, selectedDeckId, setSelectedDeckId } =
    useApp();
  const [exportDeckId, setExportDeckId] = useState<string>("");
  const [exportBusy, setExportBusy] = useState(false);
  const [deleteDeckId, setDeleteDeckId] = useState<string>("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [activeImportSource, setActiveImportSource] = useState<"grammar" | "vocabulary" | "kanji">("grammar");
  const [visibilityDeckId, setVisibilityDeckId] = useState<string>("");
  const [visibilityBusy, setVisibilityBusy] = useState(false);
  const [publicDecks, setPublicDecks] = useState<Deck[] | null>(null);
  const [publicBusy, setPublicBusy] = useState(false);
  const [forkBusyId, setForkBusyId] = useState<string>("");
  const [newFolderName, setNewFolderName] = useState("");
  const [folderBusy, setFolderBusy] = useState(false);
  const [renameFolderId, setRenameFolderId] = useState<string>("");
  const [renameFolderValue, setRenameFolderValue] = useState("");
  const [assignDeckId, setAssignDeckId] = useState<string>("");
  const [assignFolderId, setAssignFolderId] = useState<string>("");

  const ownedDecks = (decks ?? []).filter((d) => d.owner_user_id != null);
  const folderList: Folder[] = folders ?? [];
  const visibilityTarget = (decks ?? []).find((d) => d.id === visibilityDeckId);
  const currentVisibility: DeckVisibility =
    visibilityTarget?.visibility === "public" ? "public" : "private";

  const folderNameById = (id: string | null | undefined) => {
    if (!id) return "Uncategorized";
    return folderList.find((f) => f.id === id)?.name ?? "Unknown folder";
  };

  const decksInFolder = (folderId: string | null) =>
    (decks ?? []).filter((d) => (folderId == null ? !d.folder_id : d.folder_id === folderId));

  const refreshPublicDecks = useCallback(async () => {
    setPublicBusy(true);
    try {
      const list = await fetchPublicDecks();
      setPublicDecks(list);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load public library");
    } finally {
      setPublicBusy(false);
    }
  }, [setError]);

  useEffect(() => {
    void refreshPublicDecks();
  }, [refreshPublicDecks]);

  const onExportCsv = useCallback(async () => {
    if (!exportDeckId) return;
    setError(null);
    setExportBusy(true);
    try {
      const deck = (decks ?? []).find((d) => d.id === exportDeckId);
      await downloadDeckImportFormatCsv(exportDeckId, deck?.name);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Export failed");
    } finally {
      setExportBusy(false);
    }
  }, [decks, exportDeckId, setError]);

  const onDeleteDeck = useCallback(async () => {
    if (!deleteDeckId) return;
    setError(null);
    setDeleteBusy(true);
    try {
      await deleteDeck(deleteDeckId);
      if (selectedDeckId === deleteDeckId) setSelectedDeckId("");
      await onRefreshDecks();
      await refreshPublicDecks();
      setDeleteDeckId("");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setDeleteBusy(false);
    }
  }, [deleteDeckId, onRefreshDecks, refreshPublicDecks, selectedDeckId, setError, setSelectedDeckId]);

  const onToggleVisibility = useCallback(async () => {
    if (!visibilityDeckId) return;
    setError(null);
    setVisibilityBusy(true);
    try {
      const next: DeckVisibility = currentVisibility === "public" ? "private" : "public";
      await patchDeckVisibility(visibilityDeckId, next);
      await onRefreshDecks();
      await refreshPublicDecks();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to update visibility");
    } finally {
      setVisibilityBusy(false);
    }
  }, [currentVisibility, onRefreshDecks, refreshPublicDecks, setError, visibilityDeckId]);

  const onForkDeck = useCallback(
    async (deckId: string) => {
      setError(null);
      setForkBusyId(deckId);
      try {
        const result = await forkDeck(deckId);
        await onRefreshDecks();
        setSelectedDeckId(result.deck_id);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Fork failed");
      } finally {
        setForkBusyId("");
      }
    },
    [onRefreshDecks, setError, setSelectedDeckId],
  );

  const onCreateFolder = useCallback(async () => {
    const name = newFolderName.trim();
    if (!name) return;
    setError(null);
    setFolderBusy(true);
    try {
      await createFolder(name);
      setNewFolderName("");
      await onRefreshFolders();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to create folder");
    } finally {
      setFolderBusy(false);
    }
  }, [newFolderName, onRefreshFolders, setError]);

  const onRenameFolder = useCallback(async () => {
    const name = renameFolderValue.trim();
    if (!renameFolderId || !name) return;
    setError(null);
    setFolderBusy(true);
    try {
      await renameFolder(renameFolderId, name);
      setRenameFolderId("");
      setRenameFolderValue("");
      await onRefreshFolders();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to rename folder");
    } finally {
      setFolderBusy(false);
    }
  }, [onRefreshFolders, renameFolderId, renameFolderValue, setError]);

  const onDeleteFolder = useCallback(
    async (folderId: string) => {
      setError(null);
      setFolderBusy(true);
      try {
        await deleteFolder(folderId);
        await onRefreshFolders();
        await onRefreshDecks();
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Failed to delete folder");
      } finally {
        setFolderBusy(false);
      }
    },
    [onRefreshDecks, onRefreshFolders, setError],
  );

  const onAssignDeckFolder = useCallback(async () => {
    if (!assignDeckId) return;
    setError(null);
    setFolderBusy(true);
    try {
      await patchDeckFolder(assignDeckId, assignFolderId || null);
      await onRefreshDecks();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to assign folder");
    } finally {
      setFolderBusy(false);
    }
  }, [assignDeckId, assignFolderId, onRefreshDecks, setError]);

  const ownedPublicIds = new Set(ownedDecks.filter((d) => d.visibility === "public").map((d) => d.id));

  return (
    <section className="panel">
      <div className="panelHeader">
        <div>
          <div className="panelTitle">Decks</div>
          <div className="panelSubtitle">
            Import grammar, vocabulary, and kanji from CSV, or export a deck in the same header-based format
            for editing and re-import. Decks you import are private to your account. Publish a deck to the
            public library so others can copy it into theirs.
          </div>
        </div>
      </div>

      <div className="panelSubcard importSection">
        <div className="panelSubTitle" style={{ marginTop: 0 }}>
          Import from CSV
        </div>

        <div className="row">
          <label className="label">
            Level
            <select className="input" value={level} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setLevel(e.target.value)}>
              {["N5", "N4", "N3", "N2", "N1", "custom"].map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </label>
          {level === "custom" ? (
            <label className="label">
              Deck name (optional)
              <input
                className="input"
                type="text"
                value={deckName}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDeckName(e.target.value)}
                placeholder="e.g. My vocab deck"
                disabled={busy}
                aria-label="Deck name (optional)"
              />
            </label>
          ) : null}
          <span className="muted">{busy ? "Working…" : ""}</span>
        </div>

        <div className="importTabs" role="tablist" aria-label="Import source type">
          <button
            type="button"
            role="tab"
            id="import-tab-grammar"
            aria-selected={activeImportSource === "grammar"}
            aria-controls="import-panel-grammar"
            onClick={() => setActiveImportSource("grammar")}
            disabled={busy}
          >
            Grammar
          </button>
          <button
            type="button"
            role="tab"
            id="import-tab-vocabulary"
            aria-selected={activeImportSource === "vocabulary"}
            aria-controls="import-panel-vocabulary"
            onClick={() => setActiveImportSource("vocabulary")}
            disabled={busy}
          >
            Vocabulary
          </button>
          <button
            type="button"
            role="tab"
            id="import-tab-kanji"
            aria-selected={activeImportSource === "kanji"}
            aria-controls="import-panel-kanji"
            onClick={() => setActiveImportSource("kanji")}
            disabled={busy}
          >
            Kanji
          </button>
        </div>

        {activeImportSource === "grammar" ? (
          <div id="import-panel-grammar" role="tabpanel" aria-labelledby="import-tab-grammar" className="panelSubcard importStackItem">
            <div className="panelSubTitle">Grammar</div>
            <p className="muted" style={{ margin: "0.25rem 0 0.5rem", fontSize: "0.85rem" }}>
              CSV header:{" "}
              <code>japanese_expression, english_meaning, grammar_structure, labels, notes, example_1, example_2, …</code>
            </p>
            <form onSubmit={onImportGrammar} className="importRow">
              <input className="input" type="file" name="grammarFile" accept=".csv,text/csv" disabled={busy} aria-label="Choose grammar CSV" />
              <button className="button buttonPrimary" type="submit" disabled={busy}>Import</button>
            </form>
          </div>
        ) : null}

        {activeImportSource === "vocabulary" ? (
          <div id="import-panel-vocabulary" role="tabpanel" aria-labelledby="import-tab-vocabulary" className="panelSubcard importStackItem">
            <div className="panelSubTitle">Vocabulary</div>
            <p className="muted" style={{ margin: "0.25rem 0 0.5rem", fontSize: "0.85rem" }}>
              CSV header:{" "}
              <code>rank, word, reading_kana, reading_romaji, part_of_speech, labels, notes, meaning, example_1, example_2, …</code>
            </p>
            <form onSubmit={onImportGenericVocab} className="importRow">
              <input className="input" type="file" name="vocabFile" accept=".csv,text/csv" disabled={busy} aria-label="Choose vocabulary CSV" />
              <button className="button buttonPrimary" type="submit" disabled={busy}>Import</button>
            </form>
          </div>
        ) : null}

        {activeImportSource === "kanji" ? (
          <div id="import-panel-kanji" role="tabpanel" aria-labelledby="import-tab-kanji" className="panelSubcard importStackItem">
            <div className="panelSubTitle">Kanji</div>
            <p className="muted" style={{ margin: "0.25rem 0 0.5rem", fontSize: "0.85rem" }}>
              CSV header:{" "}
              <code>rank, kanji, onyomi, kunyomi, meaning, labels, notes, example_1, example_2, …</code>
            </p>
            <form onSubmit={onImportKanji} className="importRow">
              <input className="input" type="file" name="kanjiFile" accept=".csv,text/csv" disabled={busy} aria-label="Choose kanji CSV" />
              <button className="button buttonPrimary" type="submit" disabled={busy}>Import</button>
            </form>
          </div>
        ) : null}
      </div>

      <div className="panelSubcard" style={{ marginTop: "1rem" }} aria-labelledby="folders-heading">
        <div className="panelSubTitle" id="folders-heading">
          Folders
        </div>
        <p className="muted" style={{ marginBottom: "0.75rem", fontSize: "0.9rem" }}>
          Group decks into folders (for example N3 vs N2). Deleting a folder moves its decks back to
          Uncategorized.
        </p>
        <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap", gap: "0.75rem", marginBottom: "0.75rem" }}>
          <label className="label" style={{ flex: "1 1 12rem", minWidth: 0 }}>
            New folder
            <input
              className="input"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              disabled={busy || folderBusy}
              placeholder="e.g. JLPT N3"
              aria-label="New folder name"
              maxLength={80}
            />
          </label>
          <button
            type="button"
            className="button buttonSecondary"
            onClick={() => void onCreateFolder()}
            disabled={!newFolderName.trim() || busy || folderBusy}
          >
            {folderBusy ? "Saving…" : "Create folder"}
          </button>
        </div>

        {folderList.length === 0 && (decks ?? []).length === 0 ? (
          <p className="muted">No folders yet. Create one, then assign decks below.</p>
        ) : (
          <ul className="folderTree" style={{ listStyle: "none", padding: 0, margin: "0 0 1rem" }}>
            {folderList.map((f) => {
              const members = decksInFolder(f.id);
              const isRenaming = renameFolderId === f.id;
              return (
                <li
                  key={f.id}
                  style={{
                    padding: "0.5rem 0",
                    borderBottom: "1px solid var(--border, #ddd)",
                  }}
                >
                  <div className="row" style={{ alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                    {isRenaming ? (
                      <>
                        <input
                          className="input"
                          value={renameFolderValue}
                          onChange={(e) => setRenameFolderValue(e.target.value)}
                          disabled={busy || folderBusy}
                          aria-label={`Rename folder ${f.name}`}
                          style={{ flex: "1 1 10rem", minWidth: 0 }}
                          maxLength={80}
                        />
                        <button
                          type="button"
                          className="button buttonSecondary"
                          onClick={() => void onRenameFolder()}
                          disabled={!renameFolderValue.trim() || busy || folderBusy}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          className="button buttonSecondary"
                          onClick={() => {
                            setRenameFolderId("");
                            setRenameFolderValue("");
                          }}
                          disabled={busy || folderBusy}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <strong style={{ flex: "1 1 8rem" }}>{f.name}</strong>
                        <span className="muted" style={{ fontSize: "0.85rem" }}>
                          {members.length} deck{members.length === 1 ? "" : "s"}
                        </span>
                        <button
                          type="button"
                          className="button buttonSecondary"
                          onClick={() => {
                            setRenameFolderId(f.id);
                            setRenameFolderValue(f.name);
                          }}
                          disabled={busy || folderBusy}
                          aria-label={`Rename folder ${f.name}`}
                        >
                          Rename
                        </button>
                        <button
                          type="button"
                          className="button buttonSecondary"
                          onClick={() => void onDeleteFolder(f.id)}
                          disabled={busy || folderBusy}
                          aria-label={`Delete folder ${f.name}`}
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                  {members.length > 0 ? (
                    <ul style={{ listStyle: "none", padding: "0.35rem 0 0 1rem", margin: 0 }}>
                      {members.map((d) => (
                        <li key={d.id} className="muted" style={{ fontSize: "0.9rem" }}>
                          {d.name}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
            <li style={{ padding: "0.5rem 0" }}>
              <div className="row" style={{ alignItems: "center", gap: "0.5rem" }}>
                <strong style={{ flex: "1 1 8rem" }}>Uncategorized</strong>
                <span className="muted" style={{ fontSize: "0.85rem" }}>
                  {decksInFolder(null).length} deck{decksInFolder(null).length === 1 ? "" : "s"}
                </span>
              </div>
              {decksInFolder(null).length > 0 ? (
                <ul style={{ listStyle: "none", padding: "0.35rem 0 0 1rem", margin: 0 }}>
                  {decksInFolder(null).map((d) => (
                    <li key={d.id} className="muted" style={{ fontSize: "0.9rem" }}>
                      {d.name}
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          </ul>
        )}

        <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap", gap: "0.75rem" }}>
          <label className="label" style={{ flex: "1 1 10rem", minWidth: 0 }}>
            Deck
            <select
              className="input"
              value={assignDeckId}
              onChange={(e) => {
                const id = e.target.value;
                setAssignDeckId(id);
                const deck = (decks ?? []).find((d) => d.id === id);
                setAssignFolderId(deck?.folder_id ?? "");
              }}
              disabled={busy || folderBusy}
              aria-label="Deck to assign to folder"
            >
              <option value="">— Select deck —</option>
              {(decks ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({folderNameById(d.folder_id)})
                </option>
              ))}
            </select>
          </label>
          <label className="label" style={{ flex: "1 1 10rem", minWidth: 0 }}>
            Folder
            <select
              className="input"
              value={assignFolderId}
              onChange={(e) => setAssignFolderId(e.target.value)}
              disabled={!assignDeckId || busy || folderBusy}
              aria-label="Folder for selected deck"
            >
              <option value="">Uncategorized</option>
              {folderList.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button buttonSecondary"
            onClick={() => void onAssignDeckFolder()}
            disabled={!assignDeckId || busy || folderBusy}
            aria-label="Assign deck to folder"
          >
            Assign
          </button>
        </div>
      </div>

      <div className="panelSubcard" style={{ marginTop: "1rem" }} aria-labelledby="public-library-heading">
        <div className="panelSubTitle" id="public-library-heading">
          Public library
        </div>
        <p className="muted" style={{ marginBottom: "0.75rem", fontSize: "0.9rem" }}>
          Browse decks shared by other users on this instance. Copy adds an independent private deck to your
          library (study progress is not shared).
        </p>
        {publicBusy && publicDecks == null ? (
          <p className="muted">Loading…</p>
        ) : (publicDecks ?? []).length === 0 ? (
          <p className="muted">No public decks yet. Publish one of yours below.</p>
        ) : (
          <ul className="publicDeckList" style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {(publicDecks ?? []).map((d) => {
              const isMine = ownedPublicIds.has(d.id);
              return (
                <li
                  key={d.id}
                  className="row"
                  style={{
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.75rem",
                    flexWrap: "wrap",
                    padding: "0.5rem 0",
                    borderBottom: "1px solid var(--border, #ddd)",
                  }}
                >
                  <div style={{ minWidth: 0, flex: "1 1 12rem" }}>
                    <div style={{ fontWeight: 600 }}>{d.name}</div>
                    <div className="muted" style={{ fontSize: "0.85rem" }}>
                      {typeof d.card_count === "number" ? `${d.card_count} cards` : "—"}
                      {d.slug ? ` · ${d.slug}` : ""}
                      {isMine ? " · yours" : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="button buttonSecondary"
                    disabled={busy || !!forkBusyId || isMine}
                    onClick={() => void onForkDeck(d.id)}
                    aria-label={isMine ? `${d.name} is already yours` : `Copy ${d.name} to my library`}
                  >
                    {forkBusyId === d.id ? "Copying…" : isMine ? "Yours" : "Copy to my library"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="row" style={{ marginTop: "0.75rem" }}>
          <button
            type="button"
            className="button buttonSecondary"
            onClick={() => void refreshPublicDecks()}
            disabled={publicBusy || busy}
          >
            {publicBusy ? "Refreshing…" : "Refresh library"}
          </button>
        </div>
      </div>

      <div className="panelSubcard" style={{ marginTop: "1rem" }}>
        <div className="panelSubTitle">Publish / unpublish</div>
        <p className="muted" style={{ marginBottom: "0.75rem", fontSize: "0.9rem" }}>
          Make one of your decks public so others can copy it, or switch it back to private.
        </p>
        <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap", gap: "0.75rem" }}>
          <label className="label" style={{ flex: "1 1 12rem", minWidth: 0 }}>
            Your deck
            <select
              className="input"
              value={visibilityDeckId}
              onChange={(e) => setVisibilityDeckId(e.target.value)}
              disabled={busy || visibilityBusy}
              aria-label="Deck to publish or unpublish"
            >
              <option value="">— Select deck —</option>
              {ownedDecks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                  {d.visibility === "public" ? " (public)" : ""}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button buttonSecondary"
            onClick={() => void onToggleVisibility()}
            disabled={!visibilityDeckId || busy || visibilityBusy}
            aria-label={
              currentVisibility === "public" ? "Make selected deck private" : "Make selected deck public"
            }
          >
            {visibilityBusy
              ? "Updating…"
              : currentVisibility === "public"
                ? "Make private"
                : "Make public"}
          </button>
        </div>
      </div>

      <div className="panelSubcard exportSection importExportSection" style={{ marginTop: "1rem" }}>
        <div className="panelSubTitle" id="export-heading">
          Export to CSV
        </div>
        <p className="muted" style={{ marginBottom: "0.75rem", fontSize: "0.9rem" }}>
          Download uses the same CSV columns as import.
        </p>
        <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap", gap: "0.75rem" }}>
          <label className="label" style={{ flex: "1 1 12rem", minWidth: 0 }}>
            Deck to export
            <select
              className="input"
              value={exportDeckId}
              onChange={(e) => setExportDeckId(e.target.value)}
              disabled={busy || exportBusy}
            >
              <option value="">— Select deck —</option>
              {(decks ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button buttonSecondary"
            onClick={() => void onExportCsv()}
            disabled={!exportDeckId || busy || exportBusy}
            aria-label="Export selected deck as CSV"
          >
            {exportBusy ? "Exporting…" : "Export"}
          </button>
        </div>
      </div>

      <div className="panelSubcard syncSection" style={{ marginTop: "1rem" }}>
        <div className="panelSubTitle">Delete deck</div>
        <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap", gap: "0.75rem" }}>
          <label className="label" style={{ flex: "1 1 12rem", minWidth: 0 }}>
            Deck to delete
            <select
              className="input"
              value={deleteDeckId}
              onChange={(e) => setDeleteDeckId(e.target.value)}
              disabled={busy || deleteBusy}
              aria-label="Deck to delete"
            >
              <option value="">— Select deck —</option>
              {(decks ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button buttonSecondary"
            onClick={() => void onDeleteDeck()}
            disabled={!deleteDeckId || busy || deleteBusy}
            aria-label="Delete selected deck"
          >
            {deleteBusy ? "Deleting…" : "Delete"}
          </button>
        </div>
      </div>

      <div className="panelSubcard syncSection" style={{ marginTop: "1rem" }}>
        <div className="panelSubTitle">Reimport / Sync</div>
        <p className="muted" style={{ marginBottom: "0.75rem", fontSize: "0.9rem" }}>
          Upload the same CSV format to an existing deck. Existing notes can be skipped, merged by examples, or fully replaced from CSV fields.
        </p>
        <form onSubmit={onSyncImport}>
          <label className="row" style={{ alignItems: "center", gap: 8, marginBottom: 6 }}>
            <span className="muted" style={{ minWidth: 80 }}>Deck:</span>
            <select
              className="input"
              value={syncDeckId}
              onChange={(e) => {
                const id = e.target.value;
                setSyncDeckId(id);
                const deck = (decks ?? []).find((d) => d.id === id);
                if (deck) {
                  const levelFromDeck = deckLevel(deck);
                  if (levelFromDeck) setSyncLevel(levelFromDeck);
                  const typeFromDeck = deckSourceType(deck);
                  setSyncSourceType(typeFromDeck);
                  setSyncFormat("default");
                }
              }}
              disabled={busy}
              style={{ flex: 1, minWidth: 0 }}
            >
              <option value="">— Select deck —</option>
              {(decks ?? []).map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </label>
          <label className="row" style={{ alignItems: "center", gap: 8, marginBottom: 6 }}>
            <span className="muted" style={{ minWidth: 80 }}>Level:</span>
            <select className="input" value={syncLevel} onChange={(e) => setSyncLevel(e.target.value)} disabled={busy || !!syncDeckId} style={{ width: 80 }}>
              {["N5", "N4", "N3", "N2", "N1", "custom"].map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </label>
          <label className="row" style={{ alignItems: "center", gap: 8, marginBottom: 6 }}>
            <span className="muted" style={{ minWidth: 80 }}>Format:</span>
            <select className="input" value={syncFormat} onChange={(e) => setSyncFormat(e.target.value)} disabled={busy || !!syncDeckId} style={{ minWidth: 220 }}>
              {syncSourceType === "grammar" && (
                <option value="default">Grammar (header-based CSV)</option>
              )}
              {syncSourceType === "kanji" && (
                <option value="default">Kanji (header-based CSV)</option>
              )}
              {syncSourceType === "vocabulary" && (
                <option value="default">Vocabulary (header-based CSV)</option>
              )}
            </select>
          </label>
          <label className="row" style={{ alignItems: "center", gap: 8, marginBottom: 6 }}>
            <span className="muted" style={{ minWidth: 80 }}>Existing:</span>
            <select className="input" value={syncMergeExisting} onChange={(e) => setSyncMergeExisting(e.target.value as SyncMergeExisting)} disabled={busy} style={{ minWidth: 180 }}>
              <option value="skip">Skip (only add new)</option>
              <option value="merge_examples">Merge examples into existing</option>
              <option value="replace_existing">Replace existing from CSV (fields)</option>
            </select>
          </label>
          <div className="row" style={{ marginTop: 8 }}>
            <input className="input" type="file" name="syncFile" accept=".csv,text/csv" disabled={busy} />
            <button className="button buttonPrimary" type="submit" disabled={busy}>Sync</button>
          </div>
        </form>
      </div>

      {syncResult ? (
        <div className="statGrid" aria-label="Last sync result" style={{ marginTop: "1rem" }}>
          <div className="stat"><div className="statLabel">Deck</div><div className="statValue">{syncResult.deck_name}</div></div>
          <div className="stat"><div className="statLabel">New notes</div><div className="statValue">{syncResult.created_notes}</div></div>
          <div className="stat"><div className="statLabel">Updated</div><div className="statValue">{syncResult.updated_notes}</div></div>
          <div className="stat"><div className="statLabel">Skipped (existing)</div><div className="statValue">{syncResult.skipped ?? 0}</div></div>
          <div className="stat"><div className="statLabel">Cards generated</div><div className="statValue">{syncResult.created_cards}</div></div>
        </div>
      ) : null}

      {importResult ? (
        <div className="statGrid" aria-label="Last import result">
          <div className="stat"><div className="statLabel">Deck</div><div className="statValue">{importResult.deck_name}</div></div>
          <div className="stat"><div className="statLabel">Notes created</div><div className="statValue">{importResult.created_notes}</div></div>
          <div className="stat"><div className="statLabel">Notes updated</div><div className="statValue">{importResult.updated_notes}</div></div>
          <div className="stat"><div className="statLabel">Cards generated</div><div className="statValue">{importResult.created_cards}</div></div>
        </div>
      ) : null}
    </section>
  );
}

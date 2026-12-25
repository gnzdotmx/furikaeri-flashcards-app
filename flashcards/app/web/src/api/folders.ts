import { apiFetchInit } from "./core";
import type { Deck } from "./decks";

export type Folder = {
  id: string;
  name: string;
  owner_user_id: string;
  created_at?: string;
  updated_at?: string;
};

export async function fetchFolders(): Promise<Folder[]> {
  const res = await fetch("/api/folders", apiFetchInit());
  if (!res.ok) throw new Error(`folders failed: ${res.status}`);
  const body = (await res.json()) as { folders: Folder[] };
  return body.folders;
}

export async function createFolder(name: string): Promise<Folder> {
  const res = await fetch(
    "/api/folders",
    apiFetchInit({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    }),
  );
  const body = await res.json();
  if (!res.ok) throw new Error((body as { detail?: string })?.detail ?? `create folder failed: ${res.status}`);
  return body as Folder;
}

export async function renameFolder(folderId: string, name: string): Promise<Folder> {
  const res = await fetch(
    `/api/folders/${encodeURIComponent(folderId)}`,
    apiFetchInit({
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    }),
  );
  const body = await res.json();
  if (!res.ok) throw new Error((body as { detail?: string })?.detail ?? `rename folder failed: ${res.status}`);
  return body as Folder;
}

export async function deleteFolder(folderId: string): Promise<{ folder_id: string; deleted: boolean }> {
  const res = await fetch(
    `/api/folders/${encodeURIComponent(folderId)}`,
    apiFetchInit({ method: "DELETE" }),
  );
  const body = await res.json();
  if (!res.ok) throw new Error((body as { detail?: string })?.detail ?? `delete folder failed: ${res.status}`);
  return body as { folder_id: string; deleted: boolean };
}

export async function patchDeckFolder(deckId: string, folderId: string | null): Promise<Deck> {
  const res = await fetch(
    `/api/decks/${encodeURIComponent(deckId)}`,
    apiFetchInit({
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folder_id: folderId ?? "" }),
    }),
  );
  const body = await res.json();
  if (!res.ok) throw new Error((body as { detail?: string })?.detail ?? `patch deck folder failed: ${res.status}`);
  return body as Deck;
}

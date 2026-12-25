import { apiFetchInit } from "./core";

export type CardStarResponse = {
  card_id: string;
  starred: boolean;
};

export async function fetchCardStar(cardId: string): Promise<CardStarResponse> {
  const res = await fetch(`/api/cards/${encodeURIComponent(cardId)}/star`, apiFetchInit());
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { detail?: string })?.detail ?? `fetch star failed: ${res.status}`);
  return data as CardStarResponse;
}

export async function starCard(cardId: string): Promise<CardStarResponse> {
  const res = await fetch(
    `/api/cards/${encodeURIComponent(cardId)}/star`,
    apiFetchInit({ method: "POST" }),
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { detail?: string })?.detail ?? `star card failed: ${res.status}`);
  return data as CardStarResponse;
}

export async function unstarCard(cardId: string): Promise<CardStarResponse> {
  const res = await fetch(
    `/api/cards/${encodeURIComponent(cardId)}/star`,
    apiFetchInit({ method: "DELETE" }),
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { detail?: string })?.detail ?? `unstar card failed: ${res.status}`);
  return data as CardStarResponse;
}

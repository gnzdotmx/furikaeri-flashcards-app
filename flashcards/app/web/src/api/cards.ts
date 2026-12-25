import { apiFetchInit } from "./core";

export type CardPatchResponse = {
  id: string;
  note_id: string;
  deck_id: string;
  card_type: string;
  front_template?: string | null;
  back_template?: string | null;
  tags_json?: string | null;
  created_at: string;
};

export type CardPatchBody = {
  front?: Record<string, unknown>;
  back?: Record<string, unknown>;
};

export async function patchCard(cardId: string, body: CardPatchBody): Promise<CardPatchResponse> {
  const res = await fetch(
    `/api/cards/${encodeURIComponent(cardId)}`,
    apiFetchInit({
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = (data as { detail?: unknown })?.detail;
    let message = `update card failed: ${res.status}`;
    if (typeof detail === "string") message = detail;
    else if (Array.isArray(detail)) message = "Invalid card data";
    throw new Error(message);
  }
  return data as CardPatchResponse;
}

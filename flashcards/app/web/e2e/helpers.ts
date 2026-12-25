import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const VOCAB_CSV = path.join(__dirname, "fixtures", "vocab-sample.csv");

export function uniqueUser() {
  const stamp = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  return {
    username: `e2e_${stamp}`,
    email: `e2e_${stamp}@example.com`,
    password: "e2e-pass-12345",
    deckName: `E2E Deck ${stamp}`,
  };
}

/** Register a throwaway user and import the vocab CSV fixture. */
export async function registerAndImportDeck(page: Page) {
  const user = uniqueUser();

  await page.goto("/");
  await page.getByRole("button", { name: "Register", pressed: false }).click();
  await page.getByLabel("Username").fill(user.username);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByLabel("Confirm password").fill(user.password);
  await page.locator("form").getByRole("button", { name: "Register" }).click();

  await expect(page.getByRole("navigation", { name: "Primary navigation" })).toBeVisible();

  const nav = page.getByRole("navigation", { name: "Primary navigation" });
  await nav.getByRole("link", { name: "Decks" }).click();
  await expect(page.getByText("Import from CSV")).toBeVisible();

  const importSection = page.locator(".importSection");
  await importSection.getByLabel("Level").selectOption("custom");
  await importSection.getByLabel("Deck name (optional)").fill(user.deckName);
  await page.getByRole("tab", { name: "Vocabulary" }).click();
  await page.getByLabel("Choose vocabulary CSV").setInputFiles(VOCAB_CSV);
  await page.locator("#import-panel-vocabulary").getByRole("button", { name: "Import" }).click();

  const importResult = page.getByLabel("Last import result");
  await expect(importResult).toBeVisible();
  await expect(importResult.getByText(user.deckName)).toBeVisible();
  await expect(importResult.getByText("Cards generated")).toBeVisible();

  return { user, nav };
}

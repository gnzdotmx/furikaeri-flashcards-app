import { expect, test } from "@playwright/test";
import { registerAndImportDeck } from "./helpers";

test.describe("critical path", () => {
  test("register → import CSV → start review → reveal and rate", async ({ page }) => {
    const { user, nav } = await registerAndImportDeck(page);

    await nav.getByRole("link", { name: "Study" }).click();
    await expect(page.getByRole("combobox", { name: /deck/i })).toContainText(user.deckName);
    await page.getByRole("radio", { name: "Review" }).check();
    await page.getByRole("button", { name: /^Start$/ }).click();

    const card = page.getByRole("region", { name: "Current card" });
    await expect(card).toBeVisible();

    const reveal = page.getByRole("button", { name: "Reveal or hide answer" });
    await expect(reveal).toHaveText(/Reveal answer/);
    await reveal.click();
    await expect(reveal).toHaveText(/Hide answer/);
    await expect(card.getByText("important")).toBeVisible();

    await page.getByRole("button", { name: "Rate Good (3)" }).click();
    await expect(page.getByRole("status").filter({ hasText: /Saved/ })).toBeVisible();
  });
});

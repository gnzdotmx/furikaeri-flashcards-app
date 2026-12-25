import { expect, test } from "@playwright/test";
import { registerAndImportDeck } from "./helpers";

test.describe("mobile study smoke", () => {
  test("picker + match + review reveal/rate + card edit", async ({ page }) => {
    const { user, nav } = await registerAndImportDeck(page);

    await nav.getByRole("link", { name: "Study" }).click();
    await expect(page.getByRole("combobox", { name: /deck/i })).toContainText(user.deckName);

    const picker = page.locator(".studyModePicker");
    await expect(picker).toBeVisible();
    await expect(page.getByRole("radio", { name: "Review" })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Match" })).toBeVisible();

    // Mode picker must not force horizontal page overflow on a phone width.
    const overflowX = await page.evaluate(() => {
      const el = document.documentElement;
      return el.scrollWidth - el.clientWidth;
    });
    expect(overflowX).toBeLessThanOrEqual(1);

    // Match board smoke (client mode — has an explicit End control).
    await page.getByRole("radio", { name: "Match" }).check();
    await page.getByRole("button", { name: /^Start match$/ }).click();
    await expect(page.getByRole("region", { name: /match game/i })).toBeVisible();
    await expect(page.locator(".matchTile").first()).toBeVisible();
    await page.getByRole("button", { name: /^End match$/ }).click();
    await expect(page.getByRole("radio", { name: "Review" })).toBeVisible();

    // Review: Options chrome, no "(Space)" labels, edit sheet, rate.
    await page.getByRole("radio", { name: "Review" }).check();
    await page.getByRole("button", { name: /^Start$/ }).click();

    const card = page.getByRole("region", { name: "Current card" });
    await expect(card).toBeVisible();
    await expect(page.getByText("Options", { exact: true })).toBeVisible();

    const reveal = page.getByRole("button", { name: "Reveal or hide answer" });
    await expect(reveal).toHaveText(/^Reveal answer$/);
    await reveal.click();
    await expect(reveal).toHaveText(/^Hide answer$/);

    await page.getByRole("button", { name: "Edit card" }).click();
    const dialog = page.getByRole("dialog", { name: /edit card/i });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: /^Save$/ })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /^Cancel$/ })).toBeVisible();
    await dialog.getByRole("button", { name: /^Cancel$/ }).click();
    await expect(dialog).toBeHidden();

    await page.getByRole("button", { name: "Rate Good (3)" }).click();
    await expect(page.getByRole("status").filter({ hasText: /Saved/ })).toBeVisible();
  });
});

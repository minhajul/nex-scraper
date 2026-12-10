import { expect, type Page } from "@playwright/test";

const password = "correct-horse-battery";

/**
 * A throwaway account's email; `make e2e` removes accounts like this one after the run.
 * The random part keeps it unique when specs start in the same millisecond.
 */
export const throwawayEmail = () => `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;

/** Signs up a new throwaway account and waits for its dashboard. Returns the account's email. */
export async function signUp(page: Page) {
  const email = throwawayEmail();
  await page.goto("/register");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return email;
}

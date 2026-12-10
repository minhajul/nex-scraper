import { expect, type Page } from "@playwright/test";

const password = "correct-horse-battery";

/** The random part keeps it unique when specs start in the same millisecond; `make e2e` deletes these accounts. */
export const throwawayEmail = () => `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;

export async function signUp(page: Page) {
  const email = throwawayEmail();
  await page.goto("/register");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return email;
}

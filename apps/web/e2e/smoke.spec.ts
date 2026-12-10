import { expect, test } from "@playwright/test";
import { signUp } from "./account";

const exampleText = "This domain is for use in documentation examples";

test("sign up, scrape a page, find it, delete it and sign out", async ({ page }) => {
  await signUp(page);

  // Signed in, the landing page leads back to the workspace and the sign-in page skips ahead.
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Dashboard", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeHidden();
  await page.goto("/login");
  await expect(page).toHaveURL(/\/dashboard$/);

  // Submitting opens the scrape's page, which polls until the job completes and then shows its Markdown.
  await page.getByPlaceholder("https://example.com/docs").fill("https://example.com/");
  await page.getByRole("button", { name: "Scrape page" }).click();
  await expect(page).toHaveURL(/\/scrapes\/[0-9a-f-]{36}$/);
  const scrapeUrl = page.url();
  await expect(page.getByText(exampleText)).toBeVisible({ timeout: 60_000 });
  // The Markdown is rendered by default; Raw shows the plain text.
  await page.getByRole("button", { name: "Raw" }).click();
  await expect(page.locator("pre").getByText(exampleText)).toBeVisible();
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.locator("pre")).toHaveCount(0);

  // It is listed in the history and among the dashboard's recent scrapes.
  await page.goto("/scrapes");
  await expect(page.getByRole("link", { name: /Example Domain/ })).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByRole("link", { name: /Example Domain/ })).toBeVisible();

  // The Ask page opens on chat or on keyword search, depending on whether Claude is set up.
  await page.goto("/ask");
  await expect(
    page.getByRole("heading", { name: /Ask anything about your scrapes|Search your scraped pages/ }),
  ).toBeVisible();

  // Deleting asks for confirmation, then returns to an empty history.
  await page.goto(scrapeUrl);
  await page.getByRole("button", { name: "Delete" }).click();
  const confirm = page.getByRole("dialog", { name: /^Delete “/ });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/\/scrapes$/);
  await expect(page.getByText("Your collection starts here")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  // A page opened while signed out comes back after signing in.
  await page.goto("/scrapes?q=x");
  await expect(page).toHaveURL(/\/login\?next=%2Fscrapes%3Fq%3Dx$/);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
});

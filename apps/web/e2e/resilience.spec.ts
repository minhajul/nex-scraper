import { expect, test } from "@playwright/test";

// A throwaway account; `make e2e` removes accounts like this one after the run.
// Unique per test file: specs load in the same millisecond.
const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
const password = "correct-horse-battery";

test("the dashboard shows a failed list as an error, then recovers on its own", async ({ page }) => {
  // Listing scrapes fails like a gateway with the API down, until the error has been seen.
  let failing = true;
  await page.route("**/api/scrape?*", (route) =>
    failing
      ? route.fulfill({ status: 502, contentType: "text/html", body: "<html><body>Bad Gateway</body></html>" })
      : route.continue(),
  );

  await page.goto("/register");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  // An outage is not an empty account, and it stays out of the URL form.
  await expect(page.getByText("We couldn’t load your scrapes")).toBeVisible();
  await expect(page.getByText("The API is unavailable. Please try again shortly.")).toBeVisible();
  await expect(page.getByText("Your collection starts here")).toBeHidden();
  // Inside the page itself; Next's route announcer is a separate alert outside <main>.
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(1);

  // Polling keeps retrying, so the list comes back without a reload. A new account has no scrapes yet.
  failing = false;
  await expect(page.getByText("Your collection starts here")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("We couldn’t load your scrapes")).toBeHidden();
});

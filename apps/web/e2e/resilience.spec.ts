import { expect, test } from "@playwright/test";
import { signUp } from "./account";

test("the dashboard shows a failed list as an error, then recovers on its own", async ({ page }) => {
  // Listing scrapes fails like a gateway with the API down, until the error has been seen.
  let failing = true;
  await page.route("**/api/scrape?*", (route) =>
    failing
      ? route.fulfill({ status: 502, contentType: "text/html", body: "<html><body>Bad Gateway</body></html>" })
      : route.continue(),
  );

  await signUp(page);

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

import { expect, test } from "@playwright/test";

test("landing page demo, audit sample and billing options", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Product", exact: true }).click();
  await page.getByRole("link", { name: "Product demo", exact: true }).click();
  await expect(page).toHaveURL(/#showcase$/);
  const demo = page.locator("#showcase");
  await demo.getByText("Pages indexed", { exact: true }).click();
  await expect(demo.getByText("480 / 500")).toBeVisible();
  await demo.getByText("Missing page title").click();
  await expect(demo.getByText(/Add a descriptive title/)).toBeVisible();
  await demo.getByRole("button", { name: "AI Visibility" }).click();
  await demo.getByRole("button", { name: "Perplexity" }).click();
  await expect(demo.getByText(/Cites two competitors/)).toBeVisible();
  await demo.getByRole("button", { name: "Fix Engine" }).click();
  for (const name of [
    "Generate a title",
    "Approve sample fix",
    "Verify change",
  ])
    await demo.getByRole("button", { name }).click();
  await expect(demo.getByText(/second crawl found/)).toBeVisible();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    demo.getByText(/Download sample audit/).click(),
  ]);
  expect(file.suggestedFilename()).toBe("sample-audit.csv");
  const pricing = page.locator("#pricing");
  await expect(pricing.getByText(/Save ₹7,200 per year/)).toBeVisible();
  await pricing.getByRole("button", { name: "USD" }).click();
  await expect(pricing.getByText(/Save \$96 per year/)).toBeVisible();
  await pricing.getByRole("button", { name: "Monthly" }).click();
  await expect(pricing.getByText("$39", { exact: true })).toBeVisible();
  await pricing.getByText("Compare all plan features").click();
  await expect(pricing.getByText("Email support")).toBeVisible();
  await expect(
    pricing.getByRole("link", { name: "Start with Growth" }),
  ).toHaveAttribute("href", "/login?mode=signup&plan=growth");
});

test("mobile navigation, theme, FAQ and internal destinations", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.getByLabel("Open menu").click();
  await page
    .locator("header")
    .getByRole("link", { name: "How it works" })
    .click();
  await expect(page).toHaveURL(/#how-it-works$/);
  await page.getByLabel("Switch to light mode").click();
  await expect(page.getByLabel("Switch to dark mode")).toBeVisible();
  expect(
    await page
      .locator('a[href*="#"]')
      .evaluateAll((links) =>
        links
          .map((link) => (link as HTMLAnchorElement).hash.slice(1))
          .filter((id) => id && !document.getElementById(id)),
      ),
  ).toEqual([]);
  await page
    .getByRole("button", { name: "What does the free audit include?" })
    .click();
  await expect(
    page.getByText(/A free account and a headless crawl/),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth <= window.innerWidth),
  ).toBeTruthy();
});

for (const signedIn of [true, false])
  test(`audit form validates and routes a signed-${signedIn ? "in" : "out"} visitor`, async ({
    page,
  }) => {
    if (signedIn)
      await page.addInitScript(() =>
        localStorage.setItem("growthx.token", "test-token"),
      );
    await page.route(/\/(login|analyze)\?url=/, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<main>Destination</main>",
      }),
    );
    await page.goto("/");
    await expect(
      page.locator("header").getByText(signedIn ? "Dashboard" : "Start free"),
    ).toBeVisible();
    const form = page.locator("main form").nth(signedIn ? 0 : 1);
    await form.getByRole("textbox").fill("invalid domain");
    await form.getByRole("button").click();
    await expect(form.getByText(/Enter a valid/)).toBeVisible();
    await form.getByRole("textbox").fill("https://www.example.com/store");
    await form.getByRole("button").click();
    await expect(page).toHaveURL(
      signedIn
        ? /\/analyze\?url=example.com&autoCount=1$/
        : /\/login\?url=example.com$/,
    );
  });

for (const width of [390, 1280]) {
  test(`search preview switches titles without navigating at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 840 });
    await page.goto("/");
    const result = page.getByRole("region", { name: "Example search result" });
    const before = result.getByRole("button", { name: "Before" });
    const after = result.getByRole("button", { name: "After" });
    await before.click();
    await expect(before).toHaveAttribute("aria-pressed", "true");
    await expect(result.getByRole("heading")).toHaveText(
      "Collection 01 | Example Coffee",
    );
    await expect(result.getByText("Vague page title")).toBeVisible();
    await after.click();
    await expect(after).toHaveAttribute("aria-pressed", "true");
    await expect(result.getByRole("heading")).toHaveText(
      "Freshly Roasted Coffee Beans | Example Coffee",
    );
    await expect(result.getByText("Title matches the search")).toBeVisible();
    await expect(page).toHaveURL("/");
  });
}

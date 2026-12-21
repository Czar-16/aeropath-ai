import { expect, test } from "@playwright/test";

test("preview, navigation experiments and architecture work at 320 px", async ({ page }) => {
  const backgroundRequests: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path === "/studio" || path.startsWith("/api/")) backgroundRequests.push(path);
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await expect(page.getByText("3 validated routes", { exact: true })).toBeVisible();
  await page.getByLabel("Preview route").selectOption({ label: "Route 2" });
  await expect(page.getByLabel("Route length")).toContainText(/\d+\.\d+\s*m/);
  const preview = page.getByRole("region", { name: "Interactive route preview" });
  await preview.getByLabel("Preview scene").selectOption({ label: "Narrow Passage" });
  await expect(preview.getByText("1 validated route", { exact: true })).toBeVisible();
  await expect(preview.getByLabel("Minimum clearance")).toContainText("0.55 m");
  const scenario = page.getByRole("link", { name: "Open Impossible Crossing in Studio" });
  await scenario.hover();
  expect(backgroundRequests).toEqual([]);
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  expect(await width()).toBe(320);

  const nav = page.getByRole("navigation", { name: "Primary" });
  await nav.getByRole("link", { name: "How It Works" }).click();
  await expect(page.getByLabel("Search attempt")).toBeVisible();
  await expect(page.getByText(/expanded nodes\. The viewport plots/)).toBeVisible();
  await page.getByRole("button", { name: "Clearance", exact: true }).click();
  await expect(page.getByText(/to .* on segment \d/)).toBeVisible();
  await page.getByRole("button", { name: "Feasibility", exact: true }).click();
  await expect(page.getByText("Proven infeasible", { exact: true })).toBeVisible();
  await page.getByLabel("Feasibility example").selectOption("budget");
  await expect(page.getByText("Search budget exhausted", { exact: true })).toBeVisible();
  expect(await width()).toBe(320);

  await nav.getByRole("link", { name: "Architecture" }).click();
  await expect(page.getByRole("heading", { name: "Shared TypeScript Engine" })).toBeVisible();
  expect(await width()).toBe(320);
  await page.getByRole("link", { name: "Open Studio", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Navigation Studio" })).toBeVisible();
});

test("public pages link the Czar16 credit and X logo to the author's profile", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  for (const path of ["/", "/how-it-works", "/architecture"]) {
    await page.goto(path);
    const credit = page.getByRole("link", { name: "Built by Czar16 on X", exact: true });
    await expect(credit).toHaveAttribute("href", "https://x.com/itsCzar16");
    await expect(credit.locator("svg[aria-hidden='true']")).toBeVisible();
    const label = credit.locator("svg + span");
    await expect(label).toHaveText("Built by Czar16");
    await expect(label).toHaveCSS("text-decoration-line", "underline");
    await expect(label).toHaveCSS("text-decoration-color", "rgb(237, 187, 50)");
    await expect(label).toHaveCSS("text-decoration-thickness", "2px");
  }
});

test("social metadata points to generated 1200 × 630 PNGs", async ({ page, request }) => {
  await page.goto("/");
  for (const selector of ['meta[property="og:image"]', 'meta[name="twitter:image"]']) {
    const content = await page.locator(selector).getAttribute("content");
    expect(content).toBeTruthy();
    const response = await request.get(new URL(content!).pathname);
    expect(response.ok()).toBe(true);
    expect(response.headers()["content-type"]).toContain("image/png");
    const bytes = await response.body();
    expect(bytes.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
  }
});

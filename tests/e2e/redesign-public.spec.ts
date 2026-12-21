import { expect, test } from "@playwright/test";
import { WORKSPACE_KEY } from "../../src/studio/workspace";

test("compares both computed preferences with the rejected direct segment", async ({ page }) => {
  await page.goto("/#route-comparison");
  const comparison = page.getByRole("group", { name: "Route preference" });
  const shortest = comparison.getByRole("button", { name: /Shortest route/ });
  const clearance = comparison.getByRole("button", { name: /Greatest-clearance route/ });
  const direct = comparison.getByRole("button", { name: /Invalid direct route/ });
  await expect(shortest).toContainText("14.18 m long");
  await expect(shortest).toContainText("0.60 m clearance");
  await expect(clearance).toContainText("16.65 m long");
  await expect(clearance).toContainText("2.10 m clearance");
  await clearance.click();
  await expect(clearance).toHaveAttribute("aria-pressed", "true");
  await direct.click();
  await expect(direct).toHaveAttribute("aria-pressed", "true");
  await expect(direct).toContainText("0.00 m clearance");
  await expect(page.getByText(/The validator rejects it/)).toBeVisible();
});

test("scenario links keep saved work intact until the visitor keeps the demo", async ({ page }) => {
  await page.goto("/studio");
  const presets = page.getByLabel("Demonstration scene");
  await expect(page.getByText("Three routes validated", { exact: true })).toBeVisible();
  await presets.selectOption("open-space");
  const scenes = page.locator("summary").filter({ hasText: "Scenes" });
  await scenes.click();
  await page.getByLabel("Save current scene").fill("Saved open world");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const stored = () => page.evaluate((key) => localStorage.getItem(key), WORKSPACE_KEY);
  const before = await stored();

  await page.goto("/");
  await page.getByRole("link", { name: "Open Impossible Crossing in Studio" }).click();
  await expect(presets).toHaveValue("impossible-crossing");
  await expect(page.getByText("Infeasibility proven", { exact: true })).toBeVisible();
  const goal = page.getByRole("spinbutton", { name: "Goal X", exact: true });
  await goal.fill("10");
  await goal.press("Enter");
  expect(await stored()).toBe(before);
  await page.getByRole("link", { name: "Back to my workspace" }).click();
  await expect(presets).toHaveValue("open-space");

  await page.goto("/studio?scenario=impossible-crossing");
  await expect(presets).toHaveValue("impossible-crossing");
  await goal.fill("10");
  await goal.press("Enter");
  await page.getByRole("button", { name: "Keep in my workspace" }).click();
  await expect(page).toHaveURL(/\/studio$/);
  await expect(goal).toHaveValue("10");
  await expect(page.getByText("Infeasibility proven", { exact: true })).toBeVisible();
  await scenes.click();
  await expect(page.getByLabel("Saved scenes").getByRole("option", { name: "Saved open world" })).toHaveCount(1);

  await page.goto("/studio?scenario=unknown");
  await expect(presets).toHaveValue("impossible-crossing");
  await expect(page.getByText("Temporary demo", { exact: true })).toHaveCount(0);
});

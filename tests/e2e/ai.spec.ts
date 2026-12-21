import { expect, test, type Page, type Route } from "@playwright/test";
import { planScene } from "../../src/studio/plan.ts";
import { defaultScene } from "../../src/studio/presets.ts";

const endpoint = "**/api/navigation/ai";
const instruction = "Reduce the travel budget to one metre.";

async function openAssistant(page: Page) {
  await page.goto("/studio");
  await expect(page.getByText("Three routes validated")).toBeVisible();
  await page.getByRole("button", { name: "AI", exact: true }).click();
  await page.getByRole("textbox", { name: "Navigation request" }).fill(instruction);
}

async function enableMock(page: Page, onPost: (route: Route) => Promise<void>) {
  await page.route(endpoint, async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { available: true } });
    } else {
      await onPost(route);
    }
  });
}

function editedPlan() {
  const plan = planScene({ ...defaultScene, max_distance: 1 });
  plan.events.unshift({ at: new Date().toISOString(), type: "tool_call", detail: { tool: "set_request_goal", turn: 1 } });
  return plan;
}

test("an unconfigured production host keeps manual planning available on mobile", async ({ page }) => {
  const allowStatus = Promise.withResolvers<void>();
  let statusRequests = 0;
  await page.route(endpoint, async (route) => {
    if (route.request().method() === "GET") {
      statusRequests++;
      await allowStatus.promise;
    }
    await route.continue();
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/studio");
  await expect(page.getByText(/Result ready/)).toBeVisible();
  const ai = page.getByRole("button", { name: "AI", exact: true });
  const hint = page.getByRole("tooltip");
  await expect(ai).toHaveAccessibleDescription(/AI planning for local runs/);
  await expect(hint).toBeHidden();
  await page.getByRole("button", { name: "Manual", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(ai).toBeFocused();
  await expect(hint).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  await expect(hint).toBeHidden();
  await ai.hover();
  await expect(hint).toBeVisible();
  await ai.click();
  await expect(page.getByRole("heading", { name: "Local AI instructions" })).toBeVisible();
  await expect.poll(() => statusRequests).toBe(1);
  await page.getByRole("button", { name: "Manual", exact: true }).click();
  await ai.click();
  allowStatus.resolve();
  await expect(page.getByText("AI mode is not configured. Manual mode is ready.")).toBeVisible();
  await page.getByLabel("Navigation request").fill(instruction);
  await expect(page.getByRole("button", { name: "Run AI planning" })).toBeDisabled();
  await page.getByRole("button", { name: "Manual", exact: true }).click();
  await page.getByRole("button", { name: "Generate Routes" }).click();
  await expect(page.getByText(/Result ready/)).toBeVisible();
  expect(statusRequests).toBe(1);
});

test("a successful assistant edit publishes its proof and can be undone in one step", async ({ page }) => {
  let input: unknown;
  await enableMock(page, async (route) => {
    input = route.request().postDataJSON();
    await route.fulfill({ json: { plan: editedPlan() } });
  });
  await openAssistant(page);
  await page.getByRole("button", { name: "Run AI planning" }).click();
  await expect(page.getByText("Infeasibility proven")).toBeVisible();
  expect(input).toMatchObject({ prompt: instruction, scene: defaultScene });
  const budget = page.getByRole("spinbutton", { name: "Travel budget" });
  await expect(budget).toHaveValue("1");
  await page.getByRole("button", { name: "AI tools" }).click();
  await expect(page.getByText(/tool: set request goal|tool: set_request_goal/)).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(budget).toHaveValue(String(defaultScene.max_distance));
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
  await expect(page.getByText("Infeasibility proven")).toHaveCount(0);
});

for (const action of ["cancel", "edit scene", "switch to manual"] as const) {
  test(`a delayed assistant reply cannot overwrite the scene after ${action}`, async ({ page }) => {
    const pending = Promise.withResolvers<Route>();
    await enableMock(page, async (route) => { pending.resolve(route); });
    await openAssistant(page);
    const run = page.getByRole("button", { name: "Run AI planning" });
    await run.click();
    const route = await pending.promise;
    const cancel = page.getByRole("button", { name: "Cancel AI request" });
    await expect(cancel).toBeVisible();
    const budget = page.getByRole("spinbutton", { name: "Travel budget" });
    if (action === "cancel") await cancel.click();
    if (action === "edit scene") {
      await budget.fill("30");
      await budget.press("Enter");
    }
    if (action === "switch to manual") {
      await page.getByRole("button", { name: "Manual", exact: true }).click();
      await page.getByRole("button", { name: "AI", exact: true }).click();
    }
    await expect(run).toBeEnabled();
    await route.fulfill({ json: { plan: editedPlan() } });
    await expect(budget).toHaveValue(action === "edit scene" ? "30" : String(defaultScene.max_distance));
    await expect(page.getByText("Infeasibility proven")).toHaveCount(0);
  });
}

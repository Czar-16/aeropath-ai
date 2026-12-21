import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import type { Plan } from "../../src/studio/plan";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const metric = (page: Page, name: string) => page.getByRole("spinbutton", { name, exact: true });

async function editMetric(page: Page, name: string, value: number) {
  const input = metric(page, name);
  await input.fill(String(value));
  await input.press("Enter");
  await expect(input).toHaveValue(String(value));
}

async function openStudio(page: Page) {
  await page.goto("/studio");
  await expect(page.getByText("Three routes validated", { exact: true })).toBeVisible();
}

async function result(page: Page): Promise<Plan> {
  await button(page, "JSON").click();
  return JSON.parse(await page.getByLabel("Result JSON", { exact: true }).innerText());
}

test("ranks three worker routes and proves the separating wall without AI requests", async ({ page }) => {
  const aiRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/navigation/ai") aiRequests.push(request.method());
  });
  await openStudio(page);
  const run = await result(page);
  expect(run.scene.id).toBe("central-obstacle");
  expect(run.routes.map((route) => route.rank)).toEqual([1, 2, 3]);
  expect(run.routes.every((route) => route.validation.status === "valid")).toBe(true);
  const lengths = run.routes.map((route) => route.metrics.length_m);
  expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
  const file = page.waitForEvent("download");
  await button(page, "Export result JSON").click();
  expect(JSON.parse(await readFile((await (await file).path())!, "utf8"))).toEqual(run);

  await page.getByLabel("Demonstration scene").selectOption("impossible-crossing");
  await expect(page.getByRole("button", { name: /^Select route/ })).toHaveCount(0);
  await button(page, "Generate Routes").click();
  await expect(page.getByText("Infeasibility proven", { exact: true })).toBeVisible();
  expect(await result(page)).toMatchObject({
    attempts: 0, expanded: 0, routes: [], searchSamples: [], proof: { code: "WALL_SEPARATES_START_GOAL" },
  });
  await button(page, "Validation").click();
  await expect(page.getByRole("heading", { name: "WALL SEPARATES START GOAL" })).toBeVisible();
  await expect(page.getByLabel("Viewport legend")).toContainText("Proof");
  expect(aiRequests).toEqual([]);
});

test("edits scene geometry and constraints with keyboard undo and redo", async ({ page }) => {
  await openStudio(page);
  await editMetric(page, "Start X", -2.8);
  await expect(page.getByText("Ready to plan", { exact: true })).toBeVisible();
  await editMetric(page, "Goal Z", 3);
  await editMetric(page, "Min clearance", 0.55);
  await editMetric(page, "Max altitude", 6.8);
  await editMetric(page, "Travel budget", 38);
  await page.getByLabel("Route preference").selectOption("clearance");
  await button(page, "Add obstacle").click();
  await editMetric(page, "Box 2 max X", 9.5);
  await editMetric(page, "Box 2 min X", 8);
  await button(page, "Remove Box 2").click();
  await expect(button(page, "Box 2")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await button(page, "Box 2").click();
  await expect(metric(page, "Box 2 min X")).toHaveValue("8");
  await expect(metric(page, "Box 2 max X")).toHaveValue("9.5");
  await page.keyboard.press("Control+Shift+z");
  await expect(button(page, "Box 2")).toHaveCount(0);
  await button(page, "Generate Routes").click();
  await expect(page.getByText(/Result ready/)).toBeVisible();
  expect((await result(page)).scene).toMatchObject({
    start: [-2.8, 0, 2.5], goal: [11, 0, 3], clearance: 0.55,
    max_altitude: 6.8, max_distance: 38, preference: "clearance", obstacles: [{ id: "Core" }],
  });
});

test("plays a selected route, toggles visibility, and inspects real A* expansions", async ({ page }) => {
  await openStudio(page);
  await button(page, "Select route 2").click();
  await expect(button(page, "Select route 2")).toHaveAttribute("aria-pressed", "true");
  const legend = page.getByLabel("Viewport legend");
  await button(page, "Hide route 2").click();
  await expect(legend).not.toContainText("Route 2");
  await button(page, "Show route 2").click();
  await expect(legend).toContainText("Route 2");
  await button(page, "Show clearance witness").click();
  await expect(button(page, "Hide clearance witness")).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Playback speed").selectOption("2");
  await button(page, "Play route").click();
  await expect.poll(async () => Number(await page.getByLabel("Playback position").inputValue())).toBeGreaterThan(0);
  await button(page, "Pause route").click();
  await button(page, "Restart playback").click();
  const timeline = page.getByLabel("Playback position");
  await expect(timeline).toHaveValue("0");
  await timeline.press("End");
  await expect(timeline).toHaveAttribute("aria-valuetext", "100% of route");
  await expect(page.getByRole("group", { name: "Route playback" }).getByText("100%", { exact: true })).toBeVisible();
  await timeline.press("Home");
  await expect(timeline).toHaveValue("0");
  const run = await result(page);
  const sample = run.searchSamples.find(({ expanded }) => expanded > 0)!;
  await button(page, "A* search").click();
  await page.getByRole("button", { name: new RegExp(`^Attempt ${sample.attempt} · ${sample.points.length} of `) }).click();
  await expect(legend).toContainText("Explored");
  await button(page, "Hide nodes").click();
  await expect(legend).not.toContainText("Explored");
  await button(page, "Compare preferences").click();
  await expect(page.getByRole("heading", { name: "Preference comparison" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Shortest", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Greatest clearance", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Navigation viewport" })).toHaveCount(2);
  const chartValues = (title: string) => page.locator(".metric-chart")
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) }).locator(".chart-row strong");
  await expect(chartValues("Route length")).toHaveText(["14.89 m", "19.62 m"]);
  await expect(chartValues("Minimum clearance")).toHaveText(["0.60 m", "2.72 m"]);
  await button(page, "Close comparison").click();
  await expect(page.getByRole("region", { name: "Navigation viewport" })).toHaveCount(1);
});

test("validates custom waypoints and round-trips a saved scene across reload and import", async ({ page }) => {
  await openStudio(page);
  await button(page, "Waypoints").click();
  await button(page, "Validate custom route").click();
  await expect(page.getByText("Custom route invalid", { exact: true })).toBeVisible();
  await button(page, "Use selected route").click();
  await expect(page.getByText("Custom route valid", { exact: true })).toBeVisible();
  const scenes = page.locator("summary").filter({ hasText: "Scenes" });
  await scenes.click();
  await page.getByLabel("Save current scene").fill("Review scene");
  await button(page, "Save").click();
  const download = page.waitForEvent("download");
  await button(page, "Export scene JSON").click();
  const data = await readFile((await (await download).path())!);
  const exported = JSON.parse(data.toString());
  expect(exported).toMatchObject({ format: "aeropath.scene", version: 1, scene: { id: "central-obstacle" } });
  expect(exported.waypoints.length).toBeGreaterThan(0);
  await scenes.click();
  await page.getByLabel("Demonstration scene").selectOption("open-space");
  await page.reload();
  await expect(page.getByLabel("Demonstration scene")).toHaveValue("open-space");
  await scenes.click();
  await page.getByLabel("Saved scenes").selectOption("Review scene");
  await button(page, "Restore scene").click();
  await expect(page.getByLabel("Demonstration scene")).toHaveValue("central-obstacle");
  await page.getByLabel("Import scene file").setInputFiles({ name: "invalid.json", mimeType: "application/json", buffer: Buffer.from("{") });
  await expect(page.getByText("The file does not contain valid JSON.")).toBeVisible();
  await page.getByLabel("Import scene file").setInputFiles({
    name: "scene.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ ...exported, scene: { ...exported.scene, goal: [10, 1, 3] } })),
  });
  await expect(metric(page, "Goal X")).toHaveValue("10");
  await page.reload();
  await expect(metric(page, "Goal Y")).toHaveValue("1");
  await button(page, "Waypoints").click();
  await expect(metric(page, "Waypoint 1 X")).toHaveValue(String(exported.waypoints[0][0]));
});

test("generates and inspects a mobile run from the viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/studio");
  const panels = page.getByRole("group", { name: "Studio panels" });
  const viewportTab = panels.getByRole("button", { name: "viewport" });
  const routesTab = panels.getByRole("button", { name: "routes" });
  const viewport = page.getByRole("region", { name: "Navigation workspace" });
  const status = viewport.getByRole("status").filter({ hasText: "Result ready" });
  await expect(viewportTab).toHaveAttribute("aria-pressed", "true");
  await expect(status).toBeVisible();
  await routesTab.click();
  await button(page, "Compare preferences").click();
  await expect(viewport.getByRole("heading", { name: "Preference comparison" })).toBeVisible();
  await routesTab.click();
  await button(page, "Show clearance witness").press("Enter");
  await expect(viewportTab).toBeFocused();
  await expect(viewport.getByRole("heading", { name: "Preference comparison" })).toHaveCount(0);
  await expect(viewport.getByLabel("Viewport legend")).toContainText("Clearance");
  await panels.getByRole("button", { name: "scene" }).click();
  await editMetric(page, "Travel budget", 8);
  await viewportTab.click();
  await button(page, "Generate Routes").click();
  await expect(status).toHaveText("Result ready · 0 attempts");
  await routesTab.click();
  await expect(page.getByText("Infeasibility proven", { exact: true })).toBeVisible();
  await panels.getByRole("button", { name: "inspector" }).click();
  expect((await result(page)).proof?.code).toBe("DISTANCE_LIMIT");
  await button(page, "Waypoints").click();
  await button(page, "Add waypoint").click();
  await editMetric(page, "Waypoint 1 Z", 4);
  await expect(panels.getByRole("button", { name: "inspector" })).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

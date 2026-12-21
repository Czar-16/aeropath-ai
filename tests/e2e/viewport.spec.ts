import { expect, test, type Locator, type Page } from "@playwright/test";

async function center(locator: Locator) {
  await expect(locator).toBeVisible();
  const rect = (await locator.boundingBox())!;
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

async function drag(page: Page, x: number, y: number, dx: number, dy: number) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up();
}

test("dragging a 3D endpoint and obstacle handles updates editable geometry", async ({ page }) => {
  await page.goto("/studio");
  const viewport = page.getByRole("region", { name: "Navigation viewport" });
  const startMarker = viewport.getByTestId("viewport-start-marker");
  const goalMarker = viewport.getByTestId("viewport-goal-marker");
  await expect(startMarker).toBeVisible();
  await viewport.getByRole("button", { name: "Top", exact: true }).click();
  // In the top view the preset endpoints share a Y coordinate.
  await expect.poll(async () => Math.abs((await center(startMarker)).y - (await center(goalMarker)).y)).toBeLessThan(1);
  const start = await center(startMarker);

  await drag(page, start.x, start.y, 25, -15);
  const field = (name: string) => page.getByRole("spinbutton", { name, exact: true });
  await expect.poll(async () => Number(await field("Start X").inputValue())).toBeGreaterThan(-3);
  await expect.poll(async () => Number(await field("Start Y").inputValue())).toBeGreaterThan(0);
  await expect(field("Start Z")).toHaveValue("2.5");

  // The preset box is halfway between the original endpoints in plan view.
  const stage = (await viewport.locator("canvas[data-engine]").boundingBox())!;
  const x = stage.x + stage.width / 2;
  const y = stage.y + stage.height / 2;
  await page.mouse.click(x, y);
  await expect(field("Core min X")).toHaveValue("2");
  const handleOffset = stage.height * 0.08;
  await drag(page, x + handleOffset, y, 25, 0);
  await expect.poll(async () => Number(await field("Core min X").inputValue())).toBeGreaterThan(2);
  const min = Number(await field("Core min X").inputValue());
  const max = Number(await field("Core max X").inputValue());
  expect(max - min).toBeCloseTo(4, 2);
  await viewport.getByRole("button", { name: "Resize" }).click();
  // Drei flips the red handle toward the camera after moving the box past center.
  const pixelsPerMetre = ((await center(goalMarker)).x - x) / 7;
  await drag(page, x + (min - 2) * pixelsPerMetre - handleOffset, y, -20, 0);
  await expect.poll(async () => Number(await field("Core max X").inputValue())).toBeGreaterThan(max);
  expect(Number(await field("Core min X").inputValue())).toBeLessThan(min);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(field("Core min X")).toHaveValue(String(min));
});

test("comparison cameras share view and zoom in both directions", async ({ page }) => {
  await page.goto("/studio");
  await page.getByRole("button", { name: "Compare preferences" }).click();
  const views = page.getByRole("region", { name: "Navigation viewport" });
  await expect(views).toHaveCount(2);
  const separation = async (view: Locator) => Math.abs(
    (await center(view.getByTestId("viewport-goal-marker"))).x - (await center(view.getByTestId("viewport-start-marker"))).x
  );
  await expect(views.first().getByTestId("viewport-goal-marker")).toBeVisible();
  await expect(views.last().getByTestId("viewport-goal-marker")).toBeVisible();
  const explanations = page.locator(".compare-side > p");
  const charts = page.locator(".metric-charts");
  await expect(explanations).toHaveCount(2);
  const chartTop = (await charts.boundingBox())!.y;
  for (const explanation of await explanations.all()) {
    const { y, height } = (await explanation.boundingBox())!;
    expect(y + height).toBeLessThanOrEqual(chartTop);
  }
  const camera = (view: Locator) => view.getByRole("combobox", { name: "Camera view" });
  await camera(views.first()).selectOption("top");
  await expect(camera(views.last())).toHaveValue("top");
  const before = await separation(views.last());
  await views.first().getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(() => separation(views.last())).toBeGreaterThan(before * 1.15);
  const zoomed = await separation(views.first());
  await views.last().getByRole("button", { name: "Zoom out" }).click();
  await expect.poll(() => separation(views.first())).toBeLessThan(zoomed / 1.15);
});

test("without WebGL the projection supports editing and route regeneration", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = new Proxy(original, {
      apply(target, canvas, args) {
        return args[0].startsWith("webgl") ? null : Reflect.apply(target, canvas, args);
      },
    });
  });
  await page.goto("/studio");
  const viewport = page.getByRole("region", { name: "Navigation viewport" });
  await expect(viewport.getByRole("button", { name: "2D projection" })).toBeDisabled();
  await expect(page.getByText("Three routes validated")).toBeVisible();
  const projection = viewport.getByLabel("2D navigation projection, X and Y in metres");
  const point = await center(projection);
  await page.mouse.click(point.x, point.y);
  await expect(page.getByRole("button", { name: "Core", exact: true })).toHaveAttribute("aria-pressed", "true");
  await drag(page, point.x, point.y, 15, 0);
  await expect.poll(async () => Number(await page.getByRole("spinbutton", { name: "Core min X" }).inputValue())).toBeGreaterThan(2);
  await page.getByRole("button", { name: "Generate Routes", exact: true }).click();
  await expect(page.getByText("Three routes validated")).toBeVisible();
});

test("Playground and exact Technical modes share the same computed geometry", async ({ page }) => {
  await page.goto("/studio");
  const viewport = page.getByRole("region", { name: "Navigation viewport" });
  await expect(viewport).toHaveAttribute("data-display-mode", "playground");
  await expect(page.getByText("Three routes validated", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "JSON", exact: true }).click();
  const plan = page.getByLabel("Result JSON");
  const computed = JSON.parse(await plan.innerText());

  await viewport.getByRole("button", { name: "Technical", exact: true }).click();
  await expect(viewport).toHaveAttribute("data-display-mode", "technical");
  await expect(viewport.getByText("Exact boundaries", { exact: false })).toBeVisible();
  await expect(viewport.getByLabel("Viewport legend")).toContainText("Route 3");
  expect(JSON.parse(await plan.innerText())).toEqual(computed);

  await viewport.getByRole("button", { name: "2D projection" }).click();
  await expect(viewport.getByLabel(/2D navigation projection/)).toBeVisible();
  expect(JSON.parse(await plan.innerText())).toEqual(computed);
  await viewport.getByRole("button", { name: "Playground", exact: true }).click();
  await expect(viewport).toHaveAttribute("data-display-mode", "playground");
  expect(JSON.parse(await plan.innerText())).toEqual(computed);
});

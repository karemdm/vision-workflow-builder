// End-to-end smoke of slice 1 (issue 241): create a project, link a tiny detector, import a tiny image folder through
// the Import block, run the Predict block and check that the Results tab shows regions. The fixtures come from
// `python -m tools.e2e_fixtures`: three plain 64 x 64 PNGs, and a detector of one class, "square", that always
// returns two boxes, whatever the image.
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const FIXTURES = fileURLToPath(new URL("../tests/fixtures/e2e/", import.meta.url));
const IMAGES = `${FIXTURES}images`;
const MODEL = `${FIXTURES}detector.onnx`;
const CLASS_NAME = "square";
const IMAGE_COUNT = 3;
const REGIONS_PER_IMAGE = 2;

/** Model loading and inference run in worker processes, which take a few seconds to start. */
const RUN_TIMEOUT = 60_000;

/**
 * Creates a project on the New project page; its empty canvas opens.
 * @param page - The page.
 */
async function createProject(page: Page): Promise<void> {
  await page.goto("/projects/new");
  await page.getByRole("textbox", { name: "Name" }).fill("Smoke");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/p\/[^/]+\/canvas$/);
  await expect(page.getByRole("heading", { name: "How do you want to start?" })).toBeVisible();
}

/**
 * Adds the model's class to the project and imports the model in Project settings, which links it to the project.
 * @param page - The page.
 */
async function linkModel(page: Page): Promise<void> {
  await page.getByRole("link", { name: "Project settings" }).click();
  await page.getByRole("textbox", { name: "Name of the new class" }).fill(CLASS_NAME);
  await page.getByRole("button", { name: "Add a class" }).click();
  await expect(page.getByText(`Class ${CLASS_NAME} added.`)).toBeVisible();
  await page.getByRole("textbox", { name: "Path of the .onnx file" }).fill(MODEL);
  await page.getByRole("button", { name: "Import a model" }).click();
  await expect(page.getByText("detector imported and linked.")).toBeVisible();
}

/**
 * Starts the canvas from the "Import a model to predict" first-run card: Import, then Predict with the model.
 * @param page - The page.
 */
async function startWithModel(page: Page): Promise<void> {
  await page.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: "Canvas" }).click();
  await page.getByRole("button", { name: "Import a model" }).click();
  await page.getByRole("button", { name: "Use this model" }).click();
  await expect(page.getByRole("heading", { name: "Predict", level: 1 })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Model" })).toHaveValue(/.+/);
  await expect(page.getByText("1 of 1 class matches this project")).toBeVisible();
}

/**
 * Opens another block of the canvas with the block switcher of the block screen.
 * @param page - The page.
 * @param from - The name of the open block.
 * @param to - The name of the block to open.
 */
async function switchBlock(page: Page, from: string, to: string): Promise<void> {
  await page.getByRole("button", { name: `${from}, go to another block` }).click();
  await page.getByRole("menuitem", { name: to }).click();
  await expect(page.getByRole("heading", { name: to, level: 1 })).toBeVisible();
}

/**
 * Imports the image folder through the three steps of the Import tab and waits for the run to finish.
 * @param page - The page.
 */
async function importImages(page: Page): Promise<void> {
  await switchBlock(page, "Predict", "Import");
  await page.getByRole("textbox", { name: "Folder or video path" }).fill(IMAGES);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "What to bring" })).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: `Import ${IMAGE_COUNT} images` }).click();
  await expect(page.getByText("The last import finished.")).toBeVisible({ timeout: RUN_TIMEOUT });
  await expect(page.getByText("Up to date", { exact: true })).toBeVisible();
}

/**
 * Runs the Predict block and checks the Results tab: every image has the model's regions, and the viewer lists them.
 * @param page - The page.
 */
async function predictAndCheck(page: Page): Promise<void> {
  await switchBlock(page, "Import", "Predict");
  await expect(page.getByText("This Predict block has not run yet.")).toBeVisible();
  await page.getByRole("group", { name: "Run Predict" }).getByRole("button", { name: "Run block" }).click();
  await expect(page.getByText(`Finished: ${IMAGE_COUNT} images`)).toBeVisible({ timeout: RUN_TIMEOUT });
  const results = page.getByRole("list", { name: "Results" });
  await expect(results.getByRole("button")).toHaveCount(IMAGE_COUNT);
  for (let index = 1; index <= IMAGE_COUNT; index += 1) {
    await expect(results.getByRole("button", { name: `image-${index}.png, ${REGIONS_PER_IMAGE} regions` })).toBeVisible();
  }
  await expect(page.getByText(`${IMAGE_COUNT * REGIONS_PER_IMAGE} regions: ${CLASS_NAME} ${IMAGE_COUNT * REGIONS_PER_IMAGE}`)).toBeVisible();
  await results.getByRole("button", { name: `image-1.png, ${REGIONS_PER_IMAGE} regions` }).click();
  const regions = page.getByRole("region", { name: "Result viewer" }).getByRole("table", { name: "Regions in image-1.png" });
  await expect(regions.getByRole("row", { name: `1 ${CLASS_NAME} 0.90 Detect` })).toBeVisible();
  await expect(regions.getByRole("row", { name: `2 ${CLASS_NAME} 0.80 Detect` })).toBeVisible();
}

test("creates a project, imports a folder and predicts with a tiny model", async ({ page }) => {
  await createProject(page);
  await linkModel(page);
  await startWithModel(page);
  await importImages(page);
  await predictAndCheck(page);
});

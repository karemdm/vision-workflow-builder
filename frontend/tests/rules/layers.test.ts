// @vitest-environment node
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";
import tseslint from "typescript-eslint";
import { layerConfigs } from "../../eslint.layers.js";
import { FRONTEND_ROOT } from "../helpers/files";

const eslint = new ESLint({
  cwd: FRONTEND_ROOT,
  overrideConfigFile: true,
  overrideConfig: [{ files: ["src/**/*.{ts,tsx}"], languageOptions: { parser: tseslint.parser } }, ...layerConfigs],
});

/** Lints a one-line import as if it sat in `file` and returns the layering messages. */
async function layering(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: `${FRONTEND_ROOT}${file}` });
  return (result?.messages ?? []).map((message) => message.message);
}

describe("frontend layers", () => {
  it.each([
    ["src/common/ui/Foo.tsx", 'import { x } from "../../data/dataApi";'],
    ["src/common/ui/Foo.tsx", 'import { x } from "../../inference-graph/useWorkflow";'],
    ["src/common/query/paging.ts", 'import { x } from "../../pipeline/api";'],
    ["src/common/ui/Foo.tsx", 'import { x } from "../../app/routes";'],
    ["src/pipeline/api.ts", 'import { x } from "../canvas/Canvas";'],
    ["src/graph/types.ts", 'import { x } from "../blocks/predict/Results";'],
    ["src/graph/placement.ts", 'import { x } from "../inference-graph/graphModel";'],
    ["src/graph/types.ts", 'import { x } from "../pipeline/api";'],
    ["src/stage/BlockFrame.tsx", 'import { x } from "../blocks/predict/Results";'],
    ["src/canvas/Canvas.tsx", 'import { x } from "../app/routes";'],
    ["src/blocks/predict/Results.tsx", 'import { x } from "../../stage/BlockFrame";'],
  ])("%s may not import %s", async (file, code) => {
    expect(await layering(file, code)).toHaveLength(1);
  });

  it.each([
    ["src/common/ui/Foo.tsx", 'import { x } from "../../api/client";'],
    ["src/common/ui/Foo.tsx", 'import { x } from "../../activity/ActivityItem";'],
    ["src/common/ui/Foo.tsx", 'import { x } from "../query/paging";'],
    ["src/pipeline/api.ts", 'import { x } from "../common/ui/Button";'],
    ["src/graph/viewport.ts", 'import { x } from "../common/url/dataParams";'],
    ["src/stage/BlockFrame.tsx", 'import { x } from "../blocks/_registry";'],
    ["src/blocks/predict/Results.tsx", 'import { x } from "../../pipeline/api";'],
    ["src/data/TasksPage.tsx", 'import { x } from "../common/ui/Button";'],
  ])("%s may import %s", async (file, code) => {
    expect(await layering(file, code)).toEqual([]);
  });
});

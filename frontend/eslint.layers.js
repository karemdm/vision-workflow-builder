// Frontend layers of 12-ui-conventions section 4: common <- graph, pipeline <- canvas, stage <- blocks <- app.
// A folder never imports a layer above it. `common/` is the bottom layer: it imports only the platform modules
// (api, i18n, activity, preferences, storage, navigation/paths) and never a domain module.
const DOMAIN = ["data", "predict", "inference-graph", "projects", "layout", "pages"];
const GRAPH_PIPELINE = ["graph", "pipeline"];
const CANVAS_STAGE = ["canvas", "stage"];

/** Import patterns that reach into a folder, whatever the depth of the relative path. */
const reach = (folders) => folders.flatMap((name) => [`**/${name}`, `**/${name}/**`]);

/** One `no-restricted-imports` entry that forbids the given folders. */
function forbid(folders, why, extra = []) {
  return {
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: [...reach(folders), ...extra], message: `Layering (12 section 4): ${why}` }] },
      ],
    },
  };
}

/** ESLint flat-config blocks that enforce the layers. */
export const layerConfigs = [
  {
    files: ["src/common/**/*.{ts,tsx}"],
    ...forbid(
      [...DOMAIN, ...GRAPH_PIPELINE, ...CANVAS_STAGE, "blocks", "app"],
      "common/ imports only the platform modules, never a domain or a higher layer.",
    ),
  },
  {
    files: ["src/{graph,pipeline}/**/*.{ts,tsx}"],
    ...forbid([...CANVAS_STAGE, "blocks", "app"], "graph/ and pipeline/ never import canvas/, stage/, blocks/ or app/."),
  },
  {
    // Later in the list, so it replaces the block above for graph/: pure graph code knows no domain module either.
    files: ["src/graph/**/*.{ts,tsx}"],
    ...forbid(
      [...DOMAIN, "pipeline", ...CANVAS_STAGE, "blocks", "app"],
      "graph/ imports only common/ and the platform modules, never a domain, pipeline/ or a higher layer.",
    ),
  },
  {
    files: ["src/{canvas,stage}/**/*.{ts,tsx}"],
    ...forbid(["app"], "canvas/ and stage/ never import app/.", ["**/blocks/**", "!**/blocks/_registry"]),
  },
  {
    files: ["src/blocks/**/*.{ts,tsx}"],
    ...forbid([...CANVAS_STAGE, "app"], "blocks/ never import canvas/, stage/ or app/."),
  },
];

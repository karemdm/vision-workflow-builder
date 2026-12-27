import { describe, expect, it } from "vitest";
import { createQueryClient } from "../../src/app/queryClient";
import { isPipelineDocument, pipelineVersions } from "../../src/pipeline/pipelineVersions";
import { installFakeApi, requests } from "../helpers/api";
import { envelope } from "../helpers/data";
import { IMPORT_PREDICT, pipelineVersion } from "../helpers/pipeline";

const ADAPTER = pipelineVersions;
const DOC = IMPORT_PREDICT;
const VERSION = (number: number) => pipelineVersion(number);

describe("isPipelineDocument", () => {
  const [first] = IMPORT_PREDICT.nodes;
  const [link] = IMPORT_PREDICT.edges;

  it("takes a canvas document, with a titled node and a model link bound to the current version", () => {
    expect(isPipelineDocument(IMPORT_PREDICT)).toBe(true);
    const titled = { ...IMPORT_PREDICT, nodes: [{ ...first, title: "Clips" }], edges: [{ ...link, binding: "current" }] };
    expect(isPipelineDocument(titled)).toBe(true);
  });

  it.each([
    ["a document without nodes", { schema_version: 1, edges: [] }],
    ["a node with a numeric title", { ...IMPORT_PREDICT, nodes: [{ ...first, title: 3 }] }],
    ["a node without params", { ...IMPORT_PREDICT, nodes: [{ ...first, params: null }] }],
    ["an edge without ends", { ...IMPORT_PREDICT, edges: [{ id: "e", source: "a", binding: null }] }],
    ["an edge with an unknown binding", { ...IMPORT_PREDICT, edges: [{ ...link, binding: "latest" }] }],
    ["a list", [IMPORT_PREDICT]],
  ])("refuses %s", (_case, value) => {
    expect(isPipelineDocument(value)).toBe(false);
  });
});

describe("pipelineVersions", () => {
  it("reaches the pipeline versions, answering null for the latest of a project without versions", async () => {
    installFakeApi((request) => (request.url.pathname.endsWith("/latest") ? envelope(404, "pipeline_version_not_found") : VERSION(4)));
    expect(await ADAPTER.latest("demo")).toBeNull();
    await ADAPTER.save("demo", { document: DOC, baseNumber: 3 });
    await ADAPTER.validate("demo", DOC);
    expect(requests.map((request) => `${request.method} ${request.url.pathname}`)).toEqual([
      "GET /api/v1/projects/demo/pipeline/versions/latest",
      "POST /api/v1/projects/demo/pipeline/versions",
      "POST /api/v1/projects/demo/pipeline/validate",
    ]);
  });

  it("names its codes, keys the draft and the save by project, and caches a saved version as the latest", () => {
    expect([ADAPTER.conflictCode, ADAPTER.invalidCode]).toEqual(["pipeline_version_conflict", "pipeline_invalid"]);
    expect([ADAPTER.draftKey("p1"), ADAPTER.saveKey("p1")]).toEqual(["vwb.pipelineDraft.p1", ["pipeline", "p1", "save"]]);
    expect(ADAPTER.isDocument(DOC)).toBe(true);
    const client = createQueryClient();
    ADAPTER.cacheSaved(client, "demo", VERSION(4));
    expect(client.getQueryData(["pipeline", "demo", "version", "latest"])).toEqual(VERSION(4));
  });
});

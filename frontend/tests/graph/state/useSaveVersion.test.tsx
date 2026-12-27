import { useRef, type RefObject } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { act, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../../src/api/client";
import { saveErrorMessage, useSaveVersion, type SaveTexts, type SaveVersion } from "../../../src/graph/state/useSaveVersion";
import { installFakeApi, requests } from "../../helpers/api";
import { envelope } from "../../helpers/data";
import { renderInRouter } from "../../helpers/render";
import { VERSIONS_CASES, type VersionsCase } from "../../helpers/versions";

/** The sentences of the test editor. */
const TEXTS: SaveTexts = {
  locked: "Locked.",
  readOnly: "Read-only.",
  noChanges: "No changes.",
  fixFirst: (count) => `Fix ${count}.`,
  saved: (number) => `Saved ${number}.`,
  unchanged: (number) => `Unchanged ${number}.`,
  archived: "Archived.",
  network: "Offline.",
  failed: "Failed.",
};

describe("saveErrorMessage", () => {
  it.each([
    [new ApiError(422, "pipeline_invalid", "", { issues: [{}, {}] }), "Fix 2."],
    [new ApiError(422, "pipeline_invalid", "", {}), "Fix 1."],
    [new ApiError(422, "workflow_invalid", "", {}), "Failed."],
    [new ApiError(409, "project_archived", ""), "Archived."],
    [new ApiError(0, "network_error", ""), "Offline."],
    [new ApiError(422, "validation", "note too long"), "Failed."],
  ])("words a refused save of a pipeline (%s)", (error, message) => {
    expect(saveErrorMessage(error, "pipeline_invalid", TEXTS)).toBe(message);
  });
});

/** The editor state the probe hands the hook. */
interface ProbeState {
  dirty?: boolean;
  locked?: boolean;
  readOnly?: boolean;
}

/** What the probe records. */
interface Seen {
  save: SaveVersion | null;
  announced: string[];
  cleared: unknown[];
  archived: number;
  focused: number;
  client: QueryClient | null;
}

/** What the probe reports to the test. */
interface ProbeHooks {
  announce: (message: string) => void;
  /** Runs when the draft is cleared, with the cached latest version at that moment. */
  cleared: (latest: unknown) => void;
  archived: () => void;
  focused: () => void;
  rendered: (save: SaveVersion, client: QueryClient) => void;
}

/** Props of {@link Probe}. */
interface ProbeProps {
  kind: VersionsCase<unknown>;
  state: ProbeState;
  hooks: ProbeHooks;
}

/** The query key of the latest version of project "demo". */
const latestKey = (kind: VersionsCase<unknown>): unknown[] => [kind.segment, "demo", "version", "latest"];

/** Calls the save flow with an edited document based on version 3 and reports what it does. */
function Probe({ kind, state, hooks }: ProbeProps): null {
  const root: RefObject<HTMLElement | null> = useRef(null);
  const client = useQueryClient();
  const save = useSaveVersion({
    adapter: kind.adapter,
    texts: TEXTS,
    projectId: "demo",
    editor: { document: kind.edited, locked: state.locked ?? false, readOnly: state.readOnly ?? false, announce: hooks.announce },
    draft: { dirty: state.dirty ?? true, clear: () => hooks.cleared(client.getQueryData(latestKey(kind))), startedFrom: () => 3 },
    onArchived: hooks.archived,
    root,
    focusWork: hooks.focused,
    number: 3,
  });
  hooks.rendered(save, client);
  return null;
}

/** Renders the save flow of an adapter case at a query. */
function renderSave(kind: VersionsCase<unknown>, state: ProbeState = {}, query = "") {
  const seen: Seen = { save: null, announced: [], cleared: [], archived: 0, focused: 0, client: null };
  const hooks: ProbeHooks = {
    announce: (message) => seen.announced.push(message),
    cleared: (latest) => seen.cleared.push(latest),
    archived: () => (seen.archived += 1),
    focused: () => (seen.focused += 1),
    rendered: (save, client) => {
      seen.save = save;
      seen.client = client;
    },
  };
  const result = renderInRouter(<Probe kind={kind} state={state} hooks={hooks} />, { path: `/p/demo/x${query}` });
  return { ...result, seen, dialog: () => new URLSearchParams(result.router.state.location.search).get("dialog") };
}

/** Installs a server that answers the check with issues and each save in order. */
function installServer(issues: unknown[] | Response, saves: Response[] = []): void {
  const answers = [...saves];
  installFakeApi((request) => {
    if (request.url.pathname.endsWith("/validate")) {
      return issues instanceof Response ? issues : { valid: issues.length === 0, issues };
    }
    return answers.shift() ?? envelope(500, "internal_error");
  });
}

/** The save requests sent. */
const saves = () => requests.filter((request) => request.method === "POST" && request.url.pathname.endsWith("/versions"));

describe.each(VERSIONS_CASES)("useSaveVersion with the $name adapter", (kind) => {
  it.each([
    [201, "Saved 4."],
    [200, "Unchanged 4."],
  ])("checks, opens the dialog in the URL, saves with the base and the note, then clears the draft (%s)", async (status, toast) => {
    installServer([], [Response.json(kind.version(4, kind.edited), { status })]);
    const { seen, dialog, findByText } = renderSave(kind);
    act(() => seen.save?.request());
    await waitFor(() => expect(seen.save?.open).toBe(true));
    expect(dialog()).toBe("save");
    expect(requests[0]?.url.pathname).toBe(`/api/v1/projects/demo/${kind.segment}/validate`);
    act(() => seen.save?.setNote("  Added  "));
    act(() => seen.save?.submit());
    expect(await findByText(toast)).toBeInTheDocument();
    expect(saves()[0]?.body).toMatchObject({ document: kind.edited, note: "Added", base_number: 3 });
    await waitFor(() => expect(dialog()).toBeNull());
    expect(seen.cleared).toHaveLength(1);
    expect(seen.focused).toBeGreaterThan(0);
  });

  it("refuses to open the dialog while the graph has issues, and says how many", async () => {
    installServer([{}, {}]);
    const { seen, dialog } = renderSave(kind);
    act(() => seen.save?.request());
    await waitFor(() => expect(seen.announced).toEqual(["Fix 2."]));
    expect(seen.save?.open).toBe(false);
    expect(dialog()).toBeNull();
  });

  it.each([
    [{ dirty: false }, "No changes."],
    [{ readOnly: true }, "Read-only."],
    [{ locked: true }, "Locked."],
  ])("refuses to check %j and says why", (state, message) => {
    installServer([]);
    const { seen } = renderSave(kind, state);
    act(() => seen.save?.request());
    expect(seen.announced).toEqual([message]);
    expect(requests).toHaveLength(0);
  });

  it("opens the dialog when the check cannot run, as the server checks again", async () => {
    installServer(envelope(500, "internal_error"));
    const { seen } = renderSave(kind);
    act(() => seen.save?.request());
    await waitFor(() => expect(seen.save?.open).toBe(true));
  });

  it("offers to save on top of a version saved meanwhile, with that version as the base", async () => {
    installServer([], [envelope(409, kind.adapter.conflictCode, { latest_number: 4 }), Response.json(kind.version(5), { status: 201 })]);
    const { seen, findByText } = renderSave(kind, {}, "?dialog=save");
    act(() => seen.save?.submit());
    await waitFor(() => expect(seen.save?.conflict).toBe(4));
    act(() => seen.save?.submit());
    expect(await findByText("Saved 5.")).toBeInTheDocument();
    expect(saves().map((request) => (request.body as { base_number: number }).base_number)).toEqual([3, 4]);
  });

  it("says when the project was archived meanwhile, and asks the editor to turn read-only", async () => {
    installServer([], [envelope(409, "project_archived")]);
    const { seen } = renderSave(kind, {}, "?dialog=save");
    act(() => seen.save?.submit());
    await waitFor(() => expect(seen.save?.error).toBe("Archived."));
    expect(seen.archived).toBe(1);
    expect(seen.save?.open).toBe(true);
  });

  it("drops the dialog from the URL under the draft lock, and Close drops it otherwise", async () => {
    installServer([]);
    const locked = renderSave(kind, { locked: true }, "?dialog=save");
    expect(locked.seen.save?.open).toBe(false);
    await waitFor(() => expect(locked.dialog()).toBeNull());
    locked.unmount();
    const open = renderSave(kind, {}, "?dialog=save");
    expect(open.seen.save?.open).toBe(true);
    act(() => open.seen.save?.close());
    await waitFor(() => expect(open.dialog()).toBeNull());
  });
});

describe("useSaveMutation", () => {
  it.each(VERSIONS_CASES)("clears the draft before the $name version is cached as the latest", async (kind) => {
    installServer([], [Response.json(kind.version(4), { status: 201 })]);
    const { seen, findByText } = renderSave(kind, {}, "?dialog=save");
    act(() => seen.save?.submit());
    expect(await findByText("Saved 4.")).toBeInTheDocument();
    expect(seen.cleared).toEqual([undefined]);
    await waitFor(() => expect(seen.client?.getQueryData(latestKey(kind))).toEqual(kind.version(4)));
  });
});

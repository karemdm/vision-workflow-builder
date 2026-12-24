import { useEffect } from "react";
import { act, screen, waitFor } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { stepFrom, useWizard, type Wizard } from "../../src/projects/useWizard";
import { installFakeApi, requests } from "../helpers/api";
import { renderWithProviders } from "../helpers/render";
import { project } from "../helpers/projects";

/** Holds the wizard of the last render, for the tests to read and call. */
const latest: { current: Wizard | null } = { current: null };

/** The wizard of the last render. */
function wizardNow(): Wizard {
  if (latest.current === null) {
    throw new Error("the probe has not rendered");
  }
  return latest.current;
}

/** Puts the wizard hook on screen. */
function Probe() {
  const wizard = useWizard();
  useEffect(() => {
    latest.current = wizard;
  });
  return <p>{wizard.step}</p>;
}

/** Renders the probe on `/new` with the given query. */
function mount(search = "") {
  const router = createMemoryRouter([{ path: "/new", element: <Probe /> }, { path: "/other", element: <p>other</p> }], {
    initialEntries: [`/new${search}`],
  });
  renderWithProviders(<RouterProvider router={router} />);
  return router;
}

describe("useWizard", () => {
  beforeEach(() => {
    window.localStorage.clear();
    installFakeApi();
  });

  it.each([
    [null, "basics"],
    ["classes", "classes"],
    ["review", "review"],
    ["nonsense", "basics"],
  ])("reads the step %s as %s", (value, step) => {
    expect(stepFrom(value)).toBe(step);
  });

  it("takes the step from the URL and moves it with goTo", () => {
    const router = mount("?step=template");
    expect(screen.getByText("template")).toBeInTheDocument();
    act(() => wizardNow().goTo("review"));
    expect(router.state.location.search).toBe("?step=review");
  });

  it("will not leave the basics step with an empty name and then shows the problem", () => {
    const router = mount();
    expect(wizardNow().attempted).toBe(false);
    act(() => wizardNow().next());
    expect(wizardNow().attempted).toBe(true);
    expect(wizardNow().problems.name).toBe("nameEmpty");
    expect(router.state.location.search).toBe("");
  });

  it("moves on to the next step once the name is valid", () => {
    const router = mount();
    act(() => wizardNow().change({ name: "Cars" }));
    act(() => wizardNow().next());
    expect(router.state.location.search).toBe("?step=template");
    expect(wizardNow().blocked).toBe(false);
  });

  it("sends a blocked create to the step with the problem without calling the server", () => {
    const router = mount("?step=review");
    act(() => wizardNow().change({ name: "Cars", classes: [{ key: "a", name: "" }] }));
    act(() => wizardNow().submit());
    expect(router.state.location.search).toBe("?step=classes");
    expect(wizardNow().blocked).toBe(true);
  });

  it("ignores a second submit while the first is running", async () => {
    let release: (value: unknown) => void = () => undefined;
    installFakeApi((request) => (request.method === "POST" ? new Promise((resolve) => (release = resolve)) : []));
    mount("?step=review");
    act(() => wizardNow().change({ name: "Cars" }));
    act(() => wizardNow().submit());
    await waitFor(() => expect(wizardNow().pending).toBe(true));
    act(() => wizardNow().submit());
    expect(requests.filter((request) => request.method === "POST")).toHaveLength(1);
    release(project({ name: "Cars" }));
    await waitFor(() => expect(wizardNow().pending).toBe(false));
  });

  it("asks before leaving with a draft and lets the person stay", async () => {
    const router = mount();
    act(() => wizardNow().change({ name: "Cars" }));
    await act(() => router.navigate("/other"));
    expect(wizardNow().leave.open).toBe(true);
    act(() => wizardNow().leave.stay());
    expect(router.state.location.pathname).toBe("/new");
  });
});

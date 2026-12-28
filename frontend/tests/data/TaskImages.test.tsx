import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { TaskImages, chosenTask } from "../../src/data/TaskImages";
import { task } from "../helpers/data";
import { installImportApi } from "../helpers/importBlock";
import { renderInRouter } from "../helpers/render";

const TASKS = [task({ id: "t2", name: "Second" }), task()];

describe("chosenTask", () => {
  it("picks the task of the URL when it is in the list, else the newest", () => {
    expect(chosenTask(TASKS, "t1")?.id).toBe("t1");
    expect(chosenTask(TASKS, "other")?.id).toBe("t2");
    expect(chosenTask(TASKS, null)?.id).toBe("t2");
    expect(chosenTask([], "t1")).toBeUndefined();
  });
});

describe("TaskImages", () => {
  it("changes the task in the URL, dropping the page and the job of the previous one", async () => {
    installImportApi({ tasks: TASKS });
    const { router } = renderInRouter(<TaskImages tasks={TASKS} />, { path: "/?task=t1&icursor=c2&job=j1" });
    expect(await screen.findByText("a.jpg")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Task"), "Second");
    await waitFor(() => expect(router.state.location.search).toBe("?task=t2"));
  });

  it("draws nothing without a task", () => {
    installImportApi();
    renderInRouter(<TaskImages tasks={[]} />);
    expect(screen.queryByLabelText("Task")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Items" })).not.toBeInTheDocument();
  });
});

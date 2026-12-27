import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FallbackParameters } from "../../../src/blocks/fallback/FallbackParameters";
import type { PipelineBlockType } from "../../../src/pipeline/pipelineApi";
import { PIPELINE_BLOCKS } from "../../helpers/pipeline";
import { renderWithProviders } from "../../helpers/render";

const IMPORT = PIPELINE_BLOCKS.find((block) => block.type === "import_data") as PipelineBlockType;

describe("FallbackParameters", () => {
  it("draws a form from the params schema and sends the whole next object", () => {
    const onChange = vi.fn();
    renderWithProviders(<FallbackParameters manifest={IMPORT} params={{ job_size: 100 }} onChange={onChange} />);
    expect(screen.getByRole("form", { name: "Block parameters" })).toBeInTheDocument();
    const jobSize = screen.getByLabelText("Job Size");
    expect(jobSize).toHaveValue("100");
    fireEvent.change(jobSize, { target: { value: "200" } });
    expect(onChange).toHaveBeenCalledWith({ job_size: 200 });
  });

  it("uses the schema default when the node has no value", () => {
    renderWithProviders(<FallbackParameters manifest={IMPORT} params={{}} onChange={() => undefined} />);
    const defaultSize = (IMPORT.params_schema.properties as Record<string, { default: number }>).job_size?.default;
    expect(screen.getByLabelText("Job Size")).toHaveValue(String(defaultSize));
  });

  it.each([
    ["en", "This block has no parameters."],
    ["pt", "Este bloco não tem parâmetros."],
  ] as const)("says so when the block has no parameters in %s", (language, text) => {
    const empty: PipelineBlockType = { ...IMPORT, params_schema: {} };
    renderWithProviders(<FallbackParameters manifest={empty} params={{}} onChange={() => undefined} />, { language });
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});

import { describe, expect, it } from "vitest";
import { calculateAgentReadiness } from "./readiness";
import type {
  ToolBlockConfig,
  ToolParamDef,
  ToolVerifyEntry,
} from "./toolBlocks";

const validParam = (overrides: Partial<ToolParamDef> = {}): ToolParamDef => ({
  name: "query",
  binds: "query",
  type: "string",
  required: true,
  description: "A useful parameter description",
  testValue: "example",
  ...overrides,
});

const validVerify = (
  overrides: Partial<ToolVerifyEntry> = {},
): ToolVerifyEntry => ({
  filePath: "/verification.void",
  sectionLabel: "",
  role: "happy-path",
  ...overrides,
});

const validTool = (
  overrides: Partial<ToolBlockConfig> = {},
): ToolBlockConfig => ({
  name: "search",
  description: "Searches records using the supplied query parameter.",
  annotations: {},
  params: [],
  verifies: [validVerify()],
  enabled: true,
  requestSectionLabel: "",
  ...overrides,
});

describe("calculateAgentReadiness", () => {
  it("returns zero when the tool is null", () => {
    expect(calculateAgentReadiness(null)).toEqual({
      score: 0,
      suggestion: null,
    });
  });

  it("scores a complete tool at 100 when its request was found", () => {
    expect(calculateAgentReadiness(validTool(), [], true)).toEqual({
      score: 100,
      suggestion: null,
    });
  });

  it("does not award request or empty-parameter points when no request was found", () => {
    const result = calculateAgentReadiness(
      validTool({ requestSectionLabel: undefined }),
      [],
      false,
    );

    expect(result.score).toBe(60);
    expect(result.suggestion).toBe("There is no request in this section.");
  });

  it("flags a parameter binding that is absent from the found request", () => {
    const result = calculateAgentReadiness(
      validTool({ params: [validParam({ binds: "missing" })] }),
      ["query"],
      true,
    );

    expect(result.score).toBe(94);
    expect(result.suggestion).toBe('Binding "{{missing}}" is not in the request.');
  });

  it("flags duplicate parameter names, ignoring case", () => {
    const result = calculateAgentReadiness(
      validTool({
        params: [
          validParam({ name: "query", binds: "first" }),
          validParam({ name: "QUERY", binds: "second" }),
        ],
      }),
      ["first", "second"],
      true,
    );

    expect(result.score).toBe(97);
    expect(result.suggestion).toContain("More than one parameter uses the name");
  });

  it("keeps total readiness at or below 100 with four params and one token", () => {
    const result = calculateAgentReadiness(
      validTool({
        params: [
          validParam({ name: "first", binds: "query" }),
          validParam({ name: "second", binds: "other-1" }),
          validParam({ name: "third", binds: "other-2" }),
          validParam({ name: "fourth", binds: "other-3" }),
        ],
      }),
      ["query"],
      true,
    );

    expect(result.score).toBeLessThanOrEqual(100);
  });

  it("does not award verification points when its target is unset", () => {
    const result = calculateAgentReadiness(
      validTool({
        verifies: [
          validVerify({ filePath: "", sectionLabel: "__unset__" }),
        ],
      }),
      [],
      true,
    );

    expect(result.score).toBe(80);
    expect(result.suggestion).toBe("Select a verification file or section.");
  });

  it("suggests adding a verification when none are configured", () => {
    const result = calculateAgentReadiness(
      validTool({ verifies: [] }),
      [],
      true,
    );

    expect(result.score).toBe(80);
    expect(result.suggestion).toBe("Add at least one verification request.");
  });
});
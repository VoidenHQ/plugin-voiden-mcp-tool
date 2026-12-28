import type { ToolBlockConfig } from "./toolBlocks";
import type { VerifyTargetCheck } from "../nodes/ToolNode";

const UNSET_SECTION = "__unset__";
const TOOL_NAME_REGEX = /^[A-Za-z0-9_.-]{1,128}$/;

type AgentReadinessResult = {
  score: number;
  suggestion: string | null;
};

export function calculateAgentReadiness(
  tool: ToolBlockConfig | null,
  tokens: string[] = [],
  hasRequestInSelectedSection: boolean = false,
  verifyChecks: (VerifyTargetCheck | null)[] = []
): AgentReadinessResult {
  if (!tool) {
    return { score: 0, suggestion: null };
  }

  let score = 0;
  let suggestion: string | null = null;

  // Tool name
  const validName =
    typeof tool.name === "string" &&
    TOOL_NAME_REGEX.test(tool.name);

  if (validName) {
    score += 20;
  } else {
    suggestion ??= "Enter a valid MCP tool name (1–128 characters; letters, numbers, _, ., or -).";
  }

  // Tool description
  const validDescription =
    typeof tool.description === "string" &&
    tool.description.trim().length >= 30;

  if (validDescription) {
    score += 20;
  } else {
    suggestion ??= "Description should have at least 30 characters.";
  }

  if (hasRequestInSelectedSection) {
    score += 20;
  } else if (
    tool.requestSectionLabel === undefined &&
    tool.requestFilePath === undefined
  ) {
    suggestion ??= "There is no request in this section.";
  } else if (
    tool.requestFilePath === undefined &&
    tool.requestSectionLabel?.trim() === ""
  ) {
    suggestion ??= "No request was found in the unlabeled first section of this file.";
  } else {
    suggestion ??= "No request was found in the selected section or file.";
  }
  // Annotation consistency
  if (
    tool.annotations?.readOnlyHint &&
    tool.annotations?.destructiveHint
  ) {
    suggestion ??= "Read-only and Destructive conflict. Choose only one.";
  }

  // Parameters
  const params = tool.params;

  // A placeholder without a parameter is valid: that is how a value the environment fills in
  // (base URL, API key) stays hidden from the agent. So it costs no points, only a hint.
  let parameterHint: string | null = null;

  if (!params || params.length === 0) {
    if (hasRequestInSelectedSection) {
      score += 20;
      const token = tokens.find((t) => !t.startsWith("process.") && !t.startsWith("$"));
      if (token) {
        parameterHint = `If the agent should fill in {{${token}}}, add it as a parameter. Values from your environment don't need one.`;
      }
    }
  } else if (tokens.length === 0) {
    suggestion ??=
      "Parameters are defined, but no {{placeholders}} were found in the request. Add placeholders or remove the unused parameters.";
  } else {
    const seenBinds = new Set<string>();
    const seenNames = new Set<string>();

    const qualityScores = params.map((param) => {
      let quality = 0;

      const name = param.name.trim();
      const validParamName = name.length > 0;
      const normalizedName = name.toLowerCase();
      const uniqueName = !seenNames.has(normalizedName);

      if (validParamName && uniqueName) {
        quality += 25;
      } else if (!validParamName) {
        suggestion ??= "Add a parameter name.";
      } else {
        suggestion ??= `More than one parameter uses the name "${name}".`;
      }
      
      if (validParamName) {
        seenNames.add(normalizedName);
      }

      const bind = param.binds.trim();
      const validBind = bind.length > 0 && tokens.includes(bind);
      const uniqueBind = !seenBinds.has(bind);

      if (validBind && uniqueBind) {
        quality += 30;
      }

      if (!bind) {
        suggestion ??= "Add a binding for this parameter.";
      } else if (!validBind) {
        suggestion ??= `Binding "{{${bind}}}" is not in the request.`;
      } else if (!uniqueBind) {
        suggestion ??= `More than one parameter uses "{{${bind}}}".`;
      }

      if (bind) {
        seenBinds.add(bind);
      }

      const validParamDescription =
        (param.description || "").trim().length >= 15;

      if (validParamDescription) {
        quality += 25;
      } else {
        suggestion ??= "Add a useful description for this parameter.";
      }

      const validTestValue =
        (param.testValue || "").trim().length > 0;

      if (validTestValue) {
        quality += 20;
      } else {
        suggestion ??= "Add a test value for this parameter.";
      }

      return quality;
    });

    const averageQuality =
      qualityScores.reduce((sum, value) => sum + value, 0) /
      params.length;

    score += Math.floor((averageQuality / 100) * 20);
  }

  // Verification requests
  const verifies = tool.verifies;

  if (verifies.length === 0) {
    suggestion ??= "Add at least one verification request.";
  } else {
    const seenTargets = new Set<string>();

    const hasDuplicate = verifies.some((entry) => {
      if (
        entry.sectionLabel === UNSET_SECTION ||
        typeof entry.sectionLabel !== "string"
      ) {
        return false;
      }

      const targetKey = JSON.stringify([
        entry.filePath?.trim() ?? "",
        entry.sectionLabel.trim().toLowerCase(),
      ]);

      if (seenTargets.has(targetKey)) return true;

      seenTargets.add(targetKey);
      return false;
    });

    if (hasDuplicate) {
      // No verification points when duplicate targets exist.
      suggestion ??=
        "Two verification rows select the same request. Change one target.";
    } else {
      // One score per row; a row without a result yet is still being checked.
      const qualityScores = verifies.map((_, index) => {
        const check = verifyChecks[index] ?? null;

        if (check == null) {
          suggestion ??= "Checking verification requests…";
          return 0;
        }

        if (!check.valid) {
          suggestion ??= check.message;
          return 0;
        }

        return 100;
      });

      const averageQuality =
        qualityScores.reduce((sum, value) => sum + value, 0) / verifies.length;

      score += Math.floor((averageQuality / 100) * 20);
    }
  }

  return {
    score,
    suggestion: suggestion ?? parameterHint,
  };
}
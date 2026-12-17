import type { ToolBlockConfig } from "./toolBlocks";

const UNSET_SECTION = "__unset__";
const TOOL_NAME_REGEX = /^[A-Za-z0-9_.-]{1,128}$/;

function isValidSectionLabel(value: unknown): boolean {
  return typeof value === "string"
    && value !== UNSET_SECTION
    && (value === "" || value.trim().length > 0);
}

type AgentReadinessResult = {
  score: number;
  suggestion: string | null;
};

export function calculateAgentReadiness(
  tool: ToolBlockConfig | null,
  tokens: string[] = [],
  hasRequestInSelectedSection: boolean = false,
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

  if (!tokens || tokens.length === 0) {
    if (params && params.length > 0) {
      suggestion ??=
        "Parameters are defined, but no {{placeholders}} were found in the request. Add placeholders or remove the unused parameters.";
    } else if (hasRequestInSelectedSection) {
      score += 20;
    }
  } else if (params && params.length > 0) {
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
  } else {
    suggestion ??= "Add parameters for the request placeholders.";
  }

  // Verification requests
  const verifies = tool.verifies;

  if (verifies && verifies.length > 0) {
    const qualityScores = verifies.map((entry) => {
      const hasFilePath =
        typeof entry.filePath === "string" &&
        entry.filePath.trim().length > 0;

      const hasSectionLabel =
        isValidSectionLabel(entry.sectionLabel);

      const validVerification = hasFilePath || hasSectionLabel;

      if (validVerification) {
        return 100;
      }

      suggestion ??= "Select a verification file or section.";
      return 0;
    });

    const averageQuality = qualityScores.reduce((sum, value) => sum + value, 0) / verifies.length;

    score += Math.floor((averageQuality / 100) * 20);
  } else {
    suggestion ??= "Add at least one verification request.";
  }

  return {
    score,
    suggestion,
  };
}
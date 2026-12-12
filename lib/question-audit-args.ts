import { parseArgs } from "node:util";
import { isProficiencyLevel, PROFICIENCY_LEVELS } from "./constants";

function positiveInteger(flag: string, raw: string) {
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${flag} must be a positive integer.`);
  }
  return value;
}

/** Parse before loading credentials, touching audit output, or starting any AI calls. */
export function parseQuestionAuditArgs(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      all: { type: "boolean" },
      level: { type: "string" },
      limit: { type: "string" },
      concurrency: { type: "string", default: "2" },
      "delay-ms": { type: "string", default: "250" },
      "mechanical-only": { type: "boolean" },
      resume: { type: "boolean" },
      "quarantine-fails": { type: "boolean" },
    },
  });

  const level = values.level ?? null;
  if (level !== null && !isProficiencyLevel(level)) {
    throw new Error(`Invalid --level ${level}. Expected one of: ${PROFICIENCY_LEVELS.join(", ")}`);
  }
  if (!values.all && !level) {
    throw new Error("Pass --level <CEFR> or --all");
  }

  // Node turns delays beyond its signed 32-bit timer range into a 1ms wait.
  const delayMs = Number(values["delay-ms"]);
  if (!values["delay-ms"].trim() || !Number.isFinite(delayMs) || delayMs < 0 || delayMs > 2_147_483_647) {
    throw new Error("--delay-ms must be between 0 and 2147483647.");
  }

  return {
    level,
    limit: values.limit === undefined ? null : positiveInteger("--limit", values.limit),
    concurrency: positiveInteger("--concurrency", values.concurrency),
    skipAi: values["mechanical-only"] ?? false,
    resume: values.resume ?? false,
    quarantineFails: values["quarantine-fails"] ?? false,
    delayMs,
  };
}

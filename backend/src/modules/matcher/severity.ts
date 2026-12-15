import { z } from "zod";
import type { OsvRecord } from "../osv/osv-client.js";
import { cvss3BaseScore } from "./cvss.js";

/** The same groups as the database's `Severity` enum (guide §11). */
export type SeverityLevel = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "UNKNOWN";

export interface AdvisorySeverity {
  level: SeverityLevel;
  /** Where `level` came from: GitHub's reviewed label, the CVSS 3 score, or nothing (Unknown). */
  source: "github" | "cvss" | "none";
  /** The advisory's CVSS vector as published (the 3.x one if there is one, else 4.0); null if none. */
  cvssVector: string | null;
  /** The base score of the CVSS 3.x vector; null if there is none or it can't be read. */
  cvssScore: number | null;
}

/**
 * GitHub's label in `database_specific.severity`; it says MODERATE where DepGuard says MEDIUM.
 * A Map, so a label such as "constructor" doesn't find something built into every object.
 */
const LABELS = new Map<string, Exclude<SeverityLevel, "UNKNOWN">>([
  ["CRITICAL", "CRITICAL"],
  ["HIGH", "HIGH"],
  ["MODERATE", "MEDIUM"],
  ["MEDIUM", "MEDIUM"],
  ["LOW", "LOW"],
]);

const LabelSchema = z.looseObject({ database_specific: z.looseObject({ severity: z.string() }) });

/**
 * FIRST's qualitative scale for CVSS 3.1 (§5). FIRST calls 0.0 "None"; DepGuard has no such group,
 * so it goes with Low rather than Unknown: the advisory did give a severity.
 */
export function severityFromScore(score: number): Exclude<SeverityLevel, "UNKNOWN"> {
  if (score >= 9) return "CRITICAL";
  if (score >= 7) return "HIGH";
  if (score >= 4) return "MEDIUM";
  return "LOW";
}

/**
 * Tracker 10.2, decision D34. GitHub's reviewed label first (what `npm audit` shows), then the
 * score worked out from the CVSS 3.x vector, else Unknown. Never invented (D3).
 */
export function advisorySeverity(record: OsvRecord): AdvisorySeverity {
  const vector = (type: string) => record.severity?.find((entry) => entry.type === type)?.score ?? null;
  const v3 = vector("CVSS_V3");
  const cvssVector = v3 ?? vector("CVSS_V4");
  const cvssScore = v3 === null ? null : cvss3BaseScore(v3);

  const labelled = LabelSchema.safeParse(record);
  const fromLabel = labelled.success ? LABELS.get(labelled.data.database_specific.severity) : undefined;
  if (fromLabel) return { level: fromLabel, source: "github", cvssVector, cvssScore };
  if (cvssScore !== null) return { level: severityFromScore(cvssScore), source: "cvss", cvssVector, cvssScore };
  return { level: "UNKNOWN", source: "none", cvssVector, cvssScore };
}

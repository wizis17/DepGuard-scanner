/**
 * Tracker 10.2. The CVSS 3.x base score, using the formula and weights in FIRST's CVSS v3.1
 * specification (https://www.first.org/cvss/v3.1/specification-document, §7.1 and Appendix A).
 * 3.0 vectors use the same base formula. Only used when an advisory has a vector but no severity
 * label (D34). CVSS 4.0 needs a different method and is not scored here.
 */

const WEIGHTS = {
  AV: { N: 0.85, A: 0.62, L: 0.55, P: 0.2 },
  AC: { L: 0.77, H: 0.44 },
  PR: { N: 0.85, L: 0.62, H: 0.27 },
  UI: { N: 0.85, R: 0.62 },
  S: { U: 0, C: 0 },
  C: { H: 0.56, L: 0.22, N: 0 },
  I: { H: 0.56, L: 0.22, N: 0 },
  A: { H: 0.56, L: 0.22, N: 0 },
} as const;
type BaseMetric = keyof typeof WEIGHTS;

/** With a changed scope, a privilege requirement weighs differently. */
const PR_SCOPE_CHANGED = { N: 0.85, L: 0.68, H: 0.5 } as const;

/** Temporal and environmental metrics: allowed in a vector, not part of the base score. */
const OTHER_METRICS = new Set(["E", "RL", "RC", "CR", "IR", "AR", "MAV", "MAC", "MPR", "MUI", "MS", "MC", "MI", "MA"]);

const PREFIX = /^CVSS:3\.[01]\//;

/** Own keys only: `in` would also find names every object has, such as "constructor". */
const has = (table: object, key: string) => Object.hasOwn(table, key);

/** CVSS 3.1 Roundup: the smallest number with one decimal that is >= x, safe from float error. */
function roundUp(x: number) {
  const scaled = Math.round(x * 100_000);
  return scaled % 10_000 === 0 ? scaled / 100_000 : (Math.floor(scaled / 10_000) + 1) / 10;
}

/** The base score (0.0–10.0), or null when the vector isn't a complete, valid CVSS 3.0/3.1 vector. */
export function cvss3BaseScore(vector: string): number | null {
  if (!PREFIX.test(vector)) return null;

  const values = new Map<string, string>();
  for (const part of vector.replace(PREFIX, "").split("/")) {
    const [metric, value, extra] = part.split(":");
    if (!metric || !value || extra !== undefined || values.has(metric)) return null;
    if (!has(WEIGHTS, metric) && !OTHER_METRICS.has(metric)) return null;
    values.set(metric, value);
  }

  const weight = (metric: BaseMetric) => {
    const value = values.get(metric);
    const table: Record<string, number> = WEIGHTS[metric];
    return value !== undefined && has(table, value) ? table[value]! : null;
  };
  const metrics = Object.keys(WEIGHTS) as BaseMetric[];
  if (metrics.some((metric) => weight(metric) === null)) return null;

  const changed = values.get("S") === "C";
  const pr = changed ? PR_SCOPE_CHANGED[values.get("PR") as keyof typeof PR_SCOPE_CHANGED] : weight("PR")!;

  const iss = 1 - (1 - weight("C")!) * (1 - weight("I")!) * (1 - weight("A")!);
  const impact = changed ? 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02) ** 15 : 6.42 * iss;
  const exploitability = 8.22 * weight("AV")! * weight("AC")! * pr * weight("UI")!;

  if (impact <= 0) return 0;
  return roundUp(Math.min(changed ? 1.08 * (impact + exploitability) : impact + exploitability, 10));
}

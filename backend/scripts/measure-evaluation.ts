// Measures detection coverage, false positives and scan time (tracker 14.2, guide §14) against
// live OSV and the local test database, and saves a dated page and its raw data.
// Run from backend/ with `npm run eval:measure`; the database container must be running.
//   -- --runs=1        timed runs per size (default 10)
//   -- --out=<folder>  where to save (default docs/evaluation)
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, totalmem, type as osType, release } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { withEvaluationScans } from "../src/test/evaluation-scan.js";
import { isComplete, renderReport, scoreCase, summarizeTimes, totals, type CaseScore, type Measurement, type Timing } from "../src/test/evaluation-score.js";
import { loadEvaluationCases } from "../src/test/evaluation-set.js";
import { connectTestDb, testDatabaseUrl } from "../src/test/test-db.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { values } = parseArgs({ options: { runs: { type: "string", default: "10" }, out: { type: "string", default: join(root, "docs", "evaluation") } } });
const runs = Number(values.runs);
if (!Number.isInteger(runs) || runs < 1) throw new Error("--runs must be a whole number of at least 1");
const url = testDatabaseUrl();
if (!url) throw new Error("TEST_DATABASE_URL is not set. Add it to backend/.env (see .env.example), then run `npm run db:test:prepare`.");

/** Small, medium and large; each folder has a package-lock.json and a package.json. */
const SIZES = [
  { label: "`vulnerable` (small)", folder: "test-fixtures/evaluation/vulnerable" },
  { label: "`npm-sample` (Express API)", folder: "test-fixtures/npm-sample" },
  { label: "DepGuard's own backend", folder: "backend" },
];

function version() {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const changed = git("status", "--porcelain", "--", "backend/src", "backend/prisma", "backend/package-lock.json", ":!backend/src/test");
  return `${git("rev-parse", "--short", "HEAD")}${changed ? ", with uncommitted changes to the scanner" : ""}`;
}

const osv = { requests: 0, failed: 0 };
const liveOsv: typeof fetch = async (input, init) => {
  osv.requests++;
  try {
    const response = await fetch(input, init);
    if (!response.ok) osv.failed++;
    return response;
  } catch (error) {
    osv.failed++;
    throw error;
  }
};

const measuredAt = new Date();
const prisma = connectTestDb(url);
const scores: CaseScore[] = [];
const timings: Timing[] = SIZES.map(({ label }) => ({ label, packages: 0, findings: 0, first: [], repeat: [], leftOut: 0 }));
try {
  await withEvaluationScans(prisma, async (scan) => {
    for (const c of loadEvaluationCases()) {
      const score = scoreCase(c, (await scan(c, { fetch: liveOsv, useKept: false })).outcome);
      scores.push(score);
      console.log(`${totals([score]).asExpected ? "as expected" : "DIFFERENT  "}  ${c.name}`);
    }

    const files = SIZES.map(({ folder }) => ({
      lockfile: readFileSync(join(root, folder, "package-lock.json")),
      manifest: readFileSync(join(root, folder, "package.json")),
    }));
    // One scan at a time, the sizes taking turns, so a slow minute doesn't hit only one of them.
    for (let run = 1; run <= runs; run++) {
      for (const [i, timing] of timings.entries()) {
        for (const kind of ["first", "repeat"] as const) {
          const { ms, outcome } = await scan(files[i]!, { fetch: liveOsv, useKept: kind === "repeat" });
          if ("rejected" in outcome || outcome.status === "FAILED") throw new Error(`${timing.label} couldn't be scanned`);
          if (outcome.unchecked.length > 0) {
            timing.leftOut++;
            continue;
          }
          timing[kind].push(Math.round(ms));
          timing.packages = outcome.packages;
          timing.findings = outcome.findings.length;
        }
      }
      console.log(`timed run ${run} of ${runs} done`);
    }
  });
} finally {
  await prisma.$disconnect();
}

const measurement: Measurement = {
  measuredAt: measuredAt.toISOString(),
  commit: version(),
  machine: `${cpus()[0]?.model.trim()}, ${Math.round(totalmem() / 1024 ** 3)} GB memory, ${osType()} ${release()}, Node ${process.version}`,
  runsPerSize: runs,
  osv,
  scores,
  timings,
};

// An earlier result is evidence: a second run on the same day gets its own number.
mkdirSync(values.out, { recursive: true });
const day = `measurement-${measurement.measuredAt.slice(0, 10)}`;
let name = day;
for (let n = 2; existsSync(join(values.out, `${name}.md`)) || existsSync(join(values.out, `${name}.json`)); n++) name = `${day}-${n}`;
writeFileSync(join(values.out, `${name}.json`), `${JSON.stringify(measurement, null, 2)}\n`);
writeFileSync(join(values.out, `${name}.md`), renderReport(measurement));

const sum = totals(scores);
console.log(`\nFound ${sum.found} of ${sum.expected}; ${sum.unexpected} not expected; ${sum.wronglyReported} of ${sum.mustNotReport} wrongly reported; ${sum.refused} of ${sum.toRefuse} broken files refused.`);
for (const t of timings) console.log(t.label, { packages: t.packages, first: summarizeTimes(t.first), repeat: summarizeTimes(t.repeat) });
console.log(`Saved ${join(values.out, `${name}.md`)}`);
if (!isComplete(measurement)) console.log("INCOMPLETE: OSV didn't answer for every package. Run it again later.");
else if (!sum.asExpected) console.log("Something differs from the expected answers: see the page. Open the advisory before changing anything.");
process.exitCode = isComplete(measurement) && sum.asExpected ? 0 : 1;

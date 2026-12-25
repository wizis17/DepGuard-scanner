import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "../generated/prisma/client.js";
import { withEvaluationScans } from "./evaluation-scan.js";
import { scoreCase, totals } from "./evaluation-score.js";
import { loadEvaluationCases, savedOsvFetch } from "./evaluation-set.js";
import { connectTestDb, testDatabaseUrl } from "./test-db.js";

const url = testDatabaseUrl();
const cases = loadEvaluationCases();
const vulnerable = cases.find((c) => c.name === "vulnerable")!;

/** OSV's saved answers, counting the advisory records that are asked for. */
function countingFetch() {
  const saved = savedOsvFetch();
  const count = { records: 0 };
  const fetch: typeof globalThis.fetch = (input, init) => {
    if (String(input).includes("/v1/vulns/")) count.records++;
    return saved(input, init);
  };
  return { fetch, count };
}

describe.skipIf(!url)("evaluation scans (tracker 14.2, real database)", () => {
  let prisma: PrismaClient;
  beforeAll(() => {
    prisma = connectTestDb(url!);
  });
  afterAll(() => prisma?.$disconnect());

  const evaluationUsers = () => prisma.user.count({ where: { email: { startsWith: "evaluation-" } } });

  it("all ten projects get full marks through the real database", async () => {
    const scores = await withEvaluationScans(prisma, async (scan) => {
      const done = [];
      for (const c of cases) done.push(scoreCase(c, (await scan(c, { fetch: savedOsvFetch(), useKept: false })).outcome));
      return done;
    });

    expect(scores.flatMap((s) => [...s.missed, ...s.unexpected, ...s.differences])).toEqual([]);
    expect(totals(scores)).toMatchObject({ expected: 16, found: 16, mustNotReport: 7, wronglyReported: 0, toRefuse: 2, refused: 2, complete: true, asExpected: true });
  });

  it("a package without an answer is not measured", async () => {
    const { outcome } = await withEvaluationScans(prisma, (scan) => scan(vulnerable, { fetch: savedOsvFetch("minimist@1.2.5"), useKept: false }));

    expect(scoreCase(vulnerable, outcome)).toMatchObject({ missed: [], notMeasured: expect.arrayContaining(["minimist@1.2.5"]) });
  });

  it("a first scan fetches the advisory records, a repeat scan uses the kept ones", async () => {
    const { fetch, count } = countingFetch();
    const seen = await withEvaluationScans(prisma, async (scan) => {
      const after = [];
      for (const useKept of [false, false, true]) {
        const { ms } = await scan(vulnerable, { fetch, useKept });
        expect(ms).toBeGreaterThan(0);
        after.push(count.records);
      }
      return after;
    });

    expect(seen[0]).toBeGreaterThan(0);
    expect(seen[1]).toBe(seen[0]! * 2);
    expect(seen[2]).toBe(seen[1]);
  });

  it("removes its account, scans and advisories, also after an error", async () => {
    const before = { users: await evaluationUsers(), advisories: await prisma.vulnerability.count({ where: { osvId: "GHSA-grv7-fg5c-xmjg" } }) };

    await expect(
      withEvaluationScans(prisma, async (scan) => {
        await scan(vulnerable, { fetch: savedOsvFetch(), useKept: false });
        expect(await evaluationUsers()).toBe(before.users + 1);
        throw new Error("stopped halfway");
      }),
    ).rejects.toThrow("stopped halfway");

    expect(await evaluationUsers()).toBe(before.users);
    expect(await prisma.vulnerability.count({ where: { osvId: "GHSA-grv7-fg5c-xmjg" } })).toBe(before.advisories);
  });
});

import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../generated/prisma/client.js";
import { createAdvisoryCache } from "../modules/osv/advisory-cache.js";
import type { AdvisoryStore } from "../modules/osv/advisory-store.js";
import { createOsvClient } from "../modules/osv/osv-client.js";
import { createPrismaAdvisoryStore } from "../modules/osv/prisma-advisory-store.js";
import { createPrismaProjectStore } from "../modules/projects/prisma-project-store.js";
import { readScanFiles } from "../modules/scan-files/read-scan-files.js";
import { createPrismaScanRunStore } from "../modules/scans/prisma-scan-run-store.js";
import { createScanRunner } from "../modules/scans/scan-runner.js";
import type { ScanOutcome } from "./evaluation-score.js";

export type EvaluationScan = (
  files: { lockfile: Buffer; manifest?: Buffer },
  options: {
    fetch: typeof globalThis.fetch;
    /** false: every advisory record is fetched, as in a first scan. true: the kept copies are used. */
    useKept: boolean;
  },
) => Promise<{ ms: number; outcome: ScanOutcome }>;

/**
 * Scans through the same code and database stores as an upload, without HTTP (tracker 14.2).
 * Everything belongs to a throwaway account; it and the advisories it added are removed at the
 * end, also after an error. Only for a test database (`testDatabaseUrl`).
 */
export async function withEvaluationScans<T>(prisma: PrismaClient, work: (scan: EvaluationScan) => Promise<T>): Promise<T> {
  const projects = createPrismaProjectStore(prisma);
  const kept = createPrismaAdvisoryStore(prisma);
  const before = new Set((await prisma.vulnerability.findMany({ select: { osvId: true } })).map((v) => v.osvId));
  const added = new Set<string>();

  const { id: userId } = await prisma.user.create({
    data: { name: "evaluation", email: `evaluation-${randomUUID()}@example.test`, passwordHash: "not-a-real-hash" },
  });

  const scan: EvaluationScan = async ({ lockfile, manifest }, { fetch, useKept }) => {
    const { id: projectId } = await projects.create(userId, { name: "evaluation", description: null });
    const advisories: AdvisoryStore = {
      findMany: async (ids) => (useKept ? kept.findMany(ids) : []),
      save: async (record) => {
        if (!before.has(record.id)) added.add(record.id);
        await kept.save(record);
      },
    };
    const osv = createOsvClient({ fetch });
    const errors: unknown[] = [];
    const runner = createScanRunner({
      store: createPrismaScanRunStore(prisma),
      osv,
      advisories: createAdvisoryCache({ osv, store: advisories }),
      logError: (error) => errors.push(error),
    });

    const start = performance.now();
    const read = readScanFiles(
      { originalname: "package-lock.json", buffer: lockfile },
      manifest && { originalname: "package.json", buffer: manifest },
    );
    if (!read.ok) return { ms: performance.now() - start, outcome: { rejected: read.problems } };
    const { dependencies, skipped } = read.parsed;
    const saved = await projects.addScan(projectId, userId, {
      sourceFileName: "package-lock.json",
      dependencies,
      skipped,
      warnings: read.warnings,
    });
    if (!saved) throw new Error("The evaluation project is gone");
    await runner.run(saved.id);
    const ms = performance.now() - start;
    if (errors.length > 0) throw errors[0];

    const row = await prisma.scan.findUniqueOrThrow({
      where: { id: saved.id },
      select: {
        status: true,
        dependencies: { select: { packageName: true, version: true, uncheckedReason: true } },
        findings: {
          select: {
            affectedRange: true,
            fixedVersion: true,
            dependency: { select: { packageName: true, version: true } },
            vulnerability: { select: { osvId: true, severity: true, publishedAt: true } },
          },
        },
      },
    });
    return {
      ms,
      outcome: {
        packages: row.dependencies.length,
        status: row.status,
        findings: row.findings.map(({ affectedRange, fixedVersion, dependency, vulnerability }) => ({
          package: dependency.packageName,
          version: dependency.version,
          advisory: vulnerability.osvId,
          severity: vulnerability.severity,
          fixedVersion,
          confirmed: affectedRange !== null,
          published: vulnerability.publishedAt?.toISOString().slice(0, 10) ?? null,
        })),
        unchecked: row.dependencies.filter((d) => d.uncheckedReason !== null).map((d) => `${d.packageName}@${d.version}`),
      },
    };
  };

  try {
    return await work(scan);
  } finally {
    await prisma.user.delete({ where: { id: userId } }); // its projects, scans and findings go with it
    // Not one that another test's scan points at by now.
    await prisma.vulnerability.deleteMany({ where: { osvId: { in: [...added] }, findings: { none: {} } } });
  }
}

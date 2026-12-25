import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { requireAuth } from "../auth/require-auth.js";
import type { SessionTokens } from "../auth/token.js";
import type { OwnershipStore } from "../ownership/ownership-store.js";
import { requireOwner } from "../ownership/require-owner.js";
import { compareScans } from "../history/compare-scans.js";
import type { HistoryStore } from "../history/history-store.js";
import { isFinished } from "../history/scan-history.js";
import { reportContent } from "../reports/report-content.js";
import { buildCsv } from "../reports/report-csv.js";
import { renderPdf } from "../reports/report-pdf.js";
import { reportFilename } from "../reports/report-text.js";
import type { ScanLimit } from "./scan-limit.js";
import { SEVERITIES, type ScanStore, type Severity } from "./scan-store.js";

export interface ScansOptions {
  store: ScanStore;
  ownership: OwnershipStore;
  history: HistoryStore;
  /** Starts a queued scan in the background (D36); the same function the upload uses. */
  startScan: (scanId: string) => void;
  /** Reports each user may download per minute (D47); a PDF of a big scan takes CPU time. Default 20. */
  reportLimit?: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NEEDS_OTHER_SCAN = { field: "with", message: "Choose another scan of this project to compare with." };
const STILL_RUNNING = "This scan hasn't finished yet. Wait for it to end, then scan again.";
const BAD_FORMAT = { field: "format", message: "Use csv or pdf." };
const TOO_MANY_REPORTS = "Too many reports in a short time. Wait a minute and try again.";
const NO_REPORT_YET = "The report is available once the scan has finished (completed or partial).";
const BAD_SEVERITY = { field: "severity", message: "Use CRITICAL, HIGH, MEDIUM, LOW or UNKNOWN, separated by commas." };

/** `?severity=high,critical` → the groups asked for; undefined when not given; null when it can't be read. */
function readSeverities(value: unknown): Severity[] | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== "string") return null; // given twice: ?severity=A&severity=B
  const asked = value.split(",").map((part) => part.trim().toUpperCase());
  return asked.every((s): s is Severity => (SEVERITIES as readonly string[]).includes(s)) ? asked : null;
}

/** Guide §15 scan endpoints. Every route needs a session and ownership of :scanId. */
export function createScansRouter(
  { store, ownership, history, startScan, reportLimit = 20, scanLimit }: ScansOptions & { scanLimit: ScanLimit },
  tokens: SessionTokens,
) {
  const router = Router();
  router.use(requireAuth(tokens));
  const owned = requireOwner(ownership, "scan", "scanId");

  // Tracker 12.1: the results page reads the scan's totals here, and polls it while the scan runs.
  router.get("/:scanId", owned, async (req, res) => {
    const scan = await store.getScan(req.params.scanId as string, res.locals.userId!);
    if (!scan) return void res.status(404).json({ error: "Not found" }); // deleted since the check
    res.json({ scan });
  });

  // Tracker 12.4 (D39): "Scan again" re-checks the scan's saved packages against today's OSV data.
  router.post("/:scanId/rescan", owned, scanLimit.count, async (req, res) => {
    const result = await store.rescan(req.params.scanId as string, res.locals.userId!);
    if (!result) return void res.status(404).json({ error: "Not found" }); // deleted since the check
    if (!result.ok) return void res.status(409).json({ error: STILL_RUNNING });
    res.status(202).json({ scan: result.scan });
    // After the 202 is on its way: the browser follows the new scan's status on its page.
    startScan(result.scan.id);
  });

  router.get("/:scanId/findings", owned, async (req, res) => {
    const severities = readSeverities(req.query.severity);
    if (severities === null) return void res.status(400).json({ error: "Invalid input", details: [BAD_SEVERITY] });
    const findings = await store.listFindings(req.params.scanId as string, res.locals.userId!, severities);
    if (!findings) return void res.status(404).json({ error: "Not found" });
    res.json({ findings });
  });

  router.get("/:scanId/dependencies", owned, async (req, res) => {
    const dependencies = await store.listDependencies(req.params.scanId as string, res.locals.userId!);
    if (!dependencies) return void res.status(404).json({ error: "Not found" }); // deleted since the check
    res.json({ dependencies });
  });

  // Tracker 13.2 (D47): the scan as a CSV or PDF file, built on request; nothing is stored.
  // Per signed-in user (after requireAuth), checked before any database work.
  const reportLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: reportLimit,
    keyGenerator: (_req, res) => res.locals.userId as string,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: TOO_MANY_REPORTS },
  });
  router.get("/:scanId/report", reportLimiter, owned, async (req, res) => {
    const format = req.query.format;
    if (format !== "csv" && format !== "pdf") return void res.status(400).json({ error: "Invalid input", details: [BAD_FORMAT] });
    const report = await store.getReport(req.params.scanId as string, res.locals.userId!);
    if (!report) return void res.status(404).json({ error: "Not found" }); // deleted since the check
    if (!isFinished(report.scan.status)) return void res.status(409).json({ error: NO_REPORT_YET });
    const body = format === "csv" ? buildCsv(report) : await renderPdf(reportContent(report));
    res
      .status(200)
      .type(format === "csv" ? "text/csv; charset=utf-8" : "application/pdf")
      .set("Cache-Control", "no-store")
      .set("Content-Disposition", `attachment; filename="${reportFilename(report.scan.projectName, report.scan.createdAt, format)}"`)
      .send(body);
  });

  // Tracker 11.2: new and resolved findings between two finished scans of the same project (D37).
  router.get("/:scanId/compare", owned, async (req, res) => {
    const scanId = req.params.scanId as string;
    const other = req.query.with;
    if (typeof other !== "string" || !UUID.test(other) || other.toLowerCase() === scanId.toLowerCase()) {
      return void res.status(400).json({ error: "Invalid input", details: [NEEDS_OTHER_SCAN] });
    }
    // The other scan must be the user's AND in the same project; anything else is the same 404 (guide D5).
    const pair = await history.pair(scanId, other, res.locals.userId!);
    if (!pair) return void res.status(404).json({ error: "Not found" });
    if (!isFinished(pair.current.status) || !isFinished(pair.base.status)) {
      return void res.status(409).json({ error: "Both scans must have finished (completed or partial) to compare them." });
    }
    const about = ({ id, status, sourceFileName, createdAt }: typeof pair.current) => ({ id, status, sourceFileName, createdAt });
    res.json({ scan: about(pair.current), base: about(pair.base), ...compareScans(pair.current.snapshot, pair.base.snapshot) });
  });

  return router;
}

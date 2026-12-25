import type { RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";

const TOO_MANY_SCANS = { error: "You've started too many scans in the last hour. Try again later." };

export interface ScanLimit {
  /** For a route that starts a scan: counts it, unless the answer turns out to be an error. */
  count: RequestHandler;
  /** For a step before a scan: refuses once the scans are used up, and counts nothing. */
  check: RequestHandler;
}

/**
 * How many scans each person may start in an hour (D56). A scan reads a file of up to 5 MB, asks OSV
 * about every package and saves the answer, so one person must not be able to queue them without end.
 * One count for every way to start a scan: upload, GitHub and "Scan again". Both go after requireAuth.
 */
export function createScanLimit(limit: number): ScanLimit {
  const count = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit,
    skipFailedRequests: true,
    keyGenerator: (_req, res) => res.locals.userId as string,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: TOO_MANY_SCANS,
  });
  const check: RequestHandler = async (_req, res, next) => {
    const used = await count.getKey(res.locals.userId!);
    if (used && used.totalHits >= limit) return void res.status(429).json(TOO_MANY_SCANS);
    next();
  };
  return { count, check };
}

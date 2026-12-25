import type { FieldError } from './auth'

export type ScanStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'PARTIAL' | 'FAILED'

export interface Project {
  id: string
  name: string
  description: string | null
  createdAt: string
  updatedAt: string
  /** When the newest scan started; null if never scanned. */
  lastScanAt: string | null
  /** The repo the newest scan was read from (tracker 13.5); null for an upload or no scan. */
  linkedRepo: LinkedRepo | null
}

/** Where "Scan now" reads the lockfile again: "owner/name", the branch and the lockfile's path. */
export interface LinkedRepo {
  repo: string
  ref: string
  path: string
}

export interface ScanSummary {
  id: string
  status: ScanStatus
  sourceFileName: string
  createdAt: string
  completedAt: string | null
  /** Advisories found by the scan run (D36); 0 until it finishes. */
  findingCount: number
  /** Where a GitHub import came from (tracker 13.4); null for an upload. */
  source: ScanSource | null
}

/** A GitHub import's repo ("owner/name"), branch and full commit SHA. */
export interface ScanSource {
  repo: string
  ref: string
  commit: string
}

export interface ProjectDetail extends Project {
  /** Newest first. */
  scans: ScanSummary[]
}

export interface ProjectInput {
  name: string
  description: string
}

/** Why a request did not work (status codes from guide §15). */
export type ApiFailure =
  | { kind: 'invalid'; details: FieldError[] } // 400
  | { kind: 'signed-out' } // 401: the session expired or was never there
  | { kind: 'not-found' } // 404: missing, or someone else's (the API doesn't say which)
  | { kind: 'conflict' } // 409: the thing isn't in a state that allows this (e.g. a scan that is still running)
  | { kind: 'too-many' } // 429: this person's hourly scans (D56) or reports a minute are used up
  | { kind: 'unavailable' } // network error or anything else

/** The backend's text for a used-up scan limit (scan-limit.ts), for the pages that write their own messages. */
export const TOO_MANY_SCANS = "You've started too many scans in the last hour. Try again later."

export type ApiResult<T> = { ok: true; value: T } | ({ ok: false } & ApiFailure)

async function request<T>(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit | undefined,
  pick: (body: Record<string, unknown>) => T,
): Promise<ApiResult<T>> {
  let response: Response
  try {
    response = await fetchImpl(url, init)
  } catch {
    return { ok: false, kind: 'unavailable' }
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (response.ok) return { ok: true, value: pick(body) }
  switch (response.status) {
    case 400:
    case 413: // file too large: same shape, the details say which file
      return { ok: false, kind: 'invalid', details: (body.details as FieldError[] | undefined) ?? [] }
    case 401:
      return { ok: false, kind: 'signed-out' }
    case 404:
      return { ok: false, kind: 'not-found' }
    case 409:
      return { ok: false, kind: 'conflict' }
    case 429:
      return { ok: false, kind: 'too-many' }
    default:
      return { ok: false, kind: 'unavailable' }
  }
}

const sendJson = (method: string, body: object): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

// Ids come from the URL; encoding keeps a crafted id from changing the request path.
const projectUrl = (id: string) => `/api/projects/${encodeURIComponent(id)}`

export function listProjects(fetchImpl: typeof fetch = fetch) {
  return request(fetchImpl, '/api/projects', undefined, (body) => body.projects as Project[])
}

export function createProject(input: ProjectInput, fetchImpl: typeof fetch = fetch) {
  return request(fetchImpl, '/api/projects', sendJson('POST', input), (body) => body.project as Project)
}

export function getProject(id: string, fetchImpl: typeof fetch = fetch) {
  return request(fetchImpl, projectUrl(id), undefined, (body) => body.project as ProjectDetail)
}

export function updateProject(id: string, changes: Partial<ProjectInput>, fetchImpl: typeof fetch = fetch) {
  return request(fetchImpl, projectUrl(id), sendJson('PATCH', changes), (body) => body.project as Project)
}

export interface ScanFiles {
  lockfile: File
  manifest: File | null
}

/** Something about the uploaded files that doesn't stop the scan (tracker 8.2). */
export interface ScanWarning {
  /** The package it is about; null when it is about the files themselves. */
  package: string | null
  message: string
}

export interface QueuedScan {
  scan: ScanSummary
  /** E.g. package.json no longer matches the lockfile. Empty when all is well. */
  warnings: ScanWarning[]
}

/** Uploads package-lock.json (and package.json if given); 202 means the scan is queued. */
export function startScan(projectId: string, { lockfile, manifest }: ScanFiles, fetchImpl: typeof fetch = fetch) {
  const form = new FormData()
  form.append('lockfile', lockfile)
  if (manifest) form.append('manifest', manifest)
  // No Content-Type: the browser adds multipart/form-data with the boundary.
  return request(fetchImpl, `${projectUrl(projectId)}/scans`, { method: 'POST', body: form }, (body): QueuedScan => ({
    scan: body.scan as ScanSummary,
    warnings: Array.isArray(body.warnings) ? (body.warnings as ScanWarning[]) : [],
  }))
}

export function deleteProject(id: string, fetchImpl: typeof fetch = fetch) {
  return request(fetchImpl, projectUrl(id), { method: 'DELETE' }, () => null)
}

/** The database's severity groups (guide §11). */
export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN'

/** One row of the scan history table (tracker 11.2, wireframe 8). */
export interface HistoryRow extends Omit<ScanSummary, 'findingCount'> {
  findingCount: number
  packageCount: number
  /** Packages OSV gave no usable answer for. */
  uncheckedCount: number
  /** The finished scan this one is compared with; null for the first finished scan and unfinished ones. */
  previousScanId: string | null
  sincePrevious: { new: number; resolved: number; notChecked: number } | null
}

/** Why a finding is in one scan and not the other (see the backend's compare-scans.ts). */
export type ChangeReason = 'added' | 'removed' | 'version-changed' | 'same-version' | 'not-checked-before' | 'not-checked-now'

export interface ChangedFinding {
  packageName: string
  osvId: string
  severity: Severity
  summary: string | null
  /** Versions of the package with this finding, in the scan that has it. */
  versions: string[]
  /** Versions of the package in the other scan; empty if it isn't there. */
  otherVersions: string[]
  reason: ChangeReason
}

export interface ComparedScanInfo {
  id: string
  status: ScanStatus
  sourceFileName: string
  createdAt: string
}

export interface ScanComparison {
  scan: ComparedScanInfo
  base: ComparedScanInfo
  new: ChangedFinding[]
  resolved: ChangedFinding[]
  /** In the earlier scan, but the newer one couldn't check the package: never counted as resolved. */
  notChecked: ChangedFinding[]
  unchanged: number
}

export function getHistory(projectId: string, fetchImpl: typeof fetch = fetch) {
  return request(fetchImpl, `${projectUrl(projectId)}/history`, undefined, (body) => body.scans as HistoryRow[])
}

/** New and resolved findings of `scanId` compared with the earlier `withScanId` (same project). */
export function compareScans(scanId: string, withScanId: string, fetchImpl: typeof fetch = fetch) {
  const url = `/api/scans/${encodeURIComponent(scanId)}/compare?with=${encodeURIComponent(withScanId)}`
  return request(fetchImpl, url, undefined, (body) => body as unknown as ScanComparison)
}

/** A scan with its totals, for the results page (tracker 12.1). */
export interface ScanDetail {
  id: string
  projectId: string
  projectName: string
  status: ScanStatus
  sourceFileName: string
  source: ScanSource | null
  createdAt: string
  completedAt: string | null
  /** Safe to show; set only when the scan failed. */
  errorMessage: string | null
  packages: { total: number; direct: number; unchecked: number; skipped: number }
  severityCounts: Record<Severity, number>
  findingCount: number
}

/** One finding with its package and advisory (most severe first from the API). */
export interface Finding {
  id: string
  severity: Severity
  packageName: string
  version: string
  isDirect: boolean
  isDev: boolean
  path: string | null
  osvId: string
  summary: string | null
  affectedRange: string | null
  /** null: the advisory gives no fix ("Not provided"). */
  fixedVersion: string | null
  /** Package names on the shortest way in, ending with this one; null if the scan recorded no paths (D40). */
  via: string[] | null
}

/** One step of "how it gets into your project". */
export type PathStep =
  | { kind: 'project' }
  | { kind: 'folder'; folder: string }
  | { kind: 'package'; name: string; version: string | null }

/** Everything the finding panel shows (tracker 12.2). */
export interface FindingDetail extends Finding {
  scanId: string
  aliases: string[]
  severitySource: 'github' | 'cvss' | 'none'
  cvssScore: number | null
  cvssVector: string | null
  advisoryUrl: string
  references: { type: string; url: string }[]
  paths: PathStep[][]
  morePaths: boolean
  pathsRecorded: boolean
  remediation: Remediation
}

/**
 * The suggested fix (tracker 13.1, D46), worked out by the backend. A null command means a part of
 * it failed npm's naming rules, so only the fixed version is shown.
 */
export type Remediation =
  | { kind: 'upgrade'; packageName: string; fixedVersion: string; command: string | null }
  | { kind: 'override'; packageName: string; fixedVersion: string; parent: string | null; override: string | null; command: string | null }
  | { kind: 'none' }

const scanUrl = (id: string) => `/api/scans/${encodeURIComponent(id)}`

export function getScan(scanId: string, fetchImpl: typeof fetch = fetch) {
  return request(fetchImpl, scanUrl(scanId), undefined, (body) => body.scan as ScanDetail)
}

/** "Scan again" (D39): queues a new scan of the saved packages of `scanId`; the new scan is in the answer. */
export function rescan(scanId: string, fetchImpl: typeof fetch = fetch) {
  return request(fetchImpl, `${scanUrl(scanId)}/rescan`, { method: 'POST' }, (body) => body.scan as ScanSummary)
}

export function listFindings(scanId: string, fetchImpl: typeof fetch = fetch) {
  return request(fetchImpl, `${scanUrl(scanId)}/findings`, undefined, (body) => body.findings as Finding[])
}

export type ReportFormat = 'csv' | 'pdf'

/** `attachment; filename="depguard-shop-api-2026-12-01.pdf"` → the file name; the backend only uses a-z, 0-9, dashes and dots. */
const FILENAME = /filename="([^"]+)"/

/**
 * Tracker 13.2: the scan's report as a file. Read as bytes, not JSON, so it can't go through
 * `request`; a failure is told apart the same way.
 */
export async function downloadReport(
  scanId: string,
  format: ReportFormat,
  fetchImpl: typeof fetch = fetch,
): Promise<ApiResult<{ blob: Blob; filename: string }>> {
  try {
    const response = await fetchImpl(`${scanUrl(scanId)}/report?format=${format}`, undefined)
    if (!response.ok) {
      const kind = ({ 401: 'signed-out', 404: 'not-found', 409: 'conflict', 429: 'too-many' } as const)[response.status as 401 | 404 | 409 | 429] ?? 'unavailable'
      return { ok: false, kind }
    }
    const filename = FILENAME.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ?? `depguard-report.${format}`
    // Inside the try: the connection can also drop while the file itself comes in.
    return { ok: true, value: { blob: await response.blob(), filename } }
  } catch {
    return { ok: false, kind: 'unavailable' }
  }
}

export function getFinding(findingId: string, fetchImpl: typeof fetch = fetch) {
  return request(fetchImpl, `/api/findings/${encodeURIComponent(findingId)}`, undefined, (body) => body.finding as FindingDetail)
}

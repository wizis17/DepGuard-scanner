import type { Finding, FindingDetail, ScanDetail } from '../api/projects'
import data from './sample-report.data.json'

export interface SampleReport {
  /** Where the data comes from, for whoever regenerates it. */
  about: string
  scan: ScanDetail
  findings: Finding[]
  /** Finding panel data by finding id. */
  details: Record<string, FindingDetail>
}

/**
 * Tracker 12.3. A real DepGuard scan of test-fixtures/npm-sample (an older Express API), stored
 * with the page so the landing page and /sample work without an account or a backend. Every id,
 * severity and fixed version came from OSV through DepGuard's own scan (wireframe 1 asks for
 * the sample to be checked against OSV, not made up).
 */
export const sampleReport = data as SampleReport

/** The panel's data source for /sample: the stored details, no API call. */
export async function sampleFinding(findingId: string) {
  const finding = Object.hasOwn(sampleReport.details, findingId) ? sampleReport.details[findingId] : undefined
  return finding ? ({ ok: true, value: finding } as const) : ({ ok: false, kind: 'not-found' } as const)
}

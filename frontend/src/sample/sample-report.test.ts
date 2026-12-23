import { describe, expect, it } from 'vitest'
import { sampleReport } from './sample-report'

/** The sample is a stored real scan; these checks keep it consistent if it is ever regenerated or edited. */
describe('the stored sample report (tracker 12.3)', () => {
  const { scan, findings, details } = sampleReport

  it('has counts that match its findings', () => {
    const bySeverity = Object.fromEntries(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'UNKNOWN'].map((s) => [s, findings.filter((f) => f.severity === s).length]))
    expect(scan.severityCounts).toEqual(bySeverity)
    expect(scan.findingCount).toBe(findings.length)
    expect(scan.status).toBe('COMPLETED')
  })

  it('has details for every finding, under the same id, and no ids from a real database', () => {
    expect(Object.keys(details).sort()).toEqual(findings.map((f) => f.id).sort())
    for (const f of findings) expect(details[f.id]).toMatchObject({ id: f.id, osvId: f.osvId, packageName: f.packageName, version: f.version })
    expect(JSON.stringify(sampleReport)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/)
  })

  it('has a suggested fix for every finding, made by the same rules as the API (tracker 13.1)', () => {
    for (const d of Object.values(details)) expect(d.remediation).toBeDefined()
    const minimist = Object.values(details).find((d) => d.packageName === 'minimist')
    expect(minimist?.remediation).toMatchObject({ kind: 'override', parent: 'mkdirp' })
  })

  it('only links to the web', () => {
    for (const d of Object.values(details)) {
      expect(d.advisoryUrl).toMatch(/^https:\/\/osv\.dev\//)
      for (const ref of d.references) expect(ref.url).toMatch(/^https?:\/\//)
    }
  })
})

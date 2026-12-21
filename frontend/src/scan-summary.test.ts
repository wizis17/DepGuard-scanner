import { describe, expect, it } from 'vitest'
import type { ScanDetail } from './api/projects'
import { attentionLine } from './scan-summary'

const scan = (counts: Partial<ScanDetail['severityCounts']>, status: ScanDetail['status'] = 'COMPLETED'): ScanDetail => {
  const severityCounts = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, UNKNOWN: 0, ...counts }
  return {
    id: 's',
    projectId: 'p',
    projectName: 'shop-api',
    status,
    sourceFileName: 'package-lock.json',
    source: null,
    createdAt: '2026-12-16T00:00:00Z',
    completedAt: null,
    errorMessage: null,
    packages: { total: 10, direct: 2, unchecked: 0, skipped: 0 },
    severityCounts,
    findingCount: Object.values(severityCounts).reduce((a, b) => a + b, 0),
  }
}

describe('the summary line under a scan title (style guide v2 §7)', () => {
  it('names the critical and high findings that need attention', () => {
    expect(attentionLine(scan({ CRITICAL: 1, HIGH: 9, LOW: 2 }))).toBe('1 critical and 9 high findings need attention')
    expect(attentionLine(scan({ HIGH: 3, MEDIUM: 3 }))).toBe('3 high findings need attention')
    expect(attentionLine(scan({ CRITICAL: 1 }))).toBe('1 critical finding needs attention')
  })

  it('says when nothing is critical or high, without calling the scan clean', () => {
    expect(attentionLine(scan({ MEDIUM: 2, UNKNOWN: 1 }))).toBe('No critical or high findings')
  })

  it('only speaks of no known advisories when there are none, and is careful about partial scans', () => {
    expect(attentionLine(scan({}))).toBe('No known advisories')
    expect(attentionLine(scan({}, 'PARTIAL'))).toBe('No known advisories in the packages that could be checked')
  })
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { readNvdDetails } from './nvd-details.ts'

test('extracts NVD details and filters unsafe or unclassified links', () => {
  const result = readNvdDetails({
    affected: [{ source: 'vendor', affectedData: [{
      product: 'Sample', versions: [{ version: '1.0', lessThan: '2.0', status: 'affected', changes: [{ at: '1.5' }] }],
    }] }],
    cisaExploitAdd: '2026-01-02',
    cisaRequiredAction: 'Apply vendor guidance',
    metrics: { ssvcV203: [{ source: 'provider', ssvcData: { options: [{ exploitation: 'none' }] } }] },
    references: [
      { url: 'https://example.com/notice', tags: ['Vendor Advisory'] },
      { url: 'https://example.com/notice', tags: ['Patch'] },
      { url: 'javascript:void(0)', tags: ['Patch'] },
      { url: 'https://name@example.com/', tags: ['Patch'] },
      { url: 'https://example.com/unclassified' },
      { url: 'https://example.com/article', tags: ['Press/Media Coverage'] },
      { url: 'https://example.com/article', tags: ['Press/Media Coverage'] },
      { url: 'https://example.com/reproduction', tags: ['Press/Media Coverage', 'Patch'] },
      { url: 'https://example.com/reproduction', tags: ['Exploit'] },
      { url: 'javascript:void(0)', tags: ['Press/Media Coverage'] },
      { url: 'https://twitter.com/example/status/1', tags: ['Press/Media Coverage'] },
    ],
  }, { source: 'provider', cvssData: { privilegesRequired: 'NONE' } })

  assert.deepEqual(result.affected[0]?.versions, [{ range: '1.0 ~ 2.0 미만', status: 'affected', hasChanges: true }])
  assert.equal(result.kev.added, '2026-01-02')
  assert.equal(result.kev.action, 'Apply vendor guidance')
  assert.deepEqual(result.cvss, [{ name: '필요 권한', value: 'NONE' }])
  assert.deepEqual(result.ssvc[0]?.options, [{ key: 'exploitation', value: 'none' }])
  assert.deepEqual(result.advisories, [{ url: 'https://example.com/notice', tags: ['Vendor Advisory', 'Patch'] }])
  assert.deepEqual(result.newsArticles, ['https://example.com/article'])
})

test('keeps missing fields empty and preserves CPE version boundaries', () => {
  const result = readNvdDetails({ configurations: [{ nodes: [{ cpeMatch: [
    { vulnerable: true, criteria: 'cpe:2.3:a:vendor:sample:*:*:*:*:*:*:*:*', versionEndIncluding: '1.9' },
    { vulnerable: false, criteria: 'cpe:2.3:o:vendor:os:*:*:*:*:*:*:*:*' },
  ] }] }] }, null)

  assert.equal(result.cpe.length, 1)
  assert.equal(result.cpe[0]?.range, '1.9 이하')
  assert.equal(result.kev.added, '')
  assert.deepEqual(result.affected, [])
  assert.deepEqual(result.ssvc, [])
  assert.deepEqual(result.newsArticles, [])
})

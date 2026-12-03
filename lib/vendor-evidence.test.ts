import assert from 'node:assert/strict'
import test from 'node:test'
import { readVendorEvidence, vendorAdvisoryUrl } from './vendor-evidence.ts'

const id = 'CVE-2026-1000'
const url = `https://ubuntu.com/security/${id}`

test('restricts advisory URLs to official HTTPS paths without alternate ports or credentials', () => {
  assert.equal(vendorAdvisoryUrl(url), url)
  for (const candidate of [
    'https://ubuntu.com.evil.example/security/example',
    'https://ubuntu.com:1234/security/example',
    'https://user@ubuntu.com/security/example',
    'http://ubuntu.com/security/example',
    'https://ubuntu.com/security/example?next=https://example.com',
    'https://ubuntu.com/download/example',
  ]) assert.equal(vendorAdvisoryUrl(candidate), null)
})

test('extracts bounded CVE excerpts from official sources and disallows redirects', async () => {
  const fetched: string[] = []
  const evidence = await readVendorEvidence(id, [
    { url }, { url }, { url: 'https://example.com/advisory' },
    { url: 'https://ubuntu.com/security/unrelated' },
  ], async (request, init) => {
    fetched.push(String(request))
    assert.equal(init?.redirect, 'error')
    return new Response(
      String(request) === url ? `<script>ignored</script><h1>${id}</h1><p>Fixed test release</p>` : 'Unrelated page',
      { headers: { 'content-type': 'text/html; charset=utf-8' } },
    )
  })
  assert.deepEqual(fetched, [url, 'https://ubuntu.com/security/unrelated'])
  assert.deepEqual(evidence, [{ url, excerpt: `${id} Fixed test release` }])
})

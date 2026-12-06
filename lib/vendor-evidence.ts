const advisoryPaths = new Map([
  ['access.redhat.com', '/security/cve/'],
  ['ubuntu.com', '/security/'],
  ['msrc.microsoft.com', '/update-guide/vulnerability/'],
  ['www.oracle.com', '/security-alerts/'],
  ['www.debian.org', '/security/'],
  ['security-tracker.debian.org', '/tracker/'],
  ['httpd.apache.org', '/security/'],
])

export function vendorAdvisoryUrl(value: string) {
  const url = URL.parse(value)
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password) return null
  const path = advisoryPaths.get(url.hostname)
  if (!path || !url.pathname.startsWith(path) || url.search) return null
  return url.href
}

export async function readVendorEvidence(
  id: string,
  references: readonly { url: string }[],
  fetchPage: typeof fetch = fetch,
) {
  const urls = [...new Set(references.flatMap(({ url }) => vendorAdvisoryUrl(url) ?? []))].slice(0, 3)
  const documents = await Promise.all(urls.map(async (url) => {
    try {
      const response = await fetchPage(url, {
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
        headers: { Accept: 'text/html, text/plain' },
      })
      const contentType = response.headers.get('content-type')?.split(';')[0].trim()
      if (!response.ok || !response.body || !['text/html', 'text/plain'].includes(contentType ?? '')) {
        await response.body?.cancel()
        return null
      }
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let bytes = 0
      let html = ''
      try {
        while (bytes < 256_000) {
          const { done, value } = await reader.read()
          if (done) break
          const chunk = value.subarray(0, 256_000 - bytes)
          bytes += chunk.length
          html += decoder.decode(chunk, { stream: true })
        }
        html += decoder.decode()
      } finally {
        await reader.cancel().catch(() => undefined)
      }
      const text = html.replace(/<!--[^]*?-->|<(script|style|svg)\b[^>]*>[^]*?<\/\1\s*>/gi, ' ')
        .replace(/<[^<>]*>/g, ' ').replace(/\s+/g, ' ').trim()
      const hit = text.toUpperCase().indexOf(id)
      if (hit < 0) return null
      return { url, excerpt: text.slice(Math.max(0, hit - 400), hit + 7600) }
    } catch {
      return null
    }
  }))
  return documents.filter((document) => document !== null)
}

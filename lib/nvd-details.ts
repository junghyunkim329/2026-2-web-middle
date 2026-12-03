import { vendorAdvisoryUrl } from './vendor-evidence.ts'

export type NvdDetails = ReturnType<typeof readNvdDetails>

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {}
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function label(value: unknown) {
  return typeof value === 'string' ? value.trim().slice(0, 1000) : ''
}

const cvssLabels = {
  attackVector: '공격 경로',
  accessVector: '접근 경로',
  attackComplexity: '공격 복잡도',
  accessComplexity: '접근 복잡도',
  attackRequirements: '공격 전제 조건',
  privilegesRequired: '필요 권한',
  userInteraction: '사용자 상호작용',
  userInteractionRequired: '사용자 상호작용 필요',
}

export function readNvdDetails(value: unknown, metric: unknown) {
  const cve = record(value)
  const assessment = record(metric)
  const cvss = record(assessment.cvssData)
  const affected = list(cve.affected).flatMap((entry) =>
    list(record(entry).affectedData).flatMap((item) => {
      const product = record(item)
      const name = [label(product.vendor), label(product.product), label(product.packageName)]
        .filter(Boolean).filter((part, index, parts) => parts.indexOf(part) === index).join(' · ')
      if (!name) return []
      const versions = list(product.versions).flatMap((entry) => {
        const { version, lessThan, lessThanOrEqual, status, changes } = record(entry)
        if (!label(version)) return []
        const range = [label(version), label(lessThan) && `~ ${label(lessThan)} 미만`,
          label(lessThanOrEqual) && `~ ${label(lessThanOrEqual)} 이하`].filter(Boolean).join(' ')
        return [{ range, status: label(status), hasChanges: list(changes).length > 0 }]
      })
      return [{
        name, source: label(record(entry).source), versions: versions.slice(0, 20),
        defaultStatus: label(product.defaultStatus), truncated: versions.length > 20,
      }]
    }),
  )
  const cpe = list(cve.configurations).flatMap((config) =>
    list(record(config).nodes).flatMap((node) => list(record(node).cpeMatch).flatMap((entry) => {
      const match = record(entry)
      const criteria = label(match.criteria)
      if (match.vulnerable !== true || !criteria.startsWith('cpe:2.3:')) return []
      const range = [
        ['versionStartIncluding', '이상'], ['versionStartExcluding', '초과'],
        ['versionEndIncluding', '이하'], ['versionEndExcluding', '미만'],
      ].flatMap(([field, suffix]) => label(match[field]) ? [`${label(match[field])} ${suffix}`] : [])
      return [{ criteria, range: range.join(' · ') }]
    })),
  )
  const advisories = new Map<string, string[]>()
  const news = new Set<string>()
  const exploitLinks = new Set<string>()
  const officialReferences = new Set<string>()
  const socialHosts = ['twitter.com', 'x.com', 'facebook.com', 'linkedin.com', 'reddit.com']
  for (const entry of list(cve.references)) {
    const reference = record(entry)
    if (typeof reference.url !== 'string') continue
    const url = URL.parse(reference.url)
    if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) continue
    const referenceTags = list(reference.tags)
    if (referenceTags.includes('Exploit')) exploitLinks.add(url.href)
    if (vendorAdvisoryUrl(url.href)) officialReferences.add(url.href)
    if (referenceTags.includes('Press/Media Coverage') &&
      !socialHosts.some((host) => url.hostname === host || url.hostname.endsWith('.' + host))) {
      news.add(url.href)
    }
    const tags = referenceTags.filter((tag): tag is string => tag === 'Patch' || tag === 'Vendor Advisory')
    if (tags.length) advisories.set(url.href, [...new Set([...(advisories.get(url.href) ?? []), ...tags])])
  }
  const ssvc = list(record(cve.metrics).ssvcV203).flatMap((entry) => {
    const item = record(entry)
    const data = record(item.ssvcData)
    const options = list(data.options).flatMap((option) =>
      Object.entries(record(option)).flatMap(([key, value]) => label(value) ? [{ key, value: label(value) }] : []),
    ).slice(0, 10)
    const computed = label(data.computed)
    return options.length || computed ? [{
      options, computed, source: label(item.source), role: label(data.role), date: label(data.timestamp),
    }] : []
  })
  return {
    affected: affected.slice(0, 20),
    affectedTruncated: affected.length > 20,
    cpe: cpe.slice(0, 20),
    cpeTruncated: cpe.length > 20,
    cvss: Object.entries(cvssLabels).flatMap(([key, name]) => {
      const raw = cvss[key] ?? assessment[key]
      const value = typeof raw === 'boolean' ? (raw ? '예' : '아니오') : label(raw)
      return value ? [{ name, value }] : []
    }),
    cvssSource: label(assessment.source),
    kev: {
      added: label(cve.cisaExploitAdd),
      due: label(cve.cisaActionDue),
      action: label(cve.cisaRequiredAction),
    },
    ssvc: ssvc.slice(0, 5),
    newsArticles: [...news].filter((url) => !exploitLinks.has(url)).slice(0, 5),
    officialReferences: [...officialReferences].filter((url) => !exploitLinks.has(url)).slice(0, 8),
    advisories: [...advisories].filter(([url]) => !exploitLinks.has(url))
      .sort((a, b) => Number(b[1].includes('Patch')) - Number(a[1].includes('Patch')))
      .slice(0, 10).map(([url, tags]) => ({ url, tags })),
  }
}

import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import {
  blockGeminiForCurrentProviderDay,
  getCveAiCache,
  isGeminiBlocked,
  saveCveAiCache,
} from '@/lib/ai-store'
import { buildCveAnalysisInput, analysisSourceKey, matchSavedAnalysis } from '@/lib/analysis-service'
import { route } from '@/lib/api'
import { getCurrentUser, SESSION_COOKIE } from '@/lib/auth'
import { getComparisonMetadata, MAX_COMPARISON_PRODUCTS, readEpssScore } from '@/lib/cve-comparison'
import { localizeCveDescription } from '@/lib/cve-translation'
import { translateCveDescription } from '@/lib/gemini'
import { normalizeCveId } from '@/lib/cve-search'
import { collections, type NvdCveCacheDoc, type NvdCveResult } from '@/lib/mongodb'

const CACHE_TTL_MS = 24 * 60 * 60 * 1000

type NvdMetric = {
  type?: string
  cvssData?: {
    baseScore?: number
    baseSeverity?: string
    vectorString?: string
    version?: string
  }
  severity?: string
}

type NvdCve = {
  id: string
  published: string
  lastModified: string
  vulnStatus?: string
  descriptions?: { lang: string; value: string }[]
  metrics?: {
    cvssMetricV40?: NvdMetric[]
    cvssMetricV31?: NvdMetric[]
    cvssMetricV30?: NvdMetric[]
    cvssMetricV2?: NvdMetric[]
  }
  weaknesses?: { description?: { lang: string; value: string }[] }[]
  references?: { url: string; source?: string; tags?: string[] }[]
  configurations?: Parameters<typeof getComparisonMetadata>[0]['configurations']
  cisaExploitAdd?: string
}

type NvdResponse = {
  totalResults?: number
  vulnerabilities?: { cve?: NvdCve }[]
}

function pickPrimaryMetric(metrics: NvdMetric[] | undefined) {
  return metrics?.find((metric) => metric.type === 'Primary') ?? metrics?.[0]
}

async function localizeDescription(
  { result, sourceLanguage }: NvdCveCacheDoc,
  getCache: typeof getCveAiCache,
) {
  return localizeCveDescription({
    cveId: result.id,
    description: result.description,
    sourceLanguage: sourceLanguage ?? null,
    dependencies: {
      getCache,
      saveTranslation: (id, source, translation) =>
        saveCveAiCache(id, { translationSource: source, translationKo: translation }),
      isBlocked: isGeminiBlocked,
      blockDaily: blockGeminiForCurrentProviderDay,
      translate: translateCveDescription,
    },
  })
}

function publicReferences(references: NvdCveResult['references']) {
  return references
    .filter(({ url }) => URL.canParse(url) && ['http:', 'https:'].includes(new URL(url).protocol))
    .slice(0, 5)
    .map(({ url, source }) => ({ url, source }))
}

async function fetchEpss(id: string) {
  const url = new URL('https://api.first.org/data/v1/epss')
  url.searchParams.set('cve', id)
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(3500) })
    if (response.ok) return readEpssScore(await response.json(), id)
  } catch {
    // The NVD fields are still available if FIRST is temporarily unreachable.
  }
}

export const GET = route(async (request) => {
  const params = new URL(request.url).searchParams
  const id = normalizeCveId(params.get('id'))
  const compare = params.get('view') === 'compare'
  if (!id) {
    return NextResponse.json(
      { error: 'CVE ID 형식으로 입력해주세요. 예: CVE-2024-3094' },
      { status: 400 },
    )
  }

  const { nvdCveCache } = await collections()
  const authLookup = compare ? null : getCurrentUser()
  const aiLookup = compare ? null : cookies().then((store) =>
    store.get(SESSION_COOKIE)?.value ? getCveAiCache(id) : undefined,
  )
  // Each original promise still rejects when awaited by the part of the response that needs it.
  void authLookup?.catch(() => {})
  void aiLookup?.catch(() => {})

  async function respond(record: NvdCveCacheDoc, fromCache: boolean) {
    const { result, comparison } = record
    if (compare && comparison) {
      const epss = comparison.epss === undefined ? await fetchEpss(result.id) : comparison.epss
      if (comparison.epss === undefined && epss !== undefined) {
        try {
          await nvdCveCache.updateOne(
            { cveId: record.cveId, fetchedAt: record.fetchedAt },
            { $set: { 'comparison.epss': epss } },
          )
        } catch {
          console.warn('Could not update the EPSS cache.')
        }
      }
      const { id, cvss, weaknesses } = result
      // Legacy entries at the cap cannot tell us whether any products were omitted.
      const productsTruncated = comparison.productsTruncated ??
        (comparison.products.length >= MAX_COMPARISON_PRODUCTS ? null : false)
      return NextResponse.json({
        cve: { id, cvss, weaknesses, ...comparison, productsTruncated, epss: epss ?? null },
        cached: fromCache,
      })
    }

    const user = await authLookup
    let cacheRead: ReturnType<typeof getCveAiCache> | undefined
    const getCache: typeof getCveAiCache = async (cveId) => {
      const preloadedCache = await aiLookup
      return preloadedCache === undefined ? (cacheRead ??= getCveAiCache(cveId)) : preloadedCache
    }

    const input = buildCveAnalysisInput(result)
    const analysis = user ? matchSavedAnalysis(await getCache(result.id), input, analysisSourceKey(input)) : null
    const localized = await localizeDescription(record, getCache)
    return NextResponse.json(
      {
        cve: { ...result, ...localized, references: publicReferences(result.references) },
        cached: fromCache,
        analysis,
        analysisStatus: user ? (analysis ? 'completed' : 'pending') : 'login_required',
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  }

  const cached = await nvdCveCache.findOne({ cveId: id })
  if (cached && cached.expiresAt.getTime() > Date.now() && (!compare || cached.comparison)) {
    return respond(cached, true)
  }

  const url = new URL('https://services.nvd.nist.gov/rest/json/cves/2.0')
  url.searchParams.set('cveId', id)
  const headers = new Headers({ Accept: 'application/json' })
  const apiKey = process.env.NVD_API_KEY ?? process.env.NVD_API
  if (apiKey) headers.set('apiKey', apiKey)

  let response: Response
  const fetchNvd = (requestHeaders: Headers) =>
    fetch(url, {
      headers: requestHeaders,
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(10000),
    })
  try {
    response = await fetchNvd(headers)
    if (!response.ok && apiKey && [401, 403, 404].includes(response.status)) {
      console.warn(`NVD rejected the configured API key (${response.status}); retrying without it.`)
      headers.delete('apiKey')
      response = await fetchNvd(headers)
    }
  } catch (error) {
    console.error('NVD API request failed:', error)
    return NextResponse.json(
      { error: 'NVD에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.' },
      { status: 502 },
    )
  }

  if (!response.ok) {
    console.error(`NVD API returned ${response.status}`)
    return NextResponse.json(
      { error: 'NVD 조회에 실패했습니다. 잠시 후 다시 시도해주세요.' },
      { status: 502 },
    )
  }

  let data: NvdResponse
  try {
    data = (await response.json()) as NvdResponse
  } catch (error) {
    console.error('NVD API returned invalid JSON:', error)
    return NextResponse.json(
      { error: 'NVD 응답을 읽을 수 없습니다. 잠시 후 다시 시도해주세요.' },
      { status: 502 },
    )
  }

  const cve = data.vulnerabilities?.[0]?.cve
  if (!cve || cve.id !== id) {
    return NextResponse.json(
      { error: `${id}에 대한 CVE 정보를 찾을 수 없습니다.` },
      { status: 404 },
    )
  }

  const metric =
    pickPrimaryMetric(cve.metrics?.cvssMetricV40) ??
    pickPrimaryMetric(cve.metrics?.cvssMetricV31) ??
    pickPrimaryMetric(cve.metrics?.cvssMetricV30) ??
    pickPrimaryMetric(cve.metrics?.cvssMetricV2)
  const descriptionItem =
    cve.descriptions?.find((item) => item.lang === 'ko') ??
    cve.descriptions?.find((item) => item.lang === 'en') ??
    cve.descriptions?.[0] ??
    { lang: 'ko', value: '설명이 제공되지 않았습니다.' }
  const result: NvdCveResult = {
    id: cve.id,
    description: descriptionItem.value,
    translationFailed: false,
    published: cve.published,
    lastModified: cve.lastModified,
    status: cve.vulnStatus ?? null,
    cvss: metric?.cvssData
      ? {
          score: metric.cvssData.baseScore ?? null,
          severity:
            metric.cvssData.baseSeverity ??
            metric.severity ??
            (metric.cvssData.baseScore === undefined
              ? null
              : metric.cvssData.baseScore >= 9
                ? 'CRITICAL'
                : metric.cvssData.baseScore >= 7
                  ? 'HIGH'
                  : metric.cvssData.baseScore >= 4
                    ? 'MEDIUM'
                    : 'LOW'),
          version: metric.cvssData.version ?? null,
          vector: metric.cvssData.vectorString ?? null,
        }
      : null,
    weaknesses:
      cve.weaknesses
        ?.flatMap((weakness) => weakness.description ?? [])
        .filter((item) => item.lang === 'en')
        .map((item) => item.value) ?? [],
    references: publicReferences(cve.references ?? []),
  }

  const fetchedAt = new Date()
  const record: NvdCveCacheDoc = {
    cveId: id,
    result,
    sourceLanguage: descriptionItem.lang,
    comparison: getComparisonMetadata(cve),
    fetchedAt,
    expiresAt: new Date(fetchedAt.getTime() + CACHE_TTL_MS),
  }
  await nvdCveCache.updateOne({ cveId: id }, { $set: record }, { upsert: true })
  return respond(record, false)
})

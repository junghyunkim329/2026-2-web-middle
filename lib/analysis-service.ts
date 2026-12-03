import { createHash } from 'node:crypto'
import type { AnalysisMode, CveAnalysis } from './analysis-result.ts'
import { CVE_ANALYSIS_INSTRUCTION, GeminiApiError, type CveAnalysisInput } from './gemini.ts'

type Reservation = {
  allowed: boolean
  remaining: number
  dateKey: string
}

type AnalysisCache = {
  analysisSourceKey?: string
  analysis?: CveAnalysis
  translationSource?: string
  translationKo?: string
} | null

type AnalysisDependencies<UserId> = {
  isBlocked(): Promise<boolean>
  reserve(userId: UserId): Promise<Reservation>
  refund(userId: UserId, dateKey: string): Promise<void>
  getCache(cveId: string): Promise<AnalysisCache>
  saveAnalysis(cveId: string, sourceKey: string, analysis: CveAnalysis): Promise<void>
  blockDaily(): Promise<void>
  analyze(cve: CveAnalysisInput): Promise<CveAnalysis>
}

export class AnalysisServiceError extends Error {
  readonly code: 'GLOBAL_QUOTA' | 'USER_LIMIT' | 'TEMPORARY' | 'FAILED'

  constructor(code: AnalysisServiceError['code'], message: string) {
    super(message)
    this.name = 'AnalysisServiceError'
    this.code = code
  }
}

export function buildCveAnalysisInput(cve: CveAnalysisInput, mode: AnalysisMode = 'practitioner'): CveAnalysisInput {
  return {
    id: cve.id,
    description: cve.description,
    lastModified: cve.lastModified,
    mode,
    cvss: cve.cvss
      ? { score: cve.cvss.score, severity: cve.cvss.severity, vector: cve.cvss.vector }
      : null,
    weaknesses: cve.weaknesses,
    ...(cve.nvdDetails && {
      nvdDetails: {
        affected: cve.nvdDetails.affected.slice(0, 8).map((product) => ({
          ...product,
          versions: product.versions.slice(0, 8),
          truncated: product.truncated || product.versions.length > 8,
        })),
        affectedTruncated: cve.nvdDetails.affectedTruncated || cve.nvdDetails.affected.length > 8,
        cvss: cve.nvdDetails.cvss,
        cvssSource: cve.nvdDetails.cvssSource,
        kev: cve.nvdDetails.kev,
        advisories: cve.nvdDetails.advisories.slice(0, 5),
      },
    }),
  }
}

export function analysisSourceKey(cve: CveAnalysisInput) {
  return createHash('sha256').update(JSON.stringify([CVE_ANALYSIS_INSTRUCTION, cve])).digest('hex')
}

export function matchSavedAnalysis(cache: AnalysisCache, cve: CveAnalysisInput, sourceKey: string) {
  if (!cache?.analysis) return null
  if (cache.analysisSourceKey === sourceKey) return cache.analysis

  // Older CVE cache entries used the translated description as the input.
  if (cache.translationSource === cve.description && cache.translationKo) {
    const oldKey = analysisSourceKey({ ...cve, description: cache.translationKo })
    if (cache.analysisSourceKey === oldKey) return cache.analysis
  }
  return null
}

export async function runCveAnalysis<UserId>({
  userId,
  sourceKey,
  cve,
  dependencies,
}: {
  userId: UserId
  sourceKey: string
  cve: CveAnalysisInput
  dependencies: AnalysisDependencies<UserId>
}) {
  if (await dependencies.isBlocked()) {
    throw new AnalysisServiceError(
      'GLOBAL_QUOTA',
      '오늘 전체 AI 사용량이 소진되었습니다. 다음 초기화 후 다시 시도해주세요.',
    )
  }

  const reservation = await dependencies.reserve(userId)
  if (!reservation.allowed) {
    throw new AnalysisServiceError('USER_LIMIT', '오늘 사용할 수 있는 AI 추가 분석 5회를 모두 사용했습니다.')
  }

  try {
    const cached = await dependencies.getCache(cve.id)
    const storedAnalysis = matchSavedAnalysis(cached, cve, sourceKey)
    if (storedAnalysis) {
      return { analysis: storedAnalysis, remaining: reservation.remaining, cached: true }
    }

    const analysis = await dependencies.analyze(cve)
    await dependencies.saveAnalysis(cve.id, sourceKey, analysis)
    return { analysis, remaining: reservation.remaining, cached: false }
  } catch (error) {
    await dependencies.refund(userId, reservation.dateKey)
    if (error instanceof GeminiApiError && error.rateLimitKind === 'daily') {
      await dependencies.blockDaily()
      throw new AnalysisServiceError(
        'GLOBAL_QUOTA',
        '오늘 전체 AI 사용량이 소진되었습니다. 다음 초기화 후 다시 시도해주세요.',
      )
    }
    if (error instanceof GeminiApiError && error.rateLimitKind === 'temporary') {
      throw new AnalysisServiceError(
        'TEMPORARY',
        '현재 AI 요청이 많습니다. 잠시 후 다시 시도해주세요.',
      )
    }
    throw new AnalysisServiceError('FAILED', 'AI 추가 분석에 실패했습니다. 잠시 후 다시 시도해주세요.')
  }
}


import {
  blockGeminiForCurrentProviderDay,
  getCveAiCache,
  isGeminiBlocked,
  refundAnalysisUse,
  reserveAnalysisUse,
  saveCveAiCache,
} from '@/lib/ai-store'
import { AnalysisValidationError, validateAnalysisRequest } from '@/lib/analysis-result'
import { AnalysisServiceError, analysisSourceKey, buildCveAnalysisInput, runCveAnalysis } from '@/lib/analysis-service'
import { json, readJsonBody, requireUser, route } from '@/lib/api'
import { analyzeCve } from '@/lib/gemini'
import { collections } from '@/lib/mongodb'
import { HttpError } from '@/lib/validators'

export const POST = route(async (request) => {
  const user = await requireUser()
  const body = await readJsonBody(request)
  let cveId: string
  try {
    cveId = validateAnalysisRequest(body).cveId
  } catch (error) {
    if (error instanceof AnalysisValidationError) throw new HttpError(400, error.message)
    throw error
  }

  const { nvdCveCache } = await collections()
  const cachedCve = await nvdCveCache.findOne({ cveId })
  if (!cachedCve || cachedCve.expiresAt.getTime() <= Date.now()) {
    throw new HttpError(404, '먼저 해당 CVE를 검색해주세요.')
  }

  const analysisInput = buildCveAnalysisInput(cachedCve.result)
  const sourceKey = analysisSourceKey(analysisInput)

  try {
    const result = await runCveAnalysis({
      userId: user._id,
      sourceKey,
      cve: analysisInput,
      dependencies: {
        isBlocked: isGeminiBlocked,
        reserve: reserveAnalysisUse,
        refund: refundAnalysisUse,
        getCache: getCveAiCache,
        saveAnalysis: (id, key, analysis) =>
          saveCveAiCache(id, { analysisSourceKey: key, analysis }),
        blockDaily: blockGeminiForCurrentProviderDay,
        analyze: analyzeCve,
      },
    })
    return json(result)
  } catch (error) {
    if (!(error instanceof AnalysisServiceError)) throw error
    const status =
      error.code === 'USER_LIMIT'
        ? 429
        : error.code === 'FAILED'
          ? 502
          : 503
    throw new HttpError(status, error.message)
  }
})


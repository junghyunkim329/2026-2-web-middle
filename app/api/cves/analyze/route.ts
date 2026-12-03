import {
  blockGeminiForCurrentProviderDay,
  getCveAiCache,
  isGeminiBlocked,
  refundAnalysisUse,
  reserveAnalysisUse,
  saveModeAnalysis,
} from '@/lib/ai-store'
import { AnalysisValidationError, validateAnalysisRequest, type AnalysisMode } from '@/lib/analysis-result'
import { AnalysisServiceError, analysisSourceKey, buildCveAnalysisInput, runCveAnalysis } from '@/lib/analysis-service'
import { json, readJsonBody, requireUser, route } from '@/lib/api'
import { analyzeCve } from '@/lib/gemini'
import { collections } from '@/lib/mongodb'
import { HttpError } from '@/lib/validators'
import { readVendorEvidence } from '@/lib/vendor-evidence'

export const POST = route(async (request) => {
  const user = await requireUser()
  const body = await readJsonBody(request)
  let cveId: string
  let mode: AnalysisMode
  try {
    const input = validateAnalysisRequest(body)
    cveId = input.cveId
    mode = input.mode
  } catch (error) {
    if (error instanceof AnalysisValidationError) throw new HttpError(400, error.message)
    throw error
  }

  const { nvdCveCache } = await collections()
  const cachedCve = await nvdCveCache.findOne({ cveId })
  if (!cachedCve || cachedCve.expiresAt.getTime() <= Date.now()) {
    throw new HttpError(404, '먼저 해당 CVE를 검색해주세요.')
  }

  const analysisInput = buildCveAnalysisInput(cachedCve.result, mode)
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
        getCache: async (id) => (await getCveAiCache(id))?.analyses?.[mode] ?? null,
        saveAnalysis: (id, key, analysis) =>
          saveModeAnalysis(id, mode, key, analysis),
        blockDaily: blockGeminiForCurrentProviderDay,
        analyze: async (input) => {
          const details = cachedCve.result.nvdDetails
          const references = [
            ...(details?.advisories ?? []),
            ...(details?.officialReferences ?? []).map((url) => ({ url })),
          ]
          return analyzeCve(input, await readVendorEvidence(cveId, references))
        },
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


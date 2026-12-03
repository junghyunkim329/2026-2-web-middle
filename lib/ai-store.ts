import { MongoServerError, type ObjectId, type WithId } from 'mongodb'
import { getActiveSessionLookup } from '@/lib/auth'
import { createAiStore, DAILY_ANALYSIS_LIMIT, type AiStoreBackend } from '@/lib/ai-store-core'
import { dateKeyInZone } from '@/lib/ai-policy'
import { collections, type CveAiCacheDoc } from '@/lib/mongodb'
import type { AnalysisMode, CveAnalysis } from '@/lib/analysis-result'

const backend: AiStoreBackend<ObjectId> = {
  async incrementUsageIfBelow(userId, dateKey, limit) {
    const { aiUsage } = await collections()
    const now = new Date()
    try {
      const result = await aiUsage.findOneAndUpdate(
        { userId, dateKey, count: { $lt: limit } },
        {
          $inc: { count: 1 },
          $set: { updatedAt: now },
          $setOnInsert: { createdAt: now },
        },
        { upsert: true, returnDocument: 'after' },
      )
      return result?.count ?? null
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) {
        const result = await aiUsage.findOneAndUpdate(
          { userId, dateKey, count: { $lt: limit } },
          { $inc: { count: 1 }, $set: { updatedAt: new Date() } },
          { returnDocument: 'after' },
        )
        return result?.count ?? null
      }
      throw error
    }
  },

  async decrementUsage(userId, dateKey) {
    const { aiUsage } = await collections()
    await aiUsage.updateOne(
      { userId, dateKey, count: { $gt: 0 } },
      { $inc: { count: -1 }, $set: { updatedAt: new Date() } },
    )
  },

  async getBlockedProviderDate() {
    const { geminiState } = await collections()
    const state = await geminiState.findOne({ _id: 'gemini-daily-quota' })
    return state?.providerDateKey ?? null
  },

  async setBlockedProviderDate(providerDateKey) {
    const { geminiState } = await collections()
    await geminiState.updateOne(
      { _id: 'gemini-daily-quota' },
      { $set: { providerDateKey, blockedAt: new Date() } },
      { upsert: true },
    )
  },
}

const store = createAiStore({ backend })

export const reserveAnalysisUse = store.reserveAnalysisUse
export const refundAnalysisUse = store.refundAnalysisUse
export const isGeminiBlocked = store.isGeminiBlocked
export const blockGeminiForCurrentProviderDay = store.blockGeminiForCurrentProviderDay

export async function getCveAiCache(cveId: string) {
  const { cveAiCache } = await collections()
  return cveAiCache.findOne({ cveId })
}

export async function getSignedInCveCache(cveId: string) {
  const lookup = await getActiveSessionLookup()
  if (!lookup) return null

  const { filter, sessionCollections: { sessions, users, cveAiCache, aiUsage } } = lookup
  const dateKey = dateKeyInZone(new Date(), 'Asia/Seoul')
  const result = await sessions.aggregate<{ aiCache: WithId<CveAiCacheDoc> | null; count: number }>([
    { $match: filter },
    { $limit: 1 },
    {
      $lookup: {
        from: users.collectionName,
        localField: 'userId',
        foreignField: '_id',
        pipeline: [{ $project: { _id: 1 } }],
        as: 'user',
      },
    },
    { $match: { 'user.0': { $exists: true } } },
    {
      $lookup: {
        from: cveAiCache.collectionName,
        pipeline: [{ $match: { cveId } }, { $limit: 1 }],
        as: 'aiCache',
      },
    },
    {
      $lookup: {
        from: aiUsage.collectionName,
        localField: 'userId',
        foreignField: 'userId',
        pipeline: [{ $match: { dateKey } }, { $project: { _id: 0, count: 1 } }],
        as: 'usage',
      },
    },
    {
      $project: {
        _id: 0,
        aiCache: { $ifNull: [{ $arrayElemAt: ['$aiCache', 0] }, null] },
        count: { $ifNull: [{ $arrayElemAt: ['$usage.count', 0] }, 0] },
      },
    },
  ]).next()
  return result && {
    aiCache: result.aiCache,
    remaining: Math.max(0, DAILY_ANALYSIS_LIMIT - result.count),
  }
}

export async function saveCveAiCache(
  cveId: string,
  patch: Partial<Pick<CveAiCacheDoc, 'translationSource' | 'translationKo' | 'analysisSourceKey' | 'analysis'>>,
) {
  const { cveAiCache } = await collections()
  await cveAiCache.updateOne(
    { cveId },
    { $set: { ...patch, updatedAt: new Date() } },
    { upsert: true },
  )
}

export async function saveModeAnalysis(cveId: string, mode: AnalysisMode, analysisSourceKey: string, analysis: CveAnalysis) {
  const { cveAiCache } = await collections()
  await cveAiCache.updateOne(
    { cveId },
    { $set: { [`analyses.${mode}`]: { analysisSourceKey, analysis }, updatedAt: new Date() } },
    { upsert: true },
  )
}


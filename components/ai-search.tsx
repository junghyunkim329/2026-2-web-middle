'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Search, Sparkles } from 'lucide-react'
import type { CveAnalysis } from '@/lib/analysis-result'
import {
  normalizeCveId,
  pickRandomCveExamples,
  updateCveHistory,
} from '@/lib/cve-search'
import type { NvdCveResult } from '@/lib/mongodb'
import { NvdSearchDetails } from './nvd-details'

type AnalysisStatus = 'completed' | 'pending' | 'login_required'

const HISTORY_KEY = 'cvehub:search-history'

function formatDate(value: string) {
  return new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium' }).format(
    new Date(value),
  )
}

export function AiSearch() {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<NvdCveResult | null>(null)
  const [error, setError] = useState<{ message: string; cveId?: string } | null>(null)
  const [loading, setLoading] = useState(false)
  const [analysis, setAnalysis] = useState<CveAnalysis | null>(null)
  const [analysisStatus, setAnalysisStatus] =
    useState<AnalysisStatus>('login_required')
  const [history, setHistory] = useState<string[]>([])
  const [examples, setExamples] = useState<string[]>([])
  const searchInput = useRef<HTMLInputElement>(null)
  const lookupVersion = useRef(0)
  const [analysisError, setAnalysisError] = useState('')
  const [analyzing, setAnalyzing] = useState(false)
  const [remainingAnalyses, setRemainingAnalyses] = useState<number | null>(
    null,
  )
  const [analysisBlocked, setAnalysisBlocked] = useState(false)
  const references = [
    ...new Map(
      (result?.references ?? []).map((reference) => [reference.url, reference]),
    ).values(),
  ]

  useEffect(() => {
    let storedHistory: unknown
    try {
      storedHistory = JSON.parse(sessionStorage.getItem(HISTORY_KEY) ?? '[]')
    } catch {
      // Examples are still available if browser storage cannot be read.
    }

    const recent = updateCveHistory(storedHistory)
    if (recent.length) {
      setHistory(recent)
    } else {
      setExamples(pickRandomCveExamples())
    }
  }, [])

  const suggestedIds = history.length ? history : examples
  const suggestionsLabel = history.length ? '최근 검색' : '예시 CVE'

  async function searchCve(value: string) {
    if (loading) return
    const id = normalizeCveId(value)
    const version = ++lookupVersion.current
    setResult(null)
    setAnalysis(null)
    setAnalysisError('')
    if (!id) {
      setError({ message: 'CVE ID 형식으로 입력해주세요. 예: CVE-2024-3094' })
      return
    }

    setQuery(id)
    setLoading(true)
    setError(null)
    try {
      const response = await fetch(`/api/cves?id=${encodeURIComponent(id)}`)
      const data = (await response.json()) as {
        cve?: NvdCveResult
        analysis?: CveAnalysis | null
        analysisStatus?: AnalysisStatus
        error?: string
      }
      if (!response.ok)
        throw new Error(data.error ?? 'CVE 조회에 실패했습니다.')
      if (!data.cve) throw new Error('올바른 응답을 받지 못했습니다.')
      if (version !== lookupVersion.current) return
      setResult(data.cve)
      setAnalysis(data.analysis ?? null)
      setAnalysisStatus(data.analysisStatus ?? 'login_required')
      const nextHistory = updateCveHistory(history, data.cve.id)
      setHistory(nextHistory)
      try {
        sessionStorage.setItem(HISTORY_KEY, JSON.stringify(nextHistory))
      } catch {
        // Keep the in-memory history for the current page.
      }
    } catch (cause) {
      setError({
        message:
          cause instanceof Error
            ? cause.message
            : 'CVE 조회 중 오류가 발생했습니다.',
        cveId: id,
      })
    } finally {
      setLoading(false)
    }
  }

  async function requestAnalysis() {
    if (
      !result ||
      analysisStatus !== 'pending' ||
      analyzing ||
      analysisBlocked ||
      remainingAnalyses === 0
    )
      return

    const version = lookupVersion.current
    setAnalyzing(true)
    setAnalysisError('')
    try {
      const response = await fetch('/api/cves/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cveId: result.id }),
      })
      const data = (await response.json()) as {
        analysis?: CveAnalysis
        remaining?: number
        error?: string
      }
      if (!response.ok) {
        if (response.status === 503 && data.error?.includes('전체 AI 사용량')) {
          setAnalysisBlocked(true)
        }
        if (response.status === 429) setRemainingAnalyses(0)
        throw new Error(data.error ?? 'AI 추가 분석에 실패했습니다.')
      }
      if (!data.analysis || typeof data.remaining !== 'number') {
        throw new Error('AI 분석 응답 형식이 올바르지 않습니다.')
      }
      setRemainingAnalyses(data.remaining)
      if (version === lookupVersion.current) {
        setAnalysis(data.analysis)
        setAnalysisStatus('completed')
      }
    } catch (cause) {
      if (version === lookupVersion.current) {
        setAnalysisError(
          cause instanceof Error
            ? cause.message
            : 'AI 추가 분석 중 오류가 발생했습니다.',
        )
      }
    } finally {
      setAnalyzing(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <form
        id="home-cve-search"
        onSubmit={(event) => {
          event.preventDefault()
          const submitter = (event.nativeEvent as SubmitEvent).submitter
          if (submitter instanceof HTMLButtonElement && submitter.name === 'relatedCve') {
            searchInput.current?.focus()
            void searchCve(submitter.value)
            return
          }
          void searchCve(query)
        }}
        className="flex gap-2 rounded-xl border border-border bg-card p-2 text-left shadow-lg shadow-black/20"
      >
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">CVE ID 검색</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={searchInput}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="CVE-2024-3094"
            autoComplete="off"
            maxLength={32}
            className="h-12 w-full rounded-lg bg-background pl-10 pr-3 font-mono text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-primary"
          />
        </label>
        <button
          type="submit"
          disabled={loading}
          className="inline-flex h-12 shrink-0 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
        >
          <Search className="size-4" />
          {loading ? '조회 중' : '검색'}
        </button>
      </form>

      {suggestedIds.length > 0 && (
        <div
          role="group"
          aria-label={suggestionsLabel}
          className="mt-4 flex flex-wrap items-center gap-2 text-left"
        >
          <span className="text-xs text-muted-foreground">
            {suggestionsLabel}
          </span>
          {suggestedIds.map((id) => (
            <button
              key={id}
              type="button"
              disabled={loading}
              onClick={() => void searchCve(id)}
              className="rounded border border-border px-2 py-1 font-mono text-xs text-foreground hover:border-primary disabled:opacity-50"
            >
              {id}
            </button>
          ))}
        </div>
      )}

      <div className="mt-6 text-left" aria-live="polite">
        {error && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
            <p role="alert" className="text-destructive">{error.message}</p>
            {error.cveId && (
              <a
                href={`https://nvd.nist.gov/vuln/detail/${encodeURIComponent(error.cveId)}`}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex text-xs text-primary underline underline-offset-4"
              >
                NVD에서 {error.cveId} 보기 ↗
              </a>
            )}
          </div>
        )}
        {result && (
          <article className="rounded-xl border border-border bg-card p-5 shadow-lg shadow-black/20 sm:p-6">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="font-mono text-lg font-bold text-primary">
                {result.id}
              </h2>
              {result.cvss?.score !== null &&
              result.cvss?.score !== undefined ? (
                <span className="rounded border border-border bg-secondary px-2 py-1 font-mono text-xs font-semibold text-foreground">
                  CVSS {result.cvss.version ? `${result.cvss.version} ` : ''}
                  {result.cvss.score.toFixed(1)}
                  {result.cvss.severity ? ` · ${result.cvss.severity}` : ''}
                </span>
              ) : (
                <span className="rounded border border-border bg-secondary px-2 py-1 font-mono text-xs text-muted-foreground">
                  CVSS 점수 없음
                </span>
              )}
            </div>
            {result.translationFailed && (
              <p className="mt-4 text-xs text-warning">
                한국어 번역에 실패하여 영어 원문을 표시합니다.
              </p>
            )}
            <p
              className={
                result.translationFailed
                  ? 'mt-2 text-sm leading-relaxed text-foreground'
                  : 'mt-4 text-sm leading-relaxed text-foreground'
              }
            >
              {result.description}
            </p>
            <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-4 text-xs sm:grid-cols-3">
              <div>
                <dt className="text-muted-foreground">공개일</dt>
                <dd className="mt-1 text-foreground">
                  {formatDate(result.published)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">최종 수정</dt>
                <dd className="mt-1 text-foreground">
                  {formatDate(result.lastModified)}
                </dd>
              </div>
              {result.status && (
                <div>
                  <dt className="text-muted-foreground">상태</dt>
                  <dd className="mt-1 text-foreground">{result.status}</dd>
                </div>
              )}
            </dl>
            {result.weaknesses.length > 0 && (
              <p className="mt-4 text-xs text-muted-foreground">
                관련 약점:{' '}
                <span className="font-mono text-foreground">
                  {result.weaknesses.join(', ')}
                </span>
              </p>
            )}
            <a
              href={`https://nvd.nist.gov/vuln/detail/${encodeURIComponent(result.id)}`}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex text-xs text-primary underline-offset-4 hover:underline"
            >
              NVD에서 상세 정보 보기 ↗
            </a>
            {result.nvdDetails && <NvdSearchDetails data={result.nvdDetails} />}
            <div className="mt-5 border-t border-border pt-5">
              <p className="mb-3 text-sm font-semibold text-foreground">
                {analysisStatus === 'completed'
                  ? '분석 완료'
                  : analysisStatus === 'pending'
                    ? 'AI 분석 필요'
                    : 'AI 분석은 로그인 후 확인할 수 있습니다.'}
              </p>
              {analysisStatus === 'login_required' && (
                <Link
                  href="/login"
                  className="text-xs text-primary hover:underline"
                >
                  로그인
                </Link>
              )}
              <div className="flex flex-wrap items-center gap-3">
                {analysisStatus === 'pending' && (
                  <button
                    type="button"
                    onClick={requestAnalysis}
                    disabled={
                      analyzing || analysisBlocked || remainingAnalyses === 0
                    }
                    className="inline-flex items-center gap-2 rounded-lg border border-primary/50 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary transition-colors hover:bg-primary/20 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Sparkles className="size-4" />
                    {analyzing ? 'AI 분석 중' : 'AI로 추가 분석하기'}
                  </button>
                )}
                {analysisStatus === 'pending' && remainingAnalyses !== null && (
                  <span className="text-xs text-muted-foreground">
                    오늘 남은 횟수 {remainingAnalyses}/5
                  </span>
                )}
              </div>
              {analysisStatus === 'pending' && (
                <p className="mt-2 text-xs text-muted-foreground">
                  새 AI 분석은 하루 5회까지 요청할 수 있습니다.
                </p>
              )}
              {analysisError && (
                <p role="alert" className="mt-3 text-sm text-destructive">
                  {analysisError}
                </p>
              )}
              {analysis && (
                <div className="mt-4 space-y-4 rounded-lg border border-primary/20 bg-primary/5 p-4">
                  <div>
                    <h3 className="text-sm font-semibold text-primary">
                      AI 분석 요약
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-foreground">
                      {analysis.summary}
                    </p>
                  </div>
                  {[
                    ['공격 조건', analysis.attackConditions],
                    ['예상 영향', analysis.impact],
                    ['대응 방법', analysis.mitigations],
                  ].map(([title, items]) => (
                    <div key={title as string}>
                      <h3 className="text-xs font-semibold text-foreground">
                        {title}
                      </h3>
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                        {(items as string[]).map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                  <p className="border-t border-border pt-3 text-xs text-warning">
                    {analysis.caution}
                  </p>
                </div>
              )}
            </div>
            {references.length > 0 && (
              <ul className="mt-4 space-y-2 border-t border-border pt-4">
                {references.map((reference) => (
                  <li key={reference.url} className="truncate text-xs">
                    <a
                      href={reference.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-muted-foreground underline-offset-4 hover:text-primary hover:underline"
                    >
                      {reference.source ? `${reference.source}: ` : ''}
                      {reference.url}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </article>
        )}
      </div>
    </div>
  )
}

// components/ai-search.tsx — 메인 화면 CVE 검색창과 검색 결과 카드 (CVE ID 클릭 시 상세 페이지로 이동)
'use client'

import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import { ArrowUpRight, Search, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Search, Sparkles } from 'lucide-react'
import { ANALYSIS_MODES, ANALYSIS_MODE_LABELS, ANALYSIS_SECTIONS, type AnalysisMode, type CveAnalysis } from '@/lib/analysis-result'
import {
  normalizeCveId,
  pickRandomCveExamples,
  updateCveHistory,
} from '@/lib/cve-search'
import type { NvdCveResult } from '@/lib/mongodb'
import { DAILY_ANALYSIS_LIMIT } from '@/lib/ai-store-core'
import { NvdSearchDetails } from './nvd-details'


const HISTORY_KEY = 'cvehub:search-history'

function formatDate(value: string) {
  return new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium' }).format(
    new Date(value),
  )
}

export function AiSearch({ initialCveId }: { initialCveId?: string }) {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<NvdCveResult | null>(null)
  const [error, setError] = useState<{ message: string; cveId?: string } | null>(null)
  const [loading, setLoading] = useState(false)
  const [analyses, setAnalyses] = useState<Partial<Record<AnalysisMode, CveAnalysis | null>>>({})
  const [mode, setMode] = useState<AnalysisMode>('practitioner')
  const [signedIn, setSignedIn] = useState(false)
  const initialSearch = useRef<string | undefined>(undefined)
  const analysis = analyses[mode]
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
    if (loading || analyzing) return
    const id = normalizeCveId(value)
    const version = ++lookupVersion.current
    setResult(null)
    setAnalyses({})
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
        analyses?: Partial<Record<AnalysisMode, CveAnalysis | null>>
        analysisStatus?: 'available' | 'login_required'
        remaining?: number | null
        error?: string
      }
      if (!response.ok)
        throw new Error(data.error ?? 'CVE 조회에 실패했습니다.')
      if (!data.cve) throw new Error('올바른 응답을 받지 못했습니다.')
      if (version !== lookupVersion.current) return
      setResult(data.cve)
      setAnalyses(data.analyses ?? {})
      setSignedIn(data.analysisStatus === 'available')
      setRemainingAnalyses(data.remaining ?? null)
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

  useEffect(() => {
    if (initialCveId && initialSearch.current !== initialCveId) {
      initialSearch.current = initialCveId
      void searchCve(initialCveId)
    }
  })

  async function requestAnalysis() {
    if (
      !result ||
      !signedIn || analysis ||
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
        body: JSON.stringify({ cveId: result.id, mode }),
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
        setAnalyses((previous) => ({ ...previous, [mode]: data.analysis }))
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
    <div className={initialCveId ? 'min-w-0' : result || loading ? 'py-6 sm:py-8' : 'py-44 sm:py-58'}>
      {!initialCveId && (
        <h1 className={result || loading
          ? 'mb-4 text-center text-balance font-mono text-2xl font-bold text-foreground sm:text-3xl'
          : 'mb-10 text-center text-balance font-mono text-4xl font-bold text-foreground sm:text-6xl'}>
          <span className="text-primary text-glow">CVE</span>를 검색하세요
        </h1>
      )}
      {!initialCveId && <>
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
        className="mx-auto flex max-w-2xl gap-2 rounded-xl border border-border bg-card p-2 text-left shadow-lg shadow-black/20"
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
          disabled={loading || analyzing}
          className="inline-flex h-12 shrink-0 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
        >
          <Search className="size-4" />
          {loading ? '조회 중' : '검색'}
        </button>
      </form>

      {!result && suggestedIds.length > 0 && (
        <div
          role="group"
          aria-label={suggestionsLabel}
          className="mx-auto mt-4 flex max-w-2xl flex-wrap items-center gap-2 text-left"
        >
          <span className="text-xs text-muted-foreground">
            {suggestionsLabel}
          </span>
          {suggestedIds.map((id) => (
            <button
              key={id}
              type="button"
              disabled={loading || analyzing}
              onClick={() => void searchCve(id)}
              className="rounded border border-border px-2 py-1 font-mono text-xs text-foreground hover:border-primary disabled:opacity-50"
            >
              {id}
            </button>
          ))}
        </div>
      )}
      </>}
      {initialCveId && loading && <p role="status" className="mt-4 text-sm text-muted-foreground">NVD 데이터를 불러오는 중…</p>}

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
                <Link
                  href={`/cves/${encodeURIComponent(result.id)}`}
                  title="상세 페이지로 이동"
                  className="group inline-flex items-center gap-1 rounded-md border border-transparent px-1.5 py-0.5 -mx-1.5 transition-all hover:border-primary/40 hover:bg-primary/10 hover:text-glow focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                >
                  {result.id}
                  <ArrowUpRight className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </Link>
              </h2>
              {result.cvss?.score !== null && result.cvss?.score !== undefined ? (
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
            <section className="mt-4 rounded-lg border border-primary/30 bg-primary/5 p-4" aria-labelledby="ai-analysis-heading">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id="ai-analysis-heading" className="flex items-center gap-2 font-semibold text-primary">
                  <Sparkles aria-hidden="true" className="size-4" /> AI 취약점 분석
                </h3>
                {signedIn && remainingAnalyses !== null && (
                  <span role="status" className="text-xs text-muted-foreground">오늘 남은 AI 분석 {remainingAnalyses}/{DAILY_ANALYSIS_LIMIT}</span>
                )}
              </div>
              <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="AI 분석 관점">
                {ANALYSIS_MODES.map((option) => (
                  <button key={option} type="button" aria-pressed={mode === option} disabled={analyzing}
                    onClick={() => { setMode(option); setAnalysisError('') }}
                    className={mode === option
                      ? 'rounded-md border border-primary bg-primary/10 px-3 py-2 text-xs font-semibold text-primary'
                      : 'rounded-md border border-border px-3 py-2 text-xs text-muted-foreground hover:text-foreground'}>
                    {ANALYSIS_MODE_LABELS[option]}
                  </button>
                ))}
              </div>
              {!signedIn ? <Link href="/login" className="mt-4 inline-block text-sm text-primary underline">로그인해서 AI 분석하기</Link>
                : !analysis && (
                  <button type="button" onClick={requestAnalysis} disabled={analyzing || analysisBlocked || remainingAnalyses === 0}
                    className="mt-4 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
                    {analyzing ? 'AI 분석 중…' : 'AI 분석 실행'}
                  </button>
                )}
              {analysisError && <p role="alert" className="mt-3 text-sm text-destructive">{analysisError}</p>}
              {analysis && (
                <>
                  <p className="mt-4 break-words text-base font-medium leading-relaxed text-foreground">{analysis.tldr}</p>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {ANALYSIS_SECTIONS.map(([field, title]) => (
                      <section key={field} className="min-w-0 rounded-md border border-border bg-card p-3">
                        <h4 className="text-sm font-semibold text-primary">{title}</h4>
                        <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed text-muted-foreground">{analysis[field]}</p>
                      </section>
                    ))}
                  </div>
                  {signedIn && (
                    <Link
                      href={`/reports/new?cve=${encodeURIComponent(result.id)}&mode=${mode}`}
                      prefetch={false}
                      className="mt-4 inline-flex rounded-md border border-primary/40 px-3 py-2 text-sm font-semibold text-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      원데이 리포트에 추가
                    </Link>
                  )}
                </>
              )}
            </section>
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
            {result.nvdDetails && <NvdSearchDetails data={result.nvdDetails} analysis={analysis} />}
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

'use client'

import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { GitCompare, Plus, X } from 'lucide-react'
import type { getComparisonMetadata } from '@/lib/cve-comparison'
import { CVE_EXAMPLES, normalizeCveId } from '@/lib/cve-search'
import type { NvdCveResult } from '@/lib/mongodb'

type ComparisonCve = Pick<NvdCveResult, 'id' | 'cvss' | 'weaknesses'> &
  ReturnType<typeof getComparisonMetadata> & { epss: number | null }

const MAX_CVES = 4
const NO_DATA = '자료 없음'
const ROWS: [string, (cve: ComparisonCve) => ReactNode][] = [
  ['심각도', (cve) => cve.cvss?.severity ?? NO_DATA],
  ['CVSS 점수', (cve) => cve.cvss?.score?.toFixed(1) ?? NO_DATA],
  ['CVSS 벡터', (cve) => cve.cvss?.vector ?? NO_DATA],
  ['EPSS', (cve) => cve.epss === null ? NO_DATA : (cve.epss * 100).toFixed(2) + '%'],
  ['CISA KEV', (cve) => cve.kev ? '등재' : 'NVD 등재 정보 없음'],
  ['Exploit 참고 자료', (cve) => cve.exploitReference ? 'NVD 태그 있음' : '확인되지 않음'],
  ['패치 참고 자료', (cve) => cve.patchReference ? 'NVD 태그 있음' : '확인되지 않음'],
  ['영향 제품 (CPE)', (cve) => cve.products.join(', ') || NO_DATA],
  ['CWE', (cve) => cve.weaknesses.join(', ') || NO_DATA],
]

async function fetchComparison(id: string, signal?: AbortSignal) {
  const response = await fetch('/api/cves?view=compare&id=' + encodeURIComponent(id), { signal })
  const data = (await response.json()) as { cve?: ComparisonCve; error?: string }
  if (!response.ok || data.cve?.id !== id) throw new Error(data.error ?? 'CVE 비교 자료를 불러오지 못했습니다.')
  return data.cve
}

export default function ComparePage() {
  const [cves, setCves] = useState<ComparisonCve[]>([])
  const [query, setQuery] = useState('')
  const [initialLoading, setInitialLoading] = useState(true)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    void Promise.allSettled(CVE_EXAMPLES.map((id) => fetchComparison(id, controller.signal))).then((results) => {
      if (controller.signal.aborted) return
      const available = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : [])
      setCves(available)
      if (available.length !== results.length) setError('일부 예시 CVE를 불러오지 못했습니다. CVE ID로 다시 조회할 수 있습니다.')
      setInitialLoading(false)
    })
    return () => controller.abort()
  }, [])

  async function addCve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (initialLoading || adding || cves.length >= MAX_CVES) return
    const id = normalizeCveId(query)
    if (!id) {
      setError('CVE ID 형식으로 입력해주세요. 예: CVE-2024-3094')
      return
    }
    if (cves.some((cve) => cve.id === id)) {
      setError('이미 비교 중인 CVE입니다.')
      return
    }

    setError('')
    setAdding(true)
    try {
      const cve = await fetchComparison(id)
      setCves((current) => [...current, cve])
      setQuery('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'CVE 비교 자료를 불러오지 못했습니다.')
    } finally {
      setAdding(false)
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="flex items-center gap-2">
        <GitCompare className="size-5 text-primary" />
        <h1 className="font-mono text-2xl font-bold text-foreground">CVE 비교</h1>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">NVD와 FIRST 공개 자료를 기준으로 최대 {MAX_CVES}개를 비교합니다.</p>

      <form onSubmit={addCve} className="mt-4 flex flex-wrap gap-2">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="비교할 CVE ID"
          placeholder="CVE-2024-3094"
          autoComplete="off"
          maxLength={32}
          disabled={cves.length >= MAX_CVES}
          className="min-w-0 rounded-md border border-border bg-background px-3 py-2 font-mono text-sm text-foreground focus-visible:outline-primary"
        />
        <button
          type="submit"
          disabled={initialLoading || adding || cves.length >= MAX_CVES}
          className="inline-flex items-center gap-1.5 rounded-md border border-primary/50 px-3 py-2 font-mono text-xs text-primary hover:bg-primary/10 disabled:opacity-50"
        >
          <Plus className="size-4" /> {adding ? '조회 중' : 'CVE 추가'}
        </button>
      </form>
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
      {initialLoading && <p role="status" className="mt-4 text-sm text-muted-foreground">예시 CVE를 불러오는 중입니다.</p>}

      {cves.length > 0 && (
        <div className="mt-6 overflow-x-auto rounded-lg border border-border">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-card">
                <th scope="col" className="sticky left-0 z-10 min-w-32 border-b border-r border-border bg-card p-4 text-left font-mono text-xs text-muted-foreground">
                  기준
                </th>
                {cves.map((cve) => (
                  <th key={cve.id} scope="col" className="min-w-48 border-b border-l border-border p-4 text-left align-top">
                    <div className="flex items-center justify-between gap-2">
                      <a
                        href={'https://nvd.nist.gov/vuln/detail/' + encodeURIComponent(cve.id)}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-sm font-bold text-accent hover:text-primary"
                      >
                        {cve.id}
                      </a>
                      <button
                        type="button"
                        onClick={() => setCves((current) => current.filter((entry) => entry.id !== cve.id))}
                        aria-label={cve.id + ' 제거'}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map(([label, render], index) => (
                <tr key={label} className={index % 2 ? 'bg-card' : 'bg-background'}>
                  <th scope="row" className="sticky left-0 z-10 border-r border-border bg-inherit p-4 text-left font-mono text-xs font-semibold text-foreground">
                    {label}
                  </th>
                  {cves.map((cve) => (
                    <td key={cve.id} className="border-l border-border p-4 align-top font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
                      {render(cve)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!initialLoading && cves.length === 0 && (
        <p className="mt-6 text-sm text-muted-foreground">비교할 CVE를 추가하세요.</p>
      )}
    </div>
  )
}

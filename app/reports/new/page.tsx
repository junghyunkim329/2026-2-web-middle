import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth'
import { getCveAiCache } from '@/lib/ai-store'
import { ANALYSIS_MODE_LABELS, ANALYSIS_SECTIONS, validateCveAnalysis } from '@/lib/analysis-result'
import { normalizeCveId } from '@/lib/validators'
import { ArrowLeft } from 'lucide-react'
import { ReportForm } from '../report-form'

export const dynamic = 'force-dynamic'

export default async function NewReportPage({
  searchParams,
}: {
  searchParams: Promise<{ cve?: string; mode?: string }>
}) {
  const { cve, mode } = await searchParams
  // CVE 상세 페이지의 '원데이 리포트 작성' 버튼으로 들어오면 CVE ID를 미리 채운다.
  const cveId = typeof cve === 'string' ? (normalizeCveId(cve) ?? '') : ''
  const analysisMode = mode === 'practitioner' || mode === 'educational' ? mode : null

  if (!(await getCurrentUser())) {
    const next = cveId ? `/reports/new?cve=${cveId}${analysisMode ? `&mode=${analysisMode}` : ''}` : '/reports/new'
    redirect(`/login?next=${encodeURIComponent(next)}`)
  }

  const initial = { title: '', cveId, content: '' }
  if (cveId && analysisMode) {
    try {
      const analysis = validateCveAnalysis((await getCveAiCache(cveId))?.analyses?.[analysisMode]?.analysis)
      initial.title = `${cveId} ${ANALYSIS_MODE_LABELS[analysisMode]}`
      initial.content = [
        'AI 분석 초안 · 근거와 적용 범위를 확인한 후 저장하세요.',
        `## 한 줄 요약\n${analysis.tldr}`,
        `## 영향 제품 및 버전\n${analysis.affected_product}\n${analysis.affected_versions}`,
        ...ANALYSIS_SECTIONS.map(([field, label]) => `## ${label}\n${analysis[field]}`),
      ].join('\n\n')
    } catch {
      // Keep manual report creation available if the analysis cannot be loaded.
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <Link
        href="/reports"
        className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground transition-colors hover:text-primary"
      >
        <ArrowLeft className="size-3.5" /> 리포트 목록
      </Link>
      <h1 className="mt-4 font-mono text-2xl font-bold text-foreground">새 원데이 리포트</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">공부한 CVE 내용을 정리해 기록하세요.</p>
      {cveId && analysisMode && !initial.content && (
        <p role="status" className="mb-4 text-sm text-muted-foreground">AI 분석을 불러오지 못했습니다. 내용은 직접 작성할 수 있습니다.</p>
      )}
      <ReportForm key={`${cveId}:${analysisMode ?? ''}`} initial={initial} />
    </div>
  )
}

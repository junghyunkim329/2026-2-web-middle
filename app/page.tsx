import { AiSearch } from '@/components/ai-search'
import { ArrowUpRight } from 'lucide-react'

const OWASP_GUIDE = 'https://top10.owasp.org/2025/ko/'

const OWASP_CATEGORIES = [
  ['A01', '접근 제어 결함', 'Broken_Access_Control', 862, ['CVE-2024-6845', 'CVE-2025-2224']],
  ['A02', '잘못된 보안 설정', 'Security_Misconfiguration', 611, ['CVE-2022-42745', 'CVE-2012-4399']],
  ['A03', '소프트웨어 공급망 보안 실패', 'Software_Supply_Chain_Failures', 1104, ['CVE-2025-40906', 'CVE-2024-35252']],
  ['A04', '암호화 실패', 'Cryptographic_Failures', 327, ['CVE-2022-30273', 'CVE-2022-30320']],
  ['A05', '인젝션', 'Injection', 78, ['CVE-2024-53899', 'CVE-2024-6091']],
  ['A06', '안전하지 않은 설계', 'Insecure_Design', 434, ['CVE-2023-5227', 'CVE-2006-4558']],
  ['A07', '인증 실패', 'Authentication_Failures', 306, ['CVE-2024-11680', 'CVE-2022-31260']],
  ['A08', '소프트웨어·데이터 무결성 결함', 'Software_or_Data_Integrity_Failures', 502, ['CVE-2024-37288', 'CVE-2015-4852']],
  ['A09', '보안 로그·경보 실패', 'Security_Logging_and_Alerting_Failures', 532, ['CVE-2017-9615', 'CVE-2018-1999036']],
  ['A10', '부적절한 예외 처리', 'Mishandling_of_Exceptional_Conditions', 209, ['CVE-2008-1579', 'CVE-2007-1409']],
] as const

export default function HomePage() {
  return (
    <div>
      {/* Hero */}
      <section className="relative overflow-hidden border-b border-border">
        <div className="pointer-events-none absolute inset-0 grid-bg opacity-40" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/60 to-transparent" />
        <div className="relative mx-auto max-w-4xl px-4 py-44 text-center sm:px-6 sm:py-58">
          <h1 className="mt-6 text-balance font-mono text-4xl font-bold leading-tight tracking-tight text-foreground sm:text-6xl">
            <span className="text-primary text-glow">CVE</span>를 검색하세요
          </h1>

          <div className="mt-10">
            <AiSearch />
          </div>
        </div>
      </section>

      <section aria-labelledby="owasp-heading" className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-12">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div>
            <h2 id="owasp-heading" className="flex flex-wrap items-baseline gap-x-3 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              OWASP Top 10 <span className="font-mono text-sm text-primary">2025</span>
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">웹 애플리케이션의 주요 보안 위험과 CWE별 대표 CVE</p>
          </div>
          <a href={OWASP_GUIDE} className="inline-flex min-h-10 items-center gap-1.5 rounded-sm text-sm text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">
            OWASP 공식 가이드 <ArrowUpRight aria-hidden="true" className="size-4" />
          </a>
        </div>

        <ul className="grid list-none gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2" role="list">
          {OWASP_CATEGORIES.map(([code, name, slug, cwe, examples]) => (
            <li key={code} className="min-w-0 bg-card">
              <a
                href={`${OWASP_GUIDE}${code}_2025-${slug}/`}
                className="group flex min-h-12 w-full items-center gap-3 bg-card px-3 py-2.5 text-sm text-foreground transition-colors hover:bg-accent focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary sm:px-4"
              >
                <span className="shrink-0 font-mono text-xs font-semibold text-primary">{code}</span>
                <span className="min-w-0 flex-1 break-keep font-medium">{name}</span>
                <ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground group-hover:text-primary group-focus-visible:text-primary" />
              </a>
              <div className="flex flex-wrap items-center gap-2 px-3 pb-3 sm:px-4" role="group" aria-label={`${code} 관련 CVE`}>
                <a
                  href={`https://cwe.mitre.org/data/definitions/${cwe}.html#Observed_Examples`}
                  className="inline-flex min-h-8 items-center rounded-sm font-mono text-xs text-muted-foreground hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                  aria-label={`CWE-${cwe} 연결 근거`}
                >
                  CWE-{cwe}
                </a>
                {examples.map((id) => (
                  <button
                    key={id}
                    form="home-cve-search"
                    type="submit"
                    name="relatedCve"
                    value={id}
                    className="inline-flex min-h-8 items-center rounded-md border border-border bg-background px-2 font-mono text-xs text-foreground hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    {id}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

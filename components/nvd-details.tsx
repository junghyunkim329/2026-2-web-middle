import type { NvdDetails } from '@/lib/nvd-details'
import { UNKNOWN_ANALYSIS_VALUE, type CveAnalysis } from '@/lib/analysis-result'

const missing = 'NVD에서 제공되지 않음'
const statusLabels: Record<string, string> = {
  affected: '영향받음',
  unaffected: '영향받지 않음',
  unknown: '확인되지 않음',
}
const ssvcLabels = new Map([
  ['exploitation', '악용 상태'],
  ['automatable', '자동화 가능성'],
  ['technicalImpact', '기술적 영향'],
])

export function NvdSearchDetails({ data, analysis }: { data: NvdDetails; analysis?: CveAnalysis | null }) {
  const { cpe, cvss, kev, ssvc, advisories, newsArticles = [] } = data
  const affected = data.affected.filter(({ name }) => !/^(n\/?a|unknown|-)$/i.test(name.trim()))
  const inferredProduct = analysis?.affected_product !== UNKNOWN_ANALYSIS_VALUE ? analysis?.affected_product : undefined
  const inferredVersions = analysis?.affected_versions !== UNKNOWN_ANALYSIS_VALUE ? analysis?.affected_versions : undefined
  const hasKev = Boolean(kev.added || kev.due || kev.action)
  const missingMetadata = [!kev.added && 'KEV 등재 정보 없음', !ssvc.length && 'SSVC 정보 없음',
    !newsArticles.length && '관련 뉴스 없음'].filter(Boolean)
  return (
    <div className="mt-5 space-y-4 border-t border-border pt-4 text-sm break-words">
      <section>
        <h3 className="font-semibold">영향 제품 및 버전</h3>
        {affected.length > 0 && (
          <ul className="mt-2 space-y-2 text-muted-foreground">
            {affected.map((item, index) => (
              <li key={index}>
                <p className="font-medium text-foreground">{item.name}</p>
                {item.source && <p className="text-xs">출처 {item.source}</p>}
                {item.versions.map(({ range, status, hasChanges }, index) => (
                  <p key={index}>
                    {range} · {hasChanges ? '버전에 따라 상태가 달라짐. NVD 상세 확인' : (
                      Object.hasOwn(statusLabels, status) ? statusLabels[status] : '확인되지 않음'
                    )}
                  </p>
                ))}
                {Object.hasOwn(statusLabels, item.defaultStatus) && (
                  <p>별도 표기 없는 버전 · {statusLabels[item.defaultStatus]}</p>
                )}
                {!item.versions.length && !item.defaultStatus && <p>버전 정보 {missing}</p>}
                {item.truncated && <p>처음 20개 버전 항목 표시</p>}
              </li>
            ))}
          </ul>
        )}
        {data.affectedTruncated && <p>처음 20개 제품 항목 표시</p>}
        {cpe.length > 0 && (
          <details className="mt-2 text-muted-foreground" open={!affected.length}>
            <summary className="cursor-pointer">NVD 제품 식별자(CPE)</summary>
            <p className="mt-1 text-xs">전체 적용 조건은 NVD 상세에서 확인하세요.</p>
            <ul className="mt-1 space-y-1 text-xs">
              {cpe.map(({ criteria, range }, index) => (
                <li key={index}>{criteria}{range && ` · ${range}`}</li>
              ))}
            </ul>
            {data.cpeTruncated && <p>처음 20개 CPE 항목 표시</p>}
          </details>
        )}
        {!affected.length && !cpe.length && (
          inferredProduct || inferredVersions ? (
            <div className="mt-1 text-muted-foreground">
              <p className="text-xs text-primary">AI가 출처에서 추출 · 벤더 권고 확인</p>
              {inferredProduct && <p>{inferredProduct}</p>}
              {inferredVersions && <p>{inferredVersions}</p>}
            </div>
          ) : <p className="text-muted-foreground">{missing}</p>
        )}
      </section>
      <section>
        <h3 className="font-semibold">CVSS 공격 조건</h3>
        {data.cvssSource && <p className="text-xs text-muted-foreground">평가 출처 {data.cvssSource}</p>}
        {cvss.length ? (
          <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
            {cvss.map(({ name, value }) => <div key={name}><dt className="inline">{name} · </dt><dd className="inline">{value}</dd></div>)}
          </dl>
        ) : <p className="text-muted-foreground">{missing}</p>}
      </section>
      {missingMetadata.length > 0 && (
        <p className="w-fit rounded-md border border-border bg-secondary px-2 py-1 text-xs text-muted-foreground">
          {missingMetadata.join(' · ')}
        </p>
      )}
      {hasKev && <section>
        <h3 className="font-semibold">CISA KEV</h3>
        {kev.added && <p className="text-muted-foreground">등재일 {kev.added}</p>}
        {kev.due && <p className="text-muted-foreground">CISA 조치 기한 {kev.due}</p>}
        {kev.action && <p className="text-muted-foreground">요구 조치 {kev.action}</p>}
      </section>}
      {ssvc.length > 0 && <section>
        <h3 className="font-semibold">SSVC</h3>
        {ssvc.map((item, index) => (
          <div key={index} className="mt-1 text-muted-foreground">
            <p className="text-xs">{[item.role, item.source, item.date].filter(Boolean).join(' · ')}</p>
            {item.computed && <p>{item.computed}</p>}
            {item.options.map(({ key, value }, index) => <p key={index}>{ssvcLabels.get(key) ?? key} · {value}</p>)}
          </div>
        ))}
      </section>}
      <section>
        <h3 className="font-semibold">벤더 권고 및 패치 링크</h3>
        {advisories.length ? (
          <ul className="mt-1 space-y-1">
            {advisories.map(({ url, tags }) => (
              <li key={url}>
                <a href={url} target="_blank" rel="noopener noreferrer" className="break-all text-primary underline">
                  {tags.map((tag) => tag === 'Patch' ? '패치' : '벤더 권고').join(' · ')} · {url}
                </a>
              </li>
            ))}
          </ul>
        ) : <p className="text-muted-foreground">{missing}</p>}
      </section>
      {newsArticles.length > 0 && <section>
        <h3 className="font-semibold">관련 뉴스</h3>
        <p className="text-xs text-muted-foreground">NVD에서 언론 보도로 분류한 자료</p>
            <ul className="mt-1 space-y-1">
              {newsArticles.map((url) => (
                <li key={url}>
                  <a href={url} target="_blank" rel="noopener noreferrer" className="break-all text-primary underline">
                    {url}
                  </a>
                </li>
              ))}
            </ul>
      </section>}
    </div>
  )
}

import { normalizeCveId } from './cve-search.ts'

export const ANALYSIS_MODES = ['practitioner', 'educational'] as const
export type AnalysisMode = typeof ANALYSIS_MODES[number]
export const ANALYSIS_MODE_LABELS: Record<AnalysisMode, string> = {
  practitioner: '실무 대응용',
  educational: '학습·원리 해설용',
}
export const ANALYSIS_SECTIONS = [
  ['attack_scenario', '노출 조건'],
  ['root_cause', '근본 원인'],
  ['remediation', '패치 및 임시 완화'],
  ['detection_hint', '영향 및 탐지 점검'],
] as const
export const UNKNOWN_ANALYSIS_VALUE = '제공된 데이터에서 관련 정보를 찾을 수 없습니다'
export const ANALYSIS_FIELDS = {
  tldr: 300,
  attack_scenario: 1000,
  root_cause: 1200,
  remediation: 1500,
  detection_hint: 1200,
  affected_product: 300,
  affected_versions: 400,
} as const
export type CveAnalysis = Record<keyof typeof ANALYSIS_FIELDS, string>

export class AnalysisValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AnalysisValidationError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function requireString(value: unknown, label: string, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new AnalysisValidationError(`${label} 형식이 올바르지 않습니다.`)
  }
  return value.trim()
}

export function validateAnalysisRequest(value: unknown) {
  if (!isRecord(value) || Object.keys(value).some((key) => key !== 'cveId' && key !== 'mode')) {
    throw new AnalysisValidationError('요청 형식이 올바르지 않습니다.')
  }
  const cveId = normalizeCveId(value.cveId)
  if (!cveId) {
    throw new AnalysisValidationError('올바른 CVE ID가 필요합니다.')
  }
  const mode = value.mode === undefined ? 'practitioner' : value.mode
  if (mode !== 'practitioner' && mode !== 'educational') {
    throw new AnalysisValidationError('올바른 AI 분석 모드가 필요합니다.')
  }
  return { cveId, mode } as { cveId: string; mode: AnalysisMode }
}

export function validateCveAnalysis(value: unknown): CveAnalysis {
  if (!isRecord(value)) throw new AnalysisValidationError('AI 분석 형식이 올바르지 않습니다.')
  if (Object.keys(value).some((key) => !Object.hasOwn(ANALYSIS_FIELDS, key))) {
    throw new AnalysisValidationError('AI 분석에 예상하지 못한 항목이 있습니다.')
  }
  const result = Object.fromEntries(Object.entries(ANALYSIS_FIELDS).map(([key, max]) =>
    [key, requireString(value[key], key, max)],
  )) as CveAnalysis
  return { ...result, tldr: result.tldr.replace(/\s+/g, ' ') }
}


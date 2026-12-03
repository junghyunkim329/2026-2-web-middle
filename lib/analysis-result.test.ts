import assert from 'node:assert/strict'
import test from 'node:test'

import {
  AnalysisValidationError,
  validateAnalysisRequest,
  validateCveAnalysis,
} from './analysis-result.ts'

test('validateAnalysisRequest normalizes a valid CVE ID', () => {
  assert.deepEqual(validateAnalysisRequest({ cveId: ' cve-2026-12345 ' }), {
    cveId: 'CVE-2026-12345',
    mode: 'practitioner',
  })
})

test('validateAnalysisRequest accepts only supported analysis modes', () => {
  assert.equal(validateAnalysisRequest({ cveId: 'CVE-2026-12345', mode: 'educational' }).mode, 'educational')
  assert.throws(() => validateAnalysisRequest({ cveId: 'CVE-2026-12345', mode: '$invalid' }), AnalysisValidationError)
})

test('validateAnalysisRequest rejects an invalid CVE ID', () => {
  assert.throws(
    () => validateAnalysisRequest({ cveId: 'not-a-cve' }),
    AnalysisValidationError,
  )
})

const analysis = {
  tldr: '실행 환경에 설치된 제품 버전을 확인합니다.',
  attack_scenario: '문서에 명시된 설정에서 영향을 받습니다.',
  root_cause: '입력 검증이 누락됐습니다.',
  remediation: '공식 패치를 적용합니다.',
  detection_hint: '설치된 패키지 버전을 확인합니다.',
  affected_product: '테스트 제품',
  affected_versions: '1.0',
}

test('validateCveAnalysis accepts a complete structured result', () => {
  assert.deepEqual(validateCveAnalysis(analysis), analysis)
})

test('validateCveAnalysis rejects empty or non-string fields', () => {
  assert.throws(
    () =>
      validateCveAnalysis({ ...analysis, attack_scenario: [] }),
    AnalysisValidationError,
  )
})

test('validateCveAnalysis rejects unexpected fields', () => {
  assert.throws(
    () =>
      validateCveAnalysis({ ...analysis, inventedScore: 100 }),
    AnalysisValidationError,
  )
})


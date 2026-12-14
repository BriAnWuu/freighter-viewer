import { render } from '@testing-library/react'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import type { Specification } from '../data/schema.ts'
import { DimensionLabel } from './DimensionsOverlay.tsx'

function labelText(extra: Partial<Specification>) {
  const spec: Specification = {
    confidence: 'manufacturer',
    citations: [],
    basis: null,
    key: 'overall-height',
    when: {},
    label: 'Overall height',
    value: 16.95,
    unit: 'm',
    condition: null,
    notes: null,
    ...extra,
  }
  const at = new Vector3()
  const line = { from: at, to: at, label: at, extensions: [] }
  return render(
    <DimensionLabel line={{ id: 'height', name: 'Height', spec, ...line }} />,
  ).container.textContent
}

describe('DimensionLabel', () => {
  it('shows the name, the value and the condition', () => {
    expect(labelText({})).toBe('Height 16.95 m')
    expect(labelText({ condition: 'at MRW' })).toBe('Height 16.95 mat MRW')
  })

  it('marks an estimate', () => {
    expect(labelText({ confidence: 'estimated' })).toBe('Height ≈ 16.95 m')
  })
})

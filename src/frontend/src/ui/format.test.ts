import { describe, expect, it } from 'vitest'
import { confidenceText, formatValue } from './format.ts'

describe('formatValue', () => {
  it('keeps a number as recorded and adds the unit', () => {
    expect(formatValue({ value: 58.82, unit: 'm' })).toBe('58.82 m')
    expect(formatValue({ value: 0.395, unit: 'm' })).toBe('0.395 m')
  })

  it('groups thousands', () => {
    expect(formatValue({ value: 233000, unit: 'kg' })).toBe('233,000 kg')
  })

  it('writes degrees as a symbol', () => {
    expect(formatValue({ value: 2.5, unit: 'deg' })).toBe('2.5°')
  })

  it('shows text and booleans without a unit', () => {
    expect(formatValue({ value: '1050x395R16', unit: null })).toBe(
      '1050x395R16',
    )
    expect(formatValue({ value: true, unit: null })).toBe('Yes')
    expect(formatValue({ value: false, unit: null })).toBe('No')
  })
})

describe('confidenceText', () => {
  it('labels every level, and a missing one as not sourced', () => {
    expect(confidenceText('manufacturer').label).toBe('Manufacturer')
    expect(confidenceText('general-engineering').label).toBe(
      'General engineering',
    )
    expect(confidenceText('estimated').label).toBe('Estimated')
    expect(confidenceText(null).label).toBe('Not yet sourced')
  })
})

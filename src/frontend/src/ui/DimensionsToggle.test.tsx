import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { makeBundle } from '../data/test-fixtures.ts'
import { viewerStore } from '../state/store.ts'
import { DimensionsToggle } from './DimensionsToggle.tsx'

const initial = viewerStore.getState()
afterEach(() => viewerStore.setState(initial, true))

function setReady(withLength: boolean) {
  const bundle = makeBundle()
  if (withLength) {
    bundle.aircraft.specifications.push({
      confidence: 'manufacturer',
      citations: [],
      basis: null,
      key: 'overall-length',
      when: {},
      label: 'Overall length',
      value: 50,
      unit: 'm',
      condition: null,
      notes: null,
    })
  }
  act(() => viewerStore.setState({ lookups: buildLookups(bundle) }))
}

describe('DimensionsToggle', () => {
  it('turns the overlay on and off', () => {
    render(<DimensionsToggle />)
    setReady(true)
    const button = screen.getByRole('button', { name: 'Dimensions' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-pressed', 'true')
    expect(viewerStore.getState().showDimensions).toBe(true)
    fireEvent.click(button)
    expect(viewerStore.getState().showDimensions).toBe(false)
  })

  it('is off limits when the data has no dimensions', () => {
    render(<DimensionsToggle />)
    setReady(false)
    expect(screen.getByRole('button', { name: 'Dimensions' })).toBeDisabled()
  })

  it('is off while a part is isolated, and comes back after', () => {
    render(<DimensionsToggle />)
    setReady(true)
    const button = screen.getByRole('button', { name: 'Dimensions' })
    fireEvent.click(button)
    act(() => viewerStore.getState().isolate('test-plane.nose-gear'))
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-pressed', 'false')
    act(() => viewerStore.getState().showAll())
    expect(button).toBeEnabled()
    expect(button).toHaveAttribute('aria-pressed', 'true')
  })

  it('is off while exploded, and comes back after', () => {
    render(<DimensionsToggle />)
    setReady(true)
    const button = screen.getByRole('button', { name: 'Dimensions' })
    fireEvent.click(button)
    act(() => viewerStore.getState().toggleExplode())
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-pressed', 'false')
    act(() => viewerStore.getState().toggleExplode())
    expect(button).toBeEnabled()
    expect(button).toHaveAttribute('aria-pressed', 'true')
  })

  it('is off while a section is on, and comes back after', () => {
    render(<DimensionsToggle />)
    setReady(true)
    const button = screen.getByRole('button', { name: 'Dimensions' })
    fireEvent.click(button)
    act(() => viewerStore.getState().setSection('fuselage-cross'))
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-pressed', 'false')
    act(() => viewerStore.getState().setSection(null))
    expect(button).toBeEnabled()
    expect(button).toHaveAttribute('aria-pressed', 'true')
  })
})

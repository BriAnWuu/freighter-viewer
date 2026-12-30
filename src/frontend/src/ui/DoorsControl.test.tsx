import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { applyOptions } from '../data/options.ts'
import { makeBundle } from '../data/test-fixtures.ts'
import { viewerStore } from '../state/store.ts'
import { DoorsControl } from './DoorsControl.tsx'

const initial = viewerStore.getState()
afterEach(() => viewerStore.setState(initial, true))

function setReady() {
  const bundle = makeBundle()
  const options = { engine: 'alpha' }
  act(() =>
    viewerStore.setState({
      status: 'ready',
      bundle,
      options,
      lookups: buildLookups(applyOptions(bundle, options)),
    }),
  )
}

describe('DoorsControl', () => {
  it('renders nothing before the data is loaded', () => {
    const { container } = render(<DoorsControl />)
    expect(container).toBeEmptyDOMElement()
  })

  it('is off until the model says which doors open', () => {
    render(<DoorsControl />)
    setReady()
    expect(screen.getByRole('button', { name: 'Open doors' })).toBeDisabled()
    act(() => viewerStore.getState().setDoorIds(new Set()))
    expect(screen.getByRole('button', { name: 'Open doors' })).toBeDisabled()
  })

  it('opens and closes the doors', () => {
    render(<DoorsControl />)
    setReady()
    // The nose gear stands in for a door in the fixture.
    act(() =>
      viewerStore.getState().setDoorIds(new Set(['test-plane.nose-gear'])),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Open doors' }))
    expect(viewerStore.getState().doorsOpen).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Close doors' }))
    expect(viewerStore.getState().doorsOpen).toBe(false)
  })

  it('is off when no door that opens is drawn', () => {
    render(<DoorsControl />)
    setReady()
    act(() =>
      viewerStore.getState().setDoorIds(new Set(['test-plane.nose-gear'])),
    )
    const button = () => screen.getByRole('button', { name: 'Open doors' })
    expect(button()).toBeEnabled()
    act(() => viewerStore.getState().setHidden('test-plane.nose-gear', true))
    expect(button()).toBeDisabled()
  })
})

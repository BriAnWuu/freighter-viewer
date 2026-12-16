import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { applyOptions } from '../data/options.ts'
import type { AircraftBundle } from '../data/schema.ts'
import { makeBundle } from '../data/test-fixtures.ts'
import { viewerStore } from '../state/store.ts'
import { ViewPresets } from './ViewPresets.tsx'

const initial = viewerStore.getState()
afterEach(() => viewerStore.setState(initial, true))

function setReady(bundle: AircraftBundle = makeBundle()) {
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

describe('ViewPresets', () => {
  it('renders nothing before the data is loaded', () => {
    const { container } = render(<ViewPresets />)
    expect(container).toBeEmptyDOMElement()
  })

  it('offers the six views', () => {
    render(<ViewPresets />)
    setReady()
    const names = screen.getAllByRole('button').map((b) => b.textContent)
    expect(names).toEqual([
      '3/4',
      'Front',
      'Side',
      'Top',
      'Bottom',
      'Landing gear',
    ])
    expect(screen.getByRole('toolbar', { name: 'Camera views' })).toBeVisible()
  })

  it('asks for a view, again each time it is clicked', () => {
    render(<ViewPresets />)
    setReady()
    fireEvent.click(screen.getByRole('button', { name: 'Side' }))
    expect(viewerStore.getState().viewRequest).toEqual({
      preset: 'side',
      seq: 1,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Side' }))
    expect(viewerStore.getState().viewRequest).toEqual({
      preset: 'side',
      seq: 2,
    })
  })

  it('turns off the landing gear view when there is no landing gear', () => {
    const bundle = makeBundle()
    bundle.nodes = bundle.nodes.filter(
      (n) => !n.id.startsWith('test-plane.landing-gear') && n.parentId === null,
    )
    render(<ViewPresets />)
    setReady(bundle)
    expect(screen.getByRole('button', { name: 'Landing gear' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Top' })).toBeEnabled()
  })

  it('turns the landing gear view off when no gear is drawn', () => {
    render(<ViewPresets />)
    setReady()
    const gear = () => screen.getByRole('button', { name: 'Landing gear' })
    expect(gear()).toBeEnabled()
    act(() => viewerStore.getState().setHidden('test-plane.nose-gear', true))
    expect(gear()).toBeDisabled()
    act(() => viewerStore.getState().isolate('test-plane.nose-gear'))
    expect(gear()).toBeEnabled()
    act(() => viewerStore.getState().isolate('test-plane.engine-alpha'))
    expect(gear()).toBeDisabled()
  })
})

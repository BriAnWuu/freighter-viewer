import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { applyOptions } from '../data/options.ts'
import { makeBundle } from '../data/test-fixtures.ts'
import { viewerStore } from '../state/store.ts'
import { InfoPanel } from './InfoPanel.tsx'
import { VisibilityToolbar } from './VisibilityControls.tsx'

const initial = viewerStore.getState()
afterEach(() => viewerStore.setState(initial, true))

// makeBundle: landing-gear (no geometry) > nose-gear (mesh); engine-alpha (mesh)
function setReady(selectedId: string | null = null) {
  const bundle = makeBundle()
  const options = { engine: 'alpha' }
  act(() =>
    viewerStore.setState({
      status: 'ready',
      bundle,
      options,
      lookups: buildLookups(applyOptions(bundle, options)),
      selectedId,
    }),
  )
}

const visibility = () => viewerStore.getState().visibility

describe('VisibilityToolbar', () => {
  const toolbar = () => screen.getByRole('toolbar', { name: 'Visibility' })
  const button = (name: string) =>
    within(toolbar()).getByRole('button', { name })

  it('renders nothing before the data is loaded', () => {
    const { container } = render(<VisibilityToolbar />)
    expect(container).toBeEmptyDOMElement()
  })

  it('turns both buttons off with nothing selected or hidden', () => {
    render(<VisibilityToolbar />)
    setReady()
    expect(button('Isolate')).toBeDisabled()
    expect(button('Show all')).toBeDisabled()
  })

  it('isolates the selected node, and ends isolation when pressed again', () => {
    render(<VisibilityToolbar />)
    setReady('test-plane.nose-gear')
    fireEvent.click(button('Isolate'))
    expect(visibility().isolatedId).toBe('test-plane.nose-gear')
    expect(button('Isolate')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(button('Isolate'))
    expect(visibility().isolatedId).toBeNull()
  })

  it('isolates a node whose geometry is below it', () => {
    render(<VisibilityToolbar />)
    setReady('test-plane.landing-gear')
    expect(button('Isolate')).toBeEnabled()
  })

  it('shows everything again', () => {
    render(<VisibilityToolbar />)
    setReady()
    act(() => viewerStore.getState().setHidden('test-plane.nose-gear', true))
    fireEvent.click(button('Show all'))
    expect(visibility().hiddenIds.size).toBe(0)
    expect(button('Show all')).toBeDisabled()
  })
})

describe('visibility in the info panel', () => {
  const group = () => screen.getByRole('group', { name: 'Visibility' })
  const button = (name: string) => within(group()).getByRole('button', { name })

  it('hides, shows and isolates the selected node', () => {
    render(<InfoPanel />)
    setReady('test-plane.nose-gear')
    fireEvent.click(button('Hide'))
    expect([...visibility().hiddenIds]).toEqual(['test-plane.nose-gear'])
    expect(button('Hide')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(button('Hide'))
    expect(visibility().hiddenIds.size).toBe(0)
    fireEvent.click(button('Isolate'))
    expect(visibility().isolatedId).toBe('test-plane.nose-gear')
    fireEvent.click(button('Show all'))
    expect(visibility().isolatedId).toBeNull()
  })

  it('zooms to the selected node, unless it is hidden', () => {
    render(<InfoPanel />)
    setReady('test-plane.nose-gear')
    fireEvent.click(button('Zoom to'))
    expect(viewerStore.getState().viewRequest).toMatchObject({
      preset: 'zoom',
      nodeId: 'test-plane.nose-gear',
    })
    fireEvent.click(button('Hide'))
    expect(button('Zoom to')).toBeDisabled()
    expect(button('Zoom to')).toHaveAttribute(
      'title',
      'Hidden: show it to zoom to it',
    )
  })

  it('locks Hide under a hidden ancestor', () => {
    render(<InfoPanel />)
    setReady('test-plane.nose-gear')
    act(() => viewerStore.getState().setHidden('test-plane.landing-gear', true))
    expect(button('Hide')).toBeDisabled()
    expect(button('Hide')).toHaveAttribute(
      'title',
      'Hidden with test-plane.landing-gear',
    )
    expect(button('Zoom to')).toBeDisabled()
  })

  it('has no controls for the aircraft until something is hidden', () => {
    render(<InfoPanel />)
    setReady()
    expect(screen.queryByRole('group', { name: 'Visibility' })).toBeNull()
    act(() => viewerStore.getState().isolate('test-plane.engine-alpha'))
    expect(
      within(group())
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Show all'])
  })
})

import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { applyOptions } from '../data/options.ts'
import { makeBundle } from '../data/test-fixtures.ts'
import { viewerStore } from '../state/store.ts'
import { HierarchyTree } from './HierarchyTree.tsx'

const initial = viewerStore.getState()
afterEach(() => viewerStore.setState(initial, true))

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

const row = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^${name}`) })
const queryRow = (name: string) =>
  screen.queryByRole('button', { name: new RegExp(`^${name}`) })

describe('HierarchyTree', () => {
  it('renders nothing before the data is loaded', () => {
    const { container } = render(<HierarchyTree />)
    expect(container).toBeEmptyDOMElement()
  })

  it('lists the top-level nodes, closed', () => {
    render(<HierarchyTree />)
    setReady()
    const tree = screen.getByRole('navigation', { name: 'Component hierarchy' })
    expect(
      within(tree).getByText('test-plane.landing-gear'),
    ).toBeInTheDocument()
    expect(
      within(tree).getByText('test-plane.engine-alpha'),
    ).toBeInTheDocument()
    expect(queryRow('test-plane.nose-gear')).toBeNull()
  })

  it('opens and closes a branch', () => {
    render(<HierarchyTree />)
    setReady()
    const toggle = screen.getByRole('button', {
      name: 'Expand test-plane.landing-gear',
    })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(row('test-plane.nose-gear')).toBeInTheDocument()
    fireEvent.click(
      screen.getByRole('button', { name: 'Collapse test-plane.landing-gear' }),
    )
    expect(queryRow('test-plane.nose-gear')).toBeNull()
  })

  it('selects a node on click and marks it', () => {
    render(<HierarchyTree />)
    setReady()
    fireEvent.click(row('test-plane.landing-gear'))
    expect(viewerStore.getState().selectedId).toBe('test-plane.landing-gear')
    expect(row('test-plane.landing-gear')).toHaveAttribute(
      'aria-current',
      'true',
    )
  })

  it('opens the ancestors of a selection made elsewhere', () => {
    render(<HierarchyTree />)
    setReady('test-plane.nose-gear')
    expect(row('test-plane.nose-gear')).toHaveAttribute('aria-current', 'true')
  })

  it('hovers the node under the pointer, for the 3D highlight', () => {
    render(<HierarchyTree />)
    setReady()
    fireEvent.pointerEnter(row('test-plane.landing-gear'))
    expect(viewerStore.getState().hoveredId).toBe('test-plane.landing-gear')
    fireEvent.pointerLeave(row('test-plane.landing-gear'))
    expect(viewerStore.getState().hoveredId).toBeNull()
  })

  it('follows the option selection', () => {
    render(<HierarchyTree />)
    setReady()
    act(() => viewerStore.getState().setOption('engine', 'beta'))
    expect(queryRow('test-plane.engine-alpha')).toBeNull()
  })

  it('shows the ATA chapter', () => {
    render(<HierarchyTree />)
    setReady()
    expect(row('test-plane.landing-gear')).toHaveTextContent('ATA 32')
  })
})

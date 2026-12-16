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

  it('hides and shows a node from its row', () => {
    render(<HierarchyTree />)
    setReady()
    const eye = screen.getByRole('button', {
      name: 'Hide test-plane.engine-alpha',
    })
    expect(eye).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(eye)
    expect([...viewerStore.getState().visibility.hiddenIds]).toEqual([
      'test-plane.engine-alpha',
    ])
    expect(eye).toHaveAttribute('aria-pressed', 'true')
    expect(eye.closest('.hierarchy-row')).toHaveClass('hierarchy-row--undrawn')
    fireEvent.click(eye)
    expect(viewerStore.getState().visibility.hiddenIds.size).toBe(0)
  })

  it('offers no show/hide button for a node with nothing to draw', () => {
    const bundle = makeBundle()
    bundle.nodes[1].geometry = 'none' // nose gear: then landing gear has none
    act(() =>
      viewerStore.setState({
        status: 'ready',
        bundle,
        options: { engine: 'alpha' },
        lookups: buildLookups(applyOptions(bundle, { engine: 'alpha' })),
      }),
    )
    render(<HierarchyTree />)
    expect(
      screen.queryByRole('button', { name: 'Hide test-plane.landing-gear' }),
    ).toBeNull()
    expect(
      screen.getByRole('button', { name: 'Hide test-plane.engine-alpha' }),
    ).toBeInTheDocument()
  })

  it('locks the rows under a hidden node, naming it', () => {
    render(<HierarchyTree />)
    setReady('test-plane.nose-gear')
    act(() => viewerStore.getState().setHidden('test-plane.landing-gear', true))
    const eye = screen.getByRole('button', {
      name: 'Hide test-plane.nose-gear',
    })
    expect(eye).toBeDisabled()
    expect(eye).toHaveAttribute('title', 'Hidden with test-plane.landing-gear')
    expect(eye.closest('.hierarchy-row')).toHaveClass('hierarchy-row--undrawn')
  })

  it('dims and locks the rows outside an isolated node', () => {
    render(<HierarchyTree />)
    setReady()
    act(() => viewerStore.getState().isolate('test-plane.engine-alpha'))
    const gear = screen.getByRole('button', {
      name: 'Hide test-plane.landing-gear',
    })
    expect(gear).toBeDisabled()
    expect(gear).toHaveAttribute('title', 'Outside the isolated part')
    expect(gear.closest('.hierarchy-row')).toHaveClass('hierarchy-row--undrawn')
    const engine = screen.getByRole('button', {
      name: 'Hide test-plane.engine-alpha',
    })
    expect(engine).toBeEnabled()
    expect(engine.closest('.hierarchy-row')).not.toHaveClass(
      'hierarchy-row--undrawn',
    )
  })

  it('shows the ATA chapter', () => {
    render(<HierarchyTree />)
    setReady()
    expect(row('test-plane.landing-gear')).toHaveTextContent('ATA 32')
  })

  describe('search', () => {
    const box = () =>
      screen.getByRole('combobox', { name: 'Search components' })
    const type = (text: string) =>
      fireEvent.change(box(), { target: { value: text } })

    const option = (name: string) =>
      screen.getByRole('option', { name: new RegExp(`^${name}`) })
    const results = () =>
      within(screen.getByRole('listbox', { name: 'Search results' }))
        .getAllByRole('option')
        .map((b) => b.textContent)

    it('lists the matches, best first, in place of the tree', () => {
      render(<HierarchyTree />)
      setReady()
      // Both names hold "gear" as a word: equal matches keep bundle order.
      type('gear')
      expect(results()).toEqual([
        'test-plane.landing-gearATA 32system',
        'test-plane.nose-gearATA 32assembly · in test-plane.landing-gear',
      ])
      expect(screen.getByText('2 matches')).toBeInTheDocument()
      expect(queryRow('test-plane.engine-alpha')).toBeNull()
      expect(screen.queryByRole('button', { name: /^Expand/ })).toBeNull()
    })

    it('shows the kind, ATA chapter and parent of each result', () => {
      render(<HierarchyTree />)
      setReady()
      type('nose')
      expect(results()).toEqual([
        'test-plane.nose-gearATA 32assembly · in test-plane.landing-gear',
      ])
    })

    it('marks the matched words', () => {
      render(<HierarchyTree />)
      setReady()
      type('nose')
      expect(
        option('test-plane.nose-gear').querySelector('mark'),
      ).toHaveTextContent('nose')
    })

    it('says why a result matched when its name does not show it', () => {
      const bundle = makeBundle()
      bundle.nodes[1]!.aliases = ['front wheels']
      bundle.nodes[2]!.description = 'Turbofan engine.'
      act(() =>
        viewerStore.setState({
          status: 'ready',
          bundle,
          options: { engine: 'alpha' },
          lookups: buildLookups(applyOptions(bundle, { engine: 'alpha' })),
        }),
      )
      render(<HierarchyTree />)
      type('wheels')
      expect(option('test-plane.nose-gear')).toHaveTextContent(
        'also called front wheels',
      )
      type('turbofan')
      expect(option('test-plane.engine-alpha')).toHaveTextContent(
        'in description',
      )
    })

    it('selects a result and keeps the list; the tree opens at it afterwards', () => {
      render(<HierarchyTree />)
      setReady()
      type('nose')
      fireEvent.click(option('test-plane.nose-gear'))
      expect(viewerStore.getState().selectedId).toBe('test-plane.nose-gear')
      expect(option('test-plane.nose-gear')).toHaveAttribute(
        'aria-current',
        'true',
      )
      type('')
      // Back in the tree, with the branch open at the selection.
      expect(row('test-plane.nose-gear')).toHaveAttribute(
        'aria-current',
        'true',
      )
      expect(
        screen.getByRole('button', {
          name: 'Collapse test-plane.landing-gear',
        }),
      ).toBeInTheDocument()
    })

    it('lights a result up in 3D on hover', () => {
      render(<HierarchyTree />)
      setReady()
      type('nose')
      fireEvent.pointerEnter(option('test-plane.nose-gear'))
      expect(viewerStore.getState().hoveredId).toBe('test-plane.nose-gear')
      fireEvent.pointerLeave(option('test-plane.nose-gear'))
      expect(viewerStore.getState().hoveredId).toBeNull()
    })

    it('says when nothing matches', () => {
      render(<HierarchyTree />)
      setReady()
      type('zzz')
      expect(screen.getByText('No components match.')).toBeInTheDocument()
      expect(queryRow('test-plane.landing-gear')).toBeNull()
    })

    it('clears with Escape and shows the whole tree again', () => {
      render(<HierarchyTree />)
      setReady()
      type('nose')
      fireEvent.keyDown(box(), { key: 'Escape' })
      expect(box()).toHaveValue('')
      expect(viewerStore.getState().searchQuery).toBe('')
      expect(row('test-plane.engine-alpha')).toBeInTheDocument()
      expect(screen.queryByText(/match/)).toBeNull()
    })

    it('ignores a query with no letters or digits', () => {
      render(<HierarchyTree />)
      setReady()
      type(' - ')
      expect(row('test-plane.engine-alpha')).toBeInTheDocument()
      expect(screen.queryByText(/match/)).toBeNull()
    })
  })
})

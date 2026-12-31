import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { applyOptions } from '../data/options.ts'
import type { AircraftBundle } from '../data/schema.ts'
import { makeBundle, makeNode } from '../data/test-fixtures.ts'
import { viewerStore } from '../state/store.ts'
import { InfoPanel } from './InfoPanel.tsx'

const initial = viewerStore.getState()
afterEach(() => viewerStore.setState(initial, true))

function bundleWithDetails(): AircraftBundle {
  const bundle = makeBundle()
  bundle.sources[0] = { ...bundle.sources[0], url: 'https://example.test/ac' }
  bundle.aircraft.summary = 'A test aircraft.'
  bundle.aircraft.specifications = [
    {
      confidence: 'manufacturer',
      citations: [{ source: 'test-source', locator: 'p. 7', note: null }],
      basis: null,
      key: 'overall-length',
      when: {},
      label: 'Overall length',
      value: 58.82,
      unit: 'm',
      condition: null,
      notes: null,
    },
  ]
  bundle.nodes[1] = makeNode(
    'test-plane.nose-gear',
    'test-plane.landing-gear',
    {
      name: 'Nose gear',
      description: 'Gear under the nose.',
      function: 'Steers on the ground.',
      zone: '711',
      areas: ['700'],
      specifications: [
        {
          confidence: 'manufacturer',
          citations: [
            { source: 'test-source', locator: '§7-2-0 p. 5', note: 'Table.' },
          ],
          basis: null,
          key: 'tire-size',
          when: {},
          label: 'Tyre size',
          value: '1050x395R16',
          unit: null,
          condition: 'standard tyres',
          notes: null,
        },
        {
          confidence: 'estimated',
          citations: [],
          basis: 'Scaled from the side view.',
          key: 'leg-length',
          when: {},
          label: 'Leg length',
          value: 2.4,
          unit: 'm',
          condition: null,
          notes: null,
        },
      ],
    },
  )
  bundle.nodes[0] = { ...bundle.nodes[0], name: 'Landing gear' }
  bundle.relationships[0] = {
    ...bundle.relationships[0],
    description: 'Gear bay link.',
    citations: [{ source: 'test-source', locator: 'p. 9', note: null }],
  }
  bundle.nodes.push(
    makeNode('test-plane.planned-part', 'test-plane.landing-gear', {
      confidence: null,
      citations: [],
      status: 'planned',
    }),
  )
  return bundle
}

function setReady(selectedId: string | null) {
  const bundle = bundleWithDetails()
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

const panel = () => screen.getByRole('region', { name: 'Details' })

describe('InfoPanel', () => {
  it('renders nothing before the data is loaded', () => {
    const { container } = render(<InfoPanel />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the aircraft and its specifications with nothing selected', () => {
    render(<InfoPanel />)
    setReady(null)
    expect(
      within(panel()).getByRole('heading', { name: 'Test Plane' }),
    ).toBeInTheDocument()
    expect(screen.getByText('A test aircraft.')).toBeInTheDocument()
    expect(screen.getByText('Overall length')).toBeInTheDocument()
    expect(screen.getByText('58.82 m')).toBeInTheDocument()
  })

  it('shows the selected node: name, facts, description and function', () => {
    render(<InfoPanel />)
    setReady('test-plane.nose-gear')
    expect(
      screen.getByRole('heading', { name: 'Nose gear' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText('assembly · ATA 32 · zone 711 · research draft'),
    ).toBeInTheDocument()
    expect(screen.getByText('Gear under the nose.')).toBeInTheDocument()
    expect(screen.getByText('Steers on the ground.')).toBeInTheDocument()
  })

  it('shows a specification with its condition and citation', () => {
    render(<InfoPanel />)
    setReady('test-plane.nose-gear')
    const spec = screen.getByText('Tyre size').closest('li')!
    expect(within(spec).getByText('1050x395R16')).toBeInTheDocument()
    expect(within(spec).getByText('standard tyres')).toBeInTheDocument()
    expect(within(spec).getByText(/Manufacturer/)).toBeInTheDocument()
    expect(
      within(spec).getByRole('button', { name: 'Test source' }),
    ).toBeInTheDocument()
    const link = within(spec).getByRole('link', {
      name: 'Open Test source (new tab)',
    })
    expect(link).toHaveAttribute('href', 'https://example.test/ac')
    expect(link).toHaveAttribute('target', '_blank')
    expect(within(spec).getByText(/§7-2-0 p\. 5/)).toBeInTheDocument()
    expect(within(spec).getByText('(Table.)')).toBeInTheDocument()
  })

  it('shows the areas with the scheme’s own evidence, not the node’s', () => {
    render(<InfoPanel />)
    setReady('test-plane.nose-gear')
    const heading = screen.getByRole('heading', { name: 'Area' })
    expect(screen.getByText('Landing gear (700)')).toBeInTheDocument()
    const evidence = heading.parentElement!.querySelectorAll('.info-evidence')
    const areaEvidence = [...evidence].find((e) =>
      e.textContent?.includes('fig. 1'),
    )!
    expect(
      within(areaEvidence as HTMLElement).getByText(/General engineering/i),
    ).toBeInTheDocument()
  })

  it('has no area section for a node without areas', () => {
    render(<InfoPanel />)
    setReady('test-plane.landing-gear')
    expect(screen.queryByRole('heading', { name: 'Area' })).toBeNull()
  })

  it('shows related nodes from both ends, with description and source', () => {
    render(<InfoPanel />)
    setReady('test-plane.landing-gear')
    const related = screen.getByRole('heading', { name: 'Related' })
      .nextElementSibling as HTMLElement
    expect(within(related).getByText('Carries')).toBeInTheDocument()
    expect(
      within(related).getByRole('button', { name: 'Nose gear' }),
    ).toBeInTheDocument()
    expect(within(related).getByText('Gear bay link.')).toBeInTheDocument()
    expect(
      within(related).getByText(/General engineering/i),
    ).toBeInTheDocument()
    expect(within(related).getByText(/p\. 9/)).toBeInTheDocument()

    act(() => viewerStore.getState().select('test-plane.nose-gear'))
    const fromLeg = screen.getByRole('heading', { name: 'Related' })
      .nextElementSibling as HTMLElement
    expect(within(fromLeg).getByText('Attached to')).toBeInTheDocument()
    expect(
      within(fromLeg).getByRole('button', { name: 'Landing gear' }),
    ).toBeInTheDocument()
  })

  it('selects a related node on click, and lights it up on hover', () => {
    render(<InfoPanel />)
    setReady('test-plane.landing-gear')
    const button = screen.getByRole('button', { name: 'Nose gear' })
    fireEvent.pointerEnter(button)
    expect(viewerStore.getState().hoveredId).toBe('test-plane.nose-gear')
    fireEvent.pointerLeave(button)
    expect(viewerStore.getState().hoveredId).toBeNull()
    fireEvent.focus(button)
    expect(viewerStore.getState().hoveredId).toBe('test-plane.nose-gear')
    fireEvent.click(button)
    expect(viewerStore.getState().selectedId).toBe('test-plane.nose-gear')
    expect(viewerStore.getState().hoveredId).toBeNull()
    expect(
      screen.getByRole('heading', { level: 2, name: 'Nose gear' }),
    ).toBeInTheDocument()
  })

  it('shows an ancestor’s relationships apart, opened when the node has none', () => {
    render(<InfoPanel />)
    setReady('test-plane.planned-part')
    const through = screen
      .getByText('Through Landing gear (1)')
      .closest('details')!
    expect(through).toHaveAttribute('open')
    expect(
      within(through).getByRole('button', { name: 'Nose gear' }),
    ).toBeInTheDocument()

    // The nose gear has its own, and the one through its parent leads back
    // to itself, so there is no Through section.
    act(() => viewerStore.getState().select('test-plane.nose-gear'))
    expect(screen.queryByText(/^Through /)).toBeNull()
  })

  it('says when a node has no relationships', () => {
    render(<InfoPanel />)
    setReady('test-plane.planned-part')
    expect(
      screen.getByText('No relationships recorded yet.'),
    ).toBeInTheDocument()
  })

  it('opens a citation’s source in the Sources tab', () => {
    render(<InfoPanel />)
    setReady('test-plane.nose-gear')
    const spec = screen.getByText('Tyre size').closest('li')!
    fireEvent.click(within(spec).getByRole('button', { name: 'Test source' }))
    expect(viewerStore.getState().panel).toBe('sources')
    expect(viewerStore.getState().sourcesTarget).toEqual({
      source: 'test-source',
    })
  })

  it('says when the 3D view draws the node as a schematic symbol', () => {
    render(<InfoPanel />)
    setReady('test-plane.nose-gear')
    expect(screen.queryByText(/Schematic, estimated/)).toBeNull()
    act(() =>
      viewerStore.setState({ schematicIds: new Set(['test-plane.nose-gear']) }),
    )
    expect(screen.getByText(/Schematic, estimated/)).toBeInTheDocument()
  })

  it('marks an estimate clearly and shows its basis', () => {
    render(<InfoPanel />)
    setReady('test-plane.nose-gear')
    const spec = screen.getByText('Leg length').closest('li')!
    const badge = within(spec).getByText('Estimated')
    expect(badge).toHaveClass('confidence--estimated')
    expect(badge).toHaveTextContent('Confidence: Estimated')
    expect(
      within(spec).getByText('Scaled from the side view.'),
    ).toBeInTheDocument()
  })

  it('says when a node has no evidence or details yet', () => {
    render(<InfoPanel />)
    setReady('test-plane.planned-part')
    expect(screen.getByText('Not yet sourced')).toBeInTheDocument()
    expect(screen.getByText('No description recorded yet.')).toBeInTheDocument()
    expect(
      screen.getByText('No specifications recorded yet.'),
    ).toBeInTheDocument()
  })

  it('selects an ancestor, or the aircraft, from the path', () => {
    render(<InfoPanel />)
    setReady('test-plane.nose-gear')
    const path = screen.getByRole('navigation', {
      name: 'Location in the hierarchy',
    })
    fireEvent.click(within(path).getByRole('button', { name: 'Landing gear' }))
    expect(viewerStore.getState().selectedId).toBe('test-plane.landing-gear')
    fireEvent.click(within(path).getByRole('button', { name: 'T-1' }))
    expect(viewerStore.getState().selectedId).toBeNull()
    expect(
      screen.getByRole('heading', { name: 'Test Plane' }),
    ).toBeInTheDocument()
  })
})

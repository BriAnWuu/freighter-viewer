import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { makeBundle, makeNode } from '../data/test-fixtures.ts'
import { viewerStore } from '../state/store.ts'
import { HierarchyTree } from './HierarchyTree.tsx'

const initial = viewerStore.getState()
afterEach(() => viewerStore.setState(initial, true))

//   gear (32)
//   ├── nose-gear (32)
//   └── wheel-well (53)
//   controls (27)
//   └── rudder (27)
beforeEach(() => {
  const bundle = {
    ...makeBundle(),
    nodes: [
      makeNode('p.gear', null, { name: 'Gear', ata: '32' }),
      makeNode('p.nose-gear', 'p.gear', { name: 'Nose gear', ata: '32' }),
      makeNode('p.wheel-well', 'p.gear', { name: 'Wheel well', ata: '53' }),
      makeNode('p.controls', null, { name: 'Controls', ata: '27' }),
      makeNode('p.rudder', 'p.controls', { name: 'Rudder', ata: '27-20' }),
    ],
    ataChapters: {
      '27': 'Flight controls',
      '32': 'Landing gear',
      '53': 'Fuselage',
    },
  }
  viewerStore.setState({
    status: 'ready',
    bundle,
    options: {},
    lookups: buildLookups(bundle),
  })
})

const tree = () =>
  screen.getByRole('navigation', { name: 'Component hierarchy' })
const rowNames = () =>
  [...tree().querySelectorAll('.hierarchy-name')].map((e) => e.textContent)
const chip = (name: string) => screen.getByRole('button', { name })
const openFilter = () => fireEvent.click(screen.getByText('Filter'))

describe('filter controls', () => {
  it('offers a chip for each chapter in use, with its title', () => {
    render(<HierarchyTree />)
    openFilter()
    const group = screen.getByRole('group', { name: 'ATA chapter' })
    expect(
      within(group)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual([
      'ATA 27 Flight controls',
      'ATA 32 Landing gear',
      'ATA 53 Fuselage',
    ])
    expect(chip('ATA 27 Flight controls')).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })

  it('narrows the tree to the matches and the branches leading to them', () => {
    render(<HierarchyTree />)
    expect(rowNames()).toEqual(['Gear', 'Controls'])
    openFilter()
    fireEvent.click(chip('ATA 53 Fuselage'))
    expect(chip('ATA 53 Fuselage')).toHaveAttribute('aria-pressed', 'true')
    // The gear row is opened and muted: it only leads to the wheel well.
    expect(rowNames()).toEqual(['Gear', 'Wheel well'])
    const gearRow = screen.getByText('Gear').closest('.hierarchy-row')
    expect(gearRow).toHaveClass('hierarchy-row--context')
    const wellRow = screen.getByText('Wheel well').closest('.hierarchy-row')
    expect(wellRow).not.toHaveClass('hierarchy-row--context')
    expect(screen.getByText(': ATA 53')).toBeInTheDocument()
  })

  it('adds up the chosen chapters', () => {
    render(<HierarchyTree />)
    openFilter()
    fireEvent.click(chip('ATA 53 Fuselage'))
    fireEvent.click(chip('ATA 27 Flight controls'))
    expect(rowNames()).toEqual(['Gear', 'Wheel well', 'Controls', 'Rudder'])
    expect(screen.getByText(': ATA 27, 53')).toBeInTheDocument()
  })

  it('keeps a branch the user closed closed until the filter changes', () => {
    render(<HierarchyTree />)
    openFilter()
    fireEvent.click(chip('ATA 53 Fuselage'))
    fireEvent.click(screen.getByRole('button', { name: 'Collapse Gear' }))
    expect(rowNames()).toEqual(['Gear'])
    fireEvent.click(chip('ATA 27 Flight controls'))
    expect(rowNames()).toEqual(['Gear', 'Wheel well', 'Controls', 'Rudder'])
  })

  it('narrows the search results, and says so', () => {
    render(<HierarchyTree />)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'e' } })
    expect(screen.getByText('4 matches')).toBeInTheDocument()
    openFilter()
    fireEvent.click(chip('ATA 32 Landing gear'))
    const results = screen.getByRole('listbox', { name: 'Search results' })
    expect(
      within(results)
        .getAllByRole('option')
        .map((o) => o.querySelector('.search-result-name')?.textContent),
    ).toEqual(['Gear', 'Nose gear'])
    expect(screen.getByText('2 matches in the filter')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'rudder' },
    })
    expect(
      screen.getByText('No components match in the filter.'),
    ).toBeInTheDocument()
  })

  it('clears the filter', () => {
    render(<HierarchyTree />)
    openFilter()
    const clear = screen.getByRole('button', { name: 'Clear filter' })
    expect(clear).toBeDisabled()
    fireEvent.click(chip('ATA 27 Flight controls'))
    fireEvent.click(clear)
    expect(viewerStore.getState().filter.ata.size).toBe(0)
    expect(rowNames()).toEqual(['Gear', 'Controls'])
    expect(clear).toBeDisabled()
  })
})

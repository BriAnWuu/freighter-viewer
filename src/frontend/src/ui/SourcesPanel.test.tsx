import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { applyOptions } from '../data/options.ts'
import { makeBundle } from '../data/test-fixtures.ts'
import { viewerStore } from '../state/store.ts'
import { DetailsColumn } from './DetailsColumn.tsx'

const initial = viewerStore.getState()
afterEach(() => viewerStore.setState(initial, true))

function setReady() {
  const bundle = makeBundle()
  bundle.sources[0] = {
    ...bundle.sources[0],
    url: 'https://example.test/doc',
    revision: 'Rev 3',
    revisionDate: '2026-12-01',
    license: 'Cite and link only.',
    documentNumber: 'T-1',
  }
  bundle.nodes[1] = {
    ...bundle.nodes[1],
    name: 'Nose gear',
    citations: [{ source: 'test-source', locator: 'p. 4', note: 'Gear.' }],
  }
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

const tab = (name: string) => screen.getByRole('tab', { name })
const sourceCard = (title: string) =>
  within(screen.getByRole('region', { name: 'Sources' }))
    .getByText(title)
    .closest('li')!

describe('details column', () => {
  it('shows Details first, and switches tabs on click', () => {
    render(<DetailsColumn />)
    setReady()
    expect(tab('Details')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('region', { name: 'Details' })).toBeInTheDocument()
    fireEvent.click(tab('Sources'))
    expect(tab('Sources')).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('region', { name: 'Details' })).toBeNull()
    expect(screen.getByRole('region', { name: 'Sources' })).toBeInTheDocument()
  })

  it('moves between tabs with the arrow keys, Home and End', () => {
    render(<DetailsColumn />)
    setReady()
    fireEvent.keyDown(tab('Details'), { key: 'ArrowRight' })
    expect(viewerStore.getState().panel).toBe('sources')
    expect(tab('Sources')).toHaveFocus()
    fireEvent.keyDown(tab('Sources'), { key: 'ArrowRight' })
    expect(viewerStore.getState().panel).toBe('glossary')
    expect(tab('Glossary')).toHaveFocus()
    fireEvent.keyDown(tab('Glossary'), { key: 'ArrowRight' })
    expect(viewerStore.getState().panel).toBe('details')
    fireEvent.keyDown(tab('Details'), { key: 'ArrowLeft' })
    expect(viewerStore.getState().panel).toBe('glossary')
    fireEvent.keyDown(tab('Glossary'), { key: 'Home' })
    expect(viewerStore.getState().panel).toBe('details')
    fireEvent.keyDown(tab('Details'), { key: 'End' })
    expect(viewerStore.getState().panel).toBe('glossary')
  })

  it('goes back to Details when a part is selected', () => {
    render(<DetailsColumn />)
    setReady()
    fireEvent.click(tab('Sources'))
    act(() => viewerStore.getState().select('test-plane.nose-gear'))
    expect(tab('Details')).toHaveAttribute('aria-selected', 'true')
  })
})

describe('sources panel', () => {
  it('describes each source, folded, with its citation count', () => {
    render(<DetailsColumn />)
    setReady()
    fireEvent.click(tab('Sources'))
    const card = sourceCard('Test source')
    expect(within(card).getByText('6 citations')).toBeInTheDocument()
    expect(card.querySelector('details')).not.toHaveAttribute('open')
    expect(
      within(card).getByText('Aircraft characteristics, T-1'),
    ).toBeInTheDocument()
    expect(within(card).getByText('Rev 3, 2026-12-01')).toBeInTheDocument()
    expect(within(card).getByText('Cite and link only.')).toBeInTheDocument()
    expect(
      within(card).getByRole('link', { name: 'Open the document ↗' }),
    ).toHaveAttribute('href', 'https://example.test/doc')
  })

  it('lists what cites it by part, with locators', () => {
    render(<DetailsColumn />)
    setReady()
    fireEvent.click(tab('Sources'))
    const card = sourceCard('Test source')
    const part = within(card).getByRole('button', { name: 'Nose gear' })
    const entry = part.parentElement!
    expect(
      within(entry).getByText('Description and function'),
    ).toBeInTheDocument()
    expect(within(entry).getByText(/· p\. 4/)).toBeInTheDocument()
    expect(within(entry).getByText('(Gear.)')).toBeInTheDocument()
  })

  it('selects a citing part and shows its details', () => {
    render(<DetailsColumn />)
    setReady()
    fireEvent.click(tab('Sources'))
    fireEvent.click(screen.getByRole('button', { name: 'Nose gear' }))
    expect(viewerStore.getState().selectedId).toBe('test-plane.nose-gear')
    expect(viewerStore.getState().panel).toBe('details')
  })

  it('opens the source it was asked to', () => {
    render(<DetailsColumn />)
    setReady()
    act(() => viewerStore.getState().showSources({ source: 'test-source' }))
    const card = sourceCard('Test source')
    expect(card.querySelector('details')).toHaveAttribute('open')
  })

  it('explains each confidence level, with how many records carry it', () => {
    render(<DetailsColumn />)
    setReady()
    fireEvent.click(tab('Sources'))
    const levels = screen.getByRole('region', { name: 'Confidence levels' })
    const manufacturer = levels.querySelector('#confidence-manufacturer')!
    expect(manufacturer).toHaveTextContent('Manufacturer4 records')
    expect(manufacturer).toHaveTextContent(
      'Needs a citation of a manufacturer document.',
    )
    expect(levels.querySelector('#confidence-estimated')).toHaveTextContent(
      'Needs a stated basis',
    )
    // No planned records here, so no "Not yet sourced" entry.
    expect(levels.querySelector('#confidence-none')).toBeNull()
  })

  it('opens at a level from a confidence badge in the info panel', () => {
    render(<DetailsColumn />)
    setReady()
    const details = screen.getByRole('region', { name: 'Details' })
    fireEvent.click(
      within(details).getAllByRole('button', {
        name: 'Confidence: Manufacturer',
      })[0],
    )
    expect(tab('Sources')).toHaveAttribute('aria-selected', 'true')
    expect(document.querySelector('#confidence-manufacturer')).toHaveClass(
      'confidence-level--target',
    )
  })
})

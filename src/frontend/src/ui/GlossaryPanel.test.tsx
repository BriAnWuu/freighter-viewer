import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { applyOptions } from '../data/options.ts'
import { makeBundle, makeTerm } from '../data/test-fixtures.ts'
import { viewerStore } from '../state/store.ts'
import { DetailsColumn } from './DetailsColumn.tsx'

const initial = viewerStore.getState()
afterEach(() => viewerStore.setState(initial, true))

function setReady() {
  const bundle = makeBundle()
  bundle.glossary = [
    makeTerm('oleo-strut', {
      term: 'Oleo strut',
      aliases: ['shock strut'],
      definition: 'A shock absorber in a landing gear leg.',
      ata: '32',
    }),
    makeTerm('bogie', {
      term: 'Bogie',
      definition: 'A frame holding several wheels, sprung by an oleo strut.',
      seeAlso: ['oleo-strut'],
    }),
  ]
  bundle.nodes[1] = {
    ...bundle.nodes[1],
    name: 'Nose gear bogie',
    description: 'A leg with a bogie; the bogie turns.',
    function: 'Carries the nose on its oleo strut.',
  }
  bundle.relationships[0] = {
    ...bundle.relationships[0],
    description: 'Hung from the bogie beam.',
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
const glossary = () => screen.getByRole('region', { name: 'Glossary' })
const entryTitles = () =>
  [...glossary().querySelectorAll('.glossary-entry dt')].map(
    (dt) => dt.firstChild?.textContent,
  )

describe('glossary tab', () => {
  it('lists every term alphabetically, without citations', () => {
    render(<DetailsColumn />)
    setReady()
    fireEvent.click(tab('Glossary'))
    expect(viewerStore.getState().panel).toBe('glossary')
    expect(entryTitles()).toEqual(['Bogie', 'Oleo strut'])
    const oleo = glossary().querySelector('#term-oleo-strut')!
    expect(within(oleo as HTMLElement).getByText('ATA 32')).toBeInTheDocument()
    expect(
      within(oleo as HTMLElement).getByText('Also called shock strut.'),
    ).toBeInTheDocument()
    // ADR 0006: no confidence badge or locator beside a definition.
    expect(glossary().querySelector('.confidence')).toBeNull()
    expect(glossary()).not.toHaveTextContent('p. 9')
  })

  it('searches names, other names and definitions', () => {
    render(<DetailsColumn />)
    setReady()
    fireEvent.click(tab('Glossary'))
    const search = screen.getByRole('searchbox', {
      name: 'Search the glossary',
    })
    fireEvent.change(search, { target: { value: 'shock' } })
    expect(entryTitles()).toEqual(['Oleo strut'])
    fireEvent.change(search, { target: { value: 'wheels' } })
    expect(entryTitles()).toEqual(['Bogie'])
    fireEvent.change(search, { target: { value: 'zzz' } })
    expect(glossary()).toHaveTextContent('No term matches “zzz”.')
  })

  it('links other terms in a definition, and See also opens them', () => {
    render(<DetailsColumn />)
    setReady()
    fireEvent.click(tab('Glossary'))
    const bogie = glossary().querySelector<HTMLElement>('#term-bogie')!
    // Its own name is not linked in its definition; the oleo strut is.
    const links = within(bogie).getAllByRole('button')
    expect(links.map((b) => b.textContent)).toEqual([
      'oleo strut',
      'Oleo strut',
    ])
    fireEvent.click(links[1])
    expect(viewerStore.getState().termId).toBe('oleo-strut')
    expect(glossary().querySelector('#term-oleo-strut')).toHaveClass(
      'glossary-entry--target',
    )
  })
})

describe('term links', () => {
  it('links the first mention of each term in a description', () => {
    render(<DetailsColumn />)
    setReady()
    act(() => viewerStore.getState().select('test-plane.nose-gear'))
    const details = screen.getByRole('region', { name: 'Details' })
    const links = details.querySelectorAll('.term-link')
    // Description: the first "bogie" only; function: "oleo strut";
    // relationship description: "bogie" again, a new paragraph.
    expect([...links].map((l) => l.textContent)).toEqual([
      'bogie',
      'oleo strut',
      'bogie',
    ])
    expect(links[0]).toHaveAttribute(
      'title',
      'Bogie: A frame holding several wheels, sprung by an oleo strut.',
    )
    // The name and headings are never linked.
    const heading = within(details).getByRole('heading', {
      name: 'Nose gear bogie',
    })
    expect(heading.querySelector('.term-link')).toBeNull()
  })

  it('opens the term in the Glossary tab, kept in view by a search', () => {
    render(<DetailsColumn />)
    setReady()
    act(() => viewerStore.getState().select('test-plane.nose-gear'))
    fireEvent.click(screen.getByRole('button', { name: 'oleo strut' }))
    expect(tab('Glossary')).toHaveAttribute('aria-selected', 'true')
    expect(viewerStore.getState().termId).toBe('oleo-strut')
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'bogie' },
    })
    // The target stays listed, alongside what the search finds.
    expect(entryTitles()).toEqual(['Bogie', 'Oleo strut'])
  })
})

describe('sources tab', () => {
  it('lists the glossary terms a source backs, each opening its entry', () => {
    render(<DetailsColumn />)
    setReady()
    fireEvent.click(tab('Sources'))
    const card = within(screen.getByRole('region', { name: 'Sources' }))
      .getByText('Test source')
      .closest('li')!
    expect(within(card).getByText('Glossary')).toBeInTheDocument()
    expect(within(card).getAllByText('· p. 9')).toHaveLength(2)
    fireEvent.click(within(card).getByRole('button', { name: 'Bogie' }))
    expect(viewerStore.getState().panel).toBe('glossary')
    expect(viewerStore.getState().termId).toBe('bogie')
  })
})

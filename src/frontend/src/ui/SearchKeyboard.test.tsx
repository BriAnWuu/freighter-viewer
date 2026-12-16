import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { applyOptions } from '../data/options.ts'
import { makeBundle } from '../data/test-fixtures.ts'
import { viewerStore } from '../state/store.ts'
import { HierarchyTree } from './HierarchyTree.tsx'

const initial = viewerStore.getState()
afterEach(() => viewerStore.setState(initial, true))

function setup() {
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
  render(
    <>
      <input aria-label="Other field" />
      <HierarchyTree />
    </>,
  )
}

const box = () => screen.getByRole('combobox', { name: 'Search components' })
const type = (text: string) =>
  fireEvent.change(box(), { target: { value: text } })
const press = (key: string) => fireEvent.keyDown(box(), { key })
const activeId = () => {
  const id = box().getAttribute('aria-activedescendant')
  return id ? document.getElementById(id)?.textContent : null
}
const state = () => viewerStore.getState()

// "gear" matches, in order: test-plane.landing-gear, test-plane.nose-gear.
describe('search keyboard', () => {
  it('focuses the box with / from outside a text field', () => {
    setup()
    fireEvent.keyDown(document.body, { key: '/' })
    expect(box()).toHaveFocus()
  })

  it('leaves / alone in another text field, or with a modifier', () => {
    setup()
    const other = screen.getByRole('textbox', { name: 'Other field' })
    other.focus()
    fireEvent.keyDown(other, { key: '/' })
    expect(other).toHaveFocus()
    fireEvent.keyDown(document.body, { key: '/', ctrlKey: true })
    expect(box()).not.toHaveFocus()
  })

  it('moves through the results with the arrows, wrapping, lighting each up', () => {
    setup()
    type('gear')
    expect(box()).toHaveAttribute('aria-expanded', 'true')
    expect(activeId()).toBeNull()
    press('ArrowDown')
    expect(activeId()).toMatch(/^test-plane\.landing-gear/)
    expect(state().hoveredId).toBe('test-plane.landing-gear')
    expect(
      screen.getByRole('option', { selected: true, name: /landing-gear/ }),
    ).toBeInTheDocument()
    press('ArrowDown')
    expect(state().hoveredId).toBe('test-plane.nose-gear')
    press('ArrowDown')
    expect(state().hoveredId).toBe('test-plane.landing-gear')
    press('ArrowUp')
    expect(state().hoveredId).toBe('test-plane.nose-gear')
  })

  it('goes to the last result with Up from none', () => {
    setup()
    type('gear')
    press('ArrowUp')
    expect(activeId()).toMatch(/^test-plane\.nose-gear/)
  })

  it('selects the active result with Enter, keeping the list', () => {
    setup()
    type('gear')
    press('ArrowDown')
    press('ArrowDown')
    press('Enter')
    expect(state().selectedId).toBe('test-plane.nose-gear')
    expect(screen.getByRole('listbox')).toBeInTheDocument()
  })

  it('selects the first result with Enter when none is active', () => {
    setup()
    type('gear')
    press('Enter')
    expect(state().selectedId).toBe('test-plane.landing-gear')
  })

  it('starts a new query with no result active', () => {
    setup()
    type('gear')
    press('ArrowDown')
    type('nose')
    expect(activeId()).toBeNull()
    expect(box()).not.toHaveAttribute('aria-activedescendant')
  })

  it('clears the search and the 3D hover with Escape', () => {
    setup()
    type('gear')
    press('ArrowDown')
    press('Escape')
    expect(box()).toHaveValue('')
    expect(state().hoveredId).toBeNull()
    expect(box()).toHaveAttribute('aria-expanded', 'false')
  })

  it('does nothing with the arrows or Enter when nothing matches', () => {
    setup()
    type('zzz')
    press('ArrowDown')
    press('Enter')
    expect(state().selectedId).toBeNull()
    expect(box()).toHaveAttribute('aria-expanded', 'false')
  })
})

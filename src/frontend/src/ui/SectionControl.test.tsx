import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { makeBundle } from '../data/test-fixtures.ts'
import { viewerStore } from '../state/store.ts'
import { SectionControl } from './SectionControl.tsx'

const initial = viewerStore.getState()
afterEach(() => viewerStore.setState(initial, true))

function setReady() {
  act(() =>
    viewerStore.setState({
      lookups: buildLookups(makeBundle()),
      sectionRanges: {
        'fuselage-cross': { min: 0, max: 60, start: 21 },
        wing: { min: 3, max: 30, start: 13.8 },
      },
    }),
  )
}

const menu = () => screen.getByRole('combobox', { name: 'Section view' })

describe('SectionControl', () => {
  it('offers the presets the model has a range for', () => {
    render(<SectionControl />)
    setReady()
    const labels = [...menu().querySelectorAll('option')].map(
      (o) => o.textContent,
    )
    expect(labels).toEqual(['No section', 'Fuselage cross-section', 'Wing'])
  })

  it('shows a preset at its start, moves it, and turns it off', () => {
    render(<SectionControl />)
    setReady()
    expect(screen.queryByRole('slider')).toBeNull()
    fireEvent.change(menu(), { target: { value: 'fuselage-cross' } })
    expect(viewerStore.getState().section).toEqual({
      preset: 'fuselage-cross',
      value: null,
    })
    const slider = screen.getByRole('slider', {
      name: 'Where the fuselage cross-section cuts',
    })
    expect(slider).toHaveValue('21')
    expect(screen.getByText('21.0 m from the nose')).toBeInTheDocument()
    fireEvent.change(slider, { target: { value: '30.5' } })
    expect(viewerStore.getState().section?.value).toBe(30.5)
    expect(screen.getByText('30.5 m from the nose')).toBeInTheDocument()
    fireEvent.change(menu(), { target: { value: '' } })
    expect(viewerStore.getState().section).toBeNull()
    expect(screen.queryByRole('slider')).toBeNull()
  })

  it('keeps a value from a link within the range', () => {
    render(<SectionControl />)
    setReady()
    act(() => viewerStore.setState({ section: { preset: 'wing', value: 99 } }))
    expect(screen.getByRole('slider')).toHaveValue('30')
  })

  it('is off until the model has given its ranges', () => {
    render(<SectionControl />)
    act(() => viewerStore.setState({ lookups: buildLookups(makeBundle()) }))
    expect(menu()).toBeDisabled()
  })
})

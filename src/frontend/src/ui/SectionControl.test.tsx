import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { makeBundle } from '../data/test-fixtures.ts'
import { newSection } from '../state/section.ts'
import { viewerStore } from '../state/store.ts'
import { SectionControl } from './SectionControl.tsx'

const initial = viewerStore.getState()
afterEach(() => viewerStore.setState(initial, true))

function setReady() {
  act(() =>
    viewerStore.setState({
      lookups: buildLookups(makeBundle()),
      sectionRanges: {
        'fuselage-cross': {
          min: 0,
          max: 60,
          start: 21,
          stops: [
            { label: 'the forward cargo door', value: 10 },
            { label: 'the wing box', value: 25 },
          ],
        },
        wing: { min: 3, max: 30, start: 13.8, stops: [] },
      },
    }),
  )
}

const menu = () => screen.getByRole('combobox', { name: 'Section view' })
const faced = () => {
  const request = viewerStore.getState().viewRequest
  return request?.preset === 'section' ? request.seq : null
}

describe('SectionControl', () => {
  it('offers the presets the model has a range for', () => {
    render(<SectionControl />)
    setReady()
    const labels = [...menu().querySelectorAll(':scope > option')].map(
      (o) => o.textContent,
    )
    expect(labels).toEqual([
      'No section',
      'Fuselage cross-section',
      'Wing lengthwise',
    ])
  })

  it('shows a preset at its start, moves it, and turns it off', () => {
    render(<SectionControl />)
    setReady()
    expect(screen.queryByRole('slider')).toBeNull()
    fireEvent.change(menu(), { target: { value: 'fuselage-cross' } })
    expect(viewerStore.getState().section).toEqual(newSection('fuselage-cross'))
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

  it('snaps to a landmark, names it, and steps between them, facing the cut', () => {
    render(<SectionControl />)
    setReady()
    fireEvent.change(menu(), { target: { value: 'fuselage-cross' } })
    const slider = screen.getByRole('slider')
    fireEvent.change(slider, { target: { value: '24.8' } })
    expect(viewerStore.getState().section?.value).toBe(25)
    expect(screen.getByText('At the wing box')).toBeInTheDocument()
    expect(slider).toHaveAttribute('aria-valuetext', 'At the wing box')
    expect(screen.getByRole('button', { name: 'Next landmark' })).toBeDisabled()

    const before = faced()
    fireEvent.click(screen.getByRole('button', { name: 'Previous landmark' }))
    expect(viewerStore.getState().section?.value).toBe(10)
    expect(screen.getByText('At the forward cargo door')).toBeInTheDocument()
    expect(faced()).toBe(before! + 1)
    expect(
      screen.getByRole('button', { name: 'Previous landmark' }),
    ).toBeDisabled()
  })

  it("names what is cut, slices at the preset's thickness, and sets the ghosts", () => {
    render(<SectionControl />)
    setReady()
    fireEvent.change(menu(), { target: { value: 'wing' } })
    const options = screen.getByRole('group', { name: 'Section options' })
    expect(options).not.toHaveTextContent(/Cuts|Wing/)
    // Nothing chosen: no label, no menu, and no whole aircraft to choose.
    expect(screen.queryByRole('combobox', { name: 'Cuts' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Slice 2.5 m' }))
    expect(viewerStore.getState().section?.style).toBe('slice')
    expect(screen.getByRole('button', { name: 'Slice 2.5 m' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.queryByRole('slider', { name: /Thickness/ })).toBeNull()

    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Show what is cut away' }),
    )
    expect(viewerStore.getState().section?.ghosts).toBe(false)

    const before = faced()
    fireEvent.click(screen.getByRole('button', { name: 'Face the cut' }))
    expect(faced()).toBe(before! + 1)
  })

  it("offers a chosen node or the preset's own part", () => {
    render(<SectionControl />)
    setReady()
    act(() =>
      viewerStore.setState({
        section: newSection('wing', 'test-plane.landing-gear'),
      }),
    )
    const cuts = screen.getByRole('combobox', { name: 'Cuts' })
    expect(cuts).toHaveValue('test-plane.landing-gear')
    expect([...cuts.querySelectorAll('option')].map((o) => o.value)).toEqual([
      'test-plane.landing-gear',
      '',
    ])
    fireEvent.change(cuts, { target: { value: '' } })
    expect(viewerStore.getState().section?.scopeId).toBeNull()
  })

  it('keeps a value from a link within the range', () => {
    render(<SectionControl />)
    setReady()
    act(() =>
      viewerStore.setState({ section: { ...newSection('wing'), value: 99 } }),
    )
    expect(screen.getByRole('slider')).toHaveValue('30')
  })

  it('is off until the model has given its ranges', () => {
    render(<SectionControl />)
    act(() => viewerStore.setState({ lookups: buildLookups(makeBundle()) }))
    expect(menu()).toBeDisabled()
  })
})

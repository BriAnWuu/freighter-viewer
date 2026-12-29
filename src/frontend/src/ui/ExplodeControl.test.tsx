import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { makeBundle, makeNode } from '../data/test-fixtures.ts'
import { viewerStore } from '../state/store.ts'
import { ExplodeControl } from './ExplodeControl.tsx'

const initial = viewerStore.getState()
afterEach(() => viewerStore.setState(initial, true))

function setReady() {
  const mesh = { geometry: 'mesh' as const }
  const lookups = buildLookups({
    ...makeBundle(),
    nodes: [
      makeNode('p.leg', null, { ...mesh, name: 'Leg' }),
      makeNode('p.strut', 'p.leg', { ...mesh, name: 'Strut' }),
      makeNode('p.wheels', 'p.leg', mesh),
    ],
    relationships: [],
  })
  act(() => viewerStore.setState({ lookups }))
}

const button = () => screen.getByRole('button', { name: 'Explode' })

describe('ExplodeControl', () => {
  it('says what it explodes: the whole aircraft, or the selected assembly', () => {
    render(<ExplodeControl />)
    setReady()
    expect(button()).toHaveAttribute('title', 'Explode the whole aircraft')
    act(() => viewerStore.getState().select('p.strut'))
    expect(button()).toHaveAttribute('title', 'Explode Leg')
  })

  it('turns on with a slider for how far apart, and off again', () => {
    render(<ExplodeControl />)
    setReady()
    expect(screen.queryByRole('slider')).toBeNull()
    fireEvent.click(button())
    expect(button()).toHaveAttribute('aria-pressed', 'true')
    expect(button()).toHaveAttribute(
      'title',
      'Put the whole aircraft back together',
    )
    const slider = screen.getByRole('slider', {
      name: 'How far apart: the whole aircraft',
    })
    expect(slider).toHaveValue('100')
    fireEvent.change(slider, { target: { value: '40' } })
    expect(viewerStore.getState().explode?.factor).toBe(0.4)
    fireEvent.click(button())
    expect(viewerStore.getState().explode).toBeNull()
    expect(screen.queryByRole('slider')).toBeNull()
  })

  it('keeps its scope when the selection changes', () => {
    render(<ExplodeControl />)
    setReady()
    act(() => viewerStore.getState().select('p.leg'))
    fireEvent.click(button())
    act(() => viewerStore.getState().select(null))
    expect(button()).toHaveAttribute('title', 'Put Leg back together')
  })
})

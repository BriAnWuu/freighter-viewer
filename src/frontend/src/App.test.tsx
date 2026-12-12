import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { buildLookups } from './data/lookups.ts'
import { applyOptions } from './data/options.ts'
import { makeBundle } from './data/test-fixtures.ts'
import { viewerStore } from './state/store.ts'

// jsdom has no WebGL, so the 3D scene is replaced by a stub.
vi.mock('./scene/Viewer.tsx', () => ({
  Viewer: () => <div data-testid="viewer" />,
}))

const initial = viewerStore.getState()
afterEach(() => viewerStore.setState(initial, true))

function setReady() {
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
}

describe('App', () => {
  it('shows the title, the scope disclaimer and the viewer', () => {
    render(<App />)
    expect(
      screen.getByRole('heading', { name: 'Freighter Viewer' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/not a maintenance manual/i)).toBeInTheDocument()
    expect(screen.getByTestId('viewer')).toBeInTheDocument()
  })

  it('shows that the data is loading', () => {
    render(<App />)
    act(() => viewerStore.setState({ status: 'loading' }))
    expect(screen.getByText(/loading aircraft data/i)).toBeInTheDocument()
  })

  it('shows why the data could not be loaded', () => {
    render(<App />)
    act(() =>
      viewerStore.setState({
        status: 'error',
        error: { kind: 'network', message: 'HTTP 404.' },
      }),
    )
    expect(screen.getByRole('alert')).toHaveTextContent('HTTP 404.')
  })

  it('shows the aircraft and switches an option', () => {
    render(<App />)
    setReady()
    expect(
      within(screen.getByRole('banner')).getByText('Test Plane'),
    ).toBeInTheDocument()
    const engine = screen.getByLabelText('Engine')
    expect(engine).toHaveValue('alpha')
    fireEvent.change(engine, { target: { value: 'beta' } })
    expect(viewerStore.getState().options).toEqual({ engine: 'beta' })
    expect(engine).toHaveValue('beta')
  })

  it('shows the details of a node selected in the tree', () => {
    render(<App />)
    setReady()
    fireEvent.click(
      screen.getByRole('button', { name: /^test-plane\.landing-gear/ }),
    )
    expect(
      within(screen.getByRole('region', { name: 'Details' })).getByRole(
        'heading',
        { name: 'test-plane.landing-gear' },
      ),
    ).toBeInTheDocument()
  })
})

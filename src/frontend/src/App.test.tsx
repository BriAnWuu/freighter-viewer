import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import App from './App.tsx'

// jsdom has no WebGL, so the 3D scene is replaced by a stub.
vi.mock('./scene/Viewer.tsx', () => ({
  Viewer: () => <div data-testid="viewer" />,
}))

describe('App', () => {
  it('shows the title, the scope disclaimer and the viewer', () => {
    render(<App />)
    expect(
      screen.getByRole('heading', { name: 'Freighter Viewer' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/not a maintenance manual/i)).toBeInTheDocument()
    expect(screen.getByTestId('viewer')).toBeInTheDocument()
  })
})

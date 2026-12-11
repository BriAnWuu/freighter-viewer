import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from './ErrorBoundary.tsx'

function Broken(): never {
  throw new Error('model file missing')
}

describe('ErrorBoundary', () => {
  it('renders the fallback and reports the error', () => {
    const onError = vi.fn()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <div>
        <p>header</p>
        <ErrorBoundary fallback={<p>fallback</p>} onError={onError}>
          <Broken />
        </ErrorBoundary>
      </div>,
    )
    expect(screen.getByText('header')).toBeInTheDocument()
    expect(screen.getByText('fallback')).toBeInTheDocument()
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'model file missing' }),
    )
    log.mockRestore()
  })

  it('renders its children when nothing fails', () => {
    render(
      <ErrorBoundary fallback={<p>fallback</p>}>
        <p>model</p>
      </ErrorBoundary>,
    )
    expect(screen.getByText('model')).toBeInTheDocument()
  })
})

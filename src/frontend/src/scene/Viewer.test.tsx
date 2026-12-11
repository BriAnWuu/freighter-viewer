import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Viewer } from './Viewer.tsx'

// What R3F's Canvas does when WebGLRenderer cannot get a context: it
// rethrows the error while rendering.
const canvas = vi.hoisted(() => ({ fail: false }))
vi.mock('@react-three/fiber', () => ({
  Canvas: () => {
    if (canvas.fail) throw new Error('Error creating WebGL context.')
    return <canvas data-testid="canvas" />
  },
}))
vi.mock('@react-three/drei', () => ({
  Grid: () => null,
  OrbitControls: () => null,
  useProgress: () => ({ active: false, progress: 0 }),
}))

afterEach(() => {
  canvas.fail = false
})

describe('Viewer', () => {
  it('renders the canvas when WebGL works', () => {
    render(<Viewer />)
    expect(screen.getByTestId('canvas')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('explains, in place of the canvas, when WebGL cannot start', () => {
    canvas.fail = true
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<Viewer />)
    expect(screen.queryByTestId('canvas')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(
      /3D view could not start/,
    )
    log.mockRestore()
  })
})

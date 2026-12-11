import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  /** Rendered in place of the children after an error. */
  fallback: ReactNode
  onError?: (error: Error) => void
  children?: ReactNode
}

/**
 * Catches a render error below it, so one failing part (e.g. the model file)
 * does not unmount the whole app. Give it a `key` to reset it.
 */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
    this.props.onError?.(error)
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

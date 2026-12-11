import { useViewer } from '../state/store.ts'

/** What the data layer is doing: loading, failed (with why), or which aircraft. */
export function DataStatus() {
  const status = useViewer((s) => s.status)
  const error = useViewer((s) => s.error)
  const name = useViewer((s) => s.bundle?.aircraft.name)

  if (status === 'loading') {
    return <p className="data-status">Loading aircraft data…</p>
  }
  if (status === 'error' && error) {
    return (
      <p className="data-status data-status--error" role="alert">
        Could not load the aircraft data: {error.message}
      </p>
    )
  }
  if (status === 'ready' && name) {
    return <p className="data-status data-status--name">{name}</p>
  }
  return null
}

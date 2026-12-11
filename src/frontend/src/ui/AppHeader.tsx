import { DataStatus } from './DataStatus.tsx'
import { OptionsControl } from './OptionsControl.tsx'

export function AppHeader() {
  return (
    <header className="app-header">
      <h1>Freighter Viewer</h1>
      <DataStatus />
      <OptionsControl />
      <p className="disclaimer">
        Educational visualization only. Not a maintenance manual or an
        airworthiness reference.
      </p>
    </header>
  )
}

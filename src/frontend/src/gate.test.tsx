// The Phase 2 gate, as a test (CLAUDE.md §7): any component can be found by
// search, with its source shown. On the real A330-200F data, for every node
// under each engine option: type its name in the search box, press Enter,
// and the info panel shows that node with at least one cited source.
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { buildLookups } from './data/lookups.ts'
import { applyOptions, defaultSelection } from './data/options.ts'
import type { AircraftBundle } from './data/schema.ts'
import { viewerStore } from './state/store.ts'

// jsdom has no WebGL, so the 3D scene is replaced by a stub.
vi.mock('./scene/Viewer.tsx', () => ({
  Viewer: () => <div data-testid="viewer" />,
}))

const initial = viewerStore.getState()
afterEach(() => viewerStore.setState(initial, true))

// Not model/test-glb.ts's repoPath: it builds a URL, and under jsdom the
// global URL is jsdom's, which node's fileURLToPath misreads.
const bundlePath = resolve(
  import.meta.dirname,
  '../../../data/dist/a330-200f.json',
)

describe.skipIf(!existsSync(bundlePath))('Phase 2 gate (A330-200F)', () => {
  // skipIf still runs this body, so read only when the file is there.
  if (!existsSync(bundlePath)) return
  const bundle = JSON.parse(readFileSync(bundlePath, 'utf8')) as AircraftBundle
  const engines = bundle.aircraft.options
    .find((o) => o.id === 'engine')!
    .choices.map((c) => c.id)

  it.each(engines)(
    'finds every node by its name and shows its source (%s)',
    (engine) => {
      const options = { ...defaultSelection(bundle.aircraft), engine }
      const lookups = buildLookups(applyOptions(bundle, options))
      act(() =>
        viewerStore.setState({ status: 'ready', bundle, options, lookups }),
      )
      render(<App />)
      const box = screen.getByRole('combobox', { name: 'Search components' })
      const details = screen.getByRole('region', { name: 'Details' })

      const failures: string[] = []
      for (const node of lookups.bundle.nodes) {
        fireEvent.change(box, { target: { value: node.name } })
        fireEvent.keyDown(box, { key: 'Enter' })
        if (viewerStore.getState().selectedId !== node.id) {
          failures.push(`${node.id}: not found first by "${node.name}"`)
          continue
        }
        const heading = within(details).getByRole('heading', { level: 2 })
        const [sources] = within(details).queryAllByRole('list', {
          name: 'Sources',
        })
        const cited = sources ? within(sources).queryAllByRole('listitem') : []
        if (heading.textContent !== node.name || cited.length === 0) {
          failures.push(`${node.id}: no source shown`)
        }
      }
      expect(failures).toEqual([])
      expect(lookups.bundle.nodes.length).toBeGreaterThan(40)
    },
    30_000,
  )
})

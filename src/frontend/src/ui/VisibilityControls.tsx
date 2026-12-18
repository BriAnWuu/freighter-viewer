import { useMemo } from 'react'
import type { AircraftLookups } from '../data/lookups.ts'
import { useViewer } from '../state/store.ts'
import {
  drawableIds,
  hidesAnything,
  lockedReason,
} from '../state/visibility.ts'

/** Nodes with geometry in their subtree, for the current lookups. */
function useDrawable(lookups: AircraftLookups | null): ReadonlySet<string> {
  return useMemo(
    () => (lookups ? drawableIds(lookups) : new Set<string>()),
    [lookups],
  )
}

/**
 * "Isolate" and "Show all" over the 3D view. Isolate works on the selected
 * node and stays pressed while that node is isolated; pressing it again ends
 * the isolation. It is off for a node with nothing to draw (a system with no
 * geometry), which would leave an empty view.
 */
export function VisibilityToolbar() {
  const lookups = useViewer((s) => s.lookups)
  const selectedId = useViewer((s) => s.selectedId)
  const visibility = useViewer((s) => s.visibility)
  const isolate = useViewer((s) => s.isolate)
  const showAll = useViewer((s) => s.showAll)
  const drawable = useDrawable(lookups)
  if (!lookups) return null
  const selected =
    selectedId === null || !drawable.has(selectedId)
      ? undefined
      : lookups.node(selectedId)
  const pressed = selected !== undefined && visibility.isolatedId === selectedId

  return (
    <div className="view-presets" role="toolbar" aria-label="Visibility">
      <button
        type="button"
        aria-pressed={pressed}
        disabled={selected === undefined}
        title={
          selected === undefined
            ? 'Select a part with geometry to isolate it'
            : pressed
              ? 'Show the whole aircraft again'
              : `Show only ${selected.name}`
        }
        onClick={() => isolate(pressed ? null : (selectedId ?? null))}
      >
        Isolate
      </button>
      <button
        type="button"
        disabled={!hidesAnything(visibility)}
        onClick={showAll}
      >
        Show all
      </button>
    </div>
  )
}

/**
 * Hide, Isolate, Zoom to and Show all for the node in the info panel. Zoom to
 * flies the camera to a close-up of the node with the rest of the aircraft
 * still drawn, which is how small parts such as probes and lights are found.
 * Nodes with no geometry in their subtree get only "Show all", when
 * something is hidden.
 */
export function NodeVisibilityActions({
  id,
  lookups,
}: {
  id: string | null
  lookups: AircraftLookups
}) {
  const visibility = useViewer((s) => s.visibility)
  const setHidden = useViewer((s) => s.setHidden)
  const isolate = useViewer((s) => s.isolate)
  const showAll = useViewer((s) => s.showAll)
  const zoomTo = useViewer((s) => s.zoomTo)
  const drawableSet = useDrawable(lookups)
  const node = id === null ? undefined : lookups.node(id)
  const drawable = node !== undefined && drawableSet.has(node.id)
  const filtered = hidesAnything(visibility)
  if (!drawable && !filtered) return null

  const hidden = node !== undefined && visibility.hiddenIds.has(node.id)
  const isolated = node !== undefined && visibility.isolatedId === node.id
  const locked =
    node === undefined ? null : lockedReason(lookups, visibility, node.id)

  return (
    <div className="info-actions" role="group" aria-label="Visibility">
      {node && drawable && (
        <>
          <button
            type="button"
            aria-pressed={hidden}
            disabled={locked !== null}
            title={locked ?? undefined}
            onClick={() => setHidden(node.id, !hidden)}
          >
            Hide
          </button>
          <button
            type="button"
            aria-pressed={isolated}
            onClick={() => isolate(isolated ? null : node.id)}
          >
            Isolate
          </button>
          <button
            type="button"
            disabled={hidden || locked !== null}
            title={
              hidden
                ? 'Hidden: show it to zoom to it'
                : (locked ?? `Show ${node.name} close up`)
            }
            onClick={() => zoomTo(node.id)}
          >
            Zoom to
          </button>
        </>
      )}
      {filtered && (
        <button type="button" onClick={showAll}>
          Show all
        </button>
      )}
    </div>
  )
}

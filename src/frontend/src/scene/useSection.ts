import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo } from 'react'
import type { Object3D } from 'three'
import {
  applySection,
  configuredBounds,
  meshesOf,
  SectionGhosts,
  sectionPlanes,
  sectionPreset,
  sectionRanges,
  sectionScope,
  type SectionClip,
} from '../model/section.ts'
import { sectionValue } from '../state/section.ts'
import { useViewer } from '../state/store.ts'

/**
 * What the section cuts, as node IDs: the node it was turned on with, or
 * the preset's own part, with what lies inside it (D5, model/section.ts
 * `sectionScope`); null with no section. Only these are drawn while it is
 * on. Read from the configured model, whatever is hidden or isolated.
 */
export function useSectionScope(
  scene: Object3D,
  isNodeId: (id: string) => boolean,
): ReadonlySet<string> | null {
  const lookups = useViewer((s) => s.lookups)
  const section = useViewer((s) => s.section)
  const preset = section ? sectionPreset(section.preset) : undefined
  const aircraftId = lookups?.bundle.aircraft.id ?? null
  const cutId =
    preset && aircraftId
      ? (section?.scopeId ?? `${aircraftId}.${preset.extent}`)
      : null
  return useMemo(() => {
    if (!lookups || cutId === null) return null
    return sectionScope(
      scene,
      isNodeId,
      (id) => lookups.node(id) !== undefined,
      lookups,
      cutId,
      new Set(lookups.subtree(cutId).map((n) => n.id)),
    )
  }, [scene, isNodeId, lookups, cutId])
}

/**
 * The section the store asks for, on the model (model/section.ts; the
 * Canvas turns on the renderer's local clipping):
 * - publishes each preset's range and landmarks on what is cut;
 * - cuts the meshes of `scope` (see `useSectionScope`; the rest is not
 *   drawn), with one plane or a slice's two, at its value or its start;
 * - keeps what it cuts away as ghosts, in `ghosts.group`, to be drawn
 *   beside the model.
 * Ranges are read from the configured model, whatever is hidden or
 * isolated. Returns the clip (null with no section, or before the ranges
 * are in) for picking and the camera.
 */
export function useSection(
  scene: Object3D,
  isNodeId: (id: string) => boolean,
  scope: ReadonlySet<string> | null,
): { clip: SectionClip | null; ghosts: SectionGhosts } {
  const lookups = useViewer((s) => s.lookups)
  const section = useViewer((s) => s.section)
  const ranges = useViewer((s) => s.sectionRanges)
  const setSectionRanges = useViewer((s) => s.setSectionRanges)
  const aircraftId = lookups?.bundle.aircraft.id ?? null
  const preset = section ? sectionPreset(section.preset) : undefined
  // Ranges span a chosen node; otherwise each preset's own part.
  const rangeScope = section?.scopeId ?? null

  useLayoutEffect(() => {
    if (!lookups || !aircraftId) return
    const configured = (id: string) => lookups.node(id) !== undefined
    setSectionRanges(
      sectionRanges(
        aircraftId,
        (id, within) =>
          configuredBounds(
            scene,
            isNodeId,
            configured,
            new Set(lookups.subtree(id).map((n) => n.id)),
            within,
          ),
        rangeScope,
      ),
    )
  }, [scene, isNodeId, lookups, aircraftId, rangeScope, setSectionRanges])

  const targets = useMemo(
    () => (scope ? meshesOf(scene, isNodeId, scope) : null),
    [scene, isNodeId, scope],
  )

  const clip = useMemo((): SectionClip | null => {
    const range = section && ranges?.[section.preset]
    if (!section || !preset || !range || !targets) return null
    const planes = sectionPlanes(
      preset,
      sectionValue(section, range),
      section.style,
    )
    return { planes, targets }
  }, [section, preset, ranges, targets])

  const ghosts = useMemo(() => new SectionGhosts(), [])
  useEffect(() => () => ghosts.dispose(), [ghosts])
  const showGhosts = section?.ghosts ?? false

  useLayoutEffect(() => {
    applySection(scene, clip)
    ghosts.sync(clip, scene, showGhosts)
  }, [scene, clip, ghosts, showGhosts])

  // What the planes cut, and where the ghosts are, change as exploded parts
  // move or parts are hidden.
  useFrame(() => {
    if (!clip) return
    applySection(scene, clip)
    ghosts.follow()
  })

  return { clip, ghosts }
}

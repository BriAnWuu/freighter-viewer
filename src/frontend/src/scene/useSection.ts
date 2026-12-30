import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo } from 'react'
import type { Object3D, Plane } from 'three'
import {
  applySection,
  configuredBounds,
  sectionPlane,
  sectionPreset,
  sectionRanges,
} from '../model/section.ts'
import { useViewer } from '../state/store.ts'

/**
 * The section plane the store asks for, or null: its preset at its value,
 * or at the preset's start, kept within the preset's range on the model.
 * Null until the model has published its ranges.
 */
export function useSectionPlane(): Plane | null {
  const section = useViewer((s) => s.section)
  const ranges = useViewer((s) => s.sectionRanges)
  return useMemo(() => {
    const preset = section && sectionPreset(section.preset)
    const range = section && ranges?.[section.preset]
    if (!preset || !range || !section) return null
    const value = Math.min(
      range.max,
      Math.max(range.min, section.value ?? range.start),
    )
    return sectionPlane(preset, value)
  }, [section, ranges])
}

/**
 * Publishes each section preset's range on this model to the store, and
 * clips the model's materials with the current section plane (model/
 * section.ts; the Canvas turns on the renderer's local clipping). Ranges come from the configured model at rest, whatever is
 * hidden, isolated or exploded.
 */
export function useSection(
  scene: Object3D,
  isNodeId: (id: string) => boolean,
): Plane | null {
  const lookups = useViewer((s) => s.lookups)
  const setSectionRanges = useViewer((s) => s.setSectionRanges)
  const plane = useSectionPlane()

  useLayoutEffect(() => {
    if (!lookups) return
    const configured = (id: string) => lookups.node(id) !== undefined
    setSectionRanges(
      sectionRanges(lookups.bundle.aircraft.id, (id) =>
        configuredBounds(
          scene,
          isNodeId,
          configured,
          new Set(lookups.subtree(id).map((n) => n.id)),
        ),
      ),
    )
  }, [scene, isNodeId, lookups, setSectionRanges])

  useLayoutEffect(() => {
    applySection(scene, plane)
  }, [scene, plane])

  // Which meshes the plane cuts changes as exploded parts move.
  useFrame(() => {
    if (plane) applySection(scene, plane)
  })

  return plane
}

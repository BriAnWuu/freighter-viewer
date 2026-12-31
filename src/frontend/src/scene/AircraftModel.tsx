import { useCursor } from '@react-three/drei'
import { useLoader, type ThreeEvent } from '@react-three/fiber'
import { useCallback, useEffect, useLayoutEffect, useMemo } from 'react'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { modelPoints, viewPreset } from '../model/camera.ts'
import { dimensionLines, readMeasures } from '../model/dimensions.ts'
import {
  applyDimming,
  applyHighlight,
  ownMaterials,
} from '../model/highlight.ts'
import { CLICK_SLOP, pickNodeId } from '../model/pick.ts'
import { applyNodeVisibility, modelUrl } from '../model/scene.ts'
import { findSchematic } from '../model/schematic.ts'
import { unclipped } from '../model/section.ts'
import { filterView, isFiltering } from '../state/filter.ts'
import { useViewer } from '../state/store.ts'
import { drawnIds } from '../state/visibility.ts'
import { DimensionsOverlay } from './DimensionsOverlay.tsx'
import { useCameraPresets } from './useCameraPresets.ts'
import { useDoors } from './useDoors.ts'
import { useExplosion } from './useExplosion.ts'
import { useSection, useSectionScope } from './useSection.ts'

/**
 * The aircraft's GLB, loaded with three's own GLTFLoader (the one the model
 * tests use) and the meshopt decoder. Suspends while loading; throws to the
 * nearest error boundary if the file is missing or broken.
 *
 * Hover and click resolve the drawn mesh under the pointer to its node
 * (ADR 0005) and write it to the store; the highlight follows the store, so
 * a selection from the URL or, later, the tree lights up the same way.
 */
export function AircraftModel({ aircraftId }: { aircraftId: string }) {
  const gltf = useLoader(GLTFLoader, modelUrl(aircraftId), (loader) => {
    loader.setMeshoptDecoder(MeshoptDecoder)
  })
  const bundle = useViewer((s) => s.bundle)
  const lookups = useViewer((s) => s.lookups)
  const selectedId = useViewer((s) => s.selectedId)
  const hoveredId = useViewer((s) => s.hoveredId)
  const showDimensions = useViewer((s) => s.showDimensions)
  const exploded = useViewer((s) => s.explode !== null)
  const sectioned = useViewer((s) => s.section !== null)
  const visibility = useViewer((s) => s.visibility)
  const filter = useViewer((s) => s.filter)
  const inside = useViewer((s) => s.inside)
  const select = useViewer((s) => s.select)
  const hover = useViewer((s) => s.hover)

  const nodeIds = useMemo(
    () => new Set(bundle?.nodes.map((n) => n.id)),
    [bundle],
  )
  const isNodeId = useCallback((id: string) => nodeIds.has(id), [nodeIds])

  // The nodes the filter lets through, or null when nothing is filtered.
  const matches = useMemo(
    () =>
      lookups && isFiltering(filter)
        ? filterView(lookups, filter).matches
        : null,
    [lookups, filter],
  )
  const prefer = useMemo(
    () => (matches ? (id: string) => matches.has(id) : undefined),
    [matches],
  )

  // What a section cuts: only that is drawn while one is on.
  const sectionScope = useSectionScope(gltf.scene, isNodeId)

  // The space an interior view is in, and what reaches into it from
  // outside: not drawn there, as the space's walls would tint everything and
  // take every click.
  const around = useMemo(() => {
    const preset = inside ? viewPreset(inside) : null
    if (!preset?.inside || !lookups) return null
    const aircraftId = lookups.bundle.aircraft.id
    return new Set(
      [preset.inside, ...(preset.hides ?? [])].flatMap((slug) =>
        lookups.subtree(`${aircraftId}.${slug}`).map((n) => n.id),
      ),
    )
  }, [inside, lookups])

  // Hide the objects of nodes the current options leave out, the parts the
  // user hid or isolated away, what a section does not cut, and the space
  // the camera is in.
  useLayoutEffect(() => {
    const drawn = lookups ? drawnIds(lookups, visibility) : new Set<string>()
    applyNodeVisibility(
      gltf.scene,
      (id) => nodeIds.has(id),
      (id) => lookups?.node(id) !== undefined,
      (id) =>
        drawn.has(id) &&
        (!sectionScope || sectionScope.has(id)) &&
        !around?.has(id),
    )
  }, [gltf.scene, nodeIds, lookups, visibility, sectionScope, around])

  // Move the parts apart for the exploded view (after the visibility above,
  // which the plan reads).
  const apart = useExplosion(gltf.scene, isNodeId)

  // Open or close the doors about their hinges.
  useDoors(gltf.scene, isNodeId)

  // Tell the info panel which parts are drawn as schematic symbols.
  const setSchematicIds = useViewer((s) => s.setSchematicIds)
  useEffect(() => {
    setSchematicIds(findSchematic(gltf.scene, isNodeId))
    return () => setSchematicIds(null)
  }, [gltf.scene, isNodeId, setSchematicIds])

  // Cut the model with the section, if any. Picking skips what it cuts
  // away: three's raycaster ignores clipping.
  const { clip, ghosts } = useSection(gltf.scene, isNodeId, sectionScope)

  useCursor(hoveredId !== null)

  // Tint the selected and hovered nodes, with everything under them, and
  // fade the parts outside the filter. A selected or hovered part is never
  // faded, so choosing one outside the filter still shows it.
  useLayoutEffect(() => {
    ownMaterials(gltf.scene)
    const subtree = (id: string | null) =>
      new Set(id && lookups ? lookups.subtree(id).map((n) => n.id) : [])
    const selected = subtree(selectedId)
    const hovered = subtree(hoveredId)
    applyHighlight(gltf.scene, isNodeId, selected, hovered)
    applyDimming(
      gltf.scene,
      isNodeId,
      (id) =>
        matches !== null &&
        !matches.has(id) &&
        !selected.has(id) &&
        !hovered.has(id),
    )
  }, [gltf.scene, isNodeId, lookups, selectedId, hoveredId, matches])

  // The overlay measures the whole aircraft, so it is placed around the
  // whole configured model, whatever the user hid. It is off while a part is
  // isolated: its lines would pull every view back out to the full aircraft;
  // while exploded or still coming back together, as the parts are not
  // where it measures; and with a section on, which draws one part only.
  const isolated = visibility.isolatedId !== null
  const dimensions = useMemo(
    () =>
      showDimensions &&
      !isolated &&
      !exploded &&
      !apart &&
      !sectioned &&
      lookups
        ? dimensionLines(
            readMeasures(lookups),
            modelPoints(
              gltf.scene,
              isNodeId,
              (id) => lookups.node(id) !== undefined,
            ),
          )
        : [],
    [
      gltf.scene,
      isNodeId,
      lookups,
      showDimensions,
      isolated,
      exploded,
      apart,
      sectioned,
    ],
  )

  // Framing on load, and the preset views.
  useCameraPresets(gltf.scene, isNodeId, dimensions, clip)

  // One handler on the root sees every hit (`e.intersections`, nearest
  // first); stopping propagation keeps it to one call per event.
  const onPointer = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    const id = pickNodeId(unclipped(e.intersections, clip), isNodeId, prefer)
    hover(id)
  }

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    if (e.delta > CLICK_SLOP) return
    select(pickNodeId(unclipped(e.intersections, clip), isNodeId, prefer))
  }

  return (
    <>
      <primitive
        object={gltf.scene}
        onPointerMove={onPointer}
        onPointerOut={onPointer}
        onClick={onClick}
      />
      {/* Beside the model, not in it: never picked, bounded or exploded. */}
      <primitive object={ghosts.group} />
      {dimensions.length > 0 && <DimensionsOverlay lines={dimensions} />}
    </>
  )
}

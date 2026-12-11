import { useCursor } from '@react-three/drei'
import { useLoader, useThree, type ThreeEvent } from '@react-three/fiber'
import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { PerspectiveCamera, type Vector3 } from 'three'
import { applyHighlight, ownMaterials } from '../model/highlight.ts'
import { CLICK_SLOP, pickNodeId } from '../model/pick.ts'
import {
  applyNodeVisibility,
  modelUrl,
  overviewOf,
  visibleBounds,
} from '../model/scene.ts'
import { useViewer } from '../state/store.ts'

/** The part of drei's OrbitControls (`makeDefault`) used here. */
interface Controls {
  target: Vector3
  update(): void
}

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
  const select = useViewer((s) => s.select)
  const hover = useViewer((s) => s.hover)
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as Controls | null
  const framed = useRef<object | null>(null)

  const nodeIds = useMemo(
    () => new Set(bundle?.nodes.map((n) => n.id)),
    [bundle],
  )
  const isNodeId = useCallback((id: string) => nodeIds.has(id), [nodeIds])

  // Hide the objects of nodes the current options leave out.
  useLayoutEffect(() => {
    applyNodeVisibility(
      gltf.scene,
      (id) => nodeIds.has(id),
      (id) => lookups?.node(id) !== undefined,
    )
  }, [gltf.scene, nodeIds, lookups])

  useCursor(hoveredId !== null)

  // Tint the selected and hovered nodes, with everything under them.
  useLayoutEffect(() => {
    ownMaterials(gltf.scene)
    const subtree = (id: string | null) =>
      new Set(id && lookups ? lookups.subtree(id).map((n) => n.id) : [])
    applyHighlight(
      gltf.scene,
      isNodeId,
      subtree(selectedId),
      subtree(hoveredId),
    )
  }, [gltf.scene, isNodeId, lookups, selectedId, hoveredId])

  // Frame each newly loaded model once; after that the user owns the camera.
  useLayoutEffect(() => {
    if (!controls || framed.current === gltf.scene) return
    if (!(camera instanceof PerspectiveCamera)) return
    const view = overviewOf(visibleBounds(gltf.scene), camera.fov)
    camera.position.copy(view.position)
    controls.target.copy(view.target)
    controls.update()
    framed.current = gltf.scene
  }, [gltf.scene, camera, controls])

  // One handler on the root sees every hit (`e.intersections`, nearest
  // first); stopping propagation keeps it to one call per event.
  const onPointer = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    const id = pickNodeId(e.intersections, isNodeId)
    hover(id)
  }

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    if (e.delta > CLICK_SLOP) return
    select(pickNodeId(e.intersections, isNodeId))
  }

  return (
    <primitive
      object={gltf.scene}
      onPointerMove={onPointer}
      onPointerOut={onPointer}
      onClick={onClick}
    />
  )
}

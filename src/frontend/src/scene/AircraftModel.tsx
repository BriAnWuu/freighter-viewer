import { useLoader, useThree } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { PerspectiveCamera, type Vector3 } from 'three'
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
 */
export function AircraftModel({ aircraftId }: { aircraftId: string }) {
  const gltf = useLoader(GLTFLoader, modelUrl(aircraftId), (loader) => {
    loader.setMeshoptDecoder(MeshoptDecoder)
  })
  const bundle = useViewer((s) => s.bundle)
  const lookups = useViewer((s) => s.lookups)
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as Controls | null
  const framed = useRef<object | null>(null)

  const nodeIds = useMemo(
    () => new Set(bundle?.nodes.map((n) => n.id)),
    [bundle],
  )

  // Hide the objects of nodes the current options leave out.
  useLayoutEffect(() => {
    applyNodeVisibility(
      gltf.scene,
      (id) => nodeIds.has(id),
      (id) => lookups?.node(id) !== undefined,
    )
  }, [gltf.scene, nodeIds, lookups])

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

  return <primitive object={gltf.scene} />
}

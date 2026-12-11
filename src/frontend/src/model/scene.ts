// Plain functions over a loaded model's scene graph, kept out of the React
// components so they can be tested without WebGL.
import { Box3, Vector3, type Object3D } from 'three'
import { gltfName } from './nodeId.ts'

/** Where `pnpm assets` puts an aircraft's model (`public/models/<id>.glb`). */
export function modelUrl(aircraftId: string): string {
  return `${import.meta.env.BASE_URL}models/${aircraftId}.glb`
}

/**
 * Shows the objects of nodes in the current configuration and hides the rest
 * (ADR 0002: e.g. the engine variant that is not selected). Only objects named
 * with a node ID are touched; their parts follow them.
 */
export function applyNodeVisibility(
  root: Object3D,
  isNodeId: (id: string) => boolean,
  isShown: (id: string) => boolean,
): void {
  root.traverse((object) => {
    const id = gltfName(object)
    if (isNodeId(id)) object.visible = isShown(id)
  })
}

export interface CameraView {
  position: Vector3
  target: Vector3
}

/**
 * Fraction of the bounding-sphere distance to stand back. An aircraft is flat,
 * so from three-quarters it covers far less than its bounding sphere; at 0.6
 * the A330-200F fills most of a landscape view.
 */
const OVERVIEW_FILL = 0.6

/**
 * A three-quarter view from the front left and above (ADR 0005 frame: +X
 * left, +Y up, +Z nose), for a vertical field of view of `fovDeg`.
 */
export function overviewOf(box: Box3, fovDeg: number): CameraView {
  const target = box.getCenter(new Vector3())
  const radius = box.getSize(new Vector3()).length() / 2
  const distance = (OVERVIEW_FILL * radius) / Math.sin((fovDeg * Math.PI) / 360)
  const direction = new Vector3(1, 0.55, 1).normalize()
  return {
    position: target.clone().addScaledVector(direction, distance),
    target,
  }
}

/** Bounds of the visible meshes only, so a hidden engine variant is ignored. */
export function visibleBounds(root: Object3D): Box3 {
  root.updateWorldMatrix(true, true)
  const box = new Box3()
  root.traverseVisible((object) => {
    if ('isMesh' in object && object.isMesh) box.expandByObject(object, true)
  })
  return box
}

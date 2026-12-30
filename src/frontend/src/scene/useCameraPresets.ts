import { useFrame, useThree } from '@react-three/fiber'
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { PerspectiveCamera, type Object3D, type Vector3 } from 'three'
import {
  presetView,
  VIEW_FOV,
  VIEW_NEAR,
  viewBetween,
  viewPreset,
  type CameraView,
  type ViewPresetId,
} from '../model/camera.ts'
import { closeUpView } from '../model/closeUp.ts'
import {
  INTERIOR_FOV,
  INTERIOR_NEAR,
  interiorRoom,
  interiorView,
  keepInside,
  spacePoints,
  walk,
  type Room,
} from '../model/interior.ts'
import { sectionView, type SectionClip } from '../model/section.ts'
import type { DimensionLine } from '../model/dimensions.ts'
import { useViewer } from '../state/store.ts'

/** The part of drei's OrbitControls (`makeDefault`) used here. */
interface Controls {
  target: Vector3
  update(): void
  addEventListener(type: 'start', listener: () => void): void
  removeEventListener(type: 'start', listener: () => void): void
}

interface Flight {
  from: CameraView
  to: CameraView
  /** Vertical fields of view, in degrees: wider inside. */
  fromFov: number
  toFov: number
  startedAt: number
}

/** Length of a move between views, in milliseconds. */
const FLIGHT_MS = 700

/** How far a walk inside goes per pixel of scrolling, in metres. */
const WALK_PER_PIXEL = 0.02

const easeInOut = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2

/** The user asked for less motion: moves jump instead of flying. */
export const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

/**
 * Drives the camera for the preset views. Each newly loaded model is framed
 * at once from three-quarters; after that, the camera belongs to the user
 * except when the store asks for a move: a preset view (`showView`), a
 * refit after isolation changes, which frames what is drawn from the current
 * direction, or a close-up of a node (`zoomTo`), from a direction it can be
 * seen from, or a view of a section's cut face (`faceSection`). Each is a
 * short, eased flight. Grabbing the view with the
 * mouse ends a flight where it is. The views leave room for `dimensions`,
 * the overlay lines now drawn (none when it is off). Close-ups look at what
 * the `section` leaves drawn.
 *
 * An interior view (a preset with `inside`) flies into the space a node's
 * meshes enclose, with a wider field of view, and keeps the camera in it:
 * dragging looks around, scrolling walks along the deck (the controls do not
 * zoom there, see Viewer), and any move that takes the camera out of the room
 * is held at its wall.
 */
export function useCameraPresets(
  scene: Object3D,
  isNodeId: (id: string) => boolean,
  dimensions: readonly DimensionLine[],
  section: SectionClip | null = null,
) {
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as Controls | null
  const aircraftId = useViewer((s) => s.bundle?.aircraft.id ?? null)
  const lookups = useViewer((s) => s.lookups)
  const request = useViewer((s) => s.viewRequest)
  const inside = useViewer((s) => s.inside)
  const gl = useThree((s) => s.gl)
  // Where the camera may go in the interior view it is in, if any.
  const room = useRef<Room | null>(null)
  const framed = useRef<object | null>(null)
  // A request made before this model loaded is not replayed.
  const handled = useRef(request?.seq ?? 0)
  const flight = useRef<Flight | null>(null)
  // A request to face the cut waits a frame: the section it asks about may
  // still be settling (new ranges come in after the request).
  const facing = useRef(false)
  const latestSection = useRef(section)
  useLayoutEffect(() => {
    latestSection.current = section
  }, [section])

  const viewOf = useCallback(
    (id: ViewPresetId | 'refit'): CameraView | null => {
      if (!(camera instanceof PerspectiveCamera)) return null
      // A refit keeps the direction the user is looking from, with the
      // margin of the 3/4 view.
      let preset = viewPreset(id === 'refit' ? 'three-quarter' : id)
      if (id === 'refit' && controls) {
        const back = camera.position.clone().sub(controls.target)
        if (back.lengthSq() > 0) {
          preset = { ...preset, direction: [back.x, back.y, back.z] }
        }
      }
      const focusIds = (slug: string) =>
        new Set(
          aircraftId && lookups
            ? lookups.subtree(`${aircraftId}.${slug}`).map((n) => n.id)
            : [],
        )
      return presetView(
        preset,
        scene,
        isNodeId,
        focusIds,
        VIEW_FOV,
        camera.aspect,
        dimensions.flatMap((line) => [line.from, line.to]),
      )
    },
    [camera, controls, scene, isNodeId, aircraftId, lookups, dimensions],
  )

  const closeUpOf = useCallback(
    (nodeId: string): CameraView | null => {
      if (!(camera instanceof PerspectiveCamera) || !lookups) return null
      const ids = new Set(lookups.subtree(nodeId).map((n) => n.id))
      let current: [number, number, number] | null = null
      if (controls) {
        const back = camera.position.clone().sub(controls.target)
        if (back.lengthSq() > 0) current = [back.x, back.y, back.z]
      }
      return closeUpView(
        scene,
        isNodeId,
        ids,
        current,
        VIEW_FOV,
        camera.aspect,
        section,
      )
    },
    [camera, controls, scene, isNodeId, lookups, section],
  )

  // An interior view, and the room the camera may move in there.
  const interiorOf = useCallback(
    (id: ViewPresetId): { view: CameraView; room: Room } | null => {
      const preset = viewPreset(id)
      if (!preset.inside || !aircraftId || !lookups) return null
      const ids = new Set(
        lookups.subtree(`${aircraftId}.${preset.inside}`).map((n) => n.id),
      )
      const space = interiorRoom(spacePoints(scene, isNodeId, ids))
      // Looking aft when the preset's camera is ahead of its target.
      return space
        ? { view: interiorView(space, preset.direction[2] > 0), room: space }
        : null
    },
    [scene, isNodeId, aircraftId, lookups],
  )

  // Frame each newly loaded model once.
  useLayoutEffect(() => {
    if (!controls || framed.current === scene) return
    const view = viewOf('three-quarter')
    if (!view) return
    flight.current = null
    setFov(camera, VIEW_FOV)
    camera.position.copy(view.position)
    controls.target.copy(view.target)
    controls.update()
    framed.current = scene
  }, [scene, camera, controls, viewOf])

  const flyTo = useCallback(
    (to: CameraView, fov: number = VIEW_FOV) => {
      if (!controls) return
      if (prefersReducedMotion()) {
        flight.current = null
        setFov(camera, fov)
        camera.position.copy(to.position)
        controls.target.copy(to.target)
        controls.update()
        return
      }
      flight.current = {
        from: {
          position: camera.position.clone(),
          target: controls.target.clone(),
        },
        to,
        fromFov: camera instanceof PerspectiveCamera ? camera.fov : fov,
        toFov: fov,
        startedAt: performance.now(),
      }
    },
    [camera, controls],
  )

  // Fly to a requested preset.
  useEffect(() => {
    if (!controls || !request || request.seq === handled.current) return
    handled.current = request.seq
    room.current = null
    if (request.preset === 'section') {
      facing.current = true
      return
    }
    if (request.preset !== 'zoom' && request.preset !== 'refit') {
      const interior = interiorOf(request.preset)
      if (interior) {
        room.current = interior.room
        flyTo(interior.view, INTERIOR_FOV)
        return
      }
    }
    const to =
      request.preset === 'zoom'
        ? closeUpOf(request.nodeId)
        : viewOf(request.preset)
    if (to) flyTo(to)
  }, [request, controls, viewOf, closeUpOf, interiorOf, flyTo])

  // Leaving the interior view by other means (an explosion) frees the camera.
  useEffect(() => {
    if (inside === null) room.current = null
  }, [inside])

  // Inside, scrolling walks along the deck instead of zooming.
  useEffect(() => {
    if (inside === null || !controls) return
    const element = gl.domElement
    const onWheel = (event: WheelEvent) => {
      const space = room.current
      if (!space) return
      event.preventDefault()
      flight.current = null
      walk(
        space,
        camera.position,
        controls.target,
        -event.deltaY * WALK_PER_PIXEL,
      )
      controls.update()
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [inside, controls, gl, camera])

  // The user taking hold of the view ends a flight.
  useEffect(() => {
    if (!controls) return
    const stop = () => {
      flight.current = null
    }
    controls.addEventListener('start', stop)
    return () => controls.removeEventListener('start', stop)
  }, [controls])

  useFrame((state) => {
    if (facing.current) {
      facing.current = false
      const clip = latestSection.current
      const view =
        clip && camera instanceof PerspectiveCamera
          ? sectionView(scene, clip, VIEW_FOV, camera.aspect)
          : null
      if (view) flyTo(view)
    }
    const f = flight.current
    const orbit = state.controls as Controls | null
    setNear(state.camera, room.current ? INTERIOR_NEAR : VIEW_NEAR)
    if (!orbit) return
    if (!f) {
      // Panning or orbiting inside stops at the room's walls.
      if (
        room.current &&
        keepInside(room.current, state.camera.position, orbit.target)
      ) {
        orbit.update()
      }
      return
    }
    const t = Math.min(1, (performance.now() - f.startedAt) / FLIGHT_MS)
    const k = easeInOut(t)
    const view = viewBetween(f.from, f.to, k)
    setFov(state.camera, f.fromFov + (f.toFov - f.fromFov) * k)
    state.camera.position.copy(view.position)
    orbit.target.copy(view.target)
    orbit.update()
    if (t === 1) flight.current = null
  })
}

function setNear(camera: Object3D, near: number): void {
  if (!(camera instanceof PerspectiveCamera) || camera.near === near) return
  camera.near = near
  camera.updateProjectionMatrix()
}

function setFov(camera: Object3D, fov: number): void {
  if (!(camera instanceof PerspectiveCamera) || camera.fov === fov) return
  camera.fov = fov
  camera.updateProjectionMatrix()
}

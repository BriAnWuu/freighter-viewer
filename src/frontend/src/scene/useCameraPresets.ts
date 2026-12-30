import { useFrame, useThree } from '@react-three/fiber'
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { PerspectiveCamera, type Object3D, type Vector3 } from 'three'
import {
  presetView,
  viewBetween,
  viewPreset,
  type CameraView,
  type ViewPresetId,
} from '../model/camera.ts'
import { closeUpView } from '../model/closeUp.ts'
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
  startedAt: number
}

/** Length of a move between views, in milliseconds. */
const FLIGHT_MS = 700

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
        camera.fov,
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
        camera.fov,
        camera.aspect,
        section,
      )
    },
    [camera, controls, scene, isNodeId, lookups, section],
  )

  // Frame each newly loaded model once.
  useLayoutEffect(() => {
    if (!controls || framed.current === scene) return
    const view = viewOf('three-quarter')
    if (!view) return
    flight.current = null
    camera.position.copy(view.position)
    controls.target.copy(view.target)
    controls.update()
    framed.current = scene
  }, [scene, camera, controls, viewOf])

  const flyTo = useCallback(
    (to: CameraView) => {
      if (!controls) return
      if (prefersReducedMotion()) {
        flight.current = null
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
        startedAt: performance.now(),
      }
    },
    [camera, controls],
  )

  // Fly to a requested preset.
  useEffect(() => {
    if (!controls || !request || request.seq === handled.current) return
    handled.current = request.seq
    if (request.preset === 'section') {
      facing.current = true
      return
    }
    const to =
      request.preset === 'zoom'
        ? closeUpOf(request.nodeId)
        : viewOf(request.preset)
    if (to) flyTo(to)
  }, [request, controls, viewOf, closeUpOf, flyTo])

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
          ? sectionView(scene, clip, camera.fov, camera.aspect)
          : null
      if (view) flyTo(view)
    }
    const f = flight.current
    const orbit = state.controls as Controls | null
    if (!f || !orbit) return
    const t = Math.min(1, (performance.now() - f.startedAt) / FLIGHT_MS)
    const view = viewBetween(f.from, f.to, easeInOut(t))
    state.camera.position.copy(view.position)
    orbit.target.copy(view.target)
    orbit.update()
    if (t === 1) flight.current = null
  })
}

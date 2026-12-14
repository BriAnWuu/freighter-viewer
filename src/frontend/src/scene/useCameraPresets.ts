import { useFrame, useThree } from '@react-three/fiber'
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { PerspectiveCamera, Vector3, type Object3D } from 'three'
import {
  presetView,
  viewPreset,
  type CameraView,
  type ViewPresetId,
} from '../model/camera.ts'
import { isReadable, type DimensionLine } from '../model/dimensions.ts'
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

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

/**
 * Drives the camera for the preset views. Each newly loaded model is framed
 * at once from three-quarters; after that, the camera belongs to the user
 * except when a preset is asked for through the store (`showView`), which
 * moves it there in a short, eased flight. Grabbing the view with the mouse
 * ends a flight where it is. The views leave room for `dimensions`, the
 * overlay lines now drawn (none when it is off).
 */
export function useCameraPresets(
  scene: Object3D,
  isNodeId: (id: string) => boolean,
  dimensions: readonly DimensionLine[],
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

  const viewOf = useCallback(
    (id: ViewPresetId): CameraView | null => {
      if (!(camera instanceof PerspectiveCamera)) return null
      const focusIds = (slug: string) =>
        new Set(
          aircraftId && lookups
            ? lookups.subtree(`${aircraftId}.${slug}`).map((n) => n.id)
            : [],
        )
      const preset = viewPreset(id)
      const toCamera = new Vector3(...preset.direction)
      return presetView(
        preset,
        scene,
        isNodeId,
        focusIds,
        camera.fov,
        camera.aspect,
        dimensions
          .filter((line) => isReadable(line, toCamera))
          .flatMap((line) => [line.from, line.to]),
      )
    },
    [camera, scene, isNodeId, aircraftId, lookups, dimensions],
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

  // Fly to a requested preset.
  useEffect(() => {
    if (!controls || !request || request.seq === handled.current) return
    handled.current = request.seq
    const to = viewOf(request.preset)
    if (!to) return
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
  }, [request, controls, camera, viewOf])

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
    const f = flight.current
    const orbit = state.controls as Controls | null
    if (!f || !orbit) return
    const t = Math.min(1, (performance.now() - f.startedAt) / FLIGHT_MS)
    const k = easeInOut(t)
    state.camera.position.lerpVectors(f.from.position, f.to.position, k)
    orbit.target.lerpVectors(f.from.target, f.to.target, k)
    orbit.update()
    if (t === 1) flight.current = null
  })
}

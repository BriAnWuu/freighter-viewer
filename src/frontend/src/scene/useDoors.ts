import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import type { Object3D } from 'three'
import { applyDoors, findDoors } from '../model/doors.ts'
import { useViewer } from '../state/store.ts'
import { prefersReducedMotion } from './useCameraPresets.ts'

/** How long a door takes to open or close, in milliseconds. */
const DOOR_MS = 1500

const easeInOut = (t: number) =>
  t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2

/**
 * Opens and closes the model's doors (model/doors.ts) as the store asks,
 * turning them about their hinges over `DOOR_MS`, eased; at once for less
 * motion, and on load (a link with the doors open shows them open). Tells the
 * store which nodes can open.
 */
export function useDoors(scene: Object3D, isNodeId: (id: string) => boolean) {
  const open = useViewer((s) => s.doorsOpen)
  const setDoorIds = useViewer((s) => s.setDoorIds)
  // Found on the model as loaded, with every door closed.
  const doors = useMemo(() => findDoors(scene, isNodeId), [scene, isNodeId])
  const shown = useRef<number | null>(null)

  useEffect(() => {
    setDoorIds(new Set(doors.map((d) => d.id)))
    return () => setDoorIds(null)
  }, [doors, setDoorIds])

  useFrame((_, delta) => {
    const target = open ? 1 : 0
    const now = shown.current
    if (now === target) return
    const next =
      now === null || prefersReducedMotion()
        ? target
        : now +
          Math.sign(target - now) *
            Math.min(Math.abs(target - now), (delta * 1000) / DOOR_MS)
    shown.current = next
    applyDoors(doors, easeInOut(next))
  })
}

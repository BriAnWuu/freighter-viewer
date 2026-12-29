import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Object3D } from 'three'
import {
  applyExplosion,
  planExplosion,
  stepToward,
  type Explosion,
} from '../model/explode.ts'
import { useViewer } from '../state/store.ts'
import { prefersReducedMotion } from './useCameraPresets.ts'

/** How long turning the exploded view on or off takes, in milliseconds. */
const EXPLODE_MS = 600

/** Stands for the whole aircraft in a scope key (never a node ID). */
const WHOLE = '*'

/**
 * Moves the model's objects for the store's exploded view (model/explode.ts).
 *
 * The explosion is planned with the model at rest, and planned again when
 * what is drawn changes (hide, isolate, options) or the scope does. Turning
 * it on or off moves the parts over `EXPLODE_MS`, then frames them: a
 * close-up of the exploded assembly (as Zoom to), or, for the whole aircraft,
 * a refit of what is drawn from the current direction. Moving the slider
 * places them at once and leaves the camera alone. Picking, highlight and Zoom to read the
 * moved objects, so they follow.
 *
 * Returns whether the parts are apart: true from turning it on until they
 * are back together, so what measures the model at rest (the dimensions
 * overlay) waits for them.
 */
export function useExplosion(
  scene: Object3D,
  isNodeId: (id: string) => boolean,
): boolean {
  const lookups = useViewer((s) => s.lookups)
  const visibility = useViewer((s) => s.visibility)
  const scopeKey = useViewer((s) =>
    s.explode ? (s.explode.scopeId ?? WHOLE) : null,
  )
  const factor = useViewer((s) => s.explode?.factor ?? 0)
  const showView = useViewer((s) => s.showView)
  const zoomTo = useViewer((s) => s.zoomTo)

  const plan = useRef<Explosion>([])
  /** The scope planned for: kept while moving back together after "off". */
  const planned = useRef<string | null>(null)
  /** The factor the objects are at now. */
  const shown = useRef(0)
  const target = useRef(0)
  /** Moving after a toggle; the camera refits when the parts arrive. */
  const moving = useRef(false)
  const wasOn = useRef(false)
  // Coming back together after "off": still apart, though no longer exploded.
  // Set while rendering when the scope goes, cleared when the parts land.
  const [returning, setReturning] = useState(false)
  const [lastKey, setLastKey] = useState(scopeKey)
  if (scopeKey !== lastKey) {
    setLastKey(scopeKey)
    setReturning(scopeKey === null)
  }

  // Plan (again) from the model at rest, then put the parts back where they were.
  useLayoutEffect(() => {
    applyExplosion(plan.current, 0)
    if (scopeKey !== null) planned.current = scopeKey
    else if (shown.current === 0) planned.current = null
    const key = planned.current
    if (key === null || !lookups) {
      plan.current = []
      shown.current = 0
      return
    }
    const ids =
      key === WHOLE ? null : new Set(lookups.subtree(key).map((n) => n.id))
    plan.current = planExplosion(scene, isNodeId, (id) =>
      ids ? ids.has(id) : lookups.node(id) !== undefined,
    )
    applyExplosion(plan.current, shown.current)
  }, [scene, isNodeId, lookups, visibility, scopeKey])

  // Turning on or off animates; the slider (or a new scope) places at once.
  useEffect(() => {
    const on = scopeKey !== null
    target.current = on ? factor : 0
    if (on && wasOn.current) {
      moving.current = false
      shown.current = factor
      applyExplosion(plan.current, factor)
    } else if (on !== wasOn.current) {
      moving.current = true
    }
    wasOn.current = on
  }, [scopeKey, factor])

  useFrame((_, delta) => {
    if (!moving.current) return
    const step = prefersReducedMotion() ? Infinity : (delta * 1000) / EXPLODE_MS
    shown.current = stepToward(shown.current, target.current, step)
    applyExplosion(plan.current, shown.current)
    if (shown.current === target.current) {
      moving.current = false
      if (!wasOn.current) setReturning(false)
      const key = planned.current
      if (key === null || key === WHOLE) showView('refit')
      else zoomTo(key)
    }
  })

  return scopeKey !== null || returning
}

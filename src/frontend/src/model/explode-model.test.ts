// @vitest-environment node
// The exploded view on the real model (Phase 3 step 3): parts come apart
// without overlap, factor 0 restores every matrix, and picking, highlight and
// Zoom to follow the moved objects.
import { existsSync, readFileSync } from 'node:fs'
import {
  Box3,
  Mesh,
  MeshStandardMaterial,
  Raycaster,
  Vector3,
  type Object3D,
} from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { buildLookups, type AircraftLookups } from '../data/lookups.ts'
import { applyOptions, defaultSelection } from '../data/options.ts'
import type { AircraftBundle } from '../data/schema.ts'
import { closeUpView } from './closeUp.ts'
import {
  applyExplosion,
  drawnBounds,
  planExplosion,
  type Explosion,
} from './explode.ts'
import { applyHighlight, ownMaterials } from './highlight.ts'
import { gltfName } from './nodeId.ts'
import { pickNodeId } from './pick.ts'
import { applyNodeVisibility } from './scene.ts'
import { loadGlb, repoPath } from './test-glb.ts'

const glbPath = repoPath('assets/3d-models/a330-200f/a330-200f.glb')
const bundlePath = repoPath('data/dist/a330-200f.json')
const A = 'a330-200f'
/** Raycasting without an acceleration structure: see pick-coverage.test.ts. */
const TIMEOUT_MS = 30_000

describe.skipIf(!existsSync(bundlePath))('A330-200F exploded', () => {
  let gltf: GLTF
  let lookups: AircraftLookups
  let isNodeId: (id: string) => boolean
  let objects: Map<string, Object3D>
  let plan: Explosion = []

  beforeAll(async () => {
    gltf = await loadGlb(glbPath)
    const bundle = JSON.parse(
      readFileSync(bundlePath, 'utf8'),
    ) as AircraftBundle
    const ids = new Set(bundle.nodes.map((n) => n.id))
    isNodeId = (id) => ids.has(id)
    lookups = buildLookups(
      applyOptions(bundle, defaultSelection(bundle.aircraft)),
    )
    applyNodeVisibility(gltf.scene, isNodeId, (id) => !!lookups.node(id))
    objects = new Map()
    gltf.scene.traverse((o) => objects.set(gltfName(o), o))
  })

  afterEach(() => {
    applyExplosion(plan, 0)
    plan = []
    gltf.scene.updateWorldMatrix(true, true)
  })

  /** Explodes a node's subtree, or everything drawn with `null`. */
  function explode(scopeId: string | null, factor = 1) {
    const ids = scopeId
      ? new Set(lookups.subtree(scopeId).map((n) => n.id))
      : null
    plan = planExplosion(gltf.scene, isNodeId, (id) =>
      ids ? ids.has(id) : lookups.node(id) !== undefined,
    )
    applyExplosion(plan, factor)
    gltf.scene.updateWorldMatrix(true, true)
  }

  const object = (id: string) => objects.get(id)!
  const meshesOf = (id: string): Mesh[] =>
    object(id).children.filter((c): c is Mesh => c instanceof Mesh && c.visible)
  const vertices = (mesh: Mesh): Vector3[] => {
    const position = mesh.geometry.getAttribute('position')
    const out: Vector3[] = []
    for (let i = 0; i < position.count; i++) {
      out.push(
        new Vector3()
          .fromBufferAttribute(position, i)
          .applyMatrix4(mesh.matrixWorld),
      )
    }
    return out
  }

  /**
   * Whether a point is outside the fuselage's outer skin: from the middle of
   * the skin's cross-section at the point's station, the point is further out
   * than the skin in its direction.
   */
  function outsideSkin(point: Vector3, skin: Mesh, skinPoints: Vector3[]) {
    const slice = new Box3().setFromPoints(
      skinPoints.filter((p) => Math.abs(p.z - point.z) < 0.3),
    )
    if (slice.isEmpty()) return true
    const middle = slice.getCenter(new Vector3()).setZ(point.z)
    const out = point.clone().sub(middle)
    const distance = out.length()
    const ray = new Raycaster(middle, out.normalize())
    const hits = ray.intersectObject(skin, false)
    const reach = Math.max(0, ...hits.map((h) => h.distance))
    return distance > reach + 0.05
  }

  /** Parts of these objects with a vertex inside the skin. */
  function insideSkin(ids: string[]): string[] {
    const skin = meshesOf(`${A}.fuselage`).find(
      (m) => gltfName(m) === `${A}.fuselage/body`,
    )!
    const skinPoints = vertices(skin)
    const inside: string[] = []
    for (const id of ids) {
      for (const mesh of meshesOf(id)) {
        if (!vertices(mesh).every((p) => outsideSkin(p, skin, skinPoints))) {
          inside.push(gltfName(mesh))
        }
      }
    }
    return inside
  }

  /** Pairs of these pieces whose bounds overlap. */
  function overlaps(pieces: { name: string; box: Box3 }[]): string[] {
    const out: string[] = []
    for (let i = 0; i < pieces.length; i++) {
      for (let j = i + 1; j < pieces.length; j++) {
        if (pieces[i]!.box.intersectsBox(pieces[j]!.box)) {
          out.push(`${pieces[i]!.name} × ${pieces[j]!.name}`)
        }
      }
    }
    return out
  }

  /** Whole objects as pieces. */
  const wholes = (ids: string[]) =>
    ids.map((id) => ({ name: id, box: drawnBounds(object(id)) }))

  /**
   * Each object's sides as pieces (its parts left of the centreline, right
   * of it, and on it), as a side moves as one.
   */
  const sides = (ids: string[]) =>
    ids.flatMap((id) => {
      const out = new Map<string, Box3>()
      for (const mesh of meshesOf(id)) {
        const name = gltfName(mesh)
        const side = /-left$/.test(name)
          ? 'left'
          : /-right$/.test(name)
            ? 'right'
            : 'middle'
        out.set(side, (out.get(side) ?? new Box3()).union(drawnBounds(mesh)))
      }
      return [...out].map(([side, box]) => ({ name: `${id} ${side}`, box }))
    })

  const FUSELAGE_PARTS = [
    `${A}.nose-gear-fairing`,
    `${A}.cockpit-windows`,
    `${A}.cabin-windows`,
  ]
  const DOORS = [
    'crew-door-left',
    'crew-door-right',
    'main-deck-cargo-door',
    'fwd-cargo-door',
    'aft-cargo-door',
    'bulk-cargo-door',
  ].map((d) => `${A}.${d}`)

  it(
    'exploding the fuselage takes the fairing and windows off its skin, apart',
    () => {
      expect(insideSkin(FUSELAGE_PARTS)).not.toEqual([])
      explode(`${A}.fuselage`)
      expect(insideSkin(FUSELAGE_PARTS)).toEqual([])
      expect(overlaps(sides(FUSELAGE_PARTS))).toEqual([])
    },
    TIMEOUT_MS,
  )

  it(
    'exploding the aircraft takes the doors off the skin, apart',
    () => {
      expect(insideSkin(DOORS)).not.toEqual([])
      explode(null)
      expect(insideSkin([...DOORS, ...FUSELAGE_PARTS])).toEqual([])
      expect(overlaps(wholes(DOORS))).toEqual([])
    },
    TIMEOUT_MS,
  )

  it.each([
    'main-landing-gear-left',
    'main-landing-gear-right',
    'nose-landing-gear',
  ])('exploding %s separates its parts', (leg) => {
    const parts = lookups.children(`${A}.${leg}`).map((n) => n.id)
    expect(parts.length).toBeGreaterThanOrEqual(4)
    expect(overlaps(wholes(parts))).not.toEqual([])
    explode(`${A}.${leg}`)
    expect(overlaps(wholes(parts))).toEqual([])
  })

  it('factor 0 restores every matrix', () => {
    gltf.scene.updateWorldMatrix(true, true)
    const before: number[][] = []
    gltf.scene.traverse((o) => before.push([...o.matrixWorld.elements]))
    explode(null, 0.63)
    const moved: number[][] = []
    gltf.scene.traverse((o) => moved.push([...o.matrixWorld.elements]))
    expect(moved).not.toEqual(before)
    applyExplosion(plan, 0)
    gltf.scene.updateWorldMatrix(true, true)
    const after: number[][] = []
    gltf.scene.traverse((o) => after.push([...o.matrixWorld.elements]))
    expect(after).toEqual(before)
  })

  describe('picking, highlight and Zoom to follow the moved parts', () => {
    const wheels = `${A}.main-landing-gear-left-wheels`
    /** A ray along the span onto a point, from far outboard on the left. */
    const pickFromSide = (point: Vector3) => {
      const ray = new Raycaster(point.clone().setX(60), new Vector3(-1, 0, 0))
      return pickNodeId(ray.intersectObject(gltf.scene, true), isNodeId)
    }
    const leg = `${A}.main-landing-gear-left`
    afterEach(() =>
      applyNodeVisibility(gltf.scene, isNodeId, (id) => !!lookups.node(id)),
    )

    it('a click lands on a part where it has moved to, not where it was', () => {
      // The leg alone, so nothing else is in the way from the side.
      applyNodeVisibility(
        gltf.scene,
        isNodeId,
        (id) => !!lookups.node(id),
        (id) => id === leg || lookups.ancestors(id).some((a) => a.id === leg),
      )
      // The outer forward tyre, which the ray from the side meets first.
      const tyre = object(wheels).children.find(
        (c) => gltfName(c) === `${wheels}/wheel-fwd-outer`,
      )!
      const atRest = drawnBounds(tyre).getCenter(new Vector3())
      expect(pickFromSide(atRest)).toBe(wheels)
      explode(leg)
      const moved = drawnBounds(tyre).getCenter(new Vector3())
      expect(moved.y).toBeLessThan(atRest.y - 1)
      expect(pickFromSide(atRest)).not.toBe(wheels)
      expect(pickFromSide(moved)).toBe(wheels)
    })

    it('the highlight lights the moved meshes', () => {
      explode(`${A}.main-landing-gear-left`)
      ownMaterials(gltf.scene)
      applyHighlight(gltf.scene, isNodeId, new Set([wheels]), new Set())
      const lit = (id: string) =>
        meshesOf(id).every((m) => {
          const material = m.material as MeshStandardMaterial
          return !material.emissive.equals(material.userData.baseEmissive)
        })
      expect(lit(wheels)).toBe(true)
      expect(lit(`${A}.main-landing-gear-left-shock-strut`)).toBe(false)
      applyHighlight(gltf.scene, isNodeId, new Set(), new Set())
    })

    it(
      'Zoom to frames a part where it has moved to',
      () => {
        explode(`${A}.main-landing-gear-left`)
        const centre = drawnBounds(object(wheels)).getCenter(new Vector3())
        const view = closeUpView(
          gltf.scene,
          isNodeId,
          new Set([wheels]),
          null,
          40,
          1.4,
        )!
        expect(view.target.distanceTo(centre)).toBeLessThan(0.5)
      },
      TIMEOUT_MS,
    )
  })
})

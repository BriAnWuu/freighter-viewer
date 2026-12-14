// The dimensions overlay (CLAUDE.md §3.1): overall length, wingspan, height,
// fuselage width, wheelbase and track as drafting-style dimension lines.
//
// Every measured length comes from a specification in the bundle, in the
// ADR 0005 frame, so it stays correct if the mesh is coarse. The mesh only
// decides where the lines are put (how high the wingtips are, and so on).
import { Vector3 } from 'three'
import type { AircraftLookups } from '../data/lookups.ts'
import type { Specification } from '../data/schema.ts'

export type DimensionId =
  'length' | 'wingspan' | 'height' | 'fuselageWidth' | 'wheelbase' | 'track'

/** The specifications the overlay draws, in metres; missing ones are left out. */
export interface Measures {
  specs: Partial<Record<DimensionId, { spec: Specification; metres: number }>>
  /** Distance from the nose to the nose gear, which places the gear lines. */
  noseToNoseGear: number | null
}

const SPEC_KEYS: Readonly<Record<DimensionId, string>> = {
  length: 'overall-length',
  wingspan: 'wingspan',
  height: 'overall-height',
  fuselageWidth: 'fuselage-width',
  wheelbase: 'wheelbase',
  track: 'main-gear-track',
}

const NAMES: Readonly<Record<DimensionId, string>> = {
  length: 'Length',
  wingspan: 'Wingspan',
  height: 'Height',
  fuselageWidth: 'Fuselage width',
  wheelbase: 'Wheelbase',
  track: 'Track',
}

/** A specification's value in metres, or null if it is not a length. */
function metresOf(spec: Specification | undefined): number | null {
  if (typeof spec?.value !== 'number' || !(spec.value > 0)) return null
  if (spec.unit === 'm') return spec.value
  if (spec.unit === 'mm') return spec.value / 1000
  return null
}

export function readMeasures(lookups: AircraftLookups): Measures {
  const { aircraft } = lookups.bundle
  const noseToNoseGear = metresOf(
    lookups
      .node(`${aircraft.id}.nose-landing-gear`)
      ?.specifications.find((s) => s.key === 'nose-to-gear'),
  )
  const specs: Measures['specs'] = {}
  for (const id of Object.keys(SPEC_KEYS) as DimensionId[]) {
    // Without the nose gear's position the gear lines have no place.
    if ((id === 'wheelbase' || id === 'track') && noseToNoseGear === null) {
      continue
    }
    // The fuselage's own width is recorded on its node, the rest on the aircraft.
    const { specifications } =
      id === 'fuselageWidth'
        ? (lookups.node(`${aircraft.id}.fuselage`) ?? { specifications: [] })
        : aircraft
    const spec = specifications.find((s) => s.key === SPEC_KEYS[id])
    const metres = metresOf(spec)
    if (spec && metres !== null) specs[id] = { spec, metres }
  }
  // The track is drawn at the main gear, found through the wheelbase.
  if (!specs.wheelbase) delete specs.track
  return { specs, noseToNoseGear }
}

export interface DimensionLine {
  id: DimensionId
  name: string
  spec: Specification
  /** Ends of the measured line; their distance is the specified length. */
  from: Vector3
  to: Vector3
  /** Thin lines from the aircraft to the ends of the measured line. */
  extensions: [Vector3, Vector3][]
  label: Vector3
}

/** Gap between the aircraft and a dimension line, in metres. */
const GAP = 3
/** How far an extension line runs past the measured line. */
const OVERRUN = 0.8

/**
 * Places the dimension lines around a model with these vertices: length and
 * wingspan above it, height behind the tail, fuselage width above the body, wheelbase and track on the ground.
 */
export function dimensionLines(
  { specs, noseToNoseGear }: Measures,
  points: readonly Vector3[],
): DimensionLine[] {
  const first = points[0]
  if (!first) return []
  let nose = first
  let tail = first
  let tip = first
  let top = first
  for (const p of points) {
    if (p.z > nose.z) nose = p
    if (p.z < tail.z) tail = p
    if (Math.abs(p.x) > Math.abs(tip.x)) tip = p
    if (p.y > top.y) top = p
  }

  const v = (x: number, y: number, z: number) => new Vector3(x, y, z)
  const lines: DimensionLine[] = []
  const add = (
    id: DimensionId,
    from: Vector3,
    to: Vector3,
    extensions: [Vector3, Vector3][],
    labelAt = 0.5,
  ) => {
    const measure = specs[id]
    if (!measure) return
    const label = from.clone().lerp(to, labelAt)
    lines.push({
      id,
      name: NAMES[id],
      spec: measure.spec,
      from,
      to,
      extensions,
      label,
    })
  }

  const above = top.y + GAP
  if (specs.length) {
    const l = specs.length.metres
    add(
      'length',
      v(0, above, 0),
      v(0, above, -l),
      [
        [v(0, nose.y, 0), v(0, above + OVERRUN, 0)],
        [v(0, tail.y, -l), v(0, above + OVERRUN, -l)],
      ],
      // Ahead of the middle, clear of the track label seen from above.
      0.4,
    )
  }
  if (specs.wingspan) {
    const half = specs.wingspan.metres / 2
    add(
      'wingspan',
      v(half, above, tip.z),
      v(-half, above, tip.z),
      [half, -half].map((x) => [
        v(x, tip.y, tip.z),
        v(x, above + OVERRUN, tip.z),
      ]),
      // Off centre, clear of the length line it crosses.
      0.25,
    )
  }
  if (specs.height) {
    const h = specs.height.metres
    // To the left of the fin, so the fuselage does not cover it from ahead.
    const x = Math.abs(tip.x) * 0.45
    const z = tail.z - GAP
    add('height', v(x, 0, z), v(x, h, z), [
      [v(0, h, top.z), v(0, h, z)],
      [v(0, h, z), v(x + OVERRUN, h, z)],
      [v(x - OVERRUN, 0, z), v(x + OVERRUN, 0, z)],
    ])
  }
  if (specs.fuselageWidth) {
    const w = specs.fuselageWidth.metres
    // Above the body, about two widths behind the nose, where it is full width.
    const y = nose.y + w * 1.1
    const z = -2 * w
    // The label is out to the right, clear of the body from every side.
    const labelX = -w * 2.4
    add('fuselageWidth', v(w / 2, y, z), v(-w / 2, y, z), [
      [v(w / 2, nose.y, z), v(w / 2, y + OVERRUN, z)],
      [v(-w / 2, nose.y, z), v(-w / 2, y + OVERRUN, z)],
      [v(-w / 2, y, z), v(labelX, y, z)],
    ])
    const width = lines.find((line) => line.id === 'fuselageWidth')
    if (width) width.label.x = labelX
  }
  if (specs.wheelbase && noseToNoseGear !== null) {
    const noseGear = -noseToNoseGear
    const mainGear = noseGear - specs.wheelbase.metres
    const halfTrack = (specs.track?.metres ?? 0) / 2
    const x = halfTrack + GAP
    add(
      'wheelbase',
      v(x, 0, noseGear),
      v(x, 0, mainGear),
      [
        [v(0, 0, noseGear), v(x + OVERRUN, 0, noseGear)],
        [v(halfTrack, 0, mainGear), v(x + OVERRUN, 0, mainGear)],
      ],
      // Toward the nose gear, clear of the track label seen from ahead.
      0.15,
    )
    const z = mainGear - GAP
    add(
      'track',
      v(halfTrack, 0, z),
      v(-halfTrack, 0, z),
      [halfTrack, -halfTrack].map((side) => [
        v(side, 0, mainGear),
        v(side, 0, z - OVERRUN),
      ]),
    )
    // Below the line, which is short enough for the label to cover it.
    const track = lines.find((line) => line.id === 'track')
    if (track) track.label.y -= 2
  }
  return lines
}

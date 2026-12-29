// The mesh <-> data check (Phase 1 step 6, ADR 0005 §3): compares each
// aircraft's GLB with its compiled bundle, and exits 1 when
//
//   - a mesh has no object named with a node ID above it (a mesh without data)
//   - a node with `geometry: mesh`, shown under the default options, has no
//     mesh of its own or under its object (data without a mesh; a gear leg is
//     an empty whose meshes belong to the part nodes under it)
//   - an object is named after a node with `geometry: none`
//
//   node scripts/check-model.ts [aircraft-id ...]
//
// The GLB is loaded, and its meshes are matched to nodes, with the same code
// the viewer uses (GLTFLoader, resolveNodeId), so what passes here can be
// clicked there. Without arguments it checks every aircraft in data/dist and
// every assets/3d-models/<id>/<id>.glb.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Object3D } from 'three'
import { applyOptions, defaultSelection } from '../src/data/options.ts'
import {
  aircraftBundleSchema,
  type AircraftBundle,
} from '../src/data/schema.ts'
import { gltfName, resolveNodeId } from '../src/model/nodeId.ts'
import { loadGlb, repoPath } from '../src/model/test-glb.ts'

export interface ModelProblem {
  kind: 'mesh-without-data' | 'data-without-mesh' | 'unexpected-object'
  /** The glTF object name, or the node ID for `data-without-mesh`. */
  name: string
  message: string
}

/** Every mismatch between a loaded model and its bundle; empty when they agree. */
export function checkModel(
  root: Object3D,
  bundle: AircraftBundle,
): ModelProblem[] {
  const nodes = new Map(bundle.nodes.map((n) => [n.id, n]))
  const isNodeId = (id: string) => nodes.has(id)
  const problems: ModelProblem[] = []
  const withMesh = new Set<string>()

  root.traverse((object) => {
    const name = gltfName(object)
    if (nodes.get(name)?.geometry === 'none') {
      problems.push({
        kind: 'unexpected-object',
        name,
        message: `object "${name}" is named after a node that declares geometry: none`,
      })
    }
    if (!('isMesh' in object && object.isMesh)) return
    const id = resolveNodeId(object, isNodeId)
    if (id !== null) {
      // The mesh draws its node and every node whose object it is under.
      for (let o: Object3D | null = object; o; o = o.parent) {
        if (isNodeId(gltfName(o))) withMesh.add(gltfName(o))
      }
      return
    }
    problems.push({
      kind: 'mesh-without-data',
      name,
      message: `mesh "${name}" has no node ID on itself or any object above it (path: ${pathOf(object)})`,
    })
  })

  // A choice that is not the default may lack a model (ADR 0002).
  const shown = applyOptions(bundle, defaultSelection(bundle.aircraft))
  for (const node of shown.nodes) {
    if (node.geometry !== 'mesh' || withMesh.has(node.id)) continue
    problems.push({
      kind: 'data-without-mesh',
      name: node.id,
      message: `node "${node.id}" declares geometry: mesh, but the model has no mesh for it`,
    })
  }
  return problems
}

/** Object names from the top of the model down; unnamed objects show as "?". */
function pathOf(object: Object3D): string {
  const names: string[] = []
  for (let o: Object3D | null = object; o?.parent; o = o.parent) {
    names.unshift(gltfName(o) || '?')
  }
  return names.join(' > ')
}

const dataDir = repoPath('data/dist')
const modelsDir = repoPath('assets/3d-models')
const bundlePath = (id: string) => join(dataDir, `${id}.json`)
const glbPath = (id: string) => join(modelsDir, id, `${id}.glb`)

function allAircraft(): string[] {
  const bundles = readdirSync(dataDir)
    .filter((f) => f.endsWith('.json') && f !== 'index.json')
    .map((f) => f.slice(0, -'.json'.length))
  const models = readdirSync(modelsDir).filter((id) => existsSync(glbPath(id)))
  return [...new Set([...bundles, ...models])].sort()
}

async function checkAircraft(id: string): Promise<string[]> {
  if (!existsSync(bundlePath(id))) return [`no data: ${bundlePath(id)}`]
  const parsed = aircraftBundleSchema.safeParse(
    JSON.parse(readFileSync(bundlePath(id), 'utf8')),
  )
  if (!parsed.success) {
    return [`${bundlePath(id)} does not match the data schema`]
  }
  if (!existsSync(glbPath(id))) return [`no model: ${glbPath(id)}`]
  const { scene } = await loadGlb(glbPath(id))
  return checkModel(scene, parsed.data).map((p) => p.message)
}

async function main(requested: string[]): Promise<void> {
  if (!existsSync(join(dataDir, 'index.json'))) {
    throw new Error(
      `No compiled research data in ${dataDir}.\n` +
        'Build it first: cd scripts/data-processing && aircraft-research build',
    )
  }
  const aircraft = requested.length ? requested : allAircraft()
  if (aircraft.length === 0) throw new Error('No aircraft to check.')
  for (const id of aircraft) {
    const problems = await checkAircraft(id)
    if (problems.length === 0) {
      console.log(`${id}: model and data match`)
      continue
    }
    process.exitCode = 1
    console.error(`${id}: ${problems.length} problem(s)`)
    for (const problem of problems) console.error(`  - ${problem}`)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }
}

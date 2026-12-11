// Builds the placeholder model of each aircraft that has a geometry.yaml
// (Phase 1 step 3, ADR 0005):
//
//   1. `aircraft-research model-layout` writes assets/3d-models/<id>/layout.json
//      from geometry.yaml and the research data.
//   2. Blender, run headless, turns the layout into a GLB
//      (assets/3d-models/build_placeholder.py).
//   3. gltf-transform compresses it with meshopt into
//      assets/3d-models/<id>/<id>.glb, which is committed: CI has no Blender.
//
//   node scripts/build-model.ts [aircraft-id ...] [--blend]
//
// --blend also saves <id>-placeholder.blend next to the GLB (git-ignored), for
// refining by hand. Set BLENDER to the Blender executable if it is not in the
// default macOS location or on PATH, and PYTHON to a Python with the
// aircraft_research package (default: scripts/data-processing/.venv).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, meshopt, prune } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'

const frontendDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = resolve(frontendDir, '../..')
const modelsDir = join(repoRoot, 'assets/3d-models')
const researchDir = join(repoRoot, 'scripts/data-processing')

export function modelPath(aircraftId: string): string {
  return join(modelsDir, aircraftId, `${aircraftId}.glb`)
}

function findBlender(): string {
  if (process.env.BLENDER) return process.env.BLENDER
  const mac = '/Applications/Blender.app/Contents/MacOS/Blender'
  return existsSync(mac) ? mac : 'blender'
}

function findPython(): string {
  if (process.env.PYTHON) return process.env.PYTHON
  const venv = join(researchDir, '.venv/bin/python')
  return existsSync(venv) ? venv : 'python3'
}

// Blender is noisy: its output is shown only when it fails.
function run(
  command: string,
  args: string[],
  cwd: string,
  quiet = false,
): void {
  try {
    execFileSync(command, args, {
      cwd,
      stdio: ['ignore', quiet ? 'pipe' : 'inherit', 'inherit'],
    })
  } catch (error) {
    const out = (error as { stdout?: Buffer }).stdout?.toString() ?? ''
    if (out) process.stdout.write(out)
    throw new Error(`${command} ${args.join(' ')} failed`, { cause: error })
  }
}

async function compress(input: string, output: string): Promise<void> {
  await MeshoptEncoder.ready
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
  const document = await io.read(input)
  // No join, flatten or instance: they would merge or move the ID-named
  // objects the viewer resolves clicks to (ADR 0005).
  await document.transform(
    dedup(),
    prune({ keepLeaves: true }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  )
  await io.write(output, document)
}

async function build(aircraftId: string, saveBlend: boolean): Promise<void> {
  const layout = join(modelsDir, aircraftId, 'layout.json')
  const work = mkdtempSync(join(tmpdir(), 'freighter-model-'))
  try {
    const raw = join(work, 'raw.glb')
    const blend = join(modelsDir, aircraftId, `${aircraftId}-placeholder.blend`)
    run(
      findBlender(),
      [
        '--background',
        '--factory-startup',
        '--python',
        join(modelsDir, 'build_placeholder.py'),
        '--',
        layout,
        raw,
        ...(saveBlend ? [blend] : []),
      ],
      repoRoot,
      true,
    )
    const out = modelPath(aircraftId)
    await compress(raw, out)
    const kb = (n: number) => `${(n / 1024).toFixed(0)} kB`
    console.log(
      `${relative(repoRoot, out)}: ${kb(statSync(raw).size)} -> ${kb(statSync(out).size)}`,
    )
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const saveBlend = args.includes('--blend')
  const requested = args.filter((a) => !a.startsWith('--'))
  const aircraft = requested.length
    ? requested
    : readdirSync(modelsDir).filter((d) =>
        existsSync(join(modelsDir, d, 'geometry.yaml')),
      )
  try {
    run(
      findPython(),
      ['-m', 'aircraft_research', 'model-layout', ...aircraft],
      researchDir,
    )
    for (const id of aircraft) await build(id, saveBlend)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }
}

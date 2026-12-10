/**
 * Copies the compiled research data and the 3D models into public/ (ADR 0003).
 *
 *   data/dist/*.json            -> public/data/
 *   assets/3d-models/**\/*.glb  -> public/models/
 *
 * Both targets are git-ignored and rebuilt from scratch on every run, so a
 * removed aircraft or model never lingers. Runs before `dev` and `build`.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface CopyResult {
  data: string[]
  models: string[]
}

export function copyAssets(repoRoot: string, publicDir: string): CopyResult {
  const dataSrc = join(repoRoot, 'data', 'dist')
  if (!existsSync(join(dataSrc, 'index.json'))) {
    throw new Error(
      `No compiled research data in ${dataSrc}.\n` +
        'Build it first: cd scripts/data-processing && aircraft-research build',
    )
  }

  const models = findGlbs(join(repoRoot, 'assets', '3d-models'))
  const names = models.map((m) => basename(m))
  const duplicate = names.find((n, i) => names.indexOf(n) !== i)
  if (duplicate) {
    throw new Error(
      `Two models are both named ${duplicate}; names must be unique.`,
    )
  }

  const dataOut = join(publicDir, 'data')
  const modelsOut = join(publicDir, 'models')
  for (const dir of [dataOut, modelsOut]) {
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
  }

  const data = readdirSync(dataSrc)
    .filter((f) => f.endsWith('.json'))
    .sort()
  for (const f of data) copyFileSync(join(dataSrc, f), join(dataOut, f))
  for (const m of models) copyFileSync(m, join(modelsOut, basename(m)))

  return { data, models: names.sort() }
}

function findGlbs(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.glb'))
    .map((f) => join(dir, f))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const frontend = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  try {
    const { data, models } = copyAssets(
      resolve(frontend, '..', '..'),
      join(frontend, 'public'),
    )
    console.log(
      `assets: ${data.length} data file(s), ${models.length} model(s) copied to public/`,
    )
  } catch (err) {
    console.error((err as Error).message)
    process.exit(1)
  }
}

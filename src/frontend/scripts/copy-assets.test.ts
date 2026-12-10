// @vitest-environment node
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { copyAssets } from './copy-assets.ts'

let root: string
let pub: string

function file(path: string, text = '{}') {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'copy-assets-'))
  pub = join(root, 'src', 'frontend', 'public')
})

describe('copyAssets', () => {
  it('copies the data bundles and every GLB', () => {
    file(join(root, 'data', 'dist', 'index.json'))
    file(join(root, 'data', 'dist', 't1.json'))
    file(join(root, 'assets', '3d-models', 't1', 't1.glb'), 'glb')
    file(join(root, 'assets', '3d-models', 't1', 'geometry.yaml'), 'x')

    const result = copyAssets(root, pub)

    expect(result).toEqual({
      data: ['index.json', 't1.json'],
      models: ['t1.glb'],
    })
    expect(readdirSync(join(pub, 'models'))).toEqual(['t1.glb'])
  })

  it('removes files left from an earlier run', () => {
    file(join(root, 'data', 'dist', 'index.json'))
    file(join(pub, 'data', 'old.json'))
    file(join(pub, 'models', 'old.glb'))

    copyAssets(root, pub)

    expect(readdirSync(join(pub, 'data'))).toEqual(['index.json'])
    expect(readdirSync(join(pub, 'models'))).toEqual([])
  })

  it('explains how to build the data when it is missing', () => {
    expect(() => copyAssets(root, pub)).toThrow(/aircraft-research build/)
  })

  it('rejects two models with the same file name', () => {
    file(join(root, 'data', 'dist', 'index.json'))
    file(join(root, 'assets', '3d-models', 'a', 'x.glb'))
    file(join(root, 'assets', '3d-models', 'b', 'x.glb'))

    expect(() => copyAssets(root, pub)).toThrow(/x\.glb/)
  })
})

/// <reference types="node" />
// Loads a GLB from disk the way the viewer does: three's GLTFLoader with the
// meshopt decoder. For tests in the node environment and scripts/check-model.ts.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

/** A path from the repository root. */
export const repoPath = (path: string) =>
  fileURLToPath(new URL(`../../../../${path}`, import.meta.url))

export function loadGlb(path: string): Promise<GLTF> {
  const bytes = readFileSync(path)
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  )
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  return new Promise((resolve, reject) =>
    loader.parse(buffer, '', resolve, reject),
  )
}

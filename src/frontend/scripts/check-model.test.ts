// @vitest-environment node
import { Group, Mesh, type Object3D } from 'three'
import { describe, expect, it } from 'vitest'
import { makeBundle, makeNode } from '../src/data/test-fixtures.ts'
import { checkModel } from './check-model.ts'

// Named as GLTFLoader leaves them: `name` sanitized, the original in userData.
function named<T extends Object3D>(object: T, name: string): T {
  object.name = name.replace(/[.:/[\]]/g, '')
  object.userData.name = name
  return object
}

function group(name: string, ...children: Object3D[]): Group {
  const out = named(new Group(), name)
  if (children.length) out.add(...children)
  return out
}

const mesh = (name: string) => named(new Mesh(), name)

// The fixture's default engine is alpha. Its mesh nodes are nose-gear and
// engine-alpha; landing-gear declares `geometry: none`.
const noseGear = () =>
  group('test-plane.nose-gear', mesh('test-plane.nose-gear/leg'))
const engineAlpha = () => mesh('test-plane.engine-alpha')

function scene(...children: Object3D[]): Group {
  const root = new Group()
  root.add(...children)
  return root
}

const found = (root: Object3D, bundle = makeBundle()) =>
  checkModel(root, bundle).map(({ kind, name }) => ({ kind, name }))

describe('checkModel', () => {
  it('accepts a model that matches the data', () => {
    expect(found(scene(noseGear(), engineAlpha()))).toEqual([])
  })

  it('accepts unnamed wrappers and nested parts', () => {
    const wrapped = new Group().add(noseGear(), engineAlpha())
    expect(found(scene(wrapped))).toEqual([])
  })

  it('reports a mesh with no node above it, and where it is', () => {
    const stray = group('test-plane.winglet', mesh('test-plane.winglet/left'))
    const problems = checkModel(
      scene(noseGear(), engineAlpha(), stray),
      makeBundle(),
    )
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatchObject({
      kind: 'mesh-without-data',
      name: 'test-plane.winglet/left',
    })
    expect(problems[0]?.message).toContain(
      'test-plane.winglet > test-plane.winglet/left',
    )
  })

  it('reports a mesh node with no object', () => {
    expect(found(scene(engineAlpha()))).toEqual([
      { kind: 'data-without-mesh', name: 'test-plane.nose-gear' },
    ])
  })

  it('reports a mesh node whose object has no mesh', () => {
    expect(found(scene(group('test-plane.nose-gear'), engineAlpha()))).toEqual([
      { kind: 'data-without-mesh', name: 'test-plane.nose-gear' },
    ])
  })

  it('counts the meshes of nested nodes for an empty that holds them', () => {
    // A gear leg: an empty on its trunnion, its meshes those of its parts.
    const bundle = makeBundle()
    bundle.nodes.push(
      makeNode('test-plane.strut', 'test-plane.nose-gear', {
        geometry: 'mesh',
      }),
    )
    const gear = group(
      'test-plane.nose-gear',
      group('test-plane.strut', mesh('test-plane.strut/tube')),
    )
    expect(found(scene(gear, engineAlpha()), bundle)).toEqual([])
  })

  it('reports an object named after a geometry: none node', () => {
    const gear = group('test-plane.landing-gear', noseGear())
    expect(found(scene(gear, engineAlpha()))).toEqual([
      { kind: 'unexpected-object', name: 'test-plane.landing-gear' },
    ])
  })

  describe('with a node for another engine', () => {
    const bundle = () => {
      const out = makeBundle()
      out.nodes.push(
        makeNode('test-plane.engine-beta', null, {
          when: { engine: 'beta' },
          geometry: 'mesh',
        }),
      )
      return out
    }

    it('lets a choice that is not the default lack a mesh', () => {
      expect(found(scene(noseGear(), engineAlpha()), bundle())).toEqual([])
    })

    it('knows that choice’s mesh when the model has one', () => {
      const beta = mesh('test-plane.engine-beta')
      expect(found(scene(noseGear(), engineAlpha(), beta), bundle())).toEqual(
        [],
      )
    })

    it('still needs the default choice’s mesh', () => {
      const beta = mesh('test-plane.engine-beta')
      expect(found(scene(noseGear(), beta), bundle())).toEqual([
        { kind: 'data-without-mesh', name: 'test-plane.engine-alpha' },
      ])
    })
  })
})

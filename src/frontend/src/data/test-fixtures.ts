// A small, valid bundle for unit tests. Typed as AircraftBundle, so a schema
// change that the types pick up breaks typecheck here as well as in the tests.
import type { AircraftBundle, Node } from './schema.ts'

export function makeNode(
  id: string,
  parentId: string | null,
  extra: Partial<Node> = {},
): Node {
  return {
    confidence: 'manufacturer',
    citations: [{ source: 'test-source', locator: 'p. 1', note: null }],
    basis: null,
    id,
    parentId,
    kind: parentId === null ? 'system' : 'assembly',
    name: id,
    status: 'draft',
    ata: '32',
    zone: null,
    when: {},
    description: null,
    function: null,
    aliases: [],
    specifications: [],
    geometry: 'none',
    modelObjects: [],
    ...extra,
  }
}

export function makeBundle(): AircraftBundle {
  return {
    schemaVersion: '1.3.0',
    contentHash: 'test',
    aircraft: {
      confidence: 'manufacturer',
      citations: [{ source: 'test-source', locator: null, note: null }],
      basis: null,
      id: 'test-plane',
      name: 'Test Plane',
      manufacturer: 'Test',
      family: 'T',
      variant: 'T-1',
      summary: null,
      options: [
        {
          confidence: 'regulatory',
          citations: [{ source: 'test-source', locator: null, note: null }],
          basis: null,
          id: 'engine',
          label: 'Engine',
          default: 'alpha',
          choices: [
            { id: 'alpha', label: 'Alpha', description: null, models: [] },
            { id: 'beta', label: 'Beta', description: null, models: [] },
          ],
        },
      ],
      specifications: [],
    },
    nodes: [
      makeNode('test-plane.landing-gear', null),
      makeNode('test-plane.nose-gear', 'test-plane.landing-gear', {
        geometry: 'mesh',
      }),
      makeNode('test-plane.engine-alpha', null, {
        when: { engine: 'alpha' },
        geometry: 'mesh',
      }),
    ],
    relationships: [
      {
        confidence: 'general-engineering',
        citations: [],
        basis: null,
        from: 'test-plane.nose-gear',
        to: 'test-plane.landing-gear',
        type: 'attaches-to',
        when: {},
        description: null,
      },
    ],
    sources: [
      {
        id: 'test-source',
        title: 'Test source',
        publisher: 'Test',
        tier: 'manufacturer',
        documentType: 'aircraft-characteristics',
        documentNumber: null,
        revision: null,
        revisionDate: null,
        url: null,
        retrieved: null,
        sha256: null,
        license: 'Test only',
        usageNotes: null,
        appliesTo: ['test-plane'],
      },
    ],
    ataChapters: { '32': 'Landing gear' },
  }
}

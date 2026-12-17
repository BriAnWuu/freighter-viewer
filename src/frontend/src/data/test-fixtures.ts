// A small, valid bundle for unit tests. Typed as AircraftBundle, so a schema
// change that the types pick up breaks typecheck here as well as in the tests.
import type { AircraftBundle, Node, GlossaryTerm } from './schema.ts'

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
    areas: [],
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

/** A glossary term citing the test source; `term` defaults to the ID. */
export function makeTerm(
  id: string,
  extra: Partial<GlossaryTerm> = {},
): GlossaryTerm {
  return {
    confidence: 'general-engineering',
    citations: [{ source: 'test-source', locator: 'p. 9', note: null }],
    basis: null,
    id,
    term: id,
    aliases: [],
    definition: `About ${id}.`,
    ata: null,
    seeAlso: [],
    notLinkedIn: [],
    ...extra,
  }
}

export function makeBundle(): AircraftBundle {
  return {
    schemaVersion: '1.5.0',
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
        areas: ['700'],
      }),
      makeNode('test-plane.engine-alpha', null, {
        when: { engine: 'alpha' },
        geometry: 'mesh',
        areas: ['400'],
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
    areaScheme: {
      confidence: 'general-engineering',
      citations: [{ source: 'test-source', locator: 'fig. 1', note: null }],
      basis: null,
      labels: { '400': 'Engines', '700': 'Landing gear' },
    },
    glossary: [],
  }
}

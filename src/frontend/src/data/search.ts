// Client-side search over the nodes of one configuration (Phase 2, step 2):
// a plain normalised substring and token match over name, aliases, ID and
// description. No fuzzy matching yet; the tracker's pivot table says when to
// add a library.
//
// Every word of the query must appear somewhere in a node's fields (in any
// order, and as part of a word: "gea" finds "gear"). Results are ranked by
// the best field they matched in: name before aliases before ID before
// description, and an exact or leading match before a match inside.
import type { AircraftLookups } from './lookups.ts'
import type { Node } from './schema.ts'

export type MatchField = 'name' | 'alias' | 'id' | 'description'

export interface SearchResult {
  node: Node
  /**
   * The best field the query matched in, for showing why it matched;
   * `several` when its words are spread over different fields.
   */
  field: MatchField | 'several'
  /** Higher is better; only for ordering. */
  score: number
}

/**
 * Lower case, accents dropped, and anything but letters and digits turned
 * into single spaces: "Nose-gear" and "nose gear" are the same, and so are
 * "1L" and "1l".
 */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** The words of a query, normalised; empty for a blank query. */
export function queryTokens(query: string): string[] {
  const text = normalize(query)
  return text === '' ? [] : text.split(' ')
}

const FIELD_SCORE: Record<MatchField, number> = {
  name: 400,
  alias: 300,
  id: 200,
  description: 100,
}

/**
 * How well one field matches, 0 for not at all: the whole query as the
 * field, at its start, at a word start, anywhere, or only word by word.
 */
function fieldScore(field: string, phrase: string, tokens: string[]): number {
  if (field === phrase) return 50
  if (field.startsWith(phrase)) return 40
  if (` ${field}`.includes(` ${phrase}`)) return 30
  if (field.includes(phrase)) return 20
  if (tokens.every((t) => field.includes(t))) return 10
  return 0
}

/**
 * The nodes matching `query`, best first; ties keep bundle order. Empty for
 * a blank query. The aircraft prefix of IDs (`a330-200f.`) is not searched,
 * or "a330" would match every node.
 */
export function searchNodes(
  lookups: AircraftLookups,
  query: string,
): SearchResult[] {
  const tokens = queryTokens(query)
  if (tokens.length === 0) return []
  const phrase = tokens.join(' ')
  const prefix = `${lookups.bundle.aircraft.id}.`

  const results: SearchResult[] = []
  for (const node of lookups.bundle.nodes) {
    const fields: [MatchField, string][] = [
      ['name', normalize(node.name)],
      ...node.aliases.map((a): [MatchField, string] => ['alias', normalize(a)]),
      [
        'id',
        normalize(
          node.id.startsWith(prefix) ? node.id.slice(prefix.length) : node.id,
        ),
      ],
      ['description', normalize(node.description ?? '')],
    ]
    // Every word must appear in some field, not necessarily the same one.
    const all = fields.map(([, text]) => text).join(' ')
    if (!tokens.every((t) => all.includes(t))) continue

    let best: SearchResult | null = null
    for (const [field, text] of fields) {
      const s = fieldScore(text, phrase, tokens)
      if (s === 0) continue
      const score = FIELD_SCORE[field] + s
      if (!best || score > best.score) best = { node, field, score }
    }
    // Words spread over several fields: ranked below every single-field match.
    results.push(best ?? { node, field: 'several', score: 1 })
  }
  // Array.prototype.sort is stable, so equal scores keep bundle order.
  return results.sort((a, b) => b.score - a.score)
}

/**
 * Where the query's words appear in `text`, as [start, end) ranges in the
 * original string, merged and in order, for marking matches in a name.
 * Uses the same normalisation as the search, one character at a time.
 */
export function matchRanges(text: string, query: string): [number, number][] {
  const tokens = queryTokens(query)
  if (tokens.length === 0) return []
  // One normalised character per original one, so indexes line up.
  const folded = [...text]
    .map((c) => {
      const n = normalize(c)
      return n === '' ? ' ' : n[0]
    })
    .join('')
  // Indexes into `folded` are code points; map them back to string indexes.
  const offsets: number[] = []
  let at = 0
  for (const c of text) {
    offsets.push(at)
    at += c.length
  }
  offsets.push(at)

  const ranges: [number, number][] = []
  for (const token of tokens) {
    for (
      let i = folded.indexOf(token);
      i !== -1;
      i = folded.indexOf(token, i + 1)
    ) {
      ranges.push([offsets[i]!, offsets[i + token.length]!])
    }
  }
  ranges.sort((a, b) => a[0] - b[0])
  const merged: [number, number][] = []
  for (const range of ranges) {
    const last = merged.at(-1)
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1])
    else merged.push([...range])
  }
  return merged
}

/**
 * Why a result matched, when its name alone does not show it: the alias that
 * matched, or the field. Null for a name match.
 */
export function matchNote(result: SearchResult, query: string): string | null {
  switch (result.field) {
    case 'name':
      return null
    case 'alias': {
      const tokens = queryTokens(query)
      const alias = result.node.aliases.find((a) =>
        tokens.every((t) => normalize(a).includes(t)),
      )
      return alias ? `also called ${alias}` : 'other name'
    }
    case 'id':
      return 'in ID'
    case 'description':
      return 'in description'
    case 'several':
      return 'across fields'
  }
}

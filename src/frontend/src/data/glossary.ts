// Finding glossary terms in running text (Phase 2, step 6), so the info
// panel can link them, and searching the glossary.
import type { GlossaryTerm } from './schema.ts'
import { normalize, queryTokens } from './search.ts'

/** A piece of text: plain, or a mention of a glossary term. */
export type Segment = { text: string; termId?: string }

export interface TermMatcher {
  /**
   * Splits text into plain pieces and term mentions. Whole words only, with
   * plural -s or -es; longer names first ("horizontal stabilizer" before a
   * shorter term inside it); only the first mention of each term, so a
   * paragraph is not a sea of links. A mention inside one of the term's
   * `notLinkedIn` phrases is not linked. `skip` leaves one term out (a
   * term's own definition, say).
   */
  segments(text: string, skip?: string): Segment[]
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A whole-word, case-insensitive pattern for any of these phrases. */
const anyOf = (phrases: readonly string[], plurals: boolean) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}-])(?:${phrases.map(escape).join('|')})${plurals ? '(?:e?s)?' : ''}(?![\\p{L}\\p{N}-])`,
    'giu',
  )

/** An all-capitals abbreviation (APU, CG, LD3) matches only in capitals. */
const isAbbreviation = (name: string) => /^[A-Z0-9]+$/.test(name)

export function termMatcher(glossary: readonly GlossaryTerm[]): TermMatcher {
  const byName = new Map<string, string>()
  const exact = new Map<string, string>()
  for (const term of glossary) {
    for (const name of [term.term, ...term.aliases]) {
      if (isAbbreviation(name)) exact.set(name, term.id)
      else byName.set(name.toLowerCase(), term.id)
    }
  }
  const names = [...byName.keys(), ...exact.keys()].sort(
    (a, b) => b.length - a.length,
  )
  const pattern = names.length === 0 ? null : anyOf(names, true)
  const unlinked = glossary
    .filter((term) => term.notLinkedIn.length > 0)
    .map((term) => ({ id: term.id, pattern: anyOf(term.notLinkedIn, false) }))

  /** Where in the text each term must not be linked: [start, end) ranges. */
  const blocked = (text: string) =>
    unlinked.flatMap(({ id, pattern }) =>
      [...text.matchAll(pattern)].map((m) => ({
        id,
        start: m.index,
        end: m.index + m[0].length,
      })),
    )

  const idOf = (found: string): string | undefined => {
    for (const candidate of [found, found.replace(/e?s$/, '')]) {
      if (exact.has(candidate)) return exact.get(candidate)
    }
    const lower = found.toLowerCase()
    return (
      byName.get(lower) ??
      byName.get(lower.replace(/s$/, '')) ??
      byName.get(lower.replace(/es$/, ''))
    )
  }

  return {
    segments(text, skip) {
      if (!pattern) return [{ text }]
      const out: Segment[] = []
      const seen = new Set<string>()
      const ranges = blocked(text)
      let at = 0
      for (const match of text.matchAll(pattern)) {
        const id = idOf(match[0])
        if (id === undefined || id === skip || seen.has(id)) continue
        const end = match.index + match[0].length
        if (
          ranges.some(
            (r) => r.id === id && r.start <= match.index && end <= r.end,
          )
        ) {
          continue
        }
        seen.add(id)
        if (match.index > at) out.push({ text: text.slice(at, match.index) })
        out.push({ text: match[0], termId: id })
        at = match.index + match[0].length
      }
      if (at < text.length) out.push({ text: text.slice(at) })
      return out
    },
  }
}

/**
 * The terms whose name, other names or definition contain every word of the
 * query (as part of a word), in alphabetical order; all of them for a blank
 * query.
 */
export function searchGlossary(
  glossary: readonly GlossaryTerm[],
  query: string,
): GlossaryTerm[] {
  const tokens = queryTokens(query)
  const sorted = glossary.toSorted((a, b) => a.term.localeCompare(b.term))
  if (tokens.length === 0) return sorted
  return sorted.filter((term) => {
    const text = normalize(
      [term.term, ...term.aliases, term.definition].join(' '),
    )
    return tokens.every((t) => text.includes(t))
  })
}

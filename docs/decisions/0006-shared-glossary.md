# ADR 0006: One shared glossary, cited in the data, plain in the viewer

- Status: accepted
- Date: 2026-12-17

## Context

Phase 2 adds a glossary (CLAUDE.md §3.4): short definitions of the words the
component descriptions use, such as bogie, nacelle, slat or ULD. Two questions
had to be settled:

- **Where terms live.** Most terms mean the same on every aircraft. A bogie is
  a bogie on the A330-200F and on the 747-8F.
- **Whether terms carry sources.** Glossaries rarely cite each entry, and a
  definition with a badge and a list of citations reads like a record, not an
  explanation. But every record in this project carries a confidence level
  (CLAUDE.md §4.3), and the validator requires a citation for every level but
  `estimated`. Recording where a definition came from also guards against the
  risk in the Phase 2 plan that definitions drift into copying their sources.

## Decision

- **One shared file, `data/references/glossary.yaml`**, beside the source
  register. Each term has an `id`, the `term`, optional `aliases`, a
  `definition`, an optional `ata` chapter, `seeAlso` (other term IDs),
  `notLinkedIn` (phrases where the word means something else), and
  evidence: `confidence` and `citations`, required as for any record.
- **Definitions are generic and in our own words.** No aircraft figures: a
  measurement belongs in a specification, cited to the aircraft's documents.
  A definition giving a measurement is a validation warning.
- **The build copies the whole glossary into every aircraft bundle**
  (`glossary`, schema 1.5.0), sorted by term, and adds the sources it cites to
  the bundle's `sources`. One file to fetch and one validator. A separate
  glossary file becomes worth it only at a few hundred terms.
- **The viewer shows definitions without citations.** The Glossary tab shows
  the term, other names, chapter, definition and related terms. A term's
  sources are listed in the Sources tab, under "Cited by", like any other
  record's.
- **A glossary citation may name an aircraft's document** (such as the A330
  AC for container types), as long as the definition stays generic. The
  aircraft-scope check on citations does not apply to glossary terms.

## Checks

- Unique IDs; no name or alias used by two terms (ignoring case); `seeAlso`
  targets exist; known sources, the confidence-tier rule and locators as for
  other records.
- **Own words** (`validate`, local only): a definition that shares 8 or more
  words in a row with the extracted text of a source it cites is a warning.
  The text lives in the git-ignored `research-cache/`, so CI skips this check.

## Consequences

- A term added for one aircraft is available to all, so wording must not
  assume one aircraft.
- The bundle grows with the glossary: about 25 terms add a few kilobytes.
- The viewer links the first mention of each term in a paragraph. Where a
  word has another meaning in a phrase ("bogie pitch"), the term lists the
  phrase in `notLinkedIn` and is not linked there.

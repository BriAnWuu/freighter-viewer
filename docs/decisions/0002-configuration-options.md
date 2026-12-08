# ADR 0002: Selectable configuration options; A330-200F engine defaults to PW4000

- Status: accepted
- Date: 2026-12-08

## Context

The A330-200F is certified in two engine versions (EASA TCDS A.004, Section 1,
III.5.1): the A330-223F with Pratt & Whitney PW4000-series engines and the
A330-243F with Rolls-Royce Trent 772B-60. Their nacelles look different, the
engine sits at a different distance from the nose (AC §2-2-0: 18.25 m PW vs
18.08 m RR), and published payload differs (AC §2-1-1: 64 742 kg vs 65 000 kg
at WV000). Choosing one engine would discard sourced data and misrepresent the
other version. The 747-8F and later aircraft will have similar choices.

## Decision

- An aircraft may declare **option groups** (`options` in `aircraft.yaml`), each
  with choices, a `default`, and evidence like any other fact.
- Any node, specification or relationship may carry **`when`**, e.g.
  `when: {engine: trent-700}`. It applies only when every named group is set to
  that choice. No `when` means it applies to every configuration. Children
  inherit their parent's conditions.
- **Engines are modelled as an engine-neutral position with one child per option**:
  `a330-200f.engine-left` contains `engine-left-pw4000` and
  `engine-left-trent-700`. Each child has its own mesh, named by its ID, so the
  viewer swaps engines by toggling visibility without reloading the model.
- **Default for the A330-200F: `pw4000`.** The viewer shows it until the user
  picks the other option.
- The validator rejects unknown groups or choices, a default that is not a
  choice, a child that contradicts its parent, and a relationship that
  contradicts its endpoints.
- Schema version 1.1.0 (additive: existing data stays valid).

## Consequences

- Both engine versions stay in the data with their own sources; nothing is lost.
- The 3D model needs both nacelles; only the default has to exist for Phase 1.
  The Trent 700 mesh can follow, and the Phase 1 mesh/data check must accept a
  non-default option without a mesh until then.
- The viewer needs a small options control and must filter nodes, specs and
  relationships by the current selection.
- Options are flat and independent. If a later aircraft has choices that
  depend on each other, revisit this.

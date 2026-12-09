# ADR 0004: Model the production A330-200F, not the A330-200P2F conversion

- Status: accepted
- Date: 2026-12-09

## Context

There are two kinds of A330-200 freighter:

- **The A330-200F**, built as a freighter by Airbus and certified as the
  A330-223F (PW4000 engines) and A330-243F (Trent 700 engines) in EASA TCDS
  A.004.
- **The A330-200P2F**, a former passenger A330-200 converted to carry freight
  after it left the factory.

The two look alike, and public sources often mix them up. The project needs one
clear subject so that every dimension, weight and component can be traced to
documents about that aircraft (CLAUDE.md §4.3).

## Decision

Model the **production A330-200F** only. `a330-200f` means this aircraft
throughout the data, the 3D model and the UI.

Reasons:

- **The sources describe it.** The Airbus AC has pages specific to the
  A330-200F, marked "ON A/C A330-200F" (for example the general dimensions and
  the landing gear footprint). TCDS A.004 lists its certified models and
  engines. Converted aircraft are not covered by either document.
- **It has the showcase detail.** The blister fairing under the nose
  (CLAUDE.md §5.1) belongs to the production freighter. The nose-gear
  attachment was lowered to bring the ground attitude close to level for cargo
  handling, and the fairing covers it (FlightGlobal, quoting Airbus engineers;
  see `a330-200f.nose-gear-fairing`).
- **One configuration per aircraft ID.** Within the production freighter, the
  only option modelled is the engine choice (ADR 0002). A conversion would add
  differences in airframe, doors, deck and weights that the current sources do
  not document.

## Consequences

- Data that applies only to a P2F, or to the passenger A330-200, is out of
  scope. Some AC sections cover several A330 models together. From those, use
  only values stated for the A330-200F, or stated for all models including it.
- Sources that don't say which freighter they mean are not cited for
  `a330-200f` facts until checked.
- If the P2F is ever added, it gets its own aircraft ID (e.g. `a330-200p2f`),
  its own sources and its own model. It may share slugs from the system
  template for the comparison view, but it never shares data records with
  `a330-200f`.
- The aircraft summary in `data/aircraft/a330-200f/aircraft.yaml` already
  states this. This ADR records the reason.

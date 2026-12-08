"""Create the folder skeleton for a new aircraft.

Every aircraft starts from the same top-level system list, so node slugs
(``<aircraft>.landing-gear``) line up across aircraft for the comparison view.
Nodes start as ``planned``: no facts, nothing to source yet.
"""

from __future__ import annotations

from datetime import date
from pathlib import Path

from .loader import Paths
from .models import KEBAB_RE

# (slug, kind, name, ATA chapter, parent slug)
STANDARD_SYSTEMS: list[tuple[str, str, str, str, str | None]] = [
    ("structures", "system", "Airframe structure", "51", None),
    ("fuselage", "subsystem", "Fuselage", "53", "structures"),
    ("wings", "subsystem", "Wings", "57", "structures"),
    ("stabilizers", "subsystem", "Stabilizers", "55", "structures"),
    ("nacelles-pylons", "subsystem", "Nacelles and pylons", "54", "structures"),
    ("doors", "system", "Doors", "52", None),
    ("landing-gear", "system", "Landing gear", "32", None),
    ("powerplant", "system", "Powerplant", "71", None),
    ("flight-controls", "system", "Flight controls", "27", None),
    ("hydraulic-power", "system", "Hydraulic power", "29", None),
    ("electrical-power", "system", "Electrical power", "24", None),
    ("fuel", "system", "Fuel", "28", None),
    ("air-conditioning", "system", "Environmental control (air conditioning)", "21", None),
    ("auto-flight", "system", "Auto flight", "22", None),
    ("communications", "system", "Communications", "23", None),
    ("indicating-recording", "system", "Indicating and recording", "31", None),
    ("navigation", "system", "Navigation", "34", None),
    ("cargo-handling", "system", "Cargo loading and handling", "25", None),
]

AIRCRAFT_YAML = """\
# Aircraft record for {name}.
# Field reference: docs/research/pipeline.md
id: {id}
name: {name}
manufacturer: {manufacturer}
family: {family}
variant: {variant}
# summary: >-
#   One or two sentences. A summary needs confidence and citations.
# confidence: manufacturer
# citations:
#   - source: <source-id>
#     locator: "§1.2, p. 1-2-0"
specifications: []
#  - key: overall-length
#    label: Overall length
#    value: 0.0
#    unit: m
#    confidence: manufacturer
#    citations:
#      - source: <source-id>
#        locator: "§2.2, p. 2-2-0-1"
"""

RELATIONSHIPS_YAML = """\
# Typed links between nodes: attaches-to, houses, powers, feeds, drives,
# actuates, controls, monitors, protects, connects-to.
# Read as "<from> <type> <to>", e.g. hydraulic pump `feeds` green circuit.
relationships: []
#  - from: {id}.example-pump
#    to: {id}.example-circuit
#    type: feeds
#    confidence: educational
#    citations:
#      - source: <source-id>
#        locator: "ch. 12"
"""

NOTES_MD = """\
# Research notes: {name}

> Working notes. Facts used by the app live in `data/aircraft/{id}/` with a
> source and confidence level; this file records how they were found.

Started: {today}

## Sources

| Source ID | Status | Notes |
|---|---|---|
| | | |

## Open questions

-

## Conflicts between sources

Record each disagreement, which source won, and why
(for example, published payload figures that differ).

-
"""


def _systems_yaml(aircraft_id: str) -> str:
    lines = [
        "# Top-level systems, from the standard template (scaffold.py).",
        "# status: planned -> draft (sourced) -> reviewed (checked by a second pass).",
        "nodes:",
    ]
    for slug, kind, name, ata, parent in STANDARD_SYSTEMS:
        lines += [
            f"  - id: {aircraft_id}.{slug}",
            f"    parentId: {f'{aircraft_id}.{parent}' if parent else 'null'}",
            f"    kind: {kind}",
            f"    name: {name}",
            f'    ata: "{ata}"',
            "    status: planned",
        ]
    return "\n".join(lines) + "\n"


def new_aircraft(
    paths: Paths,
    aircraft_id: str,
    *,
    name: str,
    manufacturer: str,
    family: str,
    variant: str,
) -> list[Path]:
    if not KEBAB_RE.match(aircraft_id):
        raise ValueError(f"aircraft id must be kebab-case, got '{aircraft_id}'")
    folder = paths.aircraft_dir / aircraft_id
    if folder.exists():
        raise FileExistsError(f"{folder} already exists")

    fields = dict(
        id=aircraft_id, name=name, manufacturer=manufacturer, family=family, variant=variant,
        today=date.today().isoformat(),
    )
    files = {
        folder / "aircraft.yaml": AIRCRAFT_YAML.format(**fields),
        folder / "nodes" / "00-systems.yaml": _systems_yaml(aircraft_id),
        folder / "relationships.yaml": RELATIONSHIPS_YAML.format(**fields),
    }
    notes = paths.research_notes_dir / f"{aircraft_id}.md"
    if not notes.exists():
        files[notes] = NOTES_MD.format(**fields)

    for path, text in files.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    return list(files)

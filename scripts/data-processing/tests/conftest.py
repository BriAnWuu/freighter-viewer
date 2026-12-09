from __future__ import annotations

import textwrap
from pathlib import Path

import pytest

from aircraft_research.loader import Paths

SOURCES = """
sources:
  - id: maker-doc
    title: Test Aircraft Characteristics
    publisher: Maker
    tier: manufacturer
    documentType: aircraft-characteristics
    url: https://example.com/doc.pdf
    revision: "1"
    retrieved: 2026-01-01
    license: Cite only.
    appliesTo: [t1]
  - id: handbook
    title: Generic Handbook
    publisher: Agency
    tier: general-engineering
    documentType: handbook
    url: https://example.com/hb.pdf
    retrieved: 2026-01-01
    license: Public domain.
"""

AIRCRAFT = """
id: t1
name: Test One
manufacturer: Maker
family: T
variant: T1
specifications:
  - key: overall-length
    label: Overall length
    value: 50.5
    unit: m
    confidence: manufacturer
    citations: [{source: maker-doc, locator: "p. 2"}]
"""

NODES = """
nodes:
  - id: t1.landing-gear
    kind: system
    name: Landing gear
    ata: "32"
    status: draft
    geometry: none
    description: Supports the aircraft on the ground.
    function: Ground support, taxi, takeoff and landing.
    confidence: general-engineering
    citations: [{source: handbook, locator: "ch. 13"}]
  - id: t1.main-gear
    parentId: t1.landing-gear
    kind: assembly
    name: Main gear
    ata: "32-10"
  - id: t1.gear-actuator
    parentId: t1.main-gear
    kind: component
    name: Retraction actuator
    ata: "32-30"
"""

RELATIONSHIPS = """
relationships:
  - from: t1.gear-actuator
    to: t1.main-gear
    type: actuates
    confidence: estimated
    basis: Typical retraction arrangement.
"""


@pytest.fixture
def repo(tmp_path: Path) -> Paths:
    paths = Paths(tmp_path)
    paths.schema_dir.mkdir(parents=True)
    write(paths.sources_file, SOURCES)
    folder = paths.aircraft_dir / "t1"
    write(folder / "aircraft.yaml", AIRCRAFT)
    write(folder / "nodes" / "10-gear.yaml", NODES)
    write(folder / "relationships.yaml", RELATIONSHIPS)
    return paths


def write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(textwrap.dedent(text).lstrip(), encoding="utf-8")

from __future__ import annotations

import json
import textwrap
from pathlib import Path

from conftest import NODES, SOURCES, write

from aircraft_research import build, report
from aircraft_research.cli import main
from aircraft_research.issues import Severity
from aircraft_research.loader import Paths, load_all
from aircraft_research.validate import validate


def errors(paths: Paths) -> list[str]:
    return [i.message for i in validate(load_all(paths)) if i.severity == Severity.ERROR]


def warnings(paths: Paths) -> list[str]:
    return [i.message for i in validate(load_all(paths)) if i.severity == Severity.WARNING]


def add_node(paths: Paths, yaml_text: str) -> None:
    write(paths.aircraft_dir / "t1" / "nodes" / "20-extra.yaml", "nodes:\n" + yaml_text)


def test_valid_dataset_has_no_issues(repo: Paths) -> None:
    assert validate(load_all(repo)) == []


def test_researched_node_must_declare_geometry(repo: Paths) -> None:
    add_node(repo, """
  - id: t1.nose-gear
    parentId: t1.landing-gear
    kind: assembly
    name: Nose gear
    ata: "32-20"
    status: draft
    description: Steerable gear.
    function: Supports the nose.
    confidence: general-engineering
    citations: [{source: handbook, locator: "ch. 13"}]
""")
    assert warnings(repo) == ["geometry not declared ('mesh' or 'none')"]


def test_geometry_must_be_mesh_or_none(repo: Paths) -> None:
    add_node(repo, """
  - id: t1.nose-gear
    parentId: t1.landing-gear
    kind: assembly
    name: Nose gear
    ata: "32-20"
    geometry: box
""")
    assert errors(repo)


def test_missing_parent(repo: Paths) -> None:
    add_node(repo, "  - {id: t1.orphan, parentId: t1.nope, kind: part, name: X, ata: '32'}\n")
    assert any("parent 't1.nope' does not exist" in e for e in errors(repo))


def test_parent_cycle(repo: Paths) -> None:
    add_node(
        repo,
        "  - {id: t1.a, parentId: t1.b, kind: part, name: A, ata: '32'}\n"
        "  - {id: t1.b, parentId: t1.a, kind: part, name: B, ata: '32'}\n",
    )
    assert any("parent cycle" in e for e in errors(repo))


def test_kind_cannot_be_above_parent(repo: Paths) -> None:
    add_node(repo, "  - {id: t1.sys, parentId: t1.gear-actuator, kind: system, name: S, ata: '32'}\n")
    assert any("cannot sit under" in e for e in errors(repo))


def test_node_id_must_match_aircraft(repo: Paths) -> None:
    add_node(repo, "  - {id: t2.thing, kind: system, name: T, ata: '32'}\n")
    assert any("must start with 't1.'" in e for e in errors(repo))


def test_duplicate_node_id(repo: Paths) -> None:
    add_node(repo, "  - {id: t1.main-gear, kind: system, name: Dup, ata: '32'}\n")
    assert any("duplicate node id" in e for e in errors(repo))


def test_draft_needs_evidence_and_text(repo: Paths) -> None:
    add_node(repo, "  - {id: t1.x, kind: system, name: X, ata: '32', status: draft}\n")
    errs = errors(repo)
    assert any("confidence is required" in e for e in errs)
    assert any("requires a description" in e for e in errs)


def test_estimated_needs_basis(repo: Paths) -> None:
    write(
        repo.aircraft_dir / "t1" / "relationships.yaml",
        "relationships:\n  - {from: t1.gear-actuator, to: t1.main-gear, type: actuates, confidence: estimated}\n",
    )
    assert any("requires a basis" in e for e in errors(repo))


def test_manufacturer_confidence_needs_manufacturer_source(repo: Paths) -> None:
    write(
        repo.aircraft_dir / "t1" / "nodes" / "10-gear.yaml",
        NODES.replace("confidence: general-engineering", "confidence: manufacturer"),
    )
    assert any("needs a citation of a manufacturer source" in e for e in errors(repo))


def test_unknown_source(repo: Paths) -> None:
    write(
        repo.aircraft_dir / "t1" / "nodes" / "10-gear.yaml",
        NODES.replace("source: handbook", "source: missing-doc"),
    )
    assert any("unknown source 'missing-doc'" in e for e in errors(repo))


def test_source_scoped_to_other_aircraft(repo: Paths) -> None:
    write(repo.sources_file, SOURCES.replace("appliesTo: [t1]", "appliesTo: [t9]"))
    assert any("does not apply to t1" in e for e in errors(repo))


def test_proprietary_manual_rejected(repo: Paths) -> None:
    write(
        repo.sources_file,
        SOURCES + """
          - id: leaked
            title: A330 Aircraft Maintenance Manual
            publisher: Someone
            tier: manufacturer
            documentType: other
            license: n/a
        """.replace("\n        ", "\n"),
    )
    assert any("proprietary manual" in e for e in errors(repo))



UNFETCHED = """
  - id: later-doc
    title: Not Yet Fetched
    publisher: Maker
    tier: manufacturer
    documentType: aircraft-characteristics
    license: Cite only.
"""


def test_uncited_incomplete_source_is_not_a_warning(repo: Paths) -> None:
    write(repo.sources_file, SOURCES + UNFETCHED)
    assert not any(i.subject == "later-doc" for i in validate(load_all(repo)))


def test_cited_incomplete_source_is_a_warning(repo: Paths) -> None:
    write(repo.sources_file, SOURCES + UNFETCHED)
    p = repo.aircraft_dir / "t1" / "aircraft.yaml"
    p.write_text(p.read_text().replace("source: maker-doc", "source: later-doc"))
    warns = warnings(repo)
    assert "no url" in warns
    assert "not yet retrieved and checked" in warns
    assert "no revision recorded" in warns

def test_relationship_to_unknown_node(repo: Paths) -> None:
    write(
        repo.aircraft_dir / "t1" / "relationships.yaml",
        "relationships:\n  - {from: t1.ghost, to: t1.main-gear, type: feeds, confidence: estimated, basis: x}\n",
    )
    assert any("unknown node 't1.ghost'" in e for e in errors(repo))


def test_missing_locator_and_unit_are_warnings(repo: Paths) -> None:
    p = repo.aircraft_dir / "t1" / "aircraft.yaml"
    p.write_text(p.read_text().replace('locator: "p. 2"', "").replace("unit: m", ""))
    warns = warnings(repo)
    assert any("has no locator" in w for w in warns)
    assert any("has no unit" in w for w in warns)
    assert errors(repo) == []


def test_build_bundle(repo: Paths) -> None:
    result = load_all(repo)
    sources = {s.item.id: s.item for s in result.sources}
    bundle = build.make_bundle(result.datasets["t1"], sources)
    build.write_bundles(repo, [bundle])
    data = json.loads((repo.dist_dir / "t1.json").read_text())

    assert [n["id"] for n in data["nodes"]] == ["t1.landing-gear", "t1.main-gear", "t1.gear-actuator"]
    assert data["nodes"][1]["parentId"] == "t1.landing-gear"
    assert data["relationships"][0]["from"] == "t1.gear-actuator"
    assert {s["id"] for s in data["sources"]} == {"maker-doc", "handbook"}
    assert data["ataChapters"] == {"32": "Landing gear"}
    index = json.loads((repo.dist_dir / "index.json").read_text())
    assert index["aircraft"][0]["contentHash"] == data["contentHash"]

    again = build.make_bundle(load_all(repo).datasets["t1"], sources)
    assert again.content_hash == bundle.content_hash, "build must be deterministic"


def test_schema_check(repo: Paths) -> None:
    assert not build.schema_is_current(repo)
    build.write_schema(repo)
    assert build.schema_is_current(repo)


def test_gate(repo: Paths) -> None:
    ds = load_all(repo).datasets["t1"]
    assert report.gate_failures(ds) == ["t1.main-gear", "t1.gear-actuator"]
    assert "Phase 0 gate:** FAIL (1/3" in report.render(ds, {})


def test_scaffolded_aircraft_validates(repo: Paths) -> None:
    rc = main(["--root", str(repo.root), "new-aircraft", "t2", "--name", "Test Two",
               "--manufacturer", "Maker", "--family", "T", "--variant", "T2"])
    assert rc == 0
    assert (repo.research_notes_dir / "t2.md").is_file()
    assert errors(repo) == []
    assert main(["--root", str(repo.root), "build"]) == 0
    assert main(["--root", str(repo.root), "new-aircraft", "t2", "--name", "x",
                 "--manufacturer", "x", "--family", "x", "--variant", "x"]) == 2


def test_repository_data_is_valid() -> None:
    """The real data/ folder must always pass validation."""
    paths = Paths.discover(Path(__file__).parent)
    assert errors(paths) == []
    assert warnings(paths) == []


def test_search_extracted_text(tmp_path: Path) -> None:
    from aircraft_research.documents import search_text

    (tmp_path / "page-0003.txt").write_text("Wing span 60.3 m\nother\n")
    (tmp_path / "page-0010.txt").write_text("SPAN again\n")
    hits = search_text(tmp_path, r"span")
    assert [(h.page, h.line) for h in hits] == [(3, "Wing span 60.3 m"), (10, "SPAN again")]


ENGINE_OPTIONS = """
options:
  - id: engine
    label: Engine
    default: alpha
    confidence: manufacturer
    citations: [{source: maker-doc, locator: "p. 3"}]
    choices:
      - {id: alpha, label: Alpha engine}
      - {id: beta, label: Beta engine}
"""


def add_options(paths: Paths, options: str = ENGINE_OPTIONS) -> None:
    f = paths.aircraft_dir / "t1" / "aircraft.yaml"
    f.write_text(f.read_text(encoding="utf-8") + textwrap.dedent(options).lstrip(), encoding="utf-8")


def test_option_conditions_valid(repo: Paths) -> None:
    add_options(repo)
    add_node(
        repo,
        "  - {id: t1.engine, kind: system, name: Engine, ata: '72'}\n"
        "  - {id: t1.engine-alpha, parentId: t1.engine, kind: assembly, name: A, ata: '72', when: {engine: alpha}}\n"
        "  - {id: t1.engine-beta, parentId: t1.engine, kind: assembly, name: B, ata: '72', when: {engine: beta}}\n",
    )
    assert errors(repo) == []


def test_option_default_must_be_a_choice(repo: Paths) -> None:
    add_options(repo, ENGINE_OPTIONS.replace("default: alpha", "default: gamma"))
    assert any("default 'gamma' is not one of the choices" in e for e in errors(repo))


def test_option_group_needs_evidence(repo: Paths) -> None:
    add_options(repo, "\n".join(l for l in ENGINE_OPTIONS.splitlines() if "confidence" not in l and "citations" not in l))
    assert any("confidence is required" in e for e in errors(repo))


def test_unknown_option_group_and_choice(repo: Paths) -> None:
    add_options(repo)
    add_node(
        repo,
        "  - {id: t1.x, kind: system, name: X, ata: '72', when: {wing: long}}\n"
        "  - {id: t1.y, kind: system, name: Y, ata: '72', when: {engine: gamma}}\n",
    )
    errs = errors(repo)
    assert any("unknown option group 'wing'" in e for e in errs)
    assert any("'gamma' is not a choice of option 'engine'" in e for e in errs)


def test_child_cannot_contradict_parent_option(repo: Paths) -> None:
    add_options(repo)
    add_node(
        repo,
        "  - {id: t1.p, kind: system, name: P, ata: '72', when: {engine: alpha}}\n"
        "  - {id: t1.c, parentId: t1.p, kind: assembly, name: C, ata: '72', when: {engine: beta}}\n",
    )
    assert any("contradicts an ancestor" in e for e in errors(repo))


def test_relationship_cannot_contradict_endpoint_option(repo: Paths) -> None:
    add_options(repo)
    add_node(repo, "  - {id: t1.ea, kind: system, name: EA, ata: '72', when: {engine: alpha}}\n")
    write(
        repo.aircraft_dir / "t1" / "relationships.yaml",
        """
        relationships:
          - from: t1.ea
            to: t1.main-gear
            type: connects-to
            when: {engine: beta}
            confidence: estimated
            basis: Test.
        """,
    )
    assert any("contradicts that of 't1.ea'" in e for e in errors(repo))


def test_extract_survives_a_bad_page(tmp_path: Path, monkeypatch) -> None:
    """One page that pypdf cannot parse is written empty and reported, not fatal."""
    from pypdf import PageObject, PdfWriter

    from aircraft_research.documents import extract_pdf_text

    pdf = tmp_path / "doc.pdf"
    w = PdfWriter()
    for _ in range(3):
        w.add_blank_page(width=100, height=100)
    w.write(pdf)

    calls = {"n": 0}

    def flaky(self, *args, **kwargs):
        calls["n"] += 1
        if calls["n"] == 2:
            raise ValueError("Reached maximum number of tokens per stream.")
        return "text"

    monkeypatch.setattr(PageObject, "extract_text", flaky)
    n, failed = extract_pdf_text(pdf, tmp_path / "text")
    assert (n, failed) == (3, [2])
    assert (tmp_path / "text" / "page-0002.txt").read_text() == ""
    assert (tmp_path / "text" / "page-0003.txt").read_text() == "text"


# --- areas (generic major zones) ------------------------------------------ #

MESH_NODE = """
  - id: t1.nose-gear
    parentId: t1.landing-gear
    kind: assembly
    name: Nose gear
    ata: "32-20"
    {areas}
    geometry: mesh
    status: draft
    description: Steerable gear.
    function: Supports the nose.
    confidence: general-engineering
    citations: [{{source: handbook, locator: "ch. 13"}}]
"""

FAA_HANDBOOK = SOURCES + """
  - id: faa-h-8083-31b
    title: Aviation Maintenance Technician Handbook – Airframe
    publisher: Federal Aviation Administration
    tier: general-engineering
    documentType: handbook
    url: https://example.com/amt.pdf
    retrieved: 2026-01-01
    license: Public domain.
"""


def use_faa_handbook(paths: Paths) -> None:
    write(paths.sources_file, FAA_HANDBOOK)


def test_mesh_node_needs_areas(repo: Paths) -> None:
    add_node(repo, MESH_NODE.format(areas=""))
    assert warnings(repo) == ["geometry 'mesh' but no areas (major zones)"]


def test_areas_are_major_zones_without_repeats(repo: Paths) -> None:
    use_faa_handbook(repo)
    add_node(repo, MESH_NODE.format(areas='areas: ["700", "700"]'))
    assert errors(repo) == ["duplicate area"]
    add_node(repo, MESH_NODE.format(areas='areas: ["710"]'))
    assert errors(repo)


def test_area_scheme_source_must_be_registered(repo: Paths) -> None:
    add_node(repo, MESH_NODE.format(areas='areas: ["700"]'))
    assert any("faa-h-8083-31b" in e for e in errors(repo))


def test_bundle_carries_the_area_scheme_only_when_used(repo: Paths) -> None:
    use_faa_handbook(repo)
    sources = {s.item.id: s.item for s in load_all(repo).sources}
    without = build.make_bundle(load_all(repo).datasets["t1"], sources)
    assert without.area_scheme is None
    assert "faa-h-8083-31b" not in {s.id for s in without.sources}

    add_node(repo, MESH_NODE.format(areas='areas: ["700"]'))
    assert validate(load_all(repo)) == []
    bundle = build.make_bundle(load_all(repo).datasets["t1"], sources)
    data = bundle.model_dump(mode="json", by_alias=True)
    assert data["nodes"][-1]["areas"] == ["700"]
    scheme = data["areaScheme"]
    assert scheme["confidence"] == "general-engineering"
    assert scheme["labels"]["700"] == "Landing gear and gear doors"
    assert "faa-h-8083-31b" in {s["id"] for s in data["sources"]}

from __future__ import annotations

from conftest import write

from aircraft_research import build
from aircraft_research.issues import Severity
from aircraft_research.loader import Paths, load_all
from aircraft_research.validate import validate
from aircraft_research.wording import check_wording

BOGIE = """
  - id: bogie
    term: Bogie
    aliases: [landing gear truck]
    definition: A beam carrying two or more axles at the foot of a gear leg, so the load spreads over several wheels.
    ata: "32"
    seeAlso: [oleo-strut]
    confidence: general-engineering
    citations: [{source: handbook, locator: "ch. 13"}]
  - id: oleo-strut
    term: Oleo strut
    definition: A shock absorber that uses oil forced through an orifice and compressed gas.
    confidence: general-engineering
    citations: [{source: handbook, locator: "ch. 13"}]
"""


def write_glossary(paths: Paths, terms: str = BOGIE) -> None:
    write(paths.glossary_file, "terms:\n" + terms)


def messages(paths: Paths, severity: Severity) -> list[str]:
    return [i.message for i in validate(load_all(paths)) if i.severity == severity]


def test_no_glossary_file_means_no_terms(repo: Paths) -> None:
    assert load_all(repo).glossary == []


def test_valid_glossary(repo: Paths) -> None:
    write_glossary(repo)
    assert [t.item.id for t in load_all(repo).glossary] == ["bogie", "oleo-strut"]
    assert validate(load_all(repo)) == []


def test_term_needs_evidence(repo: Paths) -> None:
    write_glossary(repo, """
  - id: nacelle
    term: Nacelle
    definition: The streamlined housing around an engine.
""")
    assert any("confidence is required" in m for m in messages(repo, Severity.ERROR))


def test_names_and_aliases_are_unique(repo: Paths) -> None:
    write_glossary(repo, BOGIE + """
  - id: truck
    term: Landing Gear Truck
    definition: Another word for it.
    confidence: general-engineering
    citations: [{source: handbook}]
""")
    assert "name 'Landing Gear Truck' is also used by 'bogie'" in messages(repo, Severity.ERROR)


def test_see_also_must_exist(repo: Paths) -> None:
    write_glossary(repo, BOGIE.replace("[oleo-strut]", "[wheel]"))
    assert "see-also 'wheel' is not a term" in messages(repo, Severity.ERROR)


def test_not_linked_in_must_contain_the_term(repo: Paths) -> None:
    write_glossary(repo, BOGIE.replace('    seeAlso: [oleo-strut]\n', '    seeAlso: [oleo-strut]\n    notLinkedIn: ["Bogies of a train", "pitch trimmer"]\n'))
    errors = messages(repo, Severity.ERROR)
    assert "not-linked-in phrase 'pitch trimmer' does not contain the term or an alias" in errors
    assert not any("Bogies of a train" in m for m in errors)


def test_unknown_source_and_tier(repo: Paths) -> None:
    write_glossary(repo, BOGIE.replace("source: handbook", "source: nope", 1))
    assert "cites unknown source 'nope'" in messages(repo, Severity.ERROR)
    write_glossary(repo, BOGIE.replace("confidence: general-engineering", "confidence: manufacturer", 1))
    assert any("needs a citation of a manufacturer" in m for m in messages(repo, Severity.ERROR))


def test_measurement_in_definition_is_a_warning(repo: Paths) -> None:
    write_glossary(repo, BOGIE.replace("so the load spreads", "about 1.4 m apart, so the load spreads"))
    assert any("gives a measurement" in m for m in messages(repo, Severity.WARNING))


def test_glossary_citations_count_as_cited(repo: Paths) -> None:
    # 'handbook' is cited by the glossary alone here, so its completeness
    # is checked like any cited source's (it is complete: no warning).
    write_glossary(repo)
    assert messages(repo, Severity.WARNING) == []


def test_bundle_carries_the_glossary_sorted_with_its_sources(repo: Paths) -> None:
    write_glossary(repo, BOGIE.replace("- id: bogie", "- id: bogie\n    # first in file", 1))
    result = load_all(repo)
    sources = {s.item.id: s.item for s in result.sources}
    glossary = [g.item for g in reversed(result.glossary)]
    data = build.make_bundle(result.datasets["t1"], sources, glossary).model_dump(
        mode="json", by_alias=True
    )
    assert [t["id"] for t in data["glossary"]] == ["bogie", "oleo-strut"]
    assert data["glossary"][0]["seeAlso"] == ["oleo-strut"]
    assert "handbook" in {s["id"] for s in data["sources"]}


def test_wording_check_flags_copied_definitions(repo: Paths) -> None:
    write_glossary(repo)
    text = repo.cache_dir / "handbook" / "text"
    write(text / "page-0001.txt",
          "Many large aircraft use a shock absorber that uses oil forced\n"
          "through an orifice and compressed gas to cushion landing.")
    issues = check_wording(repo, load_all(repo).glossary)
    assert [i.subject for i in issues] == ["oleo-strut"]
    assert "own words" in issues[0].message


def test_wording_check_joins_words_hyphenated_across_lines(repo: Paths) -> None:
    write_glossary(repo)
    write(repo.cache_dir / "handbook" / "text" / "page-0001.txt",
          "A beam carry-\ning two or more axles at")
    # Exactly 8 words once "carry-ing" is joined; 7 and a stray "ing" if not.
    assert [i.subject for i in check_wording(repo, load_all(repo).glossary)] == ["bogie"]


def test_wording_check_skips_sources_without_a_cache(repo: Paths) -> None:
    write_glossary(repo)
    assert check_wording(repo, load_all(repo).glossary) == []

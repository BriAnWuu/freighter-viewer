"""Cross-record checks that a single-record schema cannot express."""

from __future__ import annotations

import re
from collections.abc import Iterable, Iterator
from pathlib import Path

from .areas import AREA_SCHEME
from .ata import ATA_CHAPTERS, chapter_of
from .issues import Issue, Severity
from .loader import Dataset, Located, LoadResult
from .models import (
    KIND_RANK,
    NODE_ID_RE,
    Citation,
    Confidence,
    Evidence,
    Geometry,
    GlossaryTerm,
    NodeKind,
    ResearchStatus,
    Source,
    SourceTier,
)

# Proprietary manuals the project must never use (CLAUDE.md §4.1), including
# copies found on document-sharing sites.
PROHIBITED_SOURCE_RE = re.compile(
    r"\b(aircraft maintenance manual|illustrated parts catalog(ue)?|structural repair manual"
    r"|component maintenance manual|flight crew operating manual|AMM|IPC|SRM|CMM|FCOM)\b",
    re.IGNORECASE,
)

# A confidence level may only be claimed when backed by a source of that tier.
CONFIDENCE_REQUIRES_TIER: dict[str, set[str]] = {
    Confidence.MANUFACTURER: {SourceTier.MANUFACTURER},
    Confidence.REGULATORY: {SourceTier.REGULATORY},
}

LOCATOR_EXPECTED_TIERS = {SourceTier.MANUFACTURER, SourceTier.REGULATORY}


def validate_sources(
    sources: list[Located[Source]], cited: set[str] | None = None
) -> list[Issue]:
    """Check the register. Completeness warnings (url, retrieval, revision) only
    apply to sources in ``cited``, or to every source when ``cited`` is None: an
    uncited entry is a placeholder for later work, not weak traceability."""
    issues: list[Issue] = []
    seen: dict[str, Path] = {}
    for loc in sources:
        s, f = loc.item, loc.file
        if s.id in seen:
            issues.append(Issue(Severity.ERROR, "duplicate source id", f, s.id))
        seen[s.id] = f
        if PROHIBITED_SOURCE_RE.search(f"{s.title} {s.document_number or ''}"):
            issues.append(
                Issue(
                    Severity.ERROR,
                    "proprietary manual (AMM/IPC/SRM/CMM/FCOM) cannot be used as a source",
                    f,
                    s.id,
                )
            )
        if cited is not None and s.id not in cited:
            continue
        if s.url is None:
            issues.append(Issue(Severity.WARNING, "no url", f, s.id))
        if s.retrieved is None:
            issues.append(Issue(Severity.WARNING, "not yet retrieved and checked", f, s.id))
        if s.tier in LOCATOR_EXPECTED_TIERS and s.revision is None:
            issues.append(Issue(Severity.WARNING, "no revision recorded", f, s.id))
    return issues


def _evidence_items(ds: Dataset) -> Iterator[tuple[str, Evidence, Path]]:
    """Every record that carries evidence, with a human-readable subject."""
    if ds.aircraft:
        a = ds.aircraft
        yield a.item.id, a.item, a.file
        for opt in a.item.options:
            yield f"{a.item.id}#options.{opt.id}", opt, a.file
        for spec in a.item.specifications:
            yield f"{a.item.id}#{spec.key}", spec, a.file
    for n in ds.nodes:
        yield n.item.id, n.item, n.file
        for spec in n.item.specifications:
            yield f"{n.item.id}#{spec.key}", spec, n.file
    for r in ds.relationships:
        yield r.item.key, r.item, r.file
    # The major-zone scheme's evidence covers every node's `areas`; checked
    # where it is first used.
    first = next((n for n in ds.nodes if n.item.areas), None)
    if first:
        yield f"{first.item.id}#areas", AREA_SCHEME, first.file


def _check_citation(
    c: Citation,
    subject: str,
    file: Path,
    aircraft_id: str,
    sources: dict[str, Source],
) -> list[Issue]:
    src = sources.get(c.source)
    if src is None:
        return [Issue(Severity.ERROR, f"cites unknown source '{c.source}'", file, subject)]
    issues: list[Issue] = []
    if src.applies_to and aircraft_id not in src.applies_to:
        issues.append(
            Issue(
                Severity.ERROR,
                f"cites '{c.source}', which does not apply to {aircraft_id}",
                file,
                subject,
            )
        )
    if src.tier in LOCATOR_EXPECTED_TIERS and not c.locator:
        issues.append(
            Issue(Severity.WARNING, f"citation of '{c.source}' has no locator", file, subject)
        )
    return issues


def validate_dataset(ds: Dataset, sources: dict[str, Source]) -> list[Issue]:
    issues: list[Issue] = []
    aid = ds.aircraft_id

    if ds.aircraft and ds.aircraft.item.id != aid:
        issues.append(
            Issue(
                Severity.ERROR,
                f"aircraft id '{ds.aircraft.item.id}' does not match folder name '{aid}'",
                ds.aircraft.file,
            )
        )

    # --- nodes: identity -------------------------------------------------- #
    nodes: dict[str, Located] = {}
    for loc in ds.nodes:
        n = loc.item
        m = NODE_ID_RE.match(n.id)
        if m and m.group(1) != aid:
            issues.append(
                Issue(Severity.ERROR, f"node id must start with '{aid}.'", loc.file, n.id)
            )
        if n.id in nodes:
            issues.append(
                Issue(
                    Severity.ERROR,
                    f"duplicate node id (also in {nodes[n.id].file.name})",
                    loc.file,
                    n.id,
                )
            )
            continue
        nodes[n.id] = loc
        keys = [s.key for s in n.specifications]
        for dup in {k for k in keys if keys.count(k) > 1}:
            issues.append(Issue(Severity.ERROR, f"duplicate specification '{dup}'", loc.file, n.id))
        if chapter_of(n.ata) not in ATA_CHAPTERS:
            issues.append(
                Issue(Severity.WARNING, f"ATA chapter '{n.ata}' not in the chapter table", loc.file, n.id)
            )
        if n.geometry is None and n.status != ResearchStatus.PLANNED:
            issues.append(
                Issue(Severity.WARNING, "geometry not declared ('mesh' or 'none')", loc.file, n.id)
            )
        if n.geometry == Geometry.MESH and not n.areas and n.status != ResearchStatus.PLANNED:
            issues.append(
                Issue(Severity.WARNING, "geometry 'mesh' but no areas (major zones)", loc.file, n.id)
            )
        if len(set(n.areas)) != len(n.areas):
            issues.append(Issue(Severity.ERROR, "duplicate area", loc.file, n.id))

    # --- nodes: tree ------------------------------------------------------ #
    for nid, loc in nodes.items():
        n = loc.item
        if n.parent_id is None:
            if n.kind != NodeKind.SYSTEM:
                issues.append(
                    Issue(Severity.WARNING, f"top-level node is a {n.kind}, not a system", loc.file, nid)
                )
            continue
        parent = nodes.get(n.parent_id)
        if parent is None:
            issues.append(
                Issue(Severity.ERROR, f"parent '{n.parent_id}' does not exist", loc.file, nid)
            )
        elif KIND_RANK[n.kind] < KIND_RANK[parent.item.kind]:
            issues.append(
                Issue(
                    Severity.ERROR,
                    f"a {n.kind} cannot sit under a {parent.item.kind} ('{n.parent_id}')",
                    loc.file,
                    nid,
                )
            )

    reported_cycle: set[str] = set()
    for nid in nodes:
        path: list[str] = []
        cur: str | None = nid
        while cur is not None and cur in nodes and cur not in path:
            path.append(cur)
            cur = nodes[cur].item.parent_id
        if cur is not None and cur in path:
            cycle = path[path.index(cur):]
            if not reported_cycle.intersection(cycle):
                reported_cycle.update(cycle)
                issues.append(
                    Issue(
                        Severity.ERROR,
                        "parent cycle: " + " -> ".join([*cycle, cur]),
                        nodes[nid].file,
                        nid,
                    )
                )

    # --- relationships ---------------------------------------------------- #
    seen_rel: set[str] = set()
    for loc in ds.relationships:
        r = loc.item
        for end in (r.from_, r.to):
            if end not in nodes:
                issues.append(Issue(Severity.ERROR, f"unknown node '{end}'", loc.file, r.key))
        if r.from_ == r.to:
            issues.append(Issue(Severity.ERROR, "relationship to itself", loc.file, r.key))
        if r.key in seen_rel:
            issues.append(Issue(Severity.ERROR, "duplicate relationship", loc.file, r.key))
        seen_rel.add(r.key)

    issues.extend(_check_options(ds, nodes))

    # --- evidence --------------------------------------------------------- #
    for subject, ev, file in _evidence_items(ds):
        for c in ev.citations:
            issues.extend(_check_citation(c, subject, file, aid, sources))
        needed = CONFIDENCE_REQUIRES_TIER.get(ev.confidence) if ev.confidence else None
        if needed:
            tiers = {sources[c.source].tier for c in ev.citations if c.source in sources}
            if not tiers & needed:
                issues.append(
                    Issue(
                        Severity.ERROR,
                        f"confidence '{ev.confidence}' needs a citation of a "
                        f"{'/'.join(sorted(needed))} source",
                        file,
                        subject,
                    )
                )

    for subject, spec_owner, file in _evidence_items(ds):
        for spec in getattr(spec_owner, "specifications", []):
            if isinstance(spec.value, (int, float)) and not isinstance(spec.value, bool):
                if not spec.unit:
                    issues.append(
                        Issue(
                            Severity.WARNING,
                            f"numeric specification '{spec.key}' has no unit",
                            file,
                            subject,
                        )
                    )
    return issues


def effective_when(node_id: str, nodes: dict[str, Located]) -> tuple[dict[str, str], str | None]:
    """A node's own conditions merged with its ancestors'. Returns the merged
    conditions and, if an ancestor contradicts the node, the conflicting group."""
    merged: dict[str, str] = {}
    conflict: str | None = None
    seen: set[str] = set()
    cur: str | None = node_id
    while cur is not None and cur in nodes and cur not in seen:
        seen.add(cur)
        for group, choice in nodes[cur].item.when.items():
            if merged.setdefault(group, choice) != choice and conflict is None:
                conflict = group
        cur = nodes[cur].item.parent_id
    return merged, conflict


def _check_options(ds: Dataset, nodes: dict[str, Located]) -> list[Issue]:
    issues: list[Issue] = []
    groups: dict[str, set[str]] = {}
    if ds.aircraft:
        for opt in ds.aircraft.item.options:
            if opt.id in groups:
                issues.append(
                    Issue(Severity.ERROR, f"duplicate option group '{opt.id}'", ds.aircraft.file)
                )
            groups[opt.id] = {c.id for c in opt.choices}

    def check_when(when: dict[str, str], file: Path, subject: str) -> None:
        for group, choice in when.items():
            if group not in groups:
                issues.append(Issue(Severity.ERROR, f"unknown option group '{group}'", file, subject))
            elif choice not in groups[group]:
                issues.append(
                    Issue(Severity.ERROR, f"'{choice}' is not a choice of option '{group}'", file, subject)
                )

    if ds.aircraft:
        for spec in ds.aircraft.item.specifications:
            check_when(spec.when, ds.aircraft.file, f"{ds.aircraft.item.id}#{spec.key}")
    for nid, loc in nodes.items():
        check_when(loc.item.when, loc.file, nid)
        for spec in loc.item.specifications:
            check_when(spec.when, loc.file, f"{nid}#{spec.key}")
        _, conflict = effective_when(nid, nodes)
        if conflict:
            issues.append(
                Issue(
                    Severity.ERROR,
                    f"option '{conflict}' contradicts an ancestor's, so the node can never be shown",
                    loc.file,
                    nid,
                )
            )
    for loc in ds.relationships:
        r = loc.item
        check_when(r.when, loc.file, r.key)
        for end in (r.from_, r.to):
            if end not in nodes:
                continue
            end_when, _ = effective_when(end, nodes)
            for group, choice in r.when.items():
                if end_when.get(group, choice) != choice:
                    issues.append(
                        Issue(
                            Severity.ERROR,
                            f"option '{group}' contradicts that of '{end}'",
                            loc.file,
                            r.key,
                        )
                    )
    return issues


# A measurement in a definition: aircraft figures belong in specifications.
FIGURE_RE = re.compile(r"\b\d+(?:[.,]\d+)?\s?(?:mm|cm|m|km|kg|t|lb|ft|in|kn|%|°)(?![a-z])", re.I)


def validate_glossary(
    terms: list[Located[GlossaryTerm]], sources: dict[str, Source]
) -> list[Issue]:
    """The shared glossary (ADR 0006): unique IDs and names, existing see-also
    targets, not-linked-in phrases that contain the term, and the usual citation
    rules, except the aircraft scope: a generic definition may cite an
    aircraft's document."""
    issues: list[Issue] = []
    ids: set[str] = set()
    names: dict[str, str] = {}
    for loc in terms:
        t, f = loc.item, loc.file
        if t.id in ids:
            issues.append(Issue(Severity.ERROR, "duplicate term id", f, t.id))
        ids.add(t.id)
        for name in [t.term, *t.aliases]:
            key = name.casefold()
            if key in names and names[key] != t.id:
                issues.append(
                    Issue(Severity.ERROR, f"name '{name}' is also used by '{names[key]}'", f, t.id)
                )
            names.setdefault(key, t.id)
        own = [re.escape(n.casefold()) for n in [t.term, *t.aliases]]
        word = re.compile(rf"(?<![\w-])(?:{'|'.join(own)})(?:e?s)?(?![\w-])")
        for phrase in t.not_linked_in:
            if not word.search(phrase.casefold()):
                issues.append(
                    Issue(
                        Severity.ERROR,
                        f"not-linked-in phrase '{phrase}' does not contain the term or an alias",
                        f,
                        t.id,
                    )
                )
        if t.ata and chapter_of(t.ata) not in ATA_CHAPTERS:
            issues.append(
                Issue(Severity.WARNING, f"ATA chapter '{t.ata}' not in the chapter table", f, t.id)
            )
        if FIGURE_RE.search(t.definition):
            issues.append(
                Issue(
                    Severity.WARNING,
                    "definition gives a measurement: keep definitions generic "
                    "(figures belong in specifications)",
                    f,
                    t.id,
                )
            )
    for loc in terms:
        t = loc.item
        for other in t.see_also:
            if other not in ids:
                issues.append(Issue(Severity.ERROR, f"see-also '{other}' is not a term", loc.file, t.id))
            elif other == t.id:
                issues.append(Issue(Severity.ERROR, "see-also points to itself", loc.file, t.id))
        for c in t.citations:
            if c.source not in sources:
                issues.append(
                    Issue(Severity.ERROR, f"cites unknown source '{c.source}'", loc.file, t.id)
                )
            elif sources[c.source].tier in LOCATOR_EXPECTED_TIERS and not c.locator:
                issues.append(
                    Issue(Severity.WARNING, f"citation of '{c.source}' has no locator", loc.file, t.id)
                )
        needed = CONFIDENCE_REQUIRES_TIER.get(t.confidence) if t.confidence else None
        if needed:
            tiers = {sources[c.source].tier for c in t.citations if c.source in sources}
            if not tiers & needed:
                issues.append(
                    Issue(
                        Severity.ERROR,
                        f"confidence '{t.confidence}' needs a citation of a "
                        f"{'/'.join(sorted(needed))} source",
                        loc.file,
                        t.id,
                    )
                )
    return issues


def cited_sources(
    datasets: Iterable[Dataset], glossary: Iterable[Located[GlossaryTerm]] = ()
) -> set[str]:
    """IDs of every source cited by the given datasets and glossary terms."""
    return {
        c.source
        for ds in datasets
        for _, ev, _ in _evidence_items(ds)
        for c in ev.citations
    } | {c.source for loc in glossary for c in loc.item.citations}


def validate(result: LoadResult) -> list[Issue]:
    issues = list(result.issues)
    issues.extend(
        validate_sources(
            result.sources, cited_sources(result.datasets.values(), result.glossary)
        )
    )
    sources = {s.item.id: s.item for s in result.sources}
    for ds in result.datasets.values():
        issues.extend(validate_dataset(ds, sources))
    issues.extend(validate_glossary(result.glossary, sources))
    return issues


def has_blocking(issues: list[Issue], strict: bool = False) -> bool:
    return any(i.severity == Severity.ERROR or (strict and i.severity == Severity.WARNING) for i in issues)

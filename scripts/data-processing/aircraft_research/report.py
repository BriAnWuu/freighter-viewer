"""Research coverage report and the Phase 0 gate (CLAUDE.md §7)."""

from __future__ import annotations

from collections import Counter

from .ata import ATA_CHAPTERS, chapter_of
from .loader import Dataset
from .models import Confidence, Node, NodeKind, ResearchStatus, Source


def _has_source(n: Node) -> bool:
    if n.confidence == Confidence.ESTIMATED:
        return bool(n.basis)
    return bool(n.citations)


def gate_failures(ds: Dataset) -> list[str]:
    """Phase 0 gate: every planned node has an ID, ATA chapter, source and confidence level.

    ID and ATA chapter are enforced by the schema, so only source and
    confidence can be missing here.
    """
    return [
        n.item.id
        for n in ds.nodes
        if n.item.confidence is None or not _has_source(n.item)
    ]


def _table(header: list[str], rows: list[list[object]]) -> list[str]:
    lines = ["| " + " | ".join(header) + " |", "|" + "|".join("---" for _ in header) + "|"]
    lines += ["| " + " | ".join(str(c) for c in row) + " |" for row in rows]
    return lines


def render(ds: Dataset, sources: dict[str, Source]) -> str:
    nodes = [n.item for n in ds.nodes]
    name = ds.aircraft.item.name if ds.aircraft else ds.aircraft_id
    out: list[str] = [f"# Research coverage: {name}", ""]

    failures = gate_failures(ds)
    verdict = "PASS" if nodes and not failures else "FAIL"
    out += [
        f"**Phase 0 gate:** {verdict} "
        f"({len(nodes) - len(failures)}/{len(nodes)} nodes have a source and confidence level)",
        "",
    ]

    by_status = Counter(n.status for n in nodes)
    by_kind = Counter(n.kind for n in nodes)
    out += ["## Nodes", ""]
    out += _table(
        ["Status", "Count"], [[s.value, by_status.get(s.value, 0)] for s in ResearchStatus]
    )
    out += [""]
    out += _table(["Kind", "Count"], [[k.value, by_kind.get(k.value, 0)] for k in NodeKind])
    out += [""]

    specs = [s for n in nodes for s in n.specifications]
    if ds.aircraft:
        specs += ds.aircraft.item.specifications
    facts = [*(n.confidence for n in nodes if n.confidence), *(s.confidence for s in specs)]
    conf = Counter(facts)
    out += ["## Confidence (nodes and specifications)", ""]
    out += _table(["Confidence", "Count"], [[c.value, conf.get(c.value, 0)] for c in Confidence])
    out += [""]

    chapters = Counter(chapter_of(n.ata) for n in nodes)
    out += ["## ATA chapters", ""]
    out += _table(
        ["Chapter", "Title", "Nodes"],
        [[ch, ATA_CHAPTERS.get(ch, "?"), chapters[ch]] for ch in sorted(chapters)],
    )
    out += [""]

    cited = Counter(
        c.source
        for rec in [*nodes, *specs, *(r.item for r in ds.relationships)]
        for c in rec.citations
    )
    out += ["## Sources cited", ""]
    if cited:
        out += _table(
            ["Source", "Tier", "Citations"],
            [[sid, sources[sid].tier if sid in sources else "?", n] for sid, n in cited.most_common()],
        )
    else:
        out += ["None yet."]
    out += [""]

    out += ["## Work list", ""]
    if failures:
        out += ["Nodes still needing a source and confidence level:", ""]
        out += [f"- `{nid}`" for nid in failures]
        out += [""]
    estimated = [n.id for n in nodes if n.confidence == Confidence.ESTIMATED]
    estimated += [f"{n.id}#{s.key}" for n in nodes for s in n.specifications if s.confidence == Confidence.ESTIMATED]
    if estimated:
        out += ["Estimated values to replace with sourced data when possible:", ""]
        out += [f"- `{x}`" for x in estimated]
        out += [""]
    unreviewed = [n.id for n in nodes if n.status == ResearchStatus.DRAFT]
    if unreviewed:
        out += ["Drafts awaiting review:", ""]
        out += [f"- `{x}`" for x in unreviewed]
        out += [""]
    if not (failures or estimated or unreviewed):
        out += ["Nothing outstanding.", ""]
    return "\n".join(out)

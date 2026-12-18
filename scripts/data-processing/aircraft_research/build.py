"""Compile validated research into the JSON the viewer loads, and export the schema."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from .areas import AREA_SCHEME
from .ata import ATA_CHAPTERS, chapter_of
from .loader import Dataset, Paths
from .models import SCHEMA_VERSION, Bundle, GlossaryTerm, Node, Source

SCHEMA_FILE = "aircraft-bundle.schema.json"


def _dump(data: object) -> str:
    return json.dumps(data, indent=2, ensure_ascii=False) + "\n"


def _tree_order(nodes: list[Node]) -> list[Node]:
    """Depth-first, keeping authored order among siblings, so the UI can stream a tree."""
    children: dict[str | None, list[Node]] = {}
    for n in nodes:
        children.setdefault(n.parent_id, []).append(n)
    out: list[Node] = []

    def visit(parent: str | None) -> None:
        for child in children.get(parent, []):
            out.append(child)
            visit(child.id)

    visit(None)
    return out


def make_bundle(
    ds: Dataset, sources: dict[str, Source], glossary: list[GlossaryTerm] | None = None
) -> Bundle:
    """Assumes ``ds`` and the glossary have passed validation. The shared
    glossary is copied in whole, sorted by term, with the sources it cites."""
    terms = sorted(glossary or [], key=lambda t: t.term.casefold())
    assert ds.aircraft is not None
    nodes = _tree_order([n.item for n in ds.nodes])
    rels = [r.item for r in ds.relationships]

    area_scheme = AREA_SCHEME if any(n.areas for n in nodes) else None
    cited: set[str] = set()
    for rec in [ds.aircraft.item, *nodes, *rels, *([area_scheme] if area_scheme else []), *terms]:
        cited.update(c.source for c in rec.citations)
        for spec in getattr(rec, "specifications", []):
            cited.update(c.source for c in spec.citations)

    bundle = Bundle(
        aircraft=ds.aircraft.item,
        nodes=nodes,
        relationships=rels,
        sources=[sources[s] for s in sorted(cited)],
        ata_chapters={
            ch: ATA_CHAPTERS[ch] for ch in sorted({chapter_of(n.ata) for n in nodes})
        },
        area_scheme=area_scheme,
        glossary=terms,
    )
    payload = bundle.model_dump(mode="json", by_alias=True, exclude={"content_hash"})
    bundle.content_hash = hashlib.sha256(_dump(payload).encode()).hexdigest()[:16]
    return bundle


def write_bundles(paths: Paths, bundles: list[Bundle]) -> list[Path]:
    paths.dist_dir.mkdir(parents=True, exist_ok=True)
    written: list[Path] = []
    for b in bundles:
        out = paths.dist_dir / f"{b.aircraft.id}.json"
        out.write_text(_dump(b.model_dump(mode="json", by_alias=True)), encoding="utf-8")
        written.append(out)

    index = {
        "schemaVersion": SCHEMA_VERSION,
        "aircraft": [
            {
                "id": b.aircraft.id,
                "name": b.aircraft.name,
                "file": f"{b.aircraft.id}.json",
                "nodeCount": len(b.nodes),
                "contentHash": b.content_hash,
            }
            for b in sorted(bundles, key=lambda b: b.aircraft.id)
        ],
    }
    index_file = paths.dist_dir / "index.json"
    index_file.write_text(_dump(index), encoding="utf-8")
    written.append(index_file)
    return written


def render_schema() -> str:
    schema = Bundle.model_json_schema(by_alias=True, mode="serialization")
    schema["$schema"] = "https://json-schema.org/draft/2020-12/schema"
    schema["$id"] = SCHEMA_FILE
    schema["title"] = "Aircraft research bundle"
    return _dump(schema)


def schema_is_current(paths: Paths) -> bool:
    f = paths.schema_dir / SCHEMA_FILE
    return f.is_file() and f.read_text(encoding="utf-8") == render_schema()


def write_schema(paths: Paths) -> Path:
    paths.schema_dir.mkdir(parents=True, exist_ok=True)
    f = paths.schema_dir / SCHEMA_FILE
    f.write_text(render_schema(), encoding="utf-8")
    return f

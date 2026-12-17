"""Read authored YAML into models, collecting problems instead of stopping at the first."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, TypeVar

import yaml
from pydantic import BaseModel, ValidationError

from .issues import Issue, Severity
from .models import Aircraft, GlossaryTerm, Node, Relationship, Source

M = TypeVar("M", bound=BaseModel)


@dataclass(frozen=True)
class Paths:
    """Repository layout. Everything the pipeline reads or writes is named here."""

    root: Path

    @property
    def data(self) -> Path:
        return self.root / "data"

    @property
    def sources_file(self) -> Path:
        return self.data / "references" / "sources.yaml"

    @property
    def glossary_file(self) -> Path:
        """The shared glossary (ADR 0006). Optional: no file means no terms."""
        return self.data / "references" / "glossary.yaml"

    @property
    def aircraft_dir(self) -> Path:
        return self.data / "aircraft"

    @property
    def schema_dir(self) -> Path:
        return self.data / "schema"

    @property
    def dist_dir(self) -> Path:
        return self.data / "dist"

    @property
    def research_notes_dir(self) -> Path:
        return self.root / "docs" / "research"

    @property
    def models_dir(self) -> Path:
        """3D model sources: per-aircraft geometry.yaml and layout.json, and the GLBs."""
        return self.root / "assets" / "3d-models"

    @property
    def cache_dir(self) -> Path:
        """Local copies of source documents. Git-ignored: never redistributed."""
        return self.root / "research-cache"

    def aircraft_ids(self) -> list[str]:
        if not self.aircraft_dir.is_dir():
            return []
        return sorted(
            p.name for p in self.aircraft_dir.iterdir() if (p / "aircraft.yaml").is_file()
        )

    @classmethod
    def discover(cls, start: Path | None = None) -> Paths:
        """Walk up from ``start`` to the directory holding ``data/schema``."""
        here = (start or Path.cwd()).resolve()
        for candidate in (here, *here.parents):
            if (candidate / "data" / "schema").is_dir():
                return cls(candidate)
        raise FileNotFoundError(
            "Could not find the repository root (a directory containing data/schema). "
            "Run from inside the repository or pass --root."
        )


@dataclass
class Located[T]:
    item: T
    file: Path


@dataclass
class Dataset:
    aircraft_id: str
    aircraft: Located[Aircraft] | None = None
    nodes: list[Located[Node]] = field(default_factory=list)
    relationships: list[Located[Relationship]] = field(default_factory=list)


@dataclass
class LoadResult:
    sources: list[Located[Source]]
    datasets: dict[str, Dataset]
    issues: list[Issue]
    glossary: list[Located[GlossaryTerm]] = field(default_factory=list)


def _read_yaml(path: Path, issues: list[Issue]) -> Any:
    try:
        return yaml.safe_load(path.read_text(encoding="utf-8"))
    except yaml.YAMLError as exc:
        issues.append(Issue(Severity.ERROR, f"invalid YAML: {exc}", file=path))
        return None


def _parse(model: type[M], raw: Any, path: Path, where: str, issues: list[Issue]) -> M | None:
    try:
        return model.model_validate(raw)
    except ValidationError as exc:
        for err in exc.errors():
            loc = ".".join(str(p) for p in err["loc"])
            msg = err["msg"].removeprefix("Value error, ")
            issues.append(
                Issue(Severity.ERROR, f"{where}{'.' + loc if loc else ''}: {msg}", file=path)
            )
        return None


def _parse_list(
    model: type[M], path: Path, key: str, issues: list[Issue]
) -> list[Located[M]]:
    doc = _read_yaml(path, issues)
    if doc is None:
        return []
    if not isinstance(doc, dict) or not isinstance(doc.get(key, []), list):
        issues.append(Issue(Severity.ERROR, f"expected a mapping with a '{key}' list", file=path))
        return []
    out: list[Located[M]] = []
    for i, raw in enumerate(doc.get(key) or []):
        label = raw.get("id", f"#{i}") if isinstance(raw, dict) else f"#{i}"
        parsed = _parse(model, raw, path, f"{key}[{label}]", issues)
        if parsed is not None:
            out.append(Located(parsed, path))
    return out


def load_sources(paths: Paths, issues: list[Issue]) -> list[Located[Source]]:
    if not paths.sources_file.is_file():
        issues.append(Issue(Severity.ERROR, "source register not found", file=paths.sources_file))
        return []
    return _parse_list(Source, paths.sources_file, "sources", issues)


def load_glossary(paths: Paths, issues: list[Issue]) -> list[Located[GlossaryTerm]]:
    if not paths.glossary_file.is_file():
        return []
    return _parse_list(GlossaryTerm, paths.glossary_file, "terms", issues)


def load_dataset(paths: Paths, aircraft_id: str, issues: list[Issue]) -> Dataset:
    folder = paths.aircraft_dir / aircraft_id
    ds = Dataset(aircraft_id)

    aircraft_file = folder / "aircraft.yaml"
    if not aircraft_file.is_file():
        issues.append(Issue(Severity.ERROR, "aircraft.yaml not found", file=aircraft_file))
    else:
        raw = _read_yaml(aircraft_file, issues)
        if raw is not None:
            parsed = _parse(Aircraft, raw, aircraft_file, "aircraft", issues)
            if parsed is not None:
                ds.aircraft = Located(parsed, aircraft_file)

    for node_file in sorted((folder / "nodes").glob("*.yaml")):
        ds.nodes.extend(_parse_list(Node, node_file, "nodes", issues))

    rel_file = folder / "relationships.yaml"
    if rel_file.is_file():
        ds.relationships = _parse_list(Relationship, rel_file, "relationships", issues)
    return ds


def load_all(paths: Paths, aircraft_ids: list[str] | None = None) -> LoadResult:
    issues: list[Issue] = []
    sources = load_sources(paths, issues)
    ids = aircraft_ids or paths.aircraft_ids()
    datasets = {aid: load_dataset(paths, aid, issues) for aid in ids}
    glossary = load_glossary(paths, issues)
    return LoadResult(sources, datasets, issues, glossary)

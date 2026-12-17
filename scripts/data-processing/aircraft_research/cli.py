"""Command line: ``aircraft-research <command>`` (or ``python -m aircraft_research``)."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from . import build, documents, model_layout, report, scaffold
from .issues import Severity
from .loader import Paths, load_all, load_sources
from .wording import check_wording
from .validate import has_blocking, validate


def _paths(args: argparse.Namespace) -> Paths:
    return Paths(Path(args.root).resolve()) if args.root else Paths.discover()


def _print_issues(issues, paths: Paths) -> None:
    for i in sorted(issues, key=lambda i: (i.severity != Severity.ERROR, str(i.file), i.subject or "")):
        print(i.format(paths.root))
    errors = sum(i.severity == Severity.ERROR for i in issues)
    warnings = len(issues) - errors
    print(f"\n{errors} error(s), {warnings} warning(s)")


def _source(paths: Paths, source_id: str):
    for s in load_sources(paths, []):
        if s.item.id == source_id:
            return s.item
    sys.exit(f"unknown source '{source_id}' (see {paths.sources_file})")


def cmd_new_aircraft(args: argparse.Namespace) -> int:
    paths = _paths(args)
    created = scaffold.new_aircraft(
        paths, args.id, name=args.name, manufacturer=args.manufacturer,
        family=args.family, variant=args.variant,
    )
    for f in created:
        print(f"created {f.relative_to(paths.root)}")
    return 0


def cmd_validate(args: argparse.Namespace) -> int:
    paths = _paths(args)
    result = load_all(paths, args.aircraft)
    issues = validate(result) + check_wording(paths, result.glossary)
    _print_issues(issues, paths)
    return 1 if has_blocking(issues, args.strict) else 0


def cmd_build(args: argparse.Namespace) -> int:
    paths = _paths(args)
    result = load_all(paths, args.aircraft)
    issues = validate(result)
    if has_blocking(issues, args.strict):
        _print_issues(issues, paths)
        print("build aborted")
        return 1
    sources = {s.item.id: s.item for s in result.sources}
    glossary = [g.item for g in result.glossary]
    bundles = [build.make_bundle(ds, sources, glossary) for ds in result.datasets.values()]
    for f in build.write_bundles(paths, bundles):
        print(f"wrote {f.relative_to(paths.root)}")
    print(f"wrote {build.write_schema(paths).relative_to(paths.root)}")
    return 0


def cmd_schema(args: argparse.Namespace) -> int:
    paths = _paths(args)
    if args.check:
        if build.schema_is_current(paths):
            print("schema is up to date")
            return 0
        print("data/schema is stale: run `aircraft-research schema` and commit the result")
        return 1
    print(f"wrote {build.write_schema(paths).relative_to(paths.root)}")
    return 0


def cmd_model_layout(args: argparse.Namespace) -> int:
    paths = _paths(args)
    result = load_all(paths, args.aircraft)
    issues = validate(result)
    if has_blocking(issues):
        _print_issues(issues, paths)
        print("model-layout aborted: fix the research data first")
        return 1
    sources = {s.item.id: s.item for s in result.sources}
    stale: list[str] = []
    for ds in result.datasets.values():
        geometry_file = model_layout.geometry_path(paths, ds.aircraft_id)
        if not geometry_file.is_file():
            continue
        try:
            geometry = model_layout.read_geometry(geometry_file, ds.aircraft_id, set(sources))
            text = model_layout.render(
                model_layout.make_layout(geometry, build.make_bundle(ds, sources))
            )
        except model_layout.LayoutError as exc:
            print(f"error: {ds.aircraft_id}:")
            for problem in exc.problems:
                print(f"  - {problem}")
            return 1
        out = model_layout.layout_path(paths, ds.aircraft_id)
        rel = out.relative_to(paths.root)
        if args.check:
            current = out.read_text(encoding="utf-8") if out.is_file() else None
            print(f"{rel} is {'up to date' if current == text else 'stale'}")
            if current != text:
                stale.append(str(rel))
        else:
            out.write_text(text, encoding="utf-8")
            print(f"wrote {rel}")
    if stale:
        print("run `aircraft-research model-layout`, rebuild the model (`pnpm model` in "
              "src/frontend) and commit both")
        return 1
    return 0


def cmd_report(args: argparse.Namespace) -> int:
    paths = _paths(args)
    result = load_all(paths, args.aircraft)
    sources = {s.item.id: s.item for s in result.sources}
    failed = False
    for ds in result.datasets.values():
        text = report.render(ds, sources)
        if args.out:
            out = Path(args.out) / f"{ds.aircraft_id}-coverage.md"
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text(text, encoding="utf-8")
            print(f"wrote {out}")
        else:
            print(text)
        failed |= bool(report.gate_failures(ds)) or not ds.nodes
    return 1 if (args.gate and failed) else 0


def cmd_fetch(args: argparse.Namespace) -> int:
    paths = _paths(args)
    src = _source(paths, args.source)
    res = documents.fetch(src, paths.cache_dir)
    print(f"saved  {res.path.relative_to(paths.root)}")
    print(f"sha256 {res.sha256}")
    if res.changed is None:
        print("Record this sha256 and today's date as `retrieved` in sources.yaml.")
    elif res.changed:
        print("WARNING: differs from the recorded sha256. The document may have been revised:")
        print("re-check the facts that cite it, then update revision, retrieved and sha256.")
    else:
        print("matches the recorded sha256")
    return 0


def cmd_extract(args: argparse.Namespace) -> int:
    paths = _paths(args)
    doc = Path(args.file) if args.file else documents.local_document(paths.cache_dir, args.source)
    if doc is None:
        sys.exit(f"no local copy of '{args.source}': run `fetch` first or pass --file")
    out = documents.source_dir(paths.cache_dir, args.source) / "text"
    n, failed = documents.extract_pdf_text(doc, out)
    print(f"extracted {n} pages to {out.relative_to(paths.root)}")
    if failed:
        pages = ", ".join(str(p) for p in failed)
        print(f"could not extract text from {len(failed)} page(s), written empty: {pages}")
    return 0


def cmd_search(args: argparse.Namespace) -> int:
    paths = _paths(args)
    text_dir = documents.source_dir(paths.cache_dir, args.source) / "text"
    if not text_dir.is_dir():
        sys.exit(f"no extracted text for '{args.source}': run `extract` first")
    hits = documents.search_text(text_dir, args.pattern)
    for h in hits:
        print(f"p.{h.page:>4}  {h.line}")
    print(f"\n{len(hits)} match(es)")
    return 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="aircraft-research", description=__doc__)
    p.add_argument("--root", help="repository root (default: discovered from the current directory)")
    sub = p.add_subparsers(dest="command", required=True)

    s = sub.add_parser("new-aircraft", help="scaffold data and notes for a new aircraft")
    s.add_argument("id", help="kebab-case aircraft id, e.g. 747-8f")
    s.add_argument("--name", required=True, help='e.g. "Boeing 747-8F"')
    s.add_argument("--manufacturer", required=True)
    s.add_argument("--family", required=True, help='e.g. "747"')
    s.add_argument("--variant", required=True, help='e.g. "747-8F"')
    s.set_defaults(func=cmd_new_aircraft)

    for name, func, helptext in [
        ("validate", cmd_validate, "check schema, references and sourcing rules"),
        ("build", cmd_build, "validate, then write data/dist/*.json and the JSON Schema"),
    ]:
        s = sub.add_parser(name, help=helptext)
        s.add_argument("aircraft", nargs="*", help="aircraft ids (default: all)")
        s.add_argument("--strict", action="store_true", help="treat warnings as errors")
        s.set_defaults(func=func)

    s = sub.add_parser("schema", help="write data/schema/aircraft-bundle.schema.json")
    s.add_argument("--check", action="store_true", help="fail if the committed schema is stale")
    s.set_defaults(func=cmd_schema)

    s = sub.add_parser(
        "model-layout",
        help="write assets/3d-models/<id>/layout.json, the placeholder model's shapes",
    )
    s.add_argument("aircraft", nargs="*", help="aircraft ids (default: all with a geometry.yaml)")
    s.add_argument("--check", action="store_true", help="fail if a committed layout is stale")
    s.set_defaults(func=cmd_model_layout)

    s = sub.add_parser("report", help="coverage report and Phase 0 gate")
    s.add_argument("aircraft", nargs="*")
    s.add_argument("--out", help="write <id>-coverage.md files into this directory")
    s.add_argument("--gate", action="store_true", help="exit 1 if the Phase 0 gate fails")
    s.set_defaults(func=cmd_report)

    s = sub.add_parser("fetch", help="download a source's document into research-cache/")
    s.add_argument("source")
    s.set_defaults(func=cmd_fetch)

    s = sub.add_parser("extract", help="extract page-numbered text from a source PDF")
    s.add_argument("source")
    s.add_argument("--file", help="PDF to use instead of the fetched copy (e.g. a manual download)")
    s.set_defaults(func=cmd_extract)

    s = sub.add_parser("search", help="search extracted text, to find page locators")
    s.add_argument("source")
    s.add_argument("pattern", help="regular expression, case-insensitive")
    s.set_defaults(func=cmd_search)

    args = p.parse_args(argv)
    try:
        return args.func(args)
    except (FileExistsError, FileNotFoundError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())

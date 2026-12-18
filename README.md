# Freighter Viewer

An interactive 3D web application for exploring freighter aircraft from exterior geometry down to systems, subsystems, assemblies, components, and parts.

**Live:** https://brianwuu.github.io/freighter-viewer/

**Initial aircraft:** Airbus A330-200F  
**Next:** Boeing 747-8F

## Stack

- TypeScript, React, Vite
- Three.js, React Three Fiber, drei
- Blender → glTF/GLB
- Static JSON (Zod-validated); FastAPI + PostgreSQL deferred

## Project structure

```
├── assets/        # Blender sources and exported GLB files
├── data/          # Schema definitions and component data
├── docs/          # Architecture docs, ADRs, research notes
├── scripts/       # Data processing utilities (Python)
└── src/           # Frontend (and backend, deferred)
```

## Research data

Research is written as YAML in `data/` and compiled into validated, sourced JSON
by a reusable Python pipeline in `scripts/data-processing/`:

```sh
cd scripts/data-processing && pip install -e '.[dev]'
aircraft-research validate && aircraft-research build
```

See [docs/research/pipeline.md](docs/research/pipeline.md).

## Viewer

The 3D viewer is in `src/frontend/`. It needs Node 24 and pnpm, and reads the
compiled research data above:

```sh
cd src/frontend && pnpm install && pnpm dev
```

See [src/frontend/README.md](src/frontend/README.md) for the scripts, the dev
loop and links to try by hand.

## Roadmap

| Phase | Scope | Status |
|-------|-------|--------|
| 0 – Foundations | ADRs, schema, first A330-200F hierarchy (~30 nodes) | Done |
| 1 – Viewer MVP | R3F viewer, orbit/select/highlight, info panel, deploy | Done |
| 2 – Data depth | Visibility and isolate, search and filter, relationships, sources panel, glossary | Done |
| 3 – Advanced viz | Interior, exploded view, clipping planes, cargo door | Next |
| 4 – Learning | Guided tours | |
| 5 – Second aircraft | 747-8F, comparison view, LOD, optional backend | |

> This project is an educational and visualization tool. It is not an approved maintenance manual or airworthiness reference.

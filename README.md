# Freighter Viewer

An interactive 3D web application for exploring freighter aircraft from exterior geometry down to systems, subsystems, assemblies, components, and parts.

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

## Roadmap

| Phase | Scope |
|-------|-------|
| 0 – Foundations | ADRs, schema, first A330-200F hierarchy (~30 nodes) |
| 1 – Viewer MVP | R3F viewer, orbit/select/highlight, info panel, deploy |
| 2 – Data depth | Visibility, search, relationships, sources panel |
| 3 – Advanced viz | Interior, exploded view, clipping planes, cargo door |
| 4 – Learning | Guided tours |
| 5 – Second aircraft | 747-8F, comparison view, LOD, optional backend |

> This project is an educational and visualization tool. It is not an approved maintenance manual or airworthiness reference.

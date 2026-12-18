# Project Context: Interactive 3D Freighter Aircraft Explorer

> **Scope:** An educational and visualization tool. It is **not** an approved maintenance manual, airworthiness reference, or engineering/operational authority, and must never be used to perform or sign off real-world maintenance or operations.

## 1. Overview

**Vision:** An interactive 3D web app for exploring freighter aircraft from exterior geometry down to systems, subsystems, assemblies, components, and parts. It is a structured, component-oriented educational and technical reference, not just a 3D showcase. Users inspect parts, learn their function, trace cross-system relationships, and follow links to source documentation.

**Aircraft:**

- **Initial build:** Airbus A330-200F (production freighter, not the A330-200P2F conversion), modeled from scratch in Blender as a modular prototype.
- **Next:** Boeing 747-8F (out of production since Jan 2023, well documented), then other freighters without major architectural rewrites.

**Platform:** Web first. Desktop and tablet later.

**Context:** A single developer's portfolio project. Favor practical, maintainable solutions.

---

## 2. Users

| User                                   | Primary goal                                   | Key features                                                    |
| -------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------- |
| Maintenance technicians and inspectors | Supplementary visual reference                 | Component locations, installation context, system relationships |
| Aerospace engineering students         | Learn how aircraft are designed and assembled  | Component purpose, system interactions, guided learning         |
| Engineers                              | Study architecture and component relationships | Published specifications, system configurations, relationships  |
| Enthusiasts and researchers            | Explore and compare freighters                 | Specifications, aircraft comparison, cargo operations           |

---

## 3. Features

Tiers: **MVP** = must have for v1. **Int** = intermediate. **Adv** = advanced or later.

### 3.1 Visualization and navigation

| Feature                                                                                                       | Tier |
| ------------------------------------------------------------------------------------------------------------- | ---- |
| Interactive 3D model; zoom, pan, rotate, orbit                                                                | MVP  |
| Preset camera viewpoints                                                                                      | MVP  |
| Select and highlight components (hover and click)                                                             | MVP  |
| Aircraft dimensions overlay                                                                                   | MVP  |
| Exterior and interior (main deck) views                                                                       | Int  |
| Toggle visibility; isolate a component or assembly                                                            | Int  |
| Exploded view: assemblies separated along per-node offset vectors                                             | Int  |
| Section view and clipping planes (fuselage, wing, engine)                                                     | Int  |
| System relationship visualization (e.g. select a hydraulic pump, highlight the circuits it feeds)             | Adv  |
| Cargo operations: main deck cargo door, loading system components, deck configurations, loading and unloading | Adv  |

### 3.2 Component information

| Feature                                                                                                  | Tier |
| -------------------------------------------------------------------------------------------------------- | ---- |
| Info panel: name, description, function, sourced specifications, each with citation and confidence level | MVP  |
| Component hierarchy tree (recursive, see §6)                                                             | MVP  |
| Show a selected component's physical location                                                            | MVP  |
| Navigate between related components; explain cross-system interactions                                   | Int  |
| Link to source diagrams and documents (original illustrations only; never copy manufacturer figures)     | Int  |

### 3.3 Systems covered (tagged by ATA iSpec 2200 chapter)

Airframe structure (51–57), wings and high-lift devices (57, 27), fuselage and cargo compartment (53, 25), doors (52), landing gear (32), powerplant (71–80), flight controls (27), hydraulics (29), electrical (24), fuel (28), environmental control (21), avionics and navigation (22, 23, 31, 34), exterior lights (33), cargo loading and handling (25).

Users can explore each system, inspect its components, and see how it interacts with others.

### 3.4 Learning and reference

| Feature                                                                                                      | Tier |
| ------------------------------------------------------------------------------------------------------------ | ---- |
| Search by name or category; filter by system (ATA chapter) or zone                                           | Int  |
| Glossary of terms                                                                                            | Int  |
| Source documentation references per component                                                                | Int  |
| Guided learning modules (exterior, wing structure, landing gear, propulsion, cargo loading system)           | Adv  |
| Aircraft comparison: dimensions, weights and payload, engines, cargo capacity, structure, system differences | Adv  |

---

## 4. Research and data

### 4.1 Source register

| Tier                | Source                                                                         | Access                                                   | Use for                                                                                            |
| ------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Manufacturer        | Airbus _A330 Aircraft Characteristics – Airport and Maintenance Planning (AC)_ | Free download; marked Airbus property                    | Dimensions, door positions, gear, servicing points. Cite and link; don't redistribute its figures. |
| Manufacturer        | Boeing _747-8 Airplane Characteristics for Airport Planning_ (D6-58326-3)      | Free download                                            | Same, for the 747-8F                                                                               |
| Regulatory          | EASA TCDS A.004 (A330), FAA TCDS                                               | Free                                                     | Certified variants, engine options, certified weights                                              |
| General engineering | FAA-H-8083-31B _AMT Handbook – Airframe_                                       | Free (public domain)                                     | Generic system explanations                                                                        |
| Classification      | ATA iSpec 2200 chapter numbers (formerly ATA 100)                              | Spec is paid (A4A); chapter numbers are widely published | System tags only; don't reproduce the spec                                                         |
| Assets              | Public 3D models (Sketchfab etc.)                                              | Check each license                                       | Reference only; the production model is built from scratch                                         |
| **Not usable**      | AMM, IPC, SRM, CMM, FCOM                                                       | Proprietary                                              | Don't use them, including copies found on document-sharing sites                                   |

### 4.2 Workflow

1. Collect public information from the sources above.
2. Extract relevant data from documents, diagrams, and publications.
3. Identify systems, assemblies, components, and parts; place them in the hierarchy.
4. For each component record: name, description, function, location (zone), specifications, parent, related components, references.
5. Attach a source and a confidence level to every fact.
6. Convert the research into schema-validated JSON for the app.

### 4.3 Accuracy

Every data record carries a required `confidence` field:

| Value                 | Meaning                                                     |
| --------------------- | ----------------------------------------------------------- |
| `manufacturer`        | From Airbus or Boeing documents                             |
| `regulatory`          | From a type certificate data sheet or authority publication |
| `educational`         | From public educational sources                             |
| `general-engineering` | General engineering knowledge, not aircraft-specific        |
| `estimated`           | Estimated or reconstructed; shown as such in the UI         |

Public figures can disagree (A330-200F payload is quoted as both 64 t and 65 t), so take specifications from the manufacturer's planning document and record the source. Never present incomplete or unverified information as authoritative specifications or maintenance instructions.

---

## 5. 3D modeling

### 5.1 Requirements

- Model in Blender; deliver as glTF/GLB. Three.js primitives only as placeholders.
- Split the model into individual meshes grouped by assembly; organize exterior and interior separately where appropriate.
- Every interactive object's node name equals its component ID.
- Pivots sit on real motion axes (gear trunnions, door hinges, control-surface hinge lines) so animation and exploded views work.
- Geometry must support select, highlight, hide, isolate, exploded view, and section view.
- One reusable pipeline for all aircraft.
- Showcase detail for the A330-200F: the fairing under the nose gear (from the modified nose-gear mounting that levels the cargo deck).

### 5.2 ID convention

Stable, kebab-case, aircraft-scoped IDs. The mesh references the ID; the ID never depends on the mesh.

| Level        | Example                                                   |
| ------------ | --------------------------------------------------------- |
| Aircraft     | `a330-200f`                                               |
| System       | `a330-200f.landing-gear`                                  |
| Component    | `a330-200f.main-landing-gear-left`                        |
| 3D node name | `a330-200f.main-landing-gear-left` (same as component ID) |

### 5.3 Performance

Plan from the start: mesh optimization, glTF compression (meshopt or Draco via gltf-transform), lazy loading of detailed assemblies, and LOD for lower-end devices.

---

## 6. Architecture and data model

### 6.1 Stack

| Layer               | Technology                                                | Status                                                                |
| ------------------- | --------------------------------------------------------- | --------------------------------------------------------------------- |
| Language            | TypeScript                                                | Decided                                                               |
| Frontend            | React + Vite                                              | Decided                                                               |
| 3D                  | Three.js, React Three Fiber, drei                         | Decided                                                               |
| Modeling            | Blender → glTF/GLB                                        | Decided                                                               |
| Data (early)        | Static JSON validated by a Zod/JSON schema                | Decided                                                               |
| Data processing     | Python scripts                                            | Decided                                                               |
| Backend             | FastAPI + PostgreSQL                                      | Deferred; add only when data volume or multi-aircraft queries need it |
| Hosting             | Static hosting (e.g. GitHub Pages or Vercel) from Phase 1 | Decided                                                               |
| Version control, CI | Git, GitHub Actions                                       | Decided                                                               |
| Containers          | Docker                                                    | Deferred, with the backend                                            |

Evaluate any change against: complexity, performance, maintainability, ecosystem maturity, 3D asset compatibility, and fit for one developer.

### 6.2 Layers

1. **Visualization (React, R3F):** rendering, camera, scene hierarchy, selection, highlight, hide, isolate, exploded and section views, info UI.
2. **Data (JSON now, API later):** aircraft, component hierarchy, metadata, specifications, relationships, mesh-to-ID mapping, document references.
3. **Research (Python):** collection, extraction, normalization, source traceability, generation of the app's JSON.

**Principle:** geometry and knowledge stay loosely coupled. A component has a stable ID in the data; its mesh references that ID. The model can be replaced without rebuilding the knowledge base.

### 6.3 Data model

The hierarchy is a **recursive tree**: each node has `parentId` and a `kind` (`system`, `subsystem`, `assembly`, `component`, `part`). The ATA chapter and zone are attributes, not tree levels.

Entities: `Aircraft`, `Node` (recursive), `ModelAsset`, `ModelObject`, `Specification`, `SourceReference`, `Relationship`.

- An aircraft has many nodes.
- A node can map to one or more 3D objects.
- A node has many specifications; each specification has a source and a confidence level.
- Relationships connect any two nodes, with a type (e.g. `powers`, `feeds`, `attaches-to`).
- Aircraft can share classifications (ATA chapter, kind) without sharing physical configuration.
- An aircraft can declare user-selectable options (e.g. engine type, with a default); nodes, specifications and relationships opt in with `when` (ADR 0002).

---

## 7. Roadmap

Testing and deployment start in Phase 1. The backend is optional and comes last.

| Phase                                | Scope                                                                                                                                                                                 | Gate (exit criteria)                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **0. Foundations** (about 1–2 weeks) | ADRs (stack, IDs, recursive hierarchy, static JSON); source register; schema; first A330-200F hierarchy of about 30 nodes; dimensions from the Airbus AC document                     | Every planned node has an ID, ATA chapter, source, and confidence level                   |
| **1. Viewer MVP, deployed**          | Vite + React + TS + R3F + drei; low-poly GLB with node names = IDs; orbit, zoom, pan, preset cameras; hover and select highlight; info panel; tree; dimensions overlay; static deploy | Any mesh click shows sourced data; CI fails on a mesh without data or data without a mesh |
| **2. Data depth**                    | Visibility and isolate; client-side search and filter by ATA chapter or zone; relationships; sources panel; glossary                                                                  | Any component can be found by search, with its source shown                               |
| **3. Advanced visualization**        | Exterior and interior views; exploded view; clipping planes; cargo door animation; system highlighting                                                                                | Exploded and section views work on fuselage and gear                                      |
| **4. Learning**                      | Guided tours (exterior, landing gear, cargo system)                                                                                                                                   | One complete tour                                                                         |
| **5. Second aircraft and scale**     | 747-8F from its ACAP data; comparison view; compression, lazy loading, LOD; FastAPI and PostgreSQL only if needed                                                                     | Two aircraft run on the same code without forks                                           |

---

## 8. Open questions

Decided items live in `docs/decisions/` as ADRs. Still open:

- What geometric detail is right for the web, per assembly?
- Load the whole aircraft or assemblies on demand, and at what size threshold?
- How should LOD be authored (Blender decimation vs runtime)?
- How to extract data from scanned PDFs and diagrams, and how to validate it?
- How to display source references and confidence in the UI?
- When, if ever, does the data outgrow static JSON?

---

## 9. Guidance for AI-assisted development

- Reason from both product architecture and software engineering.
- Prefer practical, maintainable, reusable designs; avoid unnecessary complexity.
- Keep MVP separate from later enhancements.
- Challenge technically impractical approaches and explain the reasoning behind recommendations.
- Consider rendering performance and asset management from the start.
- Keep aircraft data, component metadata, and 3D geometry loosely coupled.
- Prioritize data accuracy, source traceability, and licensing compliance.
- Don't assume detailed models or manufacturer documentation are freely available.
- Never fabricate specifications, configurations, or references. Label assumptions and estimates.
- When proposing an implementation, include architecture, data structures, libraries, trade-offs, and examples where useful.

Goal: a technically impressive, maintainable, realistic interactive 3D aircraft exploration platform.

---

## 10. File structure

```text
freighter-viewer/
├── CLAUDE.md              # project context (this file)
├── README.md
├── .github/workflows/     # CI: research-data.yml (tests, validate, schema and model-layout checks, build), frontend.yml, deploy.yml (GitHub Pages, after frontend passes on main)
├── docs/
│   ├── architecture.md
│   ├── data-model.md
│   ├── research/
│   │   ├── pipeline.md    # how to use the research pipeline
│   │   ├── a330-200f.md   # research notes, one per aircraft ID
│   │   └── 747-8f.md
│   ├── plan/              # phase trackers (plan, pivots, log); archive/ holds closed phases
│   └── decisions/         # ADRs (0001: research data pipeline; 0002: configuration options; 0003: frontend stack and hosting; 0004: production A330-200F, not P2F; 0005: 3D model conventions; 0006: shared glossary)
├── data/
│   ├── schema/            # generated JSON Schema (committed; source for frontend Zod)
│   ├── references/
│   │   └── sources.yaml   # source register, shared by all aircraft
│   ├── aircraft/
│   │   └── <aircraft-id>/ # authored research (YAML)
│   │       ├── aircraft.yaml
│   │       ├── nodes/*.yaml   # all node kinds: system → part
│   │       └── relationships.yaml
│   └── dist/              # compiled JSON bundles (git-ignored, built by CI)
├── research-cache/        # local copies of source documents (git-ignored, never committed)
├── assets/
│   └── 3d-models/         # build_placeholder.py; <aircraft-id>/geometry.yaml, layout.json, <aircraft-id>.glb
├── scripts/
│   └── data-processing/   # aircraft_research package: `aircraft-research` CLI, tests
└── src/
    ├── frontend/
    └── backend/           # deferred
```

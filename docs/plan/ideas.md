# Future improvement ideas

Ideas deferred from a phase, not yet planned. When a phase picks one up, move
it into that phase's tracker and delete it here. Each entry says where it came
from and what it needs first.

## Cargo

- **ULD and pallet outlines on the decks.** Ghosted boxes for the AC's
  reference loading (§2-6-3, "reference cargo configuration layout"), and
  optionally the other loading combinations (§2-6-1, §2-6-2), so the interior
  reads as cargo space. Not nodes: unnamed meshes under the compartment nodes.
  Needs the Phase 3 interior structure. *From Phase 3, D3.*
- **Cargo loading system.** Roller trays, power drive units, locks and guides,
  and the main deck cargo control panel (AC §5-4-11 locates the panel). No
  public A330-200F source lays out the rest; look for one before modelling
  (Airbus FAST magazine, loading-system supplier brochures). This is the
  Advanced "cargo operations" feature (CLAUDE.md §3.1). *From Phase 3, D3.*

## Viewer

- **Section caps.** Fill only the cut surface (stencil-buffer caps, closed
  meshes only), optionally hatched as in an engineering drawing, instead of
  colouring back faces: a hollow skin would read as a thin ring and a solid
  part as a filled shape, where today the nose and fin come out solid red.
  Needs closed, consistently wound meshes; the lofts are, the panels are not.
  *From the Phase 3 section view redesign (design E).*
- **2D section panel.** Beside the 3D view, the current cross-section as a
  flat drawing, labelled with sourced dimensions (floor heights, the 2.44 m
  main deck contour, hold heights) and their citations, like the AC's section
  figures but drawn from the model. Needs the slice (Phase 3 step 4b) and a
  way to outline a slab's cut faces in 2D. *From the Phase 3 section view
  redesign (design G).*
- **Active-mode chips.** A strip over the 3D view naming what is on
  ("Isolated: Main gear, left · Exploded · Section: fuselage 20 m ·
  Filter: ATA 32"), each with a × to turn it off, as the modes stack.
  *From the Phase 3 UX review.*
- **Toolbar grouping.** The bottom toolbar holds views, visibility, explode,
  section and dimensions and keeps growing: icon buttons with small
  pop-overs (View, Explode, Section, Measure), so it fits a tablet. *From the
  Phase 3 UX review.*
- **Hover labels in 3D.** The hovered part's name in a small tag by the
  pointer, so finding out what a part is does not need a click. *From the
  Phase 3 UX review.*
- **Keyboard shortcuts.** For example E for Explode, S for Section, arrow
  keys to nudge the section plane, Esc to turn the modes off, and "?" for an
  overlay that lists them. *From the Phase 3 UX review.*

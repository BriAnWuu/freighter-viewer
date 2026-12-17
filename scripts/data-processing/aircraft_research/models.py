"""Data model for aircraft research records.

These Pydantic models are the single source of truth for the data contract.
The JSON Schema in ``data/schema/`` is generated from them (``aircraft-research
schema``) and is what the TypeScript/Zod side validates against.

Field names are snake_case in Python and camelCase in YAML and JSON.
"""

from __future__ import annotations

import re
from datetime import date
from enum import StrEnum
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from pydantic.alias_generators import to_camel

SCHEMA_VERSION = "1.5.0"

_KEBAB = r"[a-z0-9]+(?:-[a-z0-9]+)*"
KEBAB_RE = re.compile(rf"^{_KEBAB}$")
NODE_ID_RE = re.compile(rf"^({_KEBAB})\.({_KEBAB})$")

Slug = Annotated[str, StringConstraints(pattern=rf"^{_KEBAB}$")]
"""Kebab-case identifier, e.g. ``overall-length``."""

AircraftId = Slug
"""Aircraft ID, e.g. ``a330-200f``."""

SourceId = Slug
"""Source register ID, e.g. ``airbus-a330-ac``."""

NodeId = Annotated[str, StringConstraints(pattern=rf"^{_KEBAB}\.{_KEBAB}$")]
"""Aircraft-scoped, flat node ID: ``<aircraft-id>.<slug>``.

Flat (not path-like) on purpose: re-parenting a node never changes its ID,
so 3D node names and links stay valid.
"""

AtaRef = Annotated[str, StringConstraints(pattern=r"^\d{2}(-\d{2}){0,2}$")]
"""ATA iSpec 2200 reference: chapter (``32``), section (``32-10``) or subject (``32-11-00``)."""

AreaCode = Annotated[str, StringConstraints(pattern=r"^[1-8]00$")]
"""Generic major zone, ``100`` to ``800`` (see ``areas.py``); not a manufacturer zone."""

NonEmpty = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]

# additionalProperties: false makes the JSON Schema reject keys that miss the
# Slug pattern, as Pydantic does; patternProperties alone would allow them.
When = Annotated[
    dict[Slug, Slug], Field(json_schema_extra={"additionalProperties": False})
]
"""Option conditions, e.g. ``{engine: pw4000}``: the record applies only when every
named option group is set to that choice. Empty means it applies to every configuration."""

WHEN_DESCRIPTION = (
    "Option conditions: applies only when each named option group (aircraft `options`) "
    "is set to the given choice. Empty: applies to every configuration."
)


class Model(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        alias_generator=to_camel,
        populate_by_name=True,
        use_enum_values=True,
        # The bundle always carries every field (model_dump writes defaults), so the
        # serialization schema marks defaulted fields required. The frontend's types
        # and Zod validator come from this schema (ADR 0003).
        json_schema_serialization_defaults_required=True,
    )


class Confidence(StrEnum):
    MANUFACTURER = "manufacturer"
    REGULATORY = "regulatory"
    EDUCATIONAL = "educational"
    GENERAL_ENGINEERING = "general-engineering"
    ESTIMATED = "estimated"


class SourceTier(StrEnum):
    MANUFACTURER = "manufacturer"
    REGULATORY = "regulatory"
    EDUCATIONAL = "educational"
    GENERAL_ENGINEERING = "general-engineering"
    CLASSIFICATION = "classification"
    ASSET = "asset"


class DocumentType(StrEnum):
    AIRCRAFT_CHARACTERISTICS = "aircraft-characteristics"
    TYPE_CERTIFICATE_DATA_SHEET = "type-certificate-data-sheet"
    REGULATION = "regulation"
    HANDBOOK = "handbook"
    CLASSIFICATION_INDEX = "classification-index"
    MANUFACTURER_WEBSITE = "manufacturer-website"
    PRESS_RELEASE = "press-release"
    PAPER = "paper"
    BOOK = "book"
    WEBSITE = "website"
    MODEL_ASSET = "model-asset"
    OTHER = "other"


class NodeKind(StrEnum):
    SYSTEM = "system"
    SUBSYSTEM = "subsystem"
    ASSEMBLY = "assembly"
    COMPONENT = "component"
    PART = "part"


KIND_RANK: dict[str, int] = {k.value: i for i, k in enumerate(NodeKind)}


class ResearchStatus(StrEnum):
    PLANNED = "planned"
    """Placeholder in the hierarchy: name, kind and ATA chapter only."""
    DRAFT = "draft"
    """Researched and sourced, not yet reviewed."""
    REVIEWED = "reviewed"
    """Checked against its sources by a second pass."""


class Geometry(StrEnum):
    """Whether a node has its own object in the aircraft's 3D model (ADR 0005)."""

    MESH = "mesh"
    """Has its own object: one named with the node ID, or listed in ``modelObjects``."""
    NONE = "none"
    """Has no object of its own: shown through its descendants, or not modelled yet."""


class RelationshipType(StrEnum):
    ATTACHES_TO = "attaches-to"
    HOUSES = "houses"
    POWERS = "powers"
    FEEDS = "feeds"
    DRIVES = "drives"
    ACTUATES = "actuates"
    CONTROLS = "controls"
    MONITORS = "monitors"
    PROTECTS = "protects"
    CONNECTS_TO = "connects-to"


# --------------------------------------------------------------------------- #
# Sources and evidence
# --------------------------------------------------------------------------- #


class Source(Model):
    """One entry in the source register (``data/references/sources.yaml``)."""

    id: SourceId
    title: NonEmpty
    publisher: NonEmpty
    tier: SourceTier
    document_type: DocumentType
    document_number: str | None = None
    revision: str | None = None
    revision_date: date | None = None
    url: Annotated[str, StringConstraints(pattern=r"^https?://")] | None = None
    retrieved: date | None = Field(
        default=None, description="Date the document was last obtained and checked."
    )
    sha256: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")] | None = Field(
        default=None, description="Hash of the local copy, to detect silent revisions."
    )
    license: NonEmpty = Field(description="Terms of use, as they apply to this project.")
    usage_notes: str | None = None
    applies_to: list[AircraftId] = Field(
        default_factory=list, description="Aircraft this source covers; empty means generic."
    )


class Citation(Model):
    source: SourceId
    locator: str | None = Field(
        default=None, description="Where in the source: section, page, table or figure."
    )
    note: str | None = None


class Evidence(Model):
    """Confidence and its backing. Shared by every fact-bearing record."""

    confidence: Confidence | None = None
    citations: list[Citation] = Field(default_factory=list)
    basis: str | None = Field(
        default=None, description="How an estimated value was derived. Required for `estimated`."
    )

    def evidence_problems(self, required: bool) -> list[str]:
        problems: list[str] = []
        if self.confidence is None:
            if required:
                problems.append("confidence is required")
            elif self.citations or self.basis:
                problems.append("citations or basis given without a confidence level")
            return problems
        if self.confidence == Confidence.ESTIMATED:
            if not self.basis:
                problems.append("confidence 'estimated' requires a basis")
        elif not self.citations:
            problems.append(f"confidence '{self.confidence}' requires at least one citation")
        return problems


class Specification(Evidence):
    key: Slug
    when: When = Field(default_factory=dict, description=WHEN_DESCRIPTION)
    label: NonEmpty
    value: bool | int | float | str
    unit: str | None = None
    condition: str | None = Field(
        default=None, description="Qualifier, e.g. 'at MTOW' or 'Rolls-Royce Trent 700 option'."
    )
    notes: str | None = None

    @model_validator(mode="after")
    def _evidence(self) -> Specification:
        problems = self.evidence_problems(required=True)
        if problems:
            raise ValueError("; ".join(problems))
        return self


# --------------------------------------------------------------------------- #
# Aircraft, nodes, relationships
# --------------------------------------------------------------------------- #


class OptionChoice(Model):
    id: Slug
    label: NonEmpty
    description: str | None = None
    models: list[str] = Field(
        default_factory=list,
        description="Certified model designations this choice corresponds to, e.g. A330-223F.",
    )


class OptionGroup(Evidence):
    """A configuration the viewer lets the user choose, e.g. the engine type."""

    id: Slug
    label: NonEmpty
    default: Slug = Field(description="Choice shown when the user has not picked one.")
    choices: list[OptionChoice] = Field(min_length=2)

    @model_validator(mode="after")
    def _check(self) -> OptionGroup:
        problems = self.evidence_problems(required=True)
        ids = [c.id for c in self.choices]
        if len(set(ids)) != len(ids):
            problems.append("duplicate choice id")
        if self.default not in ids:
            problems.append(f"default '{self.default}' is not one of the choices")
        if problems:
            raise ValueError("; ".join(problems))
        return self


class Aircraft(Evidence):
    id: AircraftId
    name: NonEmpty
    manufacturer: NonEmpty
    family: NonEmpty
    variant: NonEmpty
    summary: str | None = None
    options: list[OptionGroup] = Field(
        default_factory=list,
        description="User-selectable configurations; records opt in with `when`.",
    )
    specifications: list[Specification] = Field(default_factory=list)

    @model_validator(mode="after")
    def _evidence(self) -> Aircraft:
        problems = self.evidence_problems(required=bool(self.summary))
        if problems:
            raise ValueError("; ".join(problems))
        return self


class Node(Evidence):
    id: NodeId
    parent_id: NodeId | None = None
    kind: NodeKind
    name: NonEmpty
    status: ResearchStatus = ResearchStatus.PLANNED
    ata: AtaRef
    zone: str | None = Field(default=None, description="Manufacturer zone number, e.g. '711'.")
    areas: list[AreaCode] = Field(
        default_factory=list,
        description=(
            "Generic major zones the node lies in, e.g. ['500', '600'] for both wings: "
            "the bundle's `areaScheme`, whose evidence covers them. Not manufacturer "
            "zone numbers (see `zone`)."
        ),
    )
    when: When = Field(
        default_factory=dict,
        description=WHEN_DESCRIPTION + " Children inherit their parent's conditions.",
    )
    description: str | None = None
    function: str | None = None
    aliases: list[str] = Field(default_factory=list)
    specifications: list[Specification] = Field(default_factory=list)
    geometry: Geometry | None = Field(
        default=None,
        description=(
            "'mesh': the 3D model must contain an object for this node (under the default "
            "options). 'none': it has no object of its own. Unset is allowed only while "
            "the node is `planned`."
        ),
    )
    model_objects: list[str] = Field(
        default_factory=list,
        description="glTF node names when they differ from the ID (e.g. instanced parts).",
    )

    @model_validator(mode="after")
    def _evidence(self) -> Node:
        researched = self.status != ResearchStatus.PLANNED
        problems = self.evidence_problems(required=researched)
        if researched:
            if not self.description:
                problems.append(f"status '{self.status}' requires a description")
            if not self.function:
                problems.append(f"status '{self.status}' requires a function")
        if problems:
            raise ValueError("; ".join(problems))
        return self


class Relationship(Evidence):
    from_: NodeId = Field(alias="from")
    to: NodeId
    type: RelationshipType
    when: When = Field(default_factory=dict, description=WHEN_DESCRIPTION)
    description: str | None = None

    @property
    def key(self) -> str:
        return f"{self.from_}--{self.type}--{self.to}"

    @model_validator(mode="after")
    def _evidence(self) -> Relationship:
        problems = self.evidence_problems(required=True)
        if problems:
            raise ValueError("; ".join(problems))
        return self


# --------------------------------------------------------------------------- #
# Build output
# --------------------------------------------------------------------------- #


class AreaScheme(Evidence):
    """The generic major zones that ``Node.areas`` use, with their evidence."""

    labels: dict[AreaCode, NonEmpty] = Field(
        description="Short label for each major zone, keyed by its number."
    )


class GlossaryTerm(Evidence):
    """A term in the shared glossary (``data/references/glossary.yaml``, ADR 0006).

    Definitions are generic and in our own words: no aircraft figures, which
    belong in specifications. Evidence is required, as for any record, but the
    viewer shows it in the Sources tab rather than beside the definition.
    """

    id: Slug
    term: NonEmpty
    aliases: list[NonEmpty] = Field(
        default_factory=list, description="Other names and abbreviations, e.g. 'CG'."
    )
    definition: NonEmpty
    ata: AtaRef | None = Field(default=None, description="ATA chapter the term belongs to, if any.")
    see_also: list[Slug] = Field(default_factory=list, description="IDs of related terms.")
    not_linked_in: list[NonEmpty] = Field(
        default_factory=list,
        description=(
            "Phrases in which the word means something else, so the viewer does not "
            "link it there, e.g. 'bogie pitch' for pitch. Each contains the term or an alias."
        ),
    )

    @model_validator(mode="after")
    def _evidence(self) -> GlossaryTerm:
        problems = self.evidence_problems(required=True)
        if problems:
            raise ValueError("; ".join(problems))
        return self


class Bundle(Model):
    """Compiled, validated data for one aircraft: what the viewer loads."""

    schema_version: str = SCHEMA_VERSION
    content_hash: str = ""
    aircraft: Aircraft
    nodes: list[Node]
    relationships: list[Relationship]
    sources: list[Source]
    ata_chapters: dict[str, str] = Field(
        default_factory=dict,
        description=(
            "Short titles of the ATA chapters the nodes use, keyed by chapter number "
            "(e.g. '32': 'Landing gear'). Labels for the UI, not the spec's wording."
        ),
    )
    area_scheme: AreaScheme | None = Field(
        default=None,
        description="The major zones `areas` refer to; null when no node has areas.",
    )
    glossary: list[GlossaryTerm] = Field(
        default_factory=list,
        description="The shared glossary, copied into every bundle (ADR 0006).",
    )

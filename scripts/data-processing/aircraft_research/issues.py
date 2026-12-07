from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum
from pathlib import Path


class Severity(StrEnum):
    ERROR = "error"
    """Breaks the data contract. Blocks the build."""
    WARNING = "warning"
    """Allowed, but weakens traceability. Blocks the build only with --strict."""


@dataclass(frozen=True)
class Issue:
    severity: Severity
    message: str
    file: Path | None = None
    subject: str | None = None

    def format(self, root: Path | None = None) -> str:
        where = ""
        if self.file is not None:
            f = self.file
            if root is not None:
                try:
                    f = f.relative_to(root)
                except ValueError:
                    pass
            where = f"{f}: "
        subject = f"[{self.subject}] " if self.subject else ""
        return f"{self.severity.upper():7} {where}{subject}{self.message}"

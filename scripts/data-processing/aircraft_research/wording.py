"""Check that glossary definitions are in our own words (ADR 0006).

A definition that shares a long run of words with the text of a source it
cites was probably copied. This needs the local text extracts in
``research-cache/<source-id>/text/``, which are git-ignored, so it runs only
where the cache exists (``validate``), not in CI.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from pathlib import Path

from .issues import Issue, Severity
from .loader import Located, Paths
from .models import GlossaryTerm

RUN = 8
"""Words in a row that count as copied."""

_WORD = re.compile(r"[a-z0-9]+")


def _words(text: str) -> list[str]:
    # Extracted PDF text hyphenates across lines ("land-" then "ing" on the next line); join those.
    return _WORD.findall(re.sub(r"-\s*\n\s*", "", text.lower()))


def _runs(words: list[str], n: int = RUN) -> set[tuple[str, ...]]:
    return {tuple(words[i : i + n]) for i in range(len(words) - n + 1)}


def _source_runs(text_dir: Path) -> set[tuple[str, ...]]:
    runs: set[tuple[str, ...]] = set()
    for page in sorted(text_dir.glob("*.txt")):
        runs |= _runs(_words(page.read_text(encoding="utf-8", errors="replace")))
    return runs


def check_wording(paths: Paths, glossary: Iterable[Located[GlossaryTerm]]) -> list[Issue]:
    """Warn for each definition sharing RUN words in a row with a cited source's text."""
    cache: dict[str, set[tuple[str, ...]]] = {}
    issues: list[Issue] = []
    for loc in glossary:
        term = loc.item
        own = _runs(_words(term.definition))
        for source in {c.source for c in term.citations}:
            text_dir = paths.cache_dir / source / "text"
            if not text_dir.is_dir():
                continue
            if source not in cache:
                cache[source] = _source_runs(text_dir)
            shared = own & cache[source]
            if shared:
                sample = " ".join(sorted(shared)[0])
                issues.append(
                    Issue(
                        Severity.WARNING,
                        f"definition repeats {RUN}+ words of '{source}' (\"{sample}\"): "
                        "write it in our own words",
                        loc.file,
                        term.id,
                    )
                )
    return issues

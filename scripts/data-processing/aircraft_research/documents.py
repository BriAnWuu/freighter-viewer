"""Obtain source documents and turn PDFs into searchable, page-numbered text.

Local copies go to ``research-cache/`` (git-ignored). Manufacturer documents
are cited and linked, never redistributed, so nothing here is committed.
"""

from __future__ import annotations

import hashlib
import re
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

from .models import Source

USER_AGENT = "aircraft-research-pipeline/1.0"


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def source_dir(cache: Path, source_id: str) -> Path:
    return cache / source_id


def local_document(cache: Path, source_id: str) -> Path | None:
    folder = source_dir(cache, source_id)
    if not folder.is_dir():
        return None
    docs = sorted(p for p in folder.iterdir() if p.is_file())
    return docs[0] if docs else None


@dataclass
class FetchResult:
    path: Path
    sha256: str
    changed: bool | None
    """None when the register has no hash yet; True when the document was revised."""


def fetch(source: Source, cache: Path, timeout: float = 60) -> FetchResult:
    if source.url is None:
        raise ValueError(f"source '{source.id}' has no url")
    name = Path(urlparse(source.url).path).name or "document"
    dest = source_dir(cache, source.id) / name
    dest.parent.mkdir(parents=True, exist_ok=True)

    req = urllib.request.Request(source.url, headers={"User-Agent": USER_AGENT})
    tmp = dest.with_suffix(dest.suffix + ".part")
    with urllib.request.urlopen(req, timeout=timeout) as resp, tmp.open("wb") as f:
        while chunk := resp.read(1 << 20):
            f.write(chunk)
    tmp.replace(dest)

    digest = sha256_of(dest)
    changed = None if source.sha256 is None else digest != source.sha256
    return FetchResult(dest, digest, changed)


def extract_pdf_text(pdf: Path, out_dir: Path) -> int:
    """Write one text file per page (``page-0001.txt``). Returns the page count.

    Scanned PDFs without a text layer come out empty; those need OCR, which
    is not part of this pipeline yet (CLAUDE.md §8).
    """
    try:
        from pypdf import PdfReader
    except ImportError as exc:  # pragma: no cover
        raise RuntimeError("PDF extraction needs pypdf: pip install -e '.[pdf]'") from exc

    out_dir.mkdir(parents=True, exist_ok=True)
    reader = PdfReader(str(pdf))
    for i, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""
        (out_dir / f"page-{i:04d}.txt").write_text(text, encoding="utf-8")
    return len(reader.pages)


@dataclass
class Hit:
    page: int
    line: str


def search_text(text_dir: Path, pattern: str) -> list[Hit]:
    """Find a pattern in extracted pages, to get the page number for a citation locator."""
    rx = re.compile(pattern, re.IGNORECASE)
    hits: list[Hit] = []
    for f in sorted(text_dir.glob("page-*.txt")):
        page = int(f.stem.split("-")[1])
        for line in f.read_text(encoding="utf-8").splitlines():
            if rx.search(line):
                hits.append(Hit(page, line.strip()))
    return hits

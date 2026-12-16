"""Generic major zones, for coarse "where on the aircraft" filtering.

Transport aircraft are divided into major zones numbered 100 to 800, each
split further into zones and subzones (FAA-H-8083-31B, Ch. 1, Figure 1-92).
The major zones are generic; the finer, aircraft-specific zone numbers come
from the manufacturer's maintenance manual, which this project must not use
(CLAUDE.md §4.1). So ``Node.areas`` holds major zones only, with
general-engineering confidence, and ``Node.zone`` stays free for a real
manufacturer number should a usable source ever give one.

Labels are short UI labels in our own words.
"""

from __future__ import annotations

from .models import AreaScheme, Citation, Confidence

AREA_SCHEME = AreaScheme(
    confidence=Confidence.GENERAL_ENGINEERING,
    citations=[
        Citation(
            source="faa-h-8083-31b",
            locator="Ch. 1, pp. 1-38, 1-40, Figure 1-92 (PDF pp. 64, 66)",
            note=(
                "Major zones 100-800 on a transport aircraft. Pylons are placed with "
                "the engine nacelles (400) as nacelle struts; the figure labels 400 "
                "'engine nacelles' only."
            ),
        )
    ],
    labels={
        "100": "Lower fuselage",
        "200": "Upper fuselage",
        "300": "Empennage",
        "400": "Engines, nacelles and pylons",
        "500": "Left wing",
        "600": "Right wing",
        "700": "Landing gear and gear doors",
        "800": "Doors",
    },
)

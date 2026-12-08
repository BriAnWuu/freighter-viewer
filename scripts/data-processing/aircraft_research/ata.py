"""ATA iSpec 2200 chapter titles.

Only chapter numbers and short titles, which are widely published. The
specification itself is a paid A4A document and is not reproduced here.
Titles are short labels for the UI, not the spec's exact wording.
"""

ATA_CHAPTERS: dict[str, str] = {
    "05": "Time limits and maintenance checks",
    "06": "Dimensions and areas",
    "07": "Lifting and shoring",
    "08": "Leveling and weighing",
    "09": "Towing and taxiing",
    "10": "Parking, mooring, storage and return to service",
    "11": "Placards and markings",
    "12": "Servicing",
    "20": "Standard practices, airframe",
    "21": "Air conditioning",
    "22": "Auto flight",
    "23": "Communications",
    "24": "Electrical power",
    "25": "Equipment and furnishings",
    "26": "Fire protection",
    "27": "Flight controls",
    "28": "Fuel",
    "29": "Hydraulic power",
    "30": "Ice and rain protection",
    "31": "Indicating and recording systems",
    "32": "Landing gear",
    "33": "Lights",
    "34": "Navigation",
    "35": "Oxygen",
    "36": "Pneumatic",
    "38": "Water and waste",
    "45": "Central maintenance system",
    "46": "Information systems",
    "49": "Airborne auxiliary power",
    "51": "Standard practices and structures, general",
    "52": "Doors",
    "53": "Fuselage",
    "54": "Nacelles and pylons",
    "55": "Stabilizers",
    "56": "Windows",
    "57": "Wings",
    "70": "Standard practices, engine",
    "71": "Power plant",
    "72": "Engine",
    "73": "Engine fuel and control",
    "74": "Ignition",
    "75": "Air",
    "76": "Engine controls",
    "77": "Engine indicating",
    "78": "Exhaust",
    "79": "Oil",
    "80": "Starting",
}


def chapter_of(ata: str) -> str:
    """``32-11-00`` -> ``32``."""
    return ata.split("-", 1)[0]

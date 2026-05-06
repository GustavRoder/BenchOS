#!/usr/bin/env python3
import argparse
import json
from math import isfinite

AA_WEIGHTS = {
    "A": 89.09, "R": 174.20, "N": 132.12, "D": 133.10, "C": 121.15,
    "E": 147.13, "Q": 146.15, "G": 75.07, "H": 155.16, "I": 131.17,
    "L": 131.17, "K": 146.19, "M": 149.21, "F": 165.19, "P": 115.13,
    "S": 105.09, "T": 119.12, "W": 204.23, "Y": 181.19, "V": 117.15,
}
WATER_MW = 18.015
PKA = {
    "N_TERM": (9.69, 1),
    "C_TERM": (2.34, -1),
    "K": (10.54, 1),
    "R": (12.48, 1),
    "H": (6.04, 1),
    "D": (3.90, -1),
    "E": (4.07, -1),
    "C": (8.18, -1),
    "Y": (10.46, -1),
}


def sanitize(seq: str) -> str:
    clean = "".join(ch for ch in seq.upper() if ch.isalpha())
    invalid = sorted({ch for ch in clean if ch not in AA_WEIGHTS})
    if invalid:
        raise SystemExit(f"Invalid amino acid characters: {', '.join(invalid)}")
    if not clean:
        raise SystemExit("Sequence is empty after sanitization.")
    return clean


def calc_mw(seq: str) -> float:
    return sum(AA_WEIGHTS[aa] for aa in seq) - WATER_MW * (len(seq) - 1)


def calc_extinction(seq: str):
    oxidized = seq.count("W") * 5500 + seq.count("Y") * 1490 + seq.count("C") * 125
    reduced = seq.count("W") * 5500 + seq.count("Y") * 1490
    return oxidized, reduced


def net_charge(seq: str, ph: float) -> float:
    charge = 0.0
    pka, sign = PKA["N_TERM"]
    charge += sign / (1 + 10 ** (ph - pka))
    pka, sign = PKA["C_TERM"]
    charge += sign / (1 + 10 ** (pka - ph))
    for aa, count in ((k, seq.count(k)) for k in "KRHDECY"):
        if count == 0:
            continue
        pka, sign = PKA[aa]
        if sign > 0:
            charge += count * (sign / (1 + 10 ** (ph - pka)))
        else:
            charge += count * (sign / (1 + 10 ** (pka - ph)))
    return charge


def calc_pi(seq: str) -> float:
    lo, hi = 0.0, 14.0
    for _ in range(80):
        mid = (lo + hi) / 2
        if net_charge(seq, mid) > 0:
            lo = mid
        else:
            hi = mid
    return round((lo + hi) / 2, 2)


def detect_tags(seq: str):
    tags = []
    if "HHHHHH" in seq[:20] or "HHHHHH" in seq[-20:]:
        tags.append("His")
    if seq.startswith("MKIEEGKLVI") or "MALTose".lower() in "":
        tags.append("MBP")
    if seq.startswith("MSPILGYWK") or "LVPRGS" in seq[:260]:
        tags.append("GST")
    if "ENLYFQ" in seq[:80]:
        tags.append("TEV-site")
    return tags


def purification_plan(seq: str, pi: float, tags):
    affinity = None
    if "His" in tags:
        affinity = "HisTrap / Ni-NTA"
    elif "MBP" in tags:
        affinity = "Amylose"
    elif "GST" in tags:
        affinity = "GSTrap"
    ion_exchange = "Q anion exchange" if pi < 7 else "S cation exchange"
    mw = calc_mw(seq)
    if mw < 30000:
        sec = "Superdex 75"
        mwco = "10 kDa"
    elif mw < 200000:
        sec = "Superdex 200"
        mwco = "30 kDa"
    else:
        sec = "Superose 6"
        mwco = "50-100 kDa"
    notes = []
    if "TEV-site" in tags:
        notes.append("TEV cleavage site detected near the N-terminus.")
    return {
        "affinity_column": affinity,
        "ion_exchange": ion_exchange,
        "concentrator_mwco": mwco,
        "size_exclusion_column": sec,
        "notes": notes,
    }


def main():
    parser = argparse.ArgumentParser(description="Calculate protein parameters from amino acid sequence.")
    parser.add_argument("--sequence", "-s", required=True, help="Amino acid sequence")
    parser.add_argument("--purification", "-p", action="store_true", help="Include purification recommendations")
    parser.add_argument("--json", action="store_true", help="Output JSON")
    args = parser.parse_args()

    seq = sanitize(args.sequence)
    mw = round(calc_mw(seq), 2)
    pi = calc_pi(seq)
    ext_ox, ext_red = calc_extinction(seq)
    absorb_ox = round(ext_ox / mw if mw > 0 else 0, 4)
    absorb_red = round(ext_red / mw if mw > 0 else 0, 4)
    tags = detect_tags(seq)

    result = {
        "sequence_length": len(seq),
        "molecular_weight_da": mw,
        "isoelectric_point": pi,
        "extinction_coefficient": ext_ox,
        "extinction_coefficient_reduced": ext_red,
        "absorbance_0_1_percent": absorb_ox,
        "absorbance_0_1_percent_reduced": absorb_red,
        "detected_tags": tags,
    }
    if args.purification:
        result["purification"] = purification_plan(seq, pi, tags)

    if args.json:
        print(json.dumps(result, indent=2))
        return

    print("Protein Parameters")
    print("==================")
    print(f"Length:        {result['sequence_length']} aa")
    print(f"MW:            {result['molecular_weight_da']} Da")
    print(f"pI:            {result['isoelectric_point']}")
    print(f"Extinction:    {result['extinction_coefficient']} M^-1 cm^-1")
    if tags:
        print(f"Detected tags: {', '.join(tags)}")
    if args.purification:
        plan = result["purification"]
        print("Purification:")
        print(f"  Affinity:    {plan['affinity_column'] or 'None detected'}")
        print(f"  Ion exchange:{plan['ion_exchange']}")
        print(f"  SEC:         {plan['size_exclusion_column']}")
        print(f"  MWCO:        {plan['concentrator_mwco']}")


if __name__ == "__main__":
    main()

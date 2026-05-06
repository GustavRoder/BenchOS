#!/usr/bin/env python3
import argparse
import json
import re

PREDEFINED_STOCKS = {
    "HEPES": (1.0, "M"),
    "NaCl": (5.0, "M"),
    "KCl": (3.0, "M"),
    "MgCl2": (1.0, "M"),
    "Tris": (1.0, "M"),
    "TCEP": (0.5, "M"),
    "DTT": (1.0, "M"),
    "EDTA": (0.5, "M"),
    "Glycerol": (100.0, "%"),
    "ATP": (0.1, "M"),
}

PROTEIN_PRESETS = {
    "kinase_panel": [
        "CDK2:50nM:stock=10uM:buffer=HEPES/20mM,NaCl/150mM",
        "MEK1:25nM:stock=8uM:buffer=HEPES/20mM,NaCl/150mM,DTT/1mM",
    ],
    "purification_stocks": [
        "His-tagged protein:30uM:stock=1500uM:buffer=Imidazole/300mM,NaCl/300mM",
        "TEV protease:5uM:stock=100uM:buffer=Glycerol/50%,DTT/1mM",
    ],
}

BUFFER_PRESETS = {
    "kinase_assay": [
        "HEPES:1M->25mM",
        "NaCl:5M->100mM",
        "MgCl2:1M->10mM",
        "DTT:1M->1mM",
        "ATP:100mM->1mM",
    ],
    "storage": [
        "HEPES:1M->20mM",
        "NaCl:5M->150mM",
        "TCEP:500mM->0.5mM",
        "Glycerol:100%->10%",
    ],
    "cryo_em": [
        "HEPES:1M->20mM",
        "NaCl:5M->150mM",
        "TCEP:500mM->1mM",
    ],
}

CONC_FACTORS = {"M": 1.0, "mM": 1e-3, "uM": 1e-6, "nM": 1e-9, "%": 1.0}


def parse_concentration(raw: str):
    match = re.fullmatch(r"\s*([0-9]*\.?[0-9]+)\s*(M|mM|uM|nM|%)\s*", raw)
    if not match:
        raise SystemExit(f"Unsupported concentration: {raw}")
    value = float(match.group(1))
    unit = match.group(2)
    return value, unit


def to_base(value: float, unit: str):
    if unit not in CONC_FACTORS:
        raise SystemExit(f"Unsupported unit: {unit}")
    return value * CONC_FACTORS[unit]


def format_ul(value: float):
    return round(value, 3)


def parse_buffer_spec(raw: str):
    name, rhs = raw.split(":", 1)
    stock_raw, final_raw = rhs.split("->", 1)
    stock_value, stock_unit = parse_concentration(stock_raw)
    final_value, final_unit = parse_concentration(final_raw)
    return {
        "name": name.strip(),
        "stock_value": stock_value,
        "stock_unit": stock_unit,
        "final_value": final_value,
        "final_unit": final_unit,
    }


def parse_protein_spec(raw: str):
    parts = raw.split(":")
    if len(parts) < 3:
        raise SystemExit(f"Invalid protein specification: {raw}")
    name = parts[0].strip()
    amount_value, amount_unit = parse_concentration(parts[1])
    stock_part = next((part for part in parts[2:] if part.startswith("stock=")), "")
    if not stock_part:
        raise SystemExit(f"Protein stock concentration missing: {raw}")
    stock_value, stock_unit = parse_concentration(stock_part.split("=", 1)[1])
    buffer_part = next((part for part in parts[2:] if part.startswith("buffer=")), "")
    buffer_components = []
    if buffer_part:
        for entry in buffer_part.split("=", 1)[1].split(","):
            component, concentration = entry.split("/", 1)
            value, unit = parse_concentration(concentration)
            buffer_components.append({
                "name": component.strip(),
                "value": value,
                "unit": unit,
            })
    return {
        "name": name,
        "amount_value": amount_value,
        "amount_unit": amount_unit,
        "stock_value": stock_value,
        "stock_unit": stock_unit,
        "buffer_components": buffer_components,
    }


def main():
    parser = argparse.ArgumentParser(description="Calculate reaction recipes with protein buffer contributions.")
    parser.add_argument("--protein", action="append", default=[], help="Protein specification")
    parser.add_argument("--buffer", action="append", default=[], help="Buffer specification")
    parser.add_argument("--protein-preset", help="Built-in protein preset")
    parser.add_argument("--buffer-preset", help="Built-in buffer preset")
    parser.add_argument("--volume", type=float, required=False, default=100.0, help="Final reaction volume in uL")
    parser.add_argument("--list-presets", action="store_true", help="List presets")
    parser.add_argument("--list-stocks", action="store_true", help="List predefined stocks")
    parser.add_argument("--json", action="store_true", help="Output JSON")
    args = parser.parse_args()

    if args.list_presets:
        print(json.dumps({"protein_presets": sorted(PROTEIN_PRESETS), "buffer_presets": sorted(BUFFER_PRESETS)}, indent=2))
        return
    if args.list_stocks:
        print(json.dumps(PREDEFINED_STOCKS, indent=2))
        return

    protein_specs = list(args.protein)
    buffer_specs = list(args.buffer)
    if args.protein_preset:
        protein_specs.extend(PROTEIN_PRESETS.get(args.protein_preset, []))
    if args.buffer_preset:
        buffer_specs.extend(BUFFER_PRESETS.get(args.buffer_preset, []))
    if not protein_specs and not buffer_specs:
        raise SystemExit("Provide proteins, buffers, or presets.")

    proteins = [parse_protein_spec(spec) for spec in protein_specs]
    buffers = [parse_buffer_spec(spec) for spec in buffer_specs]
    final_volume_l = args.volume * 1e-6

    recipe = {}
    warnings = []
    contributions = {}
    protein_volumes = {}

    for protein in proteins:
        final_conc = to_base(protein["amount_value"], protein["amount_unit"])
        stock_conc = to_base(protein["stock_value"], protein["stock_unit"])
        if stock_conc <= 0:
            raise SystemExit(f"Invalid stock concentration for {protein['name']}")
        volume_l = final_conc * final_volume_l / stock_conc
        volume_ul = volume_l * 1e6
        protein_volumes[protein["name"]] = format_ul(volume_ul)
        recipe[protein["name"]] = {"volume_ul": format_ul(volume_ul)}
        for component in protein["buffer_components"]:
            amount = to_base(component["value"], component["unit"]) * volume_l
            contributions[component["name"]] = contributions.get(component["name"], 0.0) + amount

    total_non_water = sum(protein_volumes.values())
    for buffer in buffers:
        required_amount = to_base(buffer["final_value"], buffer["final_unit"]) * final_volume_l
        contributed = contributions.get(buffer["name"], 0.0)
        needed = required_amount - contributed
        stock_conc = to_base(buffer["stock_value"], buffer["stock_unit"])
        volume_ul = needed / stock_conc * 1e6
        if volume_ul < -1e-6:
            warnings.append(f"{buffer['name']} is over-contributed by protein stocks.")
            volume_ul = 0.0
        recipe[buffer["name"]] = {
            "volume_ul": format_ul(volume_ul),
            "stock": f"{buffer['stock_value']}{buffer['stock_unit']}",
            "target": f"{buffer['final_value']}{buffer['final_unit']}",
        }
        total_non_water += max(volume_ul, 0.0)

    water_ul = args.volume - total_non_water
    if water_ul < -1e-6:
        warnings.append("Total specified components exceed requested final volume.")
        water_ul = 0.0
    recipe["Water"] = {"volume_ul": format_ul(water_ul)}

    result = {
        "final_volume_ul": args.volume,
        "protein_volumes_ul": protein_volumes,
        "buffer_contributions_molar_l": contributions,
        "recipe": recipe,
        "warnings": warnings,
    }

    if args.json:
        print(json.dumps(result, indent=2))
        return

    print("Reactor Recipe")
    print("==============")
    print(f"Final volume: {args.volume} uL")
    for name, entry in recipe.items():
        print(f"{name:20} {entry['volume_ul']} uL")
    if warnings:
        print("\nWarnings:")
        for warning in warnings:
            print(f"- {warning}")


if __name__ == "__main__":
    main()

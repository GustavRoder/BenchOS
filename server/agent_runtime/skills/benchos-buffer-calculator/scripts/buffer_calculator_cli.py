#!/usr/bin/env python3

import argparse
import json
from pathlib import Path


STOCK_SOLUTIONS = {
    "HEPES-NaOH (pH 7.4)": {"concentration": 1, "unit": "M"},
    "HEPES-NaOH (pH 7.5)": {"concentration": 1, "unit": "M"},
    "HEPES-NaOH (pH 8.0)": {"concentration": 1, "unit": "M"},
    "Tris-HCl (pH 7.4)": {"concentration": 1, "unit": "M"},
    "Tris-HCl (pH 8.0)": {"concentration": 1, "unit": "M"},
    "Tris-HCl (pH 8.5)": {"concentration": 1, "unit": "M"},
    "NaCl": {"concentration": 5, "unit": "M"},
    "KCl": {"concentration": 2, "unit": "M"},
    "MgCl2": {"concentration": 1, "unit": "M"},
    "CaCl2": {"concentration": 1, "unit": "M"},
    "Glycerol, 100%": {"concentration": 100, "unit": "%"},
    "Glycerol, 50%": {"concentration": 50, "unit": "%"},
    "Imidazole": {"concentration": 2, "unit": "M"},
    "EDTA": {"concentration": 0.5, "unit": "M"},
    "DTT": {"concentration": 1, "unit": "M"},
    "TCEP": {"concentration": 0.5, "unit": "M"},
    "Protease Inhibitor": {"concentration": 100, "unit": "X"},
    "PMSF": {"concentration": 100, "unit": "mM"},
    "Triton X-100": {"concentration": 20, "unit": "%"},
    "NP-40": {"concentration": 20, "unit": "%"},
    "SDS": {"concentration": 20, "unit": "%"},
    "β-Mercaptoethanol": {"concentration": 14.3, "unit": "M"},
    "Sodium Phosphate (pH 7.4)": {"concentration": 1, "unit": "M"},
    "Potassium Phosphate (pH 7.4)": {"concentration": 1, "unit": "M"},
}

PRESETS = {
    "lysis": {
        "name": "Lysis Buffer",
        "volume": 2,
        "unit": "L",
        "components": [
            ("HEPES-NaOH (pH 7.4)", 20, "mM"),
            ("NaCl", 500, "mM"),
            ("Imidazole", 50, "mM"),
            ("Protease Inhibitor", 1, "X"),
            ("Glycerol, 100%", 10, "%"),
            ("TCEP", 1, "mM"),
        ],
    },
    "wash": {
        "name": "High Salt Wash Buffer",
        "volume": 500,
        "unit": "mL",
        "components": [
            ("HEPES-NaOH (pH 7.4)", 20, "mM"),
            ("NaCl", 1000, "mM"),
            ("Imidazole", 50, "mM"),
            ("Glycerol, 100%", 10, "%"),
            ("TCEP", 1, "mM"),
        ],
    },
    "elution": {
        "name": "Elution Buffer",
        "volume": 500,
        "unit": "mL",
        "components": [
            ("HEPES-NaOH (pH 7.4)", 20, "mM"),
            ("NaCl", 150, "mM"),
            ("Imidazole", 500, "mM"),
            ("Glycerol, 100%", 10, "%"),
            ("TCEP", 1, "mM"),
        ],
    },
    "dialysis": {
        "name": "Dialysis Buffer",
        "volume": 1,
        "unit": "L",
        "components": [
            ("HEPES-NaOH (pH 7.4)", 20, "mM"),
            ("NaCl", 150, "mM"),
            ("Imidazole", 50, "mM"),
            ("Glycerol, 100%", 10, "%"),
            ("TCEP", 1, "mM"),
        ],
    },
    "storage": {
        "name": "SEC Buffer",
        "volume": 500,
        "unit": "mL",
        "components": [
            ("HEPES-NaOH (pH 7.5)", 20, "mM"),
            ("NaCl", 150, "mM"),
            ("Glycerol, 100%", 50, "%"),
            ("TCEP", 1, "mM"),
        ],
    },
    "complexbuffer": {
        "name": "Complex Formation Buffer",
        "volume": 500,
        "unit": "mL",
        "components": [
            ("HEPES-NaOH (pH 7.4)", 20, "mM"),
            ("NaCl", 100, "mM"),
            ("Glycerol, 100%", 10, "%"),
            ("MgCl2", 1, "mM"),
            ("TCEP", 1, "mM"),
        ],
    },
}


def parse_args():
    parser = argparse.ArgumentParser(description="Run the BenchOS Buffer Calculator.")
    parser.add_argument("--buffer-name")
    parser.add_argument("--final-volume", type=float)
    parser.add_argument("--volume-unit", choices=["L", "mL", "µL"], default="mL")
    parser.add_argument("--preset", choices=sorted(PRESETS.keys()))
    parser.add_argument(
        "--component",
        action="append",
        default=[],
        help='Component spec in the form "Stock Name|FinalConcentration|Unit". Repeat for each component.',
    )
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--json", action="store_true")
    return parser.parse_args()


def round2(value: float):
    return round(value + 1e-9, 2)


def round1(value: float):
    return round(value + 1e-9, 1)


def convert_volume_to_ml(value: float, unit: str):
    if unit == "L":
        return value * 1000
    if unit == "µL":
        return value / 1000
    return value


def convert_molarity_to_m(value: float, unit: str):
    if unit == "mM":
        return value / 1000
    if unit == "µM":
        return value / 1_000_000
    return value


def format_volume_display(volume_ml: float):
    if volume_ml < 1:
        return f"{round(volume_ml * 1000)} µL"
    return f"{round1(volume_ml)} mL"


def calculate_component_volume_ml(stock_concentration, stock_unit, final_concentration, final_unit, final_volume_ml):
    if stock_unit == "%" and final_unit == "%":
        return (final_concentration / stock_concentration) * final_volume_ml
    if stock_unit == "X" and final_unit == "X":
        return (final_concentration / stock_concentration) * final_volume_ml
    if stock_unit in {"M", "mM", "µM"} and final_unit in {"M", "mM", "µM"}:
        return (
            convert_molarity_to_m(final_concentration, final_unit)
            / convert_molarity_to_m(stock_concentration, stock_unit)
        ) * final_volume_ml
    if stock_unit == "mg/mL" and final_unit == "mg/mL":
        return (final_concentration / stock_concentration) * final_volume_ml
    raise SystemExit(f"Unsupported concentration conversion from {stock_unit} to {final_unit}.")


def parse_component_spec(spec: str):
    parts = [part.strip() for part in spec.split("|")]
    if len(parts) != 3:
        raise SystemExit(f'Invalid --component value "{spec}". Use "Stock Name|FinalConcentration|Unit".')
    stock_name, final_concentration_text, final_unit = parts
    if stock_name not in STOCK_SOLUTIONS:
        raise SystemExit(f'Unknown stock solution "{stock_name}".')
    try:
        final_concentration = float(final_concentration_text)
    except ValueError as exc:
        raise SystemExit(f'Invalid final concentration in component "{spec}".') from exc
    if final_concentration <= 0:
        raise SystemExit(f'Final concentration must be positive in component "{spec}".')
    return {
        "stockName": stock_name,
        "finalConcentration": final_concentration,
        "finalUnit": final_unit,
    }


def main():
    args = parse_args()
    if args.preset:
        preset = PRESETS[args.preset]
        buffer_name = args.buffer_name or preset["name"]
        final_volume = args.final_volume if args.final_volume is not None else preset["volume"]
        volume_unit = args.volume_unit if args.final_volume is not None else preset["unit"]
        components = [
            {
                "stockName": stock_name,
                "finalConcentration": final_concentration,
                "finalUnit": final_unit,
            }
            for stock_name, final_concentration, final_unit in preset["components"]
        ]
    else:
        if args.final_volume is None:
            raise SystemExit("Provide --final-volume when not using --preset.")
        if not args.component:
            raise SystemExit("Provide at least one --component when not using --preset.")
        buffer_name = args.buffer_name or "Buffer"
        final_volume = args.final_volume
        volume_unit = args.volume_unit
        components = [parse_component_spec(spec) for spec in args.component]

    if final_volume <= 0:
        raise SystemExit("Final volume must be positive.")

    final_volume_ml = convert_volume_to_ml(final_volume, volume_unit)
    water_volume_ml = final_volume_ml
    component_results = []
    for component in components:
        stock = STOCK_SOLUTIONS[component["stockName"]]
        volume_ml = calculate_component_volume_ml(
            stock["concentration"],
            stock["unit"],
            component["finalConcentration"],
            component["finalUnit"],
            final_volume_ml,
        )
        water_volume_ml -= volume_ml
        component_results.append(
            {
                "stockName": component["stockName"],
                "stockConcentration": stock["concentration"],
                "stockUnit": stock["unit"],
                "finalConcentration": component["finalConcentration"],
                "finalUnit": component["finalUnit"],
                "volumeMl": round2(volume_ml),
                "volumeDisplay": format_volume_display(volume_ml),
            }
        )

    if water_volume_ml < -0.0001:
        raise SystemExit("Component volumes exceed the requested final buffer volume.")

    rounded_water_volume_ml = max(0, round2(water_volume_ml))
    recipe_lines = [f"{buffer_name} ({final_volume} {volume_unit})"]
    recipe_lines.extend(
        f"{component['finalConcentration']} {component['finalUnit']} {component['stockName']} -> {component['volumeDisplay']} of {component['stockConcentration']} {component['stockUnit']} {component['stockName']}"
        for component in component_results
    )
    if rounded_water_volume_ml > 0:
        recipe_lines.append(f"H2O -> {format_volume_display(rounded_water_volume_ml)}")

    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    result_path = output_dir / "buffer-recipe.json"
    text_path = output_dir / "buffer-recipe.txt"

    result = {
        "bufferName": buffer_name,
        "finalVolume": {
            "value": final_volume,
            "unit": volume_unit,
            "volumeMl": round2(final_volume_ml),
        },
        "components": component_results,
        "waterVolumeMl": rounded_water_volume_ml,
        "waterVolumeDisplay": format_volume_display(rounded_water_volume_ml) if rounded_water_volume_ml > 0 else None,
        "recipeLines": recipe_lines,
        "recipeText": "\n".join(recipe_lines),
        "notes": [
            "Volumes are calculated from the selected stock solutions using the current BenchOS toolkit stock database.",
            "Unsupported unit conversions are rejected explicitly instead of silently producing an invalid recipe.",
        ],
        "resultPath": str(result_path),
        "textPath": str(text_path),
    }

    result_path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    text_path.write_text(result["recipeText"] + "\n", encoding="utf-8")

    if args.json:
        print(json.dumps(result, indent=2))
        return

    print(result["recipeText"])
    print(f"\nJSON: {result_path}")
    print(f"TXT:  {text_path}")


if __name__ == "__main__":
    main()

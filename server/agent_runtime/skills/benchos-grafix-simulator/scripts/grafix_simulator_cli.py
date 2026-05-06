#!/usr/bin/env python3

import argparse
import json
import mimetypes
from pathlib import Path

import numpy as np


PROTEIN_PARTIAL_SPECIFIC_VOLUME = 0.73
AVOGADRO_NUMBER = 6.022e23
FRICTIONAL_COEFFICIENT = 1.0
PROTEIN_DENSITY = 1.35
SUCROSE_VISCOSITY_POISE = 0.0266
MIN_DENSITY_SAMPLES = 250
DEFAULT_ROTOR_ID = "sw60-ti"

ROTOR_PRESETS = {
    "sw60-ti": {
        "id": "sw60-ti",
        "label": "SW60 Ti",
        "description": "Small-volume swinging-bucket rotor for compact GraFix runs.",
        "min_radius_cm": 6.31,
        "max_radius_cm": 12.03,
        "max_rpm": 60000,
    },
    "sw55-ti": {
        "id": "sw55-ti",
        "label": "SW55 Ti",
        "description": "Small-volume swinging-bucket rotor suited to rapid comparative runs.",
        "min_radius_cm": 6.5,
        "max_radius_cm": 13.2,
        "max_rpm": 55000,
    },
    "sw41-ti": {
        "id": "sw41-ti",
        "label": "SW41 Ti",
        "description": "Larger swinging-bucket rotor for classic long gradients.",
        "min_radius_cm": 5.9,
        "max_radius_cm": 14.2,
        "max_rpm": 41000,
    },
    "sw40-ti": {
        "id": "sw40-ti",
        "label": "SW40 Ti",
        "description": "Mid-volume rotor for standard GraFix-style separations.",
        "min_radius_cm": 6.0,
        "max_radius_cm": 14.4,
        "max_rpm": 40000,
    },
    "tls-55": {
        "id": "tls-55",
        "label": "TLS-55",
        "description": "Small-volume tabletop rotor for shorter exploratory runs.",
        "min_radius_cm": 3.55,
        "max_radius_cm": 6.85,
        "max_rpm": 55000,
    },
}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run the BenchOS GraFix simulator.")
    parser.add_argument(
        "--mw-kda",
        dest="molecular_weights_kda",
        action="append",
        type=float,
        required=True,
        help="Molecular weight in kDa. Repeat for each protein or complex.",
    )
    parser.add_argument(
        "--rotor",
        choices=sorted(ROTOR_PRESETS.keys()),
        default=DEFAULT_ROTOR_ID,
        help="Rotor preset to use for the simulation.",
    )
    parser.add_argument("--rotor-speed", type=int, required=True, help="Rotor speed in RPM.")
    parser.add_argument("--run-time-hours", type=float, required=True, help="Run time in hours.")
    parser.add_argument(
        "--gradient-start-percent",
        type=float,
        default=10.0,
        help="Starting sucrose percentage for the gradient.",
    )
    parser.add_argument(
        "--gradient-end-percent",
        type=float,
        default=30.0,
        help="Ending sucrose percentage for the gradient.",
    )
    parser.add_argument(
        "--gradient-length-cm",
        type=float,
        default=6.0,
        help="Gradient length in centimeters.",
    )
    parser.add_argument("--output-dir", required=True, help="Output directory relative to the current working directory.")
    parser.add_argument("--plot-format", default="png", help="Matplotlib output format for the plot.")
    parser.add_argument("--json", action="store_true", help="Emit the result payload as JSON.")
    return parser.parse_args()


def validate_inputs(args: argparse.Namespace) -> dict:
    rotor = ROTOR_PRESETS[args.rotor]
    if args.rotor_speed <= 0:
        raise SystemExit("Rotor speed must be positive.")
    if args.rotor_speed > rotor["max_rpm"]:
        raise SystemExit(f"Rotor speed exceeds the {rotor['label']} limit of {rotor['max_rpm']} RPM.")
    if args.run_time_hours <= 0:
        raise SystemExit("Run time must be positive.")
    if not args.molecular_weights_kda or any(weight <= 0 for weight in args.molecular_weights_kda):
        raise SystemExit("At least one positive molecular weight is required.")
    if args.gradient_start_percent < 0 or args.gradient_end_percent <= 0:
        raise SystemExit("Gradient percentages must be positive.")
    if args.gradient_end_percent <= args.gradient_start_percent:
        raise SystemExit("Gradient end percent must be greater than gradient start percent.")
    if args.gradient_length_cm <= 0:
        raise SystemExit("Gradient length must be positive.")
    return rotor


def build_density_gradients(start_percent: float, end_percent: float, gradient_length_cm: float):
    sample_count = max(MIN_DENSITY_SAMPLES, int(round(gradient_length_cm * 100)))
    density_gradients = np.linspace(start_percent / 100.0, end_percent / 100.0, sample_count)
    return density_gradients, sample_count


def svedberg_equation(molecular_weight_da: float, density_gradient: float, rotor_speed: int, rotor: dict) -> float:
    sedimentation_coefficient = (
        molecular_weight_da * (1 - PROTEIN_PARTIAL_SPECIFIC_VOLUME * density_gradient)
    ) / (AVOGADRO_NUMBER * FRICTIONAL_COEFFICIENT)
    angular_velocity = 2 * np.pi * rotor_speed / 60.0
    radial_midpoint_cm = (rotor["min_radius_cm"] + rotor["max_radius_cm"]) / 2.0
    velocity = (
        sedimentation_coefficient
        * (PROTEIN_DENSITY - density_gradient)
        * angular_velocity ** 2
        * radial_midpoint_cm
    ) / SUCROSE_VISCOSITY_POISE
    return float(velocity)


def simulate_migration(
    molecular_weight_kda: float,
    rotor_speed: int,
    run_time_hours: float,
    rotor: dict,
    start_percent: float,
    end_percent: float,
    gradient_length_cm: float,
):
    density_gradients, sample_count = build_density_gradients(start_percent, end_percent, gradient_length_cm)
    molecular_weight_da = molecular_weight_kda * 1000.0
    migration_distances_cm = []
    for density_gradient in density_gradients:
        velocity = svedberg_equation(molecular_weight_da, density_gradient, rotor_speed, rotor)
        migration_distance_cm = velocity * run_time_hours * 10 ** 8
        migration_distances_cm.append(float(max(0.0, min(migration_distance_cm, gradient_length_cm))))
    return density_gradients, migration_distances_cm, sample_count


def build_plot(final_distances_cm, output_path: Path, rotor: dict, gradient_label: str, gradient_length_cm: float):
    if output_path.suffix.lower() == ".none":
        return
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    plt.figure(figsize=(6.2, 5.4))
    x_coords = np.zeros(len(final_distances_cm))
    y_coords = [entry["finalDistanceCm"] for entry in final_distances_cm]
    point_sizes = [max(50.0, min(160.0, entry["molecularWeightKDa"] * 0.12)) for entry in final_distances_cm]
    point_labels = [f"{entry['molecularWeightKDa']:.0f} kDa" for entry in final_distances_cm]
    plt.scatter(x_coords, y_coords, marker="o", s=point_sizes, color="#0dba76", edgecolors="#0f1117", linewidths=0.8)
    for y_coord, label in zip(y_coords, point_labels):
        plt.text(0.03, y_coord, label, va="center", fontsize=8.5, color="#0f1117")
    plt.ylim(0, gradient_length_cm)
    plt.xlim(-0.1, 0.55)
    plt.xticks([0], ["Run"])
    plt.ylabel("Final Distance Traveled (cm)")
    plt.gca().invert_yaxis()
    plt.title(f"GraFix Final Distances: {rotor['label']}")
    plt.figtext(0.5, 0.01, gradient_label, ha="center", fontsize=8.5, color="#4d4d4d")
    plt.tight_layout(rect=[0, 0.03, 1, 1])
    plt.savefig(output_path, format=output_path.suffix.lstrip("."), dpi=180)
    plt.close()


def normalize_output_path(output_path: Path) -> str:
    try:
        return output_path.relative_to(Path.cwd()).as_posix()
    except ValueError:
        return output_path.as_posix()


def main() -> None:
    args = parse_args()
    rotor = validate_inputs(args)

    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=True)

    gradient_label = (
        f"Gradient {args.gradient_start_percent:.1f}-{args.gradient_end_percent:.1f}% over {args.gradient_length_cm:.1f} cm"
    )

    final_distances_cm = []
    density_sample_count = None
    for molecular_weight_kda in args.molecular_weights_kda:
        _density_gradients, migration_distances_cm, sample_count = simulate_migration(
            molecular_weight_kda,
            args.rotor_speed,
            args.run_time_hours,
            rotor,
            args.gradient_start_percent,
            args.gradient_end_percent,
            args.gradient_length_cm,
        )
        density_sample_count = sample_count
        final_distances_cm.append(
            {
                "molecularWeightKDa": float(molecular_weight_kda),
                "finalDistanceCm": round(float(migration_distances_cm[-1]), 3),
            }
        )

    plot_path = output_dir / f"grafix-final-distances.{args.plot_format}"
    build_plot(final_distances_cm, plot_path, rotor, gradient_label, args.gradient_length_cm)

    result_path = output_dir / "grafix-results.json"
    result = {
        "inputs": {
            "molecularWeightsKDa": [float(weight) for weight in args.molecular_weights_kda],
            "rotorId": rotor["id"],
            "rotorLabel": rotor["label"],
            "rotorSpeedRpm": int(args.rotor_speed),
            "runTimeHours": float(args.run_time_hours),
            "gradientStartPercent": float(args.gradient_start_percent),
            "gradientEndPercent": float(args.gradient_end_percent),
            "gradientLengthCm": float(args.gradient_length_cm),
            "densitySampleCount": int(density_sample_count or MIN_DENSITY_SAMPLES),
        },
        "rotor": rotor,
        "finalDistancesCm": final_distances_cm,
        "notes": [
            "Uses the supplied GraFix simulator model with rotor-specific geometry presets configured for BenchOS.",
            "Treat outputs as comparative guidance rather than calibrated physical predictions.",
        ],
        "plotPath": None if args.plot_format == "none" else normalize_output_path(plot_path),
        "plotMimeType": None
        if args.plot_format == "none"
        else mimetypes.guess_type(plot_path.name)[0] or "application/octet-stream",
        "resultPath": normalize_output_path(result_path),
    }
    result_path.write_text(f"{json.dumps(result, indent=2)}\n", encoding="utf-8")

    if args.json:
        print(json.dumps(result, indent=2))
        return

    print("GraFix Simulator")
    print("================")
    print(f"Rotor: {rotor['label']}")
    print(gradient_label)
    for entry in final_distances_cm:
        print(f"{entry['molecularWeightKDa']:>10.1f} kDa -> {entry['finalDistanceCm']} cm")
    print(f"\nPlot: {result['plotPath']}")
    print(f"JSON: {result['resultPath']}")


if __name__ == "__main__":
    main()

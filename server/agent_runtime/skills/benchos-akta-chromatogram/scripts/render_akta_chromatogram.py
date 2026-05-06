#!/usr/bin/env python3

import argparse
import io
import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path
import struct
import xml.etree.ElementTree as ET

VALID_INPUT_SUFFIXES = {".res", ".zip"}
PLOT_FORMATS = {
    "none",
    "svg",
    "svgz",
    "tif",
    "tiff",
    "jpg",
    "jpeg",
    "png",
    "ps",
    "eps",
    "raw",
    "rgba",
    "pdf",
    "pgf",
}
PLOT_PALETTES = {
    "benchos": ["#1d4ed8", "#dc2626", "#7c3aed", "#0f766e", "#f97316"],
    "soft": ["#2563eb", "#14b8a6", "#f59e0b", "#ec4899", "#8b5cf6"],
    "mono": ["#111827", "#374151", "#6b7280", "#9ca3af", "#d1d5db"],
}
ZIP_MAGIC_START = b"\x50\x4B\x03\x04\x2D\x00\x00\x00\x08"
ZIP_MAGIC_END = b"\x50\x4B\x05\x06\x00\x00\x00\x00"


class CommandError(RuntimeError):
    def __init__(self, command: list[str], details: str, exit_code: int) -> None:
        self.command = command
        self.details = details
        self.exit_code = exit_code
        super().__init__(f"PyCORN command failed: {' '.join(command)}\n{details}")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Render AKTA or UNICORN chromatograms via PyCORN.")
    parser.add_argument("--input", required=True, help="Workspace-relative path to a .res or .zip chromatogram export.")
    parser.add_argument("--output-dir", required=True, help="Workspace-relative directory for generated files.")
    parser.add_argument(
        "--inspect-only",
        action="store_true",
        help="Inspect the uploaded chromatogram and return available tracks without generating output artifacts.",
    )
    parser.add_argument(
        "--extract",
        choices=["none", "csv", "xlsx", "both"],
        default="csv",
        help="Whether to export trace data.",
    )
    parser.add_argument(
        "--plot-format",
        choices=sorted(PLOT_FORMATS),
        default="png",
        help="Plot image format. Use 'none' to skip plot generation.",
    )
    parser.add_argument("--dpi", type=int, default=300, help="DPI for raster plot formats.")
    parser.add_argument("--xmin", type=float, help="Lower x-axis bound.")
    parser.add_argument("--xmax", type=float, help="Upper x-axis bound.")
    parser.add_argument("--inject", type=int, help="Injection point to use as zero retention. PyCORN counts from 0.")
    parser.add_argument("--reduce", type=int, help="Write or plot every n-th sample.")
    parser.add_argument(
        "--autozero",
        action="store_true",
        help="Shift plotted traces so each selected curve starts near zero in the visible window.",
    )
    parser.add_argument(
        "--palette",
        choices=sorted(PLOT_PALETTES),
        default="benchos",
        help="Color palette for plotted traces.",
    )
    parser.add_argument(
        "--line-width",
        type=float,
        default=1.5,
        help="Line width for primary traces.",
    )
    parser.add_argument(
        "--font-scale",
        type=float,
        default=1.0,
        help="Multiplier for title, axis, and legend font sizing.",
    )
    parser.add_argument("--par1", default="Cond", help="Second y-axis parameter.")
    parser.add_argument("--par2", help="Third y-axis parameter.")
    parser.add_argument(
        "--track",
        dest="tracks",
        action="append",
        default=[],
        help="Primary track to plot. Repeat to add multiple tracks.",
    )
    parser.add_argument("--show-points", action="store_true", help="Show injection points.")
    parser.add_argument("--no-fractions", action="store_true", help="Disable plotting fraction markers.")
    return parser.parse_args()


def fail(message: str, exit_code: int = 1) -> None:
    print(message, file=sys.stderr)
    raise SystemExit(exit_code)


def to_absolute(path_str: str, workspace_root: Path) -> Path:
    candidate = Path(path_str)
    if candidate.is_absolute():
        return candidate.resolve()
    return (workspace_root / candidate).resolve()


def to_workspace_relative(path_obj: Path, workspace_root: Path) -> str:
    try:
        return path_obj.resolve().relative_to(workspace_root).as_posix()
    except ValueError:
        return path_obj.resolve().as_posix()


def format_number(value: float) -> str:
    return format(value, "g")


def sanitize_output_stem(value: str) -> str:
    return re.sub(r"[^a-zA-Z0-9._-]+", "_", value).strip("._-") or "chromatogram"


def normalize_track_name(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", value.lower())


def infer_track_kind(name: str) -> str:
    normalized = normalize_track_name(name)
    if normalized.startswith("uv"):
        return "uv"
    if "cond" in normalized:
        return "conductivity"
    if "concb" in normalized or "gradient" in normalized:
        return "gradient"
    if "fraction" in normalized:
        return "fraction"
    if "pressure" in normalized:
        return "pressure"
    if "flow" in normalized:
        return "flow"
    return "other"


def build_track_catalog(curves: list[dict[str, object]]) -> list[dict[str, object]]:
    track_catalog: list[dict[str, object]] = []
    for curve in curves:
        display_name = str(curve["displayName"])
        track_catalog.append(
            {
                "id": display_name,
                "kind": infer_track_kind(display_name),
                "unit": str(curve.get("unit") or "") or None,
            }
        )
    return sorted(track_catalog, key=lambda item: (str(item["kind"]) != "uv", str(item["id"]).lower()))


def default_primary_tracks(track_catalog: list[dict[str, object]]) -> list[str]:
    uv_tracks = [
        str(track["id"])
        for track in track_catalog
        if track["kind"] == "uv"
        and "cell path length" not in str(track["id"]).lower()
        and not re.search(r"[_\s]0$", str(track["id"]))
    ]
    if uv_tracks:
        return uv_tracks
    fallback = [
        str(track["id"])
        for track in track_catalog
        if track["kind"] not in {"fraction", "conductivity", "gradient"}
    ]
    if fallback:
        return fallback[:2]
    if track_catalog:
        return [str(track_catalog[0]["id"])]
    return []


def default_secondary_track(track_catalog: list[dict[str, object]], primary_track_ids: list[str]) -> str | None:
    primary_set = {normalize_track_name(track_id) for track_id in primary_track_ids}
    for preferred_name in ("Cond", "% Cond", "Conductivity"):
        for track in track_catalog:
            track_id = str(track["id"])
            if track_id.strip().lower() != preferred_name.strip().lower():
                continue
            if normalize_track_name(track_id) in primary_set:
                continue
            return track_id
    for preferred_kind in ("conductivity", "gradient", "pressure", "flow", "other"):
        for track in track_catalog:
            if track["kind"] != preferred_kind:
                continue
            track_id = str(track["id"])
            if normalize_track_name(track_id) in primary_set:
                continue
            return track_id
    return None


def default_tertiary_track(
    track_catalog: list[dict[str, object]], primary_track_ids: list[str], secondary_track_id: str | None
) -> str | None:
    excluded = {normalize_track_name(track_id) for track_id in primary_track_ids}
    if secondary_track_id:
        excluded.add(normalize_track_name(secondary_track_id))
    for preferred_name in ("Conc B", "% Cond"):
        for track in track_catalog:
            track_id = str(track["id"])
            if track_id.strip().lower() != preferred_name.strip().lower():
                continue
            if normalize_track_name(track_id) in excluded:
                continue
            return track_id
    for preferred_kind in ("gradient", "pressure", "flow", "other"):
        for track in track_catalog:
            track_id = str(track["id"])
            if normalize_track_name(track_id) in excluded:
                continue
            if track["kind"] == preferred_kind:
                return track_id
    return None


def reduce_curve_points(points: list[tuple[float, float]], reduce_factor: int | None) -> list[tuple[float, float]]:
    if not reduce_factor or reduce_factor <= 1:
        return points
    return points[::reduce_factor] or points[:1]


def apply_bundle_reduction(bundle: dict[str, object], reduce_factor: int | None) -> dict[str, object]:
    if not reduce_factor or reduce_factor <= 1:
        return bundle
    reduced_curves: list[dict[str, object]] = []
    for curve in bundle["curves"]:
        reduced_curves.append(
            {
                **curve,
                "points": reduce_curve_points(curve["points"], reduce_factor),
            }
        )
    return {
        **bundle,
        "curves": reduced_curves,
    }


def resolve_zip_source_file(input_path: Path, workspace_root: Path) -> tuple[Path | None, list[str], Path | None]:
    warnings: list[str] = []
    if input_path.suffix.lower() != ".zip":
        return input_path, warnings, None

    temp_root = Path(tempfile.mkdtemp(prefix="chrom-unpack-", dir=str(workspace_root)))
    try:
        with zipfile.ZipFile(input_path, "r") as archive:
            archive.extractall(temp_root)
    except zipfile.BadZipFile:
        fail(f"Input file is not a valid ZIP archive: {input_path}")

    res_candidates = sorted(
        (
            path_obj
            for path_obj in temp_root.rglob("*.res")
            if path_obj.is_file() and "__MACOSX" not in path_obj.parts and not path_obj.name.startswith("._")
        ),
        key=lambda path_obj: (-path_obj.stat().st_size, len(path_obj.as_posix()), path_obj.as_posix()),
    )
    if not res_candidates:
        shutil.rmtree(temp_root, ignore_errors=True)
        return None, warnings, None

    selected = res_candidates[0]
    relative_selected = to_workspace_relative(selected, workspace_root)
    warnings.append(f"Extracted `{selected.name}` from the uploaded ZIP and used it as the PyCORN source file.")
    if len(res_candidates) > 1:
        warnings.append(
            f"Multiple .res files were found inside the ZIP. BenchOS chose `{selected.name}` "
            f"from `{relative_selected}` based on file size."
        )
    return selected, warnings, temp_root


def trim_stream_zip(data: bytes) -> bytes:
    if not data.startswith(ZIP_MAGIC_START):
        return data
    end_index = data.rfind(ZIP_MAGIC_END)
    if end_index < 0:
        return data
    return data[: end_index + 22]


def read_zip_entries(data: bytes) -> dict[str, bytes]:
    normalized = trim_stream_zip(data)
    with zipfile.ZipFile(io.BytesIO(normalized), "r") as archive:
        return {name: archive.read(name) for name in archive.namelist()}


def unpack_single_array(data: bytes) -> list[float]:
    values: list[float] = []
    read_limit = max(47, len(data) - 48)
    for index in range(47, read_limit, 4):
        values.append(struct.unpack("<f", data[index : index + 4])[0])
    return values


def build_bundle_curve_payload(entries: dict[str, bytes], curve_file_name: str) -> dict[str, object] | None:
    raw_curve = entries.get(curve_file_name)
    if not raw_curve:
        return None
    if not raw_curve.startswith(b"PK\x03\x04"):
        return None
    nested_entries = read_zip_entries(raw_curve)
    if "CoordinateData.Amplitudes" not in nested_entries or "CoordinateData.Volumes" not in nested_entries:
        return None
    return {
        "CoordinateData.AmplitudesDataType": nested_entries.get("CoordinateData.AmplitudesDataType", b"").decode(
            "utf-8", errors="ignore"
        ).strip(),
        "CoordinateData.VolumesDataType": nested_entries.get("CoordinateData.VolumesDataType", b"").decode(
            "utf-8", errors="ignore"
        ).strip(),
        "CoordinateData.Amplitudes": unpack_single_array(nested_entries["CoordinateData.Amplitudes"]),
        "CoordinateData.Volumes": unpack_single_array(nested_entries["CoordinateData.Volumes"]),
    }


def load_unicorn_bundle(input_path: Path) -> dict[str, object] | None:
    with zipfile.ZipFile(input_path, "r") as archive:
        entries = {name: archive.read(name) for name in archive.namelist()}

    manifest_raw = entries.get("Manifest.xml")
    if not manifest_raw:
        return None

    result_root = ET.fromstring(entries.get("Result.xml", b"<Result />"))
    chromatogram_stem = result_root.findtext("./Chromatograms/Chromatogram/ChromatogramFileName")
    chromatogram_xml_name = None
    if chromatogram_stem:
        candidate = f"{chromatogram_stem}.Xml"
        if candidate in entries:
            chromatogram_xml_name = candidate
    if chromatogram_xml_name is None:
        chromatogram_xml_name = next((name for name in entries if name.startswith("Chrom.") and name.endswith(".Xml")), None)
    if not chromatogram_xml_name:
        return None

    chromatogram_root = ET.fromstring(entries[chromatogram_xml_name])
    curves: list[dict[str, object]] = []
    curves_element = chromatogram_root.find("Curves")
    for curve_node in curves_element if curves_element is not None else []:
        curve_name = curve_node.findtext("Name")
        curve_type = curve_node.attrib.get("CurveDataType", "Other")
        amplitude_unit = curve_node.findtext("AmplitudeUnit") or ""
        curve_file_name = curve_node.findtext("./CurvePoints/CurvePoint/BinaryCurvePointsFileName")
        if not curve_name or not curve_file_name:
            continue
        payload = build_bundle_curve_payload(entries, curve_file_name)
        if not payload:
            continue
        x_values = payload["CoordinateData.Volumes"]
        y_values = payload["CoordinateData.Amplitudes"]
        pair_count = min(len(x_values), len(y_values))
        if pair_count == 0:
            continue
        curves.append(
            {
                "name": "xUV cell path length" if curve_name == "UV cell path length" else curve_name,
                "displayName": curve_name,
                "curveType": curve_type,
                "unit": amplitude_unit,
                "points": list(zip(x_values[:pair_count], y_values[:pair_count])),
            }
        )

    fractions: list[tuple[float, str]] = []
    event_curves_element = chromatogram_root.find("EventCurves")
    for event_curve in event_curves_element if event_curves_element is not None else []:
        event_name = event_curve.findtext("Name") or ""
        if event_curve.attrib.get("EventCurveType") != "Fraction" and event_name != "Fraction":
            continue
        events_element = event_curve.find("Events")
        for event in events_element if events_element is not None else []:
            event_volume = event.findtext("EventVolume")
            event_text = event.findtext("EventText") or ""
            if not event_volume:
                continue
            fractions.append((float(event_volume), event_text))

    run_name = result_root.findtext("Name") or input_path.stem
    return {
        "runName": run_name,
        "chromatogramXmlName": chromatogram_xml_name,
        "curves": curves,
        "fractions": fractions,
    }


def select_bundle_curve(curves: list[dict[str, object]], name: str) -> dict[str, object] | None:
    normalized_target = normalize_track_name(name)
    return next(
        (
            curve
            for curve in curves
            if curve["name"] == name
            or curve["displayName"] == name
            or normalize_track_name(str(curve["name"])) == normalized_target
            or normalize_track_name(str(curve["displayName"])) == normalized_target
        ),
        None,
    )


def visible_uv_curves(curves: list[dict[str, object]]) -> list[dict[str, object]]:
    return [
        curve
        for curve in curves
        if str(curve["displayName"]).startswith("UV") and not str(curve["displayName"]).endswith("_0")
    ]


def parse_numeric_csv_rows(csv_path: Path) -> list[tuple[float, float]]:
    points: list[tuple[float, float]] = []
    with csv_path.open("r", encoding="utf-8", newline="") as handle:
        for raw_line in handle:
            line = raw_line.strip()
            if not line:
                continue
            parts = [part.strip() for part in line.split(",", 1)]
            if len(parts) != 2:
                continue
            try:
                x_value = float(parts[0])
                y_value = float(parts[1])
            except ValueError:
                continue
            points.append((x_value, y_value))
    return points


def longest_common_prefix(values: list[str]) -> str:
    if not values:
        return ""
    prefix = os.path.commonprefix(values)
    if not prefix:
        return ""
    if prefix.endswith("_") or prefix.endswith("-") or prefix.endswith(" "):
        return prefix
    separator_index = max(prefix.rfind("_"), prefix.rfind("-"), prefix.rfind(" "))
    return prefix[: separator_index + 1] if separator_index >= 0 else prefix


def derive_track_name_from_csv(csv_path: Path, common_prefix: str) -> str:
    stem = csv_path.stem
    if common_prefix and stem.startswith(common_prefix):
        derived = stem[len(common_prefix) :]
        if derived:
            return derived
    return stem


def load_pycorn_csv_bundle(extract_dir: Path, run_name: str) -> dict[str, object]:
    csv_paths = sorted(path_obj for path_obj in extract_dir.glob("*.csv") if path_obj.is_file())
    if not csv_paths:
        fail("PyCORN extraction completed but did not emit any CSV trace files.")

    common_prefix = longest_common_prefix([path_obj.stem for path_obj in csv_paths])
    curves: list[dict[str, object]] = []
    fractions: list[tuple[float, str]] = []
    for csv_path in csv_paths:
        display_name = derive_track_name_from_csv(csv_path, common_prefix)
        points = parse_numeric_csv_rows(csv_path)
        if not points:
            continue
        if infer_track_kind(display_name) == "fraction":
            fractions.extend((x_value, format_number(y_value)) for x_value, y_value in points)
            continue
        curves.append(
            {
                "name": display_name,
                "displayName": display_name,
                "curveType": infer_track_kind(display_name),
                "unit": "",
                "points": points,
            }
        )

    if not curves:
        fail("PyCORN extraction completed but none of the exported CSV traces contained numeric data.")

    return {
        "runName": run_name,
        "chromatogramXmlName": None,
        "curves": curves,
        "fractions": fractions,
    }


def run_pycorn_csv_extract(
    pycorn_bin: str,
    resolved_input_path: Path,
    extract_dir: Path,
    inject: int | None,
    reduce: int | None,
) -> None:
    command = [pycorn_bin]
    if inject is not None:
        command.extend(["-i", str(inject)])
    if reduce is not None:
        command.extend(["-r", str(reduce)])
    command.extend(["-e", "csv", str(resolved_input_path)])
    run_command(command, extract_dir)


def write_curve_xlsx(bundle: dict[str, object], output_dir: Path) -> Path:
    try:
        import xlsxwriter
    except ImportError:
        fail("xlsxwriter is required for XLSX extraction but is not available in the current runtime.")

    output_path = output_dir / f"{sanitize_output_stem(str(bundle['runName']))}.xlsx"
    workbook = xlsxwriter.Workbook(str(output_path))
    worksheet = workbook.add_worksheet("Chromatogram")
    for index, curve in enumerate(bundle["curves"]):
        col = index * 2
        worksheet.write(0, col, "volume_ml")
        worksheet.write(0, col + 1, str(curve["displayName"]))
        for row_index, (x_value, y_value) in enumerate(curve["points"], start=1):
            worksheet.write(row_index, col, x_value)
            worksheet.write(row_index, col + 1, y_value)
    workbook.close()
    return output_path


def compute_plot_window(bundle: dict[str, object], primary_curves: list[dict[str, object]], args: argparse.Namespace) -> tuple[float, float]:
    if args.xmin is not None and args.xmax is not None and args.xmax > args.xmin:
        return args.xmin, args.xmax
    if args.xmin is not None:
        xmax_default = max((point[0] for curve in primary_curves for point in curve["points"]), default=args.xmin)
        return args.xmin, xmax_default
    if args.xmax is not None:
        xmin_default = min((point[0] for curve in primary_curves for point in curve["points"]), default=0.0)
        return xmin_default, args.xmax

    fractions = bundle["fractions"]
    if fractions:
        first = fractions[0][0]
        last = fractions[-1][0]
        if len(fractions) > 1:
            step = abs(fractions[-1][0] - fractions[-2][0])
            return first, last + (step * 2)
        return first, last

    x_values = [point[0] for curve in primary_curves for point in curve["points"]]
    return (min(x_values, default=0.0), max(x_values, default=1.0))


def filter_points_in_window(points: list[tuple[float, float]], xmin: float, xmax: float) -> list[tuple[float, float]]:
    return [point for point in points if xmin <= point[0] <= xmax]


def autozero_points(points: list[tuple[float, float]], enabled: bool) -> list[tuple[float, float]]:
    if not enabled or not points:
        return points
    baseline = points[0][1]
    return [(x_value, y_value - baseline) for x_value, y_value in points]


def resolve_primary_curves(bundle: dict[str, object], args: argparse.Namespace) -> list[dict[str, object]]:
    track_catalog = build_track_catalog(bundle["curves"])
    requested_tracks = args.tracks or default_primary_tracks(track_catalog)
    excluded_axis_tracks = {
        normalize_track_name(curve_name)
        for curve_name in [args.par1, args.par2]
        if curve_name and curve_name != "None"
    }
    selected_curves: list[dict[str, object]] = []
    seen: set[str] = set()
    for curve_name in requested_tracks:
        curve = select_bundle_curve(bundle["curves"], curve_name)
        if not curve:
            continue
        normalized_curve_name = normalize_track_name(str(curve["displayName"]))
        if normalized_curve_name in seen or normalized_curve_name in excluded_axis_tracks:
            continue
        seen.add(normalized_curve_name)
        selected_curves.append(curve)
    if selected_curves:
        return selected_curves
    uv_curves = visible_uv_curves(bundle["curves"])
    if uv_curves:
        return uv_curves
    return bundle["curves"][:1]


def render_curve_plot(bundle: dict[str, object], output_dir: Path, args: argparse.Namespace) -> Path | None:
    if args.plot_format == "none":
        return None

    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    primary_curves = resolve_primary_curves(bundle, args)
    if not primary_curves:
        fail("The uploaded chromatogram did not contain any plottable traces.")

    plot_x_min, plot_x_max = compute_plot_window(bundle, primary_curves, args)
    color_map = PLOT_PALETTES.get(args.palette, PLOT_PALETTES["benchos"])
    line_width = max(0.6, float(args.line_width))
    font_scale = max(0.75, float(args.font_scale))

    fig, host = plt.subplots(figsize=(9.2, 5.6))
    plotted_lines = []
    for index, curve in enumerate(primary_curves):
        window_points = filter_points_in_window(curve["points"], plot_x_min, plot_x_max)
        if not window_points:
            continue
        window_points = autozero_points(window_points, args.autozero)
        x_values = [point[0] for point in window_points]
        y_values = [point[1] for point in window_points]
        line = host.plot(
            x_values,
            y_values,
            label=str(curve["displayName"]),
            color=color_map[index % len(color_map)],
            linewidth=line_width,
            marker="o" if args.show_points else None,
            markersize=2.2 if args.show_points else None,
            markevery=max(1, len(x_values) // 50) if args.show_points else None,
        )[0]
        plotted_lines.append(line)

    host.set_xlabel("Elution volume (ml)", fontsize=10 * font_scale)
    host.set_ylabel(
        "Relative signal" if args.autozero else "Primary tracks",
        fontsize=10 * font_scale,
    )
    host.set_xlim(plot_x_min, plot_x_max)
    host.tick_params(axis="both", labelsize=8.5 * font_scale)

    auxiliary_axes = [("par1", args.par1, "#f97316"), ("par2", args.par2, "#0f766e")]
    for axis_index, (_axis_label, curve_name, color) in enumerate(auxiliary_axes):
        if not curve_name or curve_name == "None":
            continue
        curve = select_bundle_curve(bundle["curves"], curve_name)
        if not curve:
            continue
        axis = host.twinx()
        if axis_index == 1:
            axis.spines["right"].set_position(("outward", 56))
        window_points = filter_points_in_window(curve["points"], plot_x_min, plot_x_max)
        if not window_points:
            continue
        window_points = autozero_points(window_points, args.autozero)
        x_values = [point[0] for point in window_points]
        y_values = [point[1] for point in window_points]
        axis.plot(
            x_values,
            y_values,
            label=str(curve["displayName"]),
            color=color,
            linewidth=max(0.6, line_width - 0.2),
            alpha=0.85,
        )
        ylabel = f"{curve['displayName']} ({curve['unit']})" if curve["unit"] else str(curve["displayName"])
        if args.autozero:
            ylabel = f"{ylabel} zeroed"
        axis.set_ylabel(ylabel, color=color, fontsize=9 * font_scale)
        axis.tick_params(axis="y", colors=color, labelsize=8 * font_scale)

    if not args.no_fractions:
        for fraction_volume, fraction_label in bundle["fractions"]:
            if fraction_volume < plot_x_min or fraction_volume > plot_x_max:
                continue
            host.axvline(x=fraction_volume, ymin=0.0, ymax=0.08, color="#dc2626", linewidth=0.8, alpha=0.7)
            host.text(
                fraction_volume,
                host.get_ylim()[0],
                fraction_label,
                rotation=90,
                fontsize=7 * font_scale,
                va="bottom",
                ha="center",
            )

    if plotted_lines:
        host.legend(loc="upper right", fontsize=8 * font_scale)
    host.grid(axis="y", color="#d7dde6", linewidth=0.7, alpha=0.7)
    fig.suptitle(str(bundle["runName"]), x=0.12, ha="left", fontsize=10 * font_scale)
    fig.tight_layout()

    plot_path = output_dir / f"{sanitize_output_stem(str(bundle['runName']))}_plot.{args.plot_format}"
    fig.savefig(plot_path, dpi=args.dpi, bbox_inches="tight", format=args.plot_format)
    plt.close(fig)
    return plot_path


def write_unicorn_bundle_csv(bundle: dict[str, object], output_dir: Path) -> list[Path]:
    paths: list[Path] = []
    for curve in bundle["curves"]:
        output_path = output_dir / f"{sanitize_output_stem(str(bundle['runName']))}_{sanitize_output_stem(str(curve['displayName']))}.csv"
        with output_path.open("w", encoding="utf-8", newline="") as handle:
            handle.write("volume_ml,value\n")
            for x_value, y_value in curve["points"]:
                handle.write(f"{x_value},{y_value}\n")
        paths.append(output_path)
    return paths


def write_unicorn_bundle_xlsx(bundle: dict[str, object], output_dir: Path) -> Path:
    return write_curve_xlsx(bundle, output_dir)


def find_pycorn_binary() -> str:
    # Keep PyCORN at an executable boundary for BenchOS compliance: discover and invoke
    # the CLI, but do not import the `pycorn` package into BenchOS-owned code.
    override = os.environ.get("PYCORN_BIN", "").strip()
    if override:
        return override
    discovered = shutil.which("pycorn-bin.py")
    if discovered:
        return discovered
    fail("PyCORN CLI 'pycorn-bin.py' was not found. Rebuild the BenchOS runtime with the akta-chromatogram capability.")
    return ""


def build_shared_args(args: argparse.Namespace) -> list[str]:
    shared: list[str] = []
    if args.inject is not None:
        shared.extend(["-i", str(args.inject)])
    if args.reduce is not None:
        shared.extend(["-r", str(args.reduce)])
    if args.show_points:
        shared.append("-t")
    return shared


def build_extract_args(args: argparse.Namespace, extract_format: str) -> list[str]:
    return build_shared_args(args) + ["-e", extract_format]


def build_plot_args(args: argparse.Namespace) -> list[str]:
    if args.plot_format == "none":
        return []
    plot_args = build_shared_args(args) + ["-p", "-f", args.plot_format, "-d", str(args.dpi), "--par1", args.par1]
    if args.par2:
        plot_args.extend(["--par2", args.par2])
    if args.no_fractions:
        plot_args.append("--no_fractions")
    if args.xmin is not None:
        plot_args.extend(["--xmin", format_number(args.xmin)])
    if args.xmax is not None:
        plot_args.extend(["--xmax", format_number(args.xmax)])
    return plot_args


def run_command(command: list[str], cwd: Path) -> None:
    result = subprocess.run(command, cwd=str(cwd), capture_output=True, text=True)
    if result.returncode != 0:
        stderr = result.stderr.strip()
        stdout = result.stdout.strip()
        details = stderr or stdout or f"exit code {result.returncode}"
        raise CommandError(command, details, result.returncode)


def should_ignore_zip_extract_failure(input_path: Path, exc: CommandError) -> bool:
    return input_path.suffix.lower() == ".zip" and "KeyError: 'data_type'" in exc.details


def infer_output_kind(path_obj: Path) -> str:
    suffix = path_obj.suffix.lower()
    if suffix in {".csv", ".tsv", ".txt", ".xlsx"}:
        return "data"
    if suffix in {".png", ".jpg", ".jpeg", ".pdf", ".svg", ".svgz", ".eps", ".ps", ".tif", ".tiff", ".pgf"}:
        return "plot"
    if suffix == ".json":
        return "manifest"
    return "other"


def collect_outputs(output_dir: Path, workspace_root: Path) -> list[dict[str, object]]:
    outputs: list[dict[str, object]] = []
    for path_obj in sorted(output_dir.rglob("*")):
        if not path_obj.is_file():
            continue
        mime_type, _ = mimetypes.guess_type(path_obj.name)
        outputs.append(
            {
                "path": to_workspace_relative(path_obj, workspace_root),
                "name": path_obj.name,
                "sizeBytes": path_obj.stat().st_size,
                "mimeType": mime_type or "application/octet-stream",
                "kind": infer_output_kind(path_obj),
            }
        )
    return outputs


def has_output_kind(outputs: list[dict[str, object]], expected_kind: str) -> bool:
    return any(output.get("kind") == expected_kind for output in outputs)


def main() -> None:
    args = parse_args()
    workspace_root = Path.cwd().resolve()
    input_path = to_absolute(args.input, workspace_root)
    output_dir = to_absolute(args.output_dir, workspace_root)

    if not input_path.exists() or not input_path.is_file():
        fail(f"Input file does not exist: {input_path}")
    if input_path.suffix.lower() not in VALID_INPUT_SUFFIXES:
        fail("Input file must end in .res or .zip")

    output_dir.mkdir(parents=True, exist_ok=True)

    commands_run: list[list[str]] = []
    resolved_input_path, warnings, extracted_zip_dir = resolve_zip_source_file(input_path, workspace_root)
    bundle = None
    if resolved_input_path is None:
        bundle = load_unicorn_bundle(input_path)
        if not bundle:
            fail(
                "The uploaded .zip file did not contain a .res file and could not be interpreted as a supported "
                "UNICORN export bundle."
            )
        if args.inject is not None:
            warnings.append("Injection index is only available for native .res parsing and was ignored for this bundle ZIP.")
        bundle = apply_bundle_reduction(bundle, args.reduce)
        if not args.inspect_only:
            if args.plot_format != "none":
                plot_path = render_curve_plot(bundle, output_dir, args)
                if plot_path:
                    commands_run.append(["internal-unicorn-bundle-plot", plot_path.name])
            if args.extract in {"csv", "both"}:
                csv_paths = write_unicorn_bundle_csv(bundle, output_dir)
                commands_run.append(["internal-unicorn-bundle-extract", "csv", str(len(csv_paths))])
            if args.extract in {"xlsx", "both"}:
                xlsx_path = write_unicorn_bundle_xlsx(bundle, output_dir)
                commands_run.append(["internal-unicorn-bundle-extract", "xlsx", xlsx_path.name])
    else:
        pycorn_bin = find_pycorn_binary()
        pycorn_extract_dir = Path(tempfile.mkdtemp(prefix="chrom-pycorn-", dir=str(workspace_root)))
        try:
            try:
                run_pycorn_csv_extract(pycorn_bin, resolved_input_path, pycorn_extract_dir, args.inject, args.reduce)
            except CommandError as exc:
                if should_ignore_zip_extract_failure(input_path, exc):
                    fail(
                        "PyCORN could not extract CSV traces from the uploaded ZIP. BenchOS can plot bundle ZIPs "
                        "without a .res file, but this ZIP contains a nested .res that PyCORN could not parse."
                    )
                fail(str(exc), exc.exit_code)

            bundle = load_pycorn_csv_bundle(pycorn_extract_dir, resolved_input_path.stem)
            if not args.inspect_only:
                if args.plot_format != "none":
                    plot_path = render_curve_plot(bundle, output_dir, args)
                    if plot_path:
                        commands_run.append(["internal-pycorn-csv-plot", plot_path.name])
                if args.extract in {"csv", "both"}:
                    copied_count = 0
                    for csv_path in sorted(path_obj for path_obj in pycorn_extract_dir.glob("*.csv") if path_obj.is_file()):
                        shutil.copy2(csv_path, output_dir / csv_path.name)
                        copied_count += 1
                    commands_run.append(["pycorn-extract", "csv", str(copied_count)])
                if args.extract in {"xlsx", "both"}:
                    xlsx_path = write_curve_xlsx(bundle, output_dir)
                    commands_run.append(["internal-pycorn-csv-xlsx", xlsx_path.name])
        finally:
            shutil.rmtree(pycorn_extract_dir, ignore_errors=True)

    track_catalog = build_track_catalog(bundle["curves"]) if bundle else []
    default_primary_track_ids = default_primary_tracks(track_catalog)
    default_secondary_track_id = default_secondary_track(track_catalog, default_primary_track_ids)
    default_tertiary_track_id = default_tertiary_track(
        track_catalog, default_primary_track_ids, default_secondary_track_id
    )

    if not args.inspect_only and not commands_run:
        fail("Nothing to do. Choose extraction, plotting, or both.")

    manifest_path = output_dir / "manifest.json"
    manifest = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "sourceFile": to_workspace_relative(input_path, workspace_root),
        "resolvedSourceFile": (
            to_workspace_relative(resolved_input_path, workspace_root)
            if resolved_input_path
            else str(bundle["chromatogramXmlName"]) if bundle else None
        ),
        "outputDir": to_workspace_relative(output_dir, workspace_root),
        "options": {
            "extract": args.extract,
            "plotFormat": args.plot_format,
            "dpi": args.dpi,
            "xmin": args.xmin,
            "xmax": args.xmax,
            "inject": args.inject,
            "reduce": args.reduce,
            "autozero": args.autozero,
            "palette": args.palette,
            "lineWidth": args.line_width,
            "fontScale": args.font_scale,
            "selectedTracks": args.tracks,
            "par1": args.par1,
            "par2": args.par2,
            "showPoints": args.show_points,
            "noFractions": args.no_fractions,
        },
        "availableTracks": track_catalog,
        "defaultPrimaryTrackIds": default_primary_track_ids,
        "defaultSecondaryTrackId": default_secondary_track_id,
        "defaultTertiaryTrackId": default_tertiary_track_id,
        "commands": commands_run,
        "warnings": warnings,
    }
    manifest_path.write_text(f"{json.dumps(manifest, indent=2)}\n", encoding="utf-8")

    outputs = collect_outputs(output_dir, workspace_root)
    result = {
        "sourceFile": manifest["sourceFile"],
        "resolvedSourceFile": manifest["resolvedSourceFile"],
        "outputDir": manifest["outputDir"],
        "manifestPath": to_workspace_relative(manifest_path, workspace_root),
        "outputs": outputs,
        "availableTracks": track_catalog,
        "defaultPrimaryTrackIds": default_primary_track_ids,
        "defaultSecondaryTrackId": default_secondary_track_id,
        "defaultTertiaryTrackId": default_tertiary_track_id,
        "warnings": warnings,
    }
    print(json.dumps(result, indent=2))

    if extracted_zip_dir:
        shutil.rmtree(extracted_zip_dir, ignore_errors=True)


if __name__ == "__main__":
    main()

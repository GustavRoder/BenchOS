#!/usr/bin/env python3
import argparse
import contextlib
import io
import json
import os
import re
import subprocess
import sys
from typing import Dict, List, Optional, Sequence, Tuple

import fitz  # type: ignore
from PIL import Image  # type: ignore


SUPPORTED_IMAGE_EXTENSIONS = {"png", "jpg", "jpeg", "gif", "webp", "bmp", "tif", "tiff"}
UNORDERED_BULLET_RE = re.compile(r"^([\u2022\u25CF\u25CB\u25E6\u25AA\u25AB\-*–—])\s*(.*)$")
ORDERED_BULLET_RE = re.compile(r"^((?:\d+|[A-Za-z])[.)])\s*(.*)$")
METADATA_HEADER_RE = re.compile(
    r"^(project:|author:|entry created on:|entry last modified:|export generated on:)",
    re.IGNORECASE,
)
HEADER_DATE_CALLOUT_RE = re.compile(
    r"^(?:mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sun|sunday)"
    r"(?:\s*,)?(?:\s+\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?)?$"
    r"|^\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?$",
    re.IGNORECASE,
)


def sanitize_segment(value: str, fallback: str = "image") -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", (value or "").strip()).strip("-._")
    return cleaned or fallback


def extension_to_mime(ext: str) -> str:
    lowered = (ext or "").lower().strip(".")
    if lowered in {"jpg", "jpeg"}:
        return "image/jpeg"
    if lowered == "png":
        return "image/png"
    if lowered == "gif":
        return "image/gif"
    if lowered == "webp":
        return "image/webp"
    if lowered == "bmp":
        return "image/bmp"
    if lowered in {"tif", "tiff"}:
        return "image/tiff"
    return "application/octet-stream"


def run_tesseract_ocr(image_path: str) -> str:
    try:
        result = subprocess.run(
            ["tesseract", image_path, "stdout"],
            check=False,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
    except Exception:
        return ""
    if result.returncode != 0:
        return ""
    return (result.stdout or "").strip()


def clean_text(value: str) -> str:
    collapsed = re.sub(r"\s+", " ", (value or "")).strip()
    return collapsed


def clean_table_cell_text(value: object) -> str:
    if value is None:
        return ""
    text = str(value)
    parts = [clean_text(part) for part in text.splitlines()]
    filtered = [part for part in parts if part]
    return "\n".join(filtered)


def normalize_header_footer_candidate(value: str) -> str:
    base = clean_text(value).lower()
    if not base:
        return ""
    base = re.sub(r"\b\d+\b", "#", base)
    base = re.sub(r"\b[i|v|x|l|c|d|m]+\b", "#", base)
    base = re.sub(r"\s+", " ", base).strip()
    return base


def is_probable_page_number_line(value: str) -> bool:
    text = clean_text(value).lower()
    if not text:
        return False
    if re.fullmatch(r"[-–—\s]*\d{1,4}[-–—\s]*", text):
        return True
    if re.fullmatch(r"page\s+\d+(\s*(/|of)\s*\d+)?", text):
        return True
    return False


def is_metadata_header_line(value: str) -> bool:
    text = clean_text(value)
    if not text:
        return False
    return bool(METADATA_HEADER_RE.match(text))


def is_title_candidate_line(value: str) -> bool:
    text = clean_text(value)
    if not text:
        return False
    if len(text) < 3 or len(text) > 180:
        return False
    if is_metadata_header_line(text):
        return False
    if is_probable_page_number_line(text):
        return False
    if text.lower().startswith("on this page:"):
        return False
    if re.fullmatch(r"https?://\S+", text, re.IGNORECASE):
        return False
    if re.fullmatch(r"[\W_]+", text):
        return False
    return True


def classify_bullet(value: str) -> Optional[Dict[str, str]]:
    unordered = UNORDERED_BULLET_RE.match(value)
    if unordered:
        text = unordered.group(2).strip()
        if not text:
            return None
        return {"kind": "unordered", "text": text, "marker": unordered.group(1)}
    ordered = ORDERED_BULLET_RE.match(value)
    if ordered:
        text = ordered.group(2).strip()
        if not text:
            return None
        return {"kind": "ordered", "text": text, "marker": ordered.group(1)}
    return None


def extract_images(doc: fitz.Document, page: fitz.Page, page_index: int, output_dir: str, used_xrefs: set) -> List[Dict[str, object]]:
    images: List[Dict[str, object]] = []
    for image_index, image_info in enumerate(page.get_images(full=True), start=1):
        xref = int(image_info[0])
        if xref in used_xrefs:
            continue
        used_xrefs.add(xref)

        extracted = doc.extract_image(xref)
        if not extracted:
            continue

        image_bytes = extracted.get("image")
        if not image_bytes:
            continue

        ext = str(extracted.get("ext") or "png").lower()
        raw_name = f"page-{page_index + 1:03d}-image-{image_index:03d}.{ext}"
        file_name = sanitize_segment(raw_name, "image.png")
        target_path = os.path.join(output_dir, file_name)
        mime_type = extension_to_mime(ext)

        should_convert_to_png = ext not in SUPPORTED_IMAGE_EXTENSIONS
        if should_convert_to_png:
            try:
                image = Image.open(io.BytesIO(image_bytes))
                converted_name = sanitize_segment(f"page-{page_index + 1:03d}-image-{image_index:03d}.png", "image.png")
                target_path = os.path.join(output_dir, converted_name)
                image.save(target_path, format="PNG")
                file_name = converted_name
                mime_type = "image/png"
            except Exception:
                with open(target_path, "wb") as handle:
                    handle.write(image_bytes)
        else:
            with open(target_path, "wb") as handle:
                handle.write(image_bytes)

        size_bytes = os.path.getsize(target_path)
        rects = page.get_image_rects(xref)
        y_pos = float(rects[0].y0) if rects else None
        x_pos = float(rects[0].x0) if rects else None
        images.append(
            {
                "fileName": file_name,
                "path": target_path,
                "mimeType": mime_type,
                "sizeBytes": size_bytes,
                "page": page_index + 1,
                "x": x_pos,
                "y": y_pos,
                "xref": xref,
            }
        )
    return images


def extract_page_lines(page: fitz.Page) -> List[Dict[str, float]]:
    raw = page.get_text("dict")
    lines: List[Dict[str, float]] = []
    for block in raw.get("blocks", []):
        if block.get("type") != 0:
            continue
        for line in block.get("lines", []):
            spans = line.get("spans", [])
            text = "".join(str(span.get("text", "")) for span in spans)
            cleaned = clean_text(text)
            if not cleaned:
                continue
            bbox = line.get("bbox", [0, 0, 0, 0])
            if len(bbox) < 4:
                continue
            x0 = float(bbox[0])
            x1 = float(bbox[2])
            y0 = float(bbox[1])
            y1 = float(bbox[3])
            lines.append({"text": cleaned, "x": x0, "x1": x1, "y": y0, "h": max(1.0, y1 - y0)})

    lines.sort(key=lambda entry: (round(float(entry["y"]), 1), float(entry["x"])))

    processed: List[Dict[str, float]] = []
    prev_y = None
    prev_h = None
    for entry in lines:
        blank_before = False
        y = float(entry["y"])
        h = float(entry["h"])
        if prev_y is not None and prev_h is not None:
            gap = y - prev_y
            if gap > max(prev_h, h) * 1.35:
                blank_before = True
        processed.append({**entry, "blank_before": 1.0 if blank_before else 0.0})
        prev_y = y
        prev_h = h

    return processed


def cluster_coordinates(values: Sequence[float], tolerance: float = 1.5) -> List[float]:
    if not values:
        return []
    sorted_values = sorted(float(value) for value in values)
    clusters: List[List[float]] = [[sorted_values[0]]]
    for value in sorted_values[1:]:
        current = clusters[-1]
        if abs(value - current[-1]) <= tolerance:
            current.append(value)
        else:
            clusters.append([value])
    return [sum(cluster) / len(cluster) for cluster in clusters]


def nearest_coordinate_index(value: float, coordinates: Sequence[float]) -> int:
    best_index = 0
    best_distance = float("inf")
    for index, coordinate in enumerate(coordinates):
        distance = abs(float(coordinate) - float(value))
        if distance < best_distance:
            best_distance = distance
            best_index = index
    return best_index


def rect_matches(a: Optional[Tuple[float, float, float, float]], b: Optional[Tuple[float, float, float, float]], tolerance: float = 1.5) -> bool:
    if a is None or b is None:
        return a is None and b is None
    return all(abs(float(a[index]) - float(b[index])) <= tolerance for index in range(4))


def rect_area(rect: Sequence[float]) -> float:
    if len(rect) < 4:
        return 0.0
    return max(0.0, float(rect[2]) - float(rect[0])) * max(0.0, float(rect[3]) - float(rect[1]))


def rect_intersection_area(a: Sequence[float], b: Sequence[float]) -> float:
    if len(a) < 4 or len(b) < 4:
        return 0.0
    x0 = max(float(a[0]), float(b[0]))
    y0 = max(float(a[1]), float(b[1]))
    x1 = min(float(a[2]), float(b[2]))
    y1 = min(float(a[3]), float(b[3]))
    if x1 <= x0 or y1 <= y0:
        return 0.0
    return (x1 - x0) * (y1 - y0)


def rgb_to_hex(color: object) -> Optional[str]:
    if not isinstance(color, (list, tuple)) or len(color) < 3:
        return None
    channels: List[int] = []
    for component in color[:3]:
        try:
            numeric = float(component)
        except (TypeError, ValueError):
            return None
        clamped = min(1.0, max(0.0, numeric))
        channels.append(int(round(clamped * 255)))
    return "#{:02x}{:02x}{:02x}".format(*channels)


def is_near_white_hex(color: str, threshold: int = 248) -> bool:
    normalized = str(color or "").strip()
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", normalized):
        return False
    red = int(normalized[1:3], 16)
    green = int(normalized[3:5], 16)
    blue = int(normalized[5:7], 16)
    return red >= threshold and green >= threshold and blue >= threshold


def collect_fill_rectangles(page: fitz.Page) -> List[Dict[str, object]]:
    fill_rectangles: List[Dict[str, object]] = []
    for drawing in page.get_drawings():
        fill = drawing.get("fill")
        rect = drawing.get("rect")
        opacity = float(drawing.get("fill_opacity", 1.0) or 1.0)
        if fill is None or rect is None or opacity <= 0:
            continue
        bbox = (float(rect[0]), float(rect[1]), float(rect[2]), float(rect[3]))
        area = rect_area(bbox)
        if area <= 16.0:
            continue
        color = rgb_to_hex(fill)
        if not color:
            continue
        fill_rectangles.append({"bbox": bbox, "area": area, "color": color})
    return fill_rectangles


def detect_cell_background_color(
    rect: Sequence[float],
    fill_rectangles: Sequence[Dict[str, object]],
) -> Optional[str]:
    cell_area = rect_area(rect)
    if cell_area <= 0:
        return None

    best_color: Optional[str] = None
    best_score: Tuple[float, float] = (0.0, float("inf"))
    for fill in fill_rectangles:
        fill_bbox = fill.get("bbox")
        fill_color = fill.get("color")
        fill_area = float(fill.get("area") or 0.0)
        if not isinstance(fill_bbox, tuple) or not isinstance(fill_color, str) or fill_area <= 0:
            continue
        overlap_area = rect_intersection_area(rect, fill_bbox)
        coverage = overlap_area / cell_area if cell_area > 0 else 0.0
        if coverage < 0.72:
            continue
        size_delta = abs(fill_area - cell_area)
        score = (coverage, -size_delta)
        if score > best_score:
            best_score = score
            best_color = fill_color

    if not best_color or is_near_white_hex(best_color):
        return None
    return best_color


def extract_tables(page: fitz.Page) -> List[Dict[str, object]]:
    try:
        with io.StringIO() as capture, contextlib.redirect_stdout(capture):
            finder = page.find_tables()
    except Exception:
        return []

    fill_rectangles = collect_fill_rectangles(page)
    tables: List[Dict[str, object]] = []
    for table in getattr(finder, "tables", []) or []:
        rows = list(getattr(table, "rows", []) or [])
        row_count = int(getattr(table, "row_count", 0) or len(rows))
        col_count = int(getattr(table, "col_count", 0) or 0)
        if row_count <= 0 or col_count <= 0:
            continue

        extracted_matrix = table.extract() or []
        bbox = tuple(float(value) for value in getattr(table, "bbox", (0.0, 0.0, 0.0, 0.0)))
        if is_header_date_callout_table(float(page.rect.height or 0.0), bbox, row_count, col_count, extracted_matrix):
            continue
        non_null_cells = [cell for row in rows for cell in getattr(row, "cells", []) if cell is not None]
        x_boundaries = cluster_coordinates([cell[0] for cell in non_null_cells] + [cell[2] for cell in non_null_cells])
        y_boundaries = cluster_coordinates([cell[1] for cell in non_null_cells] + [cell[3] for cell in non_null_cells])

        header = getattr(table, "header", None)
        header_cells = list(getattr(header, "cells", []) or []) if header is not None else []
        header_external = bool(getattr(header, "external", False)) if header is not None else False
        header_names = [clean_table_cell_text(value) for value in (getattr(header, "names", []) or [])]
        header_row_index: Optional[int] = None
        if header is not None and not header_external and rows and header_cells:
            first_row_cells = list(getattr(rows[0], "cells", []) or [])
            if len(first_row_cells) == len(header_cells) and all(
                rect_matches(first_row_cells[index], header_cells[index]) for index in range(len(header_cells))
            ):
                header_row_index = 0

        table_rows: List[List[Optional[Dict[str, object]]]] = []
        for row_index, row in enumerate(rows):
            row_cells = list(getattr(row, "cells", []) or [])
            extracted_row = extracted_matrix[row_index] if row_index < len(extracted_matrix) else []
            rendered_row: List[Optional[Dict[str, object]]] = []
            for col_index in range(col_count):
                rect = row_cells[col_index] if col_index < len(row_cells) else None
                raw_text = extracted_row[col_index] if col_index < len(extracted_row) else ""
                text = clean_table_cell_text(raw_text)
                if rect is None:
                    rendered_row.append(None)
                    continue

                if len(x_boundaries) >= 2:
                    start_col = nearest_coordinate_index(float(rect[0]), x_boundaries)
                    end_col = nearest_coordinate_index(float(rect[2]), x_boundaries)
                    col_span = max(1, end_col - start_col)
                else:
                    col_span = 1

                if len(y_boundaries) >= 2:
                    start_row = nearest_coordinate_index(float(rect[1]), y_boundaries)
                    end_row = nearest_coordinate_index(float(rect[3]), y_boundaries)
                    row_span = max(1, end_row - start_row)
                else:
                    row_span = 1

                background_color = detect_cell_background_color(rect, fill_rectangles)
                rendered_row.append(
                    {
                        "text": text,
                        "rowSpan": row_span,
                        "colSpan": col_span,
                        "isHeader": header_row_index == row_index,
                        "backgroundColor": background_color,
                    }
                )
            table_rows.append(rendered_row)

        tables.append(
            {
                "bbox": bbox,
                "page": page.number + 1,
                "x": bbox[0],
                "y": bbox[1],
                "rows": table_rows,
                "headerExternal": header_external,
                "headerNames": header_names,
            }
        )

    return tables


def point_in_bbox(x: float, y: float, bbox: Sequence[float], padding: float = 2.0) -> bool:
    if len(bbox) < 4:
        return False
    return (
        float(bbox[0]) - padding <= x <= float(bbox[2]) + padding
        and float(bbox[1]) - padding <= y <= float(bbox[3]) + padding
    )


def table_to_text(table: Dict[str, object]) -> str:
    rows = table.get("rows")
    if not isinstance(rows, list):
        return ""
    text_rows: List[str] = []
    for row in rows:
        if not isinstance(row, list):
            continue
        cells: List[str] = []
        for cell in row:
            if not isinstance(cell, dict):
                continue
            text = clean_table_cell_text(cell.get("text"))
            if text:
                cells.append(text.replace("\n", " "))
        if cells:
            text_rows.append(" | ".join(cells))
    return "\n".join(text_rows)


def is_header_date_callout_table(
    page_height: float,
    bbox: Sequence[float],
    row_count: int,
    col_count: int,
    extracted_matrix: Sequence[Sequence[object]],
) -> bool:
    if len(bbox) < 4 or page_height <= 0:
        return False
    if float(bbox[1]) > page_height * 0.35:
        return False
    if row_count > 3 or col_count > 4:
        return False

    texts: List[str] = []
    empty_cell_count = 0
    for row in extracted_matrix:
        for cell in row:
            text = clean_table_cell_text(cell)
            if text:
                texts.append(text.replace("\n", " ").strip())
            else:
                empty_cell_count += 1

    if len(texts) == 0 or len(texts) > 2:
        return False
    if not any(HEADER_DATE_CALLOUT_RE.match(text) for text in texts):
        return False

    total_cells = max(1, row_count * col_count)
    return empty_cell_count / total_cells >= 0.5


def infer_visual_title(page: fitz.Page) -> Optional[str]:
    raw = page.get_text("dict")
    page_height = float(page.rect.height or 0.0)
    if page_height <= 0:
        return None

    candidates: List[Dict[str, object]] = []
    line_sizes: List[float] = []
    for block in raw.get("blocks", []):
        if block.get("type") != 0:
            continue
        for line in block.get("lines", []):
            spans = line.get("spans", [])
            text = clean_text("".join(str(span.get("text", "")) for span in spans))
            if not text:
                continue
            bbox = line.get("bbox", [0, 0, 0, 0])
            if len(bbox) < 4:
                continue
            y0 = float(bbox[1])
            x0 = float(bbox[0])
            max_size = max(float(span.get("size") or 0.0) for span in spans) if spans else 0.0
            if max_size > 0:
                line_sizes.append(max_size)
            if y0 > page_height * 0.3:
                continue
            if not is_title_candidate_line(text):
                continue
            is_bold = any("bold" in str(span.get("font", "")).lower() for span in spans)
            candidates.append(
                {
                    "text": text,
                    "y": y0,
                    "x": x0,
                    "size": max_size,
                    "bold": is_bold,
                }
            )

    if not candidates:
        return None

    sorted_sizes = sorted(size for size in line_sizes if size > 0)
    median_size = sorted_sizes[len(sorted_sizes) // 2] if sorted_sizes else 0.0
    max_size = max(float(candidate["size"]) for candidate in candidates)

    if max_size >= max(14.0, median_size + 2.0):
        prominent_candidates = [
            candidate
            for candidate in candidates
            if float(candidate["size"]) >= max_size - 0.75
        ]
        prominent_candidates.sort(
            key=lambda candidate: (
                float(candidate["y"]),
                0 if bool(candidate["bold"]) else 1,
                float(candidate["x"]),
            )
        )
        if prominent_candidates:
            return str(prominent_candidates[0]["text"])

    candidates.sort(
        key=lambda candidate: (
            float(candidate["y"]),
            0 if bool(candidate["bold"]) else 1,
            -float(candidate["size"]),
            float(candidate["x"]),
        )
    )
    return str(candidates[0]["text"])


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract text and images from a PDF file")
    parser.add_argument("--input", required=True, help="Path to input PDF")
    parser.add_argument("--outdir", required=True, help="Directory for extracted images")
    parser.add_argument("--ocr", action="store_true", help="Enable OCR fallback with tesseract")
    args = parser.parse_args()

    input_path = os.path.abspath(args.input)
    output_dir = os.path.abspath(args.outdir)

    if not os.path.exists(input_path):
        print(json.dumps({"error": "Input file not found"}))
        return 1

    os.makedirs(output_dir, exist_ok=True)

    try:
        doc = fitz.open(input_path)
    except Exception as error:
        print(json.dumps({"error": f"Unable to open PDF: {error}"}))
        return 1

    metadata = doc.metadata or {}
    warnings: List[str] = []
    images: List[Dict[str, object]] = []
    used_xrefs = set()
    pages: List[Dict[str, object]] = []
    extracted_tables: List[Dict[str, object]] = []

    try:
        for page_index in range(len(doc)):
            page = doc.load_page(page_index)
            page_lines = extract_page_lines(page)
            page_tables = extract_tables(page)
            extracted_tables.extend(page_tables)
            page_text = (page.get_text("text") or "").strip()
            if args.ocr and len(page_text) < 20:
                pix = page.get_pixmap(matrix=fitz.Matrix(2, 2))
                ocr_image_name = sanitize_segment(f"page-{page_index + 1:03d}-ocr.png", "ocr.png")
                ocr_image_path = os.path.join(output_dir, ocr_image_name)
                pix.save(ocr_image_path)
                ocr_text = run_tesseract_ocr(ocr_image_path)
                try:
                    os.remove(ocr_image_path)
                except OSError:
                    pass
                if ocr_text:
                    for line in ocr_text.splitlines():
                        cleaned = clean_text(line)
                        if cleaned:
                            page_lines.append({"text": cleaned, "x": 0.0, "y": 9999.0, "h": 12.0, "blank_before": 0.0})
                else:
                    warnings.append(f"OCR yielded no text on page {page_index + 1}.")

            page_lines.sort(key=lambda entry: (round(float(entry["y"]), 1), float(entry["x"])))
            pages.append(
                {
                    "index": page_index,
                    "height": float(page.rect.height),
                    "lines": page_lines,
                    "tables": page_tables,
                }
            )
            images.extend(extract_images(doc, page, page_index, output_dir, used_xrefs))

        candidate_counts: Dict[str, int] = {}
        for page in pages:
            height = float(page["height"])
            top_cutoff = height * 0.12
            bottom_cutoff = height * 0.88
            for line in page["lines"]:  # type: ignore[index]
                text = str(line["text"])
                y = float(line["y"])
                in_header_footer = y <= top_cutoff or y >= bottom_cutoff
                if not in_header_footer:
                    continue
                normalized = normalize_header_footer_candidate(text)
                if not normalized:
                    continue
                if len(normalized) > 180:
                    continue
                candidate_counts[normalized] = candidate_counts.get(normalized, 0) + 1

        threshold = max(2, int(round(len(pages) * 0.6))) if len(pages) > 1 else 2
        repeated_candidates = {key for key, count in candidate_counts.items() if count >= threshold}

        kept_lines: List[Dict[str, object]] = []
        all_x_values: List[float] = []
        for page in pages:
            height = float(page["height"])
            top_cutoff = height * 0.12
            bottom_cutoff = height * 0.88
            page_num = int(page["index"]) + 1
            page_tables = page.get("tables", [])
            for line in page["lines"]:  # type: ignore[index]
                text = str(line["text"])
                y = float(line["y"])
                x = float(line["x"])
                x1 = float(line.get("x1", x))
                line_center_x = (x + x1) / 2.0
                line_center_y = y + float(line.get("h", 0.0)) / 2.0
                in_header_footer = y <= top_cutoff or y >= bottom_cutoff
                normalized = normalize_header_footer_candidate(text)
                if is_metadata_header_line(text):
                    continue
                if any(point_in_bbox(line_center_x, line_center_y, table.get("bbox", ())) for table in page_tables):
                    continue
                if in_header_footer and (
                    normalized in repeated_candidates
                    or is_probable_page_number_line(text)
                ):
                    continue
                if re.fullmatch(r"image\.(png|jpe?g|gif|bmp|webp|tiff?)", text.strip(), re.IGNORECASE):
                    continue
                if not text.strip():
                    continue
                kept_lines.append(
                    {
                        "text": text,
                        "x": x,
                        "y": y,
                        "blankBefore": bool(float(line.get("blank_before", 0.0)) > 0),
                        "page": page_num,
                    }
                )
                all_x_values.append(x)

        global_base_x = min(all_x_values) if all_x_values else 0.0
        structured_lines: List[Dict[str, object]] = []
        for line in kept_lines:
            text = str(line["text"])
            bullet = classify_bullet(text)
            content = bullet["text"] if bullet else text
            indent_px = max(0, int(round((float(line["x"]) - global_base_x) / 8.0)) * 8)
            structured_lines.append(
                {
                    "text": content,
                    "indent": indent_px,
                    "x": float(line["x"]),
                    "y": float(line["y"]),
                    "isBullet": bool(bullet),
                    "ordered": bool(bullet and bullet["kind"] == "ordered"),
                    "blankBefore": bool(line["blankBefore"]),
                    "page": int(line["page"]),
                }
            )

        combined_fragments: List[Dict[str, object]] = []
        for line in structured_lines:
            if str(line.get("text", "")).strip():
                combined_fragments.append({"page": int(line["page"]), "y": float(line["y"]), "text": str(line["text"])})
        for table in extracted_tables:
            table_text = table_to_text(table)
            if table_text:
                combined_fragments.append({"page": int(table["page"]), "y": float(table["y"]), "text": table_text})
        combined_fragments.sort(key=lambda entry: (int(entry["page"]), float(entry["y"])))
        combined_text = "\n".join(str(entry["text"]) for entry in combined_fragments if str(entry.get("text", "")).strip())

        inferred_title = infer_visual_title(doc.load_page(0)) if len(doc) > 0 else None

        payload = {
            "title": (metadata.get("title") or "").strip() or inferred_title or None,
            "author": (metadata.get("author") or "").strip() or None,
            "pageCount": len(doc),
            "text": combined_text,
            "lines": structured_lines,
            "tables": extracted_tables,
            "images": images,
            "warnings": warnings,
        }
        print(json.dumps(payload))
        return 0
    finally:
        doc.close()


if __name__ == "__main__":
    sys.exit(main())

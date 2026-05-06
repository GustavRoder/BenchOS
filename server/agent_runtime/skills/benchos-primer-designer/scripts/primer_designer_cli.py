#!/usr/bin/env python3

import argparse
import json
import os
import re
import socket
import textwrap
import urllib.error
from pathlib import Path

import primer3
from Bio import Entrez, Restriction, SeqIO
from Bio.Seq import Seq


DEFAULT_ENTREZ_EMAIL = os.environ.get("BENCHOS_NCBI_EMAIL", "support@benchos.local")
LIC_FORWARD_PREFIX = "TACTTCCAATCCAATGCA"
LIC_REVERSE_PREFIX = "TTATCCACTTCCAATGTTATTA"

SEQUENCE_DICTIONARY = {
    "SEQUENCE_ID": "BenchOSPrimerDesigner",
    "SEQUENCE_TEMPLATE": None,
}

SEQUENCING_ARGS = {
    "PRIMER_TASK": "pick_sequencing_primers",
    "PRIMER_PICK_LEFT_PRIMER": 1,
    "PRIMER_PICK_RIGHT_PRIMER": 1,
    "PRIMER_PICK_INTERNAL_OLIGO": 0,
    "PRIMER_NUM_RETURN": 30,
    "PRIMER_MIN_SIZE": 18,
    "PRIMER_OPT_SIZE": 20,
    "PRIMER_MAX_SIZE": 25,
    "PRIMER_MIN_TM": 57.0,
    "PRIMER_OPT_TM": 59.0,
    "PRIMER_MAX_TM": 62.0,
    "PRIMER_MIN_GC": 30.0,
    "PRIMER_MAX_GC": 70.0,
    "PRIMER_PRODUCT_SIZE_RANGE": [[150, 250], [100, 300], [301, 1000]],
    "PRIMER_SEQUENCING_SPACING": 750,
    "PRIMER_SEQUENCING_INTERVAL": 300,
    "PRIMER_SEQUENCING_LEAD": 80,
    "PRIMER_SEQUENCING_ACCURACY": 30,
    "PRIMER_EXPLAIN_FLAG": 1,
}

LIC_ARGS = {
    "PRIMER_TASK": "pick_cloning_primers",
    "PRIMER_PICK_LEFT_PRIMER": 1,
    "PRIMER_PICK_RIGHT_PRIMER": 1,
    "PRIMER_PICK_INTERNAL_OLIGO": 0,
    "PRIMER_NUM_RETURN": 5,
    "PRIMER_MIN_SIZE": 25,
    "PRIMER_OPT_SIZE": 30,
    "PRIMER_MAX_SIZE": 35,
    "PRIMER_MIN_TM": 60.0,
    "PRIMER_OPT_TM": 61.0,
    "PRIMER_MAX_TM": 62.0,
    "PRIMER_MIN_GC": 30.0,
    "PRIMER_MAX_GC": 70.0,
    "PRIMER_PRODUCT_SIZE_RANGE": [[150, 250], [100, 300], [301, 1000]],
    "PRIMER_GC_CLAMP": 1,
    "PRIMER_MAX_POLY_X": 4,
    "PRIMER_EXPLAIN_FLAG": 1,
    "PRIMER_PICK_ANYWAY": 1,
}

GIBSON_ARGS = {
    "PRIMER_TASK": "pick_cloning_primers",
    "PRIMER_PICK_LEFT_PRIMER": 1,
    "PRIMER_PICK_RIGHT_PRIMER": 1,
    "PRIMER_PICK_INTERNAL_OLIGO": 0,
    "PRIMER_NUM_RETURN": 5,
    "PRIMER_MIN_SIZE": 20,
    "PRIMER_OPT_SIZE": 24,
    "PRIMER_MAX_SIZE": 28,
    "PRIMER_MIN_TM": 58.0,
    "PRIMER_OPT_TM": 60.0,
    "PRIMER_MAX_TM": 64.0,
    "PRIMER_MIN_GC": 30.0,
    "PRIMER_MAX_GC": 70.0,
    "PRIMER_PRODUCT_SIZE_RANGE": [[150, 250], [100, 300], [301, 1000]],
    "PRIMER_GC_CLAMP": 1,
    "PRIMER_MAX_POLY_X": 4,
    "PRIMER_EXPLAIN_FLAG": 1,
}


def parse_args():
    parser = argparse.ArgumentParser(description="Run BenchOS Primer Designer.")
    parser.add_argument("--input-type", choices=["accession", "sequence"], required=True)
    parser.add_argument("--source-text", required=True, help="NCBI accession or raw DNA sequence.")
    parser.add_argument("--gene-name", default="", help="Required when using raw sequence input.")
    parser.add_argument("--index-number", required=True, type=int)
    parser.add_argument("--initials", default="XXX")
    parser.add_argument("--generate-fragments", action="store_true")
    parser.add_argument("--entrez-email", default=DEFAULT_ENTREZ_EMAIL)
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--json", action="store_true")
    return parser.parse_args()


def validate_sequence(sequence):
    normalized = re.sub(r"\s+", "", sequence or "").upper()
    if not normalized:
        raise SystemExit("Provide an accession or DNA sequence.")
    if not re.fullmatch(r"[ACGT]+", normalized):
        raise SystemExit("Raw sequence input must contain only A, C, G, and T bases.")
    return normalized


def fetch_accession(accession, email):
    Entrez.email = email or DEFAULT_ENTREZ_EMAIL
    try:
        with Entrez.efetch(db="nucleotide", id=accession, rettype="gb", retmode="text") as handle:
            for record in SeqIO.parse(handle, "genbank"):
                for feature in record.features:
                    if feature.type != "CDS":
                        continue
                    qualifiers = feature.qualifiers or {}
                    gene_name = (
                        (qualifiers.get("gene") or [None])[0]
                        or (qualifiers.get("locus_tag") or [None])[0]
                        or record.name
                        or accession
                    )
                    sequence = str(feature.location.extract(record).seq).upper()
                    if not sequence:
                        continue
                    return {
                        "geneName": gene_name,
                        "sequence": sequence,
                        "accession": accession,
                        "recordName": record.name or accession,
                        "description": record.description or "",
                    }
    except urllib.error.URLError as exc:
        reason = getattr(exc, "reason", exc)
        if isinstance(reason, socket.gaierror):
            raise SystemExit(
                "BenchOS could not reach NCBI to resolve this accession from the current runtime. "
                "Use raw sequence input for now, or retry when outbound network/DNS is available."
            ) from exc
        raise SystemExit(
            f"BenchOS could not fetch accession '{accession}' from NCBI: {reason}"
        ) from exc
    raise SystemExit("Unable to resolve a CDS sequence from the provided accession.")


def design_primers(sequence, primer_args):
    config = dict(SEQUENCE_DICTIONARY)
    config["SEQUENCE_TEMPLATE"] = sequence
    return primer3.bindings.designPrimers(config, primer_args)


def gc_percent(sequence):
    if not sequence:
        return 0.0
    gc_count = sum(1 for base in sequence if base in {"G", "C"})
    return round((gc_count / len(sequence)) * 100.0, 2)


def estimate_tm(sequence):
    sequence = sequence.upper()
    at_count = sum(1 for base in sequence if base in {"A", "T"})
    gc_count = sum(1 for base in sequence if base in {"G", "C"})
    return round((2 * at_count) + (4 * gc_count), 2)


def build_primer_row(name, sequence, primer_type, direction, index, extra=None):
    payload = {
        "name": name,
        "sequence": sequence,
        "primerType": primer_type,
        "direction": direction,
        "index": index,
        "length": len(sequence),
        "tm": estimate_tm(sequence),
        "gcPercent": gc_percent(sequence),
    }
    if extra:
        payload.update(extra)
    return payload


def restriction_summary(sequence):
    return [
        {
            "enzyme": "SwaI",
            "present": bool(Restriction.SwaI.search(Seq(sequence))),
        },
        {
            "enzyme": "PmeI",
            "present": bool(Restriction.PmeI.search(Seq(sequence))),
        },
    ]


def parse_lic_primers(primer_result, gene_name, initials, start_index):
    rows = []
    current_index = start_index
    left_seq = primer_result.get("PRIMER_LEFT_0_SEQUENCE")
    right_seq = primer_result.get("PRIMER_RIGHT_0_SEQUENCE")
    if left_seq:
        full_seq = f"{LIC_FORWARD_PREFIX}{left_seq}"
        rows.append(
            build_primer_row(
                f"{initials}{current_index}_{gene_name}_LICv1_F",
                full_seq,
                "LIC",
                "F",
                current_index,
                {
                    "coreSequence": left_seq,
                    "tailSequence": LIC_FORWARD_PREFIX,
                },
            )
        )
        current_index += 1
    if right_seq:
        full_seq = f"{LIC_REVERSE_PREFIX}{right_seq}"
        rows.append(
            build_primer_row(
                f"{initials}{current_index}_{gene_name}_LICv1_R",
                full_seq,
                "LIC",
                "R",
                current_index,
                {
                    "coreSequence": right_seq,
                    "tailSequence": LIC_REVERSE_PREFIX,
                },
            )
        )
        current_index += 1
    return rows, current_index


def parse_sequencing_primers(primer_result, gene_name, initials, start_index):
    rows = []
    sequencing_number = 1
    current_index = start_index
    right_seq = primer_result.get("PRIMER_RIGHT_0_SEQUENCE")
    if right_seq:
        rows.append(
            build_primer_row(
                f"{initials}{current_index}_{gene_name}_Sequencing{sequencing_number}_R",
                right_seq,
                "Sequencing",
                "R",
                current_index,
                {"sequencingNumber": sequencing_number},
            )
        )
        current_index += 1
        sequencing_number += 1

    left_keys = sorted(
        key
        for key in primer_result.keys()
        if re.fullmatch(r"PRIMER_LEFT_\d+_SEQUENCE", key)
    )
    for key in left_keys:
        left_seq = primer_result.get(key)
        if not left_seq:
            continue
        rows.append(
            build_primer_row(
                f"{initials}{current_index}_{gene_name}_Sequencing{sequencing_number}_F",
                left_seq,
                "Sequencing",
                "F",
                current_index,
                {"sequencingNumber": sequencing_number},
            )
        )
        current_index += 1
        sequencing_number += 1
    return rows, current_index


def build_fragments(sequence):
    gene_length = len(sequence)
    estimated_count = max(2, round(gene_length / 3500))
    fragment_length = max(1200, round(gene_length / estimated_count) + 50)
    return textwrap.wrap(sequence, fragment_length)


def parse_fragment_primers(sequence, gene_name, initials, start_index):
    rows = []
    current_index = start_index
    fragments = build_fragments(sequence)
    for fragment_number, fragment in enumerate(fragments, start=1):
        primer_result = design_primers(fragment, GIBSON_ARGS)
        right_seq = primer_result.get("PRIMER_RIGHT_0_SEQUENCE")
        left_seq = primer_result.get("PRIMER_LEFT_0_SEQUENCE")
        if left_seq:
            rows.append(
                build_primer_row(
                    f"{initials}{current_index}_{gene_name}_Gibson_Fragment{fragment_number}_F",
                    left_seq,
                    "Gibson/CPEC",
                    "F",
                    current_index,
                    {"fragmentNumber": fragment_number},
                )
            )
            current_index += 1
        if right_seq:
            reverse_seq = str(Seq(right_seq).reverse_complement())
            rows.append(
                build_primer_row(
                    f"{initials}{current_index}_{gene_name}_Gibson_Fragment{fragment_number}_R",
                    reverse_seq,
                    "Gibson/CPEC",
                    "R",
                    current_index,
                    {"fragmentNumber": fragment_number},
                )
            )
            current_index += 1
    return rows, current_index, len(fragments)


def normalize_output_path(output_path):
    try:
        return output_path.relative_to(Path.cwd()).as_posix()
    except ValueError:
        return output_path.as_posix()


def build_tsv(rows):
    lines = ["Name\tSequence\tType\tDirection\tLength\tTm\tGC%"]
    for row in rows:
        lines.append(
            f"{row['name']}\t{row['sequence']}\t{row['primerType']}\t{row['direction']}\t{row['length']}\t{row['tm']}\t{row['gcPercent']}"
        )
    return "\n".join(lines) + "\n"


def main():
    args = parse_args()
    if args.index_number <= 0:
        raise SystemExit("Index number must be a positive integer.")
    initials = re.sub(r"[^A-Za-z]", "", args.initials or "").upper()[:4] or "XXX"

    if args.input_type == "sequence":
        sequence = validate_sequence(args.source_text)
        gene_name = (args.gene_name or "").strip()
        if not gene_name:
            raise SystemExit("Gene name is required when using raw sequence input.")
        source = {
            "kind": "sequence",
            "geneName": gene_name,
            "sequence": sequence,
            "accession": None,
            "recordName": gene_name,
            "description": "",
        }
    else:
        accession = (args.source_text or "").strip()
        if not accession:
            raise SystemExit("Provide an accession identifier.")
        source = fetch_accession(accession, args.entrez_email)
        source["kind"] = "accession"
        sequence = source["sequence"]
        gene_name = source["geneName"]

    lic_result = design_primers(sequence, LIC_ARGS)
    sequencing_result = design_primers(sequence, SEQUENCING_ARGS)

    lic_rows, next_index = parse_lic_primers(lic_result, gene_name, initials, args.index_number)
    sequencing_rows, next_index = parse_sequencing_primers(
        sequencing_result, gene_name, initials, next_index
    )

    gibson_rows = []
    fragment_count = 0
    warnings = []
    if len(sequence) > 5000 and args.generate_fragments:
        gibson_rows, next_index, fragment_count = parse_fragment_primers(
            sequence, gene_name, initials, next_index
        )
    elif len(sequence) > 5000:
        warnings.append(
            "Sequence is longer than 5000 bp. Enable fragment generation to propose Gibson/CPEC-style fragment primers."
        )

    all_rows = [*lic_rows, *sequencing_rows, *gibson_rows]
    restriction_sites = restriction_summary(sequence)

    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    tsv_content = build_tsv(all_rows)
    tsv_path = output_dir / "primer-designer-primers.tsv"
    tsv_path.write_text(tsv_content, encoding="utf-8")

    result = {
        "input": {
            "inputType": args.input_type,
            "indexNumber": args.index_number,
            "initials": initials,
            "generateFragments": bool(args.generate_fragments),
        },
        "source": {
            "kind": source["kind"],
            "accession": source.get("accession"),
            "geneName": gene_name,
            "recordName": source.get("recordName"),
            "description": source.get("description", ""),
            "sequenceLengthBp": len(sequence),
        },
        "restrictionSites": restriction_sites,
        "primerSets": {
            "lic": lic_rows,
            "sequencing": sequencing_rows,
            "gibson": gibson_rows,
        },
        "summary": {
            "totalPrimers": len(all_rows),
            "licPrimerCount": len(lic_rows),
            "sequencingPrimerCount": len(sequencing_rows),
            "gibsonPrimerCount": len(gibson_rows),
            "fragmentCount": fragment_count,
        },
        "warnings": warnings,
        "notes": [
            "LIC and sequencing primers are designed in v1 from accessions or raw CDS sequences using Primer3.",
            "SeqViz plasmid visualization is planned for a later iteration once plasmid map or GenBank input is added.",
        ],
        "tsvContent": tsv_content,
        "tsvPath": normalize_output_path(tsv_path),
        "resultPath": normalize_output_path(output_dir / "primer-designer-results.json"),
    }

    result_path = output_dir / "primer-designer-results.json"
    result_path.write_text(f"{json.dumps(result, indent=2)}\n", encoding="utf-8")

    if args.json:
        print(json.dumps(result))
    else:
        print(tsv_content, end="")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3

import argparse
import json
import re
import textwrap
import urllib.parse
import urllib.request
from pathlib import Path


BIGBAC_VECTOR_TARGET_NG = 50.0
BIGBAC_INSERT_RATIO = 5.0
PBIG_REFERENCE_LENGTH_BP = 5915.0
NCBI_ACCESSION_PATTERN = re.compile(
    r"^(?:[A-Z]{1,2}_?\d+(?:\.\d+)?|[A-Z]{2}\d{6,}|[A-Z]{4}\d{8,})(?:\.\d+)?$",
    re.IGNORECASE,
)
IUPAC_DNA_PATTERN = re.compile(r"^[ACGTRYSWKMBDHVNU]+$", re.IGNORECASE)
VECTOR_LABELS = {
    "a": "pBIG1a",
    "b": "pBIG1b",
    "c": "pBIG1c",
    "d": "pBIG1d",
    "e": "pBIG1e",
}


def parse_args():
    parser = argparse.ArgumentParser(description="Run the BenchOS BigBac assembler.")
    parser.add_argument("--vector", choices=sorted(VECTOR_LABELS.keys()), required=True)
    parser.add_argument("--vector-concentration", type=float, required=True)
    parser.add_argument(
        "--insert-source",
        action="append",
        dest="insert_sources",
        default=[],
        help="Insert DNA sequence or accession-like identifier. Repeat once per insert.",
    )
    parser.add_argument(
        "--insert-concentration",
        action="append",
        dest="insert_concentrations",
        type=float,
        default=[],
        help="Insert concentration in ng/uL. Repeat once per insert in matching order.",
    )
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--json", action="store_true")
    return parser.parse_args()


def load_toolkit_data():
    data_path = Path(__file__).resolve().parents[1] / "references" / "benchos_toolkit_sequences.json"
    data = json.loads(data_path.read_text(encoding="utf-8"))
    for vector_name, sequence in data.get("pbig_vectors", {}).items():
        validate_dna_fragment(sequence, f"pBIG vector {vector_name}")
    for index, sequence in enumerate(data.get("pbig_insert_front", []), start=1):
        validate_dna_fragment(sequence, f"pBIG insert front {index}")
    for index, sequence in enumerate(data.get("pbig_insert_back", []), start=1):
        validate_dna_fragment(sequence, f"pBIG insert back {index}")
    for backbone_name, fragments in data.get("plasmids", {}).items():
        validate_dna_fragment(fragments["front"], f"plasmid {backbone_name} front")
        validate_dna_fragment(fragments["back"], f"plasmid {backbone_name} back")
    return data


def normalize_raw_dna(sequence: str) -> str:
    normalized = re.sub(r"[\s-]+", "", sequence.strip()).upper()
    if not normalized:
        raise SystemExit("Provide a DNA sequence.")
    if not IUPAC_DNA_PATTERN.fullmatch(normalized):
        raise SystemExit("DNA sequence input must contain valid IUPAC DNA characters only.")
    return normalized.replace("U", "T")


def validate_dna_fragment(sequence: str, label: str):
    normalized = re.sub(r"[\s-]+", "", sequence.strip())
    if not normalized:
        raise SystemExit(f"BenchOS toolkit data is missing a DNA fragment for {label}.")
    if not IUPAC_DNA_PATTERN.fullmatch(normalized):
        raise SystemExit(f"BenchOS toolkit data contains a non-DNA fragment for {label}.")


def looks_like_accession(value: str) -> bool:
    return bool(NCBI_ACCESSION_PATTERN.fullmatch(value.strip()))


def parse_ncbi_fasta(fasta_text: str, accession: str):
    stripped = fasta_text.strip()
    if not stripped.startswith(">"):
        raise SystemExit(f"BenchOS received an invalid NCBI FASTA response for {accession}.")
    header, *sequence_lines = stripped.splitlines()
    header = header.lstrip(">").strip()
    parts = header.split()
    record_name = parts[0] if parts else accession
    description = " ".join(parts[1:]).strip() or None
    sequence = normalize_raw_dna("".join(sequence_lines))
    return {
        "kind": "accession",
        "accession": accession,
        "recordName": record_name,
        "description": description,
        "sequence": sequence,
        "sourceLabel": accession,
    }


def fetch_ncbi_sequence(accession: str):
    params = {
        "db": "nucleotide",
        "id": accession,
        "rettype": "fasta",
        "retmode": "text",
        "tool": "BenchOS",
    }
    url = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?" + urllib.parse.urlencode(params)
    with urllib.request.urlopen(url, timeout=15) as response:
        fasta_text = response.read().decode("utf-8")
    if "error" in fasta_text.lower() and not fasta_text.lstrip().startswith(">"):
        raise SystemExit(f"BenchOS could not resolve accession {accession} from NCBI.")
    return parse_ncbi_fasta(fasta_text, accession)


def resolve_source(source_text: str):
    stripped = source_text.strip()
    if looks_like_accession(stripped):
        return fetch_ncbi_sequence(stripped)
    return {
        "kind": "sequence",
        "accession": None,
        "recordName": None,
        "description": None,
        "sequence": normalize_raw_dna(stripped),
        "sourceLabel": "Raw sequence",
    }


def build_fasta(header: str, sequence: str):
    wrapped = "\n".join(textwrap.wrap(sequence, 84))
    return f">{header}\n{wrapped}\n"


def round2(value: float):
    return round(value + 1e-9, 2)


def main():
    args = parse_args()
    if args.vector_concentration <= 0:
        raise SystemExit("Vector concentration must be positive.")
    if len(args.insert_sources) != len(args.insert_concentrations):
        raise SystemExit("Each --insert-source must have a matching --insert-concentration.")
    if not args.insert_sources:
        raise SystemExit("Provide at least one insert.")
    if len(args.insert_sources) > 5:
        raise SystemExit("BigBac assembly supports at most five inserts.")
    if any(value <= 0 for value in args.insert_concentrations):
        raise SystemExit("Insert concentrations must be positive.")

    toolkit_data = load_toolkit_data()
    vector_sequence = toolkit_data["pbig_vectors"].get(args.vector)
    if not vector_sequence:
        raise SystemExit(f'Unknown pBIG1 vector "{args.vector}".')

    inserts = []
    total_sample_volume = BIGBAC_VECTOR_TARGET_NG / args.vector_concentration
    assembled_sequence = vector_sequence

    for index, (source_text, concentration) in enumerate(
        zip(args.insert_sources, args.insert_concentrations),
        start=1,
    ):
        resolved = resolve_source(source_text)
        insert_mass = (
            BIGBAC_INSERT_RATIO * BIGBAC_VECTOR_TARGET_NG * len(resolved["sequence"])
        ) / PBIG_REFERENCE_LENGTH_BP
        insert_volume = insert_mass / concentration
        total_sample_volume += insert_volume
        back_index = 4 if index == len(args.insert_sources) else index - 1
        assembled_sequence += (
            toolkit_data["pbig_insert_front"][index - 1]
            + resolved["sequence"]
            + toolkit_data["pbig_insert_back"][back_index]
        )
        inserts.append(
            {
                "index": index,
                "name": f"Cas{index}",
                "sourceKind": resolved["kind"],
                "sourceLabel": resolved["recordName"] or resolved["sourceLabel"],
                "accession": resolved["accession"],
                "recordName": resolved["recordName"],
                "description": resolved["description"],
                "concentrationNgPerUl": concentration,
                "sequenceLengthBp": len(resolved["sequence"]),
                "massNg": round2(insert_mass),
                "volumeUl": round2(insert_volume),
                "sequence": resolved["sequence"],
            }
        )

    if total_sample_volume <= 5:
        reaction_volume = 10
        buffer_volume = 5
        water_volume = 5 - total_sample_volume
    elif total_sample_volume <= 10:
        reaction_volume = 20
        buffer_volume = 10
        water_volume = 10 - total_sample_volume
    else:
        raise SystemExit(
            "Total insert plus vector volume exceeds the supported standard HiFi assembly setup."
        )

    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    result_path = output_dir / "bigbac-assembly.json"
    fasta_path = output_dir / "bigbac-assembly.fasta"
    fasta_header = f"{VECTOR_LABELS[args.vector]}-assembled-{len(inserts)}-insert"

    result = {
        "inputs": {
            "vectorType": args.vector,
            "vectorLabel": VECTOR_LABELS[args.vector],
            "vectorConcentrationNgPerUl": args.vector_concentration,
            "insertCount": len(inserts),
        },
        "vector": {
            "label": VECTOR_LABELS[args.vector],
            "sequenceLengthBp": len(vector_sequence),
            "amountNg": BIGBAC_VECTOR_TARGET_NG,
            "referenceLengthBp": int(PBIG_REFERENCE_LENGTH_BP),
            "volumeUl": round2(BIGBAC_VECTOR_TARGET_NG / args.vector_concentration),
        },
        "inserts": inserts,
        "reaction": {
            "totalSampleVolumeUl": round2(total_sample_volume),
            "reactionVolumeUl": reaction_volume,
            "bufferVolumeUl": buffer_volume,
            "waterVolumeUl": round2(water_volume),
        },
        "assembly": {
            "sequence": assembled_sequence,
            "lengthBp": len(assembled_sequence),
        },
        "notes": [
            "Insert masses follow the current BenchOS demo proportional-to-length HiFi assembly heuristic based on a 5915 bp pBIG1 reference.",
            "The final insert uses the terminal pBIG1 back fragment to preserve the current BenchOS toolkit assembly convention.",
        ],
        "resultPath": str(result_path),
        "fastaPath": str(fasta_path),
    }

    result_path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    fasta_path.write_text(build_fasta(fasta_header, assembled_sequence), encoding="utf-8")

    if args.json:
        print(json.dumps(result, indent=2))
        return

    print("BigBac Assembly")
    print("================")
    print(f"Vector:            {result['inputs']['vectorLabel']}")
    print(f"Inserts:           {result['inputs']['insertCount']}")
    print(f"Reaction volume:   {result['reaction']['reactionVolumeUl']} uL")
    print(f"Assembled length:  {result['assembly']['lengthBp']} bp")
    print(f"JSON:              {result_path}")
    print(f"FASTA:             {fasta_path}")


if __name__ == "__main__":
    main()

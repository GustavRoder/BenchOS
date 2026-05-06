#!/usr/bin/env python3

import argparse
import json
import re
import textwrap
import urllib.parse
import urllib.request
from pathlib import Path


NCBI_ACCESSION_PATTERN = re.compile(
    r"^(?:[A-Z]{1,2}_?\d+(?:\.\d+)?|[A-Z]{2}\d{6,}|[A-Z]{4}\d{8,})(?:\.\d+)?$",
    re.IGNORECASE,
)
IUPAC_DNA_PATTERN = re.compile(r"^[ACGTRYSWKMBDHVNU]+$", re.IGNORECASE)
BACKBONE_LABELS = {
    "438-A": "438-A",
    "438-B": "438-B",
    "438-C": "438-C",
    "1-B": "1-B",
    "1-C": "1-C",
    "1-O": "1-O",
}


def parse_args():
    parser = argparse.ArgumentParser(description="Run the BenchOS Plasmid Creator.")
    parser.add_argument("--input-type", choices=["accession", "sequence"], required=True)
    parser.add_argument("--source-text", required=True)
    parser.add_argument("--backbone", choices=sorted(BACKBONE_LABELS.keys()), required=True)
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--json", action="store_true")
    return parser.parse_args()


def load_toolkit_data():
    data_path = Path(__file__).resolve().parents[1] / "references" / "benchos_toolkit_sequences.json"
    data = json.loads(data_path.read_text(encoding="utf-8"))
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


def resolve_source(input_type: str, source_text: str):
    stripped = source_text.strip()
    if input_type == "accession":
        if not NCBI_ACCESSION_PATTERN.fullmatch(stripped):
            raise SystemExit("Accession input does not look like a nucleotide accession.")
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


def main():
    args = parse_args()
    toolkit_data = load_toolkit_data()
    backbone = toolkit_data["plasmids"].get(args.backbone)
    if not backbone:
        raise SystemExit(f'Unknown plasmid backbone "{args.backbone}".')

    resolved = resolve_source(args.input_type, args.source_text)
    plasmid_sequence = f"{backbone['front']}{resolved['sequence']}{backbone['back']}"

    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    result_path = output_dir / "plasmid-creator.json"
    fasta_path = output_dir / "plasmid-creator.fasta"
    fasta_header = f"{BACKBONE_LABELS[args.backbone]}-{resolved['accession'] or 'insert'}-plasmid"

    result = {
        "inputs": {
            "backboneId": args.backbone,
            "backboneLabel": BACKBONE_LABELS[args.backbone],
            "inputType": args.input_type,
        },
        "source": {
            "kind": resolved["kind"],
            "accession": resolved["accession"],
            "recordName": resolved["recordName"],
            "description": resolved["description"],
            "sequenceLengthBp": len(resolved["sequence"]),
            "sourceLabel": resolved["recordName"] or resolved["sourceLabel"],
            "sequence": resolved["sequence"],
        },
        "backbone": {
            "id": args.backbone,
            "label": BACKBONE_LABELS[args.backbone],
            "frontLengthBp": len(backbone["front"]),
            "backLengthBp": len(backbone["back"]),
        },
        "plasmid": {
            "sequence": plasmid_sequence,
            "lengthBp": len(plasmid_sequence),
        },
        "notes": [
            "Backbone assembly uses the BenchOS toolkit front/back backbone fragments bundled with BenchOS.",
            "NCBI accession input resolves the nucleotide FASTA sequence directly before backbone insertion.",
        ],
        "resultPath": str(result_path),
        "fastaPath": str(fasta_path),
    }

    result_path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    fasta_path.write_text(build_fasta(fasta_header, plasmid_sequence), encoding="utf-8")

    if args.json:
        print(json.dumps(result, indent=2))
        return

    print("Plasmid Creator")
    print("================")
    print(f"Backbone:         {result['inputs']['backboneLabel']}")
    print(f"Input type:       {result['inputs']['inputType']}")
    print(f"Insert length:    {result['source']['sequenceLengthBp']} bp")
    print(f"Plasmid length:   {result['plasmid']['lengthBp']} bp")
    print(f"JSON:             {result_path}")
    print(f"FASTA:            {fasta_path}")


if __name__ == "__main__":
    main()

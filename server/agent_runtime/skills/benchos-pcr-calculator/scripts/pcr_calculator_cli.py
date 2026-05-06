#!/usr/bin/env python3

import argparse
import json
from pathlib import Path


def parse_args():
    parser = argparse.ArgumentParser(description="Run the BenchOS PCR calculator.")
    parser.add_argument("--template-type", choices=["plasmid", "cdna"], required=True)
    parser.add_argument("--plasmid-concentration", type=float)
    parser.add_argument("--master-mix-reactions", type=int, default=0)
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--json", action="store_true")
    return parser.parse_args()


def round1(value: float):
    return round(value + 1e-9, 1)


def main():
    args = parse_args()
    if args.master_mix_reactions < 0:
        raise SystemExit("Master mix reactions must be zero or greater.")
    if args.template_type == "plasmid" and (args.plasmid_concentration is None or args.plasmid_concentration <= 0):
        raise SystemExit("Plasmid concentration is required for plasmid template runs.")

    template_volume = 0.5
    dilution = None

    if args.template_type == "plasmid":
        plasmid_volume = 50 / args.plasmid_concentration
        if plasmid_volume < 0.5:
            plasmid_volume_diluted = (100 * 10) / args.plasmid_concentration
            dilution = {
                "targetConcentrationNgPerUl": 100,
                "finalDilutionVolumeUl": 10,
                "plasmidVolumeUl": round1(plasmid_volume_diluted),
                "waterVolumeUl": round1(10 - plasmid_volume_diluted),
            }
            template_volume = 0.5
        else:
            template_volume = round1(plasmid_volume)

    single_reaction = {
        "bufferUl": 10,
        "dntpMixUl": 1,
        "primerOneUl": 1,
        "primerTwoUl": 1,
        "templateUl": template_volume,
        "polymeraseUl": 0.5,
        "dmsoUl": 3,
        "waterUl": 0,
    }
    fixed_without_water = (
        single_reaction["bufferUl"]
        + single_reaction["dntpMixUl"]
        + single_reaction["primerOneUl"]
        + single_reaction["primerTwoUl"]
        + single_reaction["templateUl"]
        + single_reaction["polymeraseUl"]
        + single_reaction["dmsoUl"]
    )
    single_reaction["waterUl"] = round1(50 - fixed_without_water)

    master_mix = None
    if args.master_mix_reactions > 0:
        multiplier = args.master_mix_reactions + 0.5
        volume_per_reaction = (
            single_reaction["bufferUl"]
            + single_reaction["dntpMixUl"]
            + single_reaction["templateUl"]
            + single_reaction["polymeraseUl"]
            + single_reaction["dmsoUl"]
            + single_reaction["waterUl"]
        )
        master_mix = {
            "reactionCount": args.master_mix_reactions,
            "multiplier": multiplier,
            "volumePerReactionUl": round1(volume_per_reaction),
            "includesTemplate": True,
            "excludesPrimers": True,
            "primerOnePerReactionUl": single_reaction["primerOneUl"],
            "primerTwoPerReactionUl": single_reaction["primerTwoUl"],
            "components": {
                "bufferUl": round1(single_reaction["bufferUl"] * multiplier),
                "dntpMixUl": round1(single_reaction["dntpMixUl"] * multiplier),
                "templateUl": round1(single_reaction["templateUl"] * multiplier),
                "polymeraseUl": round1(single_reaction["polymeraseUl"] * multiplier),
                "dmsoUl": round1(single_reaction["dmsoUl"] * multiplier),
                "waterUl": round1(single_reaction["waterUl"] * multiplier),
            },
        }

    output_dir = Path(args.output_dir).resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    result_path = output_dir / "pcr-calculation.json"
    text_path = output_dir / "pcr-calculation.txt"

    result = {
        "inputs": {
            "templateType": args.template_type,
            "plasmidConcentrationNgPerUl": args.plasmid_concentration if args.template_type == "plasmid" else None,
            "masterMixReactions": args.master_mix_reactions,
        },
        "dilution": dilution,
        "singleReaction": {
            "totalVolumeUl": 50,
            "components": single_reaction,
        },
        "masterMix": master_mix,
        "notes": [
            "This preserves the current BenchOS PCR calculator convention of adding 0.5 extra reactions to the master mix.",
            "The master mix output excludes primers but keeps template DNA, matching the current public calculator behavior.",
        ],
        "resultPath": str(result_path),
        "textPath": str(text_path),
    }

    lines = [
        "PCR Calculator",
        "==============",
        f"Template type:    {result['inputs']['templateType']}",
        f"Template volume:  {single_reaction['templateUl']} uL",
        f"Water:            {single_reaction['waterUl']} uL",
    ]
    if dilution:
        lines.extend(
            [
                "",
                "Dilution",
                f"  Plasmid: {dilution['plasmidVolumeUl']} uL",
                f"  Water:   {dilution['waterVolumeUl']} uL",
            ]
        )
    if master_mix:
        lines.extend(
            [
                "",
                "Master Mix",
                f"  Reactions: {master_mix['reactionCount']} + 0.5 extra",
                f"  Per tube:  {master_mix['volumePerReactionUl']} uL",
            ]
        )

    result_path.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    text_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    if args.json:
        print(json.dumps(result, indent=2))
        return

    print("\n".join(lines))
    print(f"\nJSON: {result_path}")
    print(f"TXT:  {text_path}")


if __name__ == "__main__":
    main()

export type GraFixRotorId =
  | "sw60-ti"
  | "sw55-ti"
  | "sw41-ti"
  | "sw40-ti"
  | "tls-55";
export type GraFixRunStyle = "fast" | "standard" | "slow";

export type GraFixRotorPreset = {
  id: GraFixRotorId;
  label: string;
  description: string;
  maxRpm: number;
  defaultGradientLengthCm: number;
};

export const GRAFIX_ROTOR_PRESETS: GraFixRotorPreset[] = [
  {
    id: "sw60-ti",
    label: "SW60 Ti",
    description: "Small-volume swinging-bucket rotor for compact GraFix runs.",
    maxRpm: 60_000,
    defaultGradientLengthCm: 6,
  },
  {
    id: "sw55-ti",
    label: "SW55 Ti",
    description:
      "Small-volume swinging-bucket rotor suited to rapid comparative runs.",
    maxRpm: 55_000,
    defaultGradientLengthCm: 6.5,
  },
  {
    id: "sw41-ti",
    label: "SW41 Ti",
    description: "Larger swinging-bucket rotor for classic long gradients.",
    maxRpm: 41_000,
    defaultGradientLengthCm: 10.5,
  },
  {
    id: "sw40-ti",
    label: "SW40 Ti",
    description: "Mid-volume rotor for standard GraFix-style separations.",
    maxRpm: 40_000,
    defaultGradientLengthCm: 10,
  },
  {
    id: "tls-55",
    label: "TLS-55",
    description: "Small-volume tabletop rotor for shorter exploratory runs.",
    maxRpm: 55_000,
    defaultGradientLengthCm: 4.2,
  },
];

export function getGraFixRotorPreset(rotorId: GraFixRotorId) {
  return (
    GRAFIX_ROTOR_PRESETS.find((preset) => preset.id === rotorId) ??
    GRAFIX_ROTOR_PRESETS[0]
  );
}

export function parseGraFixMolecularWeightsKDa(rawValues: string[]) {
  const cleaned = rawValues.map((value) => value.trim()).filter(Boolean);
  if (cleaned.length === 0) {
    throw new Error("Enter at least one protein or complex size.");
  }

  const values = cleaned.map((value) => Number(value));
  if (values.some((value) => !Number.isFinite(value) || value <= 0)) {
    throw new Error("Use positive molecular weights in kDa.");
  }

  return values;
}

function estimateSizeBand(weightsKDa: number[]) {
  const maxWeight = Math.max(...weightsKDa);
  if (maxWeight >= 900) return "very-large";
  if (maxWeight >= 450) return "large";
  if (maxWeight >= 180) return "medium";
  return "small";
}

export function buildGraFixSuggestion(input: {
  rotorId: GraFixRotorId;
  molecularWeightsKDa: number[];
  runStyle: GraFixRunStyle;
}) {
  const rotor = getGraFixRotorPreset(input.rotorId);
  const sizeBand = estimateSizeBand(input.molecularWeightsKDa);

  let rotorFraction = 0.72;
  let runTimeHours = 8;
  let gradientStartPercent = 12;
  let gradientEndPercent = 32;
  let gradientLengthCm = rotor.defaultGradientLengthCm;

  if (input.runStyle === "fast") {
    rotorFraction = 0.88;
    runTimeHours = 3;
    gradientStartPercent = 8;
    gradientEndPercent = 24;
    gradientLengthCm = Math.max(4, rotor.defaultGradientLengthCm - 1.5);
  } else if (input.runStyle === "slow") {
    rotorFraction = 0.62;
    runTimeHours = 16;
    gradientStartPercent = 12;
    gradientEndPercent = 36;
    gradientLengthCm = rotor.defaultGradientLengthCm + 0.8;
  }

  if (sizeBand === "small") {
    rotorFraction += 0.03;
    gradientStartPercent = Math.max(5, gradientStartPercent - 2);
    gradientEndPercent -= 2;
  } else if (sizeBand === "large") {
    rotorFraction -= 0.06;
    gradientStartPercent += 2;
    gradientEndPercent += 2;
    gradientLengthCm += 0.8;
  } else if (sizeBand === "very-large") {
    rotorFraction -= 0.1;
    gradientStartPercent += 4;
    gradientEndPercent += 4;
    gradientLengthCm += 1.2;
  }

  const rotorSpeedRpm = Math.min(
    rotor.maxRpm,
    Math.max(10_000, Math.round((rotor.maxRpm * rotorFraction) / 500) * 500),
  );

  return {
    rotorId: rotor.id,
    rotorSpeedRpm,
    runTimeHours,
    gradientStartPercent: Math.round(gradientStartPercent * 10) / 10,
    gradientEndPercent:
      Math.round(Math.max(gradientStartPercent + 4, gradientEndPercent) * 10) /
      10,
    gradientLengthCm: Math.round(Math.max(3.5, gradientLengthCm) * 10) / 10,
    note:
      input.runStyle === "fast"
        ? "Heuristic tuned for shorter 2-4 hour exploratory runs."
        : input.runStyle === "slow"
          ? "Heuristic tuned for slower 16 hour separations with broader resolving power."
          : "Heuristic tuned for a balanced mid-length GraFix run.",
  };
}

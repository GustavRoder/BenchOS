export const NOTEBOOK_DIVIDER_VARIANTS = [
  { value: "capsule", label: "Capsule", description: "Rounded chip with soft side rules." },
  { value: "marginLabel", label: "Margin label", description: "Small left-aligned label with a continuing rule." },
  { value: "hairline", label: "Hairline", description: "Minimal line with a restrained center label." },
  { value: "stamp", label: "Stamp", description: "Compact rectangular tag with logbook energy." },
  { value: "bracket", label: "Bracket", description: "Left label with a bracket tick before the rule." },
  { value: "tab", label: "Tab", description: "Small tab sitting on the divider line." },
  { value: "timeline", label: "Timeline", description: "Date-forward style for chronological entries." },
  { value: "foldMarker", label: "Fold marker", description: "Transition marker with a directional break." },
  { value: "protocolStep", label: "Protocol step", description: "Structured step marker for procedures." }
] as const;

export type NotebookDividerVariant = (typeof NOTEBOOK_DIVIDER_VARIANTS)[number]["value"];

export const DEFAULT_NOTEBOOK_DIVIDER_VARIANT: NotebookDividerVariant = "capsule";

export function normalizeNotebookDividerVariant(value: unknown): NotebookDividerVariant {
  if (value === "subtle") return "capsule";
  if (value === "leftLabel") return "marginLabel";
  if (value === "line") return "hairline";
  return NOTEBOOK_DIVIDER_VARIANTS.some((option) => option.value === value)
    ? (value as NotebookDividerVariant)
    : DEFAULT_NOTEBOOK_DIVIDER_VARIANT;
}

export function parseStoredNotebookDividerVariant(raw: string | null): NotebookDividerVariant {
  return normalizeNotebookDividerVariant(raw);
}

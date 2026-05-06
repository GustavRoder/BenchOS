const WIDGET_TYPE_ALIASES: Record<string, string> = {
  proteinMetadata: "proteinParams",
  proteinParameters: "proteinParams",
  proteinPrepSummary: "resultsSummary"
};

export function normalizeWidgetType(type: string) {
  return WIDGET_TYPE_ALIASES[type] ?? type;
}

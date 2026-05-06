import { getWidgetOption } from "./widgetOptions";
import { normalizeWidgetType } from "../widgetTypes";

export type WidgetInsertPlan =
  | { action: "insert"; registryId?: number }
  | { action: "prompt-registry" };

export function planWidgetInsert(type: string): WidgetInsertPlan {
  const normalizedType = normalizeWidgetType(type);
  const option = getWidgetOption(normalizedType);
  if (!option) {
    return { action: "insert" };
  }

  if (option.requiresRegistry) {
    return { action: "prompt-registry" };
  }

  return { action: "insert" };
}

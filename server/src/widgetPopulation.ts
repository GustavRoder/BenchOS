import type { EncodedProtein } from "./encodedProteins.js";
import type { WidgetInput } from "./widgets.js";

// =============================================================================
// Types
// =============================================================================

type DbLike = {
  get<T = any>(sql: string, ...params: any[]): Promise<T | undefined>;
};

export type RegistryLinkInput = {
  registryId: number;
  linkType: string;
  details?: Record<string, unknown>;
};

export type RegistryItem = {
  id: number;
  name: string;
  kind: string;
  description?: string | null;
  metadata: Record<string, any>;
};

export type RegistryItemWithComputed = RegistryItem & {
  // Computed fields (used for Plasmid)
  targetProteins?: EncodedProtein[];
  targetProteinCount?: number;
  totalTargetMW?: number;
  totalTargetEpsilon?: number;
};

function safeParseJson(value: string) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function isEmptyWidgetValue(value: unknown) {
  if (value === undefined || value === null) return true;
  if (typeof value === "string" && value.trim() === "") return true;
  return false;
}

function getEncodedProteins(item: RegistryItemWithComputed): EncodedProtein[] {
  const proteins = item.metadata?.encodedProteins;
  return Array.isArray(proteins) ? (proteins as EncodedProtein[]) : [];
}

function getTargetProteins(item: RegistryItemWithComputed): EncodedProtein[] {
  const proteins = getEncodedProteins(item);
  return proteins.filter((p) => p?.isTarget === true);
}

function getMainTargetProtein(item: RegistryItemWithComputed): EncodedProtein | undefined {
  const targets = getTargetProteins(item);
  // Prefer a "real" protein over tag/TEV fragments.
  const byLength = targets.find((p) => (Number(p?.sequenceLength) || 0) >= 50);
  return byLength ?? targets[0] ?? getEncodedProteins(item)[0];
}

function getTagProtein(item: RegistryItemWithComputed): EncodedProtein | undefined {
  const targets = getTargetProteins(item);
  const withTag = targets.find((p) => typeof p?.tag === "string" && p.tag.trim());
  if (withTag) return withTag;
  // Fallback: sometimes tag is captured as its own target protein name.
  const byName = targets.find((p) => String(p?.name ?? "").toLowerCase().includes("his"));
  return byName ?? undefined;
}

// =============================================================================
// Tag parameters
// =============================================================================

const TAG_PARAMS: Record<string, { mw: number; epsilon: number }> = {
  His6: { mw: 840, epsilon: 0 },
  His10: { mw: 1400, epsilon: 0 },
  MBP: { mw: 42500, epsilon: 69330 },
  GST: { mw: 26000, epsilon: 44920 },
  SUMO: { mw: 11500, epsilon: 1490 },
  Strep: { mw: 1060, epsilon: 5500 },
  TwinStrep: { mw: 2800, epsilon: 11000 }
};

function normalizeTagName(tag: unknown): string | null {
  if (tag == null) return null;
  const raw = String(tag).trim();
  if (!raw) return null;

  // Exact match first
  if (TAG_PARAMS[raw]) return raw;

  const t = raw.toLowerCase().replace(/\s+/g, "");
  if (t.includes("his10")) return "His10";
  if (t.includes("his6")) return "His6";
  if (t.includes("twinstrep") || t.includes("twin-strep")) return "TwinStrep";
  if (t.includes("strep")) return "Strep";
  if (t.includes("mbp")) return "MBP";
  if (t.includes("gst")) return "GST";
  if (t.includes("sumo")) return "SUMO";

  return null;
}

function lookupTagParams(tag: unknown) {
  const norm = normalizeTagName(tag);
  if (!norm) return null;
  return TAG_PARAMS[norm] ?? null;
}

// =============================================================================
// Field mapping tables
// =============================================================================

export const PLASMID_WIDGET_MAP: Record<string, (item: RegistryItemWithComputed) => any> = {
  // From computed fields
  mw: (item) => item.totalTargetMW,
  molecular_weight: (item) => item.totalTargetMW,
  epsilon: (item) => item.totalTargetEpsilon,
  extinction: (item) => item.totalTargetEpsilon,
  extinction_coefficient: (item) => item.totalTargetEpsilon,
  target_protein_count: (item) => item.targetProteinCount,

  // From target proteins (encodedProteins)
  tag: (item) => getTagProtein(item)?.tag,
  tag_location: (item) => getTagProtein(item)?.tagLocation,

  // Tag lookups (derived)
  tag_mw: (item) => {
    const tag = getTagProtein(item)?.tag ?? getMainTargetProtein(item)?.tag ?? item.metadata?.tag;
    return lookupTagParams(tag)?.mw;
  },
  tag_epsilon: (item) => {
    const tag = getTagProtein(item)?.tag ?? getMainTargetProtein(item)?.tag ?? item.metadata?.tag;
    return lookupTagParams(tag)?.epsilon;
  },

  protein_name: (item) => getMainTargetProtein(item)?.name,
  protein: (item) => getMainTargetProtein(item)?.name,
  pi: (item) => getMainTargetProtein(item)?.pI,
  isoelectric_point: (item) => getMainTargetProtein(item)?.pI,
  sequence_length: (item) => getEncodedProteins(item)[0]?.sequenceLength,
  cleavage_site: (item) => getMainTargetProtein(item)?.cleavageSite,

  // From plasmid metadata
  plasmid_name: (item) => item.name,
  plasmid_id: (item) => item.metadata?.plasmidId,
  backbone: (item) => item.metadata?.backbone,
  resistance: (item) => item.metadata?.resistance,
  insert: (item) => item.metadata?.insert
};

export const PROTEIN_PREP_WIDGET_MAP: Record<string, (item: RegistryItem) => any> = {
  mw: (item) => item.metadata?.molecularWeightDa,
  molecular_weight: (item) => item.metadata?.molecularWeightDa,
  epsilon: (item) => item.metadata?.molarExtinctionCoeff,
  extinction: (item) => item.metadata?.molarExtinctionCoeff,
  extinction_coefficient: (item) => item.metadata?.molarExtinctionCoeff,
  stock_conc_um: (item) => item.metadata?.concentrationUm,
  stock_conc_mgml: (item) => item.metadata?.concentrationMgMl,
  stock_concentration: (item) => item.metadata?.concentrationUm,
  storage_buffer: (item) => item.metadata?.storageBuffer,
  buffer: (item) => item.metadata?.storageBuffer,
  protein_name: (item) => item.name,
  protein: (item) => item.name,
  aliquot_size: (item) => item.metadata?.aliquotSizeUl,
  species: (item) => item.metadata?.species
};

export const EXPRESSION_WIDGET_MAP: Record<string, (item: RegistryItem) => any> = {
  expression_system: (item) => item.metadata?.expressionSystem,
  strain: (item) => item.metadata?.expressionStrain,
  expression_strain: (item) => item.metadata?.expressionStrain,
  harvest_date: (item) => item.metadata?.harvestDate,
  start_date: (item) => item.metadata?.startDate,
  culture_volume: (item) => item.metadata?.totalVolume ?? item.metadata?.totalVolumeL,
  total_volume: (item) => item.metadata?.totalVolume ?? item.metadata?.totalVolumeL,
  media: (item) => item.metadata?.media,
  induction_od: (item) => item.metadata?.odInduction,
  induction_temp: (item) => item.metadata?.temperature
};

// =============================================================================
// Registry -> widget value map
// =============================================================================

export function buildValueMapFromRegistry(items: RegistryItemWithComputed[]): Record<string, any> {
  const valueMap: Record<string, any> = {};

  for (const item of items) {
    let fieldMap: Record<string, (item: any) => any> | undefined;
    switch (item.kind) {
      case "Plasmid":
        fieldMap = PLASMID_WIDGET_MAP;
        break;
      case "Protein preparation":
        fieldMap = PROTEIN_PREP_WIDGET_MAP;
        break;
      case "Expression":
        fieldMap = EXPRESSION_WIDGET_MAP;
        break;
      default:
        fieldMap = undefined;
    }

    if (!fieldMap) continue;

    for (const [widgetKey, extractor] of Object.entries(fieldMap)) {
      const normalizedKey = widgetKey.trim().toLowerCase();
      if (valueMap[normalizedKey] !== undefined) continue;
      let value: any;
      try {
        value = extractor(item);
      } catch {
        continue;
      }
      if (value === undefined || value === null) continue;
      if (typeof value === "string" && value.trim() === "") continue;
      valueMap[normalizedKey] = value;
    }
  }

  return valueMap;
}

async function fetchLinkedItemsWithComputed(links: RegistryLinkInput[], db: DbLike): Promise<RegistryItemWithComputed[]> {
  const items: RegistryItemWithComputed[] = [];

  for (const link of links) {
    const row = await db.get<any>(
      "SELECT id, name, kind, description, metadata_json FROM registry_items WHERE id = ?",
      link.registryId
    );
    if (!row) continue;

    const meta = row.metadata_json ? safeParseJson(row.metadata_json) : {};
    const metadata = meta && typeof meta === "object" ? meta : {};

    const item: RegistryItemWithComputed = {
      id: row.id,
      name: row.name,
      kind: row.kind,
      description: row.description ?? null,
      metadata
    };

    if (item.kind === "Plasmid") {
      const proteins = getEncodedProteins(item);
      const targets = proteins.filter((p) => p?.isTarget === true);
      item.targetProteins = targets;
      item.targetProteinCount = targets.length;
      const totalMw = targets.reduce((sum, p) => sum + (Number(p?.molecularWeightDa) || 0), 0);
      const totalEps = targets.reduce((sum, p) => sum + (Number(p?.molarExtinctionCoeff) || 0), 0);
      // Match expected UI semantics (Da and ε280 are typically shown as integers)
      item.totalTargetMW = Number.isFinite(totalMw) ? Math.round(totalMw) : undefined;
      item.totalTargetEpsilon = Number.isFinite(totalEps) ? Math.round(totalEps) : undefined;
    }

    items.push(item);
  }

  return items;
}

// =============================================================================
// Public API
// =============================================================================

/**
 * Auto-populate template formField widgets from linked registry items.
 * - Only fills empty widgets (does not overwrite user-entered values)
 * - First match wins (links processed in order)
 */
export async function autoPopulateWidgets(
  widgets: WidgetInput[],
  registryLinks: RegistryLinkInput[],
  db: DbLike
): Promise<WidgetInput[]> {
  if (!Array.isArray(widgets) || widgets.length === 0) return widgets;

  let populated: WidgetInput[] = widgets;

  // 1) Populate from linked registry items (if any)
  if (Array.isArray(registryLinks) && registryLinks.length > 0) {
    const linkedItems = await fetchLinkedItemsWithComputed(registryLinks, db);
    if (linkedItems.length > 0) {
      const valueMap = buildValueMapFromRegistry(linkedItems);
      populated = populated.map((widget) => {
        if (!widget || widget.type !== "formField") return widget;

        const keyNorm = String(widget.key ?? "").trim().toLowerCase();
        if (!keyNorm) return widget;

        const currentValue = (widget.measurements as any)?.value;
        if (!isEmptyWidgetValue(currentValue)) return widget;

        const mappedValue = valueMap[keyNorm];
        if (mappedValue === undefined || mappedValue === null) return widget;

        return {
          ...widget,
          measurements: {
            ...(widget.measurements ?? {}),
            value: mappedValue
          }
        };
      });
    }
  }

  // 2) Populate tag_mw / tag_epsilon based on the current tag widget value
  const tagWidget = populated.find(
    (w) => w?.type === "formField" && String(w.key ?? "").trim().toLowerCase() === "tag"
  );
  const tagRaw = (tagWidget?.measurements as any)?.value ?? (tagWidget?.measurements as any)?.defaultValue;

  let tagParams = lookupTagParams(tagRaw);
  if (!tagParams && typeof tagRaw === "string") {
    const t = tagRaw.trim().toLowerCase();
    if (t === "none" || t === "no tag" || t === "notag") tagParams = { mw: 0, epsilon: 0 };
  }

  if (tagParams) {
    populated = populated.map((widget) => {
      if (!widget || widget.type !== "formField") return widget;

      const keyNorm = String(widget.key ?? "").trim().toLowerCase();
      if (keyNorm !== "tag_mw" && keyNorm !== "tag_epsilon") return widget;

      const currentValue = (widget.measurements as any)?.value;
      if (!isEmptyWidgetValue(currentValue)) return widget;

      const nextValue = keyNorm === "tag_mw" ? tagParams!.mw : tagParams!.epsilon;
      return {
        ...widget,
        measurements: {
          ...(widget.measurements ?? {}),
          value: nextValue
        }
      };
    });
  }

  return populated;
}

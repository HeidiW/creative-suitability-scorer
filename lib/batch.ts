import { AdvertiserContext, ScoreResult } from "./types";
import { ParsedCsv } from "./csv";

/**
 * Turns a parsed CSV into scoreable batch items and turns finished items back
 * into CSV rows. Pure functions, no React, no network.
 *
 * CSV contract:
 * - One row per creative. An image URL column is required.
 * - Advertiser-context columns are optional. A row's value overrides the
 *   defaults from the on-screen form; a blank or unrecognised value falls
 *   back to the default (and records a warning).
 * - Any other columns are passed through untouched to the results CSV so
 *   rows can be joined back to the source sheet.
 */

export const MAX_BATCH_ROWS = 200;

type ContextKey = keyof AdvertiserContext;

const IMAGE_URL_HEADERS = ["image_url", "imageurl", "image", "url", "creative_url", "creativeurl", "image_link"];

const CONTEXT_HEADERS: Record<ContextKey, string[]> = {
  advertiserName: ["advertiser_name", "advertisername", "advertiser", "brand", "brand_name"],
  industry: ["industry", "category", "product_category", "vertical"],
  campaignObjective: ["campaign_objective", "campaignobjective", "objective"],
  creativeStyle: ["creative_style", "creativestyle", "style"],
  hasTikTokPixel: ["has_tiktok_pixel", "hastiktokpixel", "tiktok_pixel", "pixel", "pixel_installed"],
  hasProductCatalog: ["has_product_catalog", "hasproductcatalog", "product_catalog", "catalog", "catalog_feed"],
  activeSKUs: ["active_skus", "activeskus", "skus", "sku_count", "num_skus"],
  runningSmartPlus: ["running_smart_plus", "runningsmartplus", "smart_plus", "smartplus"],
};

/** Canonical output header for each context field. */
export const CONTEXT_OUTPUT_HEADERS: Record<ContextKey, string> = {
  advertiserName: "advertiser_name",
  industry: "industry",
  campaignObjective: "campaign_objective",
  creativeStyle: "creative_style",
  hasTikTokPixel: "has_tiktok_pixel",
  hasProductCatalog: "has_product_catalog",
  activeSKUs: "active_skus",
  runningSmartPlus: "running_smart_plus",
};

type EnumKey = Exclude<ContextKey, "advertiserName" | "industry">;

const ENUM_VALUES: { [K in EnumKey]: readonly AdvertiserContext[K][] } = {
  campaignObjective: ["Awareness", "Consideration", "Conversion"],
  creativeStyle: ["UGC", "Studio-produced", "Influencer", "Static graphic", "Mixed"],
  hasTikTokPixel: ["Yes", "No", "Unsure"],
  hasProductCatalog: ["Yes", "No", "In progress"],
  activeSKUs: ["<10", "10–100", "100–1000", "1000+"],
  runningSmartPlus: ["Yes", "No"],
};

const YES_WORDS = new Set(["yes", "y", "true", "1", "installed", "active"]);
const NO_WORDS = new Set(["no", "n", "false", "0", "none"]);

export const DIMENSION_KEYS = [
  "vertical_format_fit",
  "hook_strength",
  "native_feel",
  "sound_on_viability",
  "text_overlay_quality",
  "human_presence",
  "cta_clarity",
] as const;

export type BatchStatus = "pending" | "running" | "done" | "error" | "skipped";

export interface BatchItem {
  /** 1-based data row number (header excluded), for messages and the output CSV. */
  row: number;
  imageUrl: string;
  context: AdvertiserContext;
  /** Source columns not consumed by the scorer; copied to the output. */
  passthrough: Record<string, string>;
  warnings: string[];
  /** Set when the row cannot be scored at all (e.g. bad URL). */
  invalid?: string;
  status: BatchStatus;
  result?: ScoreResult;
  error?: string;
}

export interface ColumnMapping {
  imageHeader: string | null;
  contextHeaders: Partial<Record<ContextKey, string>>;
  passthroughHeaders: string[];
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function normalizeEnum(v: string): string {
  return v.toLowerCase().replace(/[^a-z0-9<+]/g, "");
}

export function mapColumns(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = { imageHeader: null, contextHeaders: {}, passthroughHeaders: [] };
  const used = new Set<string>();

  for (const header of headers) {
    const norm = normalizeHeader(header);
    if (!mapping.imageHeader && IMAGE_URL_HEADERS.includes(norm)) {
      mapping.imageHeader = header;
      used.add(header);
      continue;
    }
    for (const key of Object.keys(CONTEXT_HEADERS) as ContextKey[]) {
      if (!mapping.contextHeaders[key] && CONTEXT_HEADERS[key].includes(norm)) {
        mapping.contextHeaders[key] = header;
        used.add(header);
        break;
      }
    }
  }

  mapping.passthroughHeaders = headers.filter((h) => h !== "" && !used.has(h));
  return mapping;
}

function matchEnum<K extends EnumKey>(key: K, raw: string): AdvertiserContext[K] | null {
  const norm = normalizeEnum(raw);
  if (!norm) return null;
  for (const allowed of ENUM_VALUES[key]) {
    if (normalizeEnum(allowed) === norm) return allowed;
  }
  // Friendly booleans for the Yes/No style fields.
  if (key === "hasTikTokPixel" || key === "hasProductCatalog" || key === "runningSmartPlus") {
    if (YES_WORDS.has(norm)) return "Yes" as AdvertiserContext[K];
    if (NO_WORDS.has(norm)) return "No" as AdvertiserContext[K];
  }
  return null;
}

function setEnum<K extends EnumKey>(ctx: AdvertiserContext, key: K, value: AdvertiserContext[K]) {
  ctx[key] = value;
}

function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export interface BuildResult {
  items: BatchItem[];
  mapping: ColumnMapping;
  /** Fatal problem with the file as a whole, if any. */
  fileError?: string;
}

export function buildBatchItems(parsed: ParsedCsv, defaults: AdvertiserContext): BuildResult {
  const mapping = mapColumns(parsed.headers);

  if (parsed.headers.length === 0 || parsed.rows.length === 0) {
    return { items: [], mapping, fileError: "The CSV has no data rows." };
  }
  if (!mapping.imageHeader) {
    return {
      items: [],
      mapping,
      fileError: `No image URL column found. Add a column named "image_url" (found: ${parsed.headers.join(", ")}).`,
    };
  }
  if (parsed.rows.length > MAX_BATCH_ROWS) {
    return {
      items: [],
      mapping,
      fileError: `This file has ${parsed.rows.length} rows. The limit is ${MAX_BATCH_ROWS} per batch; split it and run in parts.`,
    };
  }

  const items: BatchItem[] = parsed.rows.map((row, idx) => {
    const warnings: string[] = [];
    const context: AdvertiserContext = { ...defaults };

    for (const key of Object.keys(CONTEXT_HEADERS) as ContextKey[]) {
      const header = mapping.contextHeaders[key];
      if (!header) continue;
      const raw = row[header] ?? "";
      if (!raw) continue;

      if (key === "advertiserName" || key === "industry") {
        context[key] = raw;
      } else {
        const matched = matchEnum(key, raw);
        if (matched) {
          setEnum(context, key, matched);
        } else {
          warnings.push(`${header}: "${raw}" not recognised, using default "${defaults[key]}"`);
        }
      }
    }

    const imageUrl = (row[mapping.imageHeader!] ?? "").trim();
    const invalid = !imageUrl
      ? "Missing image URL"
      : !isHttpUrl(imageUrl)
      ? "Image URL must start with http:// or https://"
      : undefined;

    if (!context.advertiserName.trim()) warnings.push("No advertiser name (row or default)");
    if (!context.industry.trim()) warnings.push("No industry (row or default)");

    const passthrough: Record<string, string> = {};
    for (const h of mapping.passthroughHeaders) passthrough[h] = row[h] ?? "";

    return {
      row: idx + 1,
      imageUrl,
      context,
      passthrough,
      warnings,
      invalid,
      status: invalid ? "skipped" : "pending",
    };
  });

  return { items, mapping };
}

export function resultsToCsv(items: BatchItem[], mapping: ColumnMapping): {
  columns: string[];
  rows: Record<string, unknown>[];
} {
  const contextKeys = Object.keys(CONTEXT_OUTPUT_HEADERS) as ContextKey[];

  const columns = [
    "row",
    ...mapping.passthroughHeaders,
    "image_url",
    ...contextKeys.map((k) => CONTEXT_OUTPUT_HEADERS[k]),
    "status",
    "overall_creative_score",
    "recommendation",
    ...DIMENSION_KEYS.flatMap((d) => [`${d}_score`, `${d}_reasoning`]),
    "signal_catalog_score",
    "signal_reasoning",
    "top_strength_1",
    "top_strength_2",
    "top_improvement_1",
    "top_improvement_2",
    "error",
  ];

  const rows = items.map((item) => {
    const out: Record<string, unknown> = { row: item.row, ...item.passthrough, image_url: item.imageUrl };
    for (const k of contextKeys) out[CONTEXT_OUTPUT_HEADERS[k]] = item.context[k];
    out.status = item.status;

    const r = item.result;
    if (r) {
      out.overall_creative_score = r.overall_creative_score;
      out.recommendation = r.recommendation;
      for (const d of DIMENSION_KEYS) {
        out[`${d}_score`] = r.dimensions?.[d]?.score;
        out[`${d}_reasoning`] = r.dimensions?.[d]?.reasoning;
      }
      out.signal_catalog_score = r.signal_catalog_score;
      out.signal_reasoning = r.signal_reasoning;
      out.top_strength_1 = r.top_strengths?.[0];
      out.top_strength_2 = r.top_strengths?.[1];
      out.top_improvement_1 = r.top_improvements?.[0];
      out.top_improvement_2 = r.top_improvements?.[1];
    }
    out.error = item.error ?? item.invalid ?? "";
    return out;
  });

  return { columns, rows };
}

export const BATCH_TEMPLATE_CSV = [
  "creative_id,image_url,advertiser_name,industry,campaign_objective,creative_style,has_tiktok_pixel,has_product_catalog,active_skus,running_smart_plus",
  "CR-001,https://example.com/creatives/spring-ugc.jpg,Acme Skincare,Beauty,Conversion,UGC,Yes,Yes,100-1000,No",
  "CR-002,https://example.com/creatives/studio-hero.png,,,,Studio-produced,,,,",
  "",
].join("\r\n");

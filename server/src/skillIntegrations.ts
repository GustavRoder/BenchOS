import crypto from "node:crypto";
import net from "node:net";

export class IntegrationError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "IntegrationError";
    this.statusCode = statusCode;
  }
}

function firstNonEmpty(...values: Array<string | undefined | null>) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return "";
}

async function fetchJsonWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 15_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let data: unknown = null;
    if (text.trim()) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    return { response, data };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchBufferWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 30_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const arrayBuffer = await response.arrayBuffer();
    return { response, data: Buffer.from(arrayBuffer) };
  } finally {
    clearTimeout(timer);
  }
}

function errorMessageFromPayload(payload: unknown, fallback: string) {
  if (payload && typeof payload === "object") {
    const source = payload as Record<string, unknown>;
    const direct = firstNonEmpty(
      typeof source.message === "string" ? source.message : "",
      typeof source.error === "string" ? source.error : "",
      typeof source.detail === "string" ? source.detail : ""
    );
    if (direct) return direct;
  }
  if (typeof payload === "string" && payload.trim()) return payload.trim();
  return fallback;
}

type NotionBlock = {
  id: string;
  type: string;
  has_children?: boolean;
  [key: string]: unknown;
};

const NOTION_API_VERSION = "2022-06-28";
const NOTION_BASE_URL = "https://api.notion.com/v1";

function notionToken() {
  const token = firstNonEmpty(process.env.NOTION_TOKEN, process.env.NOTION_API_KEY);
  if (!token) {
    throw new IntegrationError("NOTION_TOKEN is not configured.", 503);
  }
  return token;
}

async function notionRequest(endpoint: string, init: RequestInit = {}) {
  const { response, data } = await fetchJsonWithTimeout(`${NOTION_BASE_URL}${endpoint}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${notionToken()}`,
      "Notion-Version": NOTION_API_VERSION,
      "Content-Type": "application/json",
      ...(init.headers ?? {})
    }
  });
  if (!response.ok) {
    throw new IntegrationError(errorMessageFromPayload(data, `Notion request failed (${response.status}).`), response.status);
  }
  return data;
}

async function notionReadChildren(blockId: string, depth: number): Promise<NotionBlock[]> {
  const payload = (await notionRequest(`/blocks/${encodeURIComponent(blockId)}/children?page_size=100`)) as {
    results?: NotionBlock[];
  };
  const blocks = Array.isArray(payload.results) ? payload.results : [];
  if (depth <= 1) {
    return blocks;
  }
  return Promise.all(
    blocks.map(async (block) => {
      if (!block.has_children || !block.id) return block;
      return {
        ...block,
        children: await notionReadChildren(block.id, depth - 1)
      };
    })
  );
}

export async function notionSearch(query: string, options?: { type?: "page" | "database"; limit?: number }) {
  const payload: Record<string, unknown> = {
    query: query.trim(),
    page_size: Math.max(1, Math.min(options?.limit ?? 20, 100))
  };
  if (options?.type) {
    payload.filter = { property: "object", value: options.type };
  }
  return notionRequest("/search", { method: "POST", body: JSON.stringify(payload) });
}

export async function notionGetPage(pageId: string) {
  return notionRequest(`/pages/${encodeURIComponent(pageId.trim())}`);
}

export async function notionReadPage(pageId: string, depth = 3) {
  return {
    page: await notionGetPage(pageId),
    blocks: await notionReadChildren(pageId.trim(), Math.max(1, Math.min(depth, 10)))
  };
}

export async function notionListDatabases() {
  return notionRequest("/search", {
    method: "POST",
    body: JSON.stringify({
      page_size: 100,
      filter: { property: "object", value: "database" }
    })
  });
}

export async function notionGetDatabase(databaseId: string) {
  return notionRequest(`/databases/${encodeURIComponent(databaseId.trim())}`);
}

export async function notionQueryDatabase(
  databaseId: string,
  options?: { filter?: unknown; sorts?: unknown; limit?: number; startCursor?: string }
) {
  const payload: Record<string, unknown> = {
    page_size: Math.max(1, Math.min(options?.limit ?? 20, 100))
  };
  if (options?.filter !== undefined) payload.filter = options.filter;
  if (options?.sorts !== undefined) payload.sorts = options.sorts;
  if (typeof options?.startCursor === "string" && options.startCursor.trim()) {
    payload.start_cursor = options.startCursor.trim();
  }
  return notionRequest(`/databases/${encodeURIComponent(databaseId.trim())}/query`, {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

type PlasmidsaurusTokenCache = {
  token: string;
  expiresAt: number;
};

let plasmidsaurusTokenCache: PlasmidsaurusTokenCache | null = null;

function plasmidsaurusConfig() {
  const clientId = firstNonEmpty(process.env.PLASMIDSAURUS_CLIENT_ID);
  const clientSecret = firstNonEmpty(process.env.PLASMIDSAURUS_CLIENT_SECRET);
  const baseUrl = firstNonEmpty(process.env.PLASMIDSAURUS_BASE_URL, "https://plasmidsaurus.com");
  if (!clientId || !clientSecret) {
    throw new IntegrationError("Plasmidsaurus credentials are not configured.", 503);
  }
  return { clientId, clientSecret, baseUrl: baseUrl.replace(/\/+$/, "") };
}

async function plasmidsaurusAccessToken() {
  const now = Date.now();
  if (plasmidsaurusTokenCache && plasmidsaurusTokenCache.expiresAt > now + 30_000) {
    return plasmidsaurusTokenCache.token;
  }

  const { clientId, clientSecret, baseUrl } = plasmidsaurusConfig();
  const body = new URLSearchParams({ grant_type: "client_credentials", scope: "item:read" });
  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const { response, data } = await fetchJsonWithTimeout(`${baseUrl}/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: body.toString()
  });
  if (!response.ok || !data || typeof data !== "object") {
    throw new IntegrationError(errorMessageFromPayload(data, "Unable to authenticate with Plasmidsaurus."), response.status || 502);
  }

  const payload = data as Record<string, unknown>;
  const token = typeof payload.access_token === "string" ? payload.access_token : "";
  const expiresIn = typeof payload.expires_in === "number" ? payload.expires_in : 3600;
  if (!token) {
    throw new IntegrationError("Plasmidsaurus token response was missing access_token.", 502);
  }
  plasmidsaurusTokenCache = {
    token,
    expiresAt: now + expiresIn * 1000
  };
  return token;
}

async function plasmidsaurusRequest(pathname: string) {
  const { baseUrl } = plasmidsaurusConfig();
  const token = await plasmidsaurusAccessToken();
  const { response, data } = await fetchJsonWithTimeout(`${baseUrl}${pathname}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!response.ok) {
    throw new IntegrationError(errorMessageFromPayload(data, `Plasmidsaurus request failed (${response.status}).`), response.status);
  }
  return data;
}

export async function plasmidsaurusListItems(options?: { includeShared?: boolean; status?: string }) {
  const includeShared = options?.includeShared !== false;
  const primary = await plasmidsaurusRequest("/api/items");
  const items = Array.isArray(primary) ? [...primary] : [];
  if (includeShared) {
    const shared = await plasmidsaurusRequest("/api/items?shared=true");
    if (Array.isArray(shared)) items.push(...shared);
  }

  const seen = new Set<string>();
  const deduped = items.filter((item) => {
    if (!item || typeof item !== "object") return false;
    const code = firstNonEmpty(typeof (item as Record<string, unknown>).code === "string" ? (item as Record<string, unknown>).code as string : "");
    if (!code || seen.has(code)) return false;
    seen.add(code);
    return true;
  });

  if (!options?.status) return deduped;
  const wanted = options.status.trim().toLowerCase();
  return deduped.filter((item) => String((item as Record<string, unknown>).status ?? "").trim().toLowerCase() === wanted);
}

export async function plasmidsaurusGetItem(itemCode: string) {
  return plasmidsaurusRequest(`/api/item/${encodeURIComponent(itemCode.trim())}`);
}

export async function plasmidsaurusGetDownloadLinks(itemCode: string) {
  const [results, reads] = await Promise.allSettled([
    plasmidsaurusRequest(`/api/item/${encodeURIComponent(itemCode.trim())}/results`),
    plasmidsaurusRequest(`/api/item/${encodeURIComponent(itemCode.trim())}/reads`)
  ]);
  return {
    results:
      results.status === "fulfilled" && results.value && typeof results.value === "object"
        ? results.value
        : null,
    reads:
      reads.status === "fulfilled" && reads.value && typeof reads.value === "object"
        ? reads.value
        : null
  };
}

export async function downloadExternalFile(url: string) {
  const { response, data } = await fetchBufferWithTimeout(url, {}, 60_000);
  if (!response.ok) {
    throw new IntegrationError(`Download failed (${response.status}).`, response.status);
  }
  return {
    content: data,
    contentType: response.headers.get("content-type") || "application/octet-stream"
  };
}

type QuartzyConfig = {
  token: string;
  baseUrl: string;
  defaultLabId: string;
  defaultOrganizationId: string;
};

function quartzyConfig(): QuartzyConfig {
  const token = firstNonEmpty(process.env.QUARTZY_KEY, process.env.QUARTZY_TOKEN);
  if (!token) {
    throw new IntegrationError("QUARTZY_KEY is not configured.", 503);
  }
  return {
    token,
    baseUrl: firstNonEmpty(process.env.QUARTZY_BASE_URL, "https://api.quartzy.com").replace(/\/+$/, ""),
    defaultLabId: firstNonEmpty(process.env.QUARTZY_LAB_ID),
    defaultOrganizationId: firstNonEmpty(process.env.QUARTZY_ORGANIZATION_ID)
  };
}

async function quartzyRequest(
  method: string,
  pathname: string,
  options?: { query?: URLSearchParams; body?: unknown }
) {
  const config = quartzyConfig();
  const url = `${config.baseUrl}${pathname}${options?.query && options.query.size > 0 ? `?${options.query.toString()}` : ""}`;
  const body = options?.body === undefined ? undefined : JSON.stringify(options.body);
  const { response, data } = await fetchJsonWithTimeout(url, {
    method,
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json"
    },
    body
  });
  if (!response.ok) {
    throw new IntegrationError(errorMessageFromPayload(data, `Quartzy request failed (${response.status}).`), response.status);
  }
  return data;
}

export async function quartzyHealth() {
  return quartzyRequest("GET", "/healthz");
}

export async function quartzyUser() {
  return quartzyRequest("GET", "/user");
}

export async function quartzyLabs(options?: { organizationId?: string; page?: number }) {
  const config = quartzyConfig();
  const query = new URLSearchParams();
  const organizationId = firstNonEmpty(options?.organizationId, config.defaultOrganizationId);
  if (organizationId) query.set("organization_id", organizationId);
  if (options?.page && options.page > 0) query.set("page", String(options.page));
  return quartzyRequest("GET", "/labs", { query });
}

export async function quartzyLab(id: string) {
  return quartzyRequest("GET", `/labs/${encodeURIComponent(id.trim())}`);
}

export async function quartzyInventory(options?: { labId?: string; page?: number }) {
  const config = quartzyConfig();
  const query = new URLSearchParams();
  const labId = firstNonEmpty(options?.labId, config.defaultLabId);
  if (labId) query.set("lab_id", labId);
  if (options?.page && options.page > 0) query.set("page", String(options.page));
  return quartzyRequest("GET", "/inventory-items", { query });
}

export async function quartzyInventoryItem(id: string) {
  return quartzyRequest("GET", `/inventory-items/${encodeURIComponent(id.trim())}`);
}

export async function quartzyUpdateInventoryItem(id: string, quantity: string) {
  return quartzyRequest("PUT", `/inventory-items/${encodeURIComponent(id.trim())}`, {
    body: { quantity }
  });
}

export async function quartzyOrderRequests(options?: {
  labId?: string;
  page?: number;
  created?: boolean;
  status?: string;
}) {
  const config = quartzyConfig();
  const query = new URLSearchParams();
  const labId = firstNonEmpty(options?.labId, config.defaultLabId);
  if (labId) query.set("lab_id", labId);
  if (options?.page && options.page > 0) query.set("page", String(options.page));
  const statuses = options?.created
    ? ["PENDING"]
    : firstNonEmpty(options?.status)
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean);
  for (const status of statuses) {
    query.append("status[]", status);
  }
  return quartzyRequest("GET", "/order-requests", { query });
}

export async function quartzyOrderRequest(id: string) {
  return quartzyRequest("GET", `/order-requests/${encodeURIComponent(id.trim())}`);
}

export async function quartzyCreateOrderRequest(input: Record<string, unknown>) {
  const config = quartzyConfig();
  return quartzyRequest("POST", "/order-requests", {
    body: {
      ...input,
      lab_id:
        typeof input.lab_id === "string" && input.lab_id.trim()
          ? input.lab_id.trim()
          : config.defaultLabId
    }
  });
}

export async function quartzyUpdateOrderRequest(id: string, status: string) {
  return quartzyRequest("PUT", `/order-requests/${encodeURIComponent(id.trim())}`, {
    body: { status }
  });
}

export async function quartzyTypes(options?: { labId?: string; name?: string; page?: number }) {
  const config = quartzyConfig();
  const query = new URLSearchParams();
  const labId = firstNonEmpty(options?.labId, config.defaultLabId);
  if (labId) query.set("lab_id", labId);
  if (options?.name) query.set("name", options.name.trim());
  if (options?.page && options.page > 0) query.set("page", String(options.page));
  return quartzyRequest("GET", "/types", { query });
}

export function stableDigest(input: string) {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function fetchTextFromNcbiProtein(accession: string) {
  return fetch(`${"https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi"}?db=protein&id=${encodeURIComponent(accession)}&rettype=fasta&retmode=text`, {
    headers: { "User-Agent": "BenchOS/1.0" }
  });
}

function parseFasta(text: string) {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length === 0 || !lines[0].startsWith(">")) {
    throw new IntegrationError("NCBI did not return a FASTA record.", 502);
  }
  const header = lines[0].slice(1).trim();
  const sequence = lines.slice(1).join("").replace(/\s+/g, "").toUpperCase();
  return { header, sequence };
}

function inferIdtOrganism(input: string) {
  const normalized = input.trim().toLowerCase();
  const map: Record<string, string> = {
    insect: "Spodoptera frugiperda",
    sf9: "Spodoptera frugiperda",
    sf21: "Spodoptera frugiperda",
    hi5: "Trichoplusia ni",
    trichoplusia: "Trichoplusia ni",
    ecoli: "Escherichia coli K12",
    "e.coli": "Escherichia coli K12",
    bacteria: "Escherichia coli K12",
    human: "Homo sapiens (human)",
    mammalian: "Homo sapiens (human)",
    hek: "Homo sapiens (human)",
    cho: "Cricetulus griseus (hamster)",
    yeast: "Saccharomyces cerevisiae",
    pichia: "Pichia pastoris",
  };
  return map[normalized] ?? input.trim();
}

function inferOrganismFromVector(vector: string) {
  const normalized = vector.trim().toLowerCase();
  if (normalized.includes("438")) return "insect";
  if (normalized.includes("1-")) return "ecoli";
  if (normalized.includes("pvex")) return "human";
  return "";
}

function inferSequenceType(sequence: string) {
  return /^[ACGTUN\s]+$/i.test(sequence) ? "dna" : "aminoAcid";
}

async function idtAccessToken() {
  const clientId = firstNonEmpty(process.env.IDT_CLIENT_ID);
  const clientSecret = firstNonEmpty(process.env.IDT_CLIENT_SECRET);
  const username = firstNonEmpty(process.env.IDT_USERNAME);
  const password = firstNonEmpty(process.env.IDT_PASSWORD);
  if (!clientId || !clientSecret || !username || !password) {
    throw new IntegrationError("IDT credentials are not fully configured.", 503);
  }
  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const body = new URLSearchParams({
    grant_type: "password",
    scope: "test",
    username,
    password
  });
  const { response, data } = await fetchJsonWithTimeout("https://www.idtdna.com/Identityserver/connect/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: body.toString()
  });
  if (!response.ok || !data || typeof data !== "object" || typeof (data as Record<string, unknown>).access_token !== "string") {
    throw new IntegrationError(errorMessageFromPayload(data, "Unable to authenticate with IDT."), response.status || 502);
  }
  return (data as Record<string, unknown>).access_token as string;
}

export async function codonOptimize(input: {
  sequence?: string;
  accession?: string;
  residues?: string;
  name?: string;
  organism?: string;
  vector?: string;
}) {
  let sequence = firstNonEmpty(input.sequence).replace(/\s+/g, "").toUpperCase();
  let name = firstNonEmpty(input.name, "Query");
  if (!sequence) {
    const accession = firstNonEmpty(input.accession);
    if (!accession) {
      throw new IntegrationError("Provide a sequence or accession.", 400);
    }
    const response = await fetchTextFromNcbiProtein(accession);
    if (!response.ok) {
      throw new IntegrationError(`NCBI fetch failed (${response.status}).`, response.status);
    }
    const parsed = parseFasta(await response.text());
    sequence = parsed.sequence;
    name = firstNonEmpty(input.name, parsed.header.split(/\s+/)[0], accession);
  }
  if (firstNonEmpty(input.residues)) {
    const match = firstNonEmpty(input.residues).replace(/\s+/g, "").match(/^(\d+)-(\d+)$/);
    if (!match) throw new IntegrationError("Residue range must look like 1-300.", 400);
    const start = Number(match[1]);
    const end = Number(match[2]);
    sequence = sequence.slice(start - 1, end);
    name = `${name}_${match[1]}_${match[2]}`;
  }

  const organismKey = firstNonEmpty(input.organism, inferOrganismFromVector(firstNonEmpty(input.vector)));
  if (!organismKey) {
    throw new IntegrationError("Provide an organism or a vector that implies one.", 400);
  }
  const token = await idtAccessToken();
  const organism = inferIdtOrganism(organismKey);
  const payload = {
    organism,
    sequenceType: inferSequenceType(sequence),
    productType: "gene",
    optimizationItems: [{ Name: name, Sequence: sequence }]
  };
  const { response, data } = await fetchJsonWithTimeout("https://www.idtdna.com/restapi/v1/CodonOpt/Optimize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  }, 60_000);
  if (!response.ok || !Array.isArray(data) || !data[0] || typeof data[0] !== "object") {
    throw new IntegrationError(errorMessageFromPayload(data, "IDT codon optimization failed."), response.status || 502);
  }
  const item = data[0] as Record<string, any>;
  const opt = (item.OptResult ?? {}) as Record<string, any>;
  const optimizedDna = typeof opt.FullSequence === "string" ? opt.FullSequence : "";
  const gcCount = optimizedDna.split("").filter((base) => base === "G" || base === "C").length;
  return {
    name,
    organism,
    inputSequence: sequence,
    inputLength: sequence.length,
    optimizedDna,
    optimizedLength: optimizedDna.length,
    gcContent: optimizedDna ? (gcCount / optimizedDna.length) * 100 : 0,
    complexityScore: opt.ComplexityScore ?? null,
    complexitySummary: opt.ComplexitySummary ?? "",
    restrictionSites: opt.RestrictionSites ?? ""
  };
}

type TwistClientConfig = {
  baseUrl: string;
  email: string;
  token: string;
};

function twistConfig() {
  const email = firstNonEmpty(process.env.TWIST_USER_EMAIL);
  const token = firstNonEmpty(process.env.TWIST_API_TOKEN);
  const baseUrl = firstNonEmpty(process.env.TWIST_API_BASE_URL, "https://twist-api.twistdna.com");
  if (!email || !token) {
    throw new IntegrationError("Twist credentials are not configured.", 503);
  }
  return { email, token, baseUrl: baseUrl.replace(/\/+$/, "") };
}

async function twistRequest(config: TwistClientConfig, method: string, pathname: string, body?: unknown) {
  const { response, data } = await fetchJsonWithTimeout(`${config.baseUrl}${pathname}`, {
    method,
    headers: {
      "X-End-User-Token": config.token,
      Accept: "application/json",
      ...(body === undefined ? {} : { "Content-Type": "application/json" })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  }, 60_000);
  if (!response.ok) {
    throw new IntegrationError(errorMessageFromPayload(data, `Twist request failed (${response.status}).`), response.status);
  }
  return data;
}

function normalizeDnaSequence(sequence: string) {
  const clean = sequence
    .split(/\r?\n/)
    .filter((line) => line.trim() && !line.startsWith(">") && !line.startsWith(";"))
    .join("")
    .replace(/\s+/g, "")
    .toUpperCase();
  if (!clean) throw new IntegrationError("DNA sequence is empty.", 400);
  if (/[^ACGTN]/.test(clean)) throw new IntegrationError("DNA sequence contains invalid bases.", 400);
  return clean;
}

async function twistWaitForScoring(config: TwistClientConfig, constructId: string, timeoutMs = 10 * 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const payload = await twistRequest(
      config,
      "GET",
      `/v1/users/${encodeURIComponent(config.email)}/constructs/describe/?id__in=${encodeURIComponent(constructId)}&scored=true`
    );
    const items = Array.isArray(payload) ? payload : [];
    const item = items[0] as Record<string, any> | undefined;
    if (item?.scored) {
      const issues = Array.isArray(item?.score_data?.issues) ? item.score_data.issues : [];
      if (issues.length > 0) {
        throw new IntegrationError(`Twist scoring returned issues: ${JSON.stringify(issues)}`, 400);
      }
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 15_000));
  }
  throw new IntegrationError("Twist scoring timeout exceeded.", 504);
}

async function twistWaitForQuote(config: TwistClientConfig, quoteId: string, timeoutMs = 10 * 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const payload = await twistRequest(config, "GET", `/v1/users/${encodeURIComponent(config.email)}/quotes/${encodeURIComponent(quoteId)}/`);
    const status = typeof (payload as Record<string, any>)?.status_info?.status === "string"
      ? (payload as Record<string, any>).status_info.status
      : "";
    if (status === "SUCCESS") return payload;
    if (status === "FAILED") throw new IntegrationError("Twist quote failed.", 400);
    await new Promise((resolve) => setTimeout(resolve, 15_000));
  }
  throw new IntegrationError("Twist quote timeout exceeded.", 504);
}

export async function twistListVectors() {
  const config = twistConfig();
  return twistRequest(config, "GET", `/v1/users/${encodeURIComponent(config.email)}/vectors/`);
}

export async function twistCreateOrder(input: {
  mode: "gene" | "gene-block";
  sequence: string;
  name: string;
  vectorId?: string;
  insertionPointId?: string;
  recipientAddressId: string;
  firstName: string;
  lastName: string;
  phone: string;
  paymentMethodId?: string;
  noPo?: boolean;
  quoteOnly?: boolean;
  confirm?: boolean;
  projectName?: string;
  externalId?: string;
  adaptersOn?: boolean;
  dnaScale?: string;
  deliveryFormat?: string;
  bufferCode?: string;
  normalization?: number;
  glycerolStock?: boolean;
  poReference?: string;
}) {
  const config = twistConfig();
  const sequence = normalizeDnaSequence(input.sequence);
  const quoteOnly = Boolean(input.quoteOnly);
  const creatingOrder = !quoteOnly;
  if (creatingOrder && !input.confirm) {
    throw new IntegrationError("Order creation requires confirm=true.", 400);
  }
  if (creatingOrder && !input.noPo && !firstNonEmpty(input.paymentMethodId)) {
    throw new IntegrationError("Provide paymentMethodId or set noPo=true.", 400);
  }
  if (input.mode === "gene" && (!firstNonEmpty(input.vectorId) || !firstNonEmpty(input.insertionPointId))) {
    throw new IntegrationError("Gene orders require vectorId and insertionPointId.", 400);
  }

  const construct = await twistRequest(config, "POST", `/v1/users/${encodeURIComponent(config.email)}/constructs/`, {
    sequences: [sequence],
    name: input.name,
    type: input.mode === "gene" ? "CLONED_GENE" : "NON_CLONED_GENE",
    ...(input.mode === "gene"
      ? {
          vector_mes_uid: input.vectorId,
          insertion_point_mes_uid: input.insertionPointId
        }
      : {
          adapters_on: Boolean(input.adaptersOn)
        })
  }) as Record<string, any>;
  const constructId = typeof construct.id === "string" ? construct.id : "";
  if (!constructId) throw new IntegrationError("Twist construct creation did not return an id.", 502);

  await twistWaitForScoring(config, constructId);

  const orderSettings: Array<Record<string, unknown>> = [{
    name: "Delivery Format",
    product_code: firstNonEmpty(input.deliveryFormat, "SER_PKG_TUBE"),
    configuration: { fill_method: "Vertical" }
  }];
  if (input.mode === "gene") {
    orderSettings.unshift({
      name: "DNA Scale",
      product_code: firstNonEmpty(input.dnaScale, "GENE_PREP_MICRO")
    });
    if (input.glycerolStock) {
      orderSettings.push({ name: "Glycerol Stock", product_code: "SER_PKG_GLYC" });
    }
  }
  if (firstNonEmpty(input.bufferCode)) {
    orderSettings.push({ name: "Buffer", product_code: input.bufferCode });
  }
  if (typeof input.normalization === "number" && input.normalization > 0) {
    orderSettings.push({
      name: "Normalization",
      product_code: input.mode === "gene" ? "GENE_PREP_NORM" : (input.adaptersOn ? "AD_NORM" : "ADO_NORM"),
      value: input.normalization
    });
  }

  const quote = await twistRequest(config, "POST", `/v1/users/${encodeURIComponent(config.email)}/quotes/`, {
    external_id: firstNonEmpty(input.externalId, `twist-${crypto.randomBytes(3).toString("hex")}`),
    ...(firstNonEmpty(input.projectName) ? { ecommerce_project_name: input.projectName } : {}),
    shipment: {
      first_name: input.firstName,
      last_name: input.lastName,
      phone: input.phone,
      recipient_address_id: input.recipientAddressId
    },
    containers: [{
      constructs: [{ id: constructId, index: 1 }]
    }],
    order_sub_product_type: input.mode === "gene"
      ? "CLONAL_GENES_SHORT"
      : (input.adaptersOn ? "NON_CLONAL_ADAPTERS_ON" : "NON_CLONAL_ADAPTERS_OFF"),
    order_settings: orderSettings
  }) as Record<string, any>;
  const quoteId = typeof quote.id === "string" ? quote.id : "";
  if (!quoteId) throw new IntegrationError("Twist quote creation did not return an id.", 502);
  const quoteStatus = await twistWaitForQuote(config, quoteId);

  if (quoteOnly) {
    return { constructId, quoteId, quote: quoteStatus, orderId: null };
  }

  const order = await twistRequest(config, "POST", `/v1/users/${encodeURIComponent(config.email)}/orders/`, {
    quote_id: quoteId,
    ...(input.noPo
      ? { payment_flow: "NO_PO", payment_method_id: null }
      : { payment_method_id: input.paymentMethodId, ...(firstNonEmpty(input.poReference) ? { po_reference: input.poReference } : {}) })
  }) as Record<string, any>;
  return {
    constructId,
    quoteId,
    quote: quoteStatus,
    orderId: typeof order.id === "string" ? order.id : null,
    order
  };
}

function zebraEscape(value: string) {
  return value;
}

export function zebraRender(input: {
  text?: string;
  subtext?: string;
  barcode?: string;
  style?: "standard" | "tube";
  copies?: number;
  zpl?: string;
}) {
  const width = 406;
  const height = 203;
  let zpl = firstNonEmpty(input.zpl);
  if (!zpl) {
    const text = firstNonEmpty(input.text);
    if (!text) throw new IntegrationError("Provide text or raw zpl.", 400);
    const subtext = firstNonEmpty(input.subtext);
    const barcode = firstNonEmpty(input.barcode);
    if ((input.style ?? "standard") === "tube") {
      const parts = ["^XA", `^PW${width}`, `^LL${height}`, "^LH0,0"];
      let x = 15;
      parts.push(`^FO${x},10^A0R,36,36^FD${zebraEscape(text)}^FS`);
      x += 45;
      if (subtext) {
        parts.push(`^FO${x},10^A0R,24,24^FD${zebraEscape(subtext)}^FS`);
        x += 30;
      }
      if (barcode) {
        parts.push(`^FO${x},10^BCR,50,N,N,N^FD${zebraEscape(barcode)}^FS`);
      }
      parts.push("^XZ");
      zpl = parts.join("\n");
    } else {
      const parts = ["^XA", `^PW${width}`, `^LL${height}`, "^LH0,0"];
      let y = 15;
      parts.push(`^FO20,${y}^A0N,45,45^FB${width - 40},1,0,L^FD${zebraEscape(text)}^FS`);
      y += 55;
      if (subtext) {
        parts.push(`^FO20,${y}^A0N,28,28^FB${width - 40},2,0,L^FD${zebraEscape(subtext)}^FS`);
        y += 35;
      }
      if (barcode) {
        const barH = Math.max(30, height - y - 30);
        parts.push(`^FO20,${y}^BCN,${barH},N,N,N^FD${zebraEscape(barcode)}^FS`);
      }
      parts.push("^XZ");
      zpl = parts.join("\n");
    }
  }
  const copies = Math.max(1, input.copies ?? 1);
  if (copies > 1) {
    zpl = zpl.replace("^XZ", `^PQ${copies}^XZ`);
  }
  return { zpl, copies };
}

export async function zebraPrint(input: {
  zpl: string;
  ip?: string;
  port?: number;
  confirm?: boolean;
}) {
  if (!input.confirm) {
    throw new IntegrationError("Printer submission requires confirm=true.", 400);
  }
  const ip = firstNonEmpty(input.ip, process.env.ZEBRA_PRINTER_IP, "192.0.2.10");
  const port = Number.parseInt(firstNonEmpty(String(input.port ?? ""), process.env.ZEBRA_PRINTER_PORT, "9100"), 10);
  await new Promise<void>((resolve, reject) => {
    const socket = net.createConnection({ host: ip, port }, () => {
      socket.write(input.zpl, "utf8", () => {
        socket.end();
      });
    });
    socket.setTimeout(5000);
    socket.on("error", reject);
    socket.on("timeout", () => {
      socket.destroy(new Error("Printer connection timed out."));
    });
    socket.on("close", () => resolve());
  });
  return { ok: true, ip, port, bytesSent: Buffer.byteLength(input.zpl, "utf8") };
}

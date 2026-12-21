import { createInterface } from "node:readline";
import {
  getBodacc,
  getCompanyProfile,
  lookupGleifLei,
  searchCompanies,
  validateViesVat,
} from "./sources.js";
import { checkWatchChanges, watchCompany } from "./watch.js";

export const SERVER_INFO = {
  name: "companygraph-eu",
  version: "0.2.1",
};

export const TOOLS = [
  {
    name: "search_companies",
    description:
      "Search official European company registries (France SIRENE/RNE, Norway Brønnøysundregistrene, Finland PRH YTJ, Czech Republic ARES, or ALL in parallel) by company name or national ID. Returns normalized legal identity, officers/finances where available, insolvency flags, address, derived VAT, and SHA-256 provenance.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Company name or national registry ID (e.g. 'Airbus', 'Equinor', 'Nokia', 'Alza.cz')" },
        country: { type: "string", description: "Registry country code: FR (default), NO, FI, CZ, or ALL" },
        limit: { type: "number", description: "Max results per country (1-25, default 5)" },
        page: { type: "number", description: "Page number (default 1)" },
      },
      required: ["query"],
    },
  },
  {
    name: "get_company",
    description:
      "Resolve a unified European company dossier from SIREN/SIRET (FR), Norwegian OrgNr (NO:923609016), Finnish Business ID (0112038-9), Czech ICO (CZ:27082440), EU VAT (all 27 EU states + XI), GLEIF LEI, or company name. Combines national registry, BODACC filings/insolvency, live EU VIES VAT validation, and GLEIF LEI with SHA-256 provenance.",
    inputSchema: {
      type: "object",
      properties: {
        identifier: { type: "string", description: "SIREN, NO:923609016, 0112038-9, CZ:27082440, EU VAT (FR89383474814, DE129274202), LEI, or company name" },
        country: { type: "string", description: "Optional country hint: FR, NO, FI, CZ" },
        include_bodacc: { type: "boolean", description: "Include French BODACC announcements (default true)" },
        include_vat: { type: "boolean", description: "Include live EU VIES VAT validation (default true)" },
        include_lei: { type: "boolean", description: "Include GLEIF LEI records (default true)" },
      },
      required: ["identifier"],
    },
  },
  {
    name: "get_insolvency",
    description:
      "Query French BODACC official commercial announcements (51.8M+ records) for insolvency filings (procedures collectives, liquidations, redressements), modifications, and radiations.",
    inputSchema: {
      type: "object",
      properties: {
        siren_or_name: { type: "string", description: "9-digit SIREN, 14-digit SIRET, or French company name" },
        limit: { type: "number", description: "Max announcements (1-50, default 10)" },
        insolvency_only: { type: "boolean", description: "Return only insolvency/liquidation notices (default false)" },
      },
      required: ["siren_or_name"],
    },
  },
  {
    name: "validate_vat",
    description:
      "Validate any EU VAT number live against the official European Commission VIES REST API across all 27 member states + XI.",
    inputSchema: {
      type: "object",
      properties: {
        vat_number: { type: "string", description: "EU VAT number with 2-letter country prefix (e.g. FR89383474814, DE129274202, CZ27082440)" },
      },
      required: ["vat_number"],
    },
  },
  {
    name: "get_lei",
    description:
      "Look up an ISO 17442 Legal Entity Identifier (LEI) or search entities by local registry ID or name via the official GLEIF API (CC0).",
    inputSchema: {
      type: "object",
      properties: {
        identifier: { type: "string", description: "20-char LEI, SIREN, or company name" },
        limit: { type: "number", description: "Max records (1-20, default 5)" },
      },
      required: ["identifier"],
    },
  },
  {
    name: "watch_company",
    description:
      "Snapshot a European company's canonical identity, officers, insolvency flags, VAT validity, and BODACC filings into local state with a SHA-256 baseline hash for change monitoring.",
    inputSchema: {
      type: "object",
      properties: {
        identifier: { type: "string", description: "SIREN, NO:923609016, 0112038-9, CZ:27082440, EU VAT, LEI, or company name to watch" },
      },
      required: ["identifier"],
    },
  },
  {
    name: "list_changes",
    description:
      "Re-check watched European companies against live registries, emit deterministic field-level diff events (officer.added, officer.removed, insolvency.filed, status_changed, vat.status_changed), and return the change feed.",
    inputSchema: {
      type: "object",
      properties: {
        identifier: { type: "string", description: "Optional canonical ID or national ID to filter" },
        refresh: { type: "boolean", description: "Re-fetch upstream registries before listing (default true)" },
      },
    },
  },
];

export async function callTool(name, args = {}, { fetchImpl, statePath } = {}) {
  switch (name) {
    case "search_companies":
      return searchCompanies({
        query: args.query,
        country: args.country || "FR",
        perPage: args.limit,
        page: args.page,
        fetchImpl,
      });
    case "get_company":
      return getCompanyProfile({
        identifier: args.identifier,
        country: args.country || null,
        includeBodacc: args.include_bodacc !== false,
        includeVat: args.include_vat !== false,
        includeLei: args.include_lei !== false,
        fetchImpl,
      });
    case "get_insolvency":
      return getBodacc({
        sirenOrName: args.siren_or_name,
        limit: args.limit,
        insolvencyOnly: Boolean(args.insolvency_only),
        fetchImpl,
      });
    case "validate_vat":
      return validateViesVat({ vatNumber: args.vat_number, fetchImpl });
    case "get_lei":
      return lookupGleifLei({ identifier: args.identifier, limit: args.limit, fetchImpl });
    case "watch_company":
      return watchCompany({ identifier: args.identifier, statePath, fetchImpl });
    case "list_changes":
      return checkWatchChanges({
        identifier: args.identifier || null,
        refresh: args.refresh !== false,
        statePath,
        fetchImpl,
      });
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

export async function handleJsonRpc(msg, deps = {}) {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") {
    return {
      jsonrpc: "2.0",
      id: msg?.id ?? null,
      error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" },
    };
  }

  const { id, method, params } = msg;

  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    return null;
  }

  try {
    if (method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: params?.protocolVersion || "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        },
      };
    }
    if (method === "ping") {
      return { jsonrpc: "2.0", id, result: {} };
    }
    if (method === "tools/list") {
      return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
    }
    if (method === "tools/call") {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      try {
        const data = await callTool(toolName, toolArgs, deps);
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
            isError: false,
          },
        };
      } catch (toolErr) {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify({ error: toolErr.message }) }],
            isError: true,
          },
        };
      }
    }
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err) {
    return {
      jsonrpc: "2.0",
      id: id ?? null,
      error: { code: -32603, message: err.message },
    };
  }
}

export function startStdioServer(deps = {}) {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let req;
    try {
      req = JSON.parse(trimmed);
    } catch {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" },
        }) + "\n"
      );
      return;
    }
    const resp = await handleJsonRpc(req, deps);
    if (resp !== null) {
      process.stdout.write(JSON.stringify(resp) + "\n");
    }
  });
}

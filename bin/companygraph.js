#!/usr/bin/env node
import {
  getBodacc,
  getCompanyProfile,
  lookupGleifLei,
  searchCompanies,
  validateViesVat,
} from "../src/sources.js";
import { checkWatchChanges, watchCompany } from "../src/watch.js";
import { startStdioServer } from "../src/mcp.js";

const HELP = `companygraph-eu v0.2.5 - Official European Company Registries (FR, NO, FI, CZ), BODACC Insolvency, EU27 VIES VAT & GLEIF LEI CLI + MCP

Usage:
  companygraph search <query> [--country FR|NO|FI|CZ|ALL] [--limit N] [--page N]
  companygraph company <identifier> [--country FR|NO|FI|CZ]
  companygraph insolvency <siren|name> [--limit N] [--insolvency-only]
  companygraph vat <EU_VAT_NUMBER>
  companygraph lei <lei|siren|name> [--limit N]
  companygraph watch <identifier>
  companygraph changes [canonical_id|id] [--no-refresh]
  companygraph mcp                         Start stdio MCP server (JSON-RPC 2.0)

Examples:
  companygraph search "Airbus" --country FR --limit 3
  companygraph search "Equinor" --country NO --limit 2
  companygraph search "Nokia" --country FI --limit 2
  companygraph search "Alza.cz" --country CZ --limit 2
  companygraph company NO:923609016
  companygraph company 0112038-9
  companygraph company CZ:27082440
  companygraph vat FR89383474814
  companygraph watch 383474814
  companygraph changes

Environment:
  COMPANYGRAPH_STATE_PATH   Custom path for watch state JSON (default ~/.companygraph/state.json)
`;

function parseFlags(args) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positionals.push(a);
    }
  }
  return { positionals, flags };
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd) {
    if (!process.stdin.isTTY) {
      startStdioServer();
      return;
    }
    process.stdout.write(HELP);
    return;
  }
  if (cmd === "-h" || cmd === "--help" || cmd === "help") {
    process.stdout.write(HELP);
    return;
  }
  if (cmd === "mcp") {
    startStdioServer();
    return;
  }

  const { positionals, flags } = parseFlags(rest);
  const target = positionals.join(" ").trim();
  let result;

  switch (cmd) {
    case "search":
      result = await searchCompanies({
        query: target,
        country: flags.country || "FR",
        perPage: flags.limit ? Number(flags.limit) : 5,
        page: flags.page ? Number(flags.page) : 1,
      });
      break;
    case "company":
      result = await getCompanyProfile({
        identifier: target,
        country: flags.country || null,
      });
      break;
    case "insolvency":
      result = await getBodacc({
        sirenOrName: target,
        limit: flags.limit ? Number(flags.limit) : 10,
        insolvencyOnly: Boolean(flags["insolvency-only"]),
      });
      break;
    case "vat":
      result = await validateViesVat({ vatNumber: target });
      break;
    case "lei":
      result = await lookupGleifLei({
        identifier: target,
        limit: flags.limit ? Number(flags.limit) : 5,
      });
      break;
    case "watch":
      result = await watchCompany({ identifier: target });
      break;
    case "changes":
      result = await checkWatchChanges({
        identifier: target || null,
        refresh: !flags["no-refresh"],
      });
      break;
    default:
      process.stderr.write(`Unknown command: ${cmd}\n\n${HELP}`);
      process.exit(1);
  }

  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
}

main().catch((err) => {
  process.stderr.write(`Error: ${err.message}\n`);
  process.exit(1);
});

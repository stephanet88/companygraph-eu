# CompanyGraph EU

[![CompanyGraph EU MCP server](https://glama.ai/mcp/servers/stephanet88/companygraph-eu/badges/score.svg)](https://glama.ai/mcp/servers/stephanet88/companygraph-eu)

Zero-dependency **European Company Registries (France, Norway, Finland, Czech Republic), BODACC Insolvency, EU27 VIES VAT & GLEIF LEI** CLI and **Model Context Protocol (MCP)** server with deterministic SHA-256 provenance hashes and local change-watch diffing.

Built strictly over **official open European government registries** (zero login scraping, zero paid API keys required for local use).

## Official Data Sources & Licenses (7 Live Registries)

| Source | Coverage | License |
|---|---|---|
| **INSEE SIRENE / RNE** (`recherche-entreprises.api.gouv.fr`) | French companies, officers, annual finances, NAF codes (old list and NAF 2025, labelled), status, addresses | Licence Ouverte / Etalab 2.0 |
| **BODACC** (`bodacc-datadila.opendatasoft.com`) | 51.8M+ French commercial announcements, liquidations, redressements, radiations | Licence Ouverte / Etalab 2.0 |
| **Brønnøysundregistrene** (`data.brreg.no/enhetsregisteret`) | Norwegian companies, employees, NACE, bankruptcy/liquidation flags, VAT status | NLOD 2.0 (Open Gov Data) |
| **PRH YTJ** (`avoindata.prh.fi/opendata-ytj-api/v3`) | Finnish companies, Business IDs, EUIDs, NACE lines, legal forms, addresses | CC BY 4.0 (PRH Finland) |
| **Ministry of Finance ARES** (`ares.gov.cz`) | Czech companies, IČO, DIČ VAT, NACE, insolvency register status | Official CZ Open Public Register |
| **European Commission VIES** (`ec.europa.eu/taxation_customs/vies`) | Live EU VAT validation across all 27 EU member states + XI | Official EU VIES Public Service |
| **GLEIF LEI API** (`api.gleif.org`) | Global ISO 17442 Legal Entity Identifiers & registration authorities | CC0 1.0 Universal |

Every normalized response includes a `provenance` block (`source`, `source_url`, `license`, `fetched_at`, `raw_hash` SHA-256) so AI agents and KYB pipelines can cite verifiable registry evidence.

## Quick Start (Zero Dependencies, Node.js >= 20)

Run directly with `npx` (no API key or account required):

```bash
# Search France (FR), Norway (NO), Finland (FI), Czechia (CZ), or ALL in parallel
npx -y companygraph-eu search "Airbus" --country FR --limit 3
npx -y companygraph-eu search "Equinor" --country NO --limit 2
npx -y companygraph-eu search "Nokia" --country FI --limit 2
npx -y companygraph-eu search "Alza.cz" --country CZ --limit 2
npx -y companygraph-eu search "Nordic" --country ALL --limit 2

# Resolve unified company dossier (national registry + EU VIES VAT + GLEIF LEI + BODACC)
npx -y companygraph-eu company 383474814
npx -y companygraph-eu company NO:923609016
npx -y companygraph-eu company 0112038-9
npx -y companygraph-eu company CZ:27082440

# Validate any EU VAT number across all 27 member states
npx -y companygraph-eu vat FR89383474814

# Check French BODACC filings & insolvency proceedings
npx -y companygraph-eu insolvency 383474814 --limit 5

# Snapshot a company and track officer, status, address, VAT, and insolvency diffs
npx -y companygraph-eu watch 383474814
npx -y companygraph-eu changes
```

## MCP Server Setup (Claude Desktop / Cursor / Windsurf)

Add to your MCP configuration (`claude_desktop_config.json` or `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "companygraph-eu": {
      "command": "npx",
      "args": ["-y", "-p", "companygraph-eu", "companygraph-mcp"]
    }
  }
}
```

### Exposed MCP Tools (7)

1. `search_companies(query, country?, limit?, page?)`: Search official European registries (`FR`, `NO`, `FI`, `CZ`, or `ALL` in parallel) with normalized legal identity, officers/finances where published, insolvency flags, and derived VAT.
2. `get_company(identifier, country?, include_bodacc?, include_vat?, include_lei?)`: Unified dossier from SIREN/SIRET, `NO:OrgNr`, Finnish Business ID, `CZ:ICO`, EU27 VAT, LEI, or company name.
3. `get_insolvency(siren_or_name, limit?, insolvency_only?)`: Query 51.8M+ French BODACC filings and insolvency notices.
4. `validate_vat(vat_number)`: Live EU VIES REST validation across all 27 EU member states + XI.
5. `get_lei(identifier, limit?)`: ISO 17442 LEI lookup via GLEIF (CC0).
6. `watch_company(identifier)`: Snapshot canonical profile + SHA-256 baseline hash locally.
7. `list_changes(identifier?, refresh?)`: Re-fetch watched companies and emit deterministic diff events (`company.name_changed`, `company.status_changed`, `company.address_changed`, `officer.added`, `officer.removed`, `insolvency.filed`, `filing.published`, `vat.status_changed`).

## n8n Workflow Template (Ready to Import)

Import [`examples/n8n-eu-kyb-vat-insolvency.json`](./examples/n8n-eu-kyb-vat-insolvency.json) directly into n8n for a zero-API-key webhook that fans out in parallel across INSEE SIRENE/RNE, BODACC insolvency notices, and EU VIES VAT into one normalized KYB JSON dossier.

## NAF 2025 (France, 5 to 6 January 2027)

INSEE replaces the activity code (NAF, also called APE) of every active French company, inside the same Sirene fields. None of the 732 old codes exists in the new list. Every French result here says which list its code comes from (`naf_version`), so the two never get mixed.

Both lists with names and the official mapping, as JSON and CSV: [stephanet88/naf-2025](https://github.com/stephanet88/naf-2025). What breaks in existing code, in French: [ackly.app/naf-2025](https://ackly.app/naf-2025/).

## Local Open Source vs Hosted Managed API + 24/7 Webhooks

OpenCorporates entry API starts at GBP 225/month for 500 calls/month. CompanyGraph EU's open-source local MCP is free forever under MIT.

Need **24/7 hosted caching, PostgreSQL SCD-2 change history, signed HMAC webhooks for insolvency & officer changes, UK Companies House + German Handelsregister adapters, and 10k to 250k credits/month** (`EUR 49 to 399/mo`)?

Email **hello@ackly.app** with your target countries and monthly volume for Founding API Access.

## Development & Tests

```bash
npm test        # Deterministic offline unit tests (node --test)
npm run smoke   # Live integration check against FR SIRENE, NO Brreg, FI PRH, CZ ARES, BODACC, VIES, and GLEIF
```

## License

MIT. Upstream government data retains its respective open-data license and attribution (Etalab 2.0, NLOD 2.0, PRH CC BY 4.0, CZ ARES, GLEIF CC0, EU VIES).

# CompanyGraph EU

[![CompanyGraph EU MCP server](https://glama.ai/mcp/servers/stephanet88/companygraph-eu/badges/score.svg)](https://glama.ai/mcp/servers/stephanet88/companygraph-eu)

Zero-dependency **EU Company Registry, BODACC Insolvency, EU VIES VAT & GLEIF LEI** CLI and **Model Context Protocol (MCP)** server with deterministic provenance hashes and local change-watch diffing.

Built strictly over **official open European registries** (no login scraping, no paid API key required for local use).

## Official Data Sources & Licenses

| Source | Coverage | License |
|---|---|---|
| **INSEE SIRENE / RNE** (`recherche-entreprises.api.gouv.fr`) | French companies, officers, NAF codes, status, addresses | Licence Ouverte / Etalab 2.0 |
| **BODACC** (`bodacc-datadila.opendatasoft.com`) | 51.8M+ French commercial announcements, liquidations, redressements, radiations | Licence Ouverte / Etalab 2.0 |
| **European Commission VIES** (`ec.europa.eu/taxation_customs/vies`) | Live EU VAT validation across all 27 EU member states + XI | Official EU VIES Public Service |
| **GLEIF LEI API** (`api.gleif.org`) | Global ISO 17442 Legal Entity Identifiers & registration authorities | CC0 1.0 Universal |

Every normalized response includes a `provenance` block (`source`, `source_url`, `license`, `fetched_at`, `raw_hash` SHA-256) so AI agents and KYB pipelines can cite verifiable registry evidence.

## Quick Start (Zero Dependencies, Node.js >= 20)

Run directly via GitHub with `npx` (no API key or account required):

```bash
# Search French SIRENE/RNE companies
npx -y github:stephanet88/companygraph-eu search "Airbus" --limit 3

# Resolve unified dossier (SIRENE + BODACC + EU VIES VAT + GLEIF LEI)
npx -y github:stephanet88/companygraph-eu company 383474814

# Validate any EU VAT number across all 27 member states
npx -y github:stephanet88/companygraph-eu vat FR89383474814

# Check BODACC filings & insolvency proceedings
npx -y github:stephanet88/companygraph-eu insolvency 383474814 --limit 5

# Snapshot a company and track officer, address, VAT, and insolvency diffs
npx -y github:stephanet88/companygraph-eu watch 383474814
npx -y github:stephanet88/companygraph-eu changes
```

## MCP Server Setup (Claude Desktop / Cursor / Windsurf)

Add to your MCP configuration (`claude_desktop_config.json` or `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "companygraph-eu": {
      "command": "npx",
      "args": ["-y", "github:stephanet88/companygraph-eu", "mcp"]
    }
  }
}
```

### Exposed MCP Tools (7)

1. `search_companies(query, limit?, page?)`: Search French SIRENE/RNE registry with normalized legal identity, officers, and derived VAT.
2. `get_company(identifier, include_bodacc?, include_vat?, include_lei?)`: Unified dossier from SIREN, SIRET, EU VAT (27 states), LEI, or company name.
3. `get_insolvency(siren_or_name, limit?, insolvency_only?)`: Query 51.8M+ French BODACC filings and insolvency notices.
4. `validate_vat(vat_number)`: Live EU VIES REST validation across all 27 EU member states + XI.
5. `get_lei(identifier, limit?)`: ISO 17442 LEI lookup via GLEIF (CC0).
6. `watch_company(identifier)`: Snapshot canonical profile + SHA-256 baseline hash locally.
7. `list_changes(identifier?, refresh?)`: Re-fetch watched companies and emit deterministic diff events (`company.name_changed`, `company.status_changed`, `company.address_changed`, `officer.added`, `officer.removed`, `insolvency.filed`, `filing.published`, `vat.status_changed`).

## Local Open Source vs Hosted Managed API + 24/7 Webhooks

OpenCorporates entry API starts at GBP 225/month for 500 calls/month. CompanyGraph EU's open-source local MCP is free forever under MIT.

Need **24/7 hosted caching, PostgreSQL SCD-2 change history, signed HMAC webhooks for insolvency & officer changes, UK Companies House + German Handelsregister adapters, and 10k to 250k credits/month** (`EUR 49 to 399/mo`)?

Email **hello@ackly.app** with your target countries and monthly volume for Founding API Access.

## Development & Tests

```bash
npm test        # Deterministic offline unit tests (node --test)
npm run smoke   # Live integration check against SIRENE, BODACC, VIES, and GLEIF
```

## License

MIT. Upstream government data retains its respective open-data license and attribution (Etalab 2.0, GLEIF CC0, EU VIES).

import assert from "node:assert/strict";
import { getBodacc, getCompanyProfile, lookupGleifLei, searchSirene, validateViesVat } from "../src/sources.js";

async function run() {
  console.log("1. SIRENE search (Airbus)...");
  const s = await searchSirene({ query: "Airbus", perPage: 2 });
  assert.ok(s.total_results > 0 && s.results.length > 0, "SIRENE returned empty");
  console.log("   OK:", s.results[0].canonical_id, s.results[0].legal_name, "officers:", s.results[0].officers.length);

  console.log("2. BODACC filings (SIREN 383474814)...");
  const b = await getBodacc({ sirenOrName: "383474814", limit: 3 });
  assert.ok(b.total_count >= 0, "BODACC failed");
  console.log("   OK: total_count =", b.total_count, "returned =", b.records.length);

  console.log("3. EU VIES VAT (FR89383474814)...");
  const v = await validateViesVat({ vatNumber: "FR89383474814" });
  assert.equal(v.country_code, "FR");
  console.log("   OK: vat =", v.vat_number, "valid =", v.valid, "user_error =", v.user_error);

  console.log("4. GLEIF LEI (Airbus)...");
  const l = await lookupGleifLei({ identifier: "Airbus", limit: 2 });
  assert.ok(l.records.length > 0, "GLEIF returned empty");
  console.log("   OK: lei =", l.records[0].lei, l.records[0].legal_name);

  console.log("5. Unified getCompanyProfile (383474814)...");
  const p = await getCompanyProfile({ identifier: "383474814" });
  assert.equal(p.canonical_id, "eu:FR:383474814");
  console.log("   OK:", p.canonical_id, "degraded:", p.degraded_sources.length, "bodacc:", p.bodacc?.total_count, "lei:", p.lei.length);

  console.log("ALL 5 LIVE OFFICIAL EU REGISTRY CHECKS PASSED.");
}

run().catch((err) => {
  console.error("LIVE SMOKE FAILED:", err);
  process.exit(1);
});

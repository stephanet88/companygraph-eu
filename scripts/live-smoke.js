import assert from "node:assert/strict";
import {
  getBodacc,
  getCompanyProfile,
  lookupGleifLei,
  searchCompanies,
  validateViesVat,
} from "../src/sources.js";

async function run() {
  console.log("1. FR SIRENE search (Airbus)...");
  const s = await searchCompanies({ query: "Airbus", country: "FR", perPage: 2 });
  assert.ok(s.total_results > 0 && s.results.length > 0, "SIRENE returned empty");
  console.log("   OK:", s.results[0].canonical_id, s.results[0].legal_name, "officers:", s.results[0].officers.length);

  console.log("2. NO Brreg search (Equinor)...");
  const no = await searchCompanies({ query: "Equinor", country: "NO", perPage: 2 });
  assert.ok(no.results.length > 0 && no.results[0].country === "NO", "NO Brreg returned empty");
  console.log("   OK:", no.results[0].canonical_id, no.results[0].legal_name, "employees:", no.results[0].employees);

  console.log("3. FI PRH YTJ search (0112038-9 Nokia)...");
  const fi = await searchCompanies({ query: "0112038-9", country: "FI", perPage: 2 });
  assert.ok(fi.results.length > 0 && fi.results[0].country === "FI", "FI PRH returned empty");
  console.log("   OK:", fi.results[0].canonical_id, fi.results[0].legal_name, "vat:", fi.results[0].vat_number_derived);

  console.log("4. CZ ARES lookup (27082440 Alza.cz)...");
  const cz = await searchCompanies({ query: "27082440", country: "CZ", perPage: 2 });
  assert.ok(cz.results.length > 0 && cz.results[0].country === "CZ", "CZ ARES returned empty");
  console.log("   OK:", cz.results[0].canonical_id, cz.results[0].legal_name, "vat:", cz.results[0].vat_number_derived);

  console.log("5. FR BODACC filings (SIREN 383474814)...");
  const b = await getBodacc({ sirenOrName: "383474814", limit: 3 });
  assert.ok(b.total_count >= 0, "BODACC failed");
  console.log("   OK: total_count =", b.total_count, "returned =", b.records.length);

  console.log("6. EU VIES VAT (FR89383474814)...");
  const v = await validateViesVat({ vatNumber: "FR89383474814" });
  assert.equal(v.country_code, "FR");
  console.log("   OK: vat =", v.vat_number, "valid =", v.valid, "user_error =", v.user_error);

  console.log("7. GLEIF LEI (Airbus)...");
  const l = await lookupGleifLei({ identifier: "Airbus", limit: 2 });
  assert.ok(l.records.length > 0, "GLEIF returned empty");
  console.log("   OK: lei =", l.records[0].lei, l.records[0].legal_name);

  console.log("8. Unified getCompanyProfile (FR 383474814 & CZ:27082440)...");
  const pFr = await getCompanyProfile({ identifier: "383474814" });
  assert.equal(pFr.canonical_id, "eu:FR:383474814");
  const pCz = await getCompanyProfile({ identifier: "CZ:27082440" });
  assert.equal(pCz.canonical_id, "eu:CZ:27082440");
  console.log("   OK:", pFr.canonical_id, "degraded:", pFr.degraded_sources.length, "|", pCz.canonical_id, "vat_valid:", pCz.vat?.valid);

  console.log("ALL 8 LIVE OFFICIAL EUROPEAN REGISTRY CHECKS PASSED.");
}

run().catch((err) => {
  console.error("LIVE SMOKE FAILED:", err);
  process.exit(1);
});

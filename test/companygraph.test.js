import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import {
  canonicalJson,
  computeFrenchVatFromSiren,
  isLei,
  normalizeAresCompany,
  normalizeBodaccRecord,
  normalizeBrregCompany,
  normalizeGleifRecord,
  normalizePrhCompany,
  normalizeSireneCompany,
  normalizeViesResult,
  parseCountryPrefixedId,
  parseCzechIco,
  parseFinnishBusinessId,
  parseNorwegianOrgNr,
  parseSiren,
  parseVat,
  sha256Hex,
} from "../src/normalize.js";
import { getCompanyProfile, searchCompanies } from "../src/sources.js";
import { buildComparableSnapshot, checkWatchChanges, diffSnapshots, watchCompany } from "../src/watch.js";
import { handleJsonRpc, TOOLS } from "../src/mcp.js";

test("parseVat normalizes EU VAT numbers and maps GR to EL", () => {
  assert.deepEqual(parseVat("fr 82 383-474-814"), {
    countryCode: "FR",
    vatNumber: "82383474814",
    full: "FR82383474814",
  });
  assert.deepEqual(parseVat("GR094014201"), {
    countryCode: "EL",
    vatNumber: "094014201",
    full: "EL094014201",
  });
  assert.equal(parseVat("US123456"), null);
  assert.equal(parseVat(""), null);
});

test("computeFrenchVatFromSiren and parseSiren are deterministic", () => {
  assert.equal(computeFrenchVatFromSiren("383474814"), "FR89383474814");
  assert.equal(parseSiren("383 474 814"), "383474814");
  assert.equal(parseSiren("38347481400100"), "383474814");
  assert.equal(parseSiren("FR89383474814"), "383474814");
  assert.equal(parseSiren("invalid"), null);
});

test("isLei validates ISO 17442 format", () => {
  assert.equal(isLei("96950026397476468370"), true);
  assert.equal(isLei("969500263974764683AA"), false);
  assert.equal(isLei("SHORT"), false);
});

test("canonicalJson and sha256Hex are invariant to object key order", () => {
  const a = { b: 1, a: { y: 2, x: 3 } };
  const b = { a: { x: 3, y: 2 }, b: 1 };
  assert.equal(canonicalJson(a), canonicalJson(b));
  assert.equal(sha256Hex(a), sha256Hex(b));
});

test("NAF code says which list it belongs to before and after the January 2027 switch", () => {
  const naf = (raw) => {
    const { naf_code, naf_version, naf_code_2025 } = normalizeSireneCompany({ siren: "552032534", ...raw }, "t", "u");
    return [naf_code, naf_version, naf_code_2025];
  };
  assert.deepEqual(naf({ activite_principale: "70.10Z", activite_principale_naf25: "70.10Y" }), ["70.10Z", "NAFRev2", "70.10Y"]);
  assert.deepEqual(naf({ activite_principale: "70.10Y" }), ["70.10Y", "NAF25", "70.10Y"]);
  assert.deepEqual(naf({ activite_principale: "10.71C" }), ["10.71C", "NAFRev2", null]); // closed company keeps the old list
  assert.deepEqual(naf({ activite_principale: "74.1G" }), ["74.1G", null, null]);
  assert.deepEqual(naf({}), [null, null, null]);
});

test("normalizers produce canonical fields and provenance hashes", () => {
  const sirene = normalizeSireneCompany(
    {
      siren: "383474814",
      nom_complet: "AIRBUS",
      etat_administratif: "A",
      nature_juridique: "5710",
      activite_principale: "30.30Z",
      date_creation: "1991-10-29",
      siege: {
        siret: "38347481400100",
        adresse: "1 ROND POINT MAURICE BELLONTE 31700 BLAGNAC",
        code_postal: "31700",
        libelle_commune: "BLAGNAC",
      },
      dirigeants: [
        { nom: "FAURY", prenoms: "Guillaume", qualite: "Président" },
        { denomination: "AIRBUS SE", type_dirigeant: "personne morale", qualite: "Associé" },
      ],
    },
    "2026-12-20T16:00:00Z",
    "https://recherche-entreprises.api.gouv.fr/search?q=383474814"
  );
  assert.equal(sirene.canonical_id, "eu:FR:383474814");
  assert.equal(sirene.status, "active");
  assert.equal(sirene.officers.length, 2);
  assert.equal(sirene.officers[0].name, "AIRBUS SE");
  assert.equal(sirene.provenance.license, "Licence Ouverte / Etalab 2.0");
  assert.equal(sirene.provenance.raw_hash.length, 64);

  const bodacc = normalizeBodaccRecord(
    {
      id: "B-123",
      dateparution: "2026-12-10",
      registre: ["383 474 814"],
      commercant: "ACME SAS",
      familleavis_lib: "Procédures collectives",
      typeavis_lib: "Liquidation judiciaire",
      jugement: "Jugement d'ouverture de liquidation judiciaire",
    },
    "2026-12-20T16:00:00Z",
    "https://bodacc-datadila.opendatasoft.com/..."
  );
  assert.equal(bodacc.registry_id, "383474814");
  assert.equal(bodacc.is_insolvency, true);

  const vies = normalizeViesResult(
    { isValid: true, name: "AIRBUS", address: "BLAGNAC", requestDate: "2026-12-20", userError: "VALID" },
    "FR",
    "17383474814",
    "2026-12-20T16:00:00Z",
    "https://ec.europa.eu/..."
  );
  assert.equal(vies.valid, true);
  assert.equal(vies.vat_number, "FR17383474814");

  const gleif = normalizeGleifRecord(
    {
      id: "96950026397476468370",
      attributes: {
        lei: "96950026397476468370",
        entity: {
          legalName: { name: "AIRBUS SAS" },
          status: "ACTIVE",
          jurisdiction: "FR",
          registeredAs: "383474814",
          registeredAt: { id: "RA000192" },
          legalAddress: { city: "Blagnac", country: "FR", postalCode: "31700", addressLines: ["2 Rond-Point Emile Dewoitine"] },
        },
        registration: { status: "ISSUED" },
      },
    },
    "2026-12-20T16:00:00Z",
    "https://api.gleif.org/..."
  );
  assert.equal(gleif.lei, "96950026397476468370");
  assert.equal(gleif.registration_entity_id, "383474814");
});

function makeMockFetch({ officers, bodaccRecords, vatValid = true, failVies = false } = {}) {
  return async (url) => {
    const u = String(url);
    if (u.includes("recherche-entreprises.api.gouv.fr")) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            total_results: 1,
            results: [
              {
                siren: "383474814",
                nom_complet: "AIRBUS",
                etat_administratif: "A",
                siege: { siret: "38347481400100", adresse: "BLAGNAC", code_postal: "31700", libelle_commune: "BLAGNAC" },
                dirigeants: officers || [{ nom: "FAURY", prenoms: "Guillaume", qualite: "Président" }],
              },
            ],
          }),
      };
    }
    if (u.includes("bodacc-datadila.opendatasoft.com")) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            total_count: (bodaccRecords || []).length,
            results: bodaccRecords || [],
          }),
      };
    }
    if (u.includes("ec.europa.eu/taxation_customs/vies")) {
      if (failVies) {
        return { ok: false, status: 503, text: async () => "VIES busy" };
      }
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            isValid: vatValid,
            name: "AIRBUS",
            address: "BLAGNAC",
            requestDate: "2026-12-20",
            userError: vatValid ? "VALID" : "INVALID",
          }),
      };
    }
    if (u.includes("api.gleif.org")) {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ data: [], meta: { pagination: { total: 0 } } }),
      };
    }
    throw new Error(`Unexpected mock URL: ${u}`);
  };
}

test("getCompanyProfile degrades gracefully when VIES is unavailable", async () => {
  const profile = await getCompanyProfile({
    identifier: "383474814",
    fetchImpl: makeMockFetch({ failVies: true }),
  });
  assert.equal(profile.canonical_id, "eu:FR:383474814");
  assert.equal(profile.company.legal_name, "AIRBUS");
  assert.equal(profile.vat, null);
  assert.equal(profile.degraded_sources.length, 1);
  assert.equal(profile.degraded_sources[0].source, "vies");
});

test("diffSnapshots and watchCompany detect officer, VAT, and insolvency changes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cg-test-"));
  const statePath = join(dir, "state.json");
  try {
    const f1 = makeMockFetch({
      officers: [{ nom: "DOE", prenoms: "Alice", qualite: "Président" }],
      bodaccRecords: [],
      vatValid: true,
    });
    const w1 = await watchCompany({ identifier: "383474814", statePath, fetchImpl: f1 });
    assert.equal(w1.already_watched, false);
    assert.equal(w1.new_events.length, 0);

    // Unchanged check emits 0 events
    const c0 = await checkWatchChanges({ statePath, fetchImpl: f1 });
    assert.equal(c0.new_events_count, 0);

    // Mutate upstream: officer change + VAT invalid + insolvency filing
    const f2 = makeMockFetch({
      officers: [{ nom: "SMITH", prenoms: "Bob", qualite: "Directeur général" }],
      bodaccRecords: [
        {
          id: "BOD-999",
          dateparution: "2026-12-21",
          registre: ["383474814"],
          commercant: "AIRBUS",
          familleavis_lib: "Procédures collectives",
          typeavis_lib: "Redressement judiciaire",
        },
      ],
      vatValid: false,
    });
    const c1 = await checkWatchChanges({ statePath, fetchImpl: f2 });
    const types = c1.new_events.map((e) => e.type).sort();
    assert.deepEqual(types, [
      "insolvency.filed",
      "officer.added",
      "officer.removed",
      "vat.status_changed",
    ]);

    // Verify pure diffSnapshots helper directly
    const snapA = buildComparableSnapshot({
      canonical_id: "eu:FR:1",
      company: { legal_name: "OLD", status: "active", address: { full: "A" }, officers: [] },
      vat: { vat_number: "FR1", valid: true },
      bodacc: { recent_records: [] },
    });
    const snapB = buildComparableSnapshot({
      canonical_id: "eu:FR:1",
      company: { legal_name: "NEW", status: "closed", address: { full: "B" }, officers: [] },
      vat: { vat_number: "FR1", valid: true },
      bodacc: { recent_records: [] },
    });
    const d = diffSnapshots(snapA, snapB, "2026-12-21T00:00:00Z");
    assert.deepEqual(
      d.map((e) => e.type),
      ["company.name_changed", "company.status_changed", "company.address_changed"]
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a register that is down for one run is not a change, and is named", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cg-test-"));
  const old = { id: "BOD-2019", dateparution: "2019-03-01", registre: ["383474814"], commercant: "AIRBUS", familleavis_lib: "Procédures collectives", typeavis_lib: "Redressement judiciaire" };
  const up = makeMockFetch({ bodaccRecords: [old] });
  const down = async (url) => {
    if (/recherche-entreprises|bodacc/.test(String(url))) throw new Error("register is down");
    return up(url);
  };
  try {
    for (const [name, first] of [["up", up], ["down", down]]) {
      const statePath = join(dir, `${name}.json`);
      await watchCompany({ identifier: "383474814", statePath, fetchImpl: first });
      const during = await checkWatchChanges({ statePath, fetchImpl: down });
      const back = await checkWatchChanges({ statePath, fetchImpl: up });
      assert.deepEqual([...during.new_events, ...back.new_events], [], `first day ${name}`);
      assert.ok(during.errors.some((e) => /down/.test(e.error)), "the silent source is named");
      assert.deepEqual(back.errors, []);
      const fresh = { ...old, id: "BOD-2026", dateparution: "2026-12-24" };
      const real = await checkWatchChanges({ statePath, fetchImpl: makeMockFetch({ bodaccRecords: [old, fresh] }) });
      assert.deepEqual(real.new_events.map((e) => e.record?.id), ["BOD-2026"]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("MCP JSON-RPC protocol handles initialize, tools/list, tools/call, and errors", async () => {
  const init = await handleJsonRpc({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-03-26" },
  });
  assert.equal(init.result.serverInfo.name, "companygraph-eu");
  assert.equal(init.result.protocolVersion, "2025-03-26");

  const list = await handleJsonRpc({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  assert.equal(list.result.tools.length, TOOLS.length);
  assert.ok(list.result.tools.some((t) => t.name === "get_company"));

  const call = await handleJsonRpc(
    {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "validate_vat", arguments: { vat_number: "FR17383474814" } },
    },
    { fetchImpl: makeMockFetch({ vatValid: true }) }
  );
  assert.equal(call.result.isError, false);
  const parsed = JSON.parse(call.result.content[0].text);
  assert.equal(parsed.valid, true);

  const badTool = await handleJsonRpc({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { name: "nonexistent", arguments: {} },
  });
  assert.equal(badTool.result.isError, true);

  const notif = await handleJsonRpc({ jsonrpc: "2.0", method: "notifications/initialized" });
  assert.equal(notif, null);
});

test("multi-country parsers and normalizers handle NO, FI, and CZ official payloads", async () => {
  assert.equal(parseNorwegianOrgNr("NO 923 609 016 MVA"), "923609016");
  assert.equal(parseFinnishBusinessId("0112038-9"), "0112038-9");
  assert.equal(parseFinnishBusinessId("FI01120389"), "0112038-9");
  assert.equal(parseCzechIco("CZ27082440"), "27082440");
  assert.deepEqual(parseCountryPrefixedId("NO:923609016"), { country: "NO", id: "923609016" });
  assert.deepEqual(parseCountryPrefixedId("eu:CZ:27082440"), { country: "CZ", id: "27082440" });

  const no = normalizeBrregCompany(
    {
      organisasjonsnummer: "923609016",
      navn: "EQUINOR ASA",
      organisasjonsform: { kode: "ASA", beskrivelse: "Allmennaksjeselskap" },
      naeringskode1: { kode: "06.100", beskrivelse: "Extraction of crude petroleum" },
      antallAnsatte: 21160,
      konkurs: false,
      underAvvikling: false,
      registrertIMvaregisteret: true,
      stiftelsesdato: "1972-09-18",
      forretningsadresse: { adresse: ["Forusbeen 50"], postnummer: "4035", poststed: "STAVANGER", landkode: "NO" },
    },
    "2026-12-21T02:00:00Z",
    "https://data.brreg.no/enhetsregisteret/api/enheter/923609016"
  );
  assert.equal(no.canonical_id, "eu:NO:923609016");
  assert.equal(no.status, "active");
  assert.equal(no.vat_number_derived, "NO923609016MVA");
  assert.equal(no.employees, 21160);

  const fi = normalizePrhCompany(
    {
      businessId: { value: "0112038-9", registrationDate: "1978-03-15" },
      euId: { value: "FIFPRO.0112038-9" },
      names: [{ name: "Nokia Oyj", type: "1", registrationDate: "1997-09-01" }],
      addresses: [{ type: 1, street: "Karakaari", buildingNumber: "7", postCode: "02610", postOffices: [{ languageCode: "1", city: "ESPOO" }] }],
      status: "2",
    },
    "2026-12-21T02:00:00Z",
    "https://avoindata.prh.fi/opendata-ytj-api/v3/companies?businessId=0112038-9"
  );
  assert.equal(fi.canonical_id, "eu:FI:0112038-9");
  assert.equal(fi.legal_name, "Nokia Oyj");
  assert.equal(fi.vat_number_derived, "FI01120389");

  const cz = normalizeAresCompany(
    {
      ico: "27082440",
      obchodniJmeno: "Alza.cz a.s.",
      dic: "CZ27082440",
      pravniForma: "121",
      datumVzniku: "2003-08-26",
      seznamRegistraci: { stavZdrojeIr: "NEEXISTUJICI" },
      sidlo: { textovaAdresa: "Jankovcova 1522/53, Praha 7", psc: 17000, nazevObce: "Praha", kodStatu: "CZ" },
    },
    "2026-12-21T02:00:00Z",
    "https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/27082440"
  );
  assert.equal(cz.canonical_id, "eu:CZ:27082440");
  assert.equal(cz.vat_number_derived, "CZ27082440");
  assert.equal(cz.status, "active");
});

test("searchCompanies ALL fans out across FR, NO, FI, CZ with graceful degradation", async () => {
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes("recherche-entreprises")) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ total_results: 1, results: [{ siren: "383474814", nom_complet: "AIRBUS", etat_administratif: "A", siege: {} }] }) };
    }
    if (u.includes("data.brreg.no")) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ _embedded: { enheter: [{ organisasjonsnummer: "923609016", navn: "EQUINOR ASA" }] }, page: { totalElements: 1 } }) };
    }
    if (u.includes("avoindata.prh.fi")) {
      return { ok: false, status: 503, text: async () => "PRH maintenance" };
    }
    if (u.includes("ares.gov.cz")) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ pocetCelkem: 1, ekonomickeSubjekty: [{ ico: "27082440", obchodniJmeno: "Alza.cz a.s.", sidlo: {} }] }) };
    }
    throw new Error(`Unexpected URL: ${u}`);
  };

  const res = await searchCompanies({ query: "test", country: "ALL", perPage: 2, fetchImpl: mockFetch });
  assert.equal(res.country, "ALL");
  assert.equal(res.results.length, 3);
  assert.equal(res.degraded_sources.length, 1);
  assert.equal(res.degraded_sources[0].country, "FI");
});

test("package.json, server.json and the code agree on name and version", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const pkg = JSON.parse(read("../package.json"));
  const server = JSON.parse(read("../server.json"));
  assert.equal(server.name, pkg.mcpName);
  assert.equal(server.version, pkg.version);
  assert.equal(server.packages[0].version, pkg.version);
  for (const file of ["../bin/companygraph.js", "../src/mcp.js", "../src/sources.js"]) {
    assert.ok(read(file).includes(pkg.version), file);
  }
});

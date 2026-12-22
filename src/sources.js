import {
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
} from "./normalize.js";

const DEFAULT_TIMEOUT_MS = 12000;
const USER_AGENT = "companygraph-eu/0.2.3 (+https://github.com/stephanet88/companygraph-eu)";

async function fetchJson(
  url,
  { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS, method = "GET", body = null } = {}
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = {
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    };
    const init = { method, headers, signal: controller.signal };
    if (body !== null) {
      headers["Content-Type"] = "application/json";
      init.body = typeof body === "string" ? body : JSON.stringify(body);
    }
    const res = await fetchImpl(url, init);
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`Invalid JSON from ${url} (HTTP ${res.status})`);
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${url}: ${text.slice(0, 200)}`);
    }
    return json;
  } finally {
    clearTimeout(timer);
  }
}

export async function searchSirene({ query, page = 1, perPage = 5, fetchImpl } = {}) {
  if (!query || !String(query).trim()) {
    throw new Error("query is required");
  }
  const safeLimit = Math.min(Math.max(Number(perPage) || 5, 1), 25);
  const safePage = Math.max(Number(page) || 1, 1);
  const params = new URLSearchParams({
    q: String(query).trim(),
    page: String(safePage),
    per_page: String(safeLimit),
  });
  const url = `https://recherche-entreprises.api.gouv.fr/search?${params.toString()}`;
  const fetchedAt = new Date().toISOString();
  const payload = await fetchJson(url, { fetchImpl });
  const results = Array.isArray(payload.results)
    ? payload.results.map((r) => normalizeSireneCompany(r, fetchedAt, url))
    : [];
  return {
    query: String(query).trim(),
    country: "FR",
    total_results: Number(payload.total_results || results.length),
    page: safePage,
    per_page: safeLimit,
    results,
  };
}

export async function searchBrreg({ query, page = 1, perPage = 5, fetchImpl } = {}) {
  if (!query || !String(query).trim()) {
    throw new Error("query is required");
  }
  const clean = String(query).trim();
  const safeLimit = Math.min(Math.max(Number(perPage) || 5, 1), 25);
  const safePage = Math.max(Number(page) || 1, 1);
  const orgNr = parseNorwegianOrgNr(clean);
  const fetchedAt = new Date().toISOString();

  if (orgNr) {
    const url = `https://data.brreg.no/enhetsregisteret/api/enheter/${orgNr}`;
    const payload = await fetchJson(url, { fetchImpl });
    const rec = payload?.organisasjonsnummer ? normalizeBrregCompany(payload, fetchedAt, url) : null;
    return {
      query: clean,
      country: "NO",
      total_results: rec ? 1 : 0,
      page: 1,
      per_page: safeLimit,
      results: rec ? [rec] : [],
    };
  }

  const params = new URLSearchParams({
    navn: clean,
    size: String(safeLimit),
    page: String(safePage - 1),
  });
  const url = `https://data.brreg.no/enhetsregisteret/api/enheter?${params.toString()}`;
  const payload = await fetchJson(url, { fetchImpl });
  const items = Array.isArray(payload?._embedded?.enheter) ? payload._embedded.enheter : [];
  const results = items.map((r) => normalizeBrregCompany(r, fetchedAt, url));
  return {
    query: clean,
    country: "NO",
    total_results: Number(payload?.page?.totalElements || results.length),
    page: safePage,
    per_page: safeLimit,
    results,
  };
}

export async function searchPrh({ query, page = 1, perPage = 5, fetchImpl } = {}) {
  if (!query || !String(query).trim()) {
    throw new Error("query is required");
  }
  const clean = String(query).trim();
  const safeLimit = Math.min(Math.max(Number(perPage) || 5, 1), 25);
  const safePage = Math.max(Number(page) || 1, 1);
  const businessId = parseFinnishBusinessId(clean);
  const params = new URLSearchParams();
  if (businessId) {
    params.set("businessId", businessId);
  } else {
    params.set("name", clean);
    params.set("page", String(safePage));
  }
  const url = `https://avoindata.prh.fi/opendata-ytj-api/v3/companies?${params.toString()}`;
  const fetchedAt = new Date().toISOString();
  const payload = await fetchJson(url, { fetchImpl });
  const rawList = Array.isArray(payload.companies) ? payload.companies.slice(0, safeLimit) : [];
  const results = rawList.map((r) => normalizePrhCompany(r, fetchedAt, url));
  return {
    query: clean,
    country: "FI",
    total_results: Number(payload.totalResults || results.length),
    page: safePage,
    per_page: safeLimit,
    results,
  };
}

export async function searchAres({ query, page = 1, perPage = 5, fetchImpl } = {}) {
  if (!query || !String(query).trim()) {
    throw new Error("query is required");
  }
  const clean = String(query).trim();
  const safeLimit = Math.min(Math.max(Number(perPage) || 5, 1), 25);
  const safePage = Math.max(Number(page) || 1, 1);
  const ico = parseCzechIco(clean);
  const fetchedAt = new Date().toISOString();

  if (ico) {
    const url = `https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/${ico}`;
    const payload = await fetchJson(url, { fetchImpl });
    const rec = payload?.ico ? normalizeAresCompany(payload, fetchedAt, url) : null;
    return {
      query: clean,
      country: "CZ",
      total_results: rec ? 1 : 0,
      page: 1,
      per_page: safeLimit,
      results: rec ? [rec] : [],
    };
  }

  const url = "https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/vyhledat";
  const payload = await fetchJson(url, {
    fetchImpl,
    method: "POST",
    body: {
      obchodniJmeno: clean,
      start: (safePage - 1) * safeLimit,
      pocet: safeLimit,
    },
  });
  const items = Array.isArray(payload?.ekonomickeSubjekty) ? payload.ekonomickeSubjekty : [];
  const results = items.map((r) => normalizeAresCompany(r, fetchedAt, url));
  return {
    query: clean,
    country: "CZ",
    total_results: Number(payload?.pocetCelkem || results.length),
    page: safePage,
    per_page: safeLimit,
    results,
  };
}

export async function searchCompanies({
  query,
  country = "FR",
  page = 1,
  perPage = 5,
  fetchImpl,
} = {}) {
  const c = String(country || "FR").trim().toUpperCase();
  if (c === "FR") return searchSirene({ query, page, perPage, fetchImpl });
  if (c === "NO") return searchBrreg({ query, page, perPage, fetchImpl });
  if (c === "FI") return searchPrh({ query, page, perPage, fetchImpl });
  if (c === "CZ") return searchAres({ query, page, perPage, fetchImpl });
  if (c === "ALL" || c === "EU") {
    const perSource = Math.min(Math.max(Number(perPage) || 3, 1), 10);
    const degraded = [];
    const results = [];
    const adapters = [
      ["FR", () => searchSirene({ query, page, perPage: perSource, fetchImpl })],
      ["NO", () => searchBrreg({ query, page, perPage: perSource, fetchImpl })],
      ["FI", () => searchPrh({ query, page, perPage: perSource, fetchImpl })],
      ["CZ", () => searchAres({ query, page, perPage: perSource, fetchImpl })],
    ];
    const settled = await Promise.all(
      adapters.map(async ([code, fn]) => {
        try {
          return { code, data: await fn() };
        } catch (err) {
          degraded.push({ country: code, error: err.message });
          return { code, data: null };
        }
      })
    );
    let total = 0;
    for (const item of settled) {
      if (item.data) {
        total += item.data.total_results;
        results.push(...item.data.results);
      }
    }
    return {
      query: String(query || "").trim(),
      country: "ALL",
      countries_queried: ["FR", "NO", "FI", "CZ"],
      total_results: total,
      page: Math.max(Number(page) || 1, 1),
      per_page: perSource,
      results,
      degraded_sources: degraded,
    };
  }
  throw new Error(`Unsupported country '${country}'. Use FR, NO, FI, CZ, or ALL.`);
}

export async function getBodacc({ sirenOrName, limit = 10, insolvencyOnly = false, fetchImpl } = {}) {
  if (!sirenOrName || !String(sirenOrName).trim()) {
    throw new Error("sirenOrName is required");
  }
  const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 50);
  const raw = String(sirenOrName).trim();
  const siren = parseSiren(raw);
  const params = new URLSearchParams({
    limit: String(safeLimit),
    order_by: "dateparution desc",
  });
  if (siren) {
    const spaced = `${siren.slice(0, 3)} ${siren.slice(3, 6)} ${siren.slice(6, 9)}`;
    params.set("where", `registre like "${siren}" OR registre like "${spaced}"`);
  } else {
    const escaped = raw.replace(/"/g, "");
    params.set("where", `search(commercant, "${escaped}")`);
  }
  const url = `https://bodacc-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/annonces-commerciales/records?${params.toString()}`;
  const fetchedAt = new Date().toISOString();
  const payload = await fetchJson(url, { fetchImpl });
  let records = Array.isArray(payload.results)
    ? payload.results.map((r) => normalizeBodaccRecord(r, fetchedAt, url))
    : [];
  if (insolvencyOnly) {
    records = records.filter((r) => r.is_insolvency);
  }
  return {
    query: raw,
    siren,
    total_count: Number(payload.total_count || records.length),
    insolvency_count: records.filter((r) => r.is_insolvency).length,
    records,
  };
}

export async function validateViesVat({ vatNumber, fetchImpl } = {}) {
  const parsed = parseVat(vatNumber);
  if (!parsed) {
    throw new Error(`Invalid EU VAT format: ${vatNumber}. Expected e.g. FR89383474814 or DE129274202`);
  }
  const url = `https://ec.europa.eu/taxation_customs/vies/rest-api/ms/${parsed.countryCode}/vat/${parsed.vatNumber}`;
  const fetchedAt = new Date().toISOString();
  const payload = await fetchJson(url, { fetchImpl });
  return normalizeViesResult(payload, parsed.countryCode, parsed.vatNumber, fetchedAt, url);
}

export async function lookupGleifLei({ identifier, limit = 5, fetchImpl } = {}) {
  if (!identifier || !String(identifier).trim()) {
    throw new Error("identifier is required");
  }
  const clean = String(identifier).trim();
  const safeLimit = Math.min(Math.max(Number(limit) || 5, 1), 20);
  const fetchedAt = new Date().toISOString();
  let url;
  if (isLei(clean)) {
    url = `https://api.gleif.org/api/v1/lei-records/${clean.toUpperCase()}`;
    const payload = await fetchJson(url, { fetchImpl });
    const record = payload.data ? normalizeGleifRecord(payload.data, fetchedAt, url) : null;
    return {
      query: clean.toUpperCase(),
      total: record ? 1 : 0,
      records: record ? [record] : [],
    };
  }
  const params = new URLSearchParams({
    "page[size]": String(safeLimit),
  });
  const siren = parseSiren(clean);
  if (siren) {
    params.set("filter[entity.registeredAs]", siren);
  } else {
    params.set("filter[entity.legalName]", clean);
  }
  url = `https://api.gleif.org/api/v1/lei-records?${params.toString()}`;
  const payload = await fetchJson(url, { fetchImpl });
  let records = Array.isArray(payload.data)
    ? payload.data.map((r) => normalizeGleifRecord(r, fetchedAt, url))
    : [];
  if (records.length === 0 && siren) {
    const spaced = `${siren.slice(0, 3)} ${siren.slice(3, 6)} ${siren.slice(6, 9)}`;
    const p2 = new URLSearchParams({
      "page[size]": String(safeLimit),
      "filter[entity.registeredAs]": spaced,
    });
    const url2 = `https://api.gleif.org/api/v1/lei-records?${p2.toString()}`;
    const payload2 = await fetchJson(url2, { fetchImpl });
    records = Array.isArray(payload2.data)
      ? payload2.data.map((r) => normalizeGleifRecord(r, fetchedAt, url2))
      : [];
  }
  return {
    query: clean,
    total: Number(payload.meta?.pagination?.total || records.length),
    records,
  };
}

export async function getCompanyProfile({
  identifier,
  country = null,
  includeBodacc = true,
  includeVat = true,
  includeLei = true,
  fetchImpl,
} = {}) {
  if (!identifier || !String(identifier).trim()) {
    throw new Error("identifier is required (SIREN, SIRET, NO OrgNr, FI Business ID, CZ ICO, EU VAT, LEI, or name)");
  }
  const clean = String(identifier).trim();
  const degradedSources = [];
  let company = null;
  let vat = null;
  let bodacc = null;
  let leiRecords = [];

  const prefixed = parseCountryPrefixedId(clean);
  let targetCountry = country ? String(country).trim().toUpperCase() : prefixed?.country || null;
  const effectiveId = prefixed ? prefixed.id : clean;

  const parsedVat = parseVat(effectiveId);
  const fiId = parseFinnishBusinessId(effectiveId);
  const czIco = targetCountry === "CZ" || /^CZ\d{8}$/i.test(effectiveId.replace(/\s+/g, "")) ? parseCzechIco(effectiveId) : null;
  const noOrgNr =
    targetCountry === "NO" || /^NO\d{9}(?:MVA)?$/i.test(effectiveId.replace(/\s+/g, ""))
      ? parseNorwegianOrgNr(effectiveId)
      : null;

  if (!targetCountry) {
    if (noOrgNr) targetCountry = "NO";
    else if (fiId) targetCountry = "FI";
    else if (czIco) targetCountry = "CZ";
    else if (parsedVat) targetCountry = parsedVat.countryCode;
  }

  // 1. If LEI provided, resolve GLEIF first to infer country and local registry id
  let siren = parseSiren(effectiveId);
  if (isLei(effectiveId)) {
    try {
      const gleif = await lookupGleifLei({ identifier: effectiveId, limit: 1, fetchImpl });
      leiRecords = gleif.records;
      const first = leiRecords[0];
      if (first?.jurisdiction) {
        targetCountry = targetCountry || first.jurisdiction;
      }
      if (first?.jurisdiction === "FR" && parseSiren(first.registration_entity_id)) {
        siren = parseSiren(first.registration_entity_id);
      }
    } catch (err) {
      degradedSources.push({ source: "gleif", error: err.message });
    }
  }

  // 2. Non-FR native registry countries: NO, FI, CZ
  if (targetCountry === "NO" || targetCountry === "FI" || targetCountry === "CZ") {
    const queryVal =
      (targetCountry === "NO" && noOrgNr) ||
      (targetCountry === "FI" && fiId) ||
      (targetCountry === "CZ" && czIco) ||
      leiRecords[0]?.registration_entity_id ||
      leiRecords[0]?.legal_name ||
      effectiveId;
    try {
      const search = await searchCompanies({
        query: queryVal,
        country: targetCountry,
        page: 1,
        perPage: 3,
        fetchImpl,
      });
      company = search.results[0] || null;
    } catch (err) {
      degradedSources.push({ source: `registry_${targetCountry.toLowerCase()}`, error: err.message });
    }

    const tasks = [];
    const vatCandidate = parsedVat?.full || (targetCountry !== "NO" ? company?.vat_number_derived : null);
    if (includeVat && vatCandidate && parseVat(vatCandidate)) {
      tasks.push(
        validateViesVat({ vatNumber: vatCandidate, fetchImpl })
          .then((res) => {
            vat = res;
          })
          .catch((err) => {
            degradedSources.push({ source: "vies", error: err.message });
          })
      );
    }
    if (includeLei && leiRecords.length === 0 && company?.legal_name) {
      tasks.push(
        lookupGleifLei({ identifier: company.legal_name, limit: 3, fetchImpl })
          .then((res) => {
            leiRecords = res.records;
          })
          .catch((err) => {
            degradedSources.push({ source: "gleif", error: err.message });
          })
      );
    }
    await Promise.all(tasks);

    return {
      canonical_id: company?.canonical_id || (leiRecords[0]?.lei ? `lei:${leiRecords[0].lei}` : null),
      country: targetCountry,
      identifier_input: clean,
      company,
      vat,
      bodacc: null,
      lei: leiRecords,
      degraded_sources: degradedSources,
      fetched_at: new Date().toISOString(),
    };
  }

  // 3. Other non-FR EU27 VAT -> VIES + GLEIF
  if (parsedVat && parsedVat.countryCode !== "FR") {
    try {
      vat = await validateViesVat({ vatNumber: parsedVat.full, fetchImpl });
    } catch (err) {
      degradedSources.push({ source: "vies", error: err.message });
    }
    if (includeLei && vat?.name) {
      try {
        const gleif = await lookupGleifLei({ identifier: vat.name, limit: 3, fetchImpl });
        leiRecords = gleif.records;
      } catch (err) {
        degradedSources.push({ source: "gleif", error: err.message });
      }
    }
    return {
      canonical_id: `eu:${parsedVat.countryCode}:vat:${parsedVat.full}`,
      country: parsedVat.countryCode,
      identifier_input: clean,
      company: vat
        ? {
            legal_name: vat.name,
            country: parsedVat.countryCode,
            vat_number: parsedVat.full,
            vat_valid: vat.valid,
            address: { full: vat.address, country: parsedVat.countryCode },
            status: vat.valid ? "vat_active" : "vat_invalid",
            officers: [],
          }
        : null,
      vat,
      bodacc: null,
      lei: leiRecords,
      degraded_sources: degradedSources,
      fetched_at: new Date().toISOString(),
    };
  }

  // 4. French SIREN / FR VAT / default text query -> SIRENE primary lookup
  const sireneQuery = siren || leiRecords[0]?.legal_name || effectiveId;
  try {
    const search = await searchSirene({ query: sireneQuery, page: 1, perPage: 3, fetchImpl });
    company = (siren && search.results.find((r) => r.registry_id === siren)) || search.results[0] || null;
    if (company?.registry_id) {
      siren = company.registry_id;
    }
  } catch (err) {
    degradedSources.push({ source: "sirene", error: err.message });
  }

  // 5. Parallel enrichment: BODACC + VIES + GLEIF
  const tasks = [];
  if (includeBodacc && siren) {
    tasks.push(
      getBodacc({ sirenOrName: siren, limit: 10, fetchImpl })
        .then((res) => {
          bodacc = res;
        })
        .catch((err) => {
          degradedSources.push({ source: "bodacc", error: err.message });
        })
    );
  }
  const vatCandidate = parsedVat?.full || company?.vat_number_derived;
  if (includeVat && vatCandidate) {
    tasks.push(
      validateViesVat({ vatNumber: vatCandidate, fetchImpl })
        .then((res) => {
          vat = res;
        })
        .catch((err) => {
          degradedSources.push({ source: "vies", error: err.message });
        })
    );
  }
  if (includeLei && leiRecords.length === 0 && (siren || company?.legal_name)) {
    tasks.push(
      lookupGleifLei({ identifier: siren || company.legal_name, limit: 3, fetchImpl })
        .then((res) => {
          leiRecords = res.records;
        })
        .catch((err) => {
          degradedSources.push({ source: "gleif", error: err.message });
        })
    );
  }
  await Promise.all(tasks);

  return {
    canonical_id: company?.canonical_id || (siren ? `eu:FR:${siren}` : leiRecords[0]?.lei ? `lei:${leiRecords[0].lei}` : null),
    country: company?.country || leiRecords[0]?.jurisdiction || null,
    identifier_input: clean,
    company,
    vat,
    bodacc: bodacc
      ? {
          total_count: bodacc.total_count,
          insolvency_count: bodacc.insolvency_count,
          recent_records: bodacc.records,
        }
      : null,
    lei: leiRecords,
    degraded_sources: degradedSources,
    fetched_at: new Date().toISOString(),
  };
}

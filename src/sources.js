import {
  isLei,
  normalizeBodaccRecord,
  normalizeGleifRecord,
  normalizeSireneCompany,
  normalizeViesResult,
  parseSiren,
  parseVat,
} from "./normalize.js";

const DEFAULT_TIMEOUT_MS = 12000;
const USER_AGENT = "companygraph-eu/0.1.0 (+https://github.com/stephanet88/companygraph-eu)";

async function fetchJson(url, { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      },
      signal: controller.signal,
    });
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
    throw new Error(`Invalid EU VAT format: ${vatNumber}. Expected e.g. FR82383474814 or DE129274202`);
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
  includeBodacc = true,
  includeVat = true,
  includeLei = true,
  fetchImpl,
} = {}) {
  if (!identifier || !String(identifier).trim()) {
    throw new Error("identifier is required (SIREN, SIRET, EU VAT, LEI, or company name)");
  }
  const clean = String(identifier).trim();
  const degradedSources = [];
  let company = null;
  let vat = null;
  let bodacc = null;
  let leiRecords = [];

  const parsedVat = parseVat(clean);
  let siren = parseSiren(clean);

  // 1. If LEI provided, resolve GLEIF first to get legal name / local registry id
  if (isLei(clean)) {
    try {
      const gleif = await lookupGleifLei({ identifier: clean, limit: 1, fetchImpl });
      leiRecords = gleif.records;
      const first = leiRecords[0];
      if (first?.jurisdiction === "FR" && parseSiren(first.registration_entity_id)) {
        siren = parseSiren(first.registration_entity_id);
      }
    } catch (err) {
      degradedSources.push({ source: "gleif", error: err.message });
    }
  }

  // 2. If non-FR EU VAT provided, validate VIES directly and enrich via GLEIF name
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

  // 3. French SIREN / FR VAT / text query -> SIRENE primary lookup
  const sireneQuery = siren || (leiRecords[0]?.legal_name || clean);
  try {
    const search = await searchSirene({ query: sireneQuery, page: 1, perPage: 3, fetchImpl });
    company = (siren && search.results.find((r) => r.registry_id === siren)) || search.results[0] || null;
    if (company?.registry_id) {
      siren = company.registry_id;
    }
  } catch (err) {
    degradedSources.push({ source: "sirene", error: err.message });
  }

  // 4. Parallel enrichment: BODACC + VIES + GLEIF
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
    canonical_id: company?.canonical_id || (siren ? `eu:FR:${siren}` : (leiRecords[0]?.lei ? `lei:${leiRecords[0].lei}` : null)),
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

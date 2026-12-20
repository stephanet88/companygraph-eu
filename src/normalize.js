import { createHash } from "node:crypto";

export const EU_VAT_COUNTRIES = new Set([
  "AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "EL", "ES",
  "FI", "FR", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT",
  "NL", "PL", "PT", "RO", "SE", "SI", "SK", "XI",
]);

export function canonicalJson(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalJson).join(",") + "]";
  }
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(value[k])).join(",") + "}";
}

export function sha256Hex(value) {
  const input = typeof value === "string" ? value : canonicalJson(value);
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export function parseVat(raw) {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (cleaned.length < 4) return null;
  let countryCode = cleaned.slice(0, 2);
  if (countryCode === "GR") countryCode = "EL";
  if (!EU_VAT_COUNTRIES.has(countryCode)) return null;
  const vatNumber = cleaned.slice(2);
  if (vatNumber.length < 2 || vatNumber.length > 14) return null;
  return { countryCode, vatNumber, full: `${countryCode}${vatNumber}` };
}

export function computeFrenchVatFromSiren(siren) {
  if (!/^\d{9}$/.test(String(siren || ""))) return null;
  const n = Number(siren);
  const key = String((12 + 3 * (n % 97)) % 97).padStart(2, "0");
  return `FR${key}${siren}`;
}

export function parseSiren(raw) {
  if (!raw) return null;
  const cleaned = String(raw).toUpperCase().replace(/[\s.-]/g, "");
  if (/^\d{9}$/.test(cleaned)) return cleaned;
  if (/^\d{14}$/.test(cleaned)) return cleaned.slice(0, 9);
  const frVat = /^FR[A-Z0-9]{2}(\d{9})$/.exec(cleaned);
  if (frVat) return frVat[1];
  return null;
}

export function isLei(raw) {
  if (!raw || typeof raw !== "string") return false;
  const cleaned = raw.trim().toUpperCase();
  return /^[A-Z0-9]{18}[0-9]{2}$/.test(cleaned);
}

function normalizeOfficer(d) {
  const isOrg = d.type_dirigeant === "personne morale" || Boolean(d.denomination);
  const name = isOrg
    ? (d.denomination || "").trim()
    : [d.prenoms || "", d.nom || ""].filter(Boolean).join(" ").trim();
  return {
    name: name || null,
    role: d.qualite || null,
    type: isOrg ? "organization" : "person",
    siren: d.siren || null,
    birth_year_month: d.date_de_naissance || null,
    nationality: d.nationalite || null,
  };
}

export function normalizeSireneCompany(raw, fetchedAt, sourceUrl) {
  const siren = raw.siren || null;
  const siege = raw.siege || {};
  const officers = Array.isArray(raw.dirigeants)
    ? raw.dirigeants
        .map(normalizeOfficer)
        .filter((o) => o.name)
        .sort((a, b) => `${a.name}|${a.role}`.localeCompare(`${b.name}|${b.role}`))
    : [];

  const statusCode = raw.etat_administratif || siege.etat_administratif || null;
  const status = statusCode === "A" ? "active" : statusCode === "C" ? "closed" : statusCode || "unknown";

  return {
    canonical_id: siren ? `eu:FR:${siren}` : null,
    country: "FR",
    registry: "INSEE_SIRENE_RNE",
    registry_id: siren,
    siret_hq: siege.siret || null,
    legal_name: raw.nom_complet || raw.nom_raison_sociale || null,
    status,
    legal_form_code: raw.nature_juridique || null,
    naf_code: raw.activite_principale || siege.activite_principale || null,
    incorporation_date: raw.date_creation || siege.date_creation || null,
    last_updated: raw.date_mise_a_jour || null,
    employee_band: raw.tranche_effectif_salarie || null,
    vat_number_derived: computeFrenchVatFromSiren(siren),
    address: {
      full: siege.adresse || null,
      postal_code: siege.code_postal || null,
      city: siege.libelle_commune || null,
      country: "FR",
      latitude: siege.latitude ? Number(siege.latitude) : null,
      longitude: siege.longitude ? Number(siege.longitude) : null,
    },
    officers,
    provenance: {
      source: "recherche-entreprises.api.gouv.fr",
      source_url: sourceUrl,
      license: "Licence Ouverte / Etalab 2.0",
      fetched_at: fetchedAt,
      raw_hash: sha256Hex(raw),
    },
  };
}

const INSOLVENCY_RE = /proc[eé]dure|liquidation|redressement|sauvegarde|faillite|insolv|jugement d'ouverture|cl[oô]ture pour insuffisance/i;

export function normalizeBodaccRecord(raw, fetchedAt, sourceUrl) {
  let siren = null;
  if (Array.isArray(raw.registre) && raw.registre.length > 0) {
    for (const r of raw.registre) {
      const m = String(r).replace(/\s+/g, "").match(/\d{9}/);
      if (m) {
        siren = m[0];
        break;
      }
    }
  }
  const family = raw.familleavis_lib || raw.familleavis || null;
  const type = raw.typeavis_lib || raw.typeavis || null;
  const details = raw.jugement || raw.modificationsgenerales || raw.radiationaurcs || raw.listepersonnes || null;
  const combinedText = `${family || ""} ${type || ""} ${typeof details === "string" ? details : JSON.stringify(details || "")}`;

  return {
    id: raw.id || null,
    publication_date: raw.dateparution || null,
    registry_id: siren,
    country: "FR",
    company_name: raw.commercant || null,
    city: raw.ville || null,
    department: raw.numerodepartement || null,
    court: raw.tribunal || null,
    family,
    type,
    is_insolvency: INSOLVENCY_RE.test(combinedText),
    summary: typeof details === "string" ? details.slice(0, 600) : null,
    source_notice_url: raw.url_complete || null,
    provenance: {
      source: "bodacc-datadila.opendatasoft.com",
      source_url: sourceUrl,
      license: "Licence Ouverte / Etalab 2.0",
      fetched_at: fetchedAt,
      raw_hash: sha256Hex(raw),
    },
  };
}

export function normalizeViesResult(raw, countryCode, vatNumber, fetchedAt, sourceUrl) {
  const cleanField = (v) => {
    if (!v || typeof v !== "string") return null;
    const trimmed = v.trim();
    return trimmed === "---" || trimmed === "" ? null : trimmed;
  };
  return {
    vat_number: `${countryCode}${vatNumber}`,
    country_code: countryCode,
    valid: Boolean(raw.isValid),
    user_error: raw.userError || null,
    request_date: raw.requestDate || null,
    name: cleanField(raw.name),
    address: cleanField(raw.address),
    provenance: {
      source: "ec.europa.eu/taxation_customs/vies",
      source_url: sourceUrl,
      license: "European Commission VIES Public Service",
      fetched_at: fetchedAt,
      raw_hash: sha256Hex(raw),
    },
  };
}

export function normalizeGleifRecord(raw, fetchedAt, sourceUrl) {
  const attrs = raw.attributes || {};
  const ent = attrs.entity || {};
  const reg = attrs.registration || {};
  const legalAddr = ent.legalAddress || {};
  const regAuth = ent.registeredAt || {};
  return {
    lei: attrs.lei || raw.id || null,
    legal_name: ent.legalName?.name || null,
    status: ent.status || null,
    jurisdiction: ent.jurisdiction || null,
    category: ent.category || null,
    registration_status: reg.status || null,
    initial_registration_date: reg.initialRegistrationDate || null,
    last_update_date: reg.lastUpdateDate || null,
    next_renewal_date: reg.nextRenewalDate || null,
    registration_authority_id: regAuth.id || null,
    registration_entity_id: ent.registeredAs || null,
    address: {
      lines: legalAddr.addressLines || [],
      city: legalAddr.city || null,
      postal_code: legalAddr.postalCode || null,
      country: legalAddr.country || null,
    },
    provenance: {
      source: "api.gleif.org",
      source_url: sourceUrl,
      license: "CC0 1.0 Universal (GLEIF)",
      fetched_at: fetchedAt,
      raw_hash: sha256Hex(raw),
    },
  };
}

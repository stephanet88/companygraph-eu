import { createHash } from "node:crypto";

export const EU_VAT_COUNTRIES = new Set([
  "AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "EL", "ES",
  "FI", "FR", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT",
  "NL", "PL", "PT", "RO", "SE", "SI", "SK", "XI",
]);

export const SUPPORTED_REGISTRY_COUNTRIES = new Set(["FR", "NO", "FI", "CZ"]);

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

export function parseNorwegianOrgNr(raw) {
  if (!raw) return null;
  const cleaned = String(raw).toUpperCase().replace(/[\s.-]/g, "");
  const m = /^(?:NO)?(\d{9})(?:MVA)?$/.exec(cleaned);
  return m ? m[1] : null;
}

export function parseFinnishBusinessId(raw) {
  if (!raw) return null;
  const trimmed = String(raw).trim().toUpperCase();
  const hyphen = /^(?:FI)?(\d{7})-(\d)$/.exec(trimmed.replace(/\s+/g, ""));
  if (hyphen) return `${hyphen[1]}-${hyphen[2]}`;
  const fiVat = /^FI(\d{7})(\d)$/.exec(trimmed.replace(/[\s.-]/g, ""));
  if (fiVat) return `${fiVat[1]}-${fiVat[2]}`;
  return null;
}

export function parseCzechIco(raw) {
  if (!raw) return null;
  const cleaned = String(raw).toUpperCase().replace(/[\s.-]/g, "");
  const m = /^(?:CZ)?(\d{8})$/.exec(cleaned);
  return m ? m[1] : null;
}

export function parseCountryPrefixedId(raw) {
  if (!raw || typeof raw !== "string") return null;
  const m = /^(?:eu:)?([A-Z]{2}):([A-Z0-9-]+)$/i.exec(raw.trim());
  if (!m) return null;
  const country = m[1].toUpperCase();
  if (!SUPPORTED_REGISTRY_COUNTRIES.has(country)) return null;
  return { country, id: m[2].trim() };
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

// INSEE swaps NAF Rev. 2 for NAF 2025 inside the same field on 5 or 6 Jan 2027. The last letter tells them apart:
// Rev. 2 uses A to F and Z, NAF 2025 uses later letters and Y. Older lists (74.1G) stay null.
export function nafVersion(code) {
  const letter = /^\d{2}\.\d{2}([A-Z])$/.exec(code || "")?.[1];
  if (!letter) return null;
  return /[A-FZ]/.test(letter) ? "NAFRev2" : "NAF25";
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

  const finances = raw.finances && typeof raw.finances === "object"
    ? Object.entries(raw.finances)
        .sort(([a], [b]) => b.localeCompare(a))
        .slice(0, 5)
        .map(([year, vals]) => ({
          year,
          revenue_eur: vals?.ca ?? null,
          net_income_eur: vals?.resultat_net ?? null,
        }))
    : [];

  const nafCode = raw.activite_principale || siege.activite_principale || null;

  return {
    canonical_id: siren ? `eu:FR:${siren}` : null,
    country: "FR",
    registry: "INSEE_SIRENE_RNE",
    registry_id: siren,
    siret_hq: siege.siret || null,
    legal_name: raw.nom_complet || raw.nom_raison_sociale || null,
    status,
    legal_form_code: raw.nature_juridique || null,
    naf_code: nafCode,
    naf_version: nafVersion(nafCode),
    naf_code_2025: raw.activite_principale_naf25 || (nafVersion(nafCode) === "NAF25" ? nafCode : null),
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
    finances,
    provenance: {
      source: "recherche-entreprises.api.gouv.fr",
      source_url: sourceUrl,
      license: "Licence Ouverte / Etalab 2.0",
      fetched_at: fetchedAt,
      raw_hash: sha256Hex(raw),
    },
  };
}

export function normalizeBrregCompany(raw, fetchedAt, sourceUrl) {
  const orgNr = raw.organisasjonsnummer || null;
  const addr = raw.forretningsadresse || raw.postadresse || {};
  const lines = Array.isArray(addr.adresse) ? addr.adresse.filter(Boolean) : [];
  const fullAddress = [
    ...lines,
    [addr.postnummer, addr.poststed].filter(Boolean).join(" "),
    addr.land || "Norway",
  ]
    .filter(Boolean)
    .join(", ");

  let status = "active";
  if (raw.konkurs) status = "bankrupt";
  else if (raw.underAvvikling || raw.underTvangsavviklingEllerTvangsopplosning) status = "liquidation";

  return {
    canonical_id: orgNr ? `eu:NO:${orgNr}` : null,
    country: "NO",
    registry: "BRREG_ENHET",
    registry_id: orgNr,
    legal_name: raw.navn || null,
    status,
    insolvency_flags: {
      bankrupt: Boolean(raw.konkurs),
      under_liquidation: Boolean(raw.underAvvikling),
      forced_dissolution: Boolean(raw.underTvangsavviklingEllerTvangsopplosning),
    },
    legal_form_code: raw.organisasjonsform?.kode || null,
    legal_form_label: raw.organisasjonsform?.beskrivelse || null,
    nace_code: raw.naeringskode1?.kode || null,
    nace_label: raw.naeringskode1?.beskrivelse || null,
    incorporation_date: raw.stiftelsesdato || raw.registreringsdatoEnhetsregisteret || null,
    employees: typeof raw.antallAnsatte === "number" ? raw.antallAnsatte : null,
    last_annual_accounts_year: raw.sisteInnsendteAarsregnskap || null,
    vat_registered: Boolean(raw.registrertIMvaregisteret),
    vat_number_derived: orgNr && raw.registrertIMvaregisteret ? `NO${orgNr}MVA` : null,
    website: raw.hjemmeside || null,
    address: {
      full: fullAddress || null,
      postal_code: addr.postnummer || null,
      city: addr.poststed || addr.kommune || null,
      country: addr.landkode || "NO",
    },
    officers: [],
    provenance: {
      source: "data.brreg.no/enhetsregisteret",
      source_url: sourceUrl,
      license: "Norwegian Licence for Open Government Data (NLOD 2.0)",
      fetched_at: fetchedAt,
      raw_hash: sha256Hex(raw),
    },
  };
}

export function normalizePrhCompany(raw, fetchedAt, sourceUrl) {
  const businessId = raw.businessId?.value || null;
  const names = Array.isArray(raw.names) ? raw.names : [];
  const activePrimaryName =
    names.find((n) => String(n.type) === "1" && !n.endDate) ||
    names.find((n) => !n.endDate) ||
    names[0] ||
    null;

  const addresses = Array.isArray(raw.addresses) ? raw.addresses : [];
  const addr = addresses.find((a) => a.type === 1) || addresses[0] || {};
  const postOffice = Array.isArray(addr.postOffices)
    ? (addr.postOffices.find((p) => p.languageCode === "1") || addr.postOffices[0])?.city || null
    : null;
  const fullAddress = [
    [addr.street, addr.buildingNumber].filter(Boolean).join(" ").trim(),
    [addr.postCode, postOffice].filter(Boolean).join(" ").trim(),
    "Finland",
  ]
    .filter(Boolean)
    .join(", ");

  const forms = Array.isArray(raw.companyForms) ? raw.companyForms : [];
  const activeForm = forms.find((f) => !f.endDate) || forms[0] || null;
  const formDesc = Array.isArray(activeForm?.descriptions)
    ? (activeForm.descriptions.find((d) => d.languageCode === "3") || activeForm.descriptions[0])?.description || null
    : null;

  const mainLine = raw.mainBusinessLine || null;
  const naceDesc = Array.isArray(mainLine?.descriptions)
    ? (mainLine.descriptions.find((d) => d.languageCode === "3") || mainLine.descriptions[0])?.description || null
    : null;

  const vatNumber = businessId && /^\d{7}-\d$/.test(businessId) ? `FI${businessId.replace("-", "")}` : null;
  const status = raw.endDate ? "closed" : raw.status === "2" ? "active" : "active";

  return {
    canonical_id: businessId ? `eu:FI:${businessId}` : null,
    country: "FI",
    registry: "FI_PRH_YTJ",
    registry_id: businessId,
    eu_id: raw.euId?.value || null,
    legal_name: activePrimaryName?.name || null,
    status,
    legal_form_code: activeForm?.type || null,
    legal_form_label: formDesc,
    nace_code: mainLine?.type || null,
    nace_label: naceDesc,
    incorporation_date: raw.businessId?.registrationDate || raw.registrationDate || null,
    last_updated: raw.lastModified || null,
    vat_number_derived: vatNumber,
    website: raw.website?.url || null,
    address: {
      full: fullAddress || null,
      postal_code: addr.postCode || null,
      city: postOffice,
      country: "FI",
    },
    officers: [],
    provenance: {
      source: "avoindata.prh.fi/opendata-ytj-api/v3",
      source_url: sourceUrl,
      license: "CC BY 4.0 (Finnish Patent and Registration Office PRH)",
      fetched_at: fetchedAt,
      raw_hash: sha256Hex(raw),
    },
  };
}

export function normalizeAresCompany(raw, fetchedAt, sourceUrl) {
  const ico = raw.ico ? String(raw.ico).padStart(8, "0") : null;
  const sidlo = raw.sidlo || {};
  const regMap = raw.seznamRegistraci || {};
  const insolvencyState = regMap.stavZdrojeIr || null;
  const hasInsolvency = insolvencyState === "AKTIVNI";
  const status = raw.datumZaniku ? "closed" : hasInsolvency ? "insolvency" : "active";

  return {
    canonical_id: ico ? `eu:CZ:${ico}` : null,
    country: "CZ",
    registry: "CZ_MF_ARES",
    registry_id: ico,
    legal_name: raw.obchodniJmeno || null,
    status,
    insolvency_flags: {
      insolvency_register_state: insolvencyState,
      is_insolvency_active: hasInsolvency,
    },
    legal_form_code: raw.pravniForma || null,
    nace_codes: Array.isArray(raw.czNace) ? raw.czNace.slice(0, 10) : [],
    incorporation_date: raw.datumVzniku || null,
    last_updated: raw.datumAktualizace || null,
    vat_number_derived: raw.dic || (ico ? `CZ${ico}` : null),
    address: {
      full: sidlo.textovaAdresa || null,
      postal_code: sidlo.psc ? String(sidlo.psc) : null,
      city: sidlo.nazevObce || null,
      country: sidlo.kodStatu || "CZ",
    },
    officers: [],
    provenance: {
      source: "ares.gov.cz/ekonomicke-subjekty-v-be/rest",
      source_url: sourceUrl,
      license: "Czech Ministry of Finance ARES Open Public Register",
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

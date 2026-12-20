import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { sha256Hex } from "./normalize.js";
import { getCompanyProfile } from "./sources.js";

export function defaultStatePath() {
  return process.env.COMPANYGRAPH_STATE_PATH || join(homedir(), ".companygraph", "state.json");
}

export function loadState(statePath = defaultStatePath()) {
  if (!existsSync(statePath)) {
    return { version: 1, watches: {}, events: [] };
  }
  const parsed = JSON.parse(readFileSync(statePath, "utf8"));
  return {
    version: 1,
    watches: parsed.watches || {},
    events: Array.isArray(parsed.events) ? parsed.events : [],
  };
}

export function saveState(state, statePath = defaultStatePath()) {
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n", "utf8");
}

export function buildComparableSnapshot(profile) {
  const officers = (profile.company?.officers || [])
    .map((o) => `${o.name || ""}|${o.role || ""}`)
    .sort();
  const bodaccIds = (profile.bodacc?.recent_records || [])
    .map((r) => ({
      id: r.id,
      date: r.publication_date,
      family: r.family,
      type: r.type,
      is_insolvency: Boolean(r.is_insolvency),
    }))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return {
    canonical_id: profile.canonical_id,
    legal_name: profile.company?.legal_name || null,
    status: profile.company?.status || null,
    address: profile.company?.address?.full || null,
    vat_number: profile.vat?.vat_number || profile.company?.vat_number_derived || null,
    vat_valid: profile.vat ? Boolean(profile.vat.valid) : null,
    officers,
    bodacc_records: bodaccIds,
  };
}

export function diffSnapshots(prev, next, detectedAt = new Date().toISOString()) {
  const events = [];
  const entityId = next.canonical_id || prev.canonical_id;

  if (prev.legal_name !== next.legal_name) {
    events.push({
      type: "company.name_changed",
      canonical_id: entityId,
      detected_at: detectedAt,
      before: prev.legal_name,
      after: next.legal_name,
    });
  }
  if (prev.status !== next.status) {
    events.push({
      type: "company.status_changed",
      canonical_id: entityId,
      detected_at: detectedAt,
      before: prev.status,
      after: next.status,
    });
  }
  if (prev.address !== next.address) {
    events.push({
      type: "company.address_changed",
      canonical_id: entityId,
      detected_at: detectedAt,
      before: prev.address,
      after: next.address,
    });
  }
  if (prev.vat_valid !== null && next.vat_valid !== null && prev.vat_valid !== next.vat_valid) {
    events.push({
      type: "vat.status_changed",
      canonical_id: entityId,
      detected_at: detectedAt,
      vat_number: next.vat_number,
      before: prev.vat_valid,
      after: next.vat_valid,
    });
  }

  const prevOfficers = new Set(prev.officers || []);
  const nextOfficers = new Set(next.officers || []);
  for (const o of nextOfficers) {
    if (!prevOfficers.has(o)) {
      const [name, role] = o.split("|");
      events.push({
        type: "officer.added",
        canonical_id: entityId,
        detected_at: detectedAt,
        officer: { name, role: role || null },
      });
    }
  }
  for (const o of prevOfficers) {
    if (!nextOfficers.has(o)) {
      const [name, role] = o.split("|");
      events.push({
        type: "officer.removed",
        canonical_id: entityId,
        detected_at: detectedAt,
        officer: { name, role: role || null },
      });
    }
  }

  const prevBodaccIds = new Set((prev.bodacc_records || []).map((r) => r.id));
  for (const rec of next.bodacc_records || []) {
    if (rec.id && !prevBodaccIds.has(rec.id)) {
      events.push({
        type: rec.is_insolvency ? "insolvency.filed" : "filing.published",
        canonical_id: entityId,
        detected_at: detectedAt,
        record: rec,
      });
    }
  }

  return events;
}

export async function watchCompany({ identifier, statePath = defaultStatePath(), fetchImpl } = {}) {
  const profile = await getCompanyProfile({ identifier, fetchImpl });
  if (!profile.canonical_id) {
    throw new Error(`Could not resolve canonical company for identifier: ${identifier}`);
  }
  const snapshot = buildComparableSnapshot(profile);
  const snapshotHash = sha256Hex(snapshot);
  const state = loadState(statePath);
  const existing = state.watches[profile.canonical_id];
  const now = new Date().toISOString();

  let newEvents = [];
  if (existing && existing.snapshot_hash !== snapshotHash) {
    newEvents = diffSnapshots(existing.snapshot, snapshot, now);
    state.events.push(...newEvents);
  }

  state.watches[profile.canonical_id] = {
    canonical_id: profile.canonical_id,
    identifier: String(identifier).trim(),
    legal_name: snapshot.legal_name,
    created_at: existing?.created_at || now,
    last_checked_at: now,
    snapshot_hash: snapshotHash,
    snapshot,
  };
  saveState(state, statePath);

  return {
    watch: state.watches[profile.canonical_id],
    already_watched: Boolean(existing),
    new_events: newEvents,
  };
}

export async function checkWatchChanges({
  identifier = null,
  refresh = true,
  statePath = defaultStatePath(),
  fetchImpl,
} = {}) {
  const state = loadState(statePath);
  const keys = Object.keys(state.watches);
  const targetKeys = identifier
    ? keys.filter(
        (k) =>
          k === identifier ||
          state.watches[k].identifier === identifier ||
          k.endsWith(`:${identifier}`)
      )
    : keys;

  const newEvents = [];
  const errors = [];

  if (refresh) {
    const now = new Date().toISOString();
    for (const key of targetKeys) {
      const watch = state.watches[key];
      try {
        const profile = await getCompanyProfile({ identifier: watch.identifier, fetchImpl });
        const nextSnapshot = buildComparableSnapshot(profile);
        const nextHash = sha256Hex(nextSnapshot);
        if (nextHash !== watch.snapshot_hash) {
          const diffs = diffSnapshots(watch.snapshot, nextSnapshot, now);
          newEvents.push(...diffs);
          state.events.push(...diffs);
          watch.snapshot = nextSnapshot;
          watch.snapshot_hash = nextHash;
          watch.legal_name = nextSnapshot.legal_name;
        }
        watch.last_checked_at = now;
      } catch (err) {
        errors.push({ canonical_id: key, error: err.message });
      }
    }
    saveState(state, statePath);
  }

  const matchingHistory = identifier
    ? state.events.filter((e) => targetKeys.includes(e.canonical_id))
    : state.events;

  return {
    watched_count: targetKeys.length,
    new_events_count: newEvents.length,
    new_events: newEvents,
    all_events: matchingHistory.slice(-50),
    errors,
  };
}

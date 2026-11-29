(function (root) {
  "use strict";

  const KEY = "studentFoodPlanner.nutrition.tracking";
  const LEGACY_KEY = "studentFoodPlanner.nutrition.weightEntries";
  const BACKUP_PREFIX = "studentFoodPlanner.nutrition.tracking.backup.v";
  const APP_ID = "maia-nutrition-meal-planner";
  const SCHEMA_VERSION = 1;

  const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const validDate = value => typeof value === "string" && !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString() === value;
  const validRecord = record => isObject(record) && typeof record.id === "string" &&
    /^[A-Za-z0-9_-]{1,100}$/.test(record.id) && record.metric === "weight" &&
    validDate(record.date) && Number.isFinite(record.value) && record.value > 0 &&
    record.unit === "kg" && typeof record.source === "string" &&
    /^[A-Za-z0-9_-]{1,40}$/.test(record.source);

  function validateDataset(value) {
    if (!isObject(value) || value.schemaVersion !== SCHEMA_VERSION || !Array.isArray(value.records) ||
        !value.records.every(validRecord) || new Set(value.records.map(record => record.id)).size !== value.records.length) {
      throw new Error("Tracking data is invalid or uses an unsupported schema version.");
    }
    return value;
  }

  function validateExport(value) {
    if (!isObject(value) || value.appId !== APP_ID || !validDate(value.exportedAt)) {
      throw new Error("This is not a valid nutrition Tracking backup.");
    }
    return validateDataset(value);
  }

  function legacyRecords(raw) {
    if (raw === null) return [];
    const entries = JSON.parse(raw);
    if (!Array.isArray(entries)) throw new Error("Old Weight data is invalid; it has been left untouched.");
    return entries.map((entry, index) => {
      if (!isObject(entry) || !validDate(entry.date) || !Number.isFinite(entry.weight) || entry.weight <= 0) {
        throw new Error("Old Weight data is invalid; it has been left untouched.");
      }
      return { id: `legacy-weight-${index}-${Date.parse(entry.date)}`, metric: "weight",
        date: entry.date, value: entry.weight, unit: "kg", source: "legacy_weight" };
    });
  }

  function open(storage) {
    const raw = storage.getItem(KEY);
    if (raw !== null) return new Store(storage, raw, validateDataset(JSON.parse(raw)));
    const records = legacyRecords(storage.getItem(LEGACY_KEY));
    const data = { schemaVersion: SCHEMA_VERSION, records };
    const next = JSON.stringify(data);
    storage.setItem(KEY, next);
    return new Store(storage, next, data);
  }

  class Store {
    constructor(storage, raw, data) {
      this.storage = storage;
      this.raw = raw;
      this.data = data;
    }

    commit(data) {
      validateDataset(data);
      if (this.storage.getItem(KEY) !== this.raw) throw new Error("Tracking changed in another tab. Reload before editing.");
      const next = JSON.stringify(data);
      this.storage.setItem(KEY, next);
      this.raw = next;
      this.data = data;
    }

    add(value, date, id = root.crypto?.randomUUID?.()) {
      if (!id) throw new Error("A secure record ID is unavailable.");
      const record = { id, metric: "weight", date, value, unit: "kg", source: "manual" };
      if (!validRecord(record)) throw new Error("Enter a valid weight and date.");
      if (this.data.records.some(item => item.id === id)) throw new Error("Record ID already exists.");
      this.commit({ schemaVersion: SCHEMA_VERSION, records: [...this.data.records, record] });
      return record;
    }

    edit(id, value, date) {
      const index = this.data.records.findIndex(item => item.id === id);
      if (index < 0) throw new Error("Record no longer exists.");
      const record = { ...this.data.records[index], value, date };
      if (!validRecord(record)) throw new Error("Enter a valid weight and date.");
      const records = [...this.data.records];
      records[index] = record;
      this.commit({ schemaVersion: SCHEMA_VERSION, records });
    }

    remove(id) {
      if (!this.data.records.some(item => item.id === id)) throw new Error("Record no longer exists.");
      this.commit({ schemaVersion: SCHEMA_VERSION, records: this.data.records.filter(item => item.id !== id) });
    }

    exportJson(now = new Date()) {
      return JSON.stringify({ appId: APP_ID, schemaVersion: SCHEMA_VERSION,
        exportedAt: now.toISOString(), records: this.data.records }, null, 2);
    }

    importJson(text) {
      const incoming = validateExport(JSON.parse(text));
      const existing = new Map(this.data.records.map(record => [record.id, record]));
      const additions = [];
      for (const record of incoming.records) {
        if (existing.has(record.id)) {
          if (JSON.stringify(existing.get(record.id)) !== JSON.stringify(record)) {
            throw new Error(`Record ${record.id} conflicts with saved data; nothing was imported.`);
          }
        } else {
          additions.push(record);
        }
      }
      if (additions.length) this.commit({ schemaVersion: SCHEMA_VERSION, records: [...this.data.records, ...additions] });
      return additions.length;
    }
  }

  // Future schema upgrades must call this before replacing the canonical value.
  function migrateSchema(storage, transform) {
    const raw = storage.getItem(KEY);
    if (raw === null) throw new Error("No Tracking data to migrate.");
    const old = JSON.parse(raw);
    if (!Number.isInteger(old?.schemaVersion) || old.schemaVersion < 0 || old.schemaVersion > SCHEMA_VERSION) {
      throw new Error("Unknown Tracking schema.");
    }
    if (old.schemaVersion === SCHEMA_VERSION) return validateDataset(old);
    const backupKey = `${BACKUP_PREFIX}${old.schemaVersion}`;
    const backup = storage.getItem(backupKey);
    if (backup !== null && backup !== raw) throw new Error("A different migration backup already exists.");
    if (backup === null) storage.setItem(backupKey, raw);
    const upgraded = validateDataset(transform(old));
    if (storage.getItem(KEY) !== raw) throw new Error("Tracking changed during migration.");
    storage.setItem(KEY, JSON.stringify(upgraded));
    return upgraded;
  }

  function changeOverDays(records, days) {
    const ordered = records.filter(record => record.metric === "weight").sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    const latest = ordered.at(-1);
    if (!latest) return null;
    const cutoff = Date.parse(latest.date) - days * 86400000;
    const baseline = ordered.filter(record => Date.parse(record.date) <= cutoff).at(-1);
    return baseline ? Math.round((latest.value - baseline.value) * 10) / 10 : null;
  }

  function weightRange(records, days = 30) {
    if (days !== null && ![30, 90, 180].includes(days)) throw new Error("Invalid chart range.");
    const ordered = records.filter(record => record.metric === "weight")
      .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    if (!ordered.length) return { points: [], start: null, end: null };
    const end = Date.parse(ordered.at(-1).date);
    const start = days === null ? Date.parse(ordered[0].date) : end - days * 86400000;
    return { points: ordered.filter(record => Date.parse(record.date) >= start), start, end };
  }

  const api = { KEY, LEGACY_KEY, APP_ID, SCHEMA_VERSION, open, validateDataset, validateExport,
    migrateSchema, changeOverDays, weightRange };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TrackingModel = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

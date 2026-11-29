(function (root) {
  "use strict";

  const KEY = "studentFoodPlanner.nutrition.tracking";
  const LEGACY_KEY = "studentFoodPlanner.nutrition.weightEntries";
  const BACKUP_PREFIX = "studentFoodPlanner.nutrition.tracking.backup.v";
  const APP_ID = "maia-nutrition-meal-planner";
  const SCHEMA_VERSION = 3;
  const DAILY_METRICS = ["plan_followed", "gym_attendance", "water_litres"];
  const V2_DAILY_METRICS = ["plan_followed", "gym_attendance", "water_cups"];

  const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const validDate = value => typeof value === "string" && !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString() === value;
  const validDay = day => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    !Number.isNaN(Date.parse(`${day}T00:00:00.000Z`)) &&
    new Date(`${day}T00:00:00.000Z`).toISOString().slice(0, 10) === day;
  const validBase = record => isObject(record) && typeof record.id === "string" &&
    /^[A-Za-z0-9_-]{1,100}$/.test(record.id) && validDate(record.date) &&
    typeof record.source === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(record.source);
  const validWeight = record => validBase(record) && record.metric === "weight" &&
    Number.isFinite(record.value) && record.value > 0 && record.unit === "kg";
  const validDailyFor = (record, metrics, waterMetric, waterUnit) => validBase(record) && validDay(record.day) &&
    metrics.includes(record.metric) &&
    (record.metric === waterMetric
      ? Number.isFinite(record.value) && record.value >= 0 && record.unit === waterUnit
      : typeof record.value === "boolean" && record.unit === "yes_no");
  const validDaily = record => validDailyFor(record, DAILY_METRICS, "water_litres", "litres");
  const validV2Daily = record => validDailyFor(record, V2_DAILY_METRICS, "water_cups", "cups");
  const validRecord = record => validWeight(record) || validDaily(record);

  function validateV1Dataset(value) {
    if (!isObject(value) || value.schemaVersion !== 1 || !Array.isArray(value.records) ||
        !value.records.every(validWeight) || new Set(value.records.map(record => record.id)).size !== value.records.length) {
      throw new Error("Tracking v1 data is invalid.");
    }
    return value;
  }

  function validateVersion(value, version, recordValid, dailyMetrics) {
    if (!isObject(value) || value.schemaVersion !== version || !Array.isArray(value.records) ||
        !value.records.every(recordValid) || new Set(value.records.map(record => record.id)).size !== value.records.length ||
        new Set(value.records.filter(record => dailyMetrics.includes(record.metric))
          .map(record => `${record.metric}:${record.day}`)).size !==
          value.records.filter(record => dailyMetrics.includes(record.metric)).length) {
      throw new Error("Tracking data is invalid or uses an unsupported schema version.");
    }
    return value;
  }

  const validateDataset = value => validateVersion(value, SCHEMA_VERSION, validRecord, DAILY_METRICS);
  const validateV2Dataset = value => validateVersion(value, 2,
    record => validWeight(record) || validV2Daily(record), V2_DAILY_METRICS);

  function validateExport(value) {
    if (!isObject(value) || value.appId !== APP_ID || !validDate(value.exportedAt)) {
      throw new Error("This is not a valid nutrition Tracking backup.");
    }
    if (value.schemaVersion === 1) {
      validateV1Dataset(value);
      return { ...value, schemaVersion: SCHEMA_VERSION };
    }
    if (value.schemaVersion === 2) {
      validateV2Dataset(value);
      return { ...value, schemaVersion: SCHEMA_VERSION,
        records: value.records.filter(record => record.metric !== "water_cups") };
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
    if (raw !== null) {
      const value = JSON.parse(raw);
      if (value?.schemaVersion === 1 || value?.schemaVersion === 2) {
        migrateSchema(storage);
        if (value.schemaVersion === 1) migrateSchema(storage);
      }
      const current = storage.getItem(KEY);
      return new Store(storage, current, validateDataset(JSON.parse(current)));
    }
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

    saveDaily(day, values) {
      if (!validDay(day) || !isObject(values) ||
          DAILY_METRICS.some(metric => !Object.hasOwn(values, metric) ||
            (values[metric] !== null && (metric === "water_litres"
              ? !Number.isFinite(values[metric]) || values[metric] < 0
              : typeof values[metric] !== "boolean")))) {
        throw new Error("Enter valid daily progress values and date.");
      }
      const records = this.data.records.filter(record =>
        !DAILY_METRICS.includes(record.metric) || record.day !== day);
      for (const metric of DAILY_METRICS) {
        if (values[metric] === null) continue;
        const previous = this.data.records.find(record => record.metric === metric && record.day === day);
        records.push(previous
          ? { ...previous, value: values[metric] }
          : { id: `daily-${metric}-${day}`, metric, day, date: `${day}T12:00:00.000Z`,
            value: values[metric], unit: metric === "water_litres" ? "litres" : "yes_no", source: "manual" });
      }
      this.commit({ schemaVersion: SCHEMA_VERSION, records });
    }

    exportJson(now = new Date()) {
      return JSON.stringify({ appId: APP_ID, schemaVersion: SCHEMA_VERSION,
        exportedAt: now.toISOString(), records: this.data.records }, null, 2);
    }

    importJson(text) {
      const incoming = validateExport(JSON.parse(text));
      const existing = new Map(this.data.records.map(record => [record.id, record]));
      const daily = new Map(this.data.records.filter(record => DAILY_METRICS.includes(record.metric))
        .map(record => [`${record.metric}:${record.day}`, record]));
      const additions = [];
      for (const record of incoming.records) {
        const dayMatch = daily.get(`${record.metric}:${record.day}`);
        if (dayMatch && (dayMatch.id !== record.id || JSON.stringify(dayMatch) !== JSON.stringify(record))) {
          throw new Error(`Daily record ${record.metric} for ${record.day} conflicts with saved data; nothing was imported.`);
        }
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

  function migrateSchema(storage, transform) {
    const raw = storage.getItem(KEY);
    if (raw === null) throw new Error("No Tracking data to migrate.");
    const old = JSON.parse(raw);
    if (!Number.isInteger(old?.schemaVersion) || old.schemaVersion < 1 || old.schemaVersion > SCHEMA_VERSION) {
      throw new Error("Unknown Tracking schema.");
    }
    if (old.schemaVersion === SCHEMA_VERSION) return validateDataset(old);
    if (old.schemaVersion === 1) validateV1Dataset(old);
    else validateV2Dataset(old);
    const backupKey = `${BACKUP_PREFIX}${old.schemaVersion}`;
    const backup = storage.getItem(backupKey);
    if (backup !== null && backup !== raw) throw new Error("A different migration backup already exists.");
    if (backup === null) storage.setItem(backupKey, raw);
    const next = transform ? transform(old) : old.schemaVersion === 1
      ? { schemaVersion: 2, records: old.records }
      : { schemaVersion: SCHEMA_VERSION, records: old.records.filter(record => record.metric !== "water_cups") };
    const upgraded = old.schemaVersion === 1 ? validateV2Dataset(next) : validateDataset(next);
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

  function weightRange(records, days = null) {
    if (days !== null && ![30, 90, 180].includes(days)) throw new Error("Invalid chart range.");
    const ordered = records.filter(record => record.metric === "weight")
      .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    if (!ordered.length) return { points: [], start: null, end: null };
    const end = Date.parse(ordered.at(-1).date);
    const start = days === null ? Date.parse(ordered[0].date) : end - days * 86400000;
    return { points: ordered.filter(record => Date.parse(record.date) >= start), start, end };
  }

  function dailySummary(records, days, today) {
    if (![7, 30].includes(days) || !validDay(today)) throw new Error("Invalid summary period.");
    const start = new Date(`${today}T00:00:00.000Z`);
    start.setUTCDate(start.getUTCDate() - days + 1);
    const firstDay = start.toISOString().slice(0, 10);
    const selected = records.filter(record => DAILY_METRICS.includes(record.metric) &&
      record.day >= firstDay && record.day <= today);
    const plan = selected.filter(record => record.metric === "plan_followed");
    const gym = selected.filter(record => record.metric === "gym_attendance");
    const water = selected.filter(record => record.metric === "water_litres");
    const yesDays = plan.filter(record => record.value === true).length;
    return { plan: { yesDays, recordedDays: plan.length,
      percentage: plan.length ? Math.round(yesDays / plan.length * 100) : null },
    gym: { attendanceDays: gym.filter(record => record.value === true).length },
    water: { recordedDays: water.length,
      averageLitres: water.length ? water.reduce((sum, record) => sum + record.value, 0) / water.length : null } };
  }

  function dailyHistoryDays(records, expanded = false) {
    const all = [...new Set(records.filter(record => DAILY_METRICS.includes(record.metric))
      .map(record => record.day))].sort().reverse();
    return { days: expanded ? all : all.slice(0, 7), canExpand: all.length > 7 };
  }

  const api = { KEY, LEGACY_KEY, APP_ID, SCHEMA_VERSION, open, validateDataset, validateExport,
    migrateSchema, changeOverDays, weightRange, dailySummary, dailyHistoryDays };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TrackingModel = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

const assert = require("node:assert/strict");
const test = require("node:test");
const Tracking = require("../tracking.js");

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, value),
    snapshot: () => Object.fromEntries(values)
  };
}

const d = day => `2026-11-${String(day).padStart(2, "0")}T12:00:00.000Z`;

test("records persist across reload and retain stable IDs", () => {
  const storage = memoryStorage();
  const store = Tracking.open(storage);
  store.add(70.2, d(1), "manual-1");
  assert.deepEqual(Tracking.open(storage).data.records, store.data.records);
  assert.equal(store.data.records[0].id, "manual-1");
});

test("legacy Weight migrates once without changing the old key", () => {
  const legacy = JSON.stringify([{ date: d(1), weight: 70 }, { date: d(8), weight: 69.5 }]);
  const storage = memoryStorage({ [Tracking.LEGACY_KEY]: legacy });
  const first = Tracking.open(storage);
  const second = Tracking.open(storage);
  assert.equal(first.data.records.length, 2);
  assert.deepEqual(second.data, first.data);
  assert.equal(storage.getItem(Tracking.LEGACY_KEY), legacy);
  assert.equal(storage.getItem(Tracking.KEY), JSON.stringify(first.data));
});

test("invalid legacy data is preserved without creating Tracking", () => {
  const storage = memoryStorage({ [Tracking.LEGACY_KEY]: "broken" });
  assert.throws(() => Tracking.open(storage));
  assert.equal(storage.getItem(Tracking.KEY), null);
  assert.equal(storage.getItem(Tracking.LEGACY_KEY), "broken");
});

test("edit and delete persist and do not re-import deleted legacy entries", () => {
  const storage = memoryStorage({ [Tracking.LEGACY_KEY]: JSON.stringify([{ date: d(1), weight: 70 }]) });
  const store = Tracking.open(storage);
  const id = store.data.records[0].id;
  store.edit(id, 69.4, d(2));
  assert.equal(Tracking.open(storage).data.records[0].value, 69.4);
  store.remove(id);
  assert.equal(Tracking.open(storage).data.records.length, 0);
  assert.ok(storage.getItem(Tracking.LEGACY_KEY));
});

test("export and import round-trip, repeated import adds no duplicates", () => {
  const first = Tracking.open(memoryStorage());
  first.add(70, d(1), "one");
  first.add(69, d(8), "two");
  const backup = first.exportJson(new Date(d(9)));
  const second = Tracking.open(memoryStorage());
  assert.equal(second.importJson(backup), 2);
  assert.equal(second.importJson(backup), 0);
  assert.deepEqual(second.data.records, first.data.records);
  assert.equal(JSON.parse(backup).appId, Tracking.APP_ID);
  assert.equal(JSON.parse(backup).schemaVersion, 3);
});

test("malformed imports and ID conflicts leave current data unchanged", () => {
  const storage = memoryStorage();
  const store = Tracking.open(storage);
  store.add(70, d(1), "one");
  const before = storage.getItem(Tracking.KEY);
  for (const invalid of ["not json", "{}", JSON.stringify({ appId: Tracking.APP_ID,
    schemaVersion: 3, exportedAt: d(9), records: [{ id: "bad" }] })]) {
    assert.throws(() => store.importJson(invalid));
    assert.equal(storage.getItem(Tracking.KEY), before);
  }
  const conflict = JSON.parse(store.exportJson(new Date(d(9))));
  conflict.records[0].value = 99;
  assert.throws(() => store.importJson(JSON.stringify(conflict)), /conflicts/);
  assert.equal(storage.getItem(Tracking.KEY), before);
});

test("failed writes leave in-memory and saved records unchanged", () => {
  const storage = memoryStorage();
  const store = Tracking.open(storage);
  const before = storage.getItem(Tracking.KEY);
  storage.setItem = () => { throw new Error("quota"); };
  assert.throws(() => store.add(70, d(1), "one"), /quota/);
  assert.equal(storage.getItem(Tracking.KEY), before);
  assert.equal(store.data.records.length, 0);
});

test("concurrent edits are rejected instead of overwriting saved data", () => {
  const storage = memoryStorage();
  const first = Tracking.open(storage);
  const stale = Tracking.open(storage);
  first.add(70, d(1), "one");
  assert.throws(() => stale.add(69, d(2), "two"), /another tab/);
  assert.equal(Tracking.open(storage).data.records.length, 1);
});

test("failed schema migration keeps canonical data and a raw backup", () => {
  const record = { id: "old-weight", metric: "weight", date: d(1), value: 70, unit: "kg", source: "manual" };
  const old = JSON.stringify({ schemaVersion: 1, records: [record] });
  const storage = memoryStorage({ [Tracking.KEY]: old });
  assert.throws(() => Tracking.migrateSchema(storage, () => { throw new Error("failed"); }), /failed/);
  assert.equal(storage.getItem(Tracking.KEY), old);
  assert.equal(storage.getItem("studentFoodPlanner.nutrition.tracking.backup.v1"), old);
  const result = Tracking.migrateSchema(storage);
  assert.equal(result.schemaVersion, 2);
  assert.deepEqual(result.records, [record]);
  const final = Tracking.migrateSchema(storage);
  assert.equal(final.schemaVersion, 3);
  assert.equal(Tracking.migrateSchema(storage, () => { throw new Error("must not run"); }).schemaVersion, 3);
});

test("a failed migration backup write leaves canonical data untouched", () => {
  const old = JSON.stringify({ schemaVersion: 1, records: [] });
  const storage = memoryStorage({ [Tracking.KEY]: old });
  storage.setItem = () => { throw new Error("quota"); };
  assert.throws(() => Tracking.migrateSchema(storage), /quota/);
  assert.equal(storage.getItem(Tracking.KEY), old);
});

test("a failed canonical migration write retains v1 and its raw backup", () => {
  const raw = JSON.stringify({ schemaVersion: 1, records: [] });
  const storage = memoryStorage({ [Tracking.KEY]: raw });
  const originalSet = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === Tracking.KEY) throw new Error("quota");
    originalSet(key, value);
  };
  assert.throws(() => Tracking.open(storage), /quota/);
  assert.equal(storage.getItem(Tracking.KEY), raw);
  assert.equal(storage.getItem("studentFoodPlanner.nutrition.tracking.backup.v1"), raw);
});

test("opening v1 migrates once, retaining exact weight records and raw backup", () => {
  const record = { id: "weight-1", metric: "weight", date: d(1), value: 70.25, unit: "kg", source: "manual", extra: "keep" };
  const raw = JSON.stringify({ schemaVersion: 1, records: [record] });
  const storage = memoryStorage({ [Tracking.KEY]: raw });
  const first = Tracking.open(storage);
  assert.deepEqual(first.data.records, [record]);
  assert.equal(storage.getItem("studentFoodPlanner.nutrition.tracking.backup.v1"), raw);
  assert.equal(JSON.parse(storage.getItem("studentFoodPlanner.nutrition.tracking.backup.v2")).schemaVersion, 2);
  const canonical = storage.getItem(Tracking.KEY);
  assert.deepEqual(Tracking.open(storage).data, first.data);
  assert.equal(storage.getItem(Tracking.KEY), canonical);
});

function oldV2Records() {
  return [
    { id: "weight-1", metric: "weight", date: d(1), value: 70.2, unit: "kg", source: "manual", extra: "keep" },
    { id: "plan-1", metric: "plan_followed", date: d(2), day: "2026-11-02", value: false, unit: "yes_no", source: "manual" },
    { id: "gym-1", metric: "gym_attendance", date: d(2), day: "2026-11-02", value: true, unit: "yes_no", source: "manual" },
    { id: "cups-1", metric: "water_cups", date: d(2), day: "2026-11-02", value: 4, unit: "cups", source: "manual" }
  ];
}

test("v2 migration backs up raw data, preserves other records and drops cups once", () => {
  const records = oldV2Records();
  const raw = JSON.stringify({ schemaVersion: 2, records });
  const storage = memoryStorage({ [Tracking.KEY]: raw });
  const first = Tracking.open(storage);
  assert.equal(first.data.schemaVersion, 3);
  assert.deepEqual(first.data.records, records.slice(0, 3));
  assert.equal(storage.getItem("studentFoodPlanner.nutrition.tracking.backup.v2"), raw);
  const canonical = storage.getItem(Tracking.KEY);
  assert.deepEqual(Tracking.open(storage).data, first.data);
  assert.equal(storage.getItem(Tracking.KEY), canonical);
});

test("failed v2 migration retains canonical v2 and its raw backup", () => {
  const raw = JSON.stringify({ schemaVersion: 2, records: oldV2Records() });
  const storage = memoryStorage({ [Tracking.KEY]: raw });
  assert.throws(() => Tracking.migrateSchema(storage, () => { throw new Error("failed"); }), /failed/);
  assert.equal(storage.getItem(Tracking.KEY), raw);
  assert.equal(storage.getItem("studentFoodPlanner.nutrition.tracking.backup.v2"), raw);
  const originalSet = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === Tracking.KEY) throw new Error("quota");
    originalSet(key, value);
  };
  assert.throws(() => Tracking.open(storage), /quota/);
  assert.equal(storage.getItem(Tracking.KEY), raw);
  assert.equal(storage.getItem("studentFoodPlanner.nutrition.tracking.backup.v2"), raw);
});

test("failed v2 backup write leaves canonical v2 unchanged", () => {
  const raw = JSON.stringify({ schemaVersion: 2, records: oldV2Records() });
  const storage = memoryStorage({ [Tracking.KEY]: raw });
  storage.setItem = () => { throw new Error("quota"); };
  assert.throws(() => Tracking.open(storage), /quota/);
  assert.equal(storage.getItem(Tracking.KEY), raw);
  assert.equal(storage.getItem("studentFoodPlanner.nutrition.tracking.backup.v2"), null);
});

test("daily values update by date without duplicate records or changed IDs", () => {
  const store = Tracking.open(memoryStorage());
  store.saveDaily("2026-11-29", { plan_followed: false, gym_attendance: true, water_litres: 0 });
  const original = structuredClone(store.data.records);
  store.saveDaily("2026-11-29", { plan_followed: true, gym_attendance: false, water_litres: 1.8 });
  assert.equal(store.data.records.length, 3);
  assert.deepEqual(store.data.records.map(record => record.id), original.map(record => record.id));
  assert.deepEqual(store.data.records.map(record => record.value), [true, false, 1.8]);
  assert.equal(store.data.records.find(record => record.metric === "water_litres").unit, "litres");
  store.saveDaily("2026-11-29", { plan_followed: null, gym_attendance: null, water_litres: null });
  assert.equal(store.data.records.length, 0);
});

test("daily summaries exclude unrecorded days and count explicit No and zero", () => {
  const store = Tracking.open(memoryStorage());
  store.saveDaily("2026-11-23", { plan_followed: false, gym_attendance: false, water_litres: 0 });
  store.saveDaily("2026-11-29", { plan_followed: true, gym_attendance: true, water_litres: 1.8 });
  store.saveDaily("2026-10-20", { plan_followed: true, gym_attendance: true, water_litres: 9 });
  const seven = Tracking.dailySummary(store.data.records, 7, "2026-11-29");
  assert.deepEqual(seven.plan, { yesDays: 1, recordedDays: 2, percentage: 50 });
  assert.deepEqual(seven.gym, { attendanceDays: 1 });
  assert.deepEqual(seven.water, { recordedDays: 2, averageLitres: 0.9 });
  assert.deepEqual(Tracking.dailySummary(store.data.records, 30, "2026-11-29"), seven);
});

test("Daily history shows seven newest dates until expanded, then collapses", () => {
  const records = Array.from({ length: 8 }, (_, index) => ({
    metric: "plan_followed", day: `2026-11-${String(index + 1).padStart(2, "0")}`
  }));
  records.push({ metric: "water_litres", day: "2026-11-08" },
    { metric: "weight", date: d(9) });
  const six = Tracking.dailyHistoryDays(records.slice(0, 6));
  assert.equal(six.days.length, 6);
  assert.equal(six.canExpand, false);
  const seven = Tracking.dailyHistoryDays(records.slice(0, 7));
  assert.equal(seven.days.length, 7);
  assert.equal(seven.canExpand, false);
  const recent = Tracking.dailyHistoryDays(records);
  assert.equal(recent.canExpand, true);
  assert.deepEqual(recent.days, records.slice(1, 8).map(record => record.day).reverse());
  const expanded = Tracking.dailyHistoryDays(records, true);
  assert.equal(expanded.days.length, 8);
  assert.equal(expanded.days[0], "2026-11-08");
  assert.deepEqual(Tracking.dailyHistoryDays(records, false), recent);
});

test("v3 export imports every metric once and rejects date conflicts atomically", () => {
  const first = Tracking.open(memoryStorage());
  first.add(70, d(1), "weight-1");
  first.saveDaily("2026-11-29", { plan_followed: false, gym_attendance: true, water_litres: 0 });
  const backup = first.exportJson(new Date(d(29)));
  const storage = memoryStorage();
  const second = Tracking.open(storage);
  assert.equal(second.importJson(backup), 4);
  assert.equal(second.importJson(backup), 0);
  assert.deepEqual(second.data, first.data);
  const before = storage.getItem(Tracking.KEY);
  const conflict = JSON.parse(backup);
  conflict.records.find(record => record.metric === "plan_followed").id = "other-id";
  assert.throws(() => second.importJson(JSON.stringify(conflict)), /conflicts/);
  assert.equal(storage.getItem(Tracking.KEY), before);
});

test("v2 exports import weight, plan and gym but never old cup values", () => {
  const exportV2 = JSON.stringify({ appId: Tracking.APP_ID, schemaVersion: 2,
    exportedAt: d(9), records: oldV2Records() });
  const store = Tracking.open(memoryStorage());
  assert.equal(store.importJson(exportV2), 3);
  assert.equal(store.importJson(exportV2), 0);
  assert.deepEqual(store.data.records, oldV2Records().slice(0, 3));
  assert.equal(store.data.schemaVersion, 3);
});

test("invalid daily imports and updates leave saved data untouched", () => {
  const storage = memoryStorage();
  const store = Tracking.open(storage);
  const before = storage.getItem(Tracking.KEY);
  assert.throws(() => store.saveDaily("2026-11-29", { plan_followed: "yes", gym_attendance: null, water_litres: null }));
  const bad = JSON.parse(store.exportJson(new Date(d(29))));
  bad.records.push({ id: "bad", metric: "water_litres", date: d(29), day: "2026-11-29", value: -1, unit: "litres", source: "manual" });
  assert.throws(() => store.importJson(JSON.stringify(bad)));
  assert.equal(storage.getItem(Tracking.KEY), before);
});

test("a valid v1 export remains importable with weight IDs unchanged", () => {
  const record = { id: "old-weight", metric: "weight", date: d(1), value: 70, unit: "kg", source: "manual" };
  const oldExport = JSON.stringify({ appId: Tracking.APP_ID, schemaVersion: 1, exportedAt: d(2), records: [record] });
  const store = Tracking.open(memoryStorage());
  assert.equal(store.importJson(oldExport), 1);
  assert.equal(store.importJson(oldExport), 0);
  assert.deepEqual(store.data.records, [record]);
});

test("30-day and 90-day changes use the latest qualifying earlier reading", () => {
  const latest = Date.parse("2026-12-01T12:00:00.000Z");
  const before = days => new Date(latest - days * 86400000).toISOString();
  const records = [
    { metric: "weight", date: before(120), value: 72 },
    { metric: "weight", date: before(90), value: 70 },
    { metric: "weight", date: before(60), value: 69 },
    { metric: "weight", date: before(30), value: 68 },
    { metric: "weight", date: before(0), value: 67.5 }
  ];
  assert.equal(Tracking.changeOverDays(records, 30), -0.5);
  assert.equal(Tracking.changeOverDays(records, 90), -2.5);
  assert.equal(Tracking.changeOverDays(records.slice(-1), 30), null);
  assert.equal(Tracking.changeOverDays(records.slice(-1), 90), null);
});

test("chart ranges include boundary dates and All includes full history", () => {
  const latest = Date.parse("2026-12-01T12:00:00.000Z");
  const before = days => new Date(latest - days * 86400000).toISOString();
  const records = [181, 180, 91, 90, 31, 30, 0].map(days =>
    ({ id: String(days), metric: "weight", date: before(days), value: 70 }));
  assert.deepEqual(Tracking.weightRange(records).points.map(record => record.id), ["181", "180", "91", "90", "31", "30", "0"]);
  assert.deepEqual(Tracking.weightRange(records, 30).points.map(record => record.id), ["30", "0"]);
  assert.deepEqual(Tracking.weightRange(records, 90).points.map(record => record.id), ["90", "31", "30", "0"]);
  assert.deepEqual(Tracking.weightRange(records, 180).points.map(record => record.id), ["180", "91", "90", "31", "30", "0"]);
  assert.deepEqual(Tracking.weightRange(records, null).points.map(record => record.id), ["181", "180", "91", "90", "31", "30", "0"]);
  assert.deepEqual(Tracking.weightRange([], null).points, []);
});

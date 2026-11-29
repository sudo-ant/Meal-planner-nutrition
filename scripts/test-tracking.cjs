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
  assert.equal(JSON.parse(backup).schemaVersion, 1);
});

test("malformed imports and ID conflicts leave current data unchanged", () => {
  const storage = memoryStorage();
  const store = Tracking.open(storage);
  store.add(70, d(1), "one");
  const before = storage.getItem(Tracking.KEY);
  for (const invalid of ["not json", "{}", JSON.stringify({ appId: Tracking.APP_ID,
    schemaVersion: 1, exportedAt: d(9), records: [{ id: "bad" }] })]) {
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
  const old = JSON.stringify({ schemaVersion: 0, records: [{ old: true }] });
  const storage = memoryStorage({ [Tracking.KEY]: old });
  assert.throws(() => Tracking.migrateSchema(storage, () => { throw new Error("failed"); }), /failed/);
  assert.equal(storage.getItem(Tracking.KEY), old);
  assert.equal(storage.getItem("studentFoodPlanner.nutrition.tracking.backup.v0"), old);
  const result = Tracking.migrateSchema(storage, () => ({ schemaVersion: 1, records: [] }));
  assert.equal(result.schemaVersion, 1);
  assert.equal(Tracking.migrateSchema(storage, () => { throw new Error("must not run"); }).schemaVersion, 1);
});

test("a failed migration backup write leaves canonical data untouched", () => {
  const old = JSON.stringify({ schemaVersion: 0, records: [{ old: true }] });
  const storage = memoryStorage({ [Tracking.KEY]: old });
  storage.setItem = () => { throw new Error("quota"); };
  assert.throws(() => Tracking.migrateSchema(storage, () => ({ schemaVersion: 1, records: [] })), /quota/);
  assert.equal(storage.getItem(Tracking.KEY), old);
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
  assert.deepEqual(Tracking.weightRange(records).points.map(record => record.id), ["30", "0"]);
  assert.deepEqual(Tracking.weightRange(records, 90).points.map(record => record.id), ["90", "31", "30", "0"]);
  assert.deepEqual(Tracking.weightRange(records, 180).points.map(record => record.id), ["180", "91", "90", "31", "30", "0"]);
  assert.deepEqual(Tracking.weightRange(records, null).points.map(record => record.id), ["181", "180", "91", "90", "31", "30", "0"]);
  assert.deepEqual(Tracking.weightRange([], null).points, []);
});

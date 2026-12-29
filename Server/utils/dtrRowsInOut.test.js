import test from "node:test";
import assert from "node:assert/strict";
import { pairPunchRows } from "./dtrRowsInOut.js";

const first = {
  id: 12, empId: "162", date: "2026-12-14", dateOut: "2026-12-14",
  time: null, origTimeOut: "05:33", timeIn: null, timeOut: "05:33",
  state: "C/Out", editedIn: 1, editedOut: 0,
};
const next = { ...first, id: 13, timeOut: "17:00", origTimeOut: "18:10" };

test("Rows In/Out pairs two checkouts and preserves the original departure", () => {
  assert.deepEqual(pairPunchRows(first, next), {
    time: "05:33", timeIn: "05:33", editedIn: 0, dateOut: "2026-12-14",
    origTimeOut: "18:10", timeOut: "17:00", editedOut: 0,
  });
});

test("Rows In/Out carries an edited overnight punch onto the correct side", () => {
  const start = { ...first, timeOut: "22:00", origTimeOut: "22:15", editedOut: 1 };
  const end = { id: 13, empId: "162", date: "2026-12-15", time: "06:00" };
  assert.deepEqual(pairPunchRows(start, end), {
    time: "22:15", timeIn: "22:00", editedIn: 1, dateOut: "2026-12-15",
    timeOut: "06:00", origTimeOut: "06:00", editedOut: 0,
  });
});

test("Dec 15 keeps the first arrival and replaces the short checkout", () => {
  const arrival = {
    id: 1, empId: "415", date: "2026-12-15", dateOut: "2026-12-15",
    time: "09:47", timeIn: "10:00", timeOut: "10:16", origTimeOut: "10:16",
  };
  const departure = { ...next, empId: "415", date: arrival.date, dateOut: arrival.date, timeOut: "19:00", origTimeOut: "19:00" };
  assert.deepEqual(pairPunchRows(arrival, departure), {
    time: "09:47", timeIn: "10:00", editedIn: 0, dateOut: arrival.date,
    timeOut: "19:00", origTimeOut: "19:00", editedOut: 0,
  });
});

test("Dec 21 replaces the manual midnight arrival and keeps the original checkout", () => {
  const arrival = { ...first, empId: "415", date: "2026-12-21", dateOut: "2026-12-21", timeOut: "10:00", origTimeOut: "10:00" };
  const departure = { ...arrival, id: 13, timeIn: "00:00", timeOut: "19:00", origTimeOut: "19:01" };
  assert.deepEqual(pairPunchRows(arrival, departure), {
    time: "10:00", timeIn: "10:00", editedIn: 0, dateOut: arrival.date,
    timeOut: "19:00", origTimeOut: "19:01", editedOut: 0,
  });
});

test("Rows In/Out refuses to merge two complete shifts", () => {
  assert.equal(pairPunchRows({ ...first, timeIn: "03:00" }, { ...next, timeIn: "09:00" }), null);
});

test("Rows In/Out rejects missing, deleted, unrelated and reversed punches", () => {
  for (const other of [
    undefined, first, { ...next, empId: "163" }, { ...next, deleteRecord: 1 },
    { ...next, timeOut: null, origTimeOut: null },
    { ...next, timeOut: "04:00" }, { ...next, dateOut: "2026-12-17" },
  ]) {
    assert.equal(pairPunchRows(first, other), null);
  }
  assert.equal(pairPunchRows({ ...first, deleteRecord: 1 }, next), null);
});

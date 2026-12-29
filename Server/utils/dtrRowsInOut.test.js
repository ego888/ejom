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

test("Rows In/Out rejects missing, deleted, complete, unrelated and reversed punches", () => {
  for (const other of [
    undefined, first, { ...next, empId: "163" }, { ...next, deleteRecord: 1 },
    { ...next, timeIn: "09:00" }, { ...next, timeOut: null, origTimeOut: null },
    { ...next, timeOut: "04:00" }, { ...next, dateOut: "2026-12-17" },
  ]) {
    assert.equal(pairPunchRows(first, other), null);
  }
  assert.equal(pairPunchRows({ ...first, deleteRecord: 1 }, next), null);
});

import test from "node:test";
import assert from "node:assert/strict";
import { allocateDailyPunchHours, calculatePunchHours } from "./dtrPunchHours.js";
import { getActualWindow } from "./dtrScheduleEngine.js";

const run = (timeIn, timeOut) => calculatePunchHours(getActualWindow({ timeIn, timeOut }));
test("8 AM to 5 PM is eight regular hours after lunch", () => {
  assert.deepEqual(run("08:00", "17:00"), { hours: 8, overtime: 0 });
});
test("both meals are deducted and time beyond eight hours is overtime", () => {
  assert.deepEqual(run("08:00", "21:00"), { hours: 8, overtime: 3 });
});
test("deduct only actual overlap with a meal", () => {
  assert.deepEqual(run("12:30", "14:00"), { hours: 1, overtime: 0 });
  assert.deepEqual(run("18:30", "19:30"), { hours: 0.5, overtime: 0 });
  assert.deepEqual(run("12:00", "13:00"), { hours: 0, overtime: 0 });
});
test("overnight punches use the same rules", () => {
  assert.deepEqual(run("18:00", "06:00"), { hours: 8, overtime: 3 });
});
test("missing punches clear stale hours and overtime", () => {
  assert.deepEqual(run(null, "18:00"), { hours: 0, overtime: 0 });
  assert.deepEqual(run("09:00", null), { hours: 0, overtime: 0 });
});

test("split entries share one daily eight-hour regular limit", () => {
  const allocation = allocateDailyPunchHours([
    { id: 1, employeeKey: 385, workDate: "2026-10-01", credited: { start: 780, end: 1048 } },
    { id: 2, employeeKey: 385, workDate: "2026-10-01", credited: { start: 1097, end: 1681 } },
  ]);
  assert.deepEqual(allocation.get(1), { hours: 4.47, overtime: 0 });
  assert.deepEqual(allocation.get(2), { hours: 3.53, overtime: 5.2 });
});

test("batch calculation uses displayed punches and clears previous Sunday and holiday allocations", async () => {
  const { readFileSync } = await import('node:fs');
  const { runInNewContext } = await import('node:vm');
  const source = readFileSync(new URL('../Routes/DTRRoute.js', import.meta.url), 'utf8');
  const start = source.indexOf('router.post("/calculate-hours/');
  const updates = [];
  const connection = {
    beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => {},
    query: async (sql, values) => {
      assert.doesNotMatch(sql, /processed\s*=/);
      assert.doesNotMatch(sql, /remarks/i);
      if (sql.includes('FROM DTRBatches')) return [[{ id: 1, periodStart: '2026-09-01', periodEnd: '2026-09-30' }]];
      if (sql.includes('FROM DTREntries')) return [[
        { id: 1, empId: '10', date: '2026-09-01', dateOut: '2026-09-01' },
        { id: 2, empId: '11', date: '2026-09-01', dateOut: '2026-09-01' },
        { id: 3, empId: '147', date: '2026-12-21', dateOut: '2026-12-21',
          holidayType: 'Regular', holidayHours: 7.18 },
      ]];
      for (const field of ['sundayHours', 'sundayOT', 'holidayHours', 'holidayOT']) {
        assert.match(sql, new RegExp(field + '\\s*=\\s*0\\b'));
      }
      assert.match(sql, /holidayType\s*=\s*''/);
      updates.push(Array.from(values));
      return [{}];
    },
  };
  let handler;
  runInNewContext(source.slice(start, source.indexOf('// Process Sunday/Holiday hours', start)), {
    router: { post: (_path, fn) => { handler = fn; } }, pool: { getConnection: async () => connection },
    allocateDailyPunchHours,
    console,
  });
  await handler({ params: { batchId: 1 }, body: { entries: [
    { id: 1, timeIn: '07:30', timeOut: '18:00', dateOut: '2026-09-01' },
    { id: 2, timeIn: '18:00', timeOut: '08:25', dateOut: '2026-09-01' },
    { id: 3, timeIn: '08:49', timeOut: '17:00', dateOut: '2026-12-21' },
  ] } }, { json: (body) => assert.equal(body.UpdatedCount, 3),
    status: () => { throw new Error('Calculation failed'); } });
  assert.deepEqual(updates.map((row) => row.slice(0, 3)), [[8, 1.5, 0], [0, 0, 0], [7.18, 0, 0]]);
});

test("batch calculation uses overnight hours only when the date out explicitly follows date in", async () => {
  const { readFileSync } = await import('node:fs');
  const { runInNewContext } = await import('node:vm');
  const source = readFileSync(new URL('../Routes/DTRRoute.js', import.meta.url), 'utf8');
  const start = source.indexOf('router.post("/calculate-hours/');
  const updates = [];
  const connection = {
    beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => {},
    query: async (sql, values) => {
      if (sql.includes('FROM DTRBatches')) return [[{ id: 1 }]];
      if (sql.includes('FROM DTREntries')) return [[
        { id: 1, empId: '10', date: '2026-09-01', dateOut: '2026-09-02' },
      ]];
      updates.push(Array.from(values));
      return [{}];
    },
  };
  let handler;
  runInNewContext(source.slice(start, source.indexOf('// Process Sunday/Holiday hours', start)), {
    router: { post: (_path, fn) => { handler = fn; } }, pool: { getConnection: async () => connection },
    allocateDailyPunchHours, console,
  });
  await handler({ params: { batchId: 1 }, body: { entries: [
    { id: 1, timeIn: '18:00', timeOut: '06:00', dateOut: '2026-09-02' },
  ] } }, { json: () => {}, status: () => { throw new Error('Calculation failed'); } });
  // 12 elapsed hours less the 19:00–20:00 meal break; 8 regular hours and 3 overtime.
  assert.deepEqual(updates[0].slice(0, 3), [8, 3, 8]);
});

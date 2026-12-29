import { timeToMinutes } from "./dtrScheduleEngine.js";

// A lone checkout may have been moved out of the original "time" column
// during analysis. Keep the imported value separate from the working time.
function singlePunch(row) {
  if (!row || Number(row.deleteRecord) || (row.timeIn && row.timeOut)) return null;
  if (row.time && row.origTimeOut && row.time !== row.origTimeOut) return null;
  const original = row.time || row.origTimeOut || null;
  const value = row.timeIn || row.timeOut || original;
  const date = row.timeOut ? row.dateOut || row.date : row.date;
  if (!/^([01]?\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value)) return null;
  const edited = row.timeIn ? row.editedIn : row.timeOut ? row.editedOut : 0;
  return { date, value, original, edited: Number(edited) ? 1 : 0 };
}

export function pairPunchRows(first, next) {
  const start = singlePunch(first);
  const end = singlePunch(next);
  if (!start || !end || first.id === next.id || !first.empId ||
      first.empId !== next.empId || start.date !== first.date) return null;
  const elapsed = (Date.parse(end.date) - Date.parse(start.date)) / 60000
    + timeToMinutes(end.value) - timeToMinutes(start.value);
  if (!(elapsed > 0 && elapsed <= 1440)) return null;
  return {
    time: start.original, timeIn: start.value, editedIn: start.edited,
    origTimeOut: end.original, timeOut: end.value, editedOut: end.edited,
    dateOut: end.date,
  };
}

import { getAnalyzedScheduleTimes, timeToMinutes } from "./dtrScheduleEngine.js";

function rowPunch(row, side) {
  if (!row || Number(row.deleteRecord)) return null;
  // On complete rows take only the requested side. On a lone punch, the
  // original may have moved columns during analysis or a manual swap.
  const complete = row.timeIn && row.timeOut;
  if (!complete && row.time && row.origTimeOut && row.time !== row.origTimeOut) return null;
  const useOut = complete ? side === "out" : Boolean(row.timeOut);
  const original = complete
    ? (useOut ? row.origTimeOut : row.time) || null
    : row.time || row.origTimeOut || null;
  const value = (useOut ? row.timeOut : row.timeIn) || original;
  const date = useOut ? row.dateOut || row.date : row.date;
  const edited = useOut ? row.editedOut : row.timeIn ? row.editedIn : 0;
  return { date, value, original, edited: Number(edited) ? 1 : 0 };
}

export function pairPunchRows(first, next, schedule = null) {
  const start = rowPunch(first, "in");
  const end = rowPunch(next, "out");
  if (!start || !end || first.id === next.id || !first.empId ||
      first.empId !== next.empId || start.date !== first.date) return null;
  if (first.timeIn && first.timeOut && next.timeIn && next.timeOut) return null;
  // A checkout moved to the arrival side may already have been capped at
  // the shift end. Re-evaluate the punches in their new roles for workdays.
  const workShift = schedule?.type === "WORK" && schedule.shift;
  const punch = side => workShift && !side.edited && side.original ? side.original : side.value;
  const timeIn = punch(start);
  const timeOut = punch(end);
  const validTime = value => /^([01]?\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value);
  if (!validTime(timeIn) || !validTime(timeOut)) return null;
  const elapsed = (Date.parse(end.date) - Date.parse(start.date)) / 60000
    + timeToMinutes(timeOut) - timeToMinutes(timeIn);
  if (!(elapsed > 0 && elapsed <= 1440)) return null;
  const pair = {
    time: start.original, timeIn, editedIn: start.edited,
    origTimeOut: end.original, timeOut, editedOut: end.edited,
    dateOut: end.date,
  };

  if (!workShift) return pair;
  const times = getAnalyzedScheduleTimes({ date: first.date, ...pair }, schedule);
  if (!times) return null;
  if (times.dateOut === first.date && timeToMinutes(times.timeOut) <= timeToMinutes(times.timeIn)) {
    return null;
  }
  return { ...pair, ...times };
}

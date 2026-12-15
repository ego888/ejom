export function canEditDtrTime(entry, type) {
  if (Number(entry.deleteRecord)) return false;
  const editedIn = Number(entry.editedIn) === 1;
  const editedOut = Number(entry.editedOut) === 1;
  // Manually added rows normally keep both fields editable. A swapped entry
  // has split flags, which identify the one field containing the entered time.
  if (/\bMANUAL ADD\b/.test(entry.remarks || "") && editedIn === editedOut) {
    return true;
  }
  return type === "in"
    ? !entry.timeIn || editedIn
    : !entry.timeOut || editedOut;
}

// A manually entered value can differ from the credited value while its
// schedule exception is still awaiting approval.  Keep it visible without
// reclassifying it as an imported/original punch.
export function hasPendingManualTime(entry, type) {
  const isIn = type === "in";
  const manualTime = isIn ? entry.timeIn : entry.timeOut;
  const creditedTime = isIn ? entry.creditedTimeIn : entry.creditedTimeOut;
  const edited = Number(isIn ? entry.editedIn : entry.editedOut) === 1;
  return edited && Boolean(manualTime) &&
    String(manualTime).slice(0, 5) !== String(creditedTime || "").slice(0, 5);
}

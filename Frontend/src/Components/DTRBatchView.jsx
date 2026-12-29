import React, { useState, useEffect, useRef } from "react";
import axios from "../utils/axiosConfig";
import { canEditDtrTime, hasPendingManualTime } from "../utils/dtrManualEditing";
import { manualPunchUpdate } from "../utils/manualPunchUpdate";
import { ServerIP } from "../config";
import Button from "./UI/Button";
import ModalAlert from "./UI/ModalAlert";
import Modal from "react-bootstrap/Modal";
import DTRTotalView from "./DTRTotalView";
import "./DTRBatchView.css";
import { parseDateValue } from "../utils/orderUtils";

const getDayColor = (day) => {
  switch (day?.toLowerCase()) {
    // case "sun":
    //   return "#ffebee"; // Light red for Sunday
    // case "sat":
    //   return "#e3f2fd"; // Light blue for Saturday
    // case "mon":
    //   return "#f1f8e9"; // Light green for Monday
    // case "tue":
    //   return "#fff3e0"; // Light orange for Tuesday
    // case "wed":
    //   return "#f3e5f5"; // Light purple for Wednesday
    // case "thu":
    //   return "#e8f5e9"; // Mint green for Thursday
    // case "fri":
    //   return "#fff8e1"; // Light yellow for Friday
    // default:
    //   return "transparent";
    case "sun":
      return "#ff66cc"; // Light red for Sunday
    case "sat":
      return "#ffe0e0"; // Light blue for Saturday
    case "mon":
      return "#e1f5fe"; // Light green for Monday
    case "tue":
      return "#d0f8ce"; // Light orange for Tuesday
    case "wed":
      return "#fffde7"; // Light purple for Wednesday
    case "thu":
      return "#fce4ec"; // Mint green for Thursday
    case "fri":
      return "#ffecb3"; // Light yellow for Friday
    default:
      return "transparent";
  }
};

const formatTime = (timeString) => {
  if (!timeString) return "-";
  return timeString.substring(0, 5); // Takes only HH:MM from HH:MM:SS
};

const timeToMinuteValue = (timeString) => {
  if (!timeString) return null;
  const [hours, minutes] = String(timeString).split(":").map(Number);
  return Number.isFinite(hours) && Number.isFinite(minutes)
    ? hours * 60 + minutes
    : null;
};

const moveScheduledTime = (exception, approvedMinutes) => {
  const scheduledMinutes = timeToMinuteValue(exception.scheduledTime);
  if (scheduledMinutes === null) return "";
  const adjusted = exception.exceptionType === "EARLY_IN"
    ? scheduledMinutes - approvedMinutes
    : scheduledMinutes + approvedMinutes;
  const normalized = ((adjusted % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
};

const getApprovedMinutesFromTime = (exception, selectedTime) => {
  const scheduledMinutes = timeToMinuteValue(exception.scheduledTime);
  let selectedMinutes = timeToMinuteValue(selectedTime);
  if (scheduledMinutes === null || selectedMinutes === null) return null;
  if (exception.exceptionType === "EARLY_IN") {
    if (selectedMinutes > scheduledMinutes) selectedMinutes -= 1440;
    return scheduledMinutes - selectedMinutes;
  }
  if (selectedMinutes < scheduledMinutes) selectedMinutes += 1440;
  return selectedMinutes - scheduledMinutes;
};

const formatApprovedTime = (exception) => {
  if (exception.status !== "APPROVED") return "Pending";
  if (
    ["NO_SCHEDULE", "REST_DAY_WORK"].includes(exception.exceptionType) &&
    ["IN", "OUT"].includes(exception.punchSide)
  ) {
    return formatTime(exception.approvedTime || exception.actualTime);
  }
  const approvedMinutes = Number(exception.approvedMinutes) || 0;
  if (
    !exception.scheduledTime ||
    !["EARLY_IN", "LATE_OUT"].includes(exception.exceptionType)
  ) {
    return `${approvedMinutes} min`;
  }
  return moveScheduledTime(exception, approvedMinutes);
};

const formatApprovalActual = (exception) => {
  if (["IN", "OUT"].includes(exception.punchSide)) {
    return formatTime(exception.actualTime);
  }
  if (["NO_SCHEDULE", "REST_DAY_WORK"].includes(exception.exceptionType)) {
    const timeIn = formatTime(exception.actualTimeIn);
    const timeOut = formatTime(exception.actualTimeOut);
    if (timeIn !== "-" && timeOut !== "-") return `${timeIn}–${timeOut}`;
    return timeIn !== "-" ? timeIn : timeOut;
  }
  return formatTime(exception.actualTime);
};

const formatExceptionType = (exception) => {
  const type = exception.exceptionType.replaceAll("_", " ");
  return exception.punchSide && exception.punchSide !== "WINDOW"
    ? `${type} ${exception.punchSide}`
    : type;
};

const getApprovalRowClass = (exception) => {
  if (exception.exceptionType === "EARLY_IN") return "approval-row-early";
  if (exception.exceptionType === "LATE_OUT") return "approval-row-late";
  if (["NO_SCHEDULE", "REST_DAY_WORK"].includes(exception.exceptionType)) {
    return "approval-row-no-schedule";
  }
  return "";
};

const formatDate = (dateString) => {
  if (!dateString) return "N/A";

  // Prefer direct YYYY-MM-DD parsing to avoid timezone shifts.
  const isoDateMatch = String(dateString).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoDateMatch) {
    const [, , month, day] = isoDateMatch;
    const year = isoDateMatch[1].slice(-2);
    return `${month}/${day}/${year}`;
  }

  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) {
    return "N/A";
  }

  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const year = String(date.getFullYear()).slice(-2);
  return `${month}/${day}/${year}`;
};

const formatDateTime = (dateString, timeString) => {
  const datePart = formatDate(dateString);
  const timePart = formatTime(timeString);
  if (datePart === "N/A") return "N/A";
  if (!timeString || timePart === "-") return datePart;
  return `${datePart} ${timePart}`;
};

const getNextDateString = (dateString) => {
  if (!dateString) return "";
  const parsedDate = new Date(dateString);
  if (Number.isNaN(parsedDate.getTime())) {
    return dateString;
  }

  parsedDate.setDate(parsedDate.getDate() + 1);
  const year = parsedDate.getFullYear();
  const month = String(parsedDate.getMonth() + 1).padStart(2, "0");
  const day = String(parsedDate.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
};

const DTRBatchView = ({ batch, onBack }) => {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [sortConfig, setSortConfig] = useState({
    key: "empId",
    direction: "ascending",
  });
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [currentEntry, setCurrentEntry] = useState(null);
  const [analyzedEntries, setAnalyzedEntries] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [hideDeleted, setHideDeleted] = useState(false);
  const [followSchedule, setFollowSchedule] = useState(
    () => localStorage.getItem("dtrFollowSchedule") === "true",
  );
  const [showTimeModal, setShowTimeModal] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState(null);
  const [timeType, setTimeType] = useState(null); // 'in' or 'out'
  const [defaultTime, setDefaultTime] = useState("");
  const [showFloatingTime, setShowFloatingTime] = useState(false);
  const [floatingPosition, setFloatingPosition] = useState({ x: 0, y: 0 });
  const [showAddDateModal, setShowAddDateModal] = useState(false);
  const [empId, setEmpId] = useState("");
  const [empName, setEmpName] = useState("");
  const [date, setDate] = useState("");
  const [timeIn, setTimeIn] = useState("08:00");
  const [timeOut, setTimeOut] = useState("17:00");
  const [referenceHours, setReferenceHours] = useState("00");
  const [referenceMinutes, setReferenceMinutes] = useState("00");
  const [rightClickTarget, setRightClickTarget] = useState(null);
  const [activeTab, setActiveTab] = useState("entries"); // 'entries' or 'totals'
  const [showEditPeriodModal, setShowEditPeriodModal] = useState(false);
  const [showDateContextMenu, setShowDateContextMenu] = useState(false);
  const [contextMenuPosition, setContextMenuPosition] = useState({
    x: 0,
    y: 0,
  });
  const [contextMenuEntry, setContextMenuEntry] = useState(null);
  const [showChangeNameModal, setShowChangeNameModal] = useState(false);
  const [newName, setNewName] = useState("");
  const contextMenuRef = useRef(null);
  const [holidays, setHolidays] = useState([]);
  const [alert, setAlert] = useState({
    show: false,
    title: "",
    message: "",
    variant: "success",
  });
  const [resumeAnalysis, setResumeAnalysis] = useState(false);
  const [isBatchLocked, setIsBatchLocked] = useState(false);
  const [unlockBatch, setUnlockBatch] = useState(false);
  const [scheduleExceptions, setScheduleExceptions] = useState([]);
  const [comparisonReport, setComparisonReport] = useState(null);
  const [approvalTimes, setApprovalTimes] = useState({});
  const [updatingApprovalIds, setUpdatingApprovalIds] = useState(() => new Set());
  const [approvalSort, setApprovalSort] = useState({
    key: "employeeName",
    direction: "ascending",
  });

  useEffect(() => {
    fetchHolidays();
    fetchEntries();
    evaluateBatchLock(batch);
    setUnlockBatch(false);
  }, [batch]);

  const evaluateBatchLock = (batchInfo) => {
    if (!batchInfo?.periodEnd) {
      setIsBatchLocked(false);
      return;
    }

    const periodEndDate = new Date(batchInfo.periodEnd);
    const today = new Date();
    const monthAgo = new Date(
      today.getFullYear(),
      today.getMonth() - 1,
      today.getDate(),
    );

    setIsBatchLocked(periodEndDate < monthAgo);
  };

  const showBatchLockedAlert = () => {
    setAlert({
      show: true,
      title: "Batch Locked",
      message: "This batch is older than one month and cannot be modified.",
      variant: "warning",
    });
  };

  const isEditLocked = isBatchLocked && !unlockBatch;

  useEffect(() => {
    // Load hide deleted preference from localStorage
    const savedHideDeleted = localStorage.getItem("dtrHideDeleted");
    if (savedHideDeleted !== null) {
      setHideDeleted(savedHideDeleted === "true");
    }

    // Load active tab preference from localStorage
    const savedActiveTab = localStorage.getItem("dtrActiveTab");
    if (savedActiveTab) {
      setActiveTab(savedActiveTab);
    }
  }, []);

  // Save hideDeleted preference to localStorage whenever it changes
  useEffect(() => {
    localStorage.setItem("dtrHideDeleted", hideDeleted);
  }, [hideDeleted]);

  // Save activeTab preference to localStorage whenever it changes
  useEffect(() => {
    localStorage.setItem("dtrActiveTab", activeTab);
  }, [activeTab]);

  useEffect(() => {
    const handleGlobalRightClick = (e) => {
      if (e.target.closest(".table-responsive")) {
        e.preventDefault();
      }
    };

    document.addEventListener("contextmenu", handleGlobalRightClick);
    return () => {
      document.removeEventListener("contextmenu", handleGlobalRightClick);
    };
  }, []);

  useEffect(() => {
    if (!resumeAnalysis) return;
    setResumeAnalysis(false);
    handleAnalyze();
  }, [resumeAnalysis]);

  const fetchHolidays = async () => {
    try {
      const response = await axios.get(`${ServerIP}/auth/dtr/holidays`);
      if (response.data.Status) {
        setHolidays(response.data.Holidays);
      }
    } catch (err) {
      console.error("Error fetching holidays:", err);
    }
  };

  const fetchEntries = async (
    followScheduleValue = followSchedule,
    { silent = false } = {},
  ) => {
    try {
      if (!silent) setLoading(true);
      const response = await axios.get(
        `${ServerIP}/auth/dtr/export/${batch.id}`,
        { params: { followSchedule: followScheduleValue ? 1 : 0 } },
      );
      if (response.data.Status) {
        setEntries(response.data.Entries);
      }
    } catch (err) {
      setError("Failed to load DTR entries");
      console.error("Error fetching entries:", err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const fetchScheduleExceptions = async () => {
    try {
      const response = await axios.get(
        `${ServerIP}/auth/dtr/schedule-exceptions/${batch.id}`,
      );
      if (response.data.Status) setScheduleExceptions(response.data.Exceptions || []);
    } catch (err) {
      console.error("Error fetching schedule exceptions:", err);
    }
  };

  const compareSchedules = async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await axios.post(
        `${ServerIP}/auth/dtr/compare-schedules/${batch.id}`,
      );
      if (!response.data.Status) throw new Error(response.data.Error);
      setComparisonReport(response.data);
      await fetchScheduleExceptions();
      setActiveTab("approvals");
    } catch (err) {
      setError(err.response?.data?.Error || err.message || "Failed to compare schedules");
    } finally { setLoading(false); }
  };

  const approveException = async (exception, minutes, approvedTime = null) => {
    const approved = Math.min(Number(minutes), Number(exception.availableMinutes));
    if (!Number.isInteger(approved) || approved < 0 || (approved === 0 && Number(exception.availableMinutes) !== 0)) return;
    setUpdatingApprovalIds((current) => new Set(current).add(exception.id));
    try {
      await axios.put(`${ServerIP}/auth/dtr/schedule-exceptions/${exception.id}/approve`, {
        approvedMinutes: approved,
        ...(approvedTime ? { approvedTime } : {}),
      });
      await Promise.all([
        fetchScheduleExceptions(),
        fetchEntries(followSchedule, { silent: true }),
      ]);
    } catch (err) {
      setError(err.response?.data?.Error || "Failed to approve exception");
    } finally {
      setUpdatingApprovalIds((current) => {
        const next = new Set(current);
        next.delete(exception.id);
        return next;
      });
    }
  };

  const clearExceptionApproval = async (exception) => {
    setUpdatingApprovalIds((current) => new Set(current).add(exception.id));
    try {
      await axios.put(
        `${ServerIP}/auth/dtr/schedule-exceptions/${exception.id}/clear`,
      );
      setApprovalTimes((current) => {
        const next = { ...current };
        delete next[exception.id];
        return next;
      });
      await Promise.all([
        fetchScheduleExceptions(),
        fetchEntries(followSchedule, { silent: true }),
      ]);
    } catch (err) {
      setError(err.response?.data?.Error || "Failed to clear approval");
    } finally {
      setUpdatingApprovalIds((current) => {
        const next = new Set(current);
        next.delete(exception.id);
        return next;
      });
    }
  };

  const approveExceptionType = async (type = null) => {
    const label = type === "EARLY_IN" ? "all pending early time-ins" : type === "LATE_OUT" ? "all pending late time-outs" : "all pending outside-schedule time";
    if (!window.confirm(`Approve ${label} in this batch?`)) return;
    try {
      setLoading(true);
      const comparison = await axios.post(`${ServerIP}/auth/dtr/compare-schedules/${batch.id}`);
      if (!comparison.data.Status) throw new Error(comparison.data.Error);
      setComparisonReport(comparison.data);
      const latest = await axios.get(`${ServerIP}/auth/dtr/schedule-exceptions/${batch.id}`);
      if (!latest.data.Status) throw new Error(latest.data.Error);
      const visibleEntryIds = new Set(sortedEntries.map((entry) => Number(entry.id)));
      const pending = latest.data.Exceptions.filter(
        (item) =>
          visibleEntryIds.has(Number(item.dtrEntryId)) &&
          item.status === "PENDING" &&
          (!type || item.exceptionType === type),
      );
      await Promise.all(pending.map((item) => axios.put(
        `${ServerIP}/auth/dtr/schedule-exceptions/${item.id}/approve`,
        {
          approvedMinutes: item.availableMinutes,
          ...(["NO_SCHEDULE", "REST_DAY_WORK"].includes(item.exceptionType) && ["IN", "OUT"].includes(item.punchSide)
            ? { approvedTime: formatTime(item.actualTime) }
            : {}),
        },
      )));
      await Promise.all([fetchScheduleExceptions(), fetchEntries()]);
    } catch (err) {
      setError(err.response?.data?.Error || "Failed to approve exceptions");
    } finally { setLoading(false); }
  };

  const handleSort = (key) => {
    let direction = "ascending";
    if (sortConfig.key === key && sortConfig.direction === "ascending") {
      direction = "descending";
    }
    setSortConfig({ key, direction });
  };

  const sortedEntries = React.useMemo(() => {
    if (!entries) return [];

    // Filter by search term and hideDeleted if any
    let filteredEntries = entries;
    if (searchTerm.trim() || hideDeleted) {
      filteredEntries = entries.filter((entry) => {
        const matchesSearch =
          !searchTerm.trim() ||
          entry.empId
            .toString()
            .toLowerCase()
            .includes(searchTerm.toLowerCase()) ||
          entry.empName.toLowerCase().includes(searchTerm.toLowerCase()) ||
          entry.date.includes(searchTerm) ||
          (entry.state &&
            entry.state.toLowerCase().includes(searchTerm.toLowerCase())) ||
          (entry.remarks &&
            entry.remarks.toLowerCase().includes(searchTerm.toLowerCase())) ||
          (entry.day &&
            entry.day.toLowerCase().includes(searchTerm.toLowerCase())) ||
          (entry.timeIn &&
            entry.timeIn.toLowerCase().includes(searchTerm.toLowerCase())) ||
          (entry.timeOut &&
            entry.timeOut.toLowerCase().includes(searchTerm.toLowerCase()));

        const notDeleted = !hideDeleted || !entry.deleteRecord;

        return matchesSearch && notDeleted;
      });
    }

    // Sort filtered entries
    const sortableEntries = [...filteredEntries];
    if (sortConfig.key) {
      sortableEntries.sort((a, b) => {
        if (a[sortConfig.key] === null) return 1;
        if (b[sortConfig.key] === null) return -1;

        if (typeof a[sortConfig.key] === "string") {
          if (sortConfig.direction === "ascending") {
            return a[sortConfig.key].localeCompare(b[sortConfig.key]);
          } else {
            return b[sortConfig.key].localeCompare(a[sortConfig.key]);
          }
        } else {
          if (sortConfig.direction === "ascending") {
            return a[sortConfig.key] - b[sortConfig.key];
          } else {
            return b[sortConfig.key] - a[sortConfig.key];
          }
        }
      });
    }
    return sortableEntries;
  }, [entries, sortConfig, searchTerm, hideDeleted]);

  const sortedScheduleExceptions = React.useMemo(() => {
    const visibleEntryIds = new Set(sortedEntries.map((entry) => Number(entry.id)));
    const rows = scheduleExceptions.filter((item) =>
      visibleEntryIds.has(Number(item.dtrEntryId)),
    );
    const compareText = (a, b) => String(a ?? "").localeCompare(
      String(b ?? ""),
      undefined,
      { numeric: true, sensitivity: "base" },
    );
    const employeeName = (item) => item.employeeName || item.empName || "";

    rows.sort((a, b) => {
      const getValue = (item) => {
        if (approvalSort.key === "employeeName") {
          return item.employeeName || item.empName || "";
        }
        if (approvalSort.key === "approvalStatus") {
          return `${item.status}-${String(item.approvedMinutes || 0).padStart(5, "0")}`;
        }
        return item[approvalSort.key] ?? "";
      };
      const aValue = getValue(a);
      const bValue = getValue(b);
      const comparison = typeof aValue === "number" && typeof bValue === "number"
        ? aValue - bValue
        : compareText(aValue, bValue);
      const primaryComparison = approvalSort.direction === "ascending"
        ? comparison
        : -comparison;
      if (primaryComparison !== 0) return primaryComparison;

      // Keep equal values in a predictable employee/date order. Approval changes
      // must not move a row merely because its status changed.
      const employeeComparison = compareText(employeeName(a), employeeName(b));
      if (employeeComparison !== 0) return employeeComparison;
      const dateComparison = compareText(a.workDate, b.workDate);
      if (dateComparison !== 0) return dateComparison;
      const exceptionComparison = compareText(a.exceptionType, b.exceptionType);
      if (exceptionComparison !== 0) return exceptionComparison;
      return Number(a.id) - Number(b.id);
    });
    return rows;
  }, [scheduleExceptions, sortedEntries, approvalSort]);

  const pendingApprovalCount = React.useMemo(
    () => sortedScheduleExceptions.filter((item) => item.status === "PENDING").length,
    [sortedScheduleExceptions],
  );

  const filteredComparisonReport = React.useMemo(() => {
    if (!comparisonReport) return null;
    const visibleEntries = sortedEntries.filter((entry) => !entry.deleteRecord);
    const visibleEntryIds = new Set(visibleEntries.map((entry) => Number(entry.id)));
    const skippedEntries = (comparisonReport.SkippedEntries || []).filter((entry) =>
      visibleEntryIds.has(Number(entry.id)),
    );
    const entriesWithExceptions = new Set(
      sortedScheduleExceptions.map((item) => Number(item.dtrEntryId)),
    );
    const comparedCount = visibleEntries.length - skippedEntries.length;
    return {
      ...comparisonReport,
      TotalEntries: visibleEntries.length,
      ComparedCount: comparedCount,
      NoExceptionCount: Math.max(0, comparedCount - entriesWithExceptions.size),
      ExceptionCount: sortedScheduleExceptions.length,
      SkippedEntries: skippedEntries,
    };
  }, [comparisonReport, sortedEntries, sortedScheduleExceptions]);

  const handleApprovalSort = (key) => {
    setApprovalSort((current) => ({
      key,
      direction:
        current.key === key && current.direction === "ascending"
          ? "descending"
          : "ascending",
    }));
  };

  const getApprovalSortIndicator = (key) => {
    if (approvalSort.key !== key) return "";
    return approvalSort.direction === "ascending" ? " ↑" : " ↓";
  };

  const approveScheduledException = (exception, selectedTime) => {
    const minutes = getApprovedMinutesFromTime(exception, selectedTime);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > Number(exception.availableMinutes)) {
      setError(`Select a time between the scheduled ${formatTime(exception.scheduledTime)} and actual ${formatTime(exception.actualTime)}.`);
      return;
    }
    approveException(exception, minutes);
  };

  const renderApprovalActions = (item) => {
    const isPunchApproval =
      ["NO_SCHEDULE", "REST_DAY_WORK"].includes(item.exceptionType) &&
      ["IN", "OUT"].includes(item.punchSide);
    const isUpdating = updatingApprovalIds.has(item.id);

    if (isPunchApproval) {
      const approvedTime = approvalTimes[item.id] ?? formatTime(item.actualTime);
      return (
        <div className="d-flex flex-wrap gap-1 align-items-center">
          {item.status !== "APPROVED" && (
            <>
              <input
                type="time"
                className="form-control form-control-sm"
                style={{ width: 115 }}
                value={approvedTime}
                min={item.punchSide === "IN" ? formatTime(item.actualTime) : undefined}
                max={item.punchSide === "OUT" ? formatTime(item.actualTime) : undefined}
                onChange={(e) => setApprovalTimes((current) => ({ ...current, [item.id]: e.target.value }))}
              />
              <button type="button" className="btn btn-sm btn-success" disabled={isUpdating} onClick={() => approveException(item, 0, approvedTime)}>{isUpdating ? "Approving..." : "Approve"}</button>
            </>
          )}
          {item.status === "APPROVED" && <Button variant="delete" size="sm" disabled={isUpdating} onClick={() => clearExceptionApproval(item)}>{isUpdating ? "Clearing..." : "Clear"}</Button>}
        </div>
      );
    }

    const selectedTime = approvalTimes[item.id] ?? (
      item.status === "APPROVED"
        ? moveScheduledTime(item, Number(item.approvedMinutes) || 0)
        : formatTime(item.actualTime)
    );
    return (
      <div className="d-flex flex-wrap gap-1 align-items-center">
        <input type="time" className="form-control form-control-sm" style={{ width: 115 }} value={selectedTime} onChange={(e) => setApprovalTimes((current) => ({ ...current, [item.id]: e.target.value }))} />
        <button type="button" className="btn btn-sm btn-success" disabled={isUpdating} onClick={() => approveScheduledException(item, selectedTime)}>{isUpdating ? "Approving..." : "Approve"}</button>
        {item.status === "APPROVED" && <Button variant="delete" size="sm" disabled={isUpdating} onClick={() => clearExceptionApproval(item)}>{isUpdating ? "Clearing..." : "Clear"}</Button>}
      </div>
    );
  };

  const handleReset = async () => {
    if (
      !window.confirm(
        "Are you sure you want to reset all entries? This cannot be undone.",
      )
    ) {
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await axios.post(
        `${ServerIP}/auth/dtr/reset-entries/${batch.id}`,
      );
      if (response.data.Status) {
        await fetchEntries();
      } else {
        setError(response.data.Error || "Failed to reset entries");
      }
    } catch (error) {
      console.error("Error resetting entries:", error);
      setError("Failed to reset entries. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const getSortIndicator = (key) => {
    if (sortConfig.key === key) {
      return sortConfig.direction === "ascending" ? " ↑" : " ↓";
    }
    return "";
  };

  const handleAnalyze = async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await axios.post(
        `${ServerIP}/auth/dtr/analyze-time/${batch.id}`,
      );

      if (!response.data.Status) {
        setError(response.data.Error || "Failed to complete analysis.");
        return;
      }

      if (response.data.Status && response.data.NeedsConfirmation) {
        setCurrentEntry({
          current: response.data.Current,
          next: response.data.Next,
        });
        setShowConfirmModal(true);
        await fetchEntries();
        return;
      }

      await fetchEntries();
      setCurrentIndex(0);
    } catch (error) {
      console.error("Error in analyze process:", error);
      setError("Failed to complete analysis. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmTime = async (isTimeOut) => {
    if (!currentEntry) return;
    setLoading(true);

    try {
      if (isTimeOut) {
        // Process as timeout for previous day - process both records
        const updateBatch = [
          {
            ...currentEntry.current,
            dateOut: currentEntry.next.date,
            timeIn: currentEntry.current.time,
            timeOut: currentEntry.next.time,
            processed: 1,
            remarks: "PROC3, " + (currentEntry.current.remarks || ""),
            deleteRecord: 0,
          },
          {
            ...currentEntry.next,
            processed: 1,
            deleteRecord: 1,
          },
        ];

        await axios.post(`${ServerIP}/auth/dtr/update-entries/${batch.id}`, {
          entries: updateBatch,
        });

        // Increment index by 2 since we processed both records
        setCurrentIndex(currentIndex + 2);
      } else {
        // Process only the current record as a time-in
        const updateBatch = [
          {
            ...currentEntry.current,
            timeIn: currentEntry.current.time,
            processed: 1,
            remarks: "PROC4, " + (currentEntry.current.remarks || ""),
            deleteRecord: 0,
          },
        ];

        await axios.post(`${ServerIP}/auth/dtr/update-entries/${batch.id}`, {
          entries: updateBatch,
        });

        // Increment index by 1 since we only processed the current record
        setCurrentIndex(currentIndex + 1);
      }

      // Refresh the data
      await fetchEntries();

      // Reset modal state
      setShowConfirmModal(false);
      //      setCurrentEntry(null);
      setLoading(false);

      // Continue analyzing from the next record when state updates
      setResumeAnalysis(true);
    } catch (error) {
      console.error("Error updating entries:", error);
      setError("Failed to update entries. Please try again.");
      setLoading(false);
      setShowConfirmModal(false);
      //      setCurrentEntry(null);
    }
  };

  const handleDeleteRepeat = async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await axios.post(
        `${ServerIP}/auth/dtr/delete-repeat/${batch.id}`,
      );
      if (!response.data.Status) {
        throw new Error(response.data.Error || "Failed to delete repeats.");
      }

      // Refresh data after all processing is complete
      await fetchEntries();
    } catch (error) {
      console.error("Error in delete repeat process:", error);
      const serverMessage =
        error?.response?.data?.Error || error?.message || null;
      setError(
        serverMessage
          ? `Failed to process repeating records: ${serverMessage}`
          : "Failed to process repeating records. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCalculateHours = async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await axios.post(
        `${ServerIP}/auth/dtr/calculate-hours/${batch.id}`,
        {
          entries: entries
            .filter((entry) => !entry.deleteRecord)
            .map((entry) => ({
              id: entry.id,
              timeIn: entry.creditedTimeIn || null,
              timeOut: entry.creditedTimeOut || null,
              dateOut: entry.dateOut || null,
            })),
        },
      );
      if (!response.data.Status) {
        throw new Error(response.data.Error || "Failed to calculate hours.");
      }
      await fetchEntries();
    } catch (error) {
      const serverMessage =
        error.response?.data?.Error ||
        error.response?.data?.message ||
        error.message;
      setError(`Failed to calculate hours: ${serverMessage}`);
    } finally {
      setLoading(false);
    }
  };

  const handleTimeClick = (entry, type, event) => {
    if (isEditLocked) {
      showBatchLockedAlert();
      return;
    }

    if (!canEditDtrTime(entry, type)) return;

    let defaultTimeValue = "";
    let defaultDateValue = "";

    // Set default date based on type
    if (type === "in") {
      defaultDateValue = entry.date;
    } else if (type === "out") {
      defaultDateValue = entry.dateOut || entry.date;
    }

    // If there's an existing time for this type, use it
    if (type === "in" && entry.timeIn) {
      defaultTimeValue = entry.timeIn.substring(0, 5); // Remove seconds
    } else if (type === "out" && entry.timeOut) {
      defaultTimeValue = entry.timeOut.substring(0, 5); // Remove seconds
    } else {
      // Calculate default time based on the other time field
      if (type === "in" && entry.timeOut) {
        const [hours, minutes] = entry.timeOut.split(":");
        let newHours = parseInt(hours) - 4;
        if (newHours < 0) newHours += 24;
        defaultTimeValue = `${String(newHours).padStart(2, "0")}:${minutes}`;
      } else if (type === "out" && entry.timeIn) {
        const [hours, minutes] = entry.timeIn.split(":");
        let newHours = (parseInt(hours) + 4) % 24;
        defaultTimeValue = `${String(newHours).padStart(2, "0")}:${minutes}`;
      } else {
        // If no existing times, use the raw time from the entry
        defaultTimeValue = (entry.time || "").substring(0, 5); // Remove seconds
      }
    }

    const popupWidth = 320;
    const popupHeight = 330;
    const horizontalOffset = 220; // Push popup toward Hours column area
    const verticalOffset = -170;
    const viewportPadding = 12;
    const maxX = window.innerWidth - popupWidth - viewportPadding - 400;
    const maxY = window.innerHeight - popupHeight - viewportPadding;

    const nextX = Math.min(
      Math.max(event.clientX + horizontalOffset, viewportPadding),
      maxX,
    );
    const nextY = Math.min(
      Math.max(event.clientY + verticalOffset, viewportPadding),
      maxY,
    );

    setSelectedEntry(entry);
    setTimeType(type);
    setDefaultTime(defaultTimeValue);
    setFloatingPosition({ x: nextX, y: nextY });
    setShowFloatingTime(true);
  };

  const handleTimeUpdate = async (newTime, newDate) => {
    if (!newTime || !selectedEntry || !newDate) return;

    try {
      const { endpoint, payload } = manualPunchUpdate(selectedEntry, timeType, newTime, newDate);
      const response = await axios.post(`${ServerIP}/auth/dtr/${endpoint}/${batch.id}`, payload);
      if (!response.data.Status) throw new Error(response.data.Error || "Failed to save manual time");
      let savedEntry = response.data.Entry;
      if (!savedEntry) {
        // Support older servers without hiding the table during the fetch.
        const refreshed = await axios.get(`${ServerIP}/auth/dtr/export/${batch.id}`);
        if (!refreshed.data.Status) {
          throw new Error(refreshed.data.Error || "Failed to load updated entry");
        }
        savedEntry = refreshed.data.Entries.find((entry) => entry.id === payload.id);
      }
      if (!savedEntry) throw new Error("Updated entry not found");
      setEntries((currentEntries) =>
        currentEntries.map((entry) =>
          entry.id === payload.id ? { ...entry, ...savedEntry } : entry,
        ),
      );
    } catch (error) {
      console.error("Error updating time:", error);
      alert("Failed to update time. Please try again.");
    } finally {
      setShowFloatingTime(false);
      setSelectedEntry(null);
      setTimeType(null);
    }
  };

  const handleAddDate = async (entry) => {
    try {
      const response = await axios.post(
        `${ServerIP}/auth/dtr/add-entry/${batch.id}`,
        {
          entry,
        },
      );

      if (response.data.Status) {
        const savedEntry = response.data.Entry;
        if (savedEntry?.id != null) {
          setEntries((currentEntries) => {
            const nextEntries = [...currentEntries];
            // Preserve the export's date order within each employee group.
            const insertAt = nextEntries.findIndex((currentEntry) =>
              String(currentEntry.empId) === String(savedEntry.empId) &&
              (currentEntry.date > savedEntry.date ||
                (currentEntry.date === savedEntry.date &&
                  (currentEntry.time || "") > (savedEntry.time || ""))),
            );
            if (insertAt === -1) {
              nextEntries.push(savedEntry);
            } else {
              nextEntries.splice(insertAt, 0, savedEntry);
            }
            return nextEntries;
          });
        } else {
          // Older servers do not return the inserted row. Keep the table visible
          // while fetching its persisted ID and database defaults.
          const refreshed = await axios.get(`${ServerIP}/auth/dtr/export/${batch.id}`);
          if (!refreshed.data.Status) {
            throw new Error(refreshed.data.Error || "Failed to load added entry");
          }
          setEntries(refreshed.data.Entries);
        }
      } else {
        setError(response.data.Error || "Failed to add entry");
      }
    } catch (error) {
      console.error("Error adding entry:", error);
      setError("Failed to add entry. Please try again.");
    }
  };

  const handleDateClick = (entry, event) => {
    event.preventDefault();

    if (isEditLocked) {
      showBatchLockedAlert();
      return;
    }

    setContextMenuEntry(entry);
    setContextMenuPosition({ x: event.clientX, y: event.clientY });
    setShowDateContextMenu(true);
  };

  const handleRowsInOut = async () => {
    if (isEditLocked) return showBatchLockedAlert();
    const index = sortedEntries.findIndex(row => row.id === contextMenuEntry.id);
    const first = sortedEntries[index];
    const next = sortedEntries[index + 1];
    const arrival = first?.timeIn || first?.timeOut || first?.time || first?.origTimeOut;
    const departure = next?.timeOut || next?.timeIn || next?.time || next?.origTimeOut;
    if (!first || !next || first.empId !== next.empId ||
        Number(first.deleteRecord) || Number(next.deleteRecord) || !arrival || !departure) {
      setError("Rows In/Out needs two consecutive active rows with punches for the same employee.");
      return;
    }
    const replaceOut = first.timeIn && first.timeOut;
    const replaceIn = next.timeIn && next.timeOut;
    if (replaceOut && replaceIn) {
      setError("Rows In/Out cannot combine two complete shifts.");
      return;
    }
    const endDate = next.timeOut ? next.dateOut || next.date : next.date;
    const preview = [
      `Rows In/Out — ${first.empName} (${first.empId})`,
      `Time In: ${formatDate(first.date)} ${formatTime(arrival)}`,
      `Time Out: ${formatDate(endDate)} ${formatTime(departure)}`,
    ];
    if (replaceOut) preview.push(`Replace the first row’s Time Out of ${formatTime(first.timeOut)}.`);
    if (replaceIn) preview.push(`Discard the second row’s Time In of ${formatTime(next.timeIn)}.`);
    preview.push("", "The assigned shift will limit early arrivals and late departures.",
      "Mark the next row as deleted and clear calculated hours for these rows?");
    if (!window.confirm(preview.join("\n"))) return;

    setLoading(true);
    setError(null);
    try {
      const response = await axios.post(`${ServerIP}/auth/dtr/rows-in-out/${batch.id}`, { first, next });
      if (!response.data.Status) throw new Error(response.data.Error || "Unable to pair rows.");
      setComparisonReport(null);
      await Promise.all([fetchEntries(followSchedule, { silent: true }), fetchScheduleExceptions()]);
      setAlert({
        show: true, title: "Rows In/Out",
        message: "Rows paired. Run Calculate Hours to update the totals.",
        variant: "success",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDateContextMenuAction = async (action) => {
    if (!contextMenuEntry) return;

    try {
      if (action === "rowsInOut") {
        setShowDateContextMenu(false);
        await handleRowsInOut();
      } else if (action === "add") {
        setEmpId(contextMenuEntry.empId);
        setEmpName(contextMenuEntry.empName);
        setDate(getNextDateString(contextMenuEntry.date));
        setTimeIn("08:00");
        setTimeOut("17:00");
        setShowAddDateModal(true);
      } else if (action === "delete") {
        await axios.post(`${ServerIP}/auth/dtr/update-entries/${batch.id}`, {
          entries: [
            {
              ...contextMenuEntry,
              processed: 0,
              remarks: "DELETED " + (contextMenuEntry.remarks || ""),
              deleteRecord: 1,
            },
          ],
        });
        await fetchEntries();
      } else if (action === "changeName") {
        setNewName(contextMenuEntry.empName);
        setShowChangeNameModal(true);
      }
    } catch (error) {
      console.error("Error handling date context menu action:", error);
      setError(error.response?.data?.Error || error.message || "Failed to process action. Please try again.");
    } finally {
      setShowDateContextMenu(false);
    }
  };

  const handleChangeName = async () => {
    if (!newName.trim() || !contextMenuEntry) return;

    try {
      // Update all entries with the same empId
      const entriesToUpdate = entries
        .filter((entry) => entry.empId === contextMenuEntry.empId)
        .map((entry) => ({
          ...entry,
          empName: newName,
        }));

      if (entriesToUpdate.length > 0) {
        await axios.post(`${ServerIP}/auth/dtr/change-name/${batch.id}`, {
          entries: entriesToUpdate,
        });
        await fetchEntries();
      }
      setShowChangeNameModal(false);
    } catch (error) {
      console.error("Error changing name:", error);
      setError("Failed to change name. Please try again.");
    }
  };

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        contextMenuRef.current &&
        !contextMenuRef.current.contains(event.target)
      ) {
        setShowDateContextMenu(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleTimeRightClick = async (e, entry, type) => {
    e.preventDefault();

    if (isEditLocked) {
      showBatchLockedAlert();
      return;
    }

    if (entry.deleteRecord) return;

    setRightClickTarget(`${entry.id}-${type}`);
    const referenceTime = `${referenceHours}:${referenceMinutes}:00`;

    try {
      const endpoint = type === "in" ? "update-time-in-only" : "update-time-out-only";
      const payload = { id: entry.id, time: referenceTime };

      const response = await axios.post(
        `${ServerIP}/auth/dtr/${endpoint}/${batch.id}`,
        payload,
      );

      if (response.data.Status) {
        const timeField = type === "in" ? "timeIn" : "timeOut";
        const creditedTimeField = type === "in" ? "creditedTimeIn" : "creditedTimeOut";
        setEntries((currentEntries) =>
          currentEntries.map((currentEntry) =>
            currentEntry.id === entry.id
              ? {
                  ...currentEntry,
                  [timeField]: referenceTime,
                  [creditedTimeField]: referenceTime,
                }
              : currentEntry,
          ),
        );
      } else {
        setError(response.data.Error || `Failed to update ${type} time`);
      }
    } catch (error) {
      console.error(`Error updating ${type} time:`, error);
      setError(`Failed to update ${type} time. Please try again.`);
    } finally {
      setTimeout(() => setRightClickTarget(null), 300);
    }
  };

  const handleSundayHoliday = async () => {
    try {
      setLoading(true);
      setError(null);

      const response = await axios.post(
        `${ServerIP}/auth/dtr/check-sun-hol/${batch.id}`,
      );
      if (!response.data.Status) {
        throw new Error(
          response.data.Error || "Failed to process Sunday/Holiday hours.",
        );
      }
      await fetchEntries();
      setAlert({
        show: true,
        title: "Success",
        message: "Successfully calculated Hour, Sunday and holiday hours",
        variant: "success",
      });
    } catch (error) {
      console.error("Error processing Sunday/Holiday hours:", error);
      setError("Failed to process Sunday/Holiday hours. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleUpdatePeriod = async (newStartDate, newEndDate) => {
    if (isEditLocked) {
      showBatchLockedAlert();
      return;
    }

    setLoading(true);
    try {
      const response = await axios.post(
        `${ServerIP}/auth/dtr/update-period/${batch.id}`,
        {
          periodStart: newStartDate,
          periodEnd: newEndDate,
        },
      );

      if (response.data.Status) {
        // Update the local batch data
        batch.periodStart = newStartDate;
        batch.periodEnd = newEndDate;
        // Refresh the data to recalculate totals
        await fetchEntries();
        evaluateBatchLock({ ...batch, periodEnd: newEndDate });
      } else {
        setError(response.data.Error || "Failed to update period dates");
      }
    } catch (error) {
      console.error("Error updating period dates:", error);
      setError("Failed to update period dates. Please try again.");
    } finally {
      setLoading(false);
      setShowEditPeriodModal(false);
    }
  };

  const renderTabs = () => (
    <ul className="nav nav-tabs mb-3">
      <li className="nav-item">
        <button
          className={`nav-link ${activeTab === "entries" ? "active" : ""}`}
          onClick={() => setActiveTab("entries")}
        >
          Entries
        </button>
      </li>
      <li className="nav-item">
        <button
          className={`nav-link ${activeTab === "approvals" ? "active" : ""}`}
          onClick={() => { setActiveTab("approvals"); compareSchedules(); }}
        >
          Approvals
          {pendingApprovalCount > 0 &&
            <span className="badge text-bg-warning ms-2">{pendingApprovalCount}</span>}
        </button>
      </li>
      <li className="nav-item">
        <button
          className={`nav-link ${activeTab === "totals" ? "active" : ""}`}
          onClick={() => setActiveTab("totals")}
        >
          Totals
        </button>
      </li>
    </ul>
  );

  const renderButtons = () => (
    <div className="mb-3 d-flex gap-2">
      <Button
        variant="edit"
        onClick={handleDeleteRepeat}
        disabled={loading || isEditLocked}
      >
        Delete Repeat
      </Button>
      <Button
        variant="cancel"
        onClick={handleAnalyze}
        disabled={loading || isEditLocked}
      >
        Analyze Time In/Out
      </Button>
      <Button
        variant="warning"
        onClick={compareSchedules}
        disabled={loading || isEditLocked}
      >
        Compare Schedules
      </Button>
      <Button
        variant="view"
        onClick={handleCalculateHours}
        disabled={loading || isEditLocked}
      >
        Calculate Hours
      </Button>
      <Button
        variant="add"
        onClick={handleSundayHoliday}
        disabled={loading || isEditLocked}
      >
        Check Sun/Hol
      </Button>
      <div className="form-check d-flex align-items-center ms-2">
        <input
          type="checkbox"
          className="form-check-input"
          id="followSchedule"
          checked={followSchedule}
          onChange={(e) => {
            const checked = e.target.checked;
            setFollowSchedule(checked);
            localStorage.setItem("dtrFollowSchedule", String(checked));
            fetchEntries(checked);
          }}
        />
        <label className="form-check-label ms-2" htmlFor="followSchedule">
          Follow schedule
        </label>
      </div>
      <div className="form-check d-flex align-items-center ms-auto">
        <input
          type="checkbox"
          className="form-check-input"
          id="unlockBatchEdit"
          checked={unlockBatch}
          onChange={(e) => setUnlockBatch(e.target.checked)}
        />
        <label className="form-check-label ms-2" htmlFor="unlockBatchEdit">
          Unlock edit
        </label>
      </div>
      <Button
        variant="danger"
        onClick={handleReset}
        disabled={loading || isEditLocked}
      >
        RESET
      </Button>
    </div>
  );

  if (!batch) {
    return null;
  }

  if (loading) {
    return (
      <div className="text-center mt-4">
        <div className="spinner-border" role="status"></div>
      </div>
    );
  }

  return (
    <div className="dtr-batch-view">
      {error && (
        <div className="alert alert-danger alert-dismissible mt-3" role="alert">
          {error}
          <button
            type="button"
            className="btn-close"
            aria-label="Close error message"
            onClick={() => setError(null)}
          />
        </div>
      )}
      {loading && (
        <div className="loading-overlay">
          <div className="spinner-border text-primary" role="status">
            <span className="visually-hidden">Loading...</span>
          </div>
        </div>
      )}

      <ModalAlert
        show={alert.show}
        title={alert.title}
        message={alert.message}
        type="alert"
        onClose={() => setAlert({ ...alert, show: false })}
      />

      <div className="d-flex justify-content-between align-items-start mb-3">
        <div>
          <h3>Batch Details: {batch.batchName}</h3>
          <div className="d-flex align-items-center gap-2">
            <strong>Period:</strong> {formatDate(batch.periodStart)} -{" "}
            {formatDate(batch.periodEnd)}
            <Button
              variant="link"
              size="sm"
              onClick={() => setShowEditPeriodModal(true)}
              title="Edit period dates"
            >
              <i className="bi bi-pencil"></i>
            </Button>
          </div>
          <div>
            <strong>Total Entries:</strong> {entries.length}
          </div>
        </div>
        <div>
          <Button variant="print" onClick={onBack} className="ms-2">
            <i className="bi bi-arrow-left"></i> Back to Batches
          </Button>
        </div>
      </div>

      {renderButtons()}

      <div className="mb-3">
        <input
          type="text"
          className="form-control"
          placeholder="Search by ID, name, date or status..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
      </div>

      <div className="mb-3 d-flex align-items-center gap-5">
        <div className="form-check">
          <input
            type="checkbox"
            className="form-check-input"
            id="hideDeleted"
            checked={hideDeleted}
            onChange={(e) => setHideDeleted(e.target.checked)}
          />
          <label className="form-check-label" htmlFor="hideDeleted">
            Hide deleted records
          </label>
        </div>

        <div className="d-flex align-items-center gap-2">
          <label className="form-label mb-0 ml-4">Reference Time:</label>
          <div className="d-flex gap-1 align-items-center">
            <input
              type="number"
              className="form-control form-control-sm"
              style={{ width: "28px" }}
              value={referenceHours}
              onChange={(e) => {
                const val = parseInt(e.target.value);
                if (!isNaN(val) && val >= 0 && val <= 23) {
                  setReferenceHours(val.toString().padStart(2, "0"));
                }
              }}
              onFocus={(e) => e.target.select()}
              min="0"
              max="23"
              placeholder="HH"
            />
            <span>:</span>
            <input
              type="number"
              className="form-control form-control-sm"
              style={{ width: "28px" }}
              value={referenceMinutes}
              onChange={(e) => {
                const val = parseInt(e.target.value);
                if (!isNaN(val) && val >= 0 && val <= 59) {
                  setReferenceMinutes(val.toString().padStart(2, "0"));
                }
              }}
              onFocus={(e) => e.target.select()}
              min="0"
              max="59"
              placeholder="MM"
            />
          </div>
        </div>
      </div>

      {renderTabs()}

      {activeTab === "entries" ? (
        <>
          {sortedEntries.length === 0 ? (
            <div className="alert alert-info mt-3">
              {searchTerm
                ? "No matching records found."
                : "No records found in this batch."}
            </div>
          ) : (
            <div className="table-responsive mt-3">
              <table className="table table-bordered table-hover">
                <thead className="table-light">
                  <tr>
                    <th
                      onClick={() => handleSort("empId")}
                      style={{ cursor: "pointer" }}
                    >
                      ID {getSortIndicator("empId")}
                    </th>
                    <th
                      onClick={() => handleSort("empName")}
                      style={{ cursor: "pointer" }}
                    >
                      Name {getSortIndicator("empName")}
                    </th>
                    <th
                      onClick={() => handleSort("day")}
                      style={{ cursor: "pointer" }}
                    >
                      Day {getSortIndicator("day")}
                    </th>
                    <th
                      onClick={() => handleSort("date")}
                      style={{ cursor: "pointer" }}
                    >
                      Date {getSortIndicator("date")}
                    </th>
                    <th
                      onClick={() => handleSort("time")}
                      style={{ cursor: "pointer" }}
                    >
                      Orig Time {getSortIndicator("time")}
                    </th>
                    <th
                      onClick={() => handleSort("creditedTimeIn")}
                      style={{ cursor: "pointer" }}
                    >
                      Time In {getSortIndicator("creditedTimeIn")}
                    </th>
                    <th
                      onClick={() => handleSort("dateOut")}
                      style={{ cursor: "pointer" }}
                    >
                      Date Out {getSortIndicator("dateOut")}
                    </th>
                    <th
                      onClick={() => handleSort("creditedTimeOut")}
                      style={{ cursor: "pointer" }}
                    >
                      Time Out {getSortIndicator("creditedTimeOut")}
                    </th>
                    <th
                      onClick={() => handleSort("origTimeOut")}
                      style={{ cursor: "pointer" }}
                    >
                      Orig Time Out {getSortIndicator("origTimeOut")}
                    </th>
                    <th
                      onClick={() => handleSort("state")}
                      style={{ cursor: "pointer" }}
                    >
                      State {getSortIndicator("state")}
                    </th>
                    <th
                      onClick={() => handleSort("hours")}
                      style={{ cursor: "pointer", textAlign: "center" }}
                    >
                      Hours {getSortIndicator("hours")}
                    </th>
                    <th
                      onClick={() => handleSort("overtime")}
                      style={{ cursor: "pointer", textAlign: "center" }}
                    >
                      OT {getSortIndicator("overtime")}
                    </th>
                    <th
                      onClick={() => handleSort("sundayHours")}
                      style={{ cursor: "pointer", textAlign: "center" }}
                    >
                      Sun Hrs {getSortIndicator("sundayHours")}
                    </th>
                    <th
                      onClick={() => handleSort("sundayOT")}
                      style={{ cursor: "pointer", textAlign: "center" }}
                    >
                      Sun OT {getSortIndicator("sundayOT")}
                    </th>

                    <th
                      onClick={() => handleSort("holidayHours")}
                      style={{ cursor: "pointer", textAlign: "center" }}
                    >
                      Hol Hrs {getSortIndicator("holidayHours")}
                    </th>
                    <th
                      onClick={() => handleSort("holidayOT")}
                      style={{ cursor: "pointer", textAlign: "center" }}
                    >
                      Hol OT {getSortIndicator("holidayOT")}
                    </th>
                    <th
                      onClick={() => handleSort("holidayType")}
                      style={{ cursor: "pointer", textAlign: "center" }}
                    >
                      Hol Type {getSortIndicator("holidayType")}
                    </th>

                    <th
                      onClick={() => handleSort("nightDifferential")}
                      style={{ cursor: "pointer", textAlign: "center" }}
                    >
                      Night Diff {getSortIndicator("nightDifferential")}
                    </th>
                    <th
                      onClick={() => handleSort("rawState")}
                      style={{ cursor: "pointer", textAlign: "center" }}
                    >
                      Raw State {getSortIndicator("rawState")}
                    </th>
                    <th
                      onClick={() => handleSort("remarks")}
                      style={{ cursor: "pointer", textAlign: "center" }}
                    >
                      Remarks {getSortIndicator("remarks")}
                    </th>
                    <th
                      onClick={() => handleSort("processed")}
                      style={{ cursor: "pointer", textAlign: "center" }}
                    >
                      Processed {getSortIndicator("processed")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sortedEntries.map((entry, index) => {
                    const bgColor = getDayColor(entry.day);
                    const pendingManualOut = hasPendingManualTime(entry, "out");
                    const rowStyle = {
                      backgroundColor: bgColor,
                      textDecoration: entry.deleteRecord
                        ? "line-through"
                        : "none",
                    };

                    return (
                      <tr
                        key={entry.id || index}
                        className={entry.holidayHours > 0 ? "holiday-row" : ""}
                      >
                        <td style={rowStyle}>{entry.empId}</td>
                        <td style={rowStyle}>{entry.empName}</td>
                        <td style={rowStyle}>{entry.day}</td>
                        <td
                          style={{
                            ...rowStyle,
                            cursor: "pointer",
                            color: "blue",
                            position: "relative",
                          }}
                          onClick={(e) => handleDateClick(entry, e)}
                          title="Click to show options"
                        >
                          {formatDate(entry.date)}
                        </td>
                        <td style={rowStyle}>{formatTime(entry.time)}</td>
                        <td
                          style={{
                            ...rowStyle,
                            cursor:
                              canEditDtrTime(entry, "in")
                                ? "pointer"
                                : "default",
                            color:
                              canEditDtrTime(entry, "in")
                                ? "blue"
                                : "inherit",
                            fontWeight: entry.editedIn ? "bold" : "normal",
                            backgroundColor:
                              rightClickTarget === `${entry.id}-in`
                                ? "#fff3cd"
                                : Number(entry.earlyApprovedMinutes) > 0
                                  ? "#d1e7dd"
                                  : undefined,
                            transition: "background-color 0.3s",
                          }}
                          onClick={(e) => handleTimeClick(entry, "in", e)}
                          onContextMenu={(e) =>
                            handleTimeRightClick(e, entry, "in")
                          }
                          title="Right-click to set reference time"
                        >
                          {formatTime(entry.creditedTimeIn)}
                        </td>
                        <td style={rowStyle}>{formatDate(entry.dateOut)}</td>
                        <td
                          style={{
                            ...rowStyle,
                            cursor:
                              canEditDtrTime(entry, "out")
                                ? "pointer"
                                : "default",
                            color:
                              canEditDtrTime(entry, "out")
                                ? "blue"
                                : "inherit",
                            fontWeight: entry.editedOut ? "bold" : "normal",
                            backgroundColor:
                              rightClickTarget === `${entry.id}-out`
                                ? "#fff3cd"
                                : Number(entry.lateApprovedMinutes) > 0 ||
                                    Number(entry.unscheduledApprovedMinutes) > 0
                                  ? "#d1e7dd"
                                  : undefined,
                            transition: "background-color 0.3s",
                          }}
                          onClick={(e) => handleTimeClick(entry, "out", e)}
                          onContextMenu={(e) =>
                            handleTimeRightClick(e, entry, "out")
                          }
                          title={pendingManualOut
                            ? "Credited time out used to calculate hours. Entered time is pending approval."
                            : "Credited time out used to calculate hours"}
                        >
                          <div>{formatTime(entry.creditedTimeOut)}</div>
                          {pendingManualOut && (
                            <small className="pending-manual-time">
                              Entered: {formatTime(entry.timeOut)} · Pending
                            </small>
                          )}
                        </td>
                        <td style={rowStyle}>{formatTime(entry.origTimeOut)}</td>
                        <td style={rowStyle}>{entry.state || "-"}</td>
                        <td style={rowStyle}>
                          {Number(entry.hours || 0) > 0
                            ? Number(entry.hours).toFixed(2)
                            : ""}
                        </td>
                        <td style={rowStyle}>
                          {Number(entry.overtime || 0) > 0
                            ? Number(entry.overtime).toFixed(2)
                            : ""}
                        </td>
                        <td style={rowStyle}>
                          {Number(entry.sundayHours || 0) > 0
                            ? Number(entry.sundayHours).toFixed(2)
                            : ""}
                        </td>
                        <td style={rowStyle}>
                          {Number(entry.sundayOT || 0) > 0
                            ? Number(entry.sundayOT).toFixed(2)
                            : ""}
                        </td>
                        <td style={rowStyle}>
                          {Number(entry.holidayHours || 0) > 0
                            ? Number(entry.holidayHours).toFixed(2)
                            : ""}
                        </td>
                        <td style={rowStyle}>
                          {Number(entry.holidayOT || 0) > 0
                            ? Number(entry.holidayOT).toFixed(2)
                            : ""}
                        </td>
                        <td style={rowStyle}>{entry.holidayType || ""}</td>
                        <td style={rowStyle}>
                          {Number(entry.nightDifferential || 0) > 0
                            ? Number(entry.nightDifferential).toFixed(2)
                            : ""}
                        </td>
                        <td style={rowStyle}>{entry.rawState || ""}</td>
                        <td style={rowStyle}>{entry.remarks || ""}</td>
                        <td style={rowStyle}>{entry.processed || ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : activeTab === "approvals" ? (
        <div className="schedule-approvals">
          {filteredComparisonReport && (
            <div className={`alert ${filteredComparisonReport.SkippedEntries.length ? "alert-warning" : "alert-info"}`}>
              <p className="mb-1">Last comparison for the current filter: {filteredComparisonReport.ComparedCount} of {filteredComparisonReport.TotalEntries} non-deleted entries compared; {filteredComparisonReport.NoExceptionCount} had no exception; {filteredComparisonReport.ExceptionCount} exceptions found.</p>
              <p className="mb-0">Only early arrivals, late departures, and work without a work schedule appear in the approval list.</p>
              {filteredComparisonReport.SkippedEntries.length > 0 && (
                <details className="mt-2" open>
                  <summary>{filteredComparisonReport.SkippedEntries.length} skipped entries — correct these and run Compare Schedules again</summary>
                  <div className="table-responsive mt-2" style={{ maxHeight: 320, overflowY: "auto" }}>
                    <table className="table table-sm mb-0">
                      <thead><tr><th>Entry</th><th>Employee / DTR ID</th><th>Date</th><th>In</th><th>Out</th><th>Reason</th></tr></thead>
                      <tbody>{filteredComparisonReport.SkippedEntries.map((entry) => (
                        <tr key={entry.id}><td>{entry.id}</td><td>{entry.empName} / {entry.empId}</td><td>{formatDate(entry.date)}</td><td>{formatTime(entry.timeIn)}</td><td>{formatTime(entry.timeOut)}</td><td>{entry.reason}</td></tr>
                      ))}</tbody>
                    </table>
                  </div>
                </details>
              )}
            </div>
          )}
          <div className="d-flex flex-wrap gap-2 mb-3">
            <Button variant="success" onClick={() => approveExceptionType()}>Approve All</Button>
            <Button variant="info" onClick={() => approveExceptionType("EARLY_IN")}>Approve All Early In</Button>
            <Button variant="info" onClick={() => approveExceptionType("LATE_OUT")}>Approve All Late Out</Button>
          </div>
          <div className="table-responsive"><table className="table table-bordered table-hover align-middle">
            <thead><tr>
              <th className="sortable-header" onClick={() => handleApprovalSort("employeeName")}>Employee{getApprovalSortIndicator("employeeName")}</th>
              <th className="sortable-header" onClick={() => handleApprovalSort("workDate")}>Date{getApprovalSortIndicator("workDate")}</th>
              <th className="sortable-header" onClick={() => handleApprovalSort("exceptionType")}>Exception{getApprovalSortIndicator("exceptionType")}</th>
              <th className="sortable-header" onClick={() => handleApprovalSort("scheduledTime")}>Scheduled{getApprovalSortIndicator("scheduledTime")}</th>
              <th className="sortable-header" onClick={() => handleApprovalSort("actualTime")}>Actual{getApprovalSortIndicator("actualTime")}</th>
              <th className="sortable-header" onClick={() => handleApprovalSort("availableMinutes")}>Available{getApprovalSortIndicator("availableMinutes")}</th>
              <th className="sortable-header" onClick={() => handleApprovalSort("approvalStatus")}>Approved{getApprovalSortIndicator("approvalStatus")}</th>
              <th>Actions</th>
            </tr></thead>
            <tbody>{sortedScheduleExceptions.length === 0 ? <tr><td colSpan="8" className="text-center text-muted">{scheduleExceptions.length === 0 ? "No schedule exceptions. Run Compare Schedules after analyzing punches." : "No schedule exceptions match the current filter."}</td></tr> : sortedScheduleExceptions.map((item) => <tr key={item.id} className={getApprovalRowClass(item)}>
              <td>{item.employeeName || item.empName}</td>
              <td>{formatDate(item.workDate)}</td>
              <td>{formatExceptionType(item)}</td>
              <td>{formatTime(item.scheduledTime)}</td>
              <td>{formatApprovalActual(item)}</td>
              <td>{Number(item.availableMinutes) === 0 ? "Punch only (no hours)" : `${item.availableMinutes} min`}</td>
              <td>{item.status === "APPROVED" ? <span className="badge bg-success fs-6">{formatApprovedTime(item)}</span> : "Pending"}</td>
              <td>{renderApprovalActions(item)}</td>
            </tr>)}</tbody>
          </table></div>
          <p className="text-muted">Pending records are ignored when payable hours are calculated. Actual punch times are never changed.</p>
        </div>
      ) : (
        <DTRTotalView
          entries={sortedEntries}
          batch={batch}
          holidays={holidays}
        />
      )}

      <ModalAlert
        show={showConfirmModal}
        onHide={() => setShowConfirmModal(false)}
        title="Confirm Time Entry"
        type="confirm"
        message={
          currentEntry
            ? `Previous record: ${currentEntry.current.empName} (${
                currentEntry.current.empId
              })
             Date: ${formatDateTime(
               currentEntry.current.date,
               currentEntry.current.time,
             )}

             Current record: ${currentEntry.next.empName} (${
               currentEntry.next.empId
             })
             Date: ${formatDateTime(
               currentEntry.next.date,
               currentEntry.next.time,
             )}

             Is this after-midnight time (${formatTime(
               currentEntry.next.time,
             )}) a timeout for the previous day's record?`
            : ""
        }
        confirmText="Yes, it's a timeout for previous day"
        cancelText="No, it's a new timein"
        onConfirm={() => handleConfirmTime(true)}
        onClose={() => handleConfirmTime(false)}
      />

      <FloatingTimeInput
        show={showFloatingTime}
        position={floatingPosition}
        onHide={() => setShowFloatingTime(false)}
        onSave={handleTimeUpdate}
        defaultTime={defaultTime}
        type={timeType}
        entry={selectedEntry}
        formatDate={formatDate}
      />

      <AddDateModal
        show={showAddDateModal}
        onHide={() => {
          setShowAddDateModal(false);
          setEmpId("");
          setEmpName("");
          setDate("");
          setTimeIn("08:00");
          setTimeOut("17:00");
        }}
        onSave={handleAddDate}
        batch={batch}
        empId={empId}
        empName={empName}
        date={date}
        timeIn={timeIn}
        timeOut={timeOut}
      />

      <EditPeriodModal
        show={showEditPeriodModal}
        onHide={() => setShowEditPeriodModal(false)}
        onSave={handleUpdatePeriod}
        batch={batch}
      />

      {showDateContextMenu && (
        <div
          ref={contextMenuRef}
          style={{
            position: "fixed",
            top: contextMenuPosition.y,
            left: contextMenuPosition.x,
            backgroundColor: "white",
            border: "1px solid #ccc",
            borderRadius: "4px",
            boxShadow: "0 2px 5px rgba(0,0,0,0.2)",
            zIndex: 1000,
            padding: "4px 0",
          }}
        >
          <div
            className="px-3 py-2"
            style={{ cursor: "pointer" }}
            onMouseEnter={(e) => (e.target.style.backgroundColor = "#f8f9fa")}
            onMouseLeave={(e) =>
              (e.target.style.backgroundColor = "transparent")
            }
            onClick={() => handleDateContextMenuAction("add")}
          >
            Add Next Day
          </div>
          <button
            type="button"
            className="dropdown-item px-3 py-2"
            onClick={() => handleDateContextMenuAction("rowsInOut")}
          >
            Rows In/Out
          </button>
          <div
            className="px-3 py-2"
            style={{ cursor: "pointer" }}
            onMouseEnter={(e) => (e.target.style.backgroundColor = "#f8f9fa")}
            onMouseLeave={(e) =>
              (e.target.style.backgroundColor = "transparent")
            }
            onClick={() => handleDateContextMenuAction("changeName")}
          >
            Change Name
          </div>
          <div
            className="px-3 py-2"
            style={{ cursor: "pointer" }}
            onMouseEnter={(e) => (e.target.style.backgroundColor = "#f8f9fa")}
            onMouseLeave={(e) =>
              (e.target.style.backgroundColor = "transparent")
            }
            onClick={() => handleDateContextMenuAction("delete")}
          >
            Delete Record
          </div>
        </div>
      )}

      <Modal
        show={showChangeNameModal}
        onHide={() => setShowChangeNameModal(false)}
      >
        <Modal.Header closeButton>
          <Modal.Title>Change Employee Name</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleChangeName();
            }}
          >
            <div className="mb-3">
              <label className="form-label">Current Name</label>
              <input
                type="text"
                className="form-control"
                value={contextMenuEntry?.empName || ""}
                disabled
              />
            </div>
            <div className="mb-3">
              <label className="form-label">New Name</label>
              <input
                type="text"
                className="form-control"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                required
                autoFocus
              />
            </div>
            <div className="d-flex justify-content-end gap-2">
              <Button
                variant="secondary"
                onClick={() => setShowChangeNameModal(false)}
              >
                Cancel
              </Button>
              <Button variant="primary" type="submit">
                Save Changes
              </Button>
            </div>
          </form>
        </Modal.Body>
      </Modal>
    </div>
  );
};

const FloatingTimeInput = ({
  show,
  position,
  onHide,
  onSave,
  defaultTime,
  type,
  entry,
  formatDate,
}) => {
  const [localPosition, setLocalPosition] = useState(position);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [hours, setHours] = useState("");
  const [minutes, setMinutes] = useState("");
  const [date, setDate] = useState("");
  const hourInputRef = useRef(null); // Add ref for the hour input field

  useEffect(() => {
    if (defaultTime) {
      const [h, m] = defaultTime.split(":");
      setHours(h);
      setMinutes(m);
    }

    // Set the date based on entry and type
    if (entry) {
      if (type === "in") {
        setDate(entry.date);
      } else {
        setDate(entry.dateOut || entry.date);
      }
    }
  }, [defaultTime, entry, type]);

  // Re-anchor popup whenever it is opened from a new click position.
  useEffect(() => {
    if (show) {
      setLocalPosition(position);
    }
  }, [show, position]);

  // Focus on the hour input when the popup appears
  useEffect(() => {
    if (show && hourInputRef.current) {
      setTimeout(() => {
        hourInputRef.current.focus();
      }, 50); // Small delay to ensure DOM is ready
    }
  }, [show]);

  const handleMouseDown = (e) => {
    setIsDragging(true);
    const rect = e.currentTarget.getBoundingClientRect();
    setDragOffset({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  const handleMouseMove = (e) => {
    if (isDragging) {
      setLocalPosition({
        x: e.clientX - dragOffset.x,
        y: e.clientY - dragOffset.y,
      });
    }
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  useEffect(() => {
    if (isDragging) {
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
      return () => {
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
      };
    }
  }, [isDragging]);

  const handleTimeSubmit = async (e) => {
    e.preventDefault();
    const formattedTime = `${hours.padStart(2, "0")}:${minutes.padStart(
      2,
      "0",
    )}:00`;
    onSave(formattedTime, date);
  };

  if (!show) return null;

  return (
    <div
      style={{
        position: "fixed",
        left: localPosition.x,
        top: localPosition.y,
        zIndex: 1050,
        backgroundColor: "white",
        border: "1px solid #ccc",
        borderRadius: "4px",
        boxShadow: "0 2px 10px rgba(0,0,0,0.1)",
        width: "320px",
      }}
    >
      <div
        style={{
          padding: "8px",
          backgroundColor: "#f8f9fa",
          borderBottom: "1px solid #ccc",
          cursor: "move",
          userSelect: "none",
        }}
        onMouseDown={handleMouseDown}
      >
        <div className="d-flex justify-content-between align-items-center">
          <span>Enter Time {type === "in" ? "In" : "Out"}</span>
          <button
            type="button"
            className="btn-close"
            onClick={onHide}
            aria-label="Close"
          ></button>
        </div>
      </div>

      <div style={{ padding: "15px" }}>
        <form onSubmit={handleTimeSubmit}>
          <div className="mb-2">
            <small>
              {entry?.empName} - {formatDate(entry?.date)}
            </small>
          </div>
          <div className="mb-3">
            <label className="form-label">Date</label>
            <input
              type="date"
              className="form-control"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>
          <div className="d-flex gap-2 align-items-center mb-3">
            <div>
              <label className="form-label">Hours</label>
              <input
                ref={hourInputRef} // Add ref to the hour input
                type="number"
                className="form-control"
                style={{ width: "80px" }}
                value={hours}
                onChange={(e) => {
                  const val = parseInt(e.target.value);
                  if (!isNaN(val) && val >= 0 && val <= 23) {
                    setHours(val.toString());
                  }
                }}
                onFocus={(e) => e.target.select()}
                min="0"
                max="23"
                required
              />
            </div>
            <div className="pt-4">:</div>
            <div>
              <label className="form-label">Minutes</label>
              <input
                type="number"
                className="form-control"
                style={{ width: "80px" }}
                value={minutes}
                onChange={(e) => {
                  const val = parseInt(e.target.value);
                  if (!isNaN(val) && val >= 0 && val <= 59) {
                    setMinutes(val.toString());
                  }
                }}
                onFocus={(e) => e.target.select()}
                min="0"
                max="59"
                required
              />
            </div>
          </div>
          <div className="d-flex justify-content-end gap-2">
            <Button variant="primary" type="submit">
              Save
            </Button>
            <Button variant="secondary" type="button" onClick={onHide}>
              Cancel
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

const AddDateModal = ({
  show,
  onHide,
  onSave,
  batch,
  empId,
  empName,
  date,
  timeIn,
  timeOut,
}) => {
  const [loading, setLoading] = useState(false);
  const [employees, setEmployees] = useState([]);
  const [localEmpId, setLocalEmpId] = useState(empId);
  const [localEmpName, setLocalEmpName] = useState(empName);
  const [localDate, setLocalDate] = useState(date);
  const [localTimeIn, setLocalTimeIn] = useState(timeIn);
  const [localTimeOut, setLocalTimeOut] = useState(timeOut);
  const timeInRef = useRef(null);

  useEffect(() => {
    if (show) {
      setLocalEmpId(empId);
      setLocalEmpName(empName);
      setLocalDate(date);
      setLocalTimeIn(timeIn);
      setLocalTimeOut(timeOut);
      fetchEmployees();

      // Focus on the time in field after the modal is shown
      setTimeout(() => {
        if (timeInRef.current) {
          timeInRef.current.focus();
        }
      }, 300); // Slightly longer delay for modal animation
    }
  }, [show, empId, empName, date, timeIn, timeOut]);

  const fetchEmployees = async () => {
    try {
      const response = await axios.get(`${ServerIP}/auth/dtr/DTRemployees`);
      if (response.data.Status) {
        setEmployees(response.data.Employees);
      }
    } catch (error) {
      console.error("Error fetching employees:", error);
    }
  };

  const handleAddDateSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);

    try {
      const parsedLocalDate = parseDateValue(localDate);
      const dayOfWeek = (parsedLocalDate || new Date(localDate)).toLocaleDateString("en-US", {
        weekday: "short",
      });

      const entry = {
        empId: localEmpId,
        empName: localEmpName,
        date: localDate,
        day: dayOfWeek,
        timeIn: localTimeIn + ":00",
        timeOut: localTimeOut + ":00",
        processed: 1,
        editedIn: 1,
        editedOut: 1,
        remarks: "MANUAL ADD",
      };

      await onSave(entry);
      onHide();
    } catch (error) {
      console.error("Error adding entry:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleEmployeeSelect = (e) => {
    const selectedEmp = employees.find((emp) => emp.empId === e.target.value);
    if (selectedEmp) {
      setLocalEmpId(selectedEmp.empId);
      setLocalEmpName(selectedEmp.empName);
    }
  };

  return (
    <Modal show={show} onHide={onHide}>
      <Modal.Header closeButton>
        <Modal.Title>Add Missing Date</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <form onSubmit={handleAddDateSubmit}>
          <div className="mb-3">
            <label className="form-label">Employee</label>
            <select
              className="form-select"
              value={localEmpId}
              onChange={handleEmployeeSelect}
              required
            >
              <option value="">Select Employee</option>
              {employees.map((emp) => (
                <option key={emp.empId} value={emp.empId}>
                  {emp.empName} ({emp.empId})
                </option>
              ))}
            </select>
          </div>
          <div className="mb-3">
            <label className="form-label">Date</label>
            <input
              type="date"
              className="form-control"
              value={localDate}
              onChange={(e) => setLocalDate(e.target.value)}
              min={batch.periodStart}
              max={batch.periodEnd}
              required
            />
          </div>
          <div className="mb-3">
            <label className="form-label">Time In (HH:MM)</label>
            <input
              ref={timeInRef}
              type="time"
              className="form-control"
              value={localTimeIn}
              onChange={(e) => setLocalTimeIn(e.target.value)}
              onFocus={(e) => e.target.select()}
              required
            />
          </div>
          <div className="mb-3">
            <label className="form-label">Time Out (HH:MM)</label>
            <input
              type="time"
              className="form-control"
              value={localTimeOut}
              onChange={(e) => setLocalTimeOut(e.target.value)}
              onFocus={(e) => e.target.select()}
              required
            />
          </div>
          <div className="d-flex justify-content-end gap-2">
            <Button variant="primary" type="submit" disabled={loading}>
              {loading ? "Saving..." : "Save"}
            </Button>
            <Button variant="secondary" onClick={onHide}>
              Cancel
            </Button>
          </div>
        </form>
      </Modal.Body>
    </Modal>
  );
};

const EditPeriodModal = ({ show, onHide, onSave, batch }) => {
  const [startDate, setStartDate] = useState(batch?.periodStart || "");
  const [endDate, setEndDate] = useState(batch?.periodEnd || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (show) {
      setStartDate(batch?.periodStart || "");
      setEndDate(batch?.periodEnd || "");
      setError("");
    }
  }, [show, batch]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    // Validate dates
    if (!startDate || !endDate) {
      setError("Both dates are required");
      return;
    }

    const start = new Date(startDate);
    const end = new Date(endDate);

    if (end < start) {
      setError("End date cannot be earlier than start date");
      return;
    }

    setLoading(true);
    try {
      await onSave(startDate, endDate);
    } catch (error) {
      setError("Failed to update period dates");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal show={show} onHide={onHide}>
      <Modal.Header closeButton>
        <Modal.Title>Edit Period Dates</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <form onSubmit={handleSubmit}>
          {error && <div className="alert alert-danger mb-3">{error}</div>}
          <div className="mb-3">
            <label className="form-label">Start Date</label>
            <input
              type="date"
              className="form-control"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
            />
          </div>
          <div className="mb-3">
            <label className="form-label">End Date</label>
            <input
              type="date"
              className="form-control"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              required
            />
          </div>
          <div className="d-flex justify-content-end gap-2">
            <Button variant="secondary" onClick={onHide}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={loading}>
              {loading ? "Saving..." : "Save Changes"}
            </Button>
          </div>
        </form>
      </Modal.Body>
    </Modal>
  );
};

export default DTRBatchView;

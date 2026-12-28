// Travel requests live in MongoDB behind /api/travel so the employee, their
// manager and Admin all see the same records.
export const API = process.env.REACT_APP_API_URL || "http://localhost:3003";

// Calls the travel API and returns { ok, status, data } without throwing on
// HTTP errors, so callers can show the backend's message.
export async function travelApi(token, path, { method = "GET", body } = {}) {
  try {
    const res = await fetch(`${API}/api/travel${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.success !== false, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { message: `Could not reach the server at ${API}` } };
  }
}

export function errorMessage({ status, data }, fallback = "Something went wrong") {
  if (status === 401) return "Your session has expired — log out and log in again";
  return data?.message || data?.error || (status ? `${fallback} (HTTP ${status})` : fallback);
}

// Must match backend/utils/travel/travelRules.js.
export const EVENT_GRACE_DAYS = 2;

// Notice needed before departure, by onward mode. Less notice is allowed but
// scored -1 per day late and escalated. Own Vehicle / Other: no rule.
export const NOTICE_RULES = {
  Flight: { months: 1 },
  Train: { months: 1 },
  Bus: { months: 1 },
  "Company Car": { hours: 24 },
  "Hired Car": { hours: 12 },
  "Hired Cab": { hours: 12 }, // old name of Hired Car
};
export const noticeRuleLabel = (rule) =>
  !rule ? "" : rule.months ? "1 month before departure" : `${rule.hours} hours before departure`;

// "Other" shows what was typed: "Other (Auto rickshaw)".
export const modeText = (mode, other) => (mode === "Other" && other ? `Other (${other})` : mode);

export const SLOT_START_HOUR = {
  "Early Morning (12 AM – 6 AM)": 0,
  "Morning (6 AM – 12 PM)": 6,
  "Afternoon (12 PM – 4 PM)": 12,
  "Evening (4 PM – 8 PM)": 16,
  "Night (8 PM – 12 AM)": 20,
};

export function departureAt(outDate, outTime) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(outDate || "")) return null;
  const hh = String(SLOT_START_HOUR[outTime] ?? 0).padStart(2, "0");
  const d = new Date(`${outDate}T${hh}:00:00+05:30`);
  return isNaN(d) ? null : d;
}

export function eventLag(eventCreatedAt, at = new Date()) {
  if (!eventCreatedAt) return null;
  return { days: Math.max(0, Math.floor((at - new Date(eventCreatedAt)) / 86400000)) };
}

// Flight / Train / Bus must be requested by one calendar month before
// departure (departure 14 Jan → by 14 Dec), -1 per calendar day after that;
// Company Car / Hired Car by 24 / 12 hours before the departure slot, -1 per
// started day after that. Mirrors employeeNoticeScore in
// backend/utils/travel/travelRules.js.
const DAY_MS = 86400000;
const istYmd = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const ymdDay = (ymd) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / DAY_MS;
export function noticeDeadline(outDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(outDate || "")) return "";
  const [y, m, d] = outDate.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 2, Math.min(d, lastDay))).toISOString().slice(0, 10);
}
// null when the mode has no notice rule or the date isn't picked yet.
export function noticeScore(outDate, outTime, outMode, at = new Date()) {
  const rule = NOTICE_RULES[outMode];
  if (!rule) return null;
  const label = noticeRuleLabel(rule);
  if (rule.months) {
    const deadline = noticeDeadline(outDate);
    if (!deadline) return null;
    const late = Math.max(0, ymdDay(istYmd(at)) - ymdDay(deadline));
    return { deadline, label, late, score: -late };
  }
  const dep = departureAt(outDate, outTime);
  if (!dep) return null;
  const due = new Date(dep.getTime() - rule.hours * 3600000);
  const ms = at - due;
  const late = ms > 0 ? Math.ceil(ms / DAY_MS) : 0;
  return { deadline: due.toISOString(), label, late, score: -late };
}

// A notice deadline: a "YYYY-MM-DD" day (month rule) or an instant (hour rule).
export const fmtDue = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || "") ? fmtDate(d) : fmtDateTime(d));

export const fmtDate = (d) => {
  if (!d) return "—";
  const x = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00+05:30`) : new Date(d);
  return isNaN(x) ? d : x.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

// 24-hour clock, IST: "13 Nov 2026, 07:00".
export const fmtTime = (d) =>
  d ? new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }) : "";
export const fmtDateTime = (d) => (d ? `${fmtDate(d)}, ${fmtTime(d)}` : "—");

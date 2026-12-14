// Ticket Status & Score, judged against the raiser's "Action Needed By"
// (plan_date):
//   Closed (In Time) = 0          — done on or before the planned day
//   Overdue          = -1 per day — still open after the planned day
//   Closed Late      = -1 per day — done after the planned day
// Judged by calendar day (IST) only, not the hour, and only WORKING days
// count: week-offs, public holidays and the ticket admin's approved leave
// (the "off days", from HR-Forms — see utils/workCalendar.js) are skipped.
// E.g. planned Fri, closed Mon with Sat/Sun off = -1. A ticket planned for
// today has no score yet, even if its planned time has passed.
// Open tickets still within their planned day have no score (null), and so
// do older tickets raised before a deadline was required.
// Short-notice tickets (raised less than 24 working hours before Action
// Needed By) get a grace instead: no Overdue / -1 until 36 working hours
// after the ticket was raised; then -1, and -1 per further 24 working hours.
// Mirrored in frontend/src/pages/tickets/ticketScore.js — keep in sync.
const DONE_STATUSES = ["Resolved", "Closed"];

const MS_PER_DAY = 86400000;
const IST_OFFSET_MS = 5.5 * 3600000;

// "YYYY-MM-DD" of a moment in India time.
const istDay = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const dayNum = (ymd) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / MS_PER_DAY;
const ymdOf = (n) => new Date(n * MS_PER_DAY).toISOString().slice(0, 10);

// Off days ("YYYY-MM-DD") used when a caller doesn't pass its own — set from
// the HR-Forms working calendar whenever it is (re)loaded.
let defaultOffDays = new Set();
function setOffDays(days) {
  defaultOffDays = new Set(days || []);
}

// Working days after the deadline's day, up to and including `at`'s day;
// 0 means not late.
function daysLate(deadline, at, offDays) {
  const from = dayNum(istDay(deadline));
  const to = dayNum(istDay(at));
  if (to - from > 2000) return to - from; // nonsense dates — don't loop forever
  let late = 0;
  for (let n = from + 1; n <= to; n += 1) if (!offDays.has(ymdOf(n))) late += 1;
  return late;
}

// Hours between two moments, leaving out every off day (00:00–24:00 IST).
// Used for the short-notice escalation: less than 24 working hours.
function workingHoursBetween(from, to, offDays = defaultOffDays) {
  const start = new Date(from).getTime();
  const end = new Date(to).getTime();
  if (!(end > start)) return 0;
  let ms = end - start;
  const first = dayNum(istDay(start));
  const last = dayNum(istDay(end));
  if (last - first > 2000) return ms / 3600000; // nonsense dates — don't loop forever
  for (let n = first; n <= last; n += 1) {
    if (!offDays.has(ymdOf(n))) continue;
    const dayStart = n * MS_PER_DAY - IST_OFFSET_MS;
    const overlap = Math.min(end, dayStart + MS_PER_DAY) - Math.max(start, dayStart);
    if (overlap > 0) ms -= overlap;
  }
  return ms / 3600000;
}

const SHORT_NOTICE_GRACE_HOURS = 36;

// Late "days" for a short-notice ticket at `at`: 0 within the 36-hour grace,
// then 1 + one per further 24 working hours.
function shortNoticeLate(ticket, at, offDays) {
  if (!ticket.createdAt) return 0;
  const hours = workingHoursBetween(ticket.createdAt, at, offDays);
  return hours > SHORT_NOTICE_GRACE_HOURS ? Math.ceil((hours - SHORT_NOTICE_GRACE_HOURS) / 24) : 0;
}

const lateBy = (ticket, deadline, at, offDays) =>
  ticket.short_notice ? shortNoticeLate(ticket, at, offDays) : daysLate(deadline, at, offDays);

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

function ticketScore(ticket, now = new Date(), offDays = defaultOffDays) {
  const deadline = ticket.plan_date ? new Date(ticket.plan_date) : null;
  const isDone = DONE_STATUSES.includes(ticket.status);

  if (isDone) {
    const doneAt = ticket.done_date ? new Date(ticket.done_date) : null;
    if (!deadline || !doneAt) return { label: "Closed", score: null };
    const late = lateBy(ticket, deadline, doneAt, offDays);
    if (late <= 0) return { label: "Closed (In Time)", score: 0 };
    return { label: "Closed Late", score: -late };
  }

  const late = deadline ? lateBy(ticket, deadline, now, offDays) : 0;
  if (late > 0) return { label: "Overdue", score: -late };
  return { label: ticket.status || "Open", score: null };
}

// "1 Day 1 hour (25 hours)" — time from raised to done.
function formatTurnaround(from, to) {
  if (!from || !to) return "";
  const totalHours = Math.max(0, Math.round((new Date(to) - new Date(from)) / 3600000));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const parts = [];
  if (days) parts.push(plural(days, "Day"));
  if (hours || !days) parts.push(plural(hours, "hour"));
  return `${parts.join(" ")} (${plural(totalHours, "hour")})`;
}

module.exports = { ticketScore, formatTurnaround, workingHoursBetween, setOffDays, DONE_STATUSES };

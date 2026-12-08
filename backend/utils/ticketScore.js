// Ticket Status & Score, judged against the raiser's "Action Needed By"
// (plan_date):
//   Closed (In Time) = 0          — done on or before the planned day
//   Overdue          = -1 per day — still open after the planned day
//   Closed Late      = -1 per day — done after the planned day
// Judged by calendar day (IST) only, not the hour: on 8 Dec a ticket planned
// for 6 Dec is -2, for 7 Dec is -1, and for 8 Dec has no score yet — even
// if its planned time has passed. Closing it any time on 8 Dec is in time.
// Open tickets still within their planned day have no score (null), and so
// do older tickets raised before a deadline was required.
// Mirrored in frontend/src/pages/tickets/ticketScore.js — keep in sync.
const DONE_STATUSES = ["Resolved", "Closed"];

// "YYYY-MM-DD" of a moment in India time.
const istDay = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

// Whole calendar days from the deadline's day to `at`'s day; 0 or less
// means not late.
function daysLate(deadline, at) {
  return Math.round((new Date(istDay(at)) - new Date(istDay(deadline))) / 86400000);
}

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

function ticketScore(ticket, now = new Date()) {
  const deadline = ticket.plan_date ? new Date(ticket.plan_date) : null;
  const isDone = DONE_STATUSES.includes(ticket.status);

  if (isDone) {
    const doneAt = ticket.done_date ? new Date(ticket.done_date) : null;
    if (!deadline || !doneAt) return { label: "Closed", score: null };
    const late = daysLate(deadline, doneAt);
    if (late <= 0) return { label: "Closed (In Time)", score: 0 };
    return { label: "Closed Late", score: -late };
  }

  const late = deadline ? daysLate(deadline, now) : 0;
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

module.exports = { ticketScore, formatTurnaround, DONE_STATUSES };

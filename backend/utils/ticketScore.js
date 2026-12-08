// Ticket Status & Score, judged against the raiser's "Action Needed By"
// (plan_date):
//   Closed (In Time) = 0   — done on or before the deadline
//   Closed Late      = -1  — done after the deadline
//   Overdue          = -1  — still open past the deadline
// Open tickets still within their deadline have no score yet (null), and so
// do older tickets raised before a deadline was required.
// Mirrored in frontend/src/pages/tickets/ticketScore.js — keep in sync.
const DONE_STATUSES = ["Resolved", "Closed"];

function ticketScore(ticket, now = new Date()) {
  const deadline = ticket.plan_date ? new Date(ticket.plan_date) : null;
  const isDone = DONE_STATUSES.includes(ticket.status);

  if (isDone) {
    const doneAt = ticket.done_date ? new Date(ticket.done_date) : null;
    if (!deadline || !doneAt) return { label: "Closed", score: null };
    return doneAt <= deadline
      ? { label: "Closed (In Time)", score: 0 }
      : { label: "Closed Late", score: -1 };
  }

  if (deadline && now > deadline) return { label: "Overdue", score: -1 };
  return { label: ticket.status || "Open", score: null };
}

// "1 Day 1 hour (25 hours)" — time from raised to done.
function formatTurnaround(from, to) {
  if (!from || !to) return "";
  const totalHours = Math.max(0, Math.round((new Date(to) - new Date(from)) / 3600000));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const parts = [];
  if (days) parts.push(plural(days, "Day"));
  if (hours || !days) parts.push(plural(hours, "hour"));
  return `${parts.join(" ")} (${plural(totalHours, "hour")})`;
}

module.exports = { ticketScore, formatTurnaround, DONE_STATUSES };

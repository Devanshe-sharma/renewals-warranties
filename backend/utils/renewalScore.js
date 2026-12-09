// Renewal item status & score — the same numbers as the Score column on the
// Renewals & Warranties dashboard (frontend/src/pages/dashboard.js,
// computeStatus / computeItemScore):
//   overdue      — today is past the end date; score = -1 per day past it
//   due          — on/after the 2nd-reminder date, not yet past the end date; 0
//   not_yet_due  — before the 2nd-reminder date (or no end date); 0
// Dates are compared as calendar days the way the dashboard reads them (the
// stored date's "YYYY-MM-DD"), against today in IST. Recording a renewal
// moves the item's end date forward, so a renewed item scores 0 again.
const MS_PER_DAY = 86400000;

const storedDay = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);
const istToday = (now = new Date()) => now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const dayDiff = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / MS_PER_DAY);

function renewalScore(renewal, now = new Date()) {
  const today = istToday(now);
  const end = storedDay(renewal.end_date);
  const r2 = storedDay(renewal.reminder2_date);

  if (!end) return { status: "not_yet_due", score: 0, days_overdue: 0 };
  if (today > end) {
    const days = dayDiff(end, today);
    return { status: "overdue", score: -days, days_overdue: days };
  }
  if (r2 && today >= r2) return { status: "due", score: 0, days_overdue: 0 };
  return { status: "not_yet_due", score: 0, days_overdue: 0 };
}

module.exports = { renewalScore };

// Business rules for travel requests — kept in one place so the routes,
// the escalation cron and the emails all agree.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// Notice the employee must give before departure, by onward mode. A request
// with less notice still goes through, but is scored -1 per day late and
// escalated on the HR-Forms dashboard. Modes not listed (Own Vehicle, Other)
// have no notice rule: no score, no escalation. "Hired Cab" is the old name
// of Hired Car, on requests raised before Dec 2026.
const NOTICE_RULES = {
  Flight: { months: 1 },
  Train: { months: 1 },
  Bus: { months: 1 },
  'Company Car': { hours: 24 },
  'Hired Car': { hours: 12 },
  'Hired Cab': { hours: 12 },
};

const noticeRuleFor = (mode) => NOTICE_RULES[mode] || null;

const noticeRuleLabel = (rule) =>
  !rule ? '' : rule.months ? '1 month before departure' : `${rule.hours} hours before departure`;

// Admin gets 2 days from manager approval to book.
const ADMIN_BOOKING_WINDOW_HOURS = 48;

// Linked event: how many days after the event was created the request came
// in — shown to the manager for context, not scored.
const EVENT_GRACE_DAYS = 2;

// Escalation timings.
const MANAGER_REMINDER_HOURS = 24;
const MANAGER_ESCALATE_HOURS = 48;
const ADMIN_REMINDER_HOURS = 24; // after approval; escalation is at adminDueAt

// Start hour (IST) of each departure time slot on the form.
const SLOT_START_HOUR = {
  'Early Morning (12 AM – 6 AM)': 0,
  'Morning (6 AM – 12 PM)': 6,
  'Afternoon (12 PM – 4 PM)': 12,
  'Evening (4 PM – 8 PM)': 16,
  'Night (8 PM – 12 AM)': 20,
};

// Departure as an instant: the start of the chosen slot in IST (server runs
// in UTC, so the offset is pinned). No slot → start of the day, the strictest.
function departureAt(outDate, outTime) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(outDate || '')) return null;
  const hh = String(SLOT_START_HOUR[outTime] ?? 0).padStart(2, '0');
  const d = new Date(`${outDate}T${hh}:00:00+05:30`);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Only a departure day in the past is refused; short notice is scored instead.
function noticeError(outDate, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(outDate || '')) return 'Departure date is required';
  return outDate < istYmd(now) ? 'The departure date cannot be in the past.' : '';
}

function eventLag(eventCreatedAt, requestedAt = new Date()) {
  if (!eventCreatedAt) return { eventLagDays: null };
  return { eventLagDays: Math.max(0, Math.floor((requestedAt - new Date(eventCreatedAt)) / DAY)) };
}

// Employee notice, by onward mode (NOTICE_RULES):
//  - Flight / Train / Bus: by one calendar month before departure —
//    departure 14 Jan → by 14 Dec; each calendar day after that is -1
//    (filled 18 Dec → -4). Calendar days in IST. A month-end that doesn't
//    exist one month earlier falls back to that month's last day
//    (31 Mar → 28/29 Feb). noticeDeadline is "YYYY-MM-DD".
//  - Company Car 24 h / Hired Car 12 h: by that many hours before the start
//    of the departure slot; -1 per started day after that (6 hours late →
//    -1). noticeDeadline is the full ISO instant.
// A late request is "short notice": escalated against whoever filled it in
// HR-Forms, and the Admin isn't scored on it.
const istYmd = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const ymdDay = (ymd) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / DAY;

function noticeDeadline(outDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(outDate || '')) return '';
  const [y, m, d] = outDate.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m - 1, 0)).getUTCDate(); // last day of the previous month
  return new Date(Date.UTC(y, m - 2, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

function employeeNoticeScore(outDate, outTime, outMode, submittedAt = new Date()) {
  const none = { noticeDeadline: '', noticeRule: '', noticeLateDays: 0, employeeScore: 0, shortNotice: false };
  const rule = noticeRuleFor(outMode);
  if (!rule) return none;
  let deadline = '';
  let late = 0;
  if (rule.months) {
    deadline = noticeDeadline(outDate);
    if (!deadline) return none;
    late = Math.max(0, ymdDay(istYmd(submittedAt)) - ymdDay(deadline));
  } else {
    const dep = departureAt(outDate, outTime);
    if (!dep) return none;
    const due = new Date(dep.getTime() - rule.hours * HOUR);
    deadline = due.toISOString();
    const ms = new Date(submittedAt) - due;
    late = ms > 0 ? Math.ceil(ms / DAY) : 0;
  }
  return { noticeDeadline: deadline, noticeRule: noticeRuleLabel(rule), noticeLateDays: late, employeeScore: -late, shortNotice: late > 0 };
}

// Full days (rounded up) past the due time; 0 if on time. On a short-notice
// request the delay is still shown but the Admin's score stays 0.
function adminDelay(adminDueAt, at = new Date(), shortNotice = false) {
  if (!adminDueAt) return { adminDelayDays: 0, adminScore: 0 };
  const late = at - new Date(adminDueAt);
  const days = late > 0 ? Math.ceil(late / DAY) : 0;
  return { adminDelayDays: days, adminScore: days && !shortNotice ? -days : 0 };
}

function describeLag(days) {
  if (days == null) return '—';
  if (days === 0) return 'Same day';
  return `${days} day${days === 1 ? '' : 's'}`;
}

module.exports = {
  HOUR,
  DAY,
  NOTICE_RULES,
  noticeRuleFor,
  noticeRuleLabel,
  ADMIN_BOOKING_WINDOW_HOURS,
  EVENT_GRACE_DAYS,
  MANAGER_REMINDER_HOURS,
  MANAGER_ESCALATE_HOURS,
  ADMIN_REMINDER_HOURS,
  noticeDeadline,
  employeeNoticeScore,
  eventLag,
  departureAt,
  noticeError,
  adminDelay,
  describeLag,
};

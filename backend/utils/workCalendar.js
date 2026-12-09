// The ticket admin's non-working days, from HR-Forms
// (GET /api/external/working-calendar): week-offs, public holidays and the
// admin's approved full-day leave. Ticket scoring and the short-notice
// escalation skip these days (see utils/ticketScore.js).
//
// Covers a year back (closed tickets keep their score) to four months ahead
// (Action Needed By dates). Cached for 10 minutes; if HR-Forms can't be
// reached the last good copy is kept, and with none yet every day counts.
const { setOffDays } = require("./ticketScore");

const TICKET_ADMIN_EMAIL = "admin@briskolive.com";
const CACHE_TTL_MS = 10 * 60 * 1000;
const DAY = 86400000;

let cache = { days: null, fetchedAt: 0 };
let inFlight = null;

const ymd = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

// Same HR-Forms host and key as the ticket escalation call.
function calendarUrl() {
  if (process.env.HR_WORKING_CALENDAR_URL) return process.env.HR_WORKING_CALENDAR_URL;
  const esc = process.env.HR_TICKET_ESCALATION_URL || "";
  return esc ? esc.replace(/\/ticket-escalations\/?$/, "/working-calendar") : "";
}

async function load() {
  const url = calendarUrl();
  const key = process.env.HR_TICKET_ESCALATION_API_KEY;
  if (!url || !key) throw new Error("HR working calendar URL / key not set");
  const now = Date.now();
  const qs = new URLSearchParams({
    from: ymd(now - 365 * DAY),
    to: ymd(now + 120 * DAY),
    email: TICKET_ADMIN_EMAIL,
  });
  const res = await fetch(`${url}?${qs}`, { headers: { "x-api-key": key } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) {
    throw new Error(`HR-Forms responded with ${res.status}${data.error ? `: ${data.error}` : ""}`);
  }
  return data.offDays || [];
}

// Never throws — returns the off days as an array of "YYYY-MM-DD".
async function getOffDays() {
  if (cache.days && Date.now() - cache.fetchedAt < CACHE_TTL_MS) return cache.days;
  if (!inFlight) {
    inFlight = load()
      .then((days) => {
        cache = { days, fetchedAt: Date.now() };
        setOffDays(days);
      })
      .catch((err) => console.error("HR working calendar fetch failed:", err.message))
      .finally(() => { inFlight = null; });
  }
  await inFlight;
  return cache.days || [];
}

module.exports = { getOffDays };

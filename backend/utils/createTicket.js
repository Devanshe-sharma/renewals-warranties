// Shared ticket creation — used by POST /api/tickets (a logged-in user) and
// POST /api/external/tickets (another system, e.g. HR-Forms raising a
// Joining Kit ticket). Callers validate their own input; this computes the
// short-notice flag, looks up designations, saves the ticket, reports a
// short-notice escalation to HR-Forms and sends the "new ticket" mail.
const Ticket = require("../models/Ticket");
const { getHrEmployees } = require("./hrEmployees");
const { reportTicketEscalation } = require("./hrTicketEscalation");
const sendTicketMail = require("./mailer/services/sendTicketMail");
const { getOffDays } = require("./workCalendar");
const { workingHoursBetween } = require("./ticketScore");

// Fixed ticket-handling mailbox; every ticket is assigned to it.
const TICKET_ADMIN_EMAIL = "admin@briskolive.com";

// Earliest Action Needed By date per priority — Critical can be today,
// Medium needs 2+ days out, Low needs 4+ days out.
const MIN_PLAN_DAYS_BY_PRIORITY = { Critical: 0, Medium: 2, Low: 4 };

// A ticket raised with less than this much notice before its Action Needed
// By date/time is escalated on the HR-Forms dashboard. Working hours only:
// the admin's week-offs, holidays and leave days don't count.
const ESCALATION_NOTICE_HOURS = 24;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// Ticket categories. Stationery requests are never escalated for short
// notice, whatever their priority or Action Needed By time.
const CATEGORIES = ["General", "Stationery"];
const NO_ESCALATION_CATEGORIES = ["Stationery"];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const lower = (e) => String(e || "").trim().toLowerCase();

function minPlanDate(priority) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + (MIN_PLAN_DAYS_BY_PRIORITY[priority] ?? 0));
  return d;
}

// The least urgent priority whose earliest allowed date still fits planAt:
// Low if 4+ days out, Medium if 2+ days out, otherwise Critical.
function priorityForPlan(planAt) {
  for (const p of ["Low", "Medium"]) {
    if (planAt >= minPlanDate(p)) return p;
  }
  return "Critical";
}

// Accepts either an array or a comma-separated string, trims, lowercases,
// drops anything that isn't a valid-looking address, and dedupes.
function normalizeCc(cc) {
  const list = Array.isArray(cc) ? cc : String(cc || "").split(",");
  return [...new Set(list.map(lower).filter((e) => EMAIL_RE.test(e)))];
}

// Name/designation from the HR-Forms onboarding registry; never throws —
// a ticket still works without a designation if HR-Forms is down.
async function hrLookup(email) {
  try {
    const employees = await getHrEmployees();
    return employees.find((e) => e.email === lower(email)) || null;
  } catch {
    return null;
  }
}

// "HH:MM" of a moment in India time.
const istTime = (d) =>
  new Date(d).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });

/**
 * @param {object} p
 * @param {{id:string,name:string,email:string,role?:string}} p.raiser
 * @param {Date} p.planAt                Action Needed By instant (validated by caller)
 * @param {string} p.planTime            "HH:MM" it was built from
 * @param {string} [p.sourceRef]         idempotency key from another system
 * @param {string} [p.shortNoticeReason] why less than 24h notice was given
 * @param {string} [p.activityMessage]   first activity line (default "Ticket raised")
 * @param {(path:string)=>string} [p.absoluteUrl] turns an uploaded file path into a URL for the mail
 */
async function createTicket(p) {
  const now = new Date();
  const category = CATEGORIES.includes(p.category) ? p.category : "General";

  const offDays = new Set(await getOffDays());
  const shortNotice =
    !NO_ESCALATION_CATEGORIES.includes(category) &&
    workingHoursBetween(now, p.planAt, offDays) < ESCALATION_NOTICE_HOURS;

  const [raiserHr, assigneeHr] = await Promise.all([
    hrLookup(p.raiser.email),
    hrLookup(TICKET_ADMIN_EMAIL),
  ]);

  const fileUrl = p.attachment_file_url || "";
  const ticket = await Ticket.create({
    title: String(p.title).trim(),
    description: String(p.description).trim(),
    priority: p.priority,
    category,
    attachment_link: p.attachment_link || "",
    attachment_file_url: fileUrl,
    attachment_file_name: fileUrl ? String(p.attachment_file_name || "").trim().slice(0, 200) : "",
    plan_date: p.planAt,
    plan_time: p.planTime,
    short_notice: shortNotice,
    short_notice_reason: String(p.shortNoticeReason || "").trim().slice(0, 1000),
    ...(p.sourceRef ? { source_ref: p.sourceRef } : {}),
    cc: normalizeCc(p.cc),
    raised_by_id: p.raiser.id,
    // The HR-Forms employee record's name wins over the login name: shared
    // role mailboxes (sales.manager@, inventory.manager@) keep a leaver's
    // name on the HR-Forms login account after someone new takes over.
    raised_by_name: raiserHr?.name || p.raiser.name,
    raised_by_email: p.raiser.email,
    raised_by_role: p.raiser.role || "user",
    raised_by_designation: raiserHr?.designation || "",
    assigned_to_name: assigneeHr?.name || "Admin",
    assigned_to_designation: assigneeHr?.designation || "",
    activity: [
      {
        author_id: p.raiser.id,
        author_name: p.raiser.name,
        action: "created",
        message: p.activityMessage || "Ticket raised",
      },
    ],
  });

  // Short-notice tickets are escalated on the HR-Forms dashboard only.
  // Fire-and-forget: the hourly cron retries if HR-Forms is unreachable.
  // A ticket raised with a short-notice reason (e.g. HR-Forms' Joining Kit
  // after a last-minute joining) is not escalated — the reason is recorded.
  if (shortNotice && !ticket.short_notice_reason) {
    reportTicketEscalation(ticket).catch((err) =>
      console.error(`HR escalation for ${ticket.ticket_id} failed:`, err.message)
    );
  }

  sendTicketMail(ticket, {
    kind: "new",
    actorEmail: p.raiser.email,
    attachmentUrl: p.absoluteUrl ? p.absoluteUrl(ticket.attachment_file_url) : "",
  }).catch((err) => console.error("Ticket created mail failed:", err));

  return ticket;
}

module.exports = {
  createTicket,
  minPlanDate,
  priorityForPlan,
  normalizeCc,
  hrLookup,
  istTime,
  lower,
  EMAIL_RE,
  TIME_RE,
  CATEGORIES,
  TICKET_ADMIN_EMAIL,
  MIN_PLAN_DAYS_BY_PRIORITY,
};

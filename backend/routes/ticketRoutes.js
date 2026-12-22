const express = require("express");
const router = express.Router();

const Ticket = require("../models/Ticket");
const { getHrEmployees } = require("../utils/hrEmployees");
const { reportTicketEscalation } = require("../utils/hrTicketEscalation");
const sendTicketMail = require("../utils/mailer/services/sendTicketMail");
const { getOffDays } = require("../utils/workCalendar");
const { workingHoursBetween } = require("../utils/ticketScore");

// Statuses the assignee can set from the Status + Remark thread.
const SETTABLE_STATUSES = ["Open", "In Progress", "Closed"];
const DONE_STATUSES = ["Resolved", "Closed"];

// Full ticket access (see every ticket, change status, delete any ticket) —
// not just whoever HR-Forms happens to report as 'Admin' for the day:
//  - the fixed ticket-handling mailbox
//  - the portal admin (dev owner of this app)
//  - anyone HR-Forms reports as Admin or Management
// Everyone else sees the tickets they raised or are kept in CC on.
const TICKET_ADMIN_EMAIL = "admin@briskolive.com";
const PORTAL_ADMIN_EMAIL = "software.developer@briskolive.com";
const FULL_ACCESS_ROLES = ["admin", "management"];

const isTicketAdmin = (req) =>
  req.user.email === TICKET_ADMIN_EMAIL ||
  req.user.email === PORTAL_ADMIN_EMAIL ||
  FULL_ACCESS_ROLES.includes(req.user.role);

const lower = (e) => String(e || "").trim().toLowerCase();

const isRaiser = (req, ticket) => ticket.raised_by_id === req.user.id;
const isCcd = (req, ticket) => (ticket.cc || []).map(lower).includes(lower(req.user.email));

// "In the chain": the assignee side, the requester, and anyone kept in CC.
const inChain = (req, ticket) => isTicketAdmin(req) || isRaiser(req, ticket) || isCcd(req, ticket);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Earliest Action Needed By date per priority — Critical can be today,
// Medium needs 2+ days out, Low needs 4+ days out. Enforced here (not just
// via the form's <input min>, which a client can bypass).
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

function minPlanDate(priority) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + (MIN_PLAN_DAYS_BY_PRIORITY[priority] ?? 0));
  return d;
}

// Accepts either an array or a comma-separated string from the form,
// trims, lowercases, drops anything that isn't a valid-looking address,
// and dedupes.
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

// Uploaded files are stored as a site-relative path; emails need a full URL.
const absoluteUrl = (req, path) => (path ? `${req.protocol}://${req.get("host")}${path}` : "");

const ticketAdminOnly = (req, res, next) => {
  if (!isTicketAdmin(req)) {
    return res.status(403).json({
      success: false,
      message: "Only the ticket admin can perform this action",
    });
  }
  next();
};

// ── Employee picker for "Keep in CC" ────────────────────────────────────
// Proxies HR-Forms's onboarding records (via the shared getHrEmployees
// helper) so the raise-ticket form can offer a dropdown instead of
// free-typed addresses.
// Group mailboxes offered alongside employees. Management isn't listed:
// it's already CC'd on every ticket email (see sendTicketMail.js).
// Override with TICKET_CC_GROUPS="HR=hr@briskolive.com,Accounts=accounts@..."
const DEFAULT_CC_GROUPS = "HR=hr@briskolive.com,Accounts=accounts@briskolive.com";

function ccGroups() {
  return (process.env.TICKET_CC_GROUPS || DEFAULT_CC_GROUPS)
    .split(",")
    .map((pair) => {
      const [name, email] = pair.split("=").map((s) => (s || "").trim());
      return { name: `${name} (group)`, email: lower(email), group: true };
    })
    .filter((g) => EMAIL_RE.test(g.email));
}

// Groups are always returned, even when the HR-Forms employee lookup fails.
router.get("/employees", async (req, res) => {
  const groups = ccGroups();
  try {
    const employees = await getHrEmployees();
    res.json({ success: true, data: employees, groups });
  } catch (err) {
    res.status(502).json({
      success: false,
      message: "Could not load employee list from HR-Forms",
      groups,
    });
  }
});

//
// GET ALL — admin sees everything; others see tickets they raised or are
// CC'd on. ?mine=true limits anyone to the tickets they raised.
//
router.get("/", async (req, res) => {
  try {
    let filter = {};

    if (req.query.mine === "true") {
      filter.raised_by_id = req.user.id;
    } else if (!isTicketAdmin(req)) {
      filter.$or = [{ raised_by_id: req.user.id }, { cc: lower(req.user.email) }];
    }

    if (req.query.status) filter.status = req.query.status;
    if (req.query.priority) filter.priority = req.query.priority;

    const [tickets, offDays] = await Promise.all([
      Ticket.find(filter).sort({ createdAt: -1 }),
      getOffDays(),
    ]);

    // offDays: the admin's non-working days, for the page's score.
    res.json({ success: true, data: tickets, offDays });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

//
// The admin's non-working days (HR-Forms) — the raise form uses them for its
// short-notice warning.
//
router.get("/calendar", async (req, res) => {
  res.json({ success: true, offDays: await getOffDays() });
});

//
// GET ONE
//
router.get("/:id", async (req, res) => {
  try {
    const ticket = await Ticket.findById(req.params.id);

    if (!ticket) {
      return res.status(404).json({ success: false, message: "Ticket not found" });
    }

    if (!inChain(req, ticket)) {
      return res.status(403).json({ success: false, message: "You do not have access to this ticket" });
    }

    res.json({ success: true, data: ticket });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

//
// CREATE TICKET
//
router.post("/", async (req, res) => {
  try {
    const { title, description, priority, category: rawCategory, attachment_link, attachment_file_url, attachment_file_name, plan_date, plan_time, cc } = req.body;

    if (!title?.trim() || !description?.trim()) {
      return res.status(400).json({ success: false, message: "Title and description are required" });
    }

    const category = CATEGORIES.includes(rawCategory) ? rawCategory : "General";

    // Action Needed By — required. The form sends plan_date as the combined
    // date + time instant, plus the "HH:MM" it was built from.
    const now = new Date();
    const planAt = plan_date ? new Date(plan_date) : null;
    if (!planAt || Number.isNaN(planAt.getTime()) || !TIME_RE.test(plan_time || "")) {
      return res.status(400).json({
        success: false,
        message: "Please pick the date and time by when you need action",
      });
    }
    if (planAt <= now) {
      return res.status(400).json({
        success: false,
        message: "The Action Needed By date and time must be in the future",
      });
    }
    const min = minPlanDate(priority);
    if (planAt < min) {
      return res.status(400).json({
        success: false,
        message: `For ${priority || "this"} priority, Action Needed By can't be earlier than ${min.toLocaleDateString("en-IN")}`,
      });
    }

    const offDays = new Set(await getOffDays());
    const shortNotice =
      !NO_ESCALATION_CATEGORIES.includes(category) &&
      workingHoursBetween(now, planAt, offDays) < ESCALATION_NOTICE_HOURS;

    const [raiserHr, assigneeHr] = await Promise.all([
      hrLookup(req.user.email),
      hrLookup(TICKET_ADMIN_EMAIL),
    ]);

    const ticket = await Ticket.create({
      title: title.trim(),
      description: description.trim(),
      priority,
      category,
      attachment_link: attachment_link || "",
      attachment_file_url: attachment_file_url || "",
      attachment_file_name: attachment_file_url ? String(attachment_file_name || "").trim().slice(0, 200) : "",
      plan_date: planAt,
      plan_time,
      short_notice: shortNotice,
      cc: normalizeCc(cc),
      raised_by_id: req.user.id,
      raised_by_name: req.user.name,
      raised_by_email: req.user.email,
      raised_by_role: req.user.role,
      raised_by_designation: raiserHr?.designation || "",
      assigned_to_name: assigneeHr?.name || "Admin",
      assigned_to_designation: assigneeHr?.designation || "",
      activity: [
        {
          author_id: req.user.id,
          author_name: req.user.name,
          action: "created",
          message: "Ticket raised",
        },
      ],
    });

    // Short-notice tickets are escalated on the HR-Forms dashboard only.
    // Fire-and-forget: the hourly cron retries if HR-Forms is unreachable.
    if (shortNotice) {
      reportTicketEscalation(ticket).catch((err) =>
        console.error(`HR escalation for ${ticket.ticket_id} failed:`, err.message)
      );
    }

    sendTicketMail(ticket, {
      kind: "new",
      actorEmail: req.user.email,
      attachmentUrl: absoluteUrl(req, ticket.attachment_file_url),
    }).catch((err) => console.error("Ticket created mail failed:", err));

    res.json({ success: true, data: ticket });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

//
// ADD STATUS + REMARK — anyone in the chain (assignee/admin, requester,
// anyone kept in CC), as many times as needed. Only the assignee side can
// change the status; everyone else adds a remark. The assignee can also
// add people to CC. Every update is emailed into the ticket's thread.
//
router.post("/:id/updates", async (req, res) => {
  try {
    const ticket = await Ticket.findById(req.params.id);

    if (!ticket) {
      return res.status(404).json({ success: false, message: "Ticket not found" });
    }
    if (!inChain(req, ticket)) {
      return res.status(403).json({ success: false, message: "You are not part of this ticket" });
    }

    const admin = isTicketAdmin(req);
    const remark = String(req.body.remark || "").trim();
    const status = req.body.status && req.body.status !== ticket.status ? req.body.status : "";

    if (status && !admin) {
      return res.status(403).json({ success: false, message: "Only the assignee can change the status" });
    }
    if (status && !SETTABLE_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: `Status must be one of: ${SETTABLE_STATUSES.join(", ")}` });
    }

    const newCc = admin ? normalizeCc(req.body.cc).filter((e) => !ticket.cc.includes(e)) : [];

    if (!status && !remark && !newCc.length) {
      return res.status(400).json({ success: false, message: "Add a remark or change the status" });
    }

    // Closing needs "What was done", and "Reason for delay" when it's past the
    // Action Needed By time — they go into the single Closed email.
    const closing = DONE_STATUSES.includes(status);
    const workDone = closing ? String(req.body.work_done || "").trim() : "";
    const delayReason = closing ? String(req.body.delay_reason || "").trim() : "";
    const closedAt = new Date();
    if (closing && !workDone) {
      return res.status(400).json({ success: false, message: "Please write what was done before closing the ticket" });
    }
    if (closing && ticket.plan_date && closedAt > ticket.plan_date && !delayReason) {
      return res.status(400).json({ success: false, message: "This ticket is past its Action Needed By time. Please give the reason for the delay" });
    }

    // The raiser is always "Requester", even if they're also an admin.
    const role = isRaiser(req, ticket) ? "Requester" : admin ? "Assignee" : "CC";
    const hr = await hrLookup(req.user.email);

    if (status) {
      const previous = ticket.status;
      ticket.status = status;
      ticket.done_date = closing ? (ticket.done_date || closedAt) : null;
      ticket.activity.push({
        author_id: req.user.id,
        author_name: req.user.name,
        action: "status_change",
        message: `Status changed from "${previous}" to "${status}"`,
      });
    }

    if (newCc.length) {
      ticket.cc = [...ticket.cc, ...newCc];
      ticket.activity.push({
        author_id: req.user.id,
        author_name: req.user.name,
        action: "comment",
        message: `Added to CC: ${newCc.join(", ")}`,
      });
    }

    if (status || remark) {
      ticket.updates.push({
        author_id: req.user.id,
        author_name: req.user.name,
        author_email: req.user.email,
        author_designation: hr?.designation || "",
        author_role: role,
        status,
        remark,
        work_done: workDone,
        delay_reason: delayReason,
      });
    }

    await ticket.save();

    // One email per event: the entry just added (or, for a CC-only change,
    // who was added) becomes its own Update / Closed email in the thread.
    sendTicketMail(ticket, {
      kind: closing ? "closed" : "update",
      actorEmail: req.user.email,
      update: status || remark ? ticket.updates[ticket.updates.length - 1] : null,
      actor: { name: req.user.name, designation: hr?.designation || "" },
      addedCc: newCc,
      attachmentUrl: absoluteUrl(req, ticket.attachment_file_url),
    }).catch((err) => console.error("Ticket update mail failed:", err));

    res.json({ success: true, data: ticket });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

//
// DELETE TICKET — admin only
//
router.delete("/:id", ticketAdminOnly, async (req, res) => {
  try {
    await Ticket.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;

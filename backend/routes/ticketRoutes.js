const express = require("express");
const router = express.Router();

const Ticket = require("../models/Ticket");
const { getHrEmployees } = require("../utils/hrEmployees");
const sendTicketMail = require("../utils/mailer/services/sendTicketMail");
const { getOffDays } = require("../utils/workCalendar");
const {
  createTicket,
  minPlanDate,
  normalizeCc,
  hrLookup,
  lower,
  EMAIL_RE,
  TIME_RE,
  TICKET_ADMIN_EMAIL,
} = require("../utils/createTicket");

// Statuses the assignee can set from the Status + Remark thread.
const SETTABLE_STATUSES = ["Open", "In Progress", "Closed"];
const DONE_STATUSES = ["Resolved", "Closed"];

// Full ticket access (see every ticket, change status, delete any ticket) —
// not just whoever HR-Forms happens to report as 'Admin' for the day:
//  - the fixed ticket-handling mailbox
//  - the portal admin (dev owner of this app)
//  - anyone HR-Forms reports as Admin or Management
// Everyone else sees only the tickets they raised. CC is email-only: a CC'd
// address gets the ticket's emails but can't open the ticket here — CC is
// stored by mailbox, so whoever later holds that mailbox would otherwise
// inherit every ticket ever CC'd to it.
// (TICKET_ADMIN_EMAIL comes from utils/createTicket.js.)
const PORTAL_ADMIN_EMAIL = "software.developer@briskolive.com";
const FULL_ACCESS_ROLES = ["admin", "management"];

const isTicketAdmin = (req) =>
  req.user.email === TICKET_ADMIN_EMAIL ||
  req.user.email === PORTAL_ADMIN_EMAIL ||
  FULL_ACCESS_ROLES.includes(req.user.role);

const isRaiser = (req, ticket) => ticket.raised_by_id === req.user.id;

// "In the chain": the assignee side and the requester. Not CC (email-only).
const inChain = (req, ticket) => isTicketAdmin(req) || isRaiser(req, ticket);

// Earliest Action Needed By per priority (minPlanDate), the short-notice
// rule, categories, CC normalising and the HR designation lookup live in
// utils/createTicket.js, shared with POST /api/external/tickets. The
// priority minimum is enforced here, not just via the form's <input min>.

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
// GET ALL — admin sees everything; others see only tickets they raised.
// ?mine=true limits anyone to the tickets they raised.
//
router.get("/", async (req, res) => {
  try {
    let filter = {};

    if (req.query.mine === "true" || !isTicketAdmin(req)) {
      filter.raised_by_id = req.user.id;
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
    const { title, description, priority, category, attachment_link, attachment_file_url, attachment_file_name, plan_date, plan_time, cc } = req.body;

    if (!title?.trim() || !description?.trim()) {
      return res.status(400).json({ success: false, message: "Title and description are required" });
    }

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

    const ticket = await createTicket({
      title,
      description,
      priority,
      category,
      attachment_link,
      attachment_file_url,
      attachment_file_name,
      planAt,
      planTime: plan_time,
      cc,
      raiser: { id: req.user.id, name: req.user.name, email: req.user.email, role: req.user.role },
      absoluteUrl: (path) => absoluteUrl(req, path),
    });

    res.json({ success: true, data: ticket });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

//
// ADD STATUS + REMARK — anyone in the chain (assignee/admin, requester),
// as many times as needed. Only the assignee side can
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
    // HR-Forms employee record name over the login name (see createTicket.js).
    const actorName = hr?.name || req.user.name;

    if (status) {
      const previous = ticket.status;
      ticket.status = status;
      ticket.done_date = closing ? (ticket.done_date || closedAt) : null;
      ticket.activity.push({
        author_id: req.user.id,
        author_name: actorName,
        action: "status_change",
        message: `Status changed from "${previous}" to "${status}"`,
      });
    }

    if (newCc.length) {
      ticket.cc = [...ticket.cc, ...newCc];
      ticket.activity.push({
        author_id: req.user.id,
        author_name: actorName,
        action: "comment",
        message: `Added to CC: ${newCc.join(", ")}`,
      });
    }

    if (status || remark) {
      ticket.updates.push({
        author_id: req.user.id,
        author_name: actorName,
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
      actor: { name: actorName, designation: hr?.designation || "" },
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

const express = require("express");
const router = express.Router();

const Ticket = require("../models/Ticket");
const { getHrEmployees } = require("../utils/hrEmployees");
const { reportTicketEscalation } = require("../utils/hrTicketEscalation");

const sendTicketCreatedMail = require("../utils/mailer/services/sendTicketCreatedMail");
const sendTicketStatusUpdateMail = require("../utils/mailer/services/sendTicketStatusUpdateMail");
const sendTicketFollowupMail = require("../utils/mailer/services/sendTicketFollowupMail");

const OPEN_STATUSES = ["Open", "In Progress"];

// Full ticket access (see every ticket, close/delete any ticket) — not just
// whoever HR-Forms happens to report as 'Admin' for the day:
//  - the fixed ticket-handling mailbox
//  - the portal admin (dev owner of this app)
//  - anyone HR-Forms reports as Admin or Management
// Everyone else only ever sees their own raised tickets.
const TICKET_ADMIN_EMAIL = "admin@briskolive.com";
const PORTAL_ADMIN_EMAIL = "software.developer@briskolive.com";
const FULL_ACCESS_ROLES = ["admin", "management"];

const isTicketAdmin = (req) =>
  req.user.email === TICKET_ADMIN_EMAIL ||
  req.user.email === PORTAL_ADMIN_EMAIL ||
  FULL_ACCESS_ROLES.includes(req.user.role);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Earliest plan_date allowed per priority — Critical can be planned for
// today, Medium needs 2+ days out, Low needs 4+ days out. Enforced here
// (not just via the form's <input min>, which a client can bypass).
const MIN_PLAN_DAYS_BY_PRIORITY = { Critical: 0, Medium: 2, Low: 4 };

// A ticket raised with less than this much notice before its plan
// date/time is escalated on the HR-Forms dashboard.
const ESCALATION_NOTICE_HOURS = 24;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function minPlanDate(priority) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + (MIN_PLAN_DAYS_BY_PRIORITY[priority] ?? 0));
  return d;
}

// Accepts either an array or a comma-separated string from the form,
// trims, drops anything that isn't a valid-looking address, and dedupes.
function normalizeCc(cc) {
  const list = Array.isArray(cc) ? cc : String(cc || "").split(",");
  return [...new Set(list.map((e) => e.trim()).filter((e) => EMAIL_RE.test(e)))];
}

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
router.get("/employees", async (req, res) => {
  try {
    const employees = await getHrEmployees();
    res.json({ success: true, data: employees });
  } catch (err) {
    res.status(502).json({
      success: false,
      message: "Could not load employee list from HR-Forms",
    });
  }
});

//
// GET ALL (own tickets for a user, all tickets for admin)
//
router.get("/", async (req, res) => {
  try {
    const filter = {};

    if (!isTicketAdmin(req) || req.query.mine === "true") {
      filter.raised_by_id = req.user.id;
    }

    if (req.query.status) filter.status = req.query.status;
    if (req.query.priority) filter.priority = req.query.priority;

    const tickets = await Ticket.find(filter).sort({ createdAt: -1 });

    res.json({
      success: true,
      data: tickets,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
});

//
// GET ONE
//
router.get("/:id", async (req, res) => {
  try {
    const ticket = await Ticket.findById(req.params.id);

    if (!ticket) {
      return res.status(404).json({
        success: false,
        message: "Ticket not found",
      });
    }

    if (!isTicketAdmin(req) && ticket.raised_by_id !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: "You do not have access to this ticket",
      });
    }

    res.json({
      success: true,
      data: ticket,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
});

//
// CREATE TICKET
//
router.post("/", async (req, res) => {
  try {
    const { title, description, priority, attachment_link, attachment_file_url, plan_date, plan_time, cc } = req.body;

    if (!title?.trim() || !description?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Title and description are required",
      });
    }

    const now = new Date();
    let planAt = null;

    if (plan_date) {
      // The form sends plan_date as the combined date + time instant.
      planAt = new Date(plan_date);
      if (Number.isNaN(planAt.getTime()) || !TIME_RE.test(plan_time || "")) {
        return res.status(400).json({
          success: false,
          message: "Please pick both a plan date and a plan time",
        });
      }
      if (planAt <= now) {
        return res.status(400).json({
          success: false,
          message: "The plan date and time must be in the future",
        });
      }
      const min = minPlanDate(priority);
      if (planAt < min) {
        return res.status(400).json({
          success: false,
          message: `For ${priority || "this"} priority, the plan date can't be earlier than ${min.toLocaleDateString("en-IN")}`,
        });
      }
    }

    const shortNotice =
      !!planAt && planAt - now < ESCALATION_NOTICE_HOURS * 60 * 60 * 1000;

    const ticket = await Ticket.create({
      title: title.trim(),
      description: description.trim(),
      priority,
      attachment_link: attachment_link || "",
      attachment_file_url: attachment_file_url || "",
      plan_date: planAt,
      plan_time: planAt ? plan_time : "",
      short_notice: shortNotice,
      cc: normalizeCc(cc),
      raised_by_id: req.user.id,
      raised_by_name: req.user.name,
      raised_by_email: req.user.email,
      raised_by_role: req.user.role,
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

    const mailTicket = ticket.attachment_file_url
      ? {
          ...ticket.toObject(),
          attachment_file_url: `${req.protocol}://${req.get("host")}${ticket.attachment_file_url}`,
        }
      : ticket;

    sendTicketCreatedMail(mailTicket).catch((err) =>
      console.error("Ticket created mail failed:", err)
    );

    res.json({
      success: true,
      data: ticket,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
});

//
// MANAGE TICKET (status / priority / done date) — admin only.
// plan_date is intentionally NOT editable here — it's set once by the
// raiser at creation and locked afterward.
//
router.put("/:id/manage", ticketAdminOnly, async (req, res) => {
  try {
    const ticket = await Ticket.findById(req.params.id);

    if (!ticket) {
      return res.status(404).json({
        success: false,
        message: "Ticket not found",
      });
    }

    const { status, priority, done_date, remarks, cc } = req.body;

    const changes = [];

    const newCc = normalizeCc(cc).filter((e) => !ticket.cc.includes(e));
    if (newCc.length) {
      ticket.cc = [...ticket.cc, ...newCc];
      changes.push(`Added to CC: ${newCc.join(", ")}`);
    }

    if (status && status !== ticket.status) {
      changes.push(`Status changed from "${ticket.status}" to "${status}"`);
      ticket.status = status;
      ticket.done_date = ["Resolved", "Closed"].includes(status) ? (ticket.done_date || new Date()) : null;
    }

    if (priority && priority !== ticket.priority) {
      changes.push(`Priority changed from "${ticket.priority}" to "${priority}"`);
      ticket.priority = priority;
    }

    if (done_date !== undefined) {
      ticket.done_date = done_date || null;
    }

    if (remarks !== undefined && remarks !== ticket.remarks) {
      ticket.remarks = remarks;
      if (remarks) changes.push(`Remarks: "${remarks}"`);
    }

    if (changes.length) {
      ticket.activity.push({
        author_id: req.user.id,
        author_name: req.user.name,
        action: "status_change",
        message: changes.join("; "),
      });
    }

    await ticket.save();

    if (status && changes.length) {
      sendTicketStatusUpdateMail(ticket).catch((err) =>
        console.error("Ticket status update mail failed:", err)
      );
    }

    res.json({
      success: true,
      data: ticket,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
});

//
// REQUEST FOLLOW-UP — raiser only, manual (not automated/scheduled). Lets
// the person who raised the ticket send a one-off reminder email to the
// admin with a message, instead of waiting silently.
//
router.post("/:id/followup", async (req, res) => {
  try {
    const ticket = await Ticket.findById(req.params.id);

    if (!ticket) {
      return res.status(404).json({
        success: false,
        message: "Ticket not found",
      });
    }

    if (ticket.raised_by_id !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: "Only the person who raised this ticket can request a follow-up",
      });
    }

    if (!OPEN_STATUSES.includes(ticket.status)) {
      return res.status(400).json({
        success: false,
        message: "This ticket is already closed — nothing to follow up on",
      });
    }

    const message = req.body.message?.trim();
    if (!message) {
      return res.status(400).json({
        success: false,
        message: "A message is required to request a follow-up",
      });
    }

    ticket.activity.push({
      author_id: req.user.id,
      author_name: req.user.name,
      action: "followup",
      message,
    });

    await ticket.save();

    sendTicketFollowupMail(ticket, message).catch((err) =>
      console.error("Ticket follow-up mail failed:", err)
    );

    res.json({
      success: true,
      data: ticket,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
});

//
// DELETE TICKET — admin only
//
router.delete("/:id", ticketAdminOnly, async (req, res) => {
  try {
    await Ticket.findByIdAndDelete(req.params.id);

    res.json({
      success: true,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: err.message,
    });
  }
});

module.exports = router;
